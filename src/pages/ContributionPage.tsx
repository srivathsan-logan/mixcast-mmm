import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api.ts';
import { CHANNELS, CHANNEL_LABELS, type ContributionResult, type PageKey } from '../types.ts';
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

export function ContributionPage({
  currencySymbol,
  onNavigate,
}: {
  currencySymbol: string;
  onNavigate: (page: PageKey) => void;
}) {
  const { chartTheme } = useTheme();
  const [data, setData] = useState<ContributionResult | null>(null);
  const [modelPref, setModelPref] = useState<'hierarchical' | 'base'>('hierarchical');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (pref: 'hierarchical' | 'base') => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getContribution(pref);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calculate marketing contributions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(modelPref);
  }, [modelPref]);

  if (loading && !data) return <LoadingGrid cards={4} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketing Contribution & ROI"
        description="Counterfactual sales decomposition quantifying baseline demand, incremental media lift, channel shares, and ROAS."
        actions={
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
            <button
              onClick={() => setModelPref('hierarchical')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                modelPref === 'hierarchical'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Hierarchical Model
            </button>
            <button
              onClick={() => setModelPref('base')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                modelPref === 'base'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Base OLS
            </button>
          </div>
        }
      />

      {error && (
        <>
          <StatusBanner type="error" message={error} />
          <EmptyState
            title="Train a Model First"
            description="Train either the Base OLS Model or Hierarchical Mixed-Effects Model to calculate channel contributions."
            actionLabel="Go to Base Model"
            onAction={() => onNavigate('base-model')}
          />
        </>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Baseline Sales"
              value={fmtCurrency(data.baselineSales, currencySymbol)}
              subtext={`${data.baselineSharePct.toFixed(1)}% of predicted sales`}
            />
            <MetricTile
              label="Incremental Marketing Sales"
              value={fmtCurrency(data.incrementalSales, currencySymbol)}
              subtext={`${data.incrementalSharePct.toFixed(1)}% of predicted sales`}
              tone="accent"
            />
            <MetricTile
              label="Overall Media ROAS"
              value={`${data.overallRoas.toFixed(2)}x`}
              subtext={`On ${fmtCurrency(data.totalMarketingSpend, currencySymbol)} spend`}
              tone="positive"
            />
            <MetricTile
              label="Overall Media ROI"
              value={`${data.overallRoiPct.toFixed(1)}%`}
              subtext={`Active source: ${data.modelUsed === 'hierarchical' ? 'Hierarchical MixedLM' : 'Base OLS'}`}
            />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Channel Contribution Share (Incremental)"
              subtitle="Proportion of marketing-driven sales attributed to each channel"
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.channels}
                      dataKey="contribution"
                      nameKey="label"
                      cx="50%"
                      cy="48%"
                      innerRadius={64}
                      outerRadius={100}
                      paddingAngle={2}
                    >
                      {data.channels.map((c) => (
                        <Cell key={c.channel} fill={chartTheme.channelColors[c.channel]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Channel Contribution vs Spend"
              subtitle="Direct comparison of investment and attributed incremental sales"
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.channels} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={60} />
                    <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                    <Bar dataKey="spend" name="Marketing Spend" fill={chartTheme.neutralBar} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="contribution" name="Attributed Lift" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Regional Sales Decomposition"
              subtitle="Stacked breakdown of baseline demand and channel contributions by region"
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.regionalBreakdown} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="region" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={60} />
                    <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Legend wrapperStyle={{ ...chartTheme.legendStyle, fontSize: 11 }} />
                    <Bar dataKey="baseline" stackId="a" name="Baseline" fill={chartTheme.baselineBar} />
                    {CHANNELS.map((ch) => (
                      <Bar key={ch} dataKey={ch} stackId="a" name={CHANNEL_LABELS[ch]} fill={chartTheme.channelColors[ch]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Marketing ROAS Comparison"
              subtitle="Incremental sales generated per 1 unit of currency spent"
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.channels} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => `${Number(v).toFixed(1)}x`} tick={{ fontSize: 11, fill: chartTheme.tick }} width={46} />
                    <Tooltip cursor={{ fill: chartTheme.cursorColor }} formatter={(v) => [`${Number(v ?? 0).toFixed(2)}x`, 'ROAS']} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Bar dataKey="roas" name="ROAS" radius={[4, 4, 0, 0]}>
                      {data.channels.map((c) => (
                        <Cell key={c.channel} fill={chartTheme.channelColors[c.channel]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          <SectionPanel title="Channel Attribution Table" subtitle="Spend share, incremental sales lift share, ROAS, and estimated ROI">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 text-left font-medium">Channel</th>
                    <th className="py-2 pr-4 text-right font-medium">Total Spend</th>
                    <th className="py-2 pr-4 text-right font-medium">Spend Share</th>
                    <th className="py-2 pr-4 text-right font-medium">Sales Lift</th>
                    <th className="py-2 pr-4 text-right font-medium">Share of Lift</th>
                    <th className="py-2 pr-4 text-right font-medium">ROAS</th>
                    <th className="py-2 text-right font-medium">ROI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
                  {data.channels.map((c) => (
                    <tr key={c.channel} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">{c.label}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{fmtCurrency(c.spend, currencySymbol)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{c.spendSharePct.toFixed(1)}%</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">{fmtCurrency(c.contribution, currencySymbol)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{c.contributionShareOfIncrementalPct.toFixed(1)}%</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium">{c.roas.toFixed(2)}x</td>
                      <td className={`py-2.5 text-right font-mono tabular-nums font-medium ${c.roiPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                        {c.roiPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Attribution Assumptions & Methodological Caveats</h3>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                {data.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          </SectionPanel>
        </>
      )}
    </div>
  );
}
