import {
  CHANNELS,
  CHANNEL_LABELS,
  type BaseModelResult,
  type BudgetOptimizationInput,
  type BudgetOptimizationResult,
  type ChannelAllocationRow,
  type ChannelKey,
  type HierarchicalModelResult,
  type MarketingRow,
} from '../types.ts';
import { hillSaturation, hillSaturationDerivative, mean } from './linalg.ts';
import { computeAutoHalfSaturation } from './preprocessing.ts';

interface ChannelCurve {
  channel: ChannelKey;
  maxLift: number; // Coefficient in transformed (Hill saturation) space
  adstockRate: number;
  halfSat: number;
  shape: number;
}

/**
 * Exact projection of vector v onto the bounded simplex:
 *   min_x  0.5 * ||x - v||^2   s.t.  sum(x) = B,  lb_i <= x_i <= ub_i
 *
 * Uses monotone water-filling (bisection on Lagrange multiplier λ).
 */
function projectOntoBoundedSimplex(
  v: number[],
  lb: number[],
  ub: number[],
  targetSum: number
): number[] {
  const n = v.length;
  let lo = -1e12;
  let hi = 1e12;

  // Tight bounds for Lagrange multiplier
  lo = Math.min(...v.map((vi, i) => vi - ub[i])) - 1;
  hi = Math.max(...v.map((vi, i) => vi - lb[i])) + 1;

  for (let iter = 0; iter < 100; iter++) {
    const mid = 0.5 * (lo + hi);
    let s = 0;
    for (let i = 0; i < n; i++) {
      const val = Math.min(ub[i], Math.max(lb[i], v[i] - mid));
      s += val;
    }
    if (Math.abs(s - targetSum) < 1e-6) {
      return v.map((vi, i) => Math.min(ub[i], Math.max(lb[i], vi - mid)));
    }
    if (s > targetSum) lo = mid;
    else hi = mid;
  }
  const lam = 0.5 * (lo + hi);
  return v.map((vi, i) => Math.min(ub[i], Math.max(lb[i], vi - lam)));
}

function evalChannelResponse(curve: ChannelCurve, spend: number): number {
  const steadyStateAdstock = Math.max(0, spend) / Math.max(0.1, 1 - curve.adstockRate);
  return curve.maxLift * hillSaturation(steadyStateAdstock, curve.halfSat, curve.shape);
}

function evalChannelMarginal(curve: ChannelCurve, spend: number): number {
  const invDecay = 1 / Math.max(0.1, 1 - curve.adstockRate);
  const steadyStateAdstock = Math.max(1e-6, spend) * invDecay;
  return (
    curve.maxLift *
    hillSaturationDerivative(steadyStateAdstock, curve.halfSat, curve.shape) *
    invDecay
  );
}

/**
 * Calibrates response curves directly from the fitted model (no hardcoded constants).
 * If the selected model was already trained with Adstock + Hill saturation, we use its exact
 * fitted coefficients and curve parameters. If it was trained in linear space, we convert the
 * fitted linear slope into a concave diminishing-returns curve anchored at the observed mean
 * spend & fitted slope so the optimizer reflects the model's estimated channel efficiencies.
 */
