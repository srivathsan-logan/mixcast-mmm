import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api.ts';
import { CHANNELS, CHANNEL_LABELS, type ChannelKey, type EdaResponse } from '../types.ts';
import { fmtCompact, fmtCurrency, fmtDateShort } from '../utils/format.ts';
import { useTheme } from '../context/ThemeContext.tsx';
import { LoadingGrid, PageHeader, SectionPanel, StatusBanner } from '../components/ui.tsx';

function corrCellColor(r: number): string {
  const clamped = Math.max(-1, Math.min(1, r));
  if (clamped >= 0) {
    const alpha = Math.min(0.85, Math.abs(clamped) * 0.78);
    return `rgba(37, 99, 235, ${alpha.toFixed(2)})`;
  }
  const alpha = Math.min(0.8, Math.abs(clamped) * 0.75);
  return `rgba(220, 38, 38, ${alpha.toFixed(2)})`;
}

export function EdaPage({ currencySymbol }: { currencySymbol: string }) {
  const { isDark, chartTheme } = useTheme();
  const [data, setData] = useState<EdaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [region, setRegion] = useState<string>('ALL');
  const [channel, setChannel] = useState<ChannelKey>('TV_Spend');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');

  const load = async (opts?: { region?: string; channel?: ChannelKey; dateStart?: string; dateEnd?: string }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.runEda({
        regions: (opts?.region ?? region) === 'ALL' ? undefined : [opts?.region ?? region],
        channel: opts?.channel ?? channel,
        dateStart: (opts?.dateStart ?? dateStart) || undefined,
        dateEnd: (opts?.dateEnd ?? dateEnd) || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute EDA.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) return <LoadingGrid cards={4} />;

  const corrCols = [...CHANNELS, 'Sales'];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exploratory Data Analysis"
        description="Inspect correlations, spend distributions, temporal trends, regional differences, channel-to-sales relationships, and quartile box plots."
      />

      {error && <StatusBanner type="error" message={error} />}

      {/* Interactive Filter Toolbar */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Region</label>
          <select
            value={region}
            onChange={(e) => {
              setRegion(e.target.value);
              void load({ region: e.target.value });
            }}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            <option value="ALL">All Regions</option>
            {(data?.dataset.regions ?? []).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Focus Channel</label>
          <select
            value={channel}
            onChange={(e) => {
              const ch = e.target.value as ChannelKey;
              setChannel(ch);
              void load({ channel: ch });
            }}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Start Date</label>
          <input
            type="date"
            value={dateStart}
            onChange={(e) => {
              setDateStart(e.target.value);
              void load({ dateStart: e.target.value });
            }}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">End Date</label>
          <input
            type="date"
            value={dateEnd}
            onChange={(e) => {
              setDateEnd(e.target.value);
              void load({ dateEnd: e.target.value });
            }}
            className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>

        <button
          onClick={() => {
            setRegion('ALL');
            setDateStart('');
            setDateEnd('');
            void load({ region: 'ALL', dateStart: '', dateEnd: '' });
          }}
          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline py-2 cursor-pointer"
        >
          Reset filters
        </button>

        <div className="ml-auto text-xs text-slate-500 dark:text-slate-400 tabular-nums py-2">
          {data?.rowCount.toLocaleString() ?? 0} filtered rows
        </div>
      </div>

      {data && (
        <>
          {/* Row 1: Correlation Heatmap + Spend Distribution Histogram */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Correlation Heatmap (Pearson r)"
              subtitle="Linear association between marketing channel expenditure and Sales"
            >
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-1 text-xs">
                  <thead>
                    <tr>
                      <th className="p-2 text-left text-slate-500 dark:text-slate-400 font-medium"></th>
                      {corrCols.map((c) => (
                        <th key={c} className="p-2 text-center text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                          {c === 'Sales' ? 'Sales' : CHANNEL_LABELS[c as ChannelKey]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.correlationMatrix.map((row) => (
                      <tr key={row.row}>
                        <td className="p-2 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">{row.rowLabel}</td>
                        {corrCols.map((c) => {
                          const r = row.values[c] ?? 0;
                          const darkText = !isDark && Math.abs(r) <= 0.52;
                          return (
                            <td
                              key={c}
                              style={{ backgroundColor: corrCellColor(r) }}
                              className={`p-3 text-center font-mono tabular-nums rounded ${
                                darkText ? 'text-slate-900' : 'text-white font-medium'
                              }`}
                            >
                              {r.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionPanel>

            <SectionPanel
              title={`${CHANNEL_LABELS[data.selectedChannel]} Spend Distribution`}
              subtitle="Histogram of weekly expenditure across the filtered scope"
            >
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.distribution} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="binLabel" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tick={{ fontSize: 11, fill: chartTheme.tick }} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursorColor }}
                      formatter={(val) => [`${val ?? 0} observations`, 'Frequency']}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Bar dataKey="count" fill={chartTheme.channelColors[data.selectedChannel]} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Row 2: Scatter Plot + Sales Trend */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title={`${CHANNEL_LABELS[data.selectedChannel]} Spend vs Sales`}
              subtitle="Observation-level scatter plot to inspect curvature and variance"
            >
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis
                      type="number"
                      dataKey="spend"
                      name="Spend"
                      tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                    />
                    <YAxis
                      type="number"
                      dataKey="sales"
                      name="Sales"
                      tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      width={56}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: '3 3', stroke: chartTheme.tick }}
                      formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Scatter data={data.scatter} fill={chartTheme.channelColors[data.selectedChannel]} fillOpacity={0.7} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Sales Trend Analysis"
              subtitle="Chronological Sales progression for the selected region and date window"
            >
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.salesTrend} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis
                      dataKey="Date"
                      tickFormatter={(v) => fmtDateShort(String(v))}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      minTickGap={34}
                    />
                    <YAxis
                      tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      width={58}
                    />
                    <Tooltip
                      formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Line type="monotone" dataKey="Sales" stroke={chartTheme.salesPrimary} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Row 3: Channel Spend Comparison + Regional Comparison */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Channel-wise Expenditure Comparison"
              subtitle="Total and average weekly investment across channels"
            >
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.channelTotals} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis
                      tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      width={58}
                    />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursorColor }}
                      formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Bar dataKey="totalSpend" name="Total Spend" radius={[4, 4, 0, 0]}>
                      {data.channelTotals.map((c) => (
                        <Cell key={c.channel} fill={chartTheme.channelColors[c.channel]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Regional Sales Comparison"
              subtitle="Average weekly sales and spend efficiency ratio by market"
            >
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.regionalPerformance} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="region" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis
                      tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      width={58}
                    />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursorColor }}
                      formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Legend wrapperStyle={{ ...chartTheme.legendStyle, fontSize: 11 }} />
                    <Bar dataKey="avgSales" name="Avg Weekly Sales" radius={[4, 4, 0, 0]}>
                      {data.regionalPerformance.map((r, i) => (
                        <Cell key={r.region} fill={chartTheme.regionColors[i % chartTheme.regionColors.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Box Plot Quartile & Outlier Summary */}
          <SectionPanel
            title="Box Plot Distribution & Outlier Fences"
            subtitle="Tukey 1.5×IQR whiskers, interquartile range (Q1–Q3), median marker, and detected outlier counts"
          >
            <div className="space-y-4">
              {data.boxPlots.map((bp) => {
                const span = Math.max(1, bp.max - bp.min);
                const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - bp.min) / span) * 100))}%`;
                const widthPct = (a: number, b: number) => `${Math.max(1, ((b - a) / span) * 100)}%`;
                return (
                  <div key={bp.field} className="grid grid-cols-12 items-center gap-4 text-xs">
                    <div className="col-span-3 sm:col-span-2 font-medium text-slate-800 dark:text-slate-200">
                      {bp.label}
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 font-normal tabular-nums">
                        {bp.outlierCount} outlier{bp.outlierCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="col-span-6 sm:col-span-7 relative h-7 flex items-center">
                      {/* Whisker line */}
                      <div
                        className="absolute h-[2px] bg-slate-400 dark:bg-slate-600"
                        style={{ left: pos(bp.lowerWhisker), width: widthPct(bp.lowerWhisker, bp.upperWhisker) }}
                      />
                      {/* Whisker caps */}
                      <div className="absolute w-[2px] h-3 bg-slate-500 dark:bg-slate-500" style={{ left: pos(bp.lowerWhisker) }} />
                      <div className="absolute w-[2px] h-3 bg-slate-500 dark:bg-slate-500" style={{ left: pos(bp.upperWhisker) }} />
                      {/* IQR Box */}
                      <div
                        className="absolute h-5 bg-blue-100 dark:bg-blue-900/50 border border-blue-600 dark:border-blue-400 rounded-xs"
                        style={{ left: pos(bp.q1), width: widthPct(bp.q1, bp.q3) }}
                      />
                      {/* Median */}
                      <div className="absolute w-[2.5px] h-5 bg-navy-900 dark:bg-slate-100" style={{ left: pos(bp.median) }} />
                    </div>
                    <div className="col-span-3 text-right font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                      Med {fmtCompact(bp.median, currencySymbol)} · IQR {fmtCompact(bp.q3 - bp.q1, currencySymbol)}
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionPanel>
        </>
      )}
    </div>
  );
}
