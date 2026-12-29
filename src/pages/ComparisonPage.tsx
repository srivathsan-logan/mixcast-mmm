import React, { useEffect, useState } from 'react';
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
import { Award } from 'lucide-react';
import { api } from '../services/api.ts';
import type { ModelComparisonResult, PageKey } from '../types.ts';
import { fmtCompact, fmtCurrency } from '../utils/format.ts';
import { useTheme } from '../context/ThemeContext.tsx';
import {
  EmptyState,
  LoadingGrid,
  MetricTile,
  PageHeader,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

export function ComparisonPage({
  currencySymbol,
  onNavigate,
}: {
  currencySymbol: string;
  onNavigate: (page: PageKey) => void;
}) {
  const { chartTheme } = useTheme();
  const [data, setData] = useState<ModelComparisonResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.compareModels();
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Comparison failed.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  if (loading) return <LoadingGrid cards={4} />;
  if (error) return <StatusBanner type="error" message={error} />;
  if (!data || (!data.hasBase && !data.hasHierarchical)) {
    return (
      <div className="space-y-4">
        <PageHeader title="Model Comparison" description="Compare Base OLS and Hierarchical Mixed-Effects models on identical chronological holdout data." />
        <EmptyState
          title="No Trained Models Available"
          description="Train both the Base OLS Model and the Hierarchical MixedLM Model to compare out-of-sample predictive accuracy."
          actionLabel="Go to Base Model"
          onAction={() => onNavigate('base-model')}
        />
      </div>
    );
  }

  const r2Data = [
    { metric: 'Train R²', Base: data.base?.train.r2 ?? 0, Hierarchical: data.hierarchical?.train.r2 ?? 0 },
    { metric: 'Test R²', Base: data.base?.test.r2 ?? 0, Hierarchical: data.hierarchical?.test.r2 ?? 0 },
    { metric: 'Test Adj R²', Base: data.base?.test.adjR2 ?? 0, Hierarchical: data.hierarchical?.test.adjR2 ?? 0 },
  ];

  const errorData = [
    { metric: 'Test RMSE', Base: Math.round(data.base?.test.rmse ?? 0), Hierarchical: Math.round(data.hierarchical?.test.rmse ?? 0) },
    { metric: 'Test MAE', Base: Math.round(data.base?.test.mae ?? 0), Hierarchical: Math.round(data.hierarchical?.test.mae ?? 0) },
    { metric: 'Train RMSE', Base: Math.round(data.base?.train.rmse ?? 0), Hierarchical: Math.round(data.hierarchical?.train.rmse ?? 0) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Model Comparison"
        description="Side-by-side chronological holdout evaluation of pooled Base OLS vs Hierarchical Mixed-Effects modeling."
      />

      {data.hasBase && data.hasHierarchical && !data.sameSplit && (
        <StatusBanner
          type="info"
          message="The two models were trained with different chronological split ratios. Retrain both with the same train ratio for an exact apples-to-apples comparison."
        />
      )}

      {/* Winner Banner */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
          <Award className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Recommended Out-of-Sample Model</div>
          <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{data.winnerLabel}</div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{data.explanation}</p>
        </div>
      </div>

      {/* KPI Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Base Test R²"
          value={data.base ? data.base.test.r2.toFixed(4) : '—'}
          subtext={data.base ? `RMSE ${fmtCurrency(data.base.test.rmse, currencySymbol)}` : 'Not trained'}
        />
        <MetricTile
          label="Hierarchical Test R²"
          value={data.hierarchical ? data.hierarchical.test.r2.toFixed(4) : '—'}
          subtext={data.hierarchical ? `RMSE ${fmtCurrency(data.hierarchical.test.rmse, currencySymbol)}` : 'Not trained'}
          tone={data.winner === 'hierarchical' ? 'positive' : 'neutral'}
        />
        <MetricTile
          label="Chronological Holdout"
          value={data.splitInfo ? `${data.splitInfo.testCount} rows` : '—'}
          subtext={data.splitInfo?.testPeriod ?? ''}
        />
        <MetricTile
          label="MAPE Improvement"
          value={
            data.base?.test.mape != null && data.hierarchical?.test.mape != null
              ? `${(data.base.test.mape - data.hierarchical.test.mape).toFixed(2)} pp`
              : '—'
          }
          subtext={
            data.hierarchical?.test.mape != null
              ? `Hier: ${data.hierarchical.test.mape.toFixed(2)}% vs Base: ${data.base?.test.mape?.toFixed(2) ?? '—'}%`
              : 'Requires both models'
          }
          tone="accent"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <SectionPanel title="Explained Variance Comparison (R²)" subtitle="Higher is better — compares training and unseen chronological holdout periods">
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={r2Data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: chartTheme.tick }} />
                <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => Number(v ?? 0).toFixed(4)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                <Legend wrapperStyle={chartTheme.legendStyle} />
                <Bar dataKey="Base" name="Base OLS" fill={chartTheme.neutralBar} radius={[4, 4, 0, 0]} />
                <Bar dataKey="Hierarchical" name="Hierarchical MixedLM" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>

        <SectionPanel title="Prediction Error Comparison (RMSE & MAE)" subtitle="Lower is better — measured in original Sales units">
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={errorData} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                <Legend wrapperStyle={chartTheme.legendStyle} />
                <Bar dataKey="Base" name="Base OLS" fill={chartTheme.neutralBar} radius={[4, 4, 0, 0]} />
                <Bar dataKey="Hierarchical" name="Hierarchical MixedLM" fill="#14B8A6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>
      </div>

      {/* Detailed Evaluation Table */}
      <SectionPanel title="Holdout Evaluation Matrix" subtitle={data.splitInfo ? `Train: ${data.splitInfo.trainPeriod} (${data.splitInfo.trainCount} rows) · Test: ${data.splitInfo.testPeriod} (${data.splitInfo.testCount} rows)` : ''}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 text-left font-medium">Metric</th>
                <th className="py-2 pr-4 text-right font-medium">Base OLS (Train)</th>
                <th className="py-2 pr-4 text-right font-medium">Base OLS (Test)</th>
                <th className="py-2 pr-4 text-right font-medium">Hierarchical (Train)</th>
                <th className="py-2 text-right font-medium">Hierarchical (Test)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200">R² Score</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.base?.train.r2.toFixed(4) ?? '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium">{data.base?.test.r2.toFixed(4) ?? '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.hierarchical?.train.r2.toFixed(4) ?? '—'}</td>
                <td className="py-2.5 text-right font-mono tabular-nums font-medium text-blue-700 dark:text-blue-400">{data.hierarchical?.test.r2.toFixed(4) ?? '—'}</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200">RMSE</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.base ? fmtCurrency(data.base.train.rmse, currencySymbol) : '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium">{data.base ? fmtCurrency(data.base.test.rmse, currencySymbol) : '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.hierarchical ? fmtCurrency(data.hierarchical.train.rmse, currencySymbol) : '—'}</td>
                <td className="py-2.5 text-right font-mono tabular-nums font-medium text-blue-700 dark:text-blue-400">{data.hierarchical ? fmtCurrency(data.hierarchical.test.rmse, currencySymbol) : '—'}</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200">MAE</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.base ? fmtCurrency(data.base.train.mae, currencySymbol) : '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium">{data.base ? fmtCurrency(data.base.test.mae, currencySymbol) : '—'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.hierarchical ? fmtCurrency(data.hierarchical.train.mae, currencySymbol) : '—'}</td>
                <td className="py-2.5 text-right font-mono tabular-nums font-medium text-blue-700 dark:text-blue-400">{data.hierarchical ? fmtCurrency(data.hierarchical.test.mae, currencySymbol) : '—'}</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200">MAPE</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.base?.train.mape != null ? `${data.base.train.mape.toFixed(2)}%` : 'N/A'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.base?.test.mape != null ? `${data.base.test.mape.toFixed(2)}%` : 'N/A'}</td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{data.hierarchical?.train.mape != null ? `${data.hierarchical.train.mape.toFixed(2)}%` : 'N/A'}</td>
                <td className="py-2.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">{data.hierarchical?.test.mape != null ? `${data.hierarchical.test.mape.toFixed(2)}%` : 'N/A'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </SectionPanel>

      {/* Channel Parameter Spread */}
      <SectionPanel title="Channel Parameter Spread Across Regions" subtitle="Comparing pooled Base OLS slope against Hierarchical global mean and min–max regional range">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 text-left font-medium">Channel</th>
                <th className="py-2 pr-4 text-right font-medium">Base OLS Slope</th>
                <th className="py-2 pr-4 text-right font-medium">Hierarchical Global</th>
                <th className="py-2 text-right font-medium">Regional Min – Max Range</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
              {data.channelComparison.map((c) => (
                <tr key={c.channel}>
                  <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200">{c.label}</td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{Math.round(c.baseSlope).toLocaleString()}</td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">{Math.round(c.globalHierarchicalSlope).toLocaleString()}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {data.hasHierarchical ? `${Math.round(c.regionalMin).toLocaleString()} – ${Math.round(c.regionalMax).toLocaleString()}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
