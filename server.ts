import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

const APP_ROOT = path.dirname(fileURLToPath(import.meta.url));
import {
  CHANNELS,
  type AiAnalysisFocus,
  type AiChatMessage,
  type BaseModelResult,
  type BudgetOptimizationInput,
  type ChannelKey,
  type DatasetMetadata,
  type HierarchicalModelResult,
  type MarketingRow,
  type PreprocessingParams,
} from './server/types.ts';
import {
  createDataset,
  deleteDataset,
  getActiveDataset,
  getAnalysisHistory,
  getDatasetRows,
  getLatestAiAnalysis,
  getLatestModelResult,
  getLatestOptimization,
  getLatestPreprocessing,
  getSettings,
  listDatasets,
  resetDatasetAnalysis,
  saveAiAnalysis,
  saveCleanedRows,
  saveModelResult,
  saveOptimizationResult,
  saveReport,
  saveSettings,
  setActiveDataset,
} from './server/database.ts';
import { generateSyntheticDataset, SYNTHETIC_ADSTOCK, SYNTHETIC_SHAPE } from './server/math/sampleData.ts';
import {
  computeAutoHalfSaturation,
  computeDataQualityStats,
  normalizeDate,
  runPreprocessing,
  validateRows,
} from './server/math/preprocessing.ts';
import { computeEda, type EdaFilter } from './server/math/eda.ts';
import { predictBaseModel, trainBaseModel } from './server/math/baseModel.ts';
import { trainHierarchicalModel } from './server/math/hierarchicalModel.ts';
import { computeMarketingContribution } from './server/math/contribution.ts';
import { optimizeBudgetAllocation } from './server/math/budgetOptimizer.ts';
import { buildModelComparison, generateFullReport } from './server/math/reportGenerator.ts';
import {
  answerSalesQuestion,
  buildAiAnalysisSnapshot,
  generateSalesAiBrief,
} from './server/ai/analyst.ts';

const REQUIRED_FIELDS = [
  'Date',
  'Region',
  'TV_Spend',
  'Social_Media',
  'Google_Ads',
  'Newspaper',
  'Sales',
] as const;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.csv', '.xlsx', '.xls'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only .csv, .xlsx, and .xls files are supported.'));
    }
  },
});

