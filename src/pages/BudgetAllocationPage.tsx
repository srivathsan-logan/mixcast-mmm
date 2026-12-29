import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SlidersHorizontal } from 'lucide-react';
import { api } from '../services/api.ts';
import {
  CHANNELS,
  CHANNEL_LABELS,
  type BudgetOptimizationInput,
  type BudgetOptimizationResult,
  type ChannelKey,
  type PageKey,
} from '../types.ts';
import { fmtCompact, fmtCurrency } from '../utils/format.ts';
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

export function BudgetAllocationPage({
  currencySymbol,
  onOptimized,
  onNavigate,
}: {
  currencySymbol: string;
  onOptimized: () => void;
  onNavigate: (page: PageKey) => void;
}) {
  const { chartTheme } = useTheme();
  const [regions, setRegions] = useState<string[]>([]);
  const [hasBase, setHasBase] = useState(false);
  const [hasHierarchical, setHasHierarchical] = useState(false);
  const [result, setResult] = useState<BudgetOptimizationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [input, setInput] = useState<BudgetOptimizationInput>({
    totalBudget: 75000,
    minBudgets: { TV_Spend: 8000, Social_Media: 5000, Google_Ads: 6000, Newspaper: 1500 },
    maxBudgets: { TV_Spend: 45000, Social_Media: 30000, Google_Ads: 35000, Newspaper: 18000 },
    modelType: 'hierarchical',
    targetRegion: 'ALL',
    objective: 'sales',
    revenueMultiplier: 1.0,
  });

  const [curveChannel, setCurveChannel] = useState<ChannelKey>('TV_Spend');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getLatestBudget();
        setRegions(res.regions);
        setHasBase(res.hasBase);
        setHasHierarchical(res.hasHierarchical);
        if (res.optimization) {
          setResult(res.optimization);
          setInput(res.optimization.input);
        } else if (!res.hasHierarchical && res.hasBase) {
          setInput((prev) => ({ ...prev, modelType: 'base' }));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load budget optimizer.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const runOptimize = async (overrideInput?: BudgetOptimizationInput) => {
    const payload = overrideInput ?? input;
    setRunning(true);
    setError(null);
    try {
      const res = await api.optimizeBudget(payload);
      setResult(res);
      if (res.status === 'infeasible') {
        setError(res.message);
      } else {
        onOptimized();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setRunning(false);
    }
  };

  if (loading) return <LoadingGrid cards={4} />;

  if (!hasBase && !hasHierarchical) {
    return (
      <div className="space-y-4">
        <PageHeader title="Budget Allocation Optimizer" description="Constrained nonlinear optimization allocating weekly marketing budget across channels to maximize sales, revenue, or ROI." />
        <EmptyState
          title="No Fitted Model Available"
          description="Train the Base OLS Model or Hierarchical MixedLM Model first so the optimizer can use fitted response curves."
          actionLabel="Go to Hierarchical Model"
          onAction={() => onNavigate('hierarchical-model')}
        />
      </div>
    );
  }

  const comparisonChartData =
    result?.channels.map((c) => ({
      label: c.label,
      Initial: Math.round(c.initialBudget),
      Optimized: Math.round(c.optimizedBudget),
    })) ?? [];

  const activeCurve = result?.responseCurves.find((rc) => rc.channel === curveChannel) ?? result?.responseCurves[0];

  const minSum = CHANNELS.reduce((s, c) => s + (Number(input.minBudgets[c]) || 0), 0);
  const maxSum = CHANNELS.reduce((s, c) => s + (Number(input.maxBudgets[c]) || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Budget Allocation Optimizer"
        description="Constrained nonlinear optimization (bounded-simplex projected gradient with KKT verification) over fitted adstock and Hill diminishing-returns response curves."
        actions={
          <PrimaryButton loading={running} onClick={() => void runOptimize()}>
            <SlidersHorizontal className="w-4 h-4" />
            Recalculate Optimal Budget
          </PrimaryButton>
        }
      />

      {error && <StatusBanner type="error" message={error} onDismiss={() => setError(null)} />}

      {/* Interactive Controls Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <SectionPanel
          title="Optimization Setup"
          subtitle="Adjust total budget, model, region, and objective"
          className="xl:col-span-5"
        >
          <div className="space-y-4">
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Total Weekly Marketing Budget</label>
                <span className="font-mono text-sm font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                  {fmtCurrency(input.totalBudget, currencySymbol)}
                </span>
              </div>
              <input
                type="range"
                min={25000}
                max={160000}
                step={2500}
                value={input.totalBudget}
                onChange={(e) => {
                  const next = { ...input, totalBudget: Number(e.target.value) };
                  setInput(next);
                }}
                onMouseUp={() => void runOptimize(input)}
                onTouchEnd={() => void runOptimize(input)}
                className="w-full"
              />
              <input
                type="number"
                min={1000}
                step={1000}
                value={input.totalBudget}
                onChange={(e) => setInput({ ...input, totalBudget: Math.max(0, Number(e.target.value)) })}
                className="mt-2 w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Response Model</label>
                <select
                  value={input.modelType}
                  onChange={(e) => setInput({ ...input, modelType: e.target.value as 'base' | 'hierarchical' })}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="hierarchical" disabled={!hasHierarchical}>
                    Hierarchical MixedLM {!hasHierarchical ? '(untrained)' : ''}
                  </option>
                  <option value="base" disabled={!hasBase}>
                    Base OLS {!hasBase ? '(untrained)' : ''}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target Region</label>
                <select
                  value={input.targetRegion}
                  onChange={(e) => setInput({ ...input, targetRegion: e.target.value })}
                  disabled={input.modelType === 'base'}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                >
                  <option value="ALL">All Regions (Weighted)</option>
                  {regions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Optimization Objective</label>
                <select
                  value={input.objective}
                  onChange={(e) => setInput({ ...input, objective: e.target.value as 'sales' | 'revenue' | 'roi' })}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="sales">Maximize Predicted Sales</option>
                  <option value="revenue">Maximize Predicted Revenue</option>
                  <option value="roi">Maximize Marketing ROI</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Unit Revenue Multiplier</label>
                <input
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={input.revenueMultiplier}
                  onChange={(e) => setInput({ ...input, revenueMultiplier: Math.max(0.1, Number(e.target.value)) })}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md"
                />
              </div>
            </div>
          </div>
        </SectionPanel>

        <SectionPanel
          title="Channel Budget Constraints"
          subtitle={`Sum(Min) = ${fmtCurrency(minSum, currencySymbol)} · Sum(Max) = ${fmtCurrency(maxSum, currencySymbol)} (must bracket ${fmtCurrency(input.totalBudget, currencySymbol)})`}
          className="xl:col-span-7"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 text-left font-medium">Channel</th>
                  <th className="py-2 px-2 text-left font-medium">Minimum ({currencySymbol})</th>
                  <th className="py-2 px-2 text-left font-medium">Maximum ({currencySymbol})</th>
                  <th className="py-2 pl-2 text-right font-medium">Current Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {CHANNELS.map((ch) => {
                  const optRow = result?.channels.find((c) => c.channel === ch);
                  const share =
                    result && result.totalOptimizedBudget > 0 && optRow
                      ? (optRow.optimizedBudget / result.totalOptimizedBudget) * 100
                      : 0;
                  return (
                    <tr key={ch}>
                      <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {CHANNEL_LABELS[ch]}
                      </td>
                      <td className="py-2.5 px-2">
                        <input
                          type="number"
                          min={0}
                          step={500}
                          value={input.minBudgets[ch]}
                          onChange={(e) =>
                            setInput({
                              ...input,
                              minBudgets: { ...input.minBudgets, [ch]: Math.max(0, Number(e.target.value)) },
                            })
                          }
                          className="w-28 px-2.5 py-1.5 font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md"
                        />
                      </td>
                      <td className="py-2.5 px-2">
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={input.maxBudgets[ch]}
                          onChange={(e) =>
                            setInput({
                              ...input,
                              maxBudgets: { ...input.maxBudgets, [ch]: Math.max(0, Number(e.target.value)) },
                            })
                          }
                          className="w-28 px-2.5 py-1.5 font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md"
                        />
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                        {optRow ? `${share.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Constraint: Σ channel budgets = {fmtCurrency(input.totalBudget, currencySymbol)}
            </span>
            <PrimaryButton loading={running} onClick={() => void runOptimize()}>
              Run Constrained Optimization
            </PrimaryButton>
          </div>
        </SectionPanel>
      </div>

      {/* Results Section */}
      {result && result.status !== 'infeasible' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Expected Sales Before"
              value={fmtCurrency(result.expectedSalesBefore, currencySymbol)}
              subtext={`ROI: ${result.expectedRoiBeforePct.toFixed(1)}%`}
            />
            <MetricTile
              label="Expected Sales After"
              value={fmtCurrency(result.expectedSalesAfter, currencySymbol)}
              subtext={`ROI: ${result.expectedRoiAfterPct.toFixed(1)}%`}
              tone="positive"
            />
            <MetricTile
              label="Expected Incremental Sales"
              value={`+${fmtCurrency(result.expectedIncrementalSales, currencySymbol)}`}
              subtext={`+${result.expectedLiftPct.toFixed(2)}% lift at identical spend`}
              tone="accent"
            />
            <MetricTile
              label="Optimization Status"
              value={result.status === 'optimal' ? 'Optimal' : 'Converged'}
              subtext={`${result.iterations} iters · KKT Δ=${result.kktResidual.toFixed(4)}`}
            />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Before vs After Budget Allocation"
              subtitle={`Total budget conserved at ${fmtCurrency(result.totalOptimizedBudget, currencySymbol)} (${result.input.targetRegion === 'ALL' ? 'All Regions' : result.input.targetRegion})`}
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonChartData} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                    <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                    <Bar dataKey="Initial" name="Initial Budget" fill={chartTheme.neutralBar} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Optimized" name="Optimized Budget" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Fitted Diminishing-Returns Response Curve"
              subtitle="Hill saturation response curve with steady-state adstock carryover"
              action={
                <select
                  value={curveChannel}
                  onChange={(e) => setCurveChannel(e.target.value as ChannelKey)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
                  ))}
                </select>
              }
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={activeCurve?.points ?? []} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="spend" tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                    <Tooltip formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Line
                      type="monotone"
                      dataKey="response"
                      name={`${activeCurve?.label ?? ''} Sales Lift`}
                      stroke={chartTheme.channelColors[curveChannel]}
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Allocation Details Table */}
          <SectionPanel
            title="Optimal Reallocation Schedule"
            subtitle={result.message}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-medium">Channel</th>
                    <th className="py-2 pr-3 text-right font-medium">Initial</th>
                    <th className="py-2 pr-3 text-right font-medium">Optimized</th>
                    <th className="py-2 pr-3 text-right font-medium">Delta (Change)</th>
                    <th className="py-2 pr-3 text-right font-medium">Expected Lift</th>
                    <th className="py-2 pr-3 text-right font-medium">Marginal Return</th>
                    <th className="py-2 pr-3 text-right font-medium">Adstock θ</th>
                    <th className="py-2 text-right font-medium">Constraint Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {result.channels.map((c) => (
                    <tr key={c.channel} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">{c.label}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{fmtCurrency(c.initialBudget, currencySymbol)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">{fmtCurrency(c.optimizedBudget, currencySymbol)}</td>
                      <td className={`py-2.5 pr-3 text-right font-mono tabular-nums font-medium ${c.deltaBudget >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {c.deltaBudget >= 0 ? '+' : ''}{fmtCurrency(c.deltaBudget, currencySymbol)} ({c.deltaPct >= 0 ? '+' : ''}{c.deltaPct.toFixed(1)}%)
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {fmtCurrency(c.expectedSalesOptimized, currencySymbol)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {c.marginalReturn.toFixed(3)}x
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {c.adstockRate.toFixed(2)}
                      </td>
                      <td className="py-2.5 text-right text-slate-600 dark:text-slate-400">
                        {c.boundStatus === 'at_min' ? 'At minimum' : c.boundStatus === 'at_max' ? 'At maximum' : 'Interior optimum'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionPanel>
        </>
      )}
    </div>
  );
}