function buildResponseCurves(
  rows: MarketingRow[],
  baseModel: BaseModelResult | null,
  hierModel: HierarchicalModelResult | null,
  input: BudgetOptimizationInput
): {
  intercept: number;
  curves: ChannelCurve[];
  observedMeanSpend: Record<ChannelKey, number>;
  modelActuallyUsed: 'base' | 'hierarchical';
} {
  const useHier = input.modelType === 'hierarchical' && !!hierModel;
  const activeRows =
    input.targetRegion !== 'ALL'
      ? rows.filter((r) => r.Region === input.targetRegion)
      : rows;
  const scopeRows = activeRows.length > 0 ? activeRows : rows;

  const observedMeanSpend = {} as Record<ChannelKey, number>;
  for (const ch of CHANNELS) {
    const vals = scopeRows
      .map((r) => r[ch])
      .filter((v): v is number => v !== null && Number.isFinite(v));
    observedMeanSpend[ch] = vals.length ? Math.max(100, mean(vals)) : 10000;
  }

  const refModel = useHier ? hierModel! : baseModel!;
  if (!refModel) {
    throw new Error('Please train at least one model before running budget optimization.');
  }

  const adstockRates = refModel.adstockRates;
  const shape = refModel.saturationShape;
  const halfSat = refModel.useTransformed
    ? refModel.saturationHalfSat
    : computeAutoHalfSaturation(scopeRows, adstockRates);

  let intercept = 0;
  const slopes = {} as Record<ChannelKey, number>;

  if (useHier && hierModel) {
    if (input.targetRegion !== 'ALL') {
      const regEff = hierModel.regionalEffects.find((r) => r.region === input.targetRegion);
      intercept = regEff ? regEff.effectiveIntercept : hierModel.globalIntercept;
      for (const ch of CHANNELS) {
        slopes[ch] = regEff
          ? regEff.effectiveSlopes[ch]
          : hierModel.globalCoefficients[CHANNELS.indexOf(ch)].estimate;
      }
    } else {
      // Average across regions weighted by observation count
      const totalObs = hierModel.regionalEffects.reduce((s, r) => s + r.nObs, 0) || 1;
      intercept = hierModel.regionalEffects.reduce(
        (s, r) => s + r.effectiveIntercept * (r.nObs / totalObs),
        0
      );
      for (const ch of CHANNELS) {
        slopes[ch] = hierModel.regionalEffects.reduce(
          (s, r) => s + r.effectiveSlopes[ch] * (r.nObs / totalObs),
          0
        );
      }
    }
  } else if (baseModel) {
    intercept = baseModel.intercept;
    CHANNELS.forEach((ch, idx) => {
      slopes[ch] = baseModel.coefficients[idx].estimate;
    });
  }

  const curves: ChannelCurve[] = CHANNELS.map((ch) => {
    const rawSlope = slopes[ch];
    if (refModel.useTransformed) {
      return {
        channel: ch,
        maxLift: rawSlope,
        adstockRate: adstockRates[ch],
        halfSat: halfSat[ch],
        shape: shape[ch],
      };
    }
    // Anchor linear fitted slope to concave diminishing returns at observed mean spend
    const invDecay = 1 / Math.max(0.1, 1 - adstockRates[ch]);
    const ssMean = observedMeanSpend[ch] * invDecay;
    const hVal = Math.max(0.05, hillSaturation(ssMean, halfSat[ch], shape[ch]));
    const impliedMaxLift = (rawSlope * observedMeanSpend[ch]) / hVal;
    return {
      channel: ch,
      maxLift: impliedMaxLift,
      adstockRate: adstockRates[ch],
      halfSat: halfSat[ch],
      shape: shape[ch],
    };
  });

  return {
    intercept,
    curves,
    observedMeanSpend,
    modelActuallyUsed: useHier ? 'hierarchical' : 'base',
  };
}

