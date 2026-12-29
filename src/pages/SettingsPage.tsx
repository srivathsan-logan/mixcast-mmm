import React, { useEffect, useState } from 'react';
import { Moon, RotateCcw, Save, Sun } from 'lucide-react';
import { api } from '../services/api.ts';
import { CHANNELS, CHANNEL_LABELS, type AppSettings } from '../types.ts';
import { fmtCurrency } from '../utils/format.ts';
import { useTheme } from '../context/ThemeContext.tsx';
import {
  LoadingGrid,
  PageHeader,
  PrimaryButton,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

export function SettingsPage({
  onSettingsChanged,
  onAnalysisReset,
}: {
  onSettingsChanged: (s: AppSettings) => void;
  onAnalysisReset: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [history, setHistory] = useState<{
    models: Array<{ id: number; modelType: string; testR2: number; testRmse: number; testMae: number; createdAt: string }>;
    optimizations: Array<{
      id: number;
      modelType: string;
      targetRegion: string;
      totalBudget: number;
      objective: string;
      expectedSalesBefore: number;
      expectedSalesAfter: number;
      createdAt: string;
    }>;
    reports: Array<{ id: number; title: string; createdAt: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [s, h] = await Promise.all([api.getSettings(), api.getHistory()]);
      setSettings(s);
      setHistory(h);
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Unable to load settings.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api.saveSettings(settings);
      setSettings(saved);
      onSettingsChanged(saved);
      setNotice({ type: 'success', message: 'Preferences saved to SQLite.' });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetAnalysis = async () => {
    setResetting(true);
    setNotice(null);
    try {
      const res = await api.resetAnalysis();
      setConfirmReset(false);
      setNotice({ type: 'info', message: res.message });
      onAnalysisReset();
      await load();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setResetting(false);
    }
  };

  if (loading || !settings) return <LoadingGrid cards={2} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Analysis History"
        description="Configure default modeling parameters, inspect saved SQLite training and optimization history, or reset the active dataset's analysis."
        actions={
          <PrimaryButton loading={saving} onClick={() => void handleSave()}>
            <Save className="w-4 h-4" />
            Save Preferences
          </PrimaryButton>
        }
      />

      {notice && <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />}

      <SectionPanel
        title="Appearance"
        subtitle="Switch between Day Mode (light) and Night Mode (dark) for the workspace and charts. Saved automatically in your browser."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`flex items-center gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
              theme === 'light'
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="w-9 h-9 rounded-md bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Sun className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">Day Mode</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Crisp light canvas for bright rooms</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`flex items-center gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="w-9 h-9 rounded-md bg-slate-200 text-slate-700 dark:bg-blue-950/70 dark:text-blue-300 flex items-center justify-center shrink-0">
              <Moon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">Night Mode</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Deep slate theme for low-light focus</div>
            </div>
          </button>
        </div>
      </SectionPanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionPanel title="General & Modeling Defaults" subtitle="Applied across dashboards, training screens, and budget simulations">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Currency Symbol</label>
                <select
                  value={settings.currencySymbol}
                  onChange={(e) => setSettings({ ...settings, currencySymbol: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="$">$ (USD)</option>
                  <option value="€">€ (EUR)</option>
                  <option value="£">£ (GBP)</option>
                  <option value="₹">₹ (INR)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Default Model</label>
                <select
                  value={settings.defaultModelPreference}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultModelPreference: e.target.value === 'base' ? 'base' : 'hierarchical',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="hierarchical">Hierarchical MixedLM</option>
                  <option value="base">Base OLS</option>
                </select>
              </div>
            </div>

            <div>
              <label className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                <span>Default Chronological Train Ratio</span>
                <span className="font-mono text-blue-700 dark:text-blue-400 tabular-nums">{Math.round(settings.defaultTrainRatio * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.6}
                max={0.9}
                step={0.05}
                value={settings.defaultTrainRatio}
                onChange={(e) => setSettings({ ...settings, defaultTrainRatio: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Default Revenue Multiplier</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={settings.defaultRevenueMultiplier}
                onChange={(e) => setSettings({ ...settings, defaultRevenueMultiplier: Math.max(0.1, Number(e.target.value)) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </SectionPanel>

        <SectionPanel title="Default Channel Adstock Decay (θ)" subtitle="Starting carryover values used when training models">
          <div className="space-y-3">
            {CHANNELS.map((ch) => (
              <div key={ch}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{CHANNEL_LABELS[ch]}</span>
                  <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">{settings.defaultAdstockRates[ch].toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.01}
                  value={settings.defaultAdstockRates[ch]}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultAdstockRates: { ...settings.defaultAdstockRates, [ch]: Number(e.target.value) },
                    })
                  }
                  className="w-full"
                />
              </div>
            ))}
          </div>
        </SectionPanel>
      </div>

      {/* Analysis History Tables */}
      {history && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <SectionPanel title="Saved Model Runs" subtitle="Historical Base OLS & Hierarchical training records in SQLite">
            <div className="overflow-x-auto max-h-[260px] clean-scroll">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-medium">Model</th>
                    <th className="py-2 pr-3 text-right font-medium">Test R²</th>
                    <th className="py-2 pr-3 text-right font-medium">Test RMSE</th>
                    <th className="py-2 text-right font-medium">Trained</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {history.models.length === 0 ? (
                    <tr><td colSpan={4} className="py-6 text-center text-slate-400 dark:text-slate-500">No model runs stored yet.</td></tr>
                  ) : (
                    history.models.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                          {m.modelType === 'base_ols' ? 'Base OLS' : 'Hierarchical MixedLM'}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">{m.testR2.toFixed(4)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCurrency(m.testRmse, settings.currencySymbol)}</td>
                        <td className="py-2 text-right text-slate-500 dark:text-slate-400 tabular-nums">{new Date(m.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionPanel>

          <SectionPanel title="Saved Budget Optimizations" subtitle="Recent constrained optimization simulations stored in SQLite">
            <div className="overflow-x-auto max-h-[260px] clean-scroll">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-medium">Scope</th>
                    <th className="py-2 pr-3 text-right font-medium">Budget</th>
                    <th className="py-2 pr-3 text-right font-medium">Sales Lift</th>
                    <th className="py-2 text-right font-medium">Objective</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {history.optimizations.length === 0 ? (
                    <tr><td colSpan={4} className="py-6 text-center text-slate-400 dark:text-slate-500">No optimization runs stored yet.</td></tr>
                  ) : (
                    history.optimizations.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                          {o.modelType === 'hierarchical' ? 'Hier.' : 'Base'} · {o.targetRegion}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCurrency(o.totalBudget, settings.currencySymbol)}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          +{fmtCurrency(o.expectedSalesAfter - o.expectedSalesBefore, settings.currencySymbol)}
                        </td>
                        <td className="py-2 text-right text-slate-600 dark:text-slate-400 capitalize">{o.objective}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionPanel>
        </div>
      )}

      {/* Reset Analysis */}
      <SectionPanel
        title="Reset Active Dataset Analysis"
        subtitle="Clears preprocessing outputs, trained models, optimization runs, and saved reports for the currently active dataset while keeping the original raw data."
      >
        {!confirmReset ? (
          <PrimaryButton variant="danger" onClick={() => setConfirmReset(true)}>
            <RotateCcw className="w-4 h-4" />
            Reset Analysis
          </PrimaryButton>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-red-800 dark:text-red-300">Clear all derived analysis results for this dataset?</span>
            <PrimaryButton variant="danger" loading={resetting} onClick={() => void handleResetAnalysis()}>
              Confirm Reset
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={() => setConfirmReset(false)}>
              Cancel
            </PrimaryButton>
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
