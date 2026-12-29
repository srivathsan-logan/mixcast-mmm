import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type {
  AiAnalysisBrief,
  AiAnalysisFocus,
  AiAnalysisRecord,
  AiAnalysisSnapshot,
  AppSettings,
  BaseModelResult,
  BudgetOptimizationResult,
  DatasetMetadata,
  HierarchicalModelResult,
  MarketingRow,
  PreprocessingResult,
} from './types.ts';
import { SYNTHETIC_ADSTOCK, SYNTHETIC_SHAPE } from './math/sampleData.ts';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(MODULE_DIR, '..');

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null,
    path.join(APP_ROOT, 'data'),
    path.join(os.tmpdir(), 'mixcast-mmm-data'),
  ].filter((d): d is string => Boolean(d));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, `.write-test-${process.pid}`);
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return dir;
    } catch {
      // Try next writable directory
    }
  }

  return os.tmpdir();
}

const DATA_DIR = resolveWritableDataDir();
const DB_PATH = path.join(DATA_DIR, 'mmm_studio.db');
const db = new DatabaseSync(DB_PATH);

// Enable WAL when supported (falls back to DELETE journal mode on filesystems without shared-memory support)
try {
  db.exec('PRAGMA journal_mode = WAL;');
} catch {
  db.exec('PRAGMA journal_mode = DELETE;');
}
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS datasets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    original_filename TEXT,
    row_count INTEGER NOT NULL,
    column_count INTEGER NOT NULL,
    metadata_json TEXT NOT NULL,
    is_cleaned INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dataset_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    row_index INTEGER NOT NULL,
    is_cleaned_version INTEGER NOT NULL DEFAULT 0,
    date_val TEXT NOT NULL,
    region TEXT NOT NULL,
    tv_spend REAL,
    social_media REAL,
    google_ads REAL,
    newspaper REAL,
    sales REAL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_dataset_rows_lookup
    ON dataset_rows(dataset_id, is_cleaned_version, date_val, region);

  CREATE TABLE IF NOT EXISTS preprocessing_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    params_json TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS model_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    model_type TEXT NOT NULL,
    result_json TEXT NOT NULL,
    test_r2 REAL,
    test_rmse REAL,
    test_mae REAL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS optimization_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    model_type TEXT NOT NULL,
    target_region TEXT NOT NULL,
    total_budget REAL NOT NULL,
    objective TEXT NOT NULL,
    expected_sales_before REAL NOT NULL,
    expected_sales_after REAL NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id INTEGER NOT NULL,
    focus TEXT NOT NULL,
    target_budget REAL,
    model_name TEXT NOT NULL,
    brief_json TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );
`);

export const DEFAULT_SETTINGS: AppSettings = {
  currencySymbol: '$',
  defaultTrainRatio: 0.8,
  defaultRevenueMultiplier: 1.0,
  defaultModelPreference: 'hierarchical',
  defaultAdstockRates: { ...SYNTHETIC_ADSTOCK },
  defaultSaturationShape: { ...SYNTHETIC_SHAPE },
};

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app_settings') as
    | { value_json: string }
    | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): AppSettings {
  db.prepare(
    `INSERT INTO settings (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
  ).run('app_settings', JSON.stringify(settings));
  return settings;
}

export function createDataset(
  meta: Omit<DatasetMetadata, 'id' | 'createdAt' | 'isCleaned'>,
  rows: MarketingRow[]
): DatasetMetadata {
  const now = new Date().toISOString();
  db.prepare('UPDATE datasets SET is_active = 0').run();

  const fullMeta: DatasetMetadata = {
    ...meta,
    id: 0,
    isCleaned: false,
    createdAt: now,
  };

  const info = db
    .prepare(
      `INSERT INTO datasets (name, source, original_filename, row_count, column_count, metadata_json, is_cleaned, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`
    )
    .run(
      meta.name,
      meta.source,
      meta.originalFilename,
      meta.rowCount,
      meta.columnCount,
      JSON.stringify(fullMeta),
      now
    );

  const datasetId = Number(info.lastInsertRowid);
  fullMeta.id = datasetId;

  db.prepare('UPDATE datasets SET metadata_json = ? WHERE id = ?').run(
    JSON.stringify(fullMeta),
    datasetId
  );

  insertRows(datasetId, rows, false);
  return fullMeta;
}

