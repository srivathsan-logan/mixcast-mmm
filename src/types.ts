export {
  CHANNELS,
  CHANNEL_LABELS,
  type ChannelKey,
  type MarketingRow,
  type DatasetMetadata,
  type ValidationSummary,
  type PreprocessingParams,
  type DataQualityStats,
  type PreprocessingResult,
  type RegressionMetrics,
  type CoefficientDetail,
  type PredictionPoint,
  type BaseModelResult,
  type RegionalEffectDetail,
  type HierarchicalModelResult,
  type ModelComparisonResult,
  type ContributionResult,
  type BudgetOptimizationInput,
  type ChannelAllocationRow,
  type BudgetOptimizationResult,
  type AppSettings,
  type AiAnalysisFocus,
  type AiAnalysisSnapshot,
  type AiAnalysisBrief,
  type AiAnalysisRecord,
  type AiChatMessage,
} from '../server/types.ts';

export type PageKey =
  | 'dashboard'
  | 'datasets'
  | 'preprocessing'
  | 'eda'
  | 'base-model'
  | 'hierarchical-model'
  | 'comparison'
  | 'contribution'
  | 'budget'
  | 'ai-analysis'
  | 'reports'
  | 'settings';

export interface DashboardSummaryResponse {
  dataset: import('../server/types.ts').DatasetMetadata;
  kpis: {
    totalSpend: number;
    totalSales: number;
    avgSales: number;
    bestChannelLabel: string;
    bestChannelCorr: number;
    baseR2: number | null;
    hierR2: number | null;
    optimizedBudget: number | null;
    predictedSales: number | null;
  };
  salesTrend: Array<{
    Date: string;
    Sales: number;
    TotalSpend: number;
    TV_Spend: number;
    Social_Media: number;
    Google_Ads: number;
    Newspaper: number;
  }>;
  channelTotals: Array<{
    channel: import('../server/types.ts').ChannelKey;
    label: string;
    totalSpend: number;
    avgSpend: number;
    corrWithSales: number;
  }>;
  regionalPerformance: Array<{
    region: string;
    totalSales: number;
    avgSales: number;
    totalSpend: number;
    TV_Spend: number;
    Social_Media: number;
    Google_Ads: number;
    Newspaper: number;
    salesToSpendRatio: number;
  }>;
  scatterSample: Array<{ date: string; spend: number; sales: number }>;
}

export interface EdaResponse {
  dataset: import('../server/types.ts').DatasetMetadata;
  rowCount: number;
  kpis: {
    totalSpend: number;
    totalSales: number;
    avgSales: number;
    bestChannelLabel: string;
    bestChannelCorr: number;
  };
  correlationMatrix: Array<{ row: string; rowLabel: string; values: Record<string, number> }>;
  salesTrend: DashboardSummaryResponse['salesTrend'];
  channelTotals: DashboardSummaryResponse['channelTotals'];
  regionalPerformance: DashboardSummaryResponse['regionalPerformance'];
  selectedChannel: import('../server/types.ts').ChannelKey;
  distribution: Array<{ binLabel: string; rangeStart: number; rangeEnd: number; count: number }>;
  scatter: Array<{ date: string; region: string; spend: number; sales: number }>;
  boxPlots: Array<{
    field: string;
    label: string;
    min: number;
    q1: number;
    median: number;
    q3: number;
    max: number;
    lowerWhisker: number;
    upperWhisker: number;
    outlierCount: number;
  }>;
}
