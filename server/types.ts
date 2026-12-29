export const CHANNELS = ['TV_Spend', 'Social_Media', 'Google_Ads', 'Newspaper'] as const;
export type ChannelKey = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<ChannelKey, string> = {
  TV_Spend: 'TV',
  Social_Media: 'Social Media',
  Google_Ads: 'Google Ads',
  Newspaper: 'Newspaper',
};

export interface MarketingRow {
  rowIndex: number;
  Date: string;
  Region: string;
  TV_Spend: number | null;
  Social_Media: number | null;
  Google_Ads: number | null;
  Newspaper: number | null;
  Sales: number | null;
}

export interface DatasetMetadata {
  id: number;
  name: string;
  source: 'synthetic' | 'upload';
  originalFilename: string | null;
  rowCount: number;
  columnCount: number;
  regions: string[];
  dateStart: string;
  dateEnd: string;
  columns: { name: string; type: string; missing: number }[];
  validation: ValidationSummary;
  isCleaned: boolean;
  createdAt: string;
}

export interface ValidationSummary {
  missingValues: Record<string, number>;
  totalMissing: number;
  duplicateRows: number;
  invalidDates: number;
  negativeSpends: number;
  regionCounts: Record<string, number>;
  warnings: string[];
  errors: string[];
  isValid: boolean;
}

export interface PreprocessingParams {
  missingStrategy: 'none' | 'mean' | 'median' | 'ffill' | 'drop';
  removeDuplicates: boolean;
  outlierStrategy: 'none' | 'cap' | 'remove';
  iqrMultiplier: number;
  scaling: 'none' | 'standard' | 'minmax';
  applyAdstock: boolean;
  applySaturation: boolean;
  adstockRates: Record<ChannelKey, number>;
  saturationHalfSat: Record<ChannelKey, number>;
  saturationShape: Record<ChannelKey, number>;
}

export interface DataQualityStats {
  rowCount: number;
  totalMissing: number;
  missingByColumn: Record<string, number>;
  duplicateCount: number;
  outlierCount: number;
  outliersByColumn: Record<string, number>;
  means: Record<string, number>;
  stds: Record<string, number>;
}

export interface PreprocessingResult {
  datasetId: number;
  params: PreprocessingParams;
  before: DataQualityStats;
  after: DataQualityStats;
  cleanedRowCount: number;
  removedRows: number;
  imputedCells: number;
  cappedOutliers: number;
  regionEncoding: { region: string; code: number; count: number }[];
  previewRows: MarketingRow[];
  transformedPreview: Array<Record<string, string | number>>;
  message: string;
  appliedAt: string;
}

export interface RegressionMetrics {
  r2: number;
  adjR2: number;
  rmse: number;
  mae: number;
  mape: number | null;
  mapeNote: string | null;
  nObs: number;
}

export interface CoefficientDetail {
  feature: string;
  label: string;
  estimate: number;
  stdError: number;
  tStat: number;
  pValue: number;
  ciLower: number;
  ciUpper: number;
  interpretation: string;
}

export interface PredictionPoint {
  date: string;
  region: string;
  actual: number;
  predicted: number;
  residual: number;
  split: 'train' | 'test';
}

export interface BaseModelResult {
  datasetId: number;
  modelType: 'base_ols';
  trainRatio: number;
  useTransformed: boolean;
  adstockRates: Record<ChannelKey, number>;
  saturationHalfSat: Record<ChannelKey, number>;
  saturationShape: Record<ChannelKey, number>;
  featureMeans: Record<ChannelKey, number>;
  featureScales: Record<ChannelKey, number>;
  trainRange: { start: string; end: string; count: number };
  testRange: { start: string; end: number | string; count: number };
  intercept: number;
  coefficients: CoefficientDetail[];
  trainMetrics: RegressionMetrics;
  testMetrics: RegressionMetrics;
  equation: string;
  predictions: PredictionPoint[];
  residualStats: {
    mean: number;
    std: number;
    durbinWatson: number;
  };
  trainedAt: string;
}