function parseNumeric(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[$,%\s,]/g, '');
  if (cleaned === '' || cleaned.toLowerCase() === 'nan' || cleaned.toLowerCase() === 'null') {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function buildDatasetMetaFromRows(
  name: string,
  source: 'synthetic' | 'upload',
  originalFilename: string | null,
  rows: MarketingRow[]
): Omit<DatasetMetadata, 'id' | 'createdAt' | 'isCleaned'> {
  const validation = validateRows(rows);
  const dates = rows.map((r) => r.Date).filter(Boolean).sort();
  const regions = Array.from(new Set(rows.map((r) => r.Region).filter(Boolean))).sort();
  const columns = REQUIRED_FIELDS.map((col) => ({
    name: col,
    type: col === 'Date' ? 'date' : col === 'Region' ? 'categorical' : 'numeric',
    missing: validation.missingValues[col] ?? 0,
  }));

  return {
    name,
    source,
    originalFilename,
    rowCount: rows.length,
    columnCount: REQUIRED_FIELDS.length,
    regions,
    dateStart: dates[0] ?? '—',
    dateEnd: dates[dates.length - 1] ?? '—',
    columns,
    validation,
  };
}

function seedInitialDatasetAndModels(): void {
  const existing = getActiveDataset();
  if (existing) return;

  const rows = generateSyntheticDataset({ weeks: 104, seed: 202604, includeQualityIssues: false });
  const meta = createDataset(
    buildDatasetMetaFromRows('Multi-Region Weekly MMM (104 Weeks)', 'synthetic', 'sample_marketing_data.csv', rows),
    rows
  );

  // Run initial baseline preprocessing + models + budget optimization so dashboard loads with live computed data
  const autoHS = computeAutoHalfSaturation(rows, SYNTHETIC_ADSTOCK);
  const base = trainBaseModel({
    datasetId: meta.id,
    rows,
    trainRatio: 0.8,
    useTransformed: true,
    adstockRates: { ...SYNTHETIC_ADSTOCK },
    saturationHalfSat: autoHS,
    saturationShape: { ...SYNTHETIC_SHAPE },
  });
  saveModelResult(meta.id, 'base_ols', base);

  const hier = trainHierarchicalModel({
    datasetId: meta.id,
    rows,
    trainRatio: 0.8,
    useTransformed: true,
    randomSlopeChannels: [...CHANNELS],
    adstockRates: { ...SYNTHETIC_ADSTOCK },
    saturationHalfSat: autoHS,
    saturationShape: { ...SYNTHETIC_SHAPE },
  });
  saveModelResult(meta.id, 'hierarchical_mixed_lm', hier);

  const optInput: BudgetOptimizationInput = {
    totalBudget: 75000,
    minBudgets: { TV_Spend: 8000, Social_Media: 5000, Google_Ads: 6000, Newspaper: 1500 },
    maxBudgets: { TV_Spend: 45000, Social_Media: 30000, Google_Ads: 35000, Newspaper: 18000 },
    modelType: 'hierarchical',
    targetRegion: 'ALL',
    objective: 'sales',
    revenueMultiplier: 1.0,
  };
  const opt = optimizeBudgetAllocation(meta.id, rows, base, hier, optInput);
  saveOptimizationResult(opt);
}

function getRequiredActiveDataset(res: Response): DatasetMetadata | null {
  const ds = getActiveDataset();
  if (!ds) {
    res.status(404).json({ error: 'No active dataset found. Upload a dataset or generate sample data first.' });
    return null;
  }
  return ds;
}

function csvEscape(v: unknown): string {
  const str = v === null || v === undefined ? '' : String(v);
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

async function startServer() {
  try {
    seedInitialDatasetAndModels();
  } catch (err) {
    console.error('Initial dataset seeding warning:', err);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // ── Health ──
  app.get('/api/health', (_req: Request, res: Response) => {
    const active = getActiveDataset();
    res.json({
      status: 'ok',
      engine: 'Node.js Express + SQLite (node:sqlite)',
      activeDatasetId: active?.id ?? null,
      activeDatasetName: active?.name ?? null,
      timestamp: new Date().toISOString(),
    });
  });

  // ── Settings ──
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json(getSettings());
  });

  app.post('/api/settings', (req: Request, res: Response) => {
    const current = getSettings();
    const body = req.body ?? {};
    const updated = saveSettings({
      currencySymbol: typeof body.currencySymbol === 'string' && body.currencySymbol.length <= 4 ? body.currencySymbol : current.currencySymbol,
      defaultTrainRatio: Math.max(0.5, Math.min(0.95, Number(body.defaultTrainRatio) || current.defaultTrainRatio)),
      defaultRevenueMultiplier: Math.max(0.01, Number(body.defaultRevenueMultiplier) || current.defaultRevenueMultiplier),
      defaultModelPreference: body.defaultModelPreference === 'base' ? 'base' : 'hierarchical',
      defaultAdstockRates: body.defaultAdstockRates ?? current.defaultAdstockRates,
      defaultSaturationShape: body.defaultSaturationShape ?? current.defaultSaturationShape,
    });
    res.json(updated);
  });

  // ── Dataset Inspection (for interactive column mapping before import) ──
  app.post('/api/dataset/inspect', upload.single('file'), (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: false });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) {
        res.status(400).json({ error: 'Uploaded file contains no readable sheets.' });
        return;
      }
      const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
        defval: null,
      });
      if (rawObjects.length === 0) {
        res.status(400).json({ error: 'Uploaded file contains no data rows.' });
        return;
      }
      const columns = Object.keys(rawObjects[0]);
      res.json({
        filename: req.file.originalname,
        rowCount: rawObjects.length,
        columns,
        preview: rawObjects.slice(0, 8),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to parse uploaded file.' });
    }
  });

  // ── Upload Dataset (CSV / Excel with optional column mapping) ──
  app.post('/api/upload-dataset', upload.single('file'), (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please attach a CSV or Excel (.xlsx, .xls) file.' });
        return;
      }
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: false });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) {
        res.status(400).json({ error: 'Uploaded file has no readable worksheet.' });
        return;
      }
      const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
        defval: null,
      });
      if (rawObjects.length === 0) {
        res.status(400).json({ error: 'The uploaded file has no data rows.' });
        return;
      }

      const sourceColumns = Object.keys(rawObjects[0]);
      let mapping: Record<string, string> = {};
      if (typeof req.body?.mapping === 'string' && req.body.mapping.trim()) {
        try {
          mapping = JSON.parse(req.body.mapping);
        } catch {
          res.status(400).json({ error: 'Invalid column mapping JSON.' });
          return;
        }
      }

      // Case-insensitive fallback auto-mapping
      const resolvedMap: Record<string, string> = {};
      for (const field of REQUIRED_FIELDS) {
        if (mapping[field] && sourceColumns.includes(mapping[field])) {
          resolvedMap[field] = mapping[field];
        } else {
          const exact = sourceColumns.find((c) => c.toLowerCase() === field.toLowerCase());
          const fuzzy = sourceColumns.find((c) =>
            c.toLowerCase().replace(/[^a-z0-9]/g, '').includes(field.toLowerCase().replace(/[^a-z0-9]/g, '').replace('spend', ''))
          );
          if (exact) resolvedMap[field] = exact;
          else if (fuzzy) resolvedMap[field] = fuzzy;
        }
      }

      const missingRequired = REQUIRED_FIELDS.filter((f) => !resolvedMap[f]);
      if (missingRequired.length > 0) {
        res.status(400).json({
          error: `Missing required mapped columns: ${missingRequired.join(', ')}. Use column mapping to match your headers.`,
          missingColumns: missingRequired,
          detectedColumns: sourceColumns,
        });
        return;
      }

      const rows: MarketingRow[] = rawObjects.map((obj, idx) => ({
        rowIndex: idx + 1,
        Date: normalizeDate(obj[resolvedMap.Date]) ?? String(obj[resolvedMap.Date] ?? '').trim(),
        Region: String(obj[resolvedMap.Region] ?? '').trim() || 'Unknown',
        TV_Spend: parseNumeric(obj[resolvedMap.TV_Spend]),
        Social_Media: parseNumeric(obj[resolvedMap.Social_Media]),
        Google_Ads: parseNumeric(obj[resolvedMap.Google_Ads]),
        Newspaper: parseNumeric(obj[resolvedMap.Newspaper]),
        Sales: parseNumeric(obj[resolvedMap.Sales]),
      }));

      const datasetName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 80)
          : path.basename(req.file.originalname, path.extname(req.file.originalname));

      const meta = createDataset(
        buildDatasetMetaFromRows(datasetName, 'upload', req.file.originalname, rows),
        rows
      );

      res.json({
        message: `Uploaded "${meta.name}" with ${meta.rowCount} rows across ${meta.regions.length} region(s).`,
        dataset: meta,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to process uploaded file.' });
    }
  });

  // ── Generate Synthetic Sample Dataset ──
  app.post('/api/dataset/generate-sample', (req: Request, res: Response) => {
    try {
      const weeks = Math.max(52, Math.min(208, Number(req.body?.weeks) || 104));
      const includeQualityIssues = Boolean(req.body?.includeQualityIssues);
      const seed = Number(req.body?.seed) || Math.floor(Date.now() % 1000000);
      const rows = generateSyntheticDataset({ weeks, seed, includeQualityIssues });
      const label = includeQualityIssues
        ? `Synthetic MMM (${weeks} wks · Raw w/ Issues)`
        : `Synthetic MMM (${weeks} wks · 4 Regions)`;

      const meta = createDataset(
        buildDatasetMetaFromRows(label, 'synthetic', 'sample_marketing_data.csv', rows),
        rows
      );
      res.json({
        message: `Generated ${meta.rowCount} observations across ${meta.regions.join(', ')}.`,
        dataset: meta,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sample generation failed.' });
    }
  });

  // ── Dataset List / Select / Delete ──
  app.get('/api/dataset/list', (_req: Request, res: Response) => {
    res.json({ datasets: listDatasets(), activeId: getActiveDataset()?.id ?? null });
  });

  app.post('/api/dataset/select/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid dataset ID.' });
      return;
    }
    const meta = setActiveDataset(id);
    if (!meta) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ dataset: meta });
  });

  app.delete('/api/dataset/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid dataset ID.' });
      return;
    }
    const deleted = deleteDataset(id);
    if (!deleted) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ deleted: true, activeId: getActiveDataset()?.id ?? null });
  });

  // ── Dataset Preview with Search & Filter ──
  app.get('/api/dataset/preview', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;

    const search = String(req.query.search ?? '').trim().toLowerCase();
    const region = String(req.query.region ?? '').trim();
    const version = String(req.query.version ?? 'active');
    const limit = Math.max(10, Math.min(500, Number(req.query.limit) || 100));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    let rows = getDatasetRows(ds.id, version !== 'raw');
    if (region && region !== 'ALL') {
      rows = rows.filter((r) => r.Region === region);
    }
    if (search) {
      rows = rows.filter(
        (r) =>
          r.Date.toLowerCase().includes(search) ||
          r.Region.toLowerCase().includes(search) ||
          String(r.Sales ?? '').includes(search)
      );
    }

    const quality = computeDataQualityStats(getDatasetRows(ds.id, false));

    res.json({
      dataset: ds,
      totalFiltered: rows.length,
      offset,
      limit,
      rows: rows.slice(offset, offset + limit),
      quality,
    });
  });

  // ── Download Dataset CSV ──
  app.get('/api/dataset/download', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const version = String(req.query.version ?? 'active');
    const rows = getDatasetRows(ds.id, version !== 'raw');

    const header = REQUIRED_FIELDS.join(',');
    const lines = rows.map((r) =>
      REQUIRED_FIELDS.map((f) => csvEscape(r[f])).join(',')
    );
    const csv = [header, ...lines].join('\n');
    const safeName = ds.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}_${version}.csv"`);
    res.send(csv);
  });

  // ── Preprocessing ──
  app.post('/api/preprocess', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;

    try {
      const rawRows = getDatasetRows(ds.id, false);
      const body = req.body ?? {};
      const settings = getSettings();

      const adstockRates: Record<ChannelKey, number> = {
        TV_Spend: Math.max(0, Math.min(0.85, Number(body.adstockRates?.TV_Spend ?? settings.defaultAdstockRates.TV_Spend))),
        Social_Media: Math.max(0, Math.min(0.85, Number(body.adstockRates?.Social_Media ?? settings.defaultAdstockRates.Social_Media))),
        Google_Ads: Math.max(0, Math.min(0.85, Number(body.adstockRates?.Google_Ads ?? settings.defaultAdstockRates.Google_Ads))),
        Newspaper: Math.max(0, Math.min(0.85, Number(body.adstockRates?.Newspaper ?? settings.defaultAdstockRates.Newspaper))),
      };
      const autoHS = computeAutoHalfSaturation(rawRows, adstockRates);

      const params: PreprocessingParams = {
        missingStrategy: ['none', 'mean', 'median', 'ffill', 'drop'].includes(body.missingStrategy)
          ? body.missingStrategy
          : 'median',
        removeDuplicates: body.removeDuplicates !== false,
        outlierStrategy: ['none', 'cap', 'remove'].includes(body.outlierStrategy)
          ? body.outlierStrategy
          : 'cap',
        iqrMultiplier: Math.max(1.0, Math.min(3.5, Number(body.iqrMultiplier) || 1.5)),
        scaling: ['none', 'standard', 'minmax'].includes(body.scaling) ? body.scaling : 'none',
        applyAdstock: Boolean(body.applyAdstock),
        applySaturation: Boolean(body.applySaturation),
        adstockRates,
        saturationHalfSat: body.saturationHalfSat ?? autoHS,
        saturationShape: body.saturationShape ?? settings.defaultSaturationShape,
      };

      const { cleanedRows, result } = runPreprocessing(ds.id, rawRows, params);
      saveCleanedRows(ds.id, cleanedRows, result);

      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Preprocessing failed.' });
    }
  });

  app.get('/api/preprocess/latest', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const rawRows = getDatasetRows(ds.id, false);
    const latest = getLatestPreprocessing(ds.id);
    const quality = computeDataQualityStats(rawRows);
    const autoHalfSat = computeAutoHalfSaturation(rawRows, getSettings().defaultAdstockRates);
    res.json({ latest, rawQuality: quality, autoHalfSat });
  });

  // ── EDA ──
  app.post('/api/eda', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const rows = getDatasetRows(ds.id, true);
    const body = req.body ?? {};
    const filter: EdaFilter = {
      regions: Array.isArray(body.regions) ? body.regions.map(String) : undefined,
      dateStart: typeof body.dateStart === 'string' && body.dateStart ? body.dateStart : undefined,
      dateEnd: typeof body.dateEnd === 'string' && body.dateEnd ? body.dateEnd : undefined,
      channel: CHANNELS.includes(body.channel) ? body.channel : 'TV_Spend',
    };
    const eda = computeEda(rows, filter);
    res.json({ dataset: ds, ...eda });
  });

  // ── Base Model (OLS) ──
  app.post('/api/train/base-model', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const rows = getDatasetRows(ds.id, true);
      const settings = getSettings();
      const body = req.body ?? {};
      const result = trainBaseModel({
        datasetId: ds.id,
        rows,
        trainRatio: Number(body.trainRatio) || settings.defaultTrainRatio,
        useTransformed: body.useTransformed !== false,
        adstockRates: body.adstockRates ?? settings.defaultAdstockRates,
        saturationHalfSat: body.saturationHalfSat,
        saturationShape: body.saturationShape ?? settings.defaultSaturationShape,
      });
      saveModelResult(ds.id, 'base_ols', result);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Base model training failed.' });
    }
  });

  app.get('/api/model/base/latest', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    res.json({ model: getLatestModelResult<BaseModelResult>(ds.id, 'base_ols') });
  });

  app.post('/api/model/base/predict', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const model = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
    if (!model) {
      res.status(400).json({ error: 'Train the Base Model first before making predictions.' });
      return;
    }
    const spend = {
      TV_Spend: Math.max(0, Number(req.body?.TV_Spend) || 0),
      Social_Media: Math.max(0, Number(req.body?.Social_Media) || 0),
      Google_Ads: Math.max(0, Number(req.body?.Google_Ads) || 0),
      Newspaper: Math.max(0, Number(req.body?.Newspaper) || 0),
    };
    res.json(predictBaseModel(model, spend));
  });

  // ── Hierarchical Model (MixedLM EM/REML) ──
  app.post('/api/train/hierarchical-model', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const rows = getDatasetRows(ds.id, true);
      const settings = getSettings();
      const body = req.body ?? {};
      const result = trainHierarchicalModel({
        datasetId: ds.id,
        rows,
        trainRatio: Number(body.trainRatio) || settings.defaultTrainRatio,
        useTransformed: body.useTransformed !== false,
        randomSlopeChannels: Array.isArray(body.randomSlopeChannels)
          ? body.randomSlopeChannels.filter((c: string) => CHANNELS.includes(c as ChannelKey))
          : [...CHANNELS],
        adstockRates: body.adstockRates ?? settings.defaultAdstockRates,
        saturationHalfSat: body.saturationHalfSat,
        saturationShape: body.saturationShape ?? settings.defaultSaturationShape,
      });
      saveModelResult(ds.id, 'hierarchical_mixed_lm', result);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Hierarchical model training failed.' });
    }
  });

  app.get('/api/model/hierarchical/latest', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    res.json({ model: getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm') });
  });

  // ── Model Comparison ──
  app.get('/api/model/compare', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const base = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
    const hier = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
    res.json(buildModelComparison(ds.id, base, hier));
  });

  // ── Marketing Contribution ──
  app.get('/api/marketing/contribution', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const rows = getDatasetRows(ds.id, true);
      const base = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
      const hier = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
      const pref = req.query.model === 'base' ? 'base' : req.query.model === 'hierarchical' ? 'hierarchical' : undefined;
      res.json(computeMarketingContribution(ds.id, rows, base, hier, pref));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Contribution calculation failed.' });
    }
  });

  // ── Budget Optimization ──
  app.post('/api/budget/optimize', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const rows = getDatasetRows(ds.id, true);
      const base = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
      const hier = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
      const body = req.body ?? {};
      const input: BudgetOptimizationInput = {
        totalBudget: Number(body.totalBudget),
        minBudgets: {
          TV_Spend: Number(body.minBudgets?.TV_Spend ?? 0),
          Social_Media: Number(body.minBudgets?.Social_Media ?? 0),
          Google_Ads: Number(body.minBudgets?.Google_Ads ?? 0),
          Newspaper: Number(body.minBudgets?.Newspaper ?? 0),
        },
        maxBudgets: {
          TV_Spend: Number(body.maxBudgets?.TV_Spend ?? body.totalBudget),
          Social_Media: Number(body.maxBudgets?.Social_Media ?? body.totalBudget),
          Google_Ads: Number(body.maxBudgets?.Google_Ads ?? body.totalBudget),
          Newspaper: Number(body.maxBudgets?.Newspaper ?? body.totalBudget),
        },
        modelType: body.modelType === 'base' ? 'base' : 'hierarchical',
        targetRegion: typeof body.targetRegion === 'string' && body.targetRegion ? body.targetRegion : 'ALL',
        objective: ['sales', 'revenue', 'roi'].includes(body.objective) ? body.objective : 'sales',
        revenueMultiplier: Math.max(0.01, Number(body.revenueMultiplier) || 1),
        initialAllocation: body.initialAllocation,
      };
      const result = optimizeBudgetAllocation(ds.id, rows, base, hier, input);
      if (result.status !== 'infeasible') {
        result.id = saveOptimizationResult(result);
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Budget optimization failed.' });
    }
  });

  app.get('/api/budget/latest', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    res.json({
      optimization: getLatestOptimization(ds.id),
      regions: ds.regions,
      hasBase: !!getLatestModelResult<BaseModelResult>(ds.id, 'base_ols'),
      hasHierarchical: !!getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm'),
    });
  });

  // ── Report Generation ──
  app.get('/api/report/generate', (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const rows = getDatasetRows(ds.id, true);
    const preprocessing = getLatestPreprocessing(ds.id);
    const baseModel = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
    const hierModel = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
    const comparison = buildModelComparison(ds.id, baseModel, hierModel);
    let contribution = null;
    try {
      if (baseModel || hierModel) {
        contribution = computeMarketingContribution(ds.id, rows, baseModel, hierModel);
      }
    } catch {
      contribution = null;
    }
    const optimization = getLatestOptimization(ds.id);
    const report = generateFullReport({
      dataset: ds,
      preprocessing,
      baseModel,
      hierModel,
      comparison,
      contribution,
      optimization,
    });
    if (req.query.save === 'true') {
      saveReport(ds.id, report.title, report);
    }
    res.json(report);
  });

  // ── Dashboard Summary (single fast payload) ──
  app.get('/api/dashboard/summary', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const rows = getDatasetRows(ds.id, true);
    const eda = computeEda(rows, {});
    const base = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
    const hier = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
    const opt = getLatestOptimization(ds.id);
    res.json({
      dataset: ds,
      kpis: {
        ...eda.kpis,
        baseR2: base ? base.testMetrics.r2 : null,
        hierR2: hier ? hier.testMetrics.r2 : null,
        optimizedBudget: opt ? opt.totalOptimizedBudget : null,
        predictedSales: opt ? opt.expectedSalesAfter : null,
      },
      salesTrend: eda.salesTrend,
      channelTotals: eda.channelTotals,
      regionalPerformance: eda.regionalPerformance,
      scatterSample: eda.salesTrend.map((d) => ({
        date: d.Date,
        spend: d.TotalSpend,
        sales: d.Sales,
      })),
    });
  });

  // ── AI Sales & Media Analyst ──
  const buildCurrentAiContext = (ds: DatasetMetadata, targetBudget?: number | null) => {
    const rows = getDatasetRows(ds.id, true);
    const baseModel = getLatestModelResult<BaseModelResult>(ds.id, 'base_ols');
    const hierModel = getLatestModelResult<HierarchicalModelResult>(ds.id, 'hierarchical_mixed_lm');
    const optimization = getLatestOptimization(ds.id);
    let contribution = null;
    try {
      if (baseModel || hierModel) {
        contribution = computeMarketingContribution(ds.id, rows, baseModel, hierModel);
      }
    } catch {
      contribution = null;
    }
    const snapshot = buildAiAnalysisSnapshot({
      dataset: ds,
      rows,
      baseModel,
      hierModel,
      contribution,
      optimization,
      targetBudget,
    });
    return { snapshot, contribution, optimization, currencySymbol: getSettings().currencySymbol || '$' };
  };

  app.get('/api/ai/latest', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    const { snapshot } = buildCurrentAiContext(ds);
    const analysis = getLatestAiAnalysis(ds.id);
    res.json({ analysis, snapshot });
  });

  app.post('/api/ai/analyze', async (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const body = req.body ?? {};
      const validFocuses: AiAnalysisFocus[] = ['overall', 'media_winner', 'budget_plan', 'regional'];
      const focus: AiAnalysisFocus = validFocuses.includes(body.focus) ? body.focus : 'overall';
      const parsedBudget = Number(body.targetBudget);
      const targetBudget = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;

      const { snapshot, contribution, optimization, currencySymbol } = buildCurrentAiContext(ds, targetBudget);
      const { brief, modelName } = await generateSalesAiBrief({
        snapshot,
        currencySymbol,
        contribution,
        optimization,
        focus,
      });

      const saved = saveAiAnalysis({
        datasetId: ds.id,
        focus,
        targetBudget: snapshot.targetBudget,
        modelName,
        brief,
        snapshot,
      });
      res.json({ analysis: saved });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
      res.status(statusCode).json({
        error: err instanceof Error ? err.message : 'Unable to generate AI analysis.',
      });
    }
  });

  app.post('/api/ai/ask', async (req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    try {
      const body = req.body ?? {};
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question) {
        res.status(400).json({ error: 'Please enter a question about your sales, media channels, or budget.' });
        return;
      }
      if (question.length > 1000) {
        res.status(400).json({ error: 'Question is too long. Please keep it under 1,000 characters.' });
        return;
      }
      const parsedBudget = Number(body.targetBudget);
      const targetBudget = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;
      const history: AiChatMessage[] = Array.isArray(body.history)
        ? body.history
            .filter(
              (m: unknown): m is AiChatMessage =>
                !!m &&
                typeof m === 'object' &&
                ((m as AiChatMessage).role === 'user' || (m as AiChatMessage).role === 'assistant') &&
                typeof (m as AiChatMessage).content === 'string'
            )
            .slice(-10)
        : [];

      const { snapshot, contribution, optimization, currencySymbol } = buildCurrentAiContext(ds, targetBudget);
      const answer = await answerSalesQuestion({
        question,
        history,
        snapshot,
        currencySymbol,
        contribution,
        optimization,
      });

      res.json({ answer, createdAt: new Date().toISOString() });
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
      res.status(statusCode).json({
        error: err instanceof Error ? err.message : 'Unable to answer question right now.',
      });
    }
  });

  // ── Analysis History & Reset ──
  app.get('/api/history', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    res.json(getAnalysisHistory(ds.id));
  });

  app.post('/api/analysis/reset', (_req: Request, res: Response) => {
    const ds = getRequiredActiveDataset(res);
    if (!ds) return;
    resetDatasetAnalysis(ds.id);
    res.json({ reset: true, message: 'All preprocessing, model runs, optimizations, and reports for this dataset have been cleared.' });
  });

  // ── API 404 Handler (prevent HTML SPA fallback on unknown /api routes) ──
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // ── Express Error Handler (handles multer and JSON/API errors cleanly) ──
  app.use((err: Error & { status?: number; statusCode?: number }, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = err.statusCode ?? err.status ?? (err.name === 'MulterError' ? 400 : 500);
    res.status(status).json({ error: err.message || 'Request failed.' });
  });

  // ── Static production build vs Vite dev middleware ──
  const distPath = path.join(APP_ROOT, 'dist');
  const distIndex = path.join(distPath, 'index.html');
  const hasBuiltDist = fs.existsSync(distIndex);
  const isDevMode = process.env.NODE_ENV === 'development';
  const useStaticProd = hasBuiltDist && !isDevMode;

  if (useStaticProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `MixCast MMM Studio server running on http://localhost:${port} (${useStaticProd ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
