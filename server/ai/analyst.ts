import { GoogleGenAI } from '@google/genai';
import {
  CHANNEL_LABELS,
  CHANNELS,
  type AiAnalysisBrief,
  type AiAnalysisFocus,
  type AiAnalysisSnapshot,
  type AiChatMessage,
  type BaseModelResult,
  type BudgetOptimizationResult,
  type ContributionResult,
  type DatasetMetadata,
  type HierarchicalModelResult,
  type MarketingRow,
} from '../types.ts';
import { computeEda } from '../math/eda.ts';

export const AI_ANALYST_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'AI Analysis requires GEMINI_API_KEY to be configured on the server. Please add or verify your key in Settings > Secrets.'
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'The Gemini API key was rejected or lacks permission. Please verify your key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API quota limit reached. Please wait a moment and try again, or check your billing quota in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: raw || 'Unable to generate AI analysis right now. Please try again.',
  };
}

function computeSalesTrendPct(salesTrend: Array<{ Sales: number }>): number | null {
  if (salesTrend.length < 4) return null;
  const mid = Math.floor(salesTrend.length / 2);
  const firstHalf = salesTrend.slice(0, mid);
  const secondHalf = salesTrend.slice(mid);
  const avg1 = firstHalf.reduce((acc, d) => acc + d.Sales, 0) / firstHalf.length;
  const avg2 = secondHalf.reduce((acc, d) => acc + d.Sales, 0) / secondHalf.length;
  if (avg1 <= 0) return null;
  return ((avg2 - avg1) / avg1) * 100;
}

export function buildAiAnalysisSnapshot(params: {
  dataset: DatasetMetadata;
  rows: MarketingRow[];
  baseModel: BaseModelResult | null;
  hierModel: HierarchicalModelResult | null;
  contribution: ContributionResult | null;
  optimization: BudgetOptimizationResult | null;
  targetBudget?: number | null;
}): AiAnalysisSnapshot {
  const { dataset, rows, baseModel, hierModel, contribution, optimization } = params;
  const eda = computeEda(rows, {});

  const totalSpend = eda.kpis.totalSpend;
  const totalSales = eda.kpis.totalSales;
  const salesToSpendRatio = totalSpend > 0 ? totalSales / totalSpend : 0;
  const salesTrendPct = computeSalesTrendPct(eda.salesTrend);

  const modelUsed: 'hierarchical' | 'base' | 'eda_only' = contribution
    ? contribution.modelUsed
    : hierModel
    ? 'hierarchical'
    : baseModel
    ? 'base'
    : 'eda_only';

  const activeModel =
    modelUsed === 'hierarchical' ? hierModel : modelUsed === 'base' ? baseModel : null;

  const totalOptBudget =
    optimization && optimization.totalOptimizedBudget > 0
      ? optimization.totalOptimizedBudget
      : null;

  const effectiveTargetBudget =
    params.targetBudget && params.targetBudget > 0
      ? params.targetBudget
      : totalOptBudget;

  const channels = CHANNELS.map((channel) => {
    const edaCh = eda.channelTotals.find((c) => c.channel === channel);
    const contribCh = contribution?.channels.find((c) => c.channel === channel);
    const optCh = optimization?.channels.find((c) => c.channel === channel);

    const spend = contribCh ? contribCh.spend : edaCh?.totalSpend ?? 0;
    const spendSharePct =
      totalSpend > 0 ? (spend / totalSpend) * 100 : 0;

    return {
      channel,
      label: CHANNEL_LABELS[channel],
      spend,
      spendSharePct,
      contribution: contribCh ? contribCh.contribution : null,
      contributionSharePct: contribCh ? contribCh.contributionShareOfIncrementalPct : null,
      roas: contribCh ? contribCh.roas : null,
      roiPct: contribCh ? contribCh.roiPct : null,
      corrWithSales: edaCh?.corrWithSales ?? 0,
      currentBudgetSharePct:
        optCh && optimization && optimization.totalInitialBudget > 0
          ? (optCh.initialBudget / optimization.totalInitialBudget) * 100
          : spendSharePct,
      optimizedBudgetSharePct:
        optCh && totalOptBudget ? (optCh.optimizedBudget / totalOptBudget) * 100 : null,
      optimizedBudget: optCh ? optCh.optimizedBudget : null,
      deltaPct: optCh ? optCh.deltaPct : null,
      marginalReturn: optCh ? optCh.marginalReturn : null,
    };
  });

  // Determine winning media channel using ROAS if modeled, otherwise correlation with sales
  const bestByRoas = [...channels]
    .filter((c) => c.roas !== null && Number.isFinite(c.roas))
    .sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0))[0];
  const bestByContrib = [...channels]
    .filter((c) => c.contribution !== null && Number.isFinite(c.contribution))
    .sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0))[0];
  const bestByCorr = [...channels].sort((a, b) => b.corrWithSales - a.corrWithSales)[0];

  const winner = bestByRoas ?? bestByContrib ?? bestByCorr;
  const bestChannelMetricLabel = bestByRoas
    ? `${bestByRoas.roas!.toFixed(2)}x ROAS`
    : `r = ${winner.corrWithSales.toFixed(2)} with sales`;

  return {
    datasetName: dataset.name,
    rowCount: dataset.rowCount,
    dateStart: dataset.dateStart,
    dateEnd: dataset.dateEnd,
    regions: dataset.regions,
    totalSales,
    avgSales: eda.kpis.avgSales,
    totalSpend,
    salesToSpendRatio,
    salesTrendPct,
    bestChannelKey: winner.channel,
    bestChannelLabel: winner.label,
    bestChannelMetricLabel,
    modelUsed,
    modelR2: activeModel ? activeModel.testMetrics.r2 : null,
    overallRoas: contribution ? contribution.overallRoas : null,
    targetBudget: effectiveTargetBudget,
    expectedLiftPct: optimization ? optimization.expectedLiftPct : null,
    channels,
    regionsBreakdown: eda.regionalPerformance.map((r) => ({
      region: r.region,
      totalSales: r.totalSales,
      totalSpend: r.totalSpend,
      salesToSpendRatio: r.salesToSpendRatio,
    })),
  };
}

