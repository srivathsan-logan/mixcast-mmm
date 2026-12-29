import {
  CHANNELS,
  CHANNEL_LABELS,
  type ChannelKey,
  type CoefficientDetail,
  type HierarchicalModelResult,
  type MarketingRow,
  type PredictionPoint,
  type RegionalEffectDetail,
} from '../types.ts';
import {
  computeMetrics,
  identity,
  logDetSPD,
  matMul,
  matVecMul,
  mean,
  safeInvert,
  tTestPValue,
  transpose,
} from './linalg.ts';
import { buildTransformedRows, computeAutoHalfSaturation } from './preprocessing.ts';
import { splitChronologically } from './baseModel.ts';
import { SYNTHETIC_ADSTOCK, SYNTHETIC_SHAPE } from './sampleData.ts';

export interface TrainHierarchicalOptions {
  datasetId: number;
  rows: MarketingRow[];
  trainRatio?: number;
  useTransformed?: boolean;
  randomSlopeChannels?: ChannelKey[];
  adstockRates?: Record<ChannelKey, number>;
  saturationHalfSat?: Record<ChannelKey, number>;
  saturationShape?: Record<ChannelKey, number>;
}

/**
 * Genuine Linear Mixed-Effects Model (MixedLM) estimated via EM algorithm with
 * empirical Bayes / BLUP partial pooling:
 *
 *   y_g = X_g * β + Z_g * b_g + ε_g
 *   b_g ~ N(0, D),   ε_g ~ N(0, σ² I)
 *
 * Grouping variable: Region.
 * Fixed effects β capture global baseline and channel slopes.
 * Random effects b_g capture region-specific intercept deviations and optional
 * random slopes for selected marketing channels, shrunk toward 0 via partial pooling.
 */
