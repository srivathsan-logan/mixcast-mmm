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
import { api } from '../services/api.ts';
import { CHANNELS, CHANNEL_LABELS, type ChannelKey, type HierarchicalModelResult } from '../types.ts';
import { fmtCompact, fmtCurrency, fmtDateShort } from '../utils/format.ts';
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

export function HierarchicalModelPage({
  currencySymbol,
  onModelTrained,
}: {
  currencySymbol: string;
  onModelTrained: () => void;
}) {
  const { chartTheme } = useTheme();
  const [model, setModel] = useState<HierarchicalModelResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [trainRatio, setTrainRatio] = useState(0.8);
  const [useTransformed, setUseTransformed] = useState(true);
  const [randomSlopeChannels, setRandomSlopeChannels] = useState<ChannelKey[]>([...CHANNELS]);
  const [selectedRegion, setSelectedRegion] = useState<string>('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getLatestHierarchicalModel();
        if (res.model) {
          setModel(res.model);
          setTrainRatio(res.model.trainRatio);
          setUseTransformed(res.model.useTransformed);
          setRandomSlopeChannels(res.model.randomSlopeChannels);
          setSelectedRegion(res.model.regionalEffects[0]?.region ?? '');
        }
      } catch (err) {
        setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Unable to load Hierarchical Model.' });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const toggleChannel = (ch: ChannelKey) => {
    setRandomSlopeChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  };

  const handleTrain = async () => {
    setTraining(true);
    setNotice(null);
    try {
      const res = await api.trainHierarchicalModel({
        trainRatio,
        useTransformed,
        randomSlopeChannels,
      });
      setModel(res);
      setSelectedRegion(res.regionalEffects[0]?.region ?? '');
      setNotice({
        type: 'success',
        message: `Hierarchical MixedLM converged in ${res.iterations} EM iterations. Holdout R² = ${res.testMetrics.r2.toFixed(3)}, RMSE = ${fmtCurrency(res.testMetrics.rmse, currencySymbol)}.`,
      });
      onModelTrained();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Hierarchical model training failed.' });
    } finally {
      setTraining(false);
    }
  };

  if (loading) return <LoadingGrid cards={4} />;

  const activeRegionEff = model?.regionalEffects.find((r) => r.region === selectedRegion) ?? model?.regionalEffects[0];
  const regionTestSeries =
    model && activeRegionEff
      ? model.predictions
          .filter((p) => p.split === 'test' && p.region === activeRegionEff.region)
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];

  const regionalSlopeChartData =
    model?.regionalEffects.map((r) => ({
      region: r.region,
      TV_Spend: r.effectiveSlopes.TV_Spend,
      Social_Media: r.effectiveSlopes.Social_Media,
      Google_Ads: r.effectiveSlopes.Google_Ads,
      Newspaper: r.effectiveSlopes.Newspaper,
    })) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hierarchical Mixed-Effects Model"
        description="Linear MixedLM with partial pooling across Region: global fixed effects β, random intercepts, and random slopes estimated via EM/REML."
        actions={
          <PrimaryButton loading={training} onClick={() => void handleTrain()}>
            Train Hierarchical Model
          </PrimaryButton>
        }
      />

      {notice && <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />}

      {/* Configuration Toolbar */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-6">
          <div className="min-w-[240px]">
            <label className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              <span>Chronological Train Split</span>
              <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">{Math.round(trainRatio * 100)}% Train / {Math.round((1 - trainRatio) * 100)}% Test</span>
            </label>
            <input
              type="range"
              min={0.6}
              max={0.9}
              step={0.05}
              value={trainRatio}
              onChange={(e) => setTrainRatio(Number(e.target.value))}
              className="w-full"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useTransformed}
              onChange={(e) => setUseTransformed(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
            />
            Use Adstock & Hill Saturation features
          </label>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4 text-xs">
          <span className="font-medium text-slate-600 dark:text-slate-400">Random slopes by Region:</span>
          {CHANNELS.map((ch) => (
            <label key={ch} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={randomSlopeChannels.includes(ch)}
                onChange={() => toggleChannel(ch)}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              {CHANNEL_LABELS[ch]}
            </label>
          ))}
        </div>
      </div>

      {!model ? (
        <EmptyState
          title="Hierarchical Model Not Yet Trained"
          description="Fit the MixedLM model to estimate region-specific random intercepts, random slopes, and partial pooling."
          actionLabel="Train Hierarchical Model"
          onAction={() => void handleTrain()}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Test R² Score"
              value={model.testMetrics.r2.toFixed(4)}
              subtext={`Train R²: ${model.trainMetrics.r2.toFixed(4)}`}
              tone="positive"
            />
            <MetricTile
              label="Test RMSE"
              value={fmtCurrency(model.testMetrics.rmse, currencySymbol)}
              subtext={`Test MAE: ${fmtCurrency(model.testMetrics.mae, currencySymbol)}`}
            />
            <MetricTile
              label="Intraclass Corr. (ICC)"
              value={`${(model.icc * 100).toFixed(1)}%`}
              subtext="Share of variance across regions"
              tone="accent"
            />
            <MetricTile
              label="EM Convergence"
              value={model.converged ? 'Converged' : 'Max Iter'}
              subtext={`${model.iterations} iterations · LogLik ${Math.round(model.logLikelihood).toLocaleString()}`}
            />
          </div>

          {/* Why Hierarchical differs from Base */}
          <SectionPanel title="How Hierarchical Modeling Differs from Base OLS" subtitle="Variance decomposition and partial pooling interpretation">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{model.explanation}</p>
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Global Intercept (β₀)</span>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {fmtCurrency(model.globalIntercept, currencySymbol)}
                </div>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Random Intercept Variance (τ₀²)</span>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {Math.round(model.randomInterceptVariance).toLocaleString()}
                </div>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Residual Variance (σ²)</span>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {Math.round(model.residualVariance).toLocaleString()}
                </div>
              </div>
            </div>
          </SectionPanel>

          {/* Global Fixed Effects Table */}
          <SectionPanel title="Global Fixed Effects (Pooled Population Slopes)" subtitle="Average marketing effectiveness across all regions with 95% confidence intervals">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 text-left font-medium">Channel</th>
                    <th className="py-2 pr-4 text-right font-medium">Global Slope (β)</th>
                    <th className="py-2 pr-4 text-right font-medium">Std Error</th>
                    <th className="py-2 pr-4 text-right font-medium">t-Statistic</th>
                    <th className="py-2 pr-4 text-right font-medium">p-Value</th>
                    <th className="py-2 text-right font-medium">95% CI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {model.globalCoefficients.map((c) => (
                    <tr key={c.feature} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">{c.label}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                        {model.useTransformed ? Math.round(c.estimate).toLocaleString() : c.estimate.toFixed(4)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {model.useTransformed ? Math.round(c.stdError).toLocaleString() : c.stdError.toFixed(4)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{c.tStat.toFixed(2)}</td>
                      <td className={`py-2.5 pr-4 text-right font-mono tabular-nums ${c.pValue < 0.05 ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400'}`}>
                        {c.pValue < 0.0001 ? '<0.0001' : c.pValue.toFixed(4)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        [{model.useTransformed ? Math.round(c.ciLower).toLocaleString() : c.ciLower.toFixed(3)}, {model.useTransformed ? Math.round(c.ciUpper).toLocaleString() : c.ciUpper.toFixed(3)}]
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionPanel>

          {/* Regional Effective Coefficients Chart & Table */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Estimated Regional Marketing Effects"
              subtitle="Effective slopes (β + BLUP random effect b_g) showing regional responsiveness differences"
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={regionalSlopeChartData} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="region" tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v))} tick={{ fontSize: 11, fill: chartTheme.tick }} width={54} />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursorColor }}
                      formatter={(v, name) => [
                        model.useTransformed ? Math.round(Number(v ?? 0)).toLocaleString() : Number(v ?? 0).toFixed(4),
                        String(name ?? ''),
                      ]}
                      contentStyle={chartTheme.tooltipStyle}
                      labelStyle={chartTheme.tooltipLabelStyle}
                      itemStyle={chartTheme.tooltipItemStyle}
                    />
                    <Legend wrapperStyle={{ ...chartTheme.legendStyle, fontSize: 11 }} />
                    {CHANNELS.map((ch) => (
                      <Bar key={ch} dataKey={ch} name={CHANNEL_LABELS[ch]} fill={chartTheme.channelColors[ch]} radius={[3, 3, 0, 0]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title={`Regional Actual vs Predicted (${activeRegionEff?.region ?? ''})`}
              subtitle="Inspect holdout predictive accuracy for a specific geographic market"
              action={
                <select
                  value={activeRegionEff?.region ?? ''}
                  onChange={(e) => setSelectedRegion(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {model.regionalEffects.map((r) => (
                    <option key={r.region} value={r.region}>{r.region}</option>
                  ))}
                </select>
              }
            >
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={regionTestSeries} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="date" tickFormatter={(v) => fmtDateShort(String(v))} tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                    <Tooltip formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                    <Line type="monotone" dataKey="actual" name="Actual Sales" stroke={chartTheme.actualLine} strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="predicted" name="Predicted Sales" stroke="#14B8A6" strokeWidth={2} strokeDasharray="5 3" dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Regional Random Effects Table */}
          <SectionPanel title="Region-Level Random Effects (BLUPs) & Holdout Accuracy" subtitle="Partial pooling shrinks small-sample regions toward the global population intercept and slopes">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-medium">Region</th>
                    <th className="py-2 pr-3 text-right font-medium">Train Obs</th>
                    <th className="py-2 pr-3 text-right font-medium">Random Int. (u₀)</th>
                    <th className="py-2 pr-3 text-right font-medium">Effective Int.</th>
                    <th className="py-2 pr-3 text-right font-medium">TV Slope</th>
                    <th className="py-2 pr-3 text-right font-medium">Social Slope</th>
                    <th className="py-2 pr-3 text-right font-medium">Google Slope</th>
                    <th className="py-2 pr-3 text-right font-medium">News Slope</th>
                    <th className="py-2 pr-3 text-right font-medium">Test R²</th>
                    <th className="py-2 text-right font-medium">Test RMSE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {model.regionalEffects.map((r) => (
                    <tr
                      key={r.region}
                      onClick={() => setSelectedRegion(r.region)}
                      className={`cursor-pointer transition-colors ${
                        activeRegionEff?.region === r.region
                          ? 'bg-blue-50/60 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">{r.region}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{r.nObs}</td>
                      <td className={`py-2.5 pr-3 text-right font-mono tabular-nums ${r.randomIntercept >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        {r.randomIntercept >= 0 ? '+' : ''}{fmtCurrency(r.randomIntercept, currencySymbol)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {fmtCurrency(r.effectiveIntercept, currencySymbol)}
                      </td>
                      {CHANNELS.map((ch) => (
                        <td key={ch} className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {model.useTransformed ? Math.round(r.effectiveSlopes[ch]).toLocaleString() : r.effectiveSlopes[ch].toFixed(3)}
                        </td>
                      ))}
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                        {r.testMetrics.r2.toFixed(3)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtCurrency(r.testMetrics.rmse, currencySymbol)}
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
