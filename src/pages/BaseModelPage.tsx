import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api.ts';
import { CHANNELS, CHANNEL_LABELS, type BaseModelResult, type ChannelKey } from '../types.ts';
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

export function BaseModelPage({
  currencySymbol,
  onModelTrained,
}: {
  currencySymbol: string;
  onModelTrained: () => void;
}) {
  const { chartTheme } = useTheme();
  const [model, setModel] = useState<BaseModelResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [trainRatio, setTrainRatio] = useState(0.8);
  const [useTransformed, setUseTransformed] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Interactive sales prediction form
  const [predInputs, setPredInputs] = useState<Record<ChannelKey, number>>({
    TV_Spend: 25000,
    Social_Media: 15000,
    Google_Ads: 20000,
    Newspaper: 6000,
  });
  const [predOutput, setPredOutput] = useState<{
    predictedSales: number;
    baseline: number;
    breakdown: Record<ChannelKey, number>;
  } | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getLatestBaseModel();
        if (res.model) {
          setModel(res.model);
          setTrainRatio(res.model.trainRatio);
          setUseTransformed(res.model.useTransformed);
        }
      } catch (err) {
        setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load Base Model.' });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const handleTrain = async () => {
    setTraining(true);
    setNotice(null);
    try {
      const res = await api.trainBaseModel({ trainRatio, useTransformed });
      setModel(res);
      setPredOutput(null);
      setNotice({
        type: 'success',
        message: `Base OLS Model trained successfully. Holdout R² = ${res.testMetrics.r2.toFixed(3)}, RMSE = ${fmtCurrency(res.testMetrics.rmse, currencySymbol)}.`,
      });
      onModelTrained();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Training failed.' });
    } finally {
      setTraining(false);
    }
  };

  const handlePredict = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.predictBaseModel(predInputs);
      setPredOutput(res);
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Prediction failed.' });
    }
  };

  if (loading) return <LoadingGrid cards={4} />;

  // Aggregate test predictions by date for cleaner Actual vs Predicted line chart
  const testSeries = model
    ? Array.from(
        model.predictions
          .filter((p) => p.split === 'test')
          .reduce((map, p) => {
            const cur = map.get(p.date) ?? { date: p.date, actual: 0, predicted: 0 };
            cur.actual += p.actual;
            cur.predicted += p.predicted;
            map.set(p.date, cur);
            return map;
          }, new Map<string, { date: string; actual: number; predicted: number }>())
          .values()
      ).sort((a, b) => a.date.localeCompare(b.date))
    : [];

  const residualPoints = model
    ? model.predictions.map((p, idx) => ({
        idx: idx + 1,
        predicted: p.predicted,
        residual: p.residual,
        split: p.split,
      }))
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Base Model (Multiple Linear Regression)"
        description="Pooled OLS regression estimating Sales = β₀ + β₁(TV) + β₂(Social Media) + β₃(Google Ads) + β₄(Newspaper) + ε with a chronological train/test split."
        actions={
          <PrimaryButton loading={training} onClick={() => void handleTrain()}>
            Train Base Model
          </PrimaryButton>
        }
      />

      {notice && <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />}

      {/* Training Controls */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center gap-6">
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
        {model && (
          <div className="ml-auto text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Train: {model.trainRange.start} → {model.trainRange.end} ({model.trainRange.count} rows) · Test: {model.testRange.count} rows
          </div>
        )}
      </div>

      {!model ? (
        <EmptyState
          title="Base Model Not Yet Trained"
          description="Click Train Base Model to fit the Multiple Linear Regression equation on the active dataset."
          actionLabel="Train Base Model"
          onAction={() => void handleTrain()}
        />
      ) : (
        <>
          {/* Evaluation KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Test R² Score"
              value={model.testMetrics.r2.toFixed(4)}
              subtext={`Train R²: ${model.trainMetrics.r2.toFixed(4)} · Adj: ${model.testMetrics.adjR2.toFixed(4)}`}
              tone="accent"
            />
            <MetricTile
              label="Test RMSE"
              value={fmtCurrency(model.testMetrics.rmse, currencySymbol)}
              subtext={`Train RMSE: ${fmtCurrency(model.trainMetrics.rmse, currencySymbol)}`}
            />
            <MetricTile
              label="Test MAE"
              value={fmtCurrency(model.testMetrics.mae, currencySymbol)}
              subtext={`Intercept β₀: ${fmtCurrency(model.intercept, currencySymbol)}`}
            />
            <MetricTile
              label="Test MAPE"
              value={model.testMetrics.mape !== null ? `${model.testMetrics.mape.toFixed(2)}%` : 'N/A'}
              subtext={`Durbin-Watson: ${model.residualStats.durbinWatson.toFixed(2)}`}
            />
          </div>

          {/* Fitted Equation */}
          <SectionPanel title="Estimated Regression Equation" subtitle="Fitted via ordinary least squares on chronological training window">
            <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-4 py-3 font-mono text-xs sm:text-sm text-slate-900 dark:text-slate-100 overflow-x-auto">
              {model.equation}
            </div>
            {model.useTransformed && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                * Asterisk denotes geometric adstock and Hill diminishing-returns saturation transform applied per region chronologically before OLS fitting.
              </p>
            )}
          </SectionPanel>

          {/* Coefficients Table + Interpretations */}
          <SectionPanel title="Regression Coefficients & Statistical Inference" subtitle="Standard errors, t-statistics, two-tailed p-values, and 95% confidence intervals">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 text-left font-medium">Channel</th>
                    <th className="py-2 pr-4 text-right font-medium">Coefficient (β)</th>
                    <th className="py-2 pr-4 text-right font-medium">Std Error</th>
                    <th className="py-2 pr-4 text-right font-medium">t-Statistic</th>
                    <th className="py-2 pr-4 text-right font-medium">p-Value</th>
                    <th className="py-2 text-right font-medium">95% CI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  <tr className="bg-slate-50/50 dark:bg-slate-800/30">
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">Intercept (β₀)</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">{model.intercept.toLocaleString()}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-400 dark:text-slate-500">—</td>
                    <td className="py-2.5 pr-4 text-right text-slate-400 dark:text-slate-500">—</td>
                    <td className="py-2.5 pr-4 text-right text-slate-400 dark:text-slate-500">—</td>
                    <td className="py-2.5 text-right text-slate-400 dark:text-slate-500">—</td>
                  </tr>
                  {model.coefficients.map((c) => (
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

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Coefficient Interpretations</h3>
              {model.coefficients.map((c) => (
                <p key={c.feature} className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{c.label}:</span> {c.interpretation}
                </p>
              ))}
            </div>
          </SectionPanel>

          {/* Actual vs Predicted & Residual Plots */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <SectionPanel
              title="Actual vs Predicted Sales (Holdout Period)"
              subtitle="Aggregated weekly total across regions on the unseen chronological test set"
            >
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={testSeries} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="date" tickFormatter={(v) => fmtDateShort(String(v))} tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                    <Tooltip formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Legend wrapperStyle={chartTheme.legendStyle} />
                    <Line type="monotone" dataKey="actual" name="Actual Sales" stroke={chartTheme.actualLine} strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="predicted" name="Predicted Sales" stroke="#3B82F6" strokeWidth={2} strokeDasharray="5 3" dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>

            <SectionPanel
              title="Residual Diagnostics (Residuals vs Predicted)"
              subtitle={`Residual mean = ${fmtCurrency(model.residualStats.mean, currencySymbol)}, std = ${fmtCurrency(model.residualStats.std, currencySymbol)}`}
            >
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis type="number" dataKey="predicted" name="Predicted" tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} />
                    <YAxis type="number" dataKey="residual" name="Residual" tickFormatter={(v) => fmtCompact(Number(v), currencySymbol)} tick={{ fontSize: 11, fill: chartTheme.tick }} width={58} />
                    <ReferenceLine y={0} stroke={chartTheme.referenceLine} strokeDasharray="4 4" />
                    <Tooltip cursor={{ strokeDasharray: '3 3', stroke: chartTheme.tick }} formatter={(v) => fmtCurrency(Number(v ?? 0), currencySymbol)} contentStyle={chartTheme.tooltipStyle} labelStyle={chartTheme.tooltipLabelStyle} itemStyle={chartTheme.tooltipItemStyle} />
                    <Scatter data={residualPoints.filter((p) => p.split === 'train')} name="Train" fill="#94A3B8" fillOpacity={0.5} />
                    <Scatter data={residualPoints.filter((p) => p.split === 'test')} name="Test" fill="#3B82F6" fillOpacity={0.85} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </SectionPanel>
          </div>

          {/* Interactive Sales Prediction Form */}
          <SectionPanel
            title="Predict Weekly Sales"
            subtitle="Enter hypothetical weekly marketing spend per channel to compute predicted sales from the fitted Base Model"
          >
            <form onSubmit={(e) => void handlePredict(e)} className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-end">
              {CHANNELS.map((ch) => (
                <div key={ch}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {CHANNEL_LABELS[ch]} ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={predInputs[ch]}
                    onChange={(e) => setPredInputs({ ...predInputs, [ch]: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              ))}
              <div>
                <PrimaryButton type="submit">Predict Sales</PrimaryButton>
              </div>
            </form>

            {predOutput && (
              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-5 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Predicted Sales</span>
                  <div className="mt-1 text-lg font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                    {fmtCurrency(predOutput.predictedSales, currencySymbol)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Baseline (Intercept)</span>
                  <div className="mt-1 text-base font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {fmtCurrency(predOutput.baseline, currencySymbol)}
                  </div>
                </div>
                {CHANNELS.map((ch) => (
                  <div key={ch}>
                    <span className="text-slate-500 dark:text-slate-400">{CHANNEL_LABELS[ch]} Lift</span>
                    <div className="mt-1 text-base font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      +{fmtCurrency(predOutput.breakdown[ch], currencySymbol)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionPanel>
        </>
      )}
    </div>
  );
}
