import React, { useEffect, useState } from 'react';
import { api } from '../services/api.ts';
import {
  CHANNELS,
  CHANNEL_LABELS,
  type ChannelKey,
  type DataQualityStats,
  type PreprocessingParams,
  type PreprocessingResult,
} from '../types.ts';
import { fmtCurrency } from '../utils/format.ts';
import {
  LoadingGrid,
  MetricTile,
  PageHeader,
  PrimaryButton,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

export function PreprocessingPage({
  currencySymbol,
  onDataUpdated,
}: {
  currencySymbol: string;
  onDataUpdated: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [rawQuality, setRawQuality] = useState<DataQualityStats | null>(null);
  const [result, setResult] = useState<PreprocessingResult | null>(null);
  const [showCleaned, setShowCleaned] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const [params, setParams] = useState<PreprocessingParams>({
    missingStrategy: 'median',
    removeDuplicates: true,
    outlierStrategy: 'cap',
    iqrMultiplier: 1.5,
    scaling: 'none',
    applyAdstock: true,
    applySaturation: true,
    adstockRates: { TV_Spend: 0.52, Social_Media: 0.25, Google_Ads: 0.18, Newspaper: 0.30 },
    saturationHalfSat: { TV_Spend: 52000, Social_Media: 24000, Google_Ads: 30000, Newspaper: 12000 },
    saturationShape: { TV_Spend: 1.3, Social_Media: 1.15, Google_Ads: 1.25, Newspaper: 1.1 },
  });

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getLatestPreprocessing();
        setRawQuality(res.rawQuality);
        if (res.latest) {
          setResult(res.latest);
          setParams(res.latest.params);
        } else {
          setParams((prev) => ({ ...prev, saturationHalfSat: res.autoHalfSat }));
        }
      } catch (err) {
        setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Unable to load preprocessing status.' });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const execute = async (override?: Partial<PreprocessingParams>, label?: string) => {
    setRunning(true);
    setNotice(null);
    const nextParams = { ...params, ...override };
    setParams(nextParams);
    try {
      const res = await api.runPreprocessing(nextParams);
      setResult(res);
      setNotice({ type: 'success', message: label ? `${label} — ${res.message}` : res.message });
      onDataUpdated();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Preprocessing failed.' });
    } finally {
      setRunning(false);
    }
  };

  if (loading) return <LoadingGrid cards={4} />;

  const qBefore = result?.before ?? rawQuality;
  const qAfter = result?.after;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Preprocessing"
        description="Detect and treat missing values, remove duplicates, cap IQR outliers, inspect categorical encoding, and apply geometric adstock & Hill saturation transformations."
        actions={
          <PrimaryButton loading={running} onClick={() => void execute(undefined, 'Full pipeline applied')}>
            Apply All Transformations
          </PrimaryButton>
        }
      />

      {notice && <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />}

      {/* Quick Action Bar */}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton
          variant="secondary"
          disabled={running}
          onClick={() =>
            setNotice({
              type: 'info',
              message: `Audit complete: ${rawQuality?.totalMissing ?? 0} missing cell(s), ${rawQuality?.duplicateCount ?? 0} duplicate row(s), and ${rawQuality?.outlierCount ?? 0} IQR outlier(s) detected in raw dataset.`,
            })
          }
        >
          Check Missing Values
        </PrimaryButton>
        <PrimaryButton
          variant="secondary"
          loading={running}
          onClick={() => void execute({ removeDuplicates: true }, 'Duplicates removed')}
        >
          Remove Duplicates
        </PrimaryButton>
        <PrimaryButton
          variant="secondary"
          loading={running}
          onClick={() => void execute({ outlierStrategy: 'cap' }, 'IQR outliers capped')}
        >
          Handle Outliers
        </PrimaryButton>
        <PrimaryButton
          variant="secondary"
          loading={running}
          onClick={() => void execute({ applyAdstock: true, applySaturation: true }, 'Adstock & saturation applied')}
        >
          Apply Transformations
        </PrimaryButton>
        <PrimaryButton
          variant="secondary"
          onClick={() => setShowCleaned((s) => !s)}
          disabled={!result}
        >
          {showCleaned ? 'Hide Cleaned Preview' : 'Preview Cleaned Dataset'}
        </PrimaryButton>
      </div>

      {/* Quality Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Rows Retained"
          value={qAfter ? qAfter.rowCount.toLocaleString() : (qBefore?.rowCount ?? 0).toLocaleString()}
          subtext={result ? `${result.removedRows} row(s) removed` : 'Run pipeline to save cleaned copy'}
        />
        <MetricTile
          label="Missing Cells"
          value={qAfter ? String(qAfter.totalMissing) : String(qBefore?.totalMissing ?? 0)}
          subtext={result ? `${result.imputedCells} cell(s) imputed` : `Raw count: ${qBefore?.totalMissing ?? 0}`}
          tone={(qAfter ? qAfter.totalMissing : qBefore?.totalMissing ?? 0) === 0 ? 'positive' : 'warning'}
        />
        <MetricTile
          label="Duplicate Rows"
          value={qAfter ? String(qAfter.duplicateCount) : String(qBefore?.duplicateCount ?? 0)}
          subtext={`Raw duplicates: ${qBefore?.duplicateCount ?? 0}`}
          tone={(qAfter ? qAfter.duplicateCount : qBefore?.duplicateCount ?? 0) === 0 ? 'positive' : 'warning'}
        />
        <MetricTile
          label="IQR Outliers (Spends)"
          value={qAfter ? String(qAfter.outlierCount) : String(qBefore?.outlierCount ?? 0)}
          subtext={result ? `${result.cappedOutliers} value(s) capped` : `Multiplier: ${params.iqrMultiplier}× IQR`}
        />
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionPanel title="Cleaning & Scaling Rules" subtitle="Configure imputation, duplicate removal, IQR outlier fences, and feature scaling">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Missing Value Strategy</label>
              <select
                value={params.missingStrategy}
                onChange={(e) => setParams({ ...params, missingStrategy: e.target.value as PreprocessingParams['missingStrategy'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="median">Median Imputation (robust to skew)</option>
                <option value="mean">Mean Imputation</option>
                <option value="ffill">Chronological Forward Fill (by Region)</option>
                <option value="drop">Drop Rows with Missing Values</option>
                <option value="none">Leave Unchanged</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Outlier Strategy (IQR)</label>
                <select
                  value={params.outlierStrategy}
                  onChange={(e) => setParams({ ...params, outlierStrategy: e.target.value as PreprocessingParams['outlierStrategy'] })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="cap">Winsorize / Cap at IQR fences</option>
                  <option value="remove">Remove outlier rows</option>
                  <option value="none">Leave unchanged</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  IQR Multiplier <span className="font-mono text-blue-700 dark:text-blue-400">{params.iqrMultiplier.toFixed(1)}×</span>
                </label>
                <input
                  type="range"
                  min={1.0}
                  max={3.0}
                  step={0.1}
                  value={params.iqrMultiplier}
                  onChange={(e) => setParams({ ...params, iqrMultiplier: Number(e.target.value) })}
                  className="w-full mt-2"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Feature Scaling (preview)</label>
              <select
                value={params.scaling}
                onChange={(e) => setParams({ ...params, scaling: e.target.value as PreprocessingParams['scaling'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="none">None (original units / saturation 0–1)</option>
                <option value="standard">Z-score Standardization (μ=0, σ=1)</option>
                <option value="minmax">Min-Max Scaling (0 to 1)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={params.removeDuplicates}
                onChange={(e) => setParams({ ...params, removeDuplicates: e.target.checked })}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              Remove exact duplicate rows
            </label>
          </div>
        </SectionPanel>

        <SectionPanel
          title="Adstock & Saturation Transformations"
          subtitle="Geometric carryover A_t = x_t + θ·A_{t-1} and Hill diminishing returns S(a) = a^s / (a^s + K^s)"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={params.applyAdstock}
                  onChange={(e) => setParams({ ...params, applyAdstock: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
                Apply Geometric Adstock
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={params.applySaturation}
                  onChange={(e) => setParams({ ...params, applySaturation: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
                Apply Hill Saturation
              </label>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              {CHANNELS.map((ch: ChannelKey) => (
                <div key={ch} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-3 font-medium text-slate-800 dark:text-slate-200">{CHANNEL_LABELS[ch]}</div>
                  <div className="col-span-5">
                    <div className="flex justify-between text-slate-500 dark:text-slate-400 mb-0.5">
                      <span>Decay θ</span>
                      <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">{params.adstockRates[ch].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.01}
                      value={params.adstockRates[ch]}
                      onChange={(e) =>
                        setParams({
                          ...params,
                          adstockRates: { ...params.adstockRates, [ch]: Number(e.target.value) },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                  <div className="col-span-4">
                    <div className="flex justify-between text-slate-500 dark:text-slate-400 mb-0.5">
                      <span>Shape s</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">{params.saturationShape[ch].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.4}
                      step={0.05}
                      value={params.saturationShape[ch]}
                      onChange={(e) =>
                        setParams({
                          ...params,
                          saturationShape: { ...params.saturationShape, [ch]: Number(e.target.value) },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </SectionPanel>
      </div>

      {/* Before vs After Statistics Table */}
      {qBefore && (
        <SectionPanel
          title="Before & After Data Quality Comparison"
          subtitle="Column-level missingness, IQR outliers, mean, and standard deviation"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 text-left font-medium">Column</th>
                  <th className="py-2 pr-4 text-right font-medium">Missing (Before)</th>
                  <th className="py-2 pr-4 text-right font-medium">Missing (After)</th>
                  <th className="py-2 pr-4 text-right font-medium">Outliers (Before)</th>
                  <th className="py-2 pr-4 text-right font-medium">Outliers (After)</th>
                  <th className="py-2 pr-4 text-right font-medium">Mean (Before → After)</th>
                  <th className="py-2 text-right font-medium">Std Dev (After)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {[...CHANNELS, 'Sales'].map((col) => (
                  <tr key={col} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 font-mono text-slate-900 dark:text-slate-100">{col}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{qBefore.missingByColumn[col] ?? 0}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{qAfter ? qAfter.missingByColumn[col] ?? 0 : '—'}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{qBefore.outliersByColumn[col] ?? 0}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{qAfter ? qAfter.outliersByColumn[col] ?? 0 : '—'}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {fmtCurrency(qBefore.means[col], currencySymbol)}
                      {qAfter ? ` → ${fmtCurrency(qAfter.means[col], currencySymbol)}` : ''}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {qAfter ? fmtCurrency(qAfter.stds[col], currencySymbol) : fmtCurrency(qBefore.stds[col], currencySymbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionPanel>
      )}

      {/* Region Encoding + Cleaned Dataset Preview */}
      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <SectionPanel title="Categorical Encoding (Region)" subtitle="Integer codes assigned for reference alongside hierarchical grouping">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-left font-medium">Region</th>
                  <th className="py-2 text-right font-medium">Code</th>
                  <th className="py-2 text-right font-medium">Rows</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {result.regionEncoding.map((re) => (
                  <tr key={re.region}>
                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200">{re.region}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{re.code}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{re.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionPanel>

          <SectionPanel
            title="Transformed Feature Preview"
            subtitle="First rows after adstock, saturation, and optional scaling"
            className="lg:col-span-2"
          >
            <div className="overflow-x-auto max-h-[260px] clean-scroll">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-2 text-left font-medium">Date</th>
                    <th className="py-2 px-2 text-left font-medium">Region</th>
                    {CHANNELS.map((ch) => (
                      <th key={ch} className="py-2 px-2 text-right font-medium">{CHANNEL_LABELS[ch]}*</th>
                    ))}
                    <th className="py-2 px-2 text-right font-medium">Sales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {result.transformedPreview.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-1.5 px-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">{String(row.Date)}</td>
                      <td className="py-1.5 px-2 text-slate-800 dark:text-slate-200">{String(row.Region)}</td>
                      {CHANNELS.map((ch) => (
                        <td key={ch} className="py-1.5 px-2 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                          {Number(row[`${CHANNEL_LABELS[ch]}_transformed`]).toFixed(3)}
                        </td>
                      ))}
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtCurrency(Number(row.Sales), currencySymbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionPanel>
        </div>
      )}

      {showCleaned && result && (
        <SectionPanel title="Cleaned Dataset Preview" subtitle="First 20 rows persisted to SQLite as the active modeling table">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-2 text-left font-medium">Date</th>
                  <th className="py-2 px-2 text-left font-medium">Region</th>
                  <th className="py-2 px-2 text-right font-medium">TV Spend</th>
                  <th className="py-2 px-2 text-right font-medium">Social Media</th>
                  <th className="py-2 px-2 text-right font-medium">Google Ads</th>
                  <th className="py-2 px-2 text-right font-medium">Newspaper</th>
                  <th className="py-2 px-2 text-right font-medium">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
                {result.previewRows.map((r) => (
                  <tr key={r.rowIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-1.5 px-2 font-mono tabular-nums">{r.Date}</td>
                    <td className="py-1.5 px-2">{r.Region}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">{fmtCurrency(r.TV_Spend, currencySymbol)}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">{fmtCurrency(r.Social_Media, currencySymbol)}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">{fmtCurrency(r.Google_Ads, currencySymbol)}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">{fmtCurrency(r.Newspaper, currencySymbol)}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">{fmtCurrency(r.Sales, currencySymbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionPanel>
      )}
    </div>
  );
}
