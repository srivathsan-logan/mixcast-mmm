import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  BrainCircuit,
  CheckCircle2,
  MapPin,
  Minus,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { api } from '../services/api.ts';
import type {
  AiAnalysisFocus,
  AiAnalysisRecord,
  AiAnalysisSnapshot,
  AiChatMessage,
  PageKey,
} from '../types.ts';
import { fmtCurrency, fmtPct } from '../utils/format.ts';
import { useTheme } from '../context/ThemeContext.tsx';
import {
  EmptyState,
  LoadingGrid,
  MetricTile,
  PageHeader,
  PrimaryButton,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

const FOCUS_OPTIONS: Array<{ value: AiAnalysisFocus; label: string; hint: string }> = [
  { value: 'overall', label: 'Full Sales & Media Brief', hint: 'Sales, top media, and budget plan' },
  { value: 'media_winner', label: 'Which Media Wins', hint: 'Deep comparison of channel ROI & lift' },
  { value: 'budget_plan', label: 'How to Budget Sales', hint: 'Allocation shifts and spend plan' },
  { value: 'regional', label: 'Regional Breakdown', hint: 'Where sales efficiency is strongest' },
];

const QUICK_QUESTIONS = [
  'Which media channel drives the best sales return and why?',
  'How should I split my marketing budget to maximize sales?',
  'Where am I overspending or seeing diminishing returns?',
  'Which region delivers the highest sales per dollar spent?',
];

function verdictStyles(verdict: string): { label: string; cls: string } {
  switch (verdict) {
    case 'scale':
      return {
        label: 'Scale Up',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'maintain':
      return {
        label: 'Maintain',
        cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
      };
    case 'optimize':
      return {
        label: 'Optimize',
        cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    default:
      return {
        label: 'Reduce',
        cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
      };
  }
}

function actionBadge(action: string) {
  if (action === 'increase') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
        <ArrowUpRight className="w-3 h-3" />
        Increase
      </span>
    );
  }
  if (action === 'decrease') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
        <ArrowDownRight className="w-3 h-3" />
        Decrease
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
      <Minus className="w-3 h-3" />
      Hold
    </span>
  );
}

/** Safe inline markdown renderer for **bold** segments (no raw HTML injection). */
function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function FormattedAnswer({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];

  const flushBullets = (keyPrefix: string) => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1.5 my-2">
        {bullets.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineBold(item)}
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(`l${idx}`);
      return;
    }
    if (line.startsWith('- ') || line.startsWith('* ') || line.startsWith('• ')) {
      bullets.push(line.slice(2).trim());
      return;
    }
    flushBullets(`l${idx}`);
    blocks.push(
      <p key={`p${idx}`} className="leading-relaxed mb-2 last:mb-0">
        {renderInlineBold(line)}
      </p>
    );
  });
  flushBullets('end');

  return <div className="text-sm text-slate-700 dark:text-slate-200">{blocks}</div>;
}

