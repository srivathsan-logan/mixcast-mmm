import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrainCircuit, RefreshCw } from 'lucide-react';
import { api } from '../services/api.ts';
import type { DashboardSummaryResponse, PageKey } from '../types.ts';
import {
  fmtCompact,
  fmtCurrency,
  fmtDateShort,
} from '../utils/format.ts';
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

export function DashboardPage({
  currencySymbol,
  onNavigate,
  dataVersion,
}: {
  currencySymbol: string;
  onNavigate: (page: PageKey) => void;
  dataVersion: number;
}) {
  const { chartTheme } = useTheme();
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboardSummary();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [dataVersion]);

  if (loading) return <LoadingGrid cards={8} />;

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Dashboard" description="Executive overview of marketing spend, sales response, model accuracy, and optimization." />
        <StatusBanner type="error" message={error} />
        <EmptyState
          title="No Active Dataset Ready"
          description="Upload a CSV or Excel marketing dataset, or generate a synthetic 104-week multi-region dataset to begin analysis."
          actionLabel="Go to Dataset Management"
          onAction={() => onNavigate('datasets')}
        />
      </div>
    );
  }

  if (!data) return null;

  const { kpis, salesTrend, channelTotals, regionalPerformance, scatterSample, dataset } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketing Mix Dashboard"
        description={`${dataset.name} · ${dataset.rowCount.toLocaleString()} observations across ${dataset.regions.join(', ')} (${dataset.dateStart} to ${dataset.dateEnd})`}
        actions={
          <>
            <PrimaryButton variant="secondary" onClick={() => void load()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={() => onNavigate('ai-analysis')}>
              <BrainCircuit className="w-3.5 h-3.5" />
              AI Analysis
            </PrimaryButton>
            <PrimaryButton onClick={() => onNavigate('budget')}>
              Optimize Budget
            </PrimaryButton>
          </>
        }
      />

      {/* 8 Dynamic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Total Marketing Spend"
          value={fmtCurrency(kpis.totalSpend, currencySymbol)}
          subtext="Across 4 media channels"
        />
        <MetricTile
          label="Total Sales"
          value={fmtCurrency(kpis.totalSales, currencySymbol)}
          subtext={`Across ${dataset.regions.length} regions`}
        />
        <MetricTile
          label="Average Sales"
          value={fmtCurrency(kpis.avgSales, currencySymbol)}
          subtext="Per region-week observation"
        />
        <MetricTile
          label="Best Performing Channel"
          value={kpis.bestChannelLabel}
          subtext={`Pearson r = ${kpis.bestChannelCorr.toFixed(3)} with Sales`}
          tone="accent"
        />
        <MetricTile
          label="Base Model R² Score"
          value={kpis.baseR2 !== null ? kpis.baseR2.toFixed(3) : '—'}
          subtext={kpis.baseR2 !== null ? 'Chronological holdout OLS' : 'Train Base Model to populate'}
        />
        <MetricTile
          label="Hierarchical Model R² Score"
          value={kpis.hierR2 !== null ? kpis.hierR2.toFixed(3) : '—'}
          subtext={kpis.hierR2 !== null ? 'Holdout MixedLM partial pooling' : 'Train Hierarchical Model'}
          tone={
            kpis.hierR2 !== null && kpis.baseR2 !== null && kpis.hierR2 > kpis.baseR2
              ? 'positive'
              : 'neutral'
          }
        />
        <MetricTile
          label="Optimized Budget"
          value={kpis.optimizedBudget !== null ? fmtCurrency(kpis.optimizedBudget, currencySymbol) : '—'}
          subtext={kpis.optimizedBudget !== null ? 'Latest SLSQP/simplex plan' : 'Run Budget Allocation'}
        />
        <MetricTile
          label="Predicted Sales (Optimized)"
          value={kpis.predictedSales !== null ? fmtCurrency(kpis.predictedSales, currencySymbol) : '—'}
          subtext={kpis.predictedSales !== null ? 'Expected response after optimization' : 'Run Budget Allocation'}
          tone="positive"
        />
      </div>

      {/* Row 1: Sales Trend Over Time + Marketing Spend vs Sales */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <SectionPanel
          title="Sales Trend Over Time"
          subtitle="Aggregated weekly sales and total marketing investment"
          className="xl:col-span-2"
        >
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={salesTrend} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis
                  dataKey="Date"
                  tickFormatter={(v) => fmtDateShort(String(v))}
                  tick={{ fontSize: 11, fill: chartTheme.tick }}
                  minTickGap={36}
                />
                <YAxis
                  tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                  tick={{ fontSize: 11, fill: chartTheme.tick }}
                  width={62}
                />
                <Tooltip
                  formatter={(value, name) => [
                    fmtCurrency(Number(value ?? 0), currencySymbol),
                    String(name) === 'Sales' ? 'Total Sales' : 'Total Spend',
                  ]}
                  labelFormatter={(label) => `Week of ${label}`}
                  contentStyle={chartTheme.tooltipStyle}
                  labelStyle={chartTheme.tooltipLabelStyle}
                  itemStyle={chartTheme.tooltipItemStyle}
                />
                <Legend wrapperStyle={chartTheme.legendStyle} />
                <Area
                  type="monotone"
                  dataKey="Sales"
                  stroke={chartTheme.salesPrimary}
                  strokeWidth={2}
                  fill="#2563EB"
                  fillOpacity={0.14}
                />
                <Area
                  type="monotone"
                  dataKey="TotalSpend"
                  name="Total Spend"
                  stroke="#0D9488"
                  strokeWidth={2}
                  fill="#0D9488"
                  fillOpacity={0.12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>

        <SectionPanel
          title="Marketing Spend Distribution"
          subtitle="Share of historical expenditure by channel"
        >
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={channelTotals}
                  dataKey="totalSpend"
                  nameKey="label"
                  cx="50%"
                  cy="47%"
                  innerRadius={62}
                  outerRadius={95}
                  paddingAngle={2}
                >
                  {channelTotals.map((c) => (
                    <Cell key={c.channel} fill={chartTheme.channelColors[c.channel]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => fmtCurrency(Number(value ?? 0), currencySymbol)}
                  contentStyle={chartTheme.tooltipStyle}
                  labelStyle={chartTheme.tooltipLabelStyle}
                  itemStyle={chartTheme.tooltipItemStyle}
                />
                <Legend wrapperStyle={chartTheme.legendStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>
      </div>

      {/* Row 2: Marketing Spend vs Sales Scatter + Channel Performance + Regional Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionPanel
          title="Marketing Spend vs Sales"
          subtitle="Weekly total spend against total observed sales"
        >
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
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
                  formatter={(val) => fmtCurrency(Number(val ?? 0), currencySymbol)}
                  contentStyle={chartTheme.tooltipStyle}
                  labelStyle={chartTheme.tooltipLabelStyle}
                  itemStyle={chartTheme.tooltipItemStyle}
                />
                <Scatter name="Week" data={scatterSample} fill="#3B82F6" fillOpacity={0.75} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>

        <SectionPanel
          title="Marketing Channel Performance"
          subtitle="Total spend and Pearson correlation with Sales"
        >
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channelTotals} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                <YAxis
                  tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                  tick={{ fontSize: 11, fill: chartTheme.tick }}
                  width={56}
                />
                <Tooltip
                  cursor={{ fill: chartTheme.cursorColor }}
                  formatter={(val) => [fmtCurrency(Number(val ?? 0), currencySymbol), 'Total Spend']}
                  contentStyle={chartTheme.tooltipStyle}
                  labelStyle={chartTheme.tooltipLabelStyle}
                  itemStyle={chartTheme.tooltipItemStyle}
                />
                <Bar dataKey="totalSpend" radius={[4, 4, 0, 0]}>
                  {channelTotals.map((c) => (
                    <Cell key={c.channel} fill={chartTheme.channelColors[c.channel]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>

        <SectionPanel
          title="Regional Sales Performance"
          subtitle="Total sales generated per geographic market"
        >
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={regionalPerformance} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis dataKey="region" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                <YAxis
                  tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                  tick={{ fontSize: 11, fill: chartTheme.tick }}
                  width={58}
                />
                <Tooltip
                  cursor={{ fill: chartTheme.cursorColor }}
                  formatter={(val, name) => [
                    fmtCurrency(Number(val ?? 0), currencySymbol),
                    String(name) === 'totalSales' ? 'Total Sales' : 'Total Spend',
                  ]}
                  contentStyle={chartTheme.tooltipStyle}
                  labelStyle={chartTheme.tooltipLabelStyle}
                  itemStyle={chartTheme.tooltipItemStyle}
                />
                <Legend wrapperStyle={{ ...chartTheme.legendStyle, fontSize: 11 }} />
                <Bar dataKey="totalSales" name="Total Sales" fill={chartTheme.salesPrimary} radius={[4, 4, 0, 0]}>
                  {regionalPerformance.map((r, i) => (
                    <Cell key={r.region} fill={chartTheme.regionColors[i % chartTheme.regionColors.length]} />
                  ))}
                </Bar>
                <Bar dataKey="totalSpend" name="Total Spend" fill={chartTheme.neutralBar} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionPanel>
      </div>

      {/* Compact Channel Efficiency Summary Line Trend */}
      <SectionPanel
        title="Channel Spend Trajectory"
        subtitle="Weekly expenditure breakdown across all four paid media channels"
      >
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={salesTrend} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
              <XAxis
                dataKey="Date"
                tickFormatter={(v) => fmtDateShort(String(v))}
                tick={{ fontSize: 11, fill: chartTheme.tick }}
                minTickGap={36}
              />
              <YAxis
                tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)}
                tick={{ fontSize: 11, fill: chartTheme.tick }}
                width={56}
              />
              <Tooltip
                formatter={(value, name) => [
                  fmtCurrency(Number(value ?? 0), currencySymbol),
                  String(name ?? ''),
                ]}
                contentStyle={chartTheme.tooltipStyle}
                labelStyle={chartTheme.tooltipLabelStyle}
                itemStyle={chartTheme.tooltipItemStyle}
              />
              <Legend wrapperStyle={chartTheme.legendStyle} />
              <Line type="monotone" dataKey="TV_Spend" name="TV" stroke={chartTheme.channelColors.TV_Spend} dot={false} strokeWidth={1.8} />
              <Line type="monotone" dataKey="Google_Ads" name="Google Ads" stroke={chartTheme.channelColors.Google_Ads} dot={false} strokeWidth={1.8} />
              <Line type="monotone" dataKey="Social_Media" name="Social Media" stroke={chartTheme.channelColors.Social_Media} dot={false} strokeWidth={1.8} />
              <Line type="monotone" dataKey="Newspaper" name="Newspaper" stroke={chartTheme.channelColors.Newspaper} dot={false} strokeWidth={1.8} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </SectionPanel>
    </div>
  );
}
