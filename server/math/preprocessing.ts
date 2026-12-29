import {
  CHANNELS,
  CHANNEL_LABELS,
  type ChannelKey,
  type DataQualityStats,
  type MarketingRow,
  type PreprocessingParams,
  type PreprocessingResult,
  type ValidationSummary,
} from '../types.ts';
import { applyAdstockSeries, hillSaturation, mean, median, quantile, stdDev } from './linalg.ts';

const NUMERIC_FIELDS = [...CHANNELS, 'Sales'] as const;

export function normalizeDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const iso = str.slice(0, 10);
    const d = new Date(iso + 'T00:00:00Z');
    return Number.isNaN(d.getTime()) ? null : iso;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function validateRows(rows: MarketingRow[]): ValidationSummary {
  const missingValues: Record<string, number> = {
    Date: 0,
    Region: 0,
    TV_Spend: 0,
    Social_Media: 0,
    Google_Ads: 0,
    Newspaper: 0,
    Sales: 0,
  };
  let invalidDates = 0;
  let negativeSpends = 0;
  const seen = new Set<string>();
  let duplicateRows = 0;
  const regionCounts: Record<string, number> = {};

  for (const r of rows) {
    if (!r.Date || !normalizeDate(r.Date)) {
      missingValues.Date++;
      invalidDates++;
    }
    if (!r.Region || !String(r.Region).trim()) {
      missingValues.Region++;
    } else {
      regionCounts[r.Region] = (regionCounts[r.Region] || 0) + 1;
    }
    for (const field of NUMERIC_FIELDS) {
      const val = r[field];
      if (val === null || val === undefined || Number.isNaN(val)) {
        missingValues[field]++;
      } else if (field !== 'Sales' && val < 0) {
        negativeSpends++;
      }
    }
    const sig = `${r.Date}|${r.Region}|${r.TV_Spend}|${r.Social_Media}|${r.Google_Ads}|${r.Newspaper}|${r.Sales}`;
    if (seen.has(sig)) duplicateRows++;
    else seen.add(sig);
  }

  const totalMissing = Object.values(missingValues).reduce((a, b) => a + b, 0);
  const warnings: string[] = [];
  const errors: string[] = [];

  if (rows.length === 0) errors.push('Dataset contains no rows.');
  if (rows.length < 20) warnings.push('Very few rows (<20); statistical reliability will be limited.');
  if (totalMissing > 0) warnings.push(`${totalMissing} missing cell(s) detected across columns.`);
  if (duplicateRows > 0) warnings.push(`${duplicateRows} exact duplicate row(s) detected.`);
  if (invalidDates > 0) warnings.push(`${invalidDates} invalid date value(s) detected.`);
  if (negativeSpends > 0) warnings.push(`${negativeSpends} negative marketing spend value(s) detected.`);

  const regions = Object.keys(regionCounts);
  if (regions.length < 2) {
    warnings.push('Only one region present. Hierarchical regional modeling requires at least 2 regions.');
  }

  return {
    missingValues,
    totalMissing,
    duplicateRows,
    invalidDates,
    negativeSpends,
    regionCounts,
    warnings,
    errors,
    isValid: errors.length === 0,
  };
}

export function computeDataQualityStats(rows: MarketingRow[], iqrMultiplier = 1.5): DataQualityStats {
  const missingByColumn: Record<string, number> = {
    Date: 0,
    Region: 0,
    TV_Spend: 0,
    Social_Media: 0,
    Google_Ads: 0,
    Newspaper: 0,
    Sales: 0,
  };
  const outliersByColumn: Record<string, number> = {};
  const means: Record<string, number> = {};
  const stds: Record<string, number> = {};
  const seen = new Set<string>();
  let duplicateCount = 0;

  for (const r of rows) {
    if (!r.Date) missingByColumn.Date++;
    if (!r.Region) missingByColumn.Region++;
    for (const f of NUMERIC_FIELDS) {
      if (r[f] === null || r[f] === undefined || Number.isNaN(r[f])) missingByColumn[f]++;
    }
    const sig = `${r.Date}|${r.Region}|${r.TV_Spend}|${r.Social_Media}|${r.Google_Ads}|${r.Newspaper}|${r.Sales}`;
    if (seen.has(sig)) duplicateCount++;
    else seen.add(sig);
  }

  let outlierCount = 0;
  for (const f of NUMERIC_FIELDS) {
    const vals = rows.map((r) => r[f]).filter((v): v is number => v !== null && Number.isFinite(v));
    means[f] = vals.length ? mean(vals) : 0;
    stds[f] = vals.length > 1 ? stdDev(vals) : 0;
    if (vals.length >= 4) {
      const sorted = [...vals].sort((a, b) => a - b);
      const q1 = quantile(sorted, 0.25);
      const q3 = quantile(sorted, 0.75);
      const iqr = q3 - q1;
      const lower = q1 - iqrMultiplier * iqr;
      const upper = q3 + iqrMultiplier * iqr;
      const count = vals.filter((v) => v < lower || v > upper).length;
      outliersByColumn[f] = count;
      outlierCount += count;
    } else {
      outliersByColumn[f] = 0;
    }
  }

  const totalMissing = Object.values(missingByColumn).reduce((a, b) => a + b, 0);
  return {
    rowCount: rows.length,
    totalMissing,
    missingByColumn,
    duplicateCount,
    outlierCount,
    outliersByColumn,
    means,
    stds,
  };
}