export function AiAnalysisPage({
  currencySymbol,
  onNavigate,
  dataVersion,
}: {
  currencySymbol: string;
  onNavigate: (page: PageKey) => void;
  dataVersion: number;
}) {
  const { chartTheme } = useTheme();
  const [snapshot, setSnapshot] = useState<AiAnalysisSnapshot | null>(null);
  const [analysis, setAnalysis] = useState<AiAnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [focus, setFocus] = useState<AiAnalysisFocus>('overall');
  const [targetBudgetInput, setTargetBudgetInput] = useState<string>('');

  const [chatHistory, setChatHistory] = useState<AiChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getLatestAiAnalysis();
      setSnapshot(res.snapshot);
      setAnalysis(res.analysis);
      if (res.analysis?.focus) {
        setFocus(res.analysis.focus);
      }
      const defaultBudget =
        res.analysis?.targetBudget ??
        res.snapshot.targetBudget ??
        null;
      setTargetBudgetInput(defaultBudget ? String(Math.round(defaultBudget)) : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI analysis context.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [dataVersion]);

  useEffect(() => {
    if (chatHistory.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chatHistory.length, asking]);

  const parsedTargetBudget = useMemo(() => {
    const cleaned = targetBudgetInput.replace(/[^0-9.]/g, '');
    if (!cleaned) return null;
    const val = Number(cleaned);
    return Number.isFinite(val) && val > 0 ? val : null;
  }, [targetBudgetInput]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.generateAiAnalysis({
        focus,
        targetBudget: parsedTargetBudget,
      });
      setAnalysis(res.analysis);
      setSnapshot(res.analysis.snapshot);
      setSuccessMsg('AI sales, media, and budget analysis updated from your latest dataset.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI analysis.');
    } finally {
      setGenerating(false);
    }
  };

  const handleAsk = async (promptOverride?: string) => {
    const q = (promptOverride ?? question).trim();
    if (!q || asking) return;
    setAskError(null);
    setAsking(true);

    const userMsg: AiChatMessage = {
      role: 'user',
      content: q,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...chatHistory, userMsg];
    setChatHistory(nextHistory);
    if (!promptOverride) setQuestion('');

    try {
      const res = await api.askAiAnalyst({
        question: q,
        history: chatHistory,
        targetBudget: parsedTargetBudget,
      });
      setChatHistory([
        ...nextHistory,
        { role: 'assistant', content: res.answer, createdAt: res.createdAt },
      ]);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Could not get an answer right now.');
      setChatHistory(chatHistory);
      if (!promptOverride) setQuestion(q);
    } finally {
      setAsking(false);
    }
  };

  const activeSnap = analysis?.snapshot ?? snapshot;

  const mediaShareChartData = useMemo(() => {
    if (!activeSnap) return [];
    return activeSnap.channels.map((ch) => ({
      channel: ch.label,
      spendShare: Number(ch.spendSharePct.toFixed(1)),
      salesContribution:
        ch.contributionSharePct !== null ? Number(ch.contributionSharePct.toFixed(1)) : null,
      corrPct: Number((Math.max(0, ch.corrWithSales) * 100).toFixed(1)),
    }));
  }, [activeSnap]);

  const budgetCompareChartData = useMemo(() => {
    if (!activeSnap || !analysis) return [];
    return activeSnap.channels.map((ch) => {
      const rec = analysis.brief.budgetPlaybook.allocations.find(
        (a) => a.channel.toLowerCase() === ch.label.toLowerCase()
      );
      return {
        channel: ch.label,
        currentShare: Number(ch.currentBudgetSharePct.toFixed(1)),
        recommendedShare: rec
          ? Number(rec.recommendedSharePct.toFixed(1))
          : ch.optimizedBudgetSharePct !== null
          ? Number(ch.optimizedBudgetSharePct.toFixed(1))
          : Number(ch.spendSharePct.toFixed(1)),
      };
    });
  }, [activeSnap, analysis]);

  const hasContribution = Boolean(
    activeSnap?.channels.some((c) => c.contributionSharePct !== null)
  );

  if (loading) return <LoadingGrid cards={4} />;

  if (!snapshot) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="AI Sales & Media Analysis"
          description="Ask plain-language questions about your sales, winning media channels, and optimal budget split."
        />
        {error && <StatusBanner type="error" message={error} />}
        <EmptyState
          title="No Active Dataset Ready"
          description="Upload a marketing dataset or generate sample data first so the AI analyst can analyze your real sales and spend metrics."
          actionLabel="Go to Dataset Management"
          onAction={() => onNavigate('datasets')}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Sales & Media Analysis"
        description={`Grounded in ${snapshot.datasetName} (${snapshot.rowCount.toLocaleString()} rows · ${snapshot.dateStart} to ${snapshot.dateEnd})`}
        actions={
          <>
            <PrimaryButton variant="secondary" onClick={() => onNavigate('budget')}>
              Open Budget Optimizer
            </PrimaryButton>
            <PrimaryButton onClick={() => void handleGenerate()} loading={generating}>
              <Sparkles className="w-4 h-4" />
              {analysis ? 'Refresh AI Analysis' : 'Generate AI Analysis'}
            </PrimaryButton>
          </>
        }
      />

      {error && <StatusBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {successMsg && (
        <StatusBanner type="success" message={successMsg} onDismiss={() => setSuccessMsg(null)} />
      )}

      {/* Baseline KPI Snapshot (always grounded in real computed metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Top Performing Media"
          value={snapshot.bestChannelLabel}
          subtext={snapshot.bestChannelMetricLabel}
          tone="accent"
        />
        <MetricTile
          label="Total Sales"
          value={fmtCurrency(snapshot.totalSales, currencySymbol)}
          subtext={
            snapshot.salesTrendPct !== null
              ? `${snapshot.salesTrendPct >= 0 ? '+' : ''}${snapshot.salesTrendPct.toFixed(1)}% vs earlier half`
              : `Avg ${fmtCurrency(snapshot.avgSales, currencySymbol)} / row`
          }
          tone={
            snapshot.salesTrendPct === null
              ? 'neutral'
              : snapshot.salesTrendPct >= 0
              ? 'positive'
              : 'warning'
          }
        />
        <MetricTile
          label={snapshot.overallRoas !== null ? 'Overall Blended ROAS' : 'Sales-to-Spend Ratio'}
          value={
            snapshot.overallRoas !== null
              ? `${snapshot.overallRoas.toFixed(2)}x`
              : `${snapshot.salesToSpendRatio.toFixed(2)}x`
          }
          subtext={`On ${fmtCurrency(snapshot.totalSpend, currencySymbol)} total spend`}
          tone="positive"
        />
        <MetricTile
          label="Model Basis"
          value={
            snapshot.modelUsed === 'hierarchical'
              ? 'Hierarchical'
              : snapshot.modelUsed === 'base'
              ? 'Base OLS'
              : 'EDA Only'
          }
          subtext={
            snapshot.modelR2 !== null
              ? `Test R² = ${snapshot.modelR2.toFixed(3)}${
                  snapshot.expectedLiftPct !== null
                    ? ` · ${snapshot.expectedLiftPct >= 0 ? '+' : ''}${snapshot.expectedLiftPct.toFixed(1)}% opt. lift`
                    : ''
                }`
              : 'Train a model for ROAS attribution'
          }
        />
      </div>

      {/* Analysis Controls */}
      <SectionPanel
        title="Configure AI Analysis Brief"
        subtitle="Choose what to emphasize and optionally set a target planning budget so recommendations include exact channel amounts."
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-6">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Analysis Focus
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FOCUS_OPTIONS.map((opt) => {
                const selected = focus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFocus(opt.value)}
                    title={opt.hint}
                    className={`px-3 py-2 rounded-md border text-xs font-medium transition-colors cursor-pointer text-left ${
                      selected
                        ? 'bg-blue-50 border-blue-500 text-blue-800 dark:bg-blue-950/60 dark:border-blue-500 dark:text-blue-200'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="ai-target-budget"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Planning Target Budget ({currencySymbol})
            </label>
            <input
              id="ai-target-budget"
              type="number"
              min="0"
              step="1000"
              value={targetBudgetInput}
              onChange={(e) => setTargetBudgetInput(e.target.value)}
              placeholder="e.g. 75000"
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums"
            />
          </div>

          <div className="md:col-span-3">
            <div className="flex md:justify-end">
              <PrimaryButton onClick={() => void handleGenerate()} loading={generating}>
                <BrainCircuit className="w-4 h-4" />
                {generating ? 'Analyzing Data...' : analysis ? 'Regenerate Brief' : 'Run AI Analysis'}
              </PrimaryButton>
            </div>
          </div>
        </div>
      </SectionPanel>

      {/* Generated AI Brief */}
      {!analysis && !generating && (
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
          <div className="w-12 h-12 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-3">
            <BrainCircuit className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Ready to Analyze Your Sales & Media Mix
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            Click <strong>Run AI Analysis</strong> to get a plain-language breakdown of your sales trends,
            which media channel delivers stronger sales, and exactly how to budget your next spend cycle.
          </p>
          <div className="mt-5">
            <PrimaryButton onClick={() => void handleGenerate()}>
              <Sparkles className="w-4 h-4" />
              Run AI Analysis
            </PrimaryButton>
          </div>
        </div>
      )}

      {generating && !analysis && <LoadingGrid cards={4} />}

      {analysis && (
        <div className="space-y-6">
          {/* Executive Summary & Sales Performance */}
          <SectionPanel
            title={analysis.brief.headline}
            subtitle={`Generated ${new Date(analysis.createdAt).toLocaleString()} · Focus: ${
              FOCUS_OPTIONS.find((f) => f.value === analysis.focus)?.label ?? analysis.focus
            }`}
          >
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed max-w-4xl">
              {analysis.brief.executiveSummary}
            </p>

            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.brief.salesPerformance.trendDirection === 'up' ? (
                    <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : analysis.brief.salesPerformance.trendDirection === 'down' ? (
                    <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <Minus className="w-4 h-4 text-slate-500" />
                  )}
                  Sales Performance Outlook
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {analysis.brief.salesPerformance.summary}
                </p>
              </div>
              <div className="lg:col-span-7">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Key Sales Drivers
                </div>
                <ul className="space-y-2">
                  {analysis.brief.salesPerformance.keyDrivers.map((driver, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 rounded-md px-3 py-2"
                    >
                      <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                      <span>{driver}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionPanel>

          {/* Which Media Drives Better Sales */}
          <SectionPanel
            title="Which Media Drives Better Sales"
            subtitle={`Winning channel: ${analysis.brief.mediaVerdict.bestChannel}`}
            action={
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800">
                <Award className="w-3.5 h-3.5" />
                Best Media: {analysis.brief.mediaVerdict.bestChannel}
              </span>
            }
          >
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5 max-w-4xl">
              {analysis.brief.mediaVerdict.summary}
            </p>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Ranked Channel Cards */}
              <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {analysis.brief.mediaVerdict.rankings.map((rank) => {
                  const badge = verdictStyles(rank.verdict);
                  const chSnap = analysis.snapshot.channels.find(
                    (c) => c.label.toLowerCase() === rank.channel.toLowerCase()
                  );
                  const score = Math.max(0, Math.min(100, Math.round(rank.efficiencyScore)));
                  return (
                    <div
                      key={rank.channel}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                            {rank.channel}
                          </span>
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                              style={{ width: `${score}%` }}
                            />
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {score}/100
                          </span>
                        </div>

                        {chSnap && (
                          <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>Spend {fmtPct(chSnap.spendSharePct, 0)}</span>
                            {chSnap.roas !== null && <span>ROAS {chSnap.roas.toFixed(2)}x</span>}
                            {chSnap.contributionSharePct !== null && (
                              <span>Sales Lift {fmtPct(chSnap.contributionSharePct, 1)}</span>
                            )}
                          </div>
                        )}

                        <p className="mt-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          {rank.whyItPerforms}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-600 dark:text-slate-300">Limit: </span>
                        {rank.riskOrLimit}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Spend Share vs Sales Contribution Chart */}
              <div className="xl:col-span-5 flex flex-col">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  {hasContribution
                    ? 'Spend Share % vs. Incremental Sales Share %'
                    : 'Spend Share % vs. Sales Correlation Index'}
                </div>
                <div className="flex-1 min-h-[280px] w-full">
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={mediaShareChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                      <XAxis dataKey="channel" tick={{ fill: chartTheme.tick, fontSize: 12 }} />
                      <YAxis
                        tick={{ fill: chartTheme.tick, fontSize: 11 }}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <Tooltip
                        contentStyle={chartTheme.tooltipStyle}
                        labelStyle={chartTheme.tooltipLabelStyle}
                        itemStyle={chartTheme.tooltipItemStyle}
                        cursor={{ fill: chartTheme.cursorColor }}
                        formatter={(value: unknown) => `${Number(value).toFixed(1)}%`}
                      />
                      <Legend wrapperStyle={chartTheme.legendStyle} />
                      <Bar
                        dataKey="spendShare"
                        name="Spend Share %"
                        fill={chartTheme.neutralBar}
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey={hasContribution ? 'salesContribution' : 'corrPct'}
                        name={hasContribution ? 'Sales Lift Share %' : 'Correlation Strength'}
                        fill={chartTheme.salesPrimary}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </SectionPanel>

          {/* How to Budget Sales */}
          <SectionPanel
            title="How to Budget Your Sales"
            subtitle={
              analysis.targetBudget
                ? `Recommended split for a ${fmtCurrency(analysis.targetBudget, currencySymbol)} budget`
                : 'Recommended percentage budget allocation across channels'
            }
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
              <div className="lg:col-span-7 space-y-2">
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {analysis.brief.budgetPlaybook.strategySummary}
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  Expected outcome: {analysis.brief.budgetPlaybook.expectedOutcome}
                </p>
              </div>
              <div className="lg:col-span-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Current vs. Recommended Budget Share %
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={budgetCompareChartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                    <XAxis dataKey="channel" tick={{ fill: chartTheme.tick, fontSize: 11 }} />
                    <YAxis tick={{ fill: chartTheme.tick, fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                      cursor={{ fill: chartTheme.cursorColor }}
                      formatter={(value: unknown) => `${Number(value).toFixed(1)}%`}
                    />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                    <Bar
                      dataKey="currentShare"
                      name="Current %"
                      fill={chartTheme.baselineBar}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="recommendedShare"
                      name="Recommended %"
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="overflow-x-auto clean-scroll border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Channel</th>
                    <th className="py-2.5 px-3">Move</th>
                    <th className="py-2.5 px-3 text-right">Target Share</th>
                    <th className="py-2.5 px-3 text-right">Target Amount</th>
                    <th className="py-2.5 px-3">Why</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {analysis.brief.budgetPlaybook.allocations.map((row) => (
                    <tr
                      key={row.channel}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.channel}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">{actionBadge(row.action)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {fmtPct(row.recommendedSharePct, 1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {row.recommendedAmount !== null
                          ? fmtCurrency(row.recommendedAmount, currencySymbol)
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 max-w-md">
                        {row.rationale}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
                Recommended Action Plan
              </div>
              <ol className="space-y-2">
                {analysis.brief.budgetPlaybook.actionSteps.map((step, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-200"
                  >
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs font-mono flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </SectionPanel>

          {/* Regional Insights & Watchouts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <SectionPanel
              title="Regional Sales Insights"
              subtitle={analysis.brief.regionalInsights.summary}
              className="lg:col-span-7"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {analysis.brief.regionalInsights.highlights.map((item) => (
                  <div
                    key={item.region}
                    className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      {item.region}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.takeaway}
                    </p>
                  </div>
                ))}
              </div>
            </SectionPanel>

            <SectionPanel
              title="Watchouts & Caveats"
              subtitle="Important limits to keep in mind before locking spend."
              className="lg:col-span-5"
            >
              <ul className="space-y-2.5">
                {analysis.brief.watchouts.map((w, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/60 rounded-md p-3 leading-relaxed"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </SectionPanel>
          </div>
        </div>
      )}

      {/* Interactive Q&A Panel */}
      <SectionPanel
        title="Ask About Your Sales & Budget"
        subtitle="Ask any follow-up question in plain English — answers use your active dataset, models, and budget optimization numbers."
      >
        <div className="flex flex-wrap gap-2 mb-4">
          {QUICK_QUESTIONS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={asking}
              onClick={() => void handleAsk(prompt)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 border border-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-200 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>{prompt}</span>
              <ArrowRight className="w-3 h-3 opacity-60" />
            </button>
          ))}
        </div>

        {chatHistory.length > 0 && (
          <div className="mb-4 max-h-[380px] overflow-y-auto clean-scroll space-y-3 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
            {chatHistory.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-lg px-4 py-2.5 ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white text-sm'
                      : 'bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="leading-relaxed">{msg.content}</p>
                  ) : (
                    <FormattedAnswer text={msg.content} />
                  )}
                </div>
              </div>
            ))}
            {asking && (
              <div className="flex justify-start">
                <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-2.5 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  Analyzing your numbers...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        )}

        {askError && (
          <div className="mb-3">
            <StatusBanner type="error" message={askError} onDismiss={() => setAskError(null)} />
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g., If I have $100,000 next quarter, how should I split it across TV, Social, Google Ads, and Newspaper?"
            disabled={asking}
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <PrimaryButton type="submit" loading={asking} disabled={!question.trim()}>
            <Send className="w-4 h-4" />
            Ask
          </PrimaryButton>
        </form>
      </SectionPanel>
    </div>
  );
}
