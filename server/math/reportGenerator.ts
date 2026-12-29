import {
  CHANNELS,
  CHANNEL_LABELS,
  type BaseModelResult,
  type BudgetOptimizationResult,
  type ContributionResult,
  type DatasetMetadata,
  type HierarchicalModelResult,
  type ModelComparisonResult,
  type PreprocessingResult,
} from '../types.ts';

export function buildModelComparison(
  datasetId: number,
  base: BaseModelResult | null,
  hier: HierarchicalModelResult | null
): ModelComparisonResult {
  const hasBase = !!base;
  const hasHierarchical = !!hier;

  if (!hasBase && !hasHierarchical) {
    return {
      datasetId,
      hasBase: false,
      hasHierarchical: false,
      sameSplit: false,
      splitInfo: null,
      base: null,
      hierarchical: null,
      winner: null,
      winnerLabel: 'Not yet evaluated',
      explanation: 'Train both the Base OLS Model and the Hierarchical Mixed-Effects Model to run an out-of-sample comparison.',
      channelComparison: [],
    };
  }

  const sameSplit =
    hasBase &&
    hasHierarchical &&
    base!.trainRange.end === hier!.trainRange.end &&
    base!.testRange.count === hier!.testRange.count;

  const ref = hier ?? base!;
  const splitInfo = {
    trainRatio: ref.trainRatio,
    trainPeriod: `${ref.trainRange.start} to ${ref.trainRange.end}`,
    testPeriod: `${ref.testRange.start} to ${ref.testRange.end}`,
    trainCount: ref.trainRange.count,
    testCount: ref.testRange.count,
  };

  let winner: ModelComparisonResult['winner'] = null;
  let winnerLabel = 'Train both models to compare';
  let explanation = '';

  if (hasBase && hasHierarchical) {
    const bRmse = base!.testMetrics.rmse;
    const hRmse = hier!.testMetrics.rmse;
    const bR2 = base!.testMetrics.r2;
    const hR2 = hier!.testMetrics.r2;

    if (Math.abs(bRmse - hRmse) < 1e-2) {
      winner = 'tie';
      winnerLabel = 'Statistical Tie';
      explanation = `Both models achieve nearly identical chronological holdout error (RMSE ≈ ${Math.round(bRmse).toLocaleString()}, R² ≈ ${bR2.toFixed(3)}).`;
    } else if (hRmse < bRmse) {
      winner = 'hierarchical';
      winnerLabel = 'Hierarchical MixedLM';
      const rmseGainPct = ((bRmse - hRmse) / bRmse) * 100;
      const r2Gain = hR2 - bR2;
      explanation = `On the chronological holdout set, the Hierarchical Mixed-Effects Model outperforms the Base OLS Model—reducing RMSE by ${rmseGainPct.toFixed(1)}% (${Math.round(bRmse).toLocaleString()} → ${Math.round(hRmse).toLocaleString()}) and changing test R² by ${r2Gain >= 0 ? '+' : ''}${r2Gain.toFixed(3)} (${bR2.toFixed(3)} → ${hR2.toFixed(3)}). Partial pooling across regions (${hier!.regionalEffects.map((r) => r.region).join(', ')}) captures genuine market heterogeneity that a single pooled regression misses.`;
    } else {
      winner = 'base';
      winnerLabel = 'Base OLS Model';
      const rmseGainPct = ((hRmse - bRmse) / hRmse) * 100;
      explanation = `On the chronological holdout set, the simpler Base OLS Model achieves ${rmseGainPct.toFixed(1)}% lower RMSE (${Math.round(hRmse).toLocaleString()} → ${Math.round(bRmse).toLocaleString()}) and R² of ${bR2.toFixed(3)} vs ${hR2.toFixed(3)}. This indicates regional slopes may be relatively homogeneous or additional per-region data is needed to justify random slopes.`;
    }
  } else if (hasBase) {
    explanation = `Base OLS Model is trained (Test R² = ${base!.testMetrics.r2.toFixed(3)}, RMSE = ${Math.round(base!.testMetrics.rmse).toLocaleString()}). Train the Hierarchical Model to enable side-by-side comparison.`;
  } else {
    explanation = `Hierarchical MixedLM is trained (Test R² = ${hier!.testMetrics.r2.toFixed(3)}, RMSE = ${Math.round(hier!.testMetrics.rmse).toLocaleString()}). Train the Base Model to enable side-by-side comparison.`;
  }

  const channelComparison = CHANNELS.map((ch, idx) => {
    const baseSlope = base ? base.coefficients[idx].estimate : 0;
    const globalHierarchicalSlope = hier ? hier.globalCoefficients[idx].estimate : 0;
    const regSlopes = hier ? hier.regionalEffects.map((r) => r.effectiveSlopes[ch]) : [];
    return {
      channel: ch,
      label: CHANNEL_LABELS[ch],
      baseSlope,
      globalHierarchicalSlope,
      regionalMin: regSlopes.length ? Math.min(...regSlopes) : 0,
      regionalMax: regSlopes.length ? Math.max(...regSlopes) : 0,
    };
  });

  return {
    datasetId,
    hasBase,
    hasHierarchical,
    sameSplit,
    splitInfo,
    base: base ? { train: base.trainMetrics, test: base.testMetrics } : null,
    hierarchical: hier ? { train: hier.trainMetrics, test: hier.testMetrics } : null,
    winner,
    winnerLabel,
    explanation,
    channelComparison,
  };
}

