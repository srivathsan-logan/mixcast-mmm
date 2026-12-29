import type {
  AiAnalysisFocus,
  AiAnalysisRecord,
  AiAnalysisSnapshot,
  AiChatMessage,
  AppSettings,
  BaseModelResult,
  BudgetOptimizationInput,
  BudgetOptimizationResult,
  ChannelKey,
  ContributionResult,
  DashboardSummaryResponse,
  DatasetMetadata,
  EdaResponse,
  HierarchicalModelResult,
  MarketingRow,
  ModelComparisonResult,
  PreprocessingParams,
  PreprocessingResult,
  DataQualityStats,
} from '../types.ts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const api = {
  health: () => request<{ status: string; activeDatasetName: string | null }>('/api/health'),

  getDashboardSummary: () => request<DashboardSummaryResponse>('/api/dashboard/summary'),

  // Dataset Management
  listDatasets: () => request<{ datasets: DatasetMetadata[]; activeId: number | null }>('/api/dataset/list'),
  selectDataset: (id: number) => postJson<{ dataset: DatasetMetadata }>(`/api/dataset/select/${id}`, {}),
  deleteDataset: (id: number) => request<{ deleted: boolean }>(`/api/dataset/${id}`, { method: 'DELETE' }),
  generateSample: (payload: { weeks?: number; includeQualityIssues?: boolean; seed?: number }) =>
    postJson<{ message: string; dataset: DatasetMetadata }>('/api/dataset/generate-sample', payload),
  inspectUpload: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{
      filename: string;
      rowCount: number;
      columns: string[];
      preview: Array<Record<string, unknown>>;
    }>('/api/dataset/inspect', { method: 'POST', body: fd });
  },
  uploadDataset: async (file: File, mapping: Record<string, string>, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mapping', JSON.stringify(mapping));
    if (name) fd.append('name', name);
    return request<{ message: string; dataset: DatasetMetadata }>('/api/upload-dataset', {
      method: 'POST',
      body: fd,
    });
  },
  previewDataset: (params: { search?: string; region?: string; version?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.region) qs.set('region', params.region);
    if (params.version) qs.set('version', params.version);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    return request<{
      dataset: DatasetMetadata;
      totalFiltered: number;
      offset: number;
      limit: number;
      rows: MarketingRow[];
      quality: DataQualityStats;
    }>(`/api/dataset/preview?${qs.toString()}`);
  },

  // Preprocessing
  getLatestPreprocessing: () =>
    request<{
      latest: PreprocessingResult | null;
      rawQuality: DataQualityStats;
      autoHalfSat: Record<ChannelKey, number>;
    }>('/api/preprocess/latest'),
  runPreprocessing: (params: Partial<PreprocessingParams>) =>
    postJson<PreprocessingResult>('/api/preprocess', params),

  // EDA
  runEda: (filter: { regions?: string[]; dateStart?: string; dateEnd?: string; channel?: ChannelKey }) =>
    postJson<EdaResponse>('/api/eda', filter),

  // Base Model
  getLatestBaseModel: () => request<{ model: BaseModelResult | null }>('/api/model/base/latest'),
  trainBaseModel: (payload: {
    trainRatio: number;
    useTransformed: boolean;
    adstockRates?: Record<ChannelKey, number>;
    saturationShape?: Record<ChannelKey, number>;
  }) => postJson<BaseModelResult>('/api/train/base-model', payload),
  predictBaseModel: (spend: Record<ChannelKey, number>) =>
    postJson<{ predictedSales: number; baseline: number; breakdown: Record<ChannelKey, number> }>(
      '/api/model/base/predict',
      spend
    ),

  // Hierarchical Model
  getLatestHierarchicalModel: () =>
    request<{ model: HierarchicalModelResult | null }>('/api/model/hierarchical/latest'),
  trainHierarchicalModel: (payload: {
    trainRatio: number;
    useTransformed: boolean;
    randomSlopeChannels: ChannelKey[];
    adstockRates?: Record<ChannelKey, number>;
    saturationShape?: Record<ChannelKey, number>;
  }) => postJson<HierarchicalModelResult>('/api/train/hierarchical-model', payload),

  // Comparison & Contribution
  compareModels: () => request<ModelComparisonResult>('/api/model/compare'),
  getContribution: (model?: 'base' | 'hierarchical') =>
    request<ContributionResult>(`/api/marketing/contribution${model ? `?model=${model}` : ''}`),

  // Budget Optimizer
  getLatestBudget: () =>
    request<{
      optimization: BudgetOptimizationResult | null;
      regions: string[];
      hasBase: boolean;
      hasHierarchical: boolean;
    }>('/api/budget/latest'),
  optimizeBudget: (input: BudgetOptimizationInput) =>
    postJson<BudgetOptimizationResult>('/api/budget/optimize', input),

  // Reports & History
  generateReport: (save = false) =>
    request<Record<string, any>>(`/api/report/generate${save ? '?save=true' : ''}`),
  getHistory: () =>
    request<{
      models: Array<{ id: number; modelType: string; testR2: number; testRmse: number; testMae: number; createdAt: string }>;
      optimizations: Array<{
        id: number;
        modelType: string;
        targetRegion: string;
        totalBudget: number;
        objective: string;
        expectedSalesBefore: number;
        expectedSalesAfter: number;
        createdAt: string;
      }>;
      reports: Array<{ id: number; title: string; createdAt: string }>;
    }>('/api/history'),
  resetAnalysis: () => postJson<{ reset: boolean; message: string }>('/api/analysis/reset', {}),

  // AI Sales & Media Analyst
  getLatestAiAnalysis: () =>
    request<{ analysis: AiAnalysisRecord | null; snapshot: AiAnalysisSnapshot }>('/api/ai/latest'),
  generateAiAnalysis: (payload: { focus?: AiAnalysisFocus; targetBudget?: number | null }) =>
    postJson<{ analysis: AiAnalysisRecord }>('/api/ai/analyze', payload),
  askAiAnalyst: (payload: { question: string; history: AiChatMessage[]; targetBudget?: number | null }) =>
    postJson<{ answer: string; createdAt: string }>('/api/ai/ask', payload),

  // Settings
  getSettings: () => request<AppSettings>('/api/settings'),
  saveSettings: (settings: AppSettings) => postJson<AppSettings>('/api/settings', settings),
};