export function trainHierarchicalModel(opts: TrainHierarchicalOptions): HierarchicalModelResult {
  const trainRatio = Math.max(0.5, Math.min(0.95, opts.trainRatio ?? 0.8));
  const useTransformed = opts.useTransformed ?? false;
  const randomSlopeChannels: ChannelKey[] = (opts.randomSlopeChannels ?? [...CHANNELS]).filter((c) =>
    CHANNELS.includes(c)
  );
  const adstockRates = opts.adstockRates ?? { ...SYNTHETIC_ADSTOCK };
  const saturationShape = opts.saturationShape ?? { ...SYNTHETIC_SHAPE };

  const completeRows = opts.rows.filter(
    (r) =>
      r.Date &&
      r.Region &&
      r.Sales !== null &&
      Number.isFinite(r.Sales) &&
      CHANNELS.every((c) => r[c] !== null && Number.isFinite(r[c]))
  );

  const uniqueRegions = Array.from(new Set(completeRows.map((r) => r.Region))).sort();
  if (uniqueRegions.length < 2) {
    throw new Error(
      `Hierarchical MixedLM requires at least 2 distinct regions to estimate partial pooling (found ${uniqueRegions.length}).`
    );
  }

  const countsByRegion: Record<string, number> = {};
  for (const r of completeRows) {
    countsByRegion[r.Region] = (countsByRegion[r.Region] || 0) + 1;
  }
  const minObsPerRegion = Math.min(...Object.values(countsByRegion));
  if (minObsPerRegion < 8) {
    throw new Error(
      `Insufficient observations per region for hierarchical estimation (smallest region has ${minObsPerRegion} rows; minimum required is 8).`
    );
  }

  const saturationHalfSat =
    opts.saturationHalfSat && CHANNELS.every((c) => opts.saturationHalfSat![c] > 0)
      ? opts.saturationHalfSat
      : computeAutoHalfSaturation(completeRows, adstockRates);

  const prepared = buildTransformedRows(completeRows, {
    applyAdstock: useTransformed,
    applySaturation: useTransformed,
    adstockRates,
    saturationHalfSat,
    saturationShape,
  });

  const { train, test } = splitChronologically(prepared, trainRatio);
  const regions = Array.from(new Set(train.map((t) => t.row.Region))).sort();
  const G = regions.length;
  const p = 1 + CHANNELS.length; // fixed effects: intercept + 4 channels
  const q = 1 + randomSlopeChannels.length; // random effects: intercept + selected slopes

  // Standardize predictors internally for numerical stability during EM, then unscale back
  const rawScales = CHANNELS.map((ch) => {
    const vals = train.map((t) => t.features[ch]);
    const m = Math.max(...vals.map((v) => Math.abs(v)), 1e-6);
    return m;
  });

  // Group training observations by region
  interface GroupData {
    region: string;
    X: number[][]; // n_g x p (scaled features)
    Z: number[][]; // n_g x q (subset of scaled features)
    y: number[];   // n_g
    indices: number[];
  }

  const groups: GroupData[] = regions.map((region) => {
    const idxs: number[] = [];
    const X: number[][] = [];
    const Z: number[][] = [];
    const y: number[] = [];
    train.forEach((item, idx) => {
      if (item.row.Region !== region) return;
      idxs.push(idx);
      const xRow = [1, ...CHANNELS.map((ch, ci) => item.features[ch] / rawScales[ci])];
      const zRow = [
        1,
        ...randomSlopeChannels.map((ch) => {
          const ci = CHANNELS.indexOf(ch);
          return item.features[ch] / rawScales[ci];
        }),
      ];
      X.push(xRow);
      Z.push(zRow);
      y.push(item.row.Sales as number);
    });
    return { region, X, Z, y, indices: idxs };
  });

  const N = train.length;
  // Initialize β with pooled OLS
  const XAll = groups.flatMap((g) => g.X);
  const yAll = groups.flatMap((g) => g.y);
  const XtXAll = matMul(transpose(XAll), XAll);
  const { inv: XtXInv } = safeInvert(XtXAll);
  let beta = matVecMul(XtXInv, matVecMul(transpose(XAll), yAll));

  const initRes = yAll.map((y, i) => y - XAll[i].reduce((s, x, j) => s + x * beta[j], 0));
  let sigma2 = Math.max(1e-2, initRes.reduce((s, e) => s + e * e, 0) / Math.max(1, N - p));

  // Diagonal random-effects covariance D (stable & interpretable variance components)
  let Ddiag = new Array(q).fill(0).map((_, k) => (k === 0 ? sigma2 * 0.25 : sigma2 * 0.12));

  let prevLogLik = -Infinity;
  let converged = false;
  let iterations = 0;
  let bHat: number[][] = groups.map(() => new Array(q).fill(0));
  let VbList: number[][][] = groups.map(() => identity(q));
  let betaCov: number[][] = identity(p);

  const maxIter = 120;
  const tol = 1e-4;

  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    // Build D and D^-1
    const DinvDiag = Ddiag.map((v) => 1 / Math.max(v, sigma2 * 1e-5));

    // E-step: compute BLUPs b_g and posterior covariance V_{b,g} for each region
    const newBHat: number[][] = [];
    const newVb: number[][][] = [];
    let newDAcc = new Array(q).fill(0);

    // Also accumulate GLS sums for M-step β update: Σ X_g^T V_g^-1 X_g
    const glsA: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
    const glsB: number[] = new Array(p).fill(0);
    let logLik = 0;

    for (const g of groups) {
      const nG = g.y.length;
      const Zt = transpose(g.Z);
      const ZtZ = matMul(Zt, g.Z);
      // C_g = (1/σ²) Z_g^T Z_g + D^-1
      const Cg = ZtZ.map((row, r) =>
        row.map((val, c) => val / sigma2 + (r === c ? DinvDiag[r] : 0))
      );
      const { inv: Vbg } = safeInvert(Cg);
      newVb.push(Vbg);

      const xBeta = matVecMul(g.X, beta);
      const rG = g.y.map((y, i) => y - xBeta[i]);
      const Ztr = matVecMul(Zt, rG).map((v) => v / sigma2);
      const bg = matVecMul(Vbg, Ztr);
      newBHat.push(bg);

      for (let k = 0; k < q; k++) {
        newDAcc[k] += bg[k] * bg[k] + Vbg[k][k];
      }

      // Compute GLS terms using Woodbury identity: V_g^-1 = (1/σ²)(I - (1/σ²) Z_g Vbg Z_g^T)
      const ZtX = matMul(Zt, g.X);
      const VbgZtX = matMul(Vbg, ZtX);
      const XtX = matMul(transpose(g.X), g.X);
      const XtZ_Vbg_ZtX = matMul(transpose(ZtX), VbgZtX);
      for (let i = 0; i < p; i++) {
        for (let j = 0; j < p; j++) {
          glsA[i][j] += XtX[i][j] / sigma2 - XtZ_Vbg_ZtX[i][j] / (sigma2 * sigma2);
        }
      }
      const Xty = matVecMul(transpose(g.X), g.y);
      const Zty = matVecMul(Zt, g.y);
      const VbgZty = matVecMul(Vbg, Zty);
      const XtZ_Vbg_Zty = matVecMul(transpose(ZtX), VbgZty);
      for (let i = 0; i < p; i++) {
        glsB[i] += Xty[i] / sigma2 - XtZ_Vbg_Zty[i] / (sigma2 * sigma2);
      }

      // Marginal log-likelihood contribution via matrix determinant lemma
      const logDetD = Ddiag.reduce((s, d) => s + Math.log(Math.max(d, sigma2 * 1e-5)), 0);
      const logDetCg = logDetSPD(Cg);
      const logDetVg = nG * Math.log(sigma2) + logDetD + logDetCg;
      // r^T V_g^-1 r
      const rSq = rG.reduce((s, v) => s + v * v, 0);
      const ZtrRaw = matVecMul(Zt, rG);
      const VbgZtr = matVecMul(Vbg, ZtrRaw);
      const quadCorrection = ZtrRaw.reduce((s, v, k) => s + v * VbgZtr[k], 0);
      const quad = rSq / sigma2 - quadCorrection / (sigma2 * sigma2);
      logLik += -0.5 * (nG * Math.log(2 * Math.PI) + logDetVg + quad);
    }

    bHat = newBHat;
    VbList = newVb;

    // M-step: update β (GLS), D (empirical variance), and σ² (expected residual variance)
    const { inv: glsAInv } = safeInvert(glsA);
    betaCov = glsAInv;
    beta = matVecMul(glsAInv, glsB);

    let rssAcc = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const bg = bHat[gi];
      const Vbg = VbList[gi];
      const xBeta = matVecMul(g.X, beta);
      const zB = matVecMul(g.Z, bg);
      for (let i = 0; i < g.y.length; i++) {
        const e = g.y[i] - xBeta[i] - zB[i];
        rssAcc += e * e;
      }
      // tr(Z_g^T Z_g V_{b,g})
      const ZtZ = matMul(transpose(g.Z), g.Z);
      let traceTerm = 0;
      for (let r = 0; r < q; r++) {
        for (let c = 0; c < q; c++) {
          traceTerm += ZtZ[r][c] * Vbg[c][r];
        }
      }
      rssAcc += traceTerm;
    }

    sigma2 = Math.max(1e-2, rssAcc / Math.max(1, N));
    Ddiag = newDAcc.map((sum) => Math.max(sigma2 * 1e-4, sum / G));

    if (Math.abs(logLik - prevLogLik) < tol * Math.max(1, Math.abs(prevLogLik))) {
      converged = true;
      prevLogLik = logLik;
      break;
    }
    prevLogLik = logLik;
  }

  // Unscale fixed effects and random effects back to original feature units
  const globalIntercept = beta[0];
  const df = Math.max(1, N - p);
  const tCrit = df > 30 ? 1.96 : 2.13;

  const globalCoefficients: CoefficientDetail[] = CHANNELS.map((ch, idx) => {
    const scale = rawScales[idx];
    const est = beta[idx + 1] / scale;
    const se = Math.sqrt(Math.max(0, betaCov[idx + 1][idx + 1])) / scale;
    const tStat = se > 1e-12 ? est / se : 0;
    const pVal = tTestPValue(tStat, df);
    return {
      feature: ch,
      label: CHANNEL_LABELS[ch],
      estimate: Math.round(est * 10000) / 10000,
      stdError: Math.round(se * 10000) / 10000,
      tStat: Math.round(tStat * 1000) / 1000,
      pValue: Math.round(pVal * 100000) / 100000,
      ciLower: Math.round((est - tCrit * se) * 10000) / 10000,
      ciUpper: Math.round((est + tCrit * se) * 10000) / 10000,
      interpretation: `Global pooled ${CHANNEL_LABELS[ch]} slope across ${G} regions (${pVal < 0.05 ? 'significant, p < 0.05' : 'not significant at α = 0.05'}).`,
    };
  });

  // Compute predictions on train and test sets
  const regionEffectMap = new Map<string, number[]>();
  groups.forEach((g, gi) => regionEffectMap.set(g.region, bHat[gi]));

  const predictRow = (item: (typeof prepared)[number]): number => {
    const xRow = [1, ...CHANNELS.map((ch, ci) => item.features[ch] / rawScales[ci])];
    let pred = xRow.reduce((s, x, j) => s + x * beta[j], 0);
    const bg = regionEffectMap.get(item.row.Region);
    if (bg) {
      pred += bg[0];
      randomSlopeChannels.forEach((ch, k) => {
        const ci = CHANNELS.indexOf(ch);
        pred += bg[k + 1] * (item.features[ch] / rawScales[ci]);
      });
    }
    return pred;
  };

  const trainPreds = train.map(predictRow);
  const testPreds = test.map(predictRow);
  const yTrain = train.map((t) => t.row.Sales as number);
  const yTest = test.map((t) => t.row.Sales as number);

  const trainMetrics = computeMetrics(yTrain, trainPreds, p + q);
  const testMetrics = computeMetrics(yTest, testPreds, p + q);

  // Regional effects summary
  const icc = Ddiag[0] / Math.max(1e-9, Ddiag[0] + sigma2);
  const regionalEffects: RegionalEffectDetail[] = groups.map((g, gi) => {
    const bg = bHat[gi];
    const randomSlopes = {} as Record<ChannelKey, number>;
    const effectiveSlopes = {} as Record<ChannelKey, number>;

    CHANNELS.forEach((ch, ci) => {
      const globalEst = beta[ci + 1] / rawScales[ci];
      const rkIdx = randomSlopeChannels.indexOf(ch);
      const dev = rkIdx >= 0 ? bg[rkIdx + 1] / rawScales[ci] : 0;
      randomSlopes[ch] = Math.round(dev * 10000) / 10000;
      effectiveSlopes[ch] = Math.round((globalEst + dev) * 10000) / 10000;
    });

    const regTestActuals: number[] = [];
    const regTestPreds: number[] = [];
    test.forEach((t, i) => {
      if (t.row.Region === g.region) {
        regTestActuals.push(yTest[i]);
        regTestPreds.push(testPreds[i]);
      }
    });

    const shrinkage = sigma2 / (sigma2 + g.y.length * Ddiag[0]);

    return {
      region: g.region,
      nObs: g.y.length,
      randomIntercept: Math.round(bg[0] * 100) / 100,
      effectiveIntercept: Math.round((globalIntercept + bg[0]) * 100) / 100,
      randomSlopes,
      effectiveSlopes,
      shrinkageFactor: Math.round(shrinkage * 1000) / 1000,
      actualMeanSales: Math.round(mean(g.y)),
      predictedMeanSales: Math.round(mean(g.indices.map((idx) => trainPreds[idx]))),
      testMetrics: computeMetrics(regTestActuals, regTestPreds, p),
    };
  });

  const randomSlopeVariances: Record<string, number> = {};
  randomSlopeChannels.forEach((ch, k) => {
    const ci = CHANNELS.indexOf(ch);
    randomSlopeVariances[ch] = Math.round((Ddiag[k + 1] / (rawScales[ci] * rawScales[ci])) * 10000) / 10000;
  });

  const predictions: PredictionPoint[] = [
    ...train.map((t, i) => ({
      date: t.row.Date,
      region: t.row.Region,
      actual: Math.round((t.row.Sales as number) * 100) / 100,
      predicted: Math.round(trainPreds[i] * 100) / 100,
      residual: Math.round((yTrain[i] - trainPreds[i]) * 100) / 100,
      split: 'train' as const,
    })),
    ...test.map((t, i) => ({
      date: t.row.Date,
      region: t.row.Region,
      actual: Math.round((t.row.Sales as number) * 100) / 100,
      predicted: Math.round(testPreds[i] * 100) / 100,
      residual: Math.round((yTest[i] - testPreds[i]) * 100) / 100,
      split: 'test' as const,
    })),
  ];

  const trainDates = train.map((t) => t.row.Date).sort();
  const testDates = test.map((t) => t.row.Date).sort();

  const explanation =
    `Unlike the Base OLS model—which forces identical baseline sales and identical channel effectiveness across every market—` +
    `the Hierarchical Mixed-Effects Model (EM/REML) partitions variance into global fixed effects and region-specific random effects ` +
    `(${regions.join(', ')}). Partial pooling shrinks noisy regional estimates toward the global mean (intraclass correlation ICC = ${(icc * 100).toFixed(1)}%), ` +
    `capturing genuine geographic differences in marketing responsiveness without overfitting small regions.`;

  return {
    datasetId: opts.datasetId,
    modelType: 'hierarchical_mixed_lm',
    trainRatio,
    useTransformed,
    randomSlopeChannels,
    adstockRates,
    saturationHalfSat,
    saturationShape,
    trainRange: { start: trainDates[0], end: trainDates[trainDates.length - 1], count: train.length },
    testRange: { start: testDates[0], end: testDates[testDates.length - 1], count: test.length },
    converged,
    iterations,
    logLikelihood: Math.round(prevLogLik * 100) / 100,
    residualVariance: Math.round(sigma2 * 100) / 100,
    randomInterceptVariance: Math.round(Ddiag[0] * 100) / 100,
    randomSlopeVariances,
    icc: Math.round(icc * 10000) / 10000,
    globalIntercept: Math.round(globalIntercept * 100) / 100,
    globalCoefficients,
    regionalEffects,
    trainMetrics,
    testMetrics,
    predictions,
    explanation,
    trainedAt: new Date().toISOString(),
  };
}
