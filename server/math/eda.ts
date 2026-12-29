import { CHANNELS, CHANNEL_LABELS, type ChannelKey, type MarketingRow } from '../types.ts';
import { mean, pearsonCorrelation, quantile } from './linalg.ts';

export interface EdaFilter {
  regions?: string[];
  dateStart?: string;
  dateEnd?: string;
  channel?: ChannelKey;
}

export function computeEda(rows: MarketingRow[], filter: EdaFilter) {
  let filtered = rows.filter(
    (r) =>
      r.Sales !== null &&
      CHANNELS.every((c) => r[c] !== null && Number.isFinite(r[c]))
  );

  if (filter.regions && filter.regions.length > 0 && !filter.regions.includes('ALL')) {
    const rSet = new Set(filter.regions);
    filtered = filtered.filter((r) => rSet.has(r.Region));
  }
  if (filter.dateStart) {
    filtered = filtered.filter((r) => r.Date >= filter.dateStart!);
  }
  if (filter.dateEnd) {
    filtered = filtered.filter((r) => r.Date <= filter.dateEnd!);
  }

  const allCols = [...CHANNELS, 'Sales'] as const;
  const labels: Record<string, string> = { ...CHANNEL_LABELS, Sales: 'Sales' };

  // 1. Correlation matrix
  const correlationMatrix: Array<{
    row: string;
    rowLabel: string;
    values: Record<string, number>;
  }> = [];
  for (const rCol of allCols) {
    const rVals = filtered.map((r) => r[rCol] as number);
    const values: Record<string, number> = {};
    for (const cCol of allCols) {
      const cVals = filtered.map((r) => r[cCol] as number);
      values[cCol] = Math.round(pearsonCorrelation(rVals, cVals) * 1000) / 1000;
    }
    correlationMatrix.push({ row: rCol, rowLabel: labels[rCol], values });
  }

  // 2. Time-series sales & spend trend aggregated by Date
  const dateMap = new Map<
    string,
    { Date: string; Sales: number; TotalSpend: number; TV_Spend: number; Social_Media: number; Google_Ads: number; Newspaper: number }
  >();
  for (const r of filtered) {
    const entry = dateMap.get(r.Date) ?? {
      Date: r.Date,
      Sales: 0,
      TotalSpend: 0,
      TV_Spend: 0,
      Social_Media: 0,
      Google_Ads: 0,
      Newspaper: 0,
    };
    const sales = r.Sales ?? 0;
    const tv = r.TV_Spend ?? 0;
    const soc = r.Social_Media ?? 0;
    const goo = r.Google_Ads ?? 0;
    const news = r.Newspaper ?? 0;
    entry.Sales += sales;
    entry.TV_Spend += tv;
    entry.Social_Media += soc;
    entry.Google_Ads += goo;
    entry.Newspaper += news;
    entry.TotalSpend += tv + soc + goo + news;
    dateMap.set(r.Date, entry);
  }
  const salesTrend = Array.from(dateMap.values())
    .sort((a, b) => a.Date.localeCompare(b.Date))
    .map((d) => ({
      ...d,
      Sales: Math.round(d.Sales),
      TotalSpend: Math.round(d.TotalSpend),
      TV_Spend: Math.round(d.TV_Spend),
      Social_Media: Math.round(d.Social_Media),
      Google_Ads: Math.round(d.Google_Ads),
      Newspaper: Math.round(d.Newspaper),
    }));

  // 3. Channel totals & averages
  const channelTotals = CHANNELS.map((ch) => {
    const vals = filtered.map((r) => r[ch] as number);
    const total = vals.reduce((a, b) => a + b, 0);
    return {
      channel: ch,
      label: CHANNEL_LABELS[ch],
      totalSpend: Math.round(total),
      avgSpend: Math.round(mean(vals)),
      corrWithSales:
        Math.round(
          pearsonCorrelation(
            vals,
            filtered.map((r) => r.Sales as number)
          ) * 1000
        ) / 1000,
    };
  });

  // 4. Regional performance
  const regionMap = new Map<
    string,
    {
      region: string;
      totalSales: number;
      avgSales: number;
      totalSpend: number;
      TV_Spend: number;
      Social_Media: number;
      Google_Ads: number;
      Newspaper: number;
      count: number;
    }
  >();
  for (const r of filtered) {
    const reg = regionMap.get(r.Region) ?? {
      region: r.Region,
      totalSales: 0,
      avgSales: 0,
      totalSpend: 0,
      TV_Spend: 0,
      Social_Media: 0,
      Google_Ads: 0,
      Newspaper: 0,
      count: 0,
    };
    const tv = r.TV_Spend ?? 0;
    const soc = r.Social_Media ?? 0;
    const goo = r.Google_Ads ?? 0;
    const news = r.Newspaper ?? 0;
    reg.totalSales += r.Sales ?? 0;
    reg.TV_Spend += tv;
    reg.Social_Media += soc;
    reg.Google_Ads += goo;
    reg.Newspaper += news;
    reg.totalSpend += tv + soc + goo + news;
    reg.count++;
    regionMap.set(r.Region, reg);
  }
  const regionalPerformance = Array.from(regionMap.values())
    .map((reg) => ({
      ...reg,
      totalSales: Math.round(reg.totalSales),
      avgSales: Math.round(reg.count ? reg.totalSales / reg.count : 0),
      totalSpend: Math.round(reg.totalSpend),
      TV_Spend: Math.round(reg.TV_Spend),
      Social_Media: Math.round(reg.Social_Media),
      Google_Ads: Math.round(reg.Google_Ads),
      Newspaper: Math.round(reg.Newspaper),
      salesToSpendRatio:
        reg.totalSpend > 0 ? Math.round((reg.totalSales / reg.totalSpend) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.totalSales - a.totalSales);

  // 5. Spend distribution histogram for selected channel (or all channels)
  const targetChannel: ChannelKey = filter.channel ?? 'TV_Spend';
  const chVals = filtered.map((r) => r[targetChannel] as number);
  const distribution = buildHistogram(chVals, 12);

  // 6. Scatter plot points for selected channel vs Sales (capped at 400 for snappy chart rendering)
  const step = Math.max(1, Math.floor(filtered.length / 400));
  const scatter = filtered
    .filter((_, idx) => idx % step === 0)
    .map((r) => ({
      date: r.Date,
      region: r.Region,
      spend: Math.round((r[targetChannel] as number) * 100) / 100,
      sales: Math.round((r.Sales as number) * 100) / 100,
    }));

  // 7. Box plot stats for each channel + Sales
  const boxPlots = allCols.map((col) => {
    const sorted = filtered.map((r) => r[col] as number).sort((a, b) => a - b);
    if (sorted.length < 4) {
      return {
        field: col,
        label: labels[col],
        min: 0,
        q1: 0,
        median: 0,
        q3: 0,
        max: 0,
        lowerWhisker: 0,
        upperWhisker: 0,
        outlierCount: 0,
      };
    }
    const q1 = quantile(sorted, 0.25);
    const med = quantile(sorted, 0.5);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const lw = Math.max(sorted[0], q1 - 1.5 * iqr);
    const uw = Math.min(sorted[sorted.length - 1], q3 + 1.5 * iqr);
    const outlierCount = sorted.filter((v) => v < lw || v > uw).length;
    return {
      field: col,
      label: labels[col],
      min: Math.round(sorted[0]),
      q1: Math.round(q1),
      median: Math.round(med),
      q3: Math.round(q3),
      max: Math.round(sorted[sorted.length - 1]),
      lowerWhisker: Math.round(lw),
      upperWhisker: Math.round(uw),
      outlierCount,
    };
  });

  // 8. Summary KPIs
  const totalSales = filtered.reduce((acc, r) => acc + (r.Sales ?? 0), 0);
  const totalSpend = filtered.reduce(
    (acc, r) => acc + (r.TV_Spend ?? 0) + (r.Social_Media ?? 0) + (r.Google_Ads ?? 0) + (r.Newspaper ?? 0),
    0
  );
  const bestChannel = [...channelTotals].sort((a, b) => b.corrWithSales - a.corrWithSales)[0] ?? null;

  return {
    rowCount: filtered.length,
    kpis: {
      totalSpend: Math.round(totalSpend),
      totalSales: Math.round(totalSales),
      avgSales: Math.round(filtered.length ? totalSales / filtered.length : 0),
      bestChannelLabel: bestChannel?.label ?? '—',
      bestChannelCorr: bestChannel?.corrWithSales ?? 0,
    },
    correlationMatrix,
    salesTrend,
    channelTotals,
    regionalPerformance,
    selectedChannel: targetChannel,
    distribution,
    scatter,
    boxPlots,
  };
}

function buildHistogram(values: number[], bins: number) {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (Math.abs(max - min) < 1e-9) {
    return [{ binLabel: `${Math.round(min)}`, rangeStart: min, rangeEnd: max, count: values.length }];
  }
  const width = (max - min) / bins;
  const counts = new Array(bins).fill(0);
  for (const v of values) {
    let idx = Math.floor((v - min) / width);
    if (idx >= bins) idx = bins - 1;
    counts[idx]++;
  }
  return counts.map((count, i) => {
    const start = min + i * width;
    const end = start + width;
    return {
      binLabel: `${Math.round(start / 1000)}k`,
      rangeStart: Math.round(start),
      rangeEnd: Math.round(end),
      count,
    };
  });
}