/**
 * Compute default half-saturation points from observed adstocked data (median of adstocked spend).
 */
export function computeAutoHalfSaturation(
  rows: MarketingRow[],
  adstockRates: Record<ChannelKey, number>
): Record<ChannelKey, number> {
  const byRegion = groupRowsByRegionSorted(rows);
  const out = {} as Record<ChannelKey, number>;

  for (const ch of CHANNELS) {
    const allAdstocked: number[] = [];
    for (const rRows of Object.values(byRegion)) {
      const raw = rRows.map((r) => r[ch] ?? 0);
      const ad = applyAdstockSeries(raw, adstockRates[ch]);
      allAdstocked.push(...ad.filter((v) => v > 0));
    }
    const med = allAdstocked.length ? median(allAdstocked) : 10000;
    out[ch] = Math.max(100, Math.round(med * 1.15));
  }
  return out;
}

export function groupRowsByRegionSorted(rows: MarketingRow[]): Record<string, MarketingRow[]> {
  const map: Record<string, MarketingRow[]> = {};
  for (const r of rows) {
    if (!map[r.Region]) map[r.Region] = [];
    map[r.Region].push(r);
  }
  for (const key of Object.keys(map)) {
    map[key].sort((a, b) => a.Date.localeCompare(b.Date));
  }
  return map;
}

/**
 * Apply adstock (chronologically per region) and Hill saturation to rows.
 * Returns transformed matrix rows in the same order as input (sorted by Date, Region).
 */
export function buildTransformedRows(
  rows: MarketingRow[],
  options: {
    applyAdstock: boolean;
    applySaturation: boolean;
    adstockRates: Record<ChannelKey, number>;
    saturationHalfSat: Record<ChannelKey, number>;
    saturationShape: Record<ChannelKey, number>;
  }
): Array<{
  row: MarketingRow;
  features: Record<ChannelKey, number>;
  adstocked: Record<ChannelKey, number>;
}> {
  const byRegion = groupRowsByRegionSorted(rows);
  const result: Array<{
    row: MarketingRow;
    features: Record<ChannelKey, number>;
    adstocked: Record<ChannelKey, number>;
  }> = [];

  for (const regionRows of Object.values(byRegion)) {
    const adMap = {} as Record<ChannelKey, number[]>;
    for (const ch of CHANNELS) {
      const raw = regionRows.map((r) => Math.max(0, r[ch] ?? 0));
      adMap[ch] = options.applyAdstock ? applyAdstockSeries(raw, options.adstockRates[ch]) : raw;
    }

    for (let i = 0; i < regionRows.length; i++) {
      const features = {} as Record<ChannelKey, number>;
      const adstocked = {} as Record<ChannelKey, number>;
      for (const ch of CHANNELS) {
        const adVal = adMap[ch][i];
        adstocked[ch] = adVal;
        features[ch] = options.applySaturation
          ? hillSaturation(adVal, options.saturationHalfSat[ch], options.saturationShape[ch])
          : adVal;
      }
      result.push({ row: regionRows[i], features, adstocked });
    }
  }

  result.sort((a, b) =>
    a.row.Date === b.row.Date
      ? a.row.Region.localeCompare(b.row.Region)
      : a.row.Date.localeCompare(b.row.Date)
  );
  return result;
}