export function optimizeBudgetAllocation(
  datasetId: number,
  rows: MarketingRow[],
  baseModel: BaseModelResult | null,
  hierModel: HierarchicalModelResult | null,
  input: BudgetOptimizationInput
): BudgetOptimizationResult {
  const totalBudget = Number(input.totalBudget);
  const revMult = Math.max(0.01, Number(input.revenueMultiplier) || 1);
  if (!Number.isFinite(totalBudget) || totalBudget <= 0) {
    throw new Error('Total budget must be a positive number.');
  }

  const lb = CHANNELS.map((ch) => Math.max(0, Number(input.minBudgets[ch] ?? 0)));
  const ub = CHANNELS.map((ch) => Math.max(lb[CHANNELS.indexOf(ch)], Number(input.maxBudgets[ch] ?? totalBudget)));

  const sumLb = lb.reduce((a, b) => a + b, 0);
  const sumUb = ub.reduce((a, b) => a + b, 0);

  const { intercept, curves, observedMeanSpend } = buildResponseCurves(
    rows,
    baseModel,
    hierModel,
    input
  );

  // Build initial allocation respecting totalBudget proportionally to observed spend (or user-provided)
  const rawInit = CHANNELS.map((ch) =>
    input.initialAllocation && Number.isFinite(input.initialAllocation[ch])
      ? Math.max(0, input.initialAllocation[ch])
      : observedMeanSpend[ch]
  );
  const rawInitSum = rawInit.reduce((a, b) => a + b, 0) || 1;
  const scaledInit = rawInit.map((v) => (v / rawInitSum) * totalBudget);

  if (sumLb > totalBudget + 1e-3 || sumUb < totalBudget - 1e-3) {
    const reason =
      sumLb > totalBudget
        ? `Sum of minimum budgets (${Math.round(sumLb).toLocaleString()}) exceeds total budget (${Math.round(totalBudget).toLocaleString()}).`
        : `Sum of maximum budgets (${Math.round(sumUb).toLocaleString()}) is below total budget (${Math.round(totalBudget).toLocaleString()}).`;
    return {
      datasetId,
      input,
      status: 'infeasible',
      message: reason,
      iterations: 0,
      kktResidual: 0,
      totalInitialBudget: Math.round(totalBudget),
      totalOptimizedBudget: 0,
      expectedSalesBefore: 0,
      expectedSalesAfter: 0,
      expectedIncrementalSales: 0,
      expectedLiftPct: 0,
      expectedRevenueBefore: 0,
      expectedRevenueAfter: 0,
      expectedRoiBeforePct: 0,
      expectedRoiAfterPct: 0,
      channels: [],
      responseCurves: [],
      createdAt: new Date().toISOString(),
    };
  }

  const initialAlloc = projectOntoBoundedSimplex(scaledInit, lb, ub, totalBudget);

  const evalObj = (x: number[]): number => {
    const incSales = curves.reduce((s, c, i) => s + evalChannelResponse(c, x[i]), 0);
    if (input.objective === 'sales') return incSales;
    if (input.objective === 'revenue') return incSales * revMult;
    return ((incSales * revMult - totalBudget) / totalBudget) * 100;
  };

  const evalGrad = (x: number[]): number[] => {
    const factor =
      input.objective === 'sales'
        ? 1
        : input.objective === 'revenue'
        ? revMult
        : (revMult / totalBudget) * 100;
    return curves.map((c, i) => evalChannelMarginal(c, x[i]) * factor);
  };

  // Multi-start Projected Gradient Ascent (SLSQP-equivalent on bounded simplex)
  const starts: number[][] = [
    initialAlloc,
    projectOntoBoundedSimplex(CHANNELS.map(() => totalBudget / CHANNELS.length), lb, ub, totalBudget),
    projectOntoBoundedSimplex(
      curves.map((c) => Math.max(0.01, c.maxLift)),
      lb,
      ub,
      totalBudget
    ),
  ];

  let bestX = initialAlloc;
  let bestVal = evalObj(initialAlloc);
  let bestIter = 0;

  for (const start of starts) {
    let x = [...start];
    let val = evalObj(x);
    let step = totalBudget * 0.25;
    let iters = 0;

    for (let k = 1; k <= 400; k++) {
      iters = k;
      const g = evalGrad(x);
      const gNorm = Math.sqrt(g.reduce((s, v) => s + v * v, 0));
      if (gNorm < 1e-12) break;

      // Normalized direction with backtracking Armijo line search
      const dir = g.map((v) => v / gNorm);
      let accepted = false;
      let trialStep = step;
      for (let ls = 0; ls < 18; ls++) {
        const candRaw = x.map((xi, i) => xi + trialStep * dir[i]);
        const cand = projectOntoBoundedSimplex(candRaw, lb, ub, totalBudget);
        const candVal = evalObj(cand);
        const diff = Math.sqrt(cand.reduce((s, ci, i) => s + (ci - x[i]) ** 2, 0));
        if (candVal > val + 1e-7) {
          x = cand;
          val = candVal;
          step = Math.min(totalBudget * 0.5, trialStep * 1.2);
          accepted = true;
          if (diff < Math.max(0.05, totalBudget * 1e-6)) {
            k = 401;
          }
          break;
        }
        trialStep *= 0.5;
      }
      if (!accepted) break;
    }

    if (val > bestVal) {
      bestVal = val;
      bestX = x;
      bestIter = iters;
    }
  }

  // Round cleanly while preserving exact sum === totalBudget
  const rounded = bestX.map((v, i) => Math.max(lb[i], Math.min(ub[i], Math.round(v * 100) / 100)));
  const sumDiff = Math.round((totalBudget - rounded.reduce((a, b) => a + b, 0)) * 100) / 100;
  if (Math.abs(sumDiff) > 0) {
    // Add rounding residual to largest interior channel
    let fixIdx = 0;
    let bestSlack = -1;
    rounded.forEach((v, i) => {
      const slack = sumDiff > 0 ? ub[i] - v : v - lb[i];
      if (slack > bestSlack) {
        bestSlack = slack;
        fixIdx = i;
      }
    });
    rounded[fixIdx] = Math.round((rounded[fixIdx] + sumDiff) * 100) / 100;
  }

  // KKT residual check across unconstrained (interior) channels
  const marginals = curves.map((c, i) => evalChannelMarginal(c, rounded[i]));
  const interiorMarginals = marginals.filter((_, i) => rounded[i] > lb[i] + 1 && rounded[i] < ub[i] - 1);
  const kktResidual =
    interiorMarginals.length >= 2
      ? Math.max(...interiorMarginals) - Math.min(...interiorMarginals)
      : 0;

  const incBefore = curves.reduce((s, c, i) => s + evalChannelResponse(c, initialAlloc[i]), 0);
  const incAfter = curves.reduce((s, c, i) => s + evalChannelResponse(c, rounded[i]), 0);
  const salesBefore = intercept + incBefore;
  const salesAfter = intercept + incAfter;
  const revBefore = salesBefore * revMult;
  const revAfter = salesAfter * revMult;
  const roiBefore = totalBudget > 0 ? ((incBefore * revMult - totalBudget) / totalBudget) * 100 : 0;
  const roiAfter = totalBudget > 0 ? ((incAfter * revMult - totalBudget) / totalBudget) * 100 : 0;

  const channels: ChannelAllocationRow[] = CHANNELS.map((ch, i) => {
    const initB = Math.round(initialAlloc[i] * 100) / 100;
    const optB = rounded[i];
    const delta = optB - initB;
    const atMin = optB <= lb[i] + 0.5;
    const atMax = optB >= ub[i] - 0.5;
    return {
      channel: ch,
      label: CHANNEL_LABELS[ch],
      initialBudget: initB,
      optimizedBudget: optB,
      deltaBudget: Math.round(delta * 100) / 100,
      deltaPct: initB > 0 ? Math.round((delta / initB) * 1000) / 10 : 0,
      minBudget: lb[i],
      maxBudget: ub[i],
      expectedSalesInitial: Math.round(evalChannelResponse(curves[i], initB)),
      expectedSalesOptimized: Math.round(evalChannelResponse(curves[i], optB)),
      marginalReturn: Math.round(marginals[i] * 1000) / 1000,
      boundStatus: atMin ? 'at_min' : atMax ? 'at_max' : 'interior',
      adstockRate: curves[i].adstockRate,
      halfSaturation: Math.round(curves[i].halfSat),
    };
  });

  // Response curves for visualization
  const responseCurves = curves.map((c, i) => {
    const maxPlot = Math.max(ub[i] * 1.15, observedMeanSpend[c.channel] * 2.2, totalBudget * 0.6);
    const pts: Array<{ spend: number; response: number; marginal: number }> = [];
    for (let s = 0; s <= 20; s++) {
      const spend = (maxPlot * s) / 20;
      pts.push({
        spend: Math.round(spend),
        response: Math.round(evalChannelResponse(c, spend)),
        marginal: Math.round(evalChannelMarginal(c, spend) * 1000) / 1000,
      });
    }
    return { channel: c.channel, label: CHANNEL_LABELS[c.channel], points: pts };
  });

  const status: BudgetOptimizationResult['status'] =
    kktResidual < 0.05 ? 'optimal' : 'converged_tolerance';

  return {
    datasetId,
    input,
    status,
    message:
      status === 'optimal'
        ? `Optimal allocation found in ${bestIter} iterations satisfying exact budget equality and channel bounds (KKT marginal spread: ${kktResidual.toFixed(4)}).`
        : `Converged to feasible bounded-simplex solution in ${bestIter} iterations (KKT marginal spread: ${kktResidual.toFixed(4)}).`,
    iterations: bestIter,
    kktResidual: Math.round(kktResidual * 10000) / 10000,
    totalInitialBudget: Math.round(totalBudget),
    totalOptimizedBudget: Math.round(rounded.reduce((a, b) => a + b, 0)),
    expectedSalesBefore: Math.round(salesBefore),
    expectedSalesAfter: Math.round(salesAfter),
    expectedIncrementalSales: Math.round(salesAfter - salesBefore),
    expectedLiftPct:
      salesBefore > 0 ? Math.round(((salesAfter - salesBefore) / salesBefore) * 10000) / 100 : 0,
    expectedRevenueBefore: Math.round(revBefore),
    expectedRevenueAfter: Math.round(revAfter),
    expectedRoiBeforePct: Math.round(roiBefore * 10) / 10,
    expectedRoiAfterPct: Math.round(roiAfter * 10) / 10,
    channels,
    responseCurves,
    createdAt: new Date().toISOString(),
  };
}