export interface RegionalEffectDetail {
  region: string;
  nObs: number;
  randomIntercept: number;
  effectiveIntercept: number;
  randomSlopes: Record<ChannelKey, number>;
  effectiveSlopes: Record<ChannelKey, number>;
  shrinkageFactor: number;
  actualMeanSales: number;
  predictedMeanSales: number;
  testMetrics: RegressionMetrics;
}

export interface HierarchicalModelResult {
  datasetId: number;
  modelType: 'hierarchical_mixed_lm';
  trainRatio: number;
  useTransformed: boolean;
  randomSlopeChannels: ChannelKey[];
  adstockRates: Record<ChannelKey, number>;
  saturationHalfSat: Record<ChannelKey, number>;
  saturationShape: Record<ChannelKey, number>;
  trainRange: { start: string; end: string; count: number };
  testRange: { start: string; end: string; count: number };
  converged: boolean;
  iterations: number;
  logLikelihood: number;
  residualVariance: number;
  randomInterceptVariance: number;
  randomSlopeVariances: Record<string, number>;
  icc: number;
  globalIntercept: number;
  globalCoefficients: CoefficientDetail[];
  regionalEffects: RegionalEffectDetail[];
  trainMetrics: RegressionMetrics;
  testMetrics: RegressionMetrics;
  predictions: PredictionPoint[];
  explanation: string;
  trainedAt: string;
}

export interface ModelComparisonResult {
  datasetId: number;
  hasBase: boolean;
  hasHierarchical: boolean;
  sameSplit: boolean;
  splitInfo: {
    trainRatio: number;
    trainPeriod: string;
    testPeriod: string;
    trainCount: number;
    testCount: number;
  } | null;
  base: {
    train: RegressionMetrics;
    test: RegressionMetrics;
  } | null;
  hierarchical: {
    train: RegressionMetrics;
    test: RegressionMetrics;
  } | null;
  winner: 'base' | 'hierarchical' | 'tie' | null;
  winnerLabel: string;
  explanation: string;
  channelComparison: Array<{
    channel: ChannelKey;
    label: string;
    baseSlope: number;
    globalHierarchicalSlope: number;
    regionalMin: number;
    regionalMax: number;
  }>;
}

export interface ContributionResult {
  datasetId: number;
  modelUsed: 'base' | 'hierarchical';
  totalSales: number;
  totalPredictedSales: number;
  baselineSales: number;
  baselineSharePct: number;
  incrementalSales: number;
  incrementalSharePct: number;
  totalMarketingSpend: number;
  overallRoas: number;
  overallRoiPct: number;
  channels: Array<{
    channel: ChannelKey;
    label: string;
    spend: number;
    spendSharePct: number;
    contribution: number;
    contributionShareOfTotalPct: number;
    contributionShareOfIncrementalPct: number;
    roas: number;
    roiPct: number;
  }>;
  regionalBreakdown: Array<{
    region: string;
    baseline: number;
    TV_Spend: number;
    Social_Media: number;
    Google_Ads: number;
    Newspaper: number;
    totalPredicted: number;
    totalSpend: number;
  }>;
  assumptions: string[];
}

export interface BudgetOptimizationInput {
  totalBudget: number;
  minBudgets: Record<ChannelKey, number>;
  maxBudgets: Record<ChannelKey, number>;
  modelType: 'base' | 'hierarchical';
  targetRegion: string; // 'ALL' or region name
  objective: 'sales' | 'revenue' | 'roi';
  revenueMultiplier: number; // e.g. 1.0 if Sales is already dollars, or unit price
  initialAllocation?: Record<ChannelKey, number>;
}

export interface ChannelAllocationRow {
  channel: ChannelKey;
  label: string;
  initialBudget: number;
  optimizedBudget: number;
  deltaBudget: number;
  deltaPct: number;
  minBudget: number;
  maxBudget: number;
  expectedSalesInitial: number;
  expectedSalesOptimized: number;
  marginalReturn: number;
  boundStatus: 'at_min' | 'at_max' | 'interior';
  adstockRate: number;
  halfSaturation: number;
}