export function runPreprocessing(
  datasetId: number,
  rawRows: MarketingRow[],
  params: PreprocessingParams
): { cleanedRows: MarketingRow[]; result: PreprocessingResult } {
  const before = computeDataQualityStats(rawRows, params.iqrMultiplier);
  let rows: MarketingRow[] = rawRows.map((r) => ({ ...r }));
  let removedRows = 0;
  let imputedCells = 0;
  let cappedOutliers = 0;

  // 1. Date normalization & negative spend correction
  rows = rows
    .map((r) => {
      const nd = normalizeDate(r.Date);
      return {
        ...r,
        Date: nd ?? '',
        Region: String(r.Region ?? '').trim() || 'Unknown',
        TV_Spend: r.TV_Spend !== null && Number.isFinite(r.TV_Spend) ? Math.max(0, r.TV_Spend) : null,
        Social_Media: r.Social_Media !== null && Number.isFinite(r.Social_Media) ? Math.max(0, r.Social_Media) : null,
        Google_Ads: r.Google_Ads !== null && Number.isFinite(r.Google_Ads) ? Math.max(0, r.Google_Ads) : null,
        Newspaper: r.Newspaper !== null && Number.isFinite(r.Newspaper) ? Math.max(0, r.Newspaper) : null,
        Sales: r.Sales !== null && Number.isFinite(r.Sales) ? r.Sales : null,
      };
    })
    .filter((r) => {
      if (!r.Date) {
        removedRows++;
        return false;
      }
      return true;
    });

  // Sort chronologically before forward fill
  rows.sort((a, b) => (a.Date === b.Date ? a.Region.localeCompare(b.Region) : a.Date.localeCompare(b.Date)));

  // 2. Duplicate removal
  if (params.removeDuplicates) {
    const seen = new Set<string>();
    const deduped: MarketingRow[] = [];
    for (const r of rows) {
      const sig = `${r.Date}|${r.Region}|${r.TV_Spend}|${r.Social_Media}|${r.Google_Ads}|${r.Newspaper}|${r.Sales}`;
      if (seen.has(sig)) {
        removedRows++;
      } else {
        seen.add(sig);
        deduped.push(r);
      }
    }
    rows = deduped;
  }

  // 3. Missing value handling
  if (params.missingStrategy === 'drop') {
    const filtered = rows.filter((r) => NUMERIC_FIELDS.every((f) => r[f] !== null && Number.isFinite(r[f])));
    removedRows += rows.length - filtered.length;
    rows = filtered;
  } else if (params.missingStrategy === 'mean' || params.missingStrategy === 'median') {
    const fillVals: Record<string, number> = {};
    for (const f of NUMERIC_FIELDS) {
      const vals = rows.map((r) => r[f]).filter((v): v is number => v !== null && Number.isFinite(v));
      fillVals[f] = vals.length
        ? params.missingStrategy === 'mean'
          ? mean(vals)
          : median(vals)
        : 0;
    }
    for (const r of rows) {
      for (const f of NUMERIC_FIELDS) {
        if (r[f] === null || !Number.isFinite(r[f])) {
          r[f] = Math.round(fillVals[f] * 100) / 100;
          imputedCells++;
        }
      }
    }
  } else if (params.missingStrategy === 'ffill') {
    const lastByRegion: Record<string, Partial<Record<(typeof NUMERIC_FIELDS)[number], number>>> = {};
    const globalMeans: Record<string, number> = {};
    for (const f of NUMERIC_FIELDS) {
      const vals = rows.map((r) => r[f]).filter((v): v is number => v !== null && Number.isFinite(v));
      globalMeans[f] = vals.length ? mean(vals) : 0;
    }
    for (const r of rows) {
      if (!lastByRegion[r.Region]) lastByRegion[r.Region] = {};
      for (const f of NUMERIC_FIELDS) {
        const cur = r[f];
        if (cur === null || !Number.isFinite(cur)) {
          const fallback = lastByRegion[r.Region][f] ?? globalMeans[f];
          r[f] = Math.round(fallback * 100) / 100;
          imputedCells++;
        } else {
          lastByRegion[r.Region][f] = cur;
        }
      }
    }
  }

  // 4. IQR Outlier handling
  if (params.outlierStrategy !== 'none') {
    const bounds: Record<string, { lower: number; upper: number }> = {};
    for (const f of CHANNELS) {
      const vals = rows
        .map((r) => r[f])
        .filter((v): v is number => v !== null && Number.isFinite(v))
        .sort((a, b) => a - b);
      if (vals.length >= 4) {
        const q1 = quantile(vals, 0.25);
        const q3 = quantile(vals, 0.75);
        const iqr = q3 - q1;
        bounds[f] = {
          lower: Math.max(0, q1 - params.iqrMultiplier * iqr),
          upper: q3 + params.iqrMultiplier * iqr,
        };
      }
    }

    if (params.outlierStrategy === 'cap') {
      for (const r of rows) {
        for (const f of CHANNELS) {
          const b = bounds[f];
          const v = r[f];
          if (!b || v === null || !Number.isFinite(v)) continue;
          if (v < b.lower) {
            r[f] = Math.round(b.lower * 100) / 100;
            cappedOutliers++;
          } else if (v > b.upper) {
            r[f] = Math.round(b.upper * 100) / 100;
            cappedOutliers++;
          }
        }
      }
    } else if (params.outlierStrategy === 'remove') {
      const kept = rows.filter((r) =>
        CHANNELS.every((f) => {
          const b = bounds[f];
          const v = r[f];
          if (!b || v === null) return true;
          return v >= b.lower && v <= b.upper;
        })
      );
      removedRows += rows.length - kept.length;
      rows = kept;
    }
  }

  rows = rows.map((r, idx) => ({ ...r, rowIndex: idx + 1 }));
  const after = computeDataQualityStats(rows, params.iqrMultiplier);

  // Region categorical encoding table
  const regionCounts: Record<string, number> = {};
  for (const r of rows) {
    regionCounts[r.Region] = (regionCounts[r.Region] || 0) + 1;
  }
  const regionEncoding = Object.keys(regionCounts)
    .sort()
    .map((region, idx) => ({ region, code: idx, count: regionCounts[region] }));

  // Build transformed preview (adstock, saturation, optional scaling)
  const effectiveHalfSat = { ...params.saturationHalfSat };
  const autoHS = computeAutoHalfSaturation(rows, params.adstockRates);
  for (const ch of CHANNELS) {
    if (!effectiveHalfSat[ch] || effectiveHalfSat[ch] <= 0) {
      effectiveHalfSat[ch] = autoHS[ch];
    }
  }

  const transformedAll = buildTransformedRows(rows, {
    applyAdstock: params.applyAdstock,
    applySaturation: params.applySaturation,
    adstockRates: params.adstockRates,
    saturationHalfSat: effectiveHalfSat,
    saturationShape: params.saturationShape,
  });

  // Scaling stats
  const colStats: Record<ChannelKey, { mean: number; std: number; min: number; max: number }> =
    {} as Record<ChannelKey, { mean: number; std: number; min: number; max: number }>;
  for (const ch of CHANNELS) {
    const vals = transformedAll.map((t) => t.features[ch]);
    colStats[ch] = {
      mean: mean(vals),
      std: stdDev(vals) || 1,
      min: Math.min(...vals),
      max: Math.max(...vals),
    };
  }

  const transformedPreview = transformedAll.slice(0, 15).map((t) => {
    const rec: Record<string, string | number> = {
      Date: t.row.Date,
      Region: t.row.Region,
      Sales: Math.round((t.row.Sales ?? 0) * 100) / 100,
    };
    for (const ch of CHANNELS) {
      let val = t.features[ch];
      if (params.scaling === 'standard') {
        val = (val - colStats[ch].mean) / colStats[ch].std;
      } else if (params.scaling === 'minmax') {
        const range = colStats[ch].max - colStats[ch].min || 1;
        val = (val - colStats[ch].min) / range;
      }
      rec[`${CHANNEL_LABELS[ch]}_raw`] = Math.round((t.row[ch] ?? 0) * 100) / 100;
      rec[`${CHANNEL_LABELS[ch]}_transformed`] = Math.round(val * 10000) / 10000;
    }
    return rec;
  });

  const result: PreprocessingResult = {
    datasetId,
    params: { ...params, saturationHalfSat: effectiveHalfSat },
    before,
    after,
    cleanedRowCount: rows.length,
    removedRows,
    imputedCells,
    cappedOutliers,
    regionEncoding,
    previewRows: rows.slice(0, 20),
    transformedPreview,
    message: `Preprocessing complete: ${rows.length} rows retained, ${imputedCells} cells imputed, ${removedRows} rows removed, ${cappedOutliers} outliers capped.`,
    appliedAt: new Date().toISOString(),
  };

  return { cleanedRows: rows, result };
}