function formatSnapshotContext(
  snapshot: AiAnalysisSnapshot,
  currencySymbol: string,
  contribution: ContributionResult | null,
  optimization: BudgetOptimizationResult | null
): string {
  const money = (v: number | null | undefined) =>
    v === null || v === undefined || !Number.isFinite(v)
      ? 'N/A'
      : `${currencySymbol}${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

  const lines: string[] = [
    `Dataset: ${snapshot.datasetName}`,
    `Rows: ${snapshot.rowCount} | Date Range: ${snapshot.dateStart} to ${snapshot.dateEnd} | Regions: ${snapshot.regions.join(', ')}`,
    `Currency Symbol: ${currencySymbol}`,
    `Total Sales: ${money(snapshot.totalSales)} | Avg Sales per Observation: ${money(snapshot.avgSales)}`,
    `Total Marketing Spend: ${money(snapshot.totalSpend)} | Sales-to-Spend Ratio: ${snapshot.salesToSpendRatio.toFixed(2)}x`,
    `Sales Trend (second half vs first half avg): ${
      snapshot.salesTrendPct !== null ? `${snapshot.salesTrendPct >= 0 ? '+' : ''}${snapshot.salesTrendPct.toFixed(1)}%` : 'N/A'
    }`,
    `Model Basis: ${
      snapshot.modelUsed === 'hierarchical'
        ? 'Hierarchical Mixed-Effects Model'
        : snapshot.modelUsed === 'base'
        ? 'Base OLS Regression Model'
        : 'Exploratory Correlations Only (no trained model yet)'
    }${snapshot.modelR2 !== null ? ` (Test R² = ${snapshot.modelR2.toFixed(3)})` : ''}`,
  ];

  if (contribution) {
    lines.push(
      `Baseline (organic) Sales: ${money(contribution.baselineSales)} (${contribution.baselineSharePct.toFixed(1)}%) | Incremental Media Sales: ${money(contribution.incrementalSales)} (${contribution.incrementalSharePct.toFixed(1)}%) | Overall ROAS: ${contribution.overallRoas.toFixed(2)}x | Overall ROI: ${contribution.overallRoiPct.toFixed(1)}%`
    );
  }

  lines.push('', 'Channel Performance:');
  for (const ch of snapshot.channels) {
    lines.push(
      `- ${ch.label}: Spend=${money(ch.spend)} (${ch.spendSharePct.toFixed(1)}% share), CorrWithSales=${ch.corrWithSales.toFixed(3)}` +
        (ch.contribution !== null
          ? `, IncrementalContribution=${money(ch.contribution)} (${(ch.contributionSharePct ?? 0).toFixed(1)}% of incremental), ROAS=${(ch.roas ?? 0).toFixed(2)}x, ROI=${(ch.roiPct ?? 0).toFixed(1)}%`
          : '') +
        (ch.optimizedBudget !== null
          ? `, OptimizerTarget=${money(ch.optimizedBudget)} (${(ch.optimizedBudgetSharePct ?? 0).toFixed(1)}% share, delta ${(ch.deltaPct ?? 0) >= 0 ? '+' : ''}${(ch.deltaPct ?? 0).toFixed(1)}%, marginalReturn=${(ch.marginalReturn ?? 0).toFixed(3)})`
          : '')
    );
  }

  lines.push('', 'Regional Performance:');
  for (const r of snapshot.regionsBreakdown) {
    lines.push(
      `- ${r.region}: Sales=${money(r.totalSales)}, Spend=${money(r.totalSpend)}, SalesToSpend=${r.salesToSpendRatio.toFixed(2)}x`
    );
  }

  if (optimization) {
    lines.push(
      '',
      `Latest Constrained Budget Optimization (${optimization.input.modelType} model, region=${optimization.input.targetRegion}, objective=${optimization.input.objective}):`,
      `- Optimized Total Budget: ${money(optimization.totalOptimizedBudget)}`,
      `- Expected Sales Before Optimization: ${money(optimization.expectedSalesBefore)}`,
      `- Expected Sales After Optimization: ${money(optimization.expectedSalesAfter)} (${optimization.expectedLiftPct >= 0 ? '+' : ''}${optimization.expectedLiftPct.toFixed(2)}% lift)`,
      `- Expected ROI Before: ${optimization.expectedRoiBeforePct.toFixed(1)}% -> After: ${optimization.expectedRoiAfterPct.toFixed(1)}%`
    );
  }

  if (snapshot.targetBudget !== null) {
    lines.push(
      '',
      `Planning Target Budget to Allocate: ${money(snapshot.targetBudget)} (compute recommendedAmount values to sum cleanly to this target budget).`
    );
  } else {
    lines.push(
      '',
      'No specific planning target budget was supplied; set recommendedAmount to null and provide recommendedSharePct values summing to 100.'
    );
  }

  return lines.join('\n');
}

const BRIEF_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string', description: 'Short executive headline summarizing sales performance and top media takeaway.' },
    executiveSummary: { type: 'string', description: '2-3 crisp sentences explaining overall sales health, best media, and core budget move.' },
    salesPerformance: {
      type: 'object',
      properties: {
        trendDirection: { type: 'string', enum: ['up', 'flat', 'down'] },
        summary: { type: 'string', description: 'Clear explanation of total sales, averages, baseline vs incremental sales, and trend.' },
        keyDrivers: {
          type: 'array',
          items: { type: 'string' },
          description: '3 to 4 concise bullet takeaways citing exact numbers from the data.',
        },
      },
      required: ['trendDirection', 'summary', 'keyDrivers'],
    },
    mediaVerdict: {
      type: 'object',
      properties: {
        bestChannel: { type: 'string', description: 'Exact display name of the strongest media channel (e.g. TV, Social Media, Google Ads, Newspaper).' },
        summary: { type: 'string', description: 'Direct answer to which media drives better sales and why, comparing efficiency vs volume.' },
        rankings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              channel: { type: 'string' },
              verdict: { type: 'string', enum: ['scale', 'maintain', 'optimize', 'reduce'] },
              efficiencyScore: { type: 'number', description: 'Integer score from 1 to 100 based on ROAS/correlation/marginal return.' },
              whyItPerforms: { type: 'string', description: 'Short grounded explanation citing exact spend, contribution, ROAS, or correlation.' },
              riskOrLimit: { type: 'string', description: 'Key limitation such as diminishing returns, saturation, or low marginal lift.' },
            },
            required: ['channel', 'verdict', 'efficiencyScore', 'whyItPerforms', 'riskOrLimit'],
          },
        },
      },
      required: ['bestChannel', 'summary', 'rankings'],
    },
    budgetPlaybook: {
      type: 'object',
      properties: {
        strategySummary: { type: 'string', description: 'Practical guidance on how to budget future sales across channels.' },
        expectedOutcome: { type: 'string', description: 'Expected sales/ROI effect grounded in optimizer or marginal return data.' },
        allocations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              channel: { type: 'string' },
              action: { type: 'string', enum: ['increase', 'hold', 'decrease'] },
              recommendedSharePct: { type: 'number', description: 'Recommended percentage share of budget (all channels must sum to 100).' },
              recommendedAmount: { type: ['number', 'null'], description: 'Dollar amount matching recommendedSharePct of target budget, or null if no target budget.' },
              rationale: { type: 'string', description: 'Concise rationale tied directly to ROAS, marginal return, and optimizer shift.' },
            },
            required: ['channel', 'action', 'recommendedSharePct', 'recommendedAmount', 'rationale'],
          },
        },
        actionSteps: {
          type: 'array',
          items: { type: 'string' },
          description: '3 to 5 prioritized, actionable next steps for reallocating and tracking sales budget.',
        },
      },
      required: ['strategySummary', 'expectedOutcome', 'allocations', 'actionSteps'],
    },
    regionalInsights: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Overview of which regions deliver stronger sales and efficiency.' },
        highlights: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              region: { type: 'string' },
              takeaway: { type: 'string' },
            },
            required: ['region', 'takeaway'],
          },
        },
      },
      required: ['summary', 'highlights'],
    },
    watchouts: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 3 honest caveats (model fit limits, saturation, adstock lag, observational vs causal limits).',
    },
  },
  required: [
    'headline',
    'executiveSummary',
    'salesPerformance',
    'mediaVerdict',
    'budgetPlaybook',
    'regionalInsights',
    'watchouts',
  ],
};

const FOCUS_PROMPTS: Record<AiAnalysisFocus, string> = {
  overall:
    'Provide a balanced executive analysis covering overall sales performance, which media drives the best sales, and a clear future budget allocation plan.',
  media_winner:
    'Prioritize deeply comparing the 4 media channels to clearly explain which media generates the strongest sales volume and return on ad spend, and which channels are underperforming.',
  budget_plan:
    'Prioritize building a concrete, numbers-first sales budgeting plan explaining exactly how to split the budget, where to shift dollars from and to, and how to maximize incremental sales.',
  regional:
    'Prioritize explaining regional differences in sales volume and marketing efficiency while still answering which media wins overall and how to budget across channels.',
};

export async function generateSalesAiBrief(params: {
  snapshot: AiAnalysisSnapshot;
  currencySymbol: string;
  contribution: ContributionResult | null;
  optimization: BudgetOptimizationResult | null;
  focus: AiAnalysisFocus;
}): Promise<{ brief: AiAnalysisBrief; modelName: string }> {
  try {
    const ai = getGeminiClient();
    const context = formatSnapshotContext(
      params.snapshot,
      params.currencySymbol,
      params.contribution,
      params.optimization
    );

    const interaction = await ai.interactions.create({
      model: AI_ANALYST_MODEL,
      system_instruction:
        'You are a senior Marketing Mix Modeling (MMM) analyst and sales strategist. ' +
        'Write in crisp, plain, practical business language using ONLY the exact numbers provided in the dataset summary. ' +
        'Never invent metrics, years, channels, or regions not present in the context. ' +
        'Include rankings and budget allocations for all 4 channels (TV, Social Media, Google Ads, Newspaper), ' +
        'and ensure recommendedSharePct values across the 4 channels sum to 100. ' +
        'If a planning target budget is provided, set recommendedAmount for each channel to match its share of that target budget.',
      input: [
        `Analysis Focus: ${FOCUS_PROMPTS[params.focus]}`,
        '',
        'Active Dataset & MMM Results:',
        context,
        '',
        'Return the complete structured JSON analysis brief.',
      ].join('\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: BRIEF_JSON_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      throw new Error('The AI analyst returned an empty response. Please try again.');
    }

    const parsed = JSON.parse(jsonText) as AiAnalysisBrief;

    // Normalize recommendedAmount deterministically if targetBudget is set
    if (params.snapshot.targetBudget && Array.isArray(parsed.budgetPlaybook?.allocations)) {
      const shareSum = parsed.budgetPlaybook.allocations.reduce(
        (acc, a) => acc + (Number(a.recommendedSharePct) || 0),
        0
      );
      if (shareSum > 0) {
        parsed.budgetPlaybook.allocations = parsed.budgetPlaybook.allocations.map((a) => {
          const normalizedShare = Math.round(((Number(a.recommendedSharePct) || 0) / shareSum) * 1000) / 10;
          return {
            ...a,
            recommendedSharePct: normalizedShare,
            recommendedAmount: Math.round((params.snapshot.targetBudget! * normalizedShare) / 100),
          };
        });
      }
    }

    return { brief: parsed, modelName: AI_ANALYST_MODEL };
  } catch (err) {
    const mapped = mapGeminiError(err);
    const wrapped = new Error(mapped.message) as Error & { statusCode?: number };
    wrapped.statusCode = mapped.status;
    throw wrapped;
  }
}

export async function answerSalesQuestion(params: {
  question: string;
  history: AiChatMessage[];
  snapshot: AiAnalysisSnapshot;
  currencySymbol: string;
  contribution: ContributionResult | null;
  optimization: BudgetOptimizationResult | null;
}): Promise<string> {
  try {
    const ai = getGeminiClient();
    const context = formatSnapshotContext(
      params.snapshot,
      params.currencySymbol,
      params.contribution,
      params.optimization
    );

    const recentHistory = params.history.slice(-8);
    const historyBlock =
      recentHistory.length > 0
        ? recentHistory
            .map((m) => `${m.role === 'user' ? 'User' : 'Analyst'}: ${m.content}`)
            .join('\n')
        : 'None yet.';

    const interaction = await ai.interactions.create({
      model: AI_ANALYST_MODEL,
      system_instruction:
        'You are a senior Marketing Mix Modeling analyst answering questions about the user\'s active sales and media dataset. ' +
        'Ground every claim in the exact figures provided below. Keep responses direct, actionable, and concise (roughly 100-220 words). ' +
        'Use short bullet points where helpful, and plain text with **bold** highlights for key numbers or channel names. Never invent unprovided data.',
      input: [
        'Active Dataset & MMM Summary:',
        context,
        '',
        'Recent Conversation:',
        historyBlock,
        '',
        `User Question: ${params.question.trim()}`,
      ].join('\n'),
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const answer = interaction.output_text?.trim();
    if (!answer) {
      throw new Error('The AI analyst returned an empty answer. Please try rephrasing your question.');
    }
    return answer;
  } catch (err) {
    const mapped = mapGeminiError(err);
    const wrapped = new Error(mapped.message) as Error & { statusCode?: number };
    wrapped.statusCode = mapped.status;
    throw wrapped;
  }
}