function insertRows(datasetId: number, rows: MarketingRow[], isCleanedVersion: boolean): void {
  const stmt = db.prepare(
    `INSERT INTO dataset_rows
     (dataset_id, row_index, is_cleaned_version, date_val, region, tv_spend, social_media, google_ads, newspaper, sales)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const cleanedFlag = isCleanedVersion ? 1 : 0;
  db.exec('BEGIN TRANSACTION');
  try {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      stmt.run(
        datasetId,
        r.rowIndex || i + 1,
        cleanedFlag,
        r.Date,
        r.Region,
        r.TV_Spend,
        r.Social_Media,
        r.Google_Ads,
        r.Newspaper,
        r.Sales
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function saveCleanedRows(
  datasetId: number,
  rows: MarketingRow[],
  result: PreprocessingResult
): void {
  db.prepare('DELETE FROM dataset_rows WHERE dataset_id = ? AND is_cleaned_version = 1').run(
    datasetId
  );
  insertRows(datasetId, rows, true);

  const metaRow = db.prepare('SELECT metadata_json FROM datasets WHERE id = ?').get(datasetId) as
    | { metadata_json: string }
    | undefined;
  if (metaRow) {
    const meta = JSON.parse(metaRow.metadata_json) as DatasetMetadata;
    meta.isCleaned = true;
    db.prepare('UPDATE datasets SET is_cleaned = 1, metadata_json = ? WHERE id = ?').run(
      JSON.stringify(meta),
      datasetId
    );
  }

  db.prepare(
    `INSERT INTO preprocessing_history (dataset_id, params_json, summary_json, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(datasetId, JSON.stringify(result.params), JSON.stringify(result), result.appliedAt);
}

export function getActiveDataset(): DatasetMetadata | null {
  const row = db
    .prepare('SELECT * FROM datasets WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
    .get() as { id: number; metadata_json: string; is_cleaned: number; created_at: string } | undefined;
  if (!row) return null;
  const meta = JSON.parse(row.metadata_json) as DatasetMetadata;
  meta.id = row.id;
  meta.isCleaned = row.is_cleaned === 1;
  meta.createdAt = row.created_at;
  return meta;
}

export function setActiveDataset(datasetId: number): DatasetMetadata | null {
  const row = db.prepare('SELECT * FROM datasets WHERE id = ?').get(datasetId) as
    | { id: number; metadata_json: string; is_cleaned: number; created_at: string }
    | undefined;
  if (!row) return null;
  db.prepare('UPDATE datasets SET is_active = 0').run();
  db.prepare('UPDATE datasets SET is_active = 1 WHERE id = ?').run(datasetId);
  const meta = JSON.parse(row.metadata_json) as DatasetMetadata;
  meta.id = row.id;
  meta.isCleaned = row.is_cleaned === 1;
  meta.createdAt = row.created_at;
  return meta;
}

export function listDatasets(): DatasetMetadata[] {
  const rows = db.prepare('SELECT * FROM datasets ORDER BY id DESC').all() as Array<{
    id: number;
    metadata_json: string;
    is_cleaned: number;
    created_at: string;
  }>;
  return rows.map((row) => {
    const meta = JSON.parse(row.metadata_json) as DatasetMetadata;
    meta.id = row.id;
    meta.isCleaned = row.is_cleaned === 1;
    meta.createdAt = row.created_at;
    return meta;
  });
}

export function getDatasetRows(
  datasetId: number,
  preferCleaned = true
): MarketingRow[] {
  let flag = 0;
  if (preferCleaned) {
    const hasCleaned = db
      .prepare('SELECT 1 FROM dataset_rows WHERE dataset_id = ? AND is_cleaned_version = 1 LIMIT 1')
      .get(datasetId);
    flag = hasCleaned ? 1 : 0;
  }

  const rows = db
    .prepare(
      `SELECT row_index, date_val, region, tv_spend, social_media, google_ads, newspaper, sales
       FROM dataset_rows
       WHERE dataset_id = ? AND is_cleaned_version = ?
       ORDER BY date_val ASC, region ASC, row_index ASC`
    )
    .all(datasetId, flag) as Array<{
    row_index: number;
    date_val: string;
    region: string;
    tv_spend: number | null;
    social_media: number | null;
    google_ads: number | null;
    newspaper: number | null;
    sales: number | null;
  }>;

  return rows.map((r) => ({
    rowIndex: r.row_index,
    Date: r.date_val,
    Region: r.region,
    TV_Spend: r.tv_spend,
    Social_Media: r.social_media,
    Google_Ads: r.google_ads,
    Newspaper: r.newspaper,
    Sales: r.sales,
  }));
}

export function deleteDataset(datasetId: number): boolean {
  const info = db.prepare('DELETE FROM datasets WHERE id = ?').run(datasetId);
  const active = getActiveDataset();
  if (!active) {
    const next = db.prepare('SELECT id FROM datasets ORDER BY id DESC LIMIT 1').get() as
      | { id: number }
      | undefined;
    if (next) setActiveDataset(next.id);
  }
  return info.changes > 0;
}

export function getLatestPreprocessing(datasetId: number): PreprocessingResult | null {
  const row = db
    .prepare(
      'SELECT summary_json FROM preprocessing_history WHERE dataset_id = ? ORDER BY id DESC LIMIT 1'
    )
    .get(datasetId) as { summary_json: string } | undefined;
  return row ? (JSON.parse(row.summary_json) as PreprocessingResult) : null;
}

export function saveModelResult(
  datasetId: number,
  modelType: 'base_ols' | 'hierarchical_mixed_lm',
  result: BaseModelResult | HierarchicalModelResult
): void {
  db.prepare(
    `INSERT INTO model_results (dataset_id, model_type, result_json, test_r2, test_rmse, test_mae, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    datasetId,
    modelType,
    JSON.stringify(result),
    result.testMetrics.r2,
    result.testMetrics.rmse,
    result.testMetrics.mae,
    result.trainedAt
  );
}

export function getLatestModelResult<T>(
  datasetId: number,
  modelType: 'base_ols' | 'hierarchical_mixed_lm'
): T | null {
  const row = db
    .prepare(
      'SELECT result_json FROM model_results WHERE dataset_id = ? AND model_type = ? ORDER BY id DESC LIMIT 1'
    )
    .get(datasetId, modelType) as { result_json: string } | undefined;
  return row ? (JSON.parse(row.result_json) as T) : null;
}

export function saveOptimizationResult(result: BudgetOptimizationResult): number {
  const info = db
    .prepare(
      `INSERT INTO optimization_history
       (dataset_id, model_type, target_region, total_budget, objective, expected_sales_before, expected_sales_after, result_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      result.datasetId,
      result.input.modelType,
      result.input.targetRegion,
      result.input.totalBudget,
      result.input.objective,
      result.expectedSalesBefore,
      result.expectedSalesAfter,
      JSON.stringify(result),
      result.createdAt
    );
  return Number(info.lastInsertRowid);
}

export function getLatestOptimization(datasetId: number): BudgetOptimizationResult | null {
  const row = db
    .prepare(
      'SELECT id, result_json FROM optimization_history WHERE dataset_id = ? ORDER BY id DESC LIMIT 1'
    )
    .get(datasetId) as { id: number; result_json: string } | undefined;
  if (!row) return null;
  const parsed = JSON.parse(row.result_json) as BudgetOptimizationResult;
  parsed.id = row.id;
  return parsed;
}

export function getOptimizationHistory(datasetId: number): Array<{
  id: number;
  modelType: string;
  targetRegion: string;
  totalBudget: number;
  objective: string;
  expectedSalesBefore: number;
  expectedSalesAfter: number;
  createdAt: string;
}> {
  const rows = db
    .prepare(
      `SELECT id, model_type, target_region, total_budget, objective, expected_sales_before, expected_sales_after, created_at
       FROM optimization_history WHERE dataset_id = ? ORDER BY id DESC LIMIT 20`
    )
    .all(datasetId) as Array<{
    id: number;
    model_type: string;
    target_region: string;
    total_budget: number;
    objective: string;
    expected_sales_before: number;
    expected_sales_after: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    modelType: r.model_type,
    targetRegion: r.target_region,
    totalBudget: r.total_budget,
    objective: r.objective,
    expectedSalesBefore: r.expected_sales_before,
    expectedSalesAfter: r.expected_sales_after,
    createdAt: r.created_at,
  }));
}

export function saveReport(datasetId: number, title: string, reportObj: unknown): number {
  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO reports (dataset_id, title, report_json, created_at) VALUES (?, ?, ?, ?)')
    .run(datasetId, title, JSON.stringify(reportObj), now);
  return Number(info.lastInsertRowid);
}

export function getAnalysisHistory(datasetId: number): {
  models: Array<{ id: number; modelType: string; testR2: number; testRmse: number; testMae: number; createdAt: string }>;
  optimizations: ReturnType<typeof getOptimizationHistory>;
  reports: Array<{ id: number; title: string; createdAt: string }>;
} {
  const models = (
    db
      .prepare(
        `SELECT id, model_type, test_r2, test_rmse, test_mae, created_at
         FROM model_results WHERE dataset_id = ? ORDER BY id DESC LIMIT 20`
      )
      .all(datasetId) as Array<{
      id: number;
      model_type: string;
      test_r2: number;
      test_rmse: number;
      test_mae: number;
      created_at: string;
    }>
  ).map((m) => ({
    id: m.id,
    modelType: m.model_type,
    testR2: m.test_r2,
    testRmse: m.test_rmse,
    testMae: m.test_mae,
    createdAt: m.created_at,
  }));

  const reports = (
    db
      .prepare(
        'SELECT id, title, created_at FROM reports WHERE dataset_id = ? ORDER BY id DESC LIMIT 15'
      )
      .all(datasetId) as Array<{ id: number; title: string; created_at: string }>
  ).map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at }));

  return {
    models,
    optimizations: getOptimizationHistory(datasetId),
    reports,
  };
}