export interface BudgetOptimizationResult {
  id?: number;
  datasetId: number;
  input: BudgetOptimizationInput;
  status: 'optimal' | 'infeasible' | 'converged_tolerance';
  message: string;
  iterations: number;
  kktResidual: number;
  totalInitialBudget: number;
  totalOptimizedBudget: number;
  expectedSalesBefore: number;
  expectedSalesAfter: number;
  expectedIncrementalSales: number;
  expectedLiftPct: number;
  expectedRevenueBefore: number;
  expectedRevenueAfter: number;
  expectedRoiBeforePct: number;
  expectedRoiAfterPct: number;
  channels: ChannelAllocationRow[];
  responseCurves: Array<{
    channel: ChannelKey;
    label: string;
    points: Array<{ spend: number; response: number; marginal: number }>;
  }>;
  createdAt: string;
}

export interface AppSettings {
  currencySymbol: string;
  defaultTrainRatio: number;
  defaultRevenueMultiplier: number;
  defaultModelPreference: 'base' | 'hierarchical';
  defaultAdstockRates: Record<ChannelKey, number>;
  defaultSaturationShape: Record<ChannelKey, number>;
}

export type AiAnalysisFocus = 'overall' | 'media_winner' | 'budget_plan' | 'regional';

export interface AiAnalysisSnapshot {
  datasetName: string;
  rowCount: number;
  dateStart: string;
  dateEnd: string;
  regions: string[];
  totalSales: number;
  avgSales: number;
  totalSpend: number;
  salesToSpendRatio: number;
  salesTrendPct: number | null;
  bestChannelKey: ChannelKey;
  bestChannelLabel: string;
  bestChannelMetricLabel: string;
  modelUsed: 'hierarchical' | 'base' | 'eda_only';
  modelR2: number | null;
  overallRoas: number | null;
  targetBudget: number | null;
  expectedLiftPct: number | null;
  channels: Array<{
    channel: ChannelKey;
    label: string;
    spend: number;
    spendSharePct: number;
    contribution: number | null;
    contributionSharePct: number | null;
    roas: number | null;
    roiPct: number | null;
    corrWithSales: number;
    currentBudgetSharePct: number;
    optimizedBudgetSharePct: number | null;
    optimizedBudget: number | null;
    deltaPct: number | null;
    marginalReturn: number | null;
  }>;
  regionsBreakdown: Array<{
    region: string;
    totalSales: number;
    totalSpend: number;
    salesToSpendRatio: number;
  }>;
}

export interface AiAnalysisBrief {
  headline: string;
  executiveSummary: string;
  salesPerformance: {
    trendDirection: 'up' | 'flat' | 'down';
    summary: string;
    keyDrivers: string[];
  };
  mediaVerdict: {
    bestChannel: string;
    summary: string;
    rankings: Array<{
      channel: string;
      verdict: 'scale' | 'maintain' | 'optimize' | 'reduce';
      efficiencyScore: number;
      whyItPerforms: string;
      riskOrLimit: string;
    }>;
  };
  budgetPlaybook: {
    strategySummary: string;
    expectedOutcome: string;
    allocations: Array<{
      channel: string;
      action: 'increase' | 'hold' | 'decrease';
      recommendedSharePct: number;
      recommendedAmount: number | null;
      rationale: string;
    }>;
    actionSteps: string[];
  };
  regionalInsights: {
    summary: string;
    highlights: Array<{
      region: string;
      takeaway: string;
    }>;
  };
  watchouts: string[];
}

export interface AiAnalysisRecord {
  id: number;
  datasetId: number;
  focus: AiAnalysisFocus;
  targetBudget: number | null;
  modelName: string;
  brief: AiAnalysisBrief;
  snapshot: AiAnalysisSnapshot;
  createdAt: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

