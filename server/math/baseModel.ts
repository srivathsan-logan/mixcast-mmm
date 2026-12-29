import {
  CHANNELS,
  CHANNEL_LABELS,
  type BaseModelResult,
  type ChannelKey,
  type CoefficientDetail,
  type MarketingRow,
  type PredictionPoint,
} from '../types.ts';
import {
  computeMetrics,
  matMul,
  matVecMul,
  mean,
  safeInvert,
  tTestPValue,
  transpose,
  hillSaturation,
} from './linalg.ts';
import { buildTransformedRows, computeAutoHalfSaturation } from './preprocessing.ts';
import { SYNTHETIC_ADSTOCK, SYNTHETIC_SHAPE } from './sampleData.ts';

export interface TrainBaseModelOptions {
  datasetId: number;
  rows: MarketingRow[];
  trainRatio?: number;
  useTransformed?: boolean;
  adstockRates?: Record<ChannelKey, number>;
  saturationHalfSat?: Record<ChannelKey, number>;
  saturationShape?: Record<ChannelKey, number>;
}

/**
 * Chronological train/test split by unique sorted dates so all regions in a given week
 * stay together on either train or test side (preventing leakage across regions).
 */
export function splitChronologically<T extends { row: MarketingRow }>(
  items: T[],
  trainRatio: number
): { train: T[]; test: T[]; cutoffDate: string } {
  const ratio = Math.max(0.5, Math.min(0.95, trainRatio));
  const uniqueDates = Array.from(new Set(items.map((x) => x.row.Date))).sort();
  if (uniqueDates.length < 4) {
    throw new Error('Dataset needs at least 4 distinct dates for a chronological train/test split.');
  }
  const splitIdx = Math.max(2, Math.min(uniqueDates.length - 1, Math.floor(uniqueDates.length * ratio)));
  const cutoffDate = uniqueDates[splitIdx - 1];
  const train = items.filter((x) => x.row.Date <= cutoffDate);
  const test = items.filter((x) => x.row.Date > cutoffDate);
  return { train, test, cutoffDate };
}