export function saveAiAnalysis(params: {
  datasetId: number;
  focus: AiAnalysisFocus;
  targetBudget: number | null;
  modelName: string;
  brief: AiAnalysisBrief;
  snapshot: AiAnalysisSnapshot;
}): AiAnalysisRecord {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO ai_analyses (dataset_id, focus, target_budget, model_name, brief_json, snapshot_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.datasetId,
      params.focus,
      params.targetBudget,
      params.modelName,
      JSON.stringify(params.brief),
      JSON.stringify(params.snapshot),
      now
    );

  return {
    id: Number(info.lastInsertRowid),
    datasetId: params.datasetId,
    focus: params.focus,
    targetBudget: params.targetBudget,
    modelName: params.modelName,
    brief: params.brief,
    snapshot: params.snapshot,
    createdAt: now,
  };
}

export function getLatestAiAnalysis(datasetId: number): AiAnalysisRecord | null {
  const row = db
    .prepare(
      `SELECT id, dataset_id, focus, target_budget, model_name, brief_json, snapshot_json, created_at
       FROM ai_analyses WHERE dataset_id = ? ORDER BY id DESC LIMIT 1`
    )
    .get(datasetId) as
    | {
        id: number;
        dataset_id: number;
        focus: string;
        target_budget: number | null;
        model_name: string;
        brief_json: string;
        snapshot_json: string;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    datasetId: row.dataset_id,
    focus: row.focus as AiAnalysisFocus,
    targetBudget: row.target_budget,
    modelName: row.model_name,
    brief: JSON.parse(row.brief_json) as AiAnalysisBrief,
    snapshot: JSON.parse(row.snapshot_json) as AiAnalysisSnapshot,
    createdAt: row.created_at,
  };
}

export function resetDatasetAnalysis(datasetId: number): void {
  db.prepare('DELETE FROM preprocessing_history WHERE dataset_id = ?').run(datasetId);
  db.prepare('DELETE FROM dataset_rows WHERE dataset_id = ? AND is_cleaned_version = 1').run(datasetId);
  db.prepare('DELETE FROM model_results WHERE dataset_id = ?').run(datasetId);
  db.prepare('DELETE FROM optimization_history WHERE dataset_id = ?').run(datasetId);
  db.prepare('DELETE FROM reports WHERE dataset_id = ?').run(datasetId);
  db.prepare('DELETE FROM ai_analyses WHERE dataset_id = ?').run(datasetId);
  const metaRow = db.prepare('SELECT metadata_json FROM datasets WHERE id = ?').get(datasetId) as
    | { metadata_json: string }
    | undefined;
  if (metaRow) {
    const meta = JSON.parse(metaRow.metadata_json) as DatasetMetadata;
    meta.isCleaned = false;
    db.prepare('UPDATE datasets SET is_cleaned = 0, metadata_json = ? WHERE id = ?').run(
      JSON.stringify(meta),
      datasetId
    );
  }
}

export { db };
