import React, { useEffect, useRef, useState } from 'react';
import { Download, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { api } from '../services/api.ts';
import type { DatasetMetadata, MarketingRow, DataQualityStats } from '../types.ts';
import { fmtCurrency } from '../utils/format.ts';
import {
  MetricTile,
  PageHeader,
  PrimaryButton,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

const REQUIRED_FIELDS = [
  'Date',
  'Region',
  'TV_Spend',
  'Social_Media',
  'Google_Ads',
  'Newspaper',
  'Sales',
] as const;

export function DatasetsPage({
  currencySymbol,
  onDatasetChanged,
}: {
  currencySymbol: string;
  onDatasetChanged: (ds: DatasetMetadata) => void;
}) {
  const [datasets, setDatasets] = useState<DatasetMetadata[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [previewRows, setPreviewRows] = useState<MarketingRow[]>([]);
  const [activeMeta, setActiveMeta] = useState<DatasetMetadata | null>(null);
  const [quality, setQuality] = useState<DataQualityStats | null>(null);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [version, setVersion] = useState<'active' | 'raw'>('active');

  // Upload & Column Mapping state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [detectedCols, setDetectedCols] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [customName, setCustomName] = useState('');

  // Sample generator options
  const [sampleWeeks, setSampleWeeks] = useState(104);
  const [includeIssues, setIncludeIssues] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const loadListAndPreview = async (opts?: { search?: string; region?: string; version?: 'active' | 'raw' }) => {
    try {
      const list = await api.listDatasets();
      setDatasets(list.datasets);
      setActiveId(list.activeId);
      if (list.activeId) {
        const pv = await api.previewDataset({
          search: opts?.search ?? search,
          region: opts?.region ?? regionFilter,
          version: opts?.version ?? version,
          limit: 100,
        });
        setActiveMeta(pv.dataset);
        setPreviewRows(pv.rows);
        setTotalFiltered(pv.totalFiltered);
        setQuality(pv.quality);
        onDatasetChanged(pv.dataset);
      }
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load datasets.' });
    }
  };

  useEffect(() => {
    void loadListAndPreview();
  }, []);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const info = await api.inspectUpload(file);
      setPendingFile(file);
      setDetectedCols(info.columns);
      setCustomName(file.name.replace(/\.(csv|xlsx|xls)$/i, ''));
      // Auto-match column names
      const autoMap: Record<string, string> = {};
      for (const req of REQUIRED_FIELDS) {
        const exact = info.columns.find((c) => c.toLowerCase() === req.toLowerCase());
        const fuzzy = info.columns.find((c) =>
          c.toLowerCase().replace(/[^a-z0-9]/g, '').includes(req.toLowerCase().replace(/[^a-z0-9]/g, '').replace('spend', ''))
        );
        autoMap[req] = exact ?? fuzzy ?? info.columns[0] ?? '';
      }
      setColumnMap(autoMap);
      setNotice({
        type: 'info',
        message: `Inspected "${info.filename}" (${info.rowCount} rows, ${info.columns.length} columns). Confirm column mapping below to import.`,
      });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Could not inspect file.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCommitUpload = async () => {
    if (!pendingFile) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.uploadDataset(pendingFile, columnMap, customName);
      setPendingFile(null);
      setDetectedCols([]);
      if (fileRef.current) fileRef.current.value = '';
      setNotice({ type: 'success', message: res.message });
      await loadListAndPreview({ region: 'ALL', search: '', version: 'raw' });
      setRegionFilter('ALL');
      setSearch('');
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateSample = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.generateSample({ weeks: sampleWeeks, includeQualityIssues: includeIssues });
      setNotice({ type: 'success', message: res.message });
      setRegionFilter('ALL');
      setSearch('');
      await loadListAndPreview({ region: 'ALL', search: '', version: 'active' });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Sample generation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectDataset = async (id: number) => {
    setBusy(true);
    try {
      await api.selectDataset(id);
      setRegionFilter('ALL');
      setSearch('');
      await loadListAndPreview({ region: 'ALL', search: '', version: 'active' });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Failed to switch dataset.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDataset = async (id: number) => {
    setBusy(true);
    try {
      await api.deleteDataset(id);
      await loadListAndPreview();
      setNotice({ type: 'info', message: 'Dataset deleted.' });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleFilterChange = (nextSearch: string, nextRegion: string, nextVersion: 'active' | 'raw') => {
    setSearch(nextSearch);
    setRegionFilter(nextRegion);
    setVersion(nextVersion);
    void loadListAndPreview({ search: nextSearch, region: nextRegion, version: nextVersion });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dataset Management"
        description="Upload CSV or Excel marketing datasets, map columns to required MMM fields, validate quality, or generate realistic multi-region synthetic data."
        actions={
          <a
            href={`/api/dataset/download?version=${version}`}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download CSV
          </a>
        }
      />

      {notice && (
        <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />
      )}

      {/* Upload + Synthetic Generator Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionPanel
          title="Upload CSV or Excel Dataset"
          subtitle="Required fields: Date, Region, TV_Spend, Social_Media, Google_Ads, Newspaper, Sales"
        >
          <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center bg-slate-50/60 dark:bg-slate-900/50">
            <Upload className="w-7 h-7 text-blue-600 dark:text-blue-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Select a .csv, .xlsx, or .xls file</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Custom column headers are supported through interactive mapping. Max size 12 MB.
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileSelect}
              className="hidden"
              id="dataset-file-input"
            />
            <label
              htmlFor="dataset-file-input"
              className="inline-flex items-center gap-2 mt-4 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 cursor-pointer"
            >
              Choose File
            </label>
          </div>

          {pendingFile && detectedCols.length > 0 && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Dataset Name</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {REQUIRED_FIELDS.map((field) => (
                  <div key={field}>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{field}</label>
                    <select
                      value={columnMap[field] ?? ''}
                      onChange={(e) => setColumnMap({ ...columnMap, [field]: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">-- Select column --</option>
                      {detectedCols.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2">
                <PrimaryButton
                  variant="secondary"
                  onClick={() => {
                    setPendingFile(null);
                    setDetectedCols([]);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  Cancel
                </PrimaryButton>
                <PrimaryButton loading={busy} onClick={() => void handleCommitUpload()}>
                  Import & Validate
                </PrimaryButton>
              </div>
            </div>
          )}
        </SectionPanel>

        <SectionPanel
          title="Generate Synthetic Marketing Dataset"
          subtitle="Creates realistic weekly data with 4 regions (North, South, East, West), adstock carryover, Hill diminishing returns, and noise"
        >
          <div className="space-y-4">
            <div>
              <label className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <span>Weekly observations per region</span>
                <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                  {sampleWeeks} weeks ({sampleWeeks * 4} total rows)
                </span>
              </label>
              <input
                type="range"
                min={52}
                max={156}
                step={4}
                value={sampleWeeks}
                onChange={(e) => setSampleWeeks(Number(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-between text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                <span>52 wks (1 yr)</span>
                <span>104 wks (2 yrs)</span>
                <span>156 wks (3 yrs)</span>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeIssues}
                onChange={(e) => setIncludeIssues(e.target.checked)}
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
              />
              <span>
                Include sample missing values, duplicates, and outliers
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Useful for demonstrating the Data Preprocessing workflow end-to-end.
                </span>
              </span>
            </label>

            <div className="pt-2">
              <PrimaryButton loading={busy} onClick={() => void handleGenerateSample()}>
                <Sparkles className="w-4 h-4" />
                Generate Sample Dataset
              </PrimaryButton>
            </div>
          </div>
        </SectionPanel>
      </div>

      {/* Active Dataset Summary Metrics */}
      {activeMeta && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricTile label="Total Rows" value={activeMeta.rowCount.toLocaleString()} subtext={activeMeta.isCleaned ? 'Cleaned version active' : 'Raw dataset active'} />
          <MetricTile label="Columns" value={String(activeMeta.columnCount)} subtext="Date, Region, 4 spends, Sales" />
          <MetricTile
            label="Missing Values"
            value={String(activeMeta.validation.totalMissing)}
            subtext={activeMeta.validation.totalMissing === 0 ? 'Complete data' : 'Use Preprocessing to impute'}
            tone={activeMeta.validation.totalMissing > 0 ? 'warning' : 'positive'}
          />
          <MetricTile
            label="Duplicate Rows"
            value={String(activeMeta.validation.duplicateRows)}
            subtext={`${quality?.outlierCount ?? 0} IQR outliers detected`}
            tone={activeMeta.validation.duplicateRows > 0 ? 'warning' : 'neutral'}
          />
        </div>
      )}

      {/* Column Schema & Validation Warnings */}
      {activeMeta && (
        <SectionPanel title="Column Schema & Validation" subtitle="Detected data types and completeness for the active dataset">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4">Column</th>
                  <th className="py-2 pr-4">Data Type</th>
                  <th className="py-2 pr-4 text-right">Missing Count</th>
                  <th className="py-2 text-right">Outliers (IQR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeMeta.columns.map((c) => (
                  <tr key={c.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900 dark:text-slate-100">{c.name}</td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">{c.type}</td>
                    <td className={`py-2.5 pr-4 text-right font-mono tabular-nums ${c.missing > 0 ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-slate-600 dark:text-slate-400'}`}>
                      {c.missing}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {quality?.outliersByColumn[c.name] ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {activeMeta.validation.warnings.length > 0 && (
            <ul className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1 text-xs text-amber-800 dark:text-amber-300">
              {activeMeta.validation.warnings.map((w, i) => (
                <li key={i}>• {w}</li>
              ))}
            </ul>
          )}
        </SectionPanel>
      )}

      {/* Saved Datasets Selector */}
      <SectionPanel title="Stored Datasets (SQLite)" subtitle="Switch between previously uploaded or generated datasets">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4">Dataset Name</th>
                <th className="py-2 pr-4">Source</th>
                <th className="py-2 pr-4 text-right">Rows</th>
                <th className="py-2 pr-4">Regions</th>
                <th className="py-2 pr-4">Date Range</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {datasets.map((ds) => {
                const isAct = ds.id === activeId;
                return (
                  <tr key={ds.id} className={isAct ? 'bg-blue-50/50 dark:bg-blue-950/35' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                      {ds.name}
                      {isAct && <span className="ml-2 text-xs text-blue-700 dark:text-blue-400 font-medium">· Active</span>}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400 capitalize">{ds.source}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{ds.rowCount.toLocaleString()}</td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">{ds.regions.join(', ')}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {ds.dateStart} to {ds.dateEnd}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                      {!isAct && (
                        <button
                          onClick={() => void handleSelectDataset(ds.id)}
                          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Activate
                        </button>
                      )}
                      {datasets.length > 1 && (
                        <button
                          onClick={() => void handleDeleteDataset(ds.id)}
                          className="text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
                          title="Delete dataset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionPanel>

      {/* Interactive Dataset Preview */}
      <SectionPanel
        title="Dataset Preview"
        subtitle={`Showing ${previewRows.length} of ${totalFiltered.toLocaleString()} matching rows`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => handleFilterChange(e.target.value, regionFilter, version)}
                placeholder="Search date, region..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 w-44"
              />
            </div>
            <select
              value={regionFilter}
              onChange={(e) => handleFilterChange(search, e.target.value, version)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All Regions</option>
              {(activeMeta?.regions ?? []).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <select
              value={version}
              onChange={(e) => handleFilterChange(search, regionFilter, e.target.value as 'active' | 'raw')}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="active">Active / Cleaned</option>
              <option value="raw">Original Raw</option>
            </select>
          </div>
        }
      >
        <div className="overflow-x-auto max-h-[420px] clean-scroll">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
              <tr>
                <th className="py-2 px-3 text-left font-medium">#</th>
                <th className="py-2 px-3 text-left font-medium">Date</th>
                <th className="py-2 px-3 text-left font-medium">Region</th>
                <th className="py-2 px-3 text-right font-medium">TV Spend</th>
                <th className="py-2 px-3 text-right font-medium">Social Media</th>
                <th className="py-2 px-3 text-right font-medium">Google Ads</th>
                <th className="py-2 px-3 text-right font-medium">Newspaper</th>
                <th className="py-2 px-3 text-right font-medium">Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {previewRows.map((r) => (
                <tr key={`${r.rowIndex}-${r.Date}-${r.Region}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-400 dark:text-slate-500">{r.rowIndex}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">{r.Date}</td>
                  <td className="py-2 px-3 text-slate-800 dark:text-slate-200">{r.Region}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {r.TV_Spend !== null ? fmtCurrency(r.TV_Spend, currencySymbol) : <span className="text-amber-700 dark:text-amber-400">Missing</span>}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {r.Social_Media !== null ? fmtCurrency(r.Social_Media, currencySymbol) : <span className="text-amber-700 dark:text-amber-400">Missing</span>}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {r.Google_Ads !== null ? fmtCurrency(r.Google_Ads, currencySymbol) : <span className="text-amber-700 dark:text-amber-400">Missing</span>}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {r.Newspaper !== null ? fmtCurrency(r.Newspaper, currencySymbol) : <span className="text-amber-700 dark:text-amber-400">Missing</span>}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {r.Sales !== null ? fmtCurrency(r.Sales, currencySymbol) : <span className="text-amber-700 dark:text-amber-400">Missing</span>}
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