export function trainBaseModel(opts: TrainBaseModelOptions): BaseModelResult {
  const trainRatio = Math.max(0.5, Math.min(0.95, opts.trainRatio ?? 0.8));
  const useTransformed = opts.useTransformed ?? false;
  const adstockRates = opts.adstockRates ?? { ...SYNTHETIC_ADSTOCK };
  const saturationShape = opts.saturationShape ?? { ...SYNTHETIC_SHAPE };

  const completeRows = opts.rows.filter(
    (r) =>
      r.Date &&
      r.Region &&
      r.Sales !== null &&
      Number.isFinite(r.Sales) &&
      CHANNELS.every((c) => r[c] !== null && Number.isFinite(r[c]))
  );

  if (completeRows.length < 15) {
    throw new Error(
      `Insufficient complete observations (${completeRows.length}) to fit Multiple Linear Regression. Run preprocessing to impute missing values or upload a larger dataset.`
    );
  }

  const saturationHalfSat =
    opts.saturationHalfSat && CHANNELS.every((c) => opts.saturationHalfSat![c] > 0)
      ? opts.saturationHalfSat
      : computeAutoHalfSaturation(completeRows, adstockRates);

  const prepared = buildTransformedRows(completeRows, {
    applyAdstock: useTransformed,
    applySaturation: useTransformed,
    adstockRates,
    saturationHalfSat,
    saturationShape,
  });

  const { train, test } = splitChronologically(prepared, trainRatio);
  if (train.length <= CHANNELS.length + 2) {
    throw new Error('Training split does not contain enough rows relative to the number of predictors.');
  }

  // Build OLS design matrix [1, TV, Social, Google, Newspaper]
  const XTrain = train.map((t) => [1, ...CHANNELS.map((c) => t.features[c])]);
  const yTrain = train.map((t) => t.row.Sales as number);
  const XTest = test.map((t) => [1, ...CHANNELS.map((c) => t.features[c])]);
  const yTest = test.map((t) => t.row.Sales as number);

  const Xt = transpose(XTrain);
  const XtX = matMul(Xt, XTrain);
  const { inv: XtXInv } = safeInvert(XtX);
  const Xty = matVecMul(Xt, yTrain);
  const beta = matVecMul(XtXInv, Xty);

  const trainPreds = matVecMul(XTrain, beta);
  const testPreds = matVecMul(XTest, beta);

  const nTrain = yTrain.length;
  const p = CHANNELS.length + 1;
  const df = Math.max(1, nTrain - p);
  const trainResiduals = yTrain.map((y, i) => y - trainPreds[i]);
  const rss = trainResiduals.reduce((acc, e) => acc + e * e, 0);
  const sigma2 = rss / df;

  // Approximate critical t (1.96 for large df, slightly higher for smaller df)
  const tCrit = df > 30 ? 1.96 : df > 15 ? 2.13 : 2.31;

  const coefficients: CoefficientDetail[] = CHANNELS.map((ch, idx) => {
    const bIdx = idx + 1;
    const est = beta[bIdx];
    const variance = Math.max(0, sigma2 * XtXInv[bIdx][bIdx]);
    const se = Math.sqrt(variance);
    const tStat = se > 1e-12 ? est / se : 0;
    const pVal = tTestPValue(tStat, df);
    const direction = est >= 0 ? 'increases' : 'decreases';
    const unitNote = useTransformed
      ? `moving ${CHANNEL_LABELS[ch]} from 0 to full Hill saturation (${Math.round(saturationHalfSat[ch]).toLocaleString()} half-sat, decay ${adstockRates[ch].toFixed(2)})`
      : `each additional $1 of ${CHANNEL_LABELS[ch]} spend`;
    const sigText = pVal < 0.05 ? 'statistically significant (p < 0.05)' : 'not statistically significant at α = 0.05';

    return {
      feature: ch,
      label: CHANNEL_LABELS[ch],
      estimate: Math.round(est * 10000) / 10000,
      stdError: Math.round(se * 10000) / 10000,
      tStat: Math.round(tStat * 1000) / 1000,
      pValue: Math.round(pVal * 100000) / 100000,
      ciLower: Math.round((est - tCrit * se) * 10000) / 10000,
      ciUpper: Math.round((est + tCrit * se) * 10000) / 10000,
      interpretation: `${CHANNEL_LABELS[ch]} ${direction} predicted Sales by ${Math.abs(est).toFixed(useTransformed ? 0 : 3)} units for ${unitNote}, holding other channels constant (${sigText}).`,
    };
  });

  const trainMetrics = computeMetrics(yTrain, trainPreds, CHANNELS.length);
  const testMetrics = computeMetrics(yTest, testPreds, CHANNELS.length);

  // Durbin-Watson autocorrelation diagnostic on chronologically ordered residuals
  let dwNum = 0;
  for (let i = 1; i < trainResiduals.length; i++) {
    dwNum += (trainResiduals[i] - trainResiduals[i - 1]) ** 2;
  }
  const durbinWatson = rss > 1e-12 ? dwNum / rss : 2;

  const predictions: PredictionPoint[] = [
    ...train.map((t, i) => ({
      date: t.row.Date,
      region: t.row.Region,
      actual: Math.round((t.row.Sales as number) * 100) / 100,
      predicted: Math.round(trainPreds[i] * 100) / 100,
      residual: Math.round((yTrain[i] - trainPreds[i]) * 100) / 100,
      split: 'train' as const,
    })),
    ...test.map((t, i) => ({
      date: t.row.Date,
      region: t.row.Region,
      actual: Math.round((t.row.Sales as number) * 100) / 100,
      predicted: Math.round(testPreds[i] * 100) / 100,
      residual: Math.round((yTest[i] - testPreds[i]) * 100) / 100,
      split: 'test' as const,
    })),
  ];

  const featureMeans = {} as Record<ChannelKey, number>;
  const featureScales = {} as Record<ChannelKey, number>;
  for (const ch of CHANNELS) {
    const vals = train.map((t) => t.row[ch] as number);
    featureMeans[ch] = mean(vals);
    featureScales[ch] = Math.max(1, Math.max(...vals));
  }

  const fmtCoef = (v: number) => (useTransformed ? Math.round(v).toLocaleString() : v.toFixed(3));
  const sign = (v: number) => (v >= 0 ? '+ ' : '- ');
  const equation =
    `Sales = ${Math.round(beta[0]).toLocaleString()} ` +
    CHANNELS.map((ch, i) => `${sign(beta[i + 1])}${fmtCoef(Math.abs(beta[i + 1]))}·${CHANNEL_LABELS[ch]}${useTransformed ? '*' : ''}`).join(' ') +
    ' + ε';

  const trainDates = train.map((t) => t.row.Date).sort();
  const testDates = test.map((t) => t.row.Date).sort();

  return {
    datasetId: opts.datasetId,
    modelType: 'base_ols',
    trainRatio,
    useTransformed,
    adstockRates,
    saturationHalfSat,
    saturationShape,
    featureMeans,
    featureScales,
    trainRange: { start: trainDates[0], end: trainDates[trainDates.length - 1], count: train.length },
    testRange: { start: testDates[0], end: testDates[testDates.length - 1], count: test.length },
    intercept: Math.round(beta[0] * 100) / 100,
    coefficients,
    trainMetrics,
    testMetrics,
    equation,
    predictions,
    residualStats: {
      mean: Math.round(mean(trainResiduals) * 100) / 100,
      std: Math.round(Math.sqrt(sigma2) * 100) / 100,
      durbinWatson: Math.round(durbinWatson * 1000) / 1000,
    },
    trainedAt: new Date().toISOString(),
  };
}

/**
 * Predict Sales from arbitrary weekly marketing channel spends using a fitted Base Model.
 */
export function predictBaseModel(
  model: BaseModelResult,
  spend: Record<ChannelKey, number>
): { predictedSales: number; breakdown: Record<ChannelKey, number>; baseline: number } {
  let pred = model.intercept;
  const breakdown = {} as Record<ChannelKey, number>;
  for (let i = 0; i < CHANNELS.length; i++) {
    const ch = CHANNELS[i];
    const raw = Math.max(0, spend[ch] ?? 0);
    const x = model.useTransformed
      ? hillSaturation(raw / Math.max(0.1, 1 - model.adstockRates[ch]), model.saturationHalfSat[ch], model.saturationShape[ch])
      : raw;
    const contrib = model.coefficients[i].estimate * x;
    breakdown[ch] = Math.round(contrib * 100) / 100;
    pred += contrib;
  }
  return {
    predictedSales: Math.round(pred * 100) / 100,
    baseline: Math.round(model.intercept * 100) / 100,
    breakdown,
  };
}