export function generateFullReport(params: {
  dataset: DatasetMetadata;
  preprocessing: PreprocessingResult | null;
  baseModel: BaseModelResult | null;
  hierModel: HierarchicalModelResult | null;
  comparison: ModelComparisonResult;
  contribution: ContributionResult | null;
  optimization: BudgetOptimizationResult | null;
}) {
  const { dataset, preprocessing, baseModel, hierModel, comparison, contribution, optimization } = params;

  const insights: string[] = [];

  if (contribution) {
    const sorted = [...contribution.channels].sort((a, b) => b.roas - a.roas);
    if (sorted.length >= 2) {
      insights.push(
        `Highest marginal efficiency channel is ${sorted[0].label} with an estimated ROAS of ${sorted[0].roas.toFixed(2)}x (${sorted[0].contributionShareOfIncrementalPct.toFixed(1)}% of incremental media sales on ${sorted[0].spendSharePct.toFixed(1)}% of spend), compared with ${sorted[sorted.length - 1].label} at ${sorted[sorted.length - 1].roas.toFixed(2)}x.`
      );
    }
    insights.push(
      `Baseline demand accounts for ${contribution.baselineSharePct.toFixed(1)}% of predicted sales (${contribution.baselineSales.toLocaleString()}), while paid marketing channels drive ${contribution.incrementalSharePct.toFixed(1)}% (${contribution.incrementalSales.toLocaleString()}).`
    );
  }

  if (comparison.hasBase && comparison.hasHierarchical) {
    insights.push(
      `Out-of-sample chronological testing favors the ${comparison.winnerLabel}. ${comparison.winner === 'hierarchical' ? 'Regional random effects meaningfully explain variance across geographies.' : 'Global pooled parameters remain competitive on holdout weeks.'}`
    );
  }

  if (optimization && optimization.status !== 'infeasible') {
    const topIncrease = [...optimization.channels].sort((a, b) => b.deltaBudget - a.deltaBudget)[0];
    const topCut = [...optimization.channels].sort((a, b) => a.deltaBudget - b.deltaBudget)[0];
    insights.push(
      `Reallocating the ${optimization.totalOptimizedBudget.toLocaleString()} budget shifts funds primarily from ${topCut.label} (${topCut.deltaBudget >= 0 ? '+' : ''}${Math.round(topCut.deltaBudget).toLocaleString()}) toward ${topIncrease.label} (+${Math.round(topIncrease.deltaBudget).toLocaleString()}), projecting +${optimization.expectedIncrementalSales.toLocaleString()} incremental sales (+${optimization.expectedLiftPct.toFixed(2)}% lift).`
    );
  }

  if (hierModel) {
    insights.push(
      `Regional intraclass correlation (ICC) is ${(hierModel.icc * 100).toFixed(1)}%, quantifying the share of residual sales variance attributable to persistent market-level differences.`
    );
  }

  const conclusion =
    optimization && optimization.status !== 'infeasible'
      ? `Based on ${dataset.rowCount.toLocaleString()} observations across ${dataset.regions.length} region(s) (${dataset.dateStart} to ${dataset.dateEnd}), adopting the ${comparison.winner === 'hierarchical' ? 'Hierarchical Mixed-Effects' : 'selected'} model's constrained budget plan is projected to grow expected sales from ${optimization.expectedSalesBefore.toLocaleString()} to ${optimization.expectedSalesAfter.toLocaleString()} (+${optimization.expectedLiftPct.toFixed(2)}%) with zero additional total spend. Validate recommendations with controlled geo-lift tests before executing major budget shifts.`
      : `Analysis covers ${dataset.rowCount.toLocaleString()} observations across ${dataset.regions.length} region(s). Run budget optimization to generate concrete reallocation recommendations.`;

  return {
    title: `Marketing Mix Modeling Executive Report — ${dataset.name}`,
    generatedAt: new Date().toISOString(),
    datasetOverview: {
      name: dataset.name,
      source: dataset.source,
      rowCount: dataset.rowCount,
      columnCount: dataset.columnCount,
      regions: dataset.regions,
      dateRange: `${dataset.dateStart} to ${dataset.dateEnd}`,
      isCleaned: dataset.isCleaned,
      missingCells: dataset.validation.totalMissing,
      duplicateRows: dataset.validation.duplicateRows,
    },
    preprocessingSummary: preprocessing
      ? {
          beforeRows: preprocessing.before.rowCount,
          afterRows: preprocessing.after.rowCount,
          removedRows: preprocessing.removedRows,
          imputedCells: preprocessing.imputedCells,
          cappedOutliers: preprocessing.cappedOutliers,
          applyAdstock: preprocessing.params.applyAdstock,
          applySaturation: preprocessing.params.applySaturation,
          missingStrategy: preprocessing.params.missingStrategy,
          outlierStrategy: preprocessing.params.outlierStrategy,
        }
      : null,
    baseModelSummary: baseModel
      ? {
          equation: baseModel.equation,
          intercept: baseModel.intercept,
          useTransformed: baseModel.useTransformed,
          trainR2: baseModel.trainMetrics.r2,
          testR2: baseModel.testMetrics.r2,
          testRmse: baseModel.testMetrics.rmse,
          testMae: baseModel.testMetrics.mae,
          testMape: baseModel.testMetrics.mape,
          coefficients: baseModel.coefficients,
        }
      : null,
    hierarchicalModelSummary: hierModel
      ? {
          globalIntercept: hierModel.globalIntercept,
          useTransformed: hierModel.useTransformed,
          icc: hierModel.icc,
          converged: hierModel.converged,
          iterations: hierModel.iterations,
          trainR2: hierModel.trainMetrics.r2,
          testR2: hierModel.testMetrics.r2,
          testRmse: hierModel.testMetrics.rmse,
          testMae: hierModel.testMetrics.mae,
          testMape: hierModel.testMetrics.mape,
          globalCoefficients: hierModel.globalCoefficients,
          regionalEffects: hierModel.regionalEffects,
        }
      : null,
    modelComparison: comparison,
    contribution,
    optimization,
    insights,
    conclusion,
  };
}
