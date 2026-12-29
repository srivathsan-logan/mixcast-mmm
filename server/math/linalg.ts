/**
 * Numerical linear algebra and statistical distribution utilities
 * for OLS regression, Linear Mixed-Effects (REML/EM), and diagnostics.
 */

export function transpose(A: number[][]): number[][] {
  if (A.length === 0) return [];
  const rows = A.length;
  const cols = A[0].length;
  const T: number[][] = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      T[j][i] = A[i][j];
    }
  }
  return T;
}

export function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const k = A[0].length;
  const n = B[0].length;
  const C: number[][] = Array.from({ length: m }, () => new Array(n).fill(0));
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const aip = A[i][p];
      if (aip === 0) continue;
      for (let j = 0; j < n; j++) {
        C[i][j] += aip * B[p][j];
      }
    }
  }
  return C;
}

export function matVecMul(A: number[][], v: number[]): number[] {
  const m = A.length;
  const n = v.length;
  const out = new Array(m).fill(0);
  for (let i = 0; i < m; i++) {
    let sum = 0;
    const row = A[i];
    for (let j = 0; j < n; j++) {
      sum += row[j] * v[j];
    }
    out[i] = sum;
  }
  return out;
}

export function identity(n: number): number[][] {
  const I: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) I[i][i] = 1;
  return I;
}

/**
 * Invert square matrix using Gauss-Jordan elimination with partial pivoting.
 * Throws if matrix is singular.
 */
export function invertMatrix(M: number[][], ridgeEps = 0): number[][] {
  const n = M.length;
  const A: number[][] = M.map((row, i) => {
    const copy = [...row];
    if (ridgeEps > 0) copy[i] += ridgeEps;
    return [...copy, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))];
  });

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(A[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      throw new Error('Matrix is singular or nearly singular (perfect multicollinearity detected).');
    }
    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }
    const pivot = A[col][col];
    for (let j = 0; j < 2 * n; j++) {
      A[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * n; j++) {
        A[r][j] -= factor * A[col][j];
      }
    }
  }

  return A.map((row) => row.slice(n));
}

export function solveLinearSystem(A: number[][], b: number[]): number[] {
  const inv = invertMatrix(A);
  return matVecMul(inv, b);
}

/**
 * Log-determinant for a symmetric positive definite matrix via Cholesky decomposition.
 */
export function logDetSPD(M: number[][]): number {
  const n = M.length;
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  let logDet = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = M[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        const val = Math.max(sum, 1e-12);
        L[i][j] = Math.sqrt(val);
        logDet += Math.log(L[i][j]);
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  return 2 * logDet;
}

/**
 * Safe matrix inversion with minimal ridge jitter if numerically ill-conditioned.
 */
export function safeInvert(M: number[][]): { inv: number[][]; regularized: boolean } {
  try {
    return { inv: invertMatrix(M, 0), regularized: false };
  } catch {
    return { inv: invertMatrix(M, 1e-8), regularized: true };
  }
}

export function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

export function stdDev(arr: number[], ddof = 1): number {
  if (arr.length <= ddof) return 0;
  const m = mean(arr);
  const sumSq = arr.reduce((acc, v) => acc + (v - m) ** 2, 0);
  return Math.sqrt(sumSq / (arr.length - ddof));
}

export function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom < 1e-12 ? 0 : num / denom;
}

/**
 * Lanczos approximation for log-gamma function.
 */
function logGamma(z: number): number {
  const p = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  z -= 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < p.length; i++) {
    x += p[i] / (z + i + 1);
  }
  const t = z + p.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpmin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpmin) d = fpmin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regularizedIncompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/**
 * Two-tailed p-value for Student's t distribution.
 */
export function tTestPValue(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || df <= 0) return 1;
  const x = df / (df + tStat * tStat);
  return Math.max(0, Math.min(1, regularizedIncompleteBeta(df / 2, 0.5, x)));
}

/**
 * Geometric adstock transformation for a chronologically ordered series.
 * A_t = x_t + decay * A_{t-1}
 */
export function applyAdstockSeries(values: number[], decay: number): number[] {
  const d = Math.max(0, Math.min(0.9, decay));
  const out = new Array<number>(values.length);
  let carry = 0;
  for (let i = 0; i < values.length; i++) {
    carry = values[i] + d * carry;
    out[i] = carry;
  }
  return out;
}

/**
 * Hill diminishing-returns saturation function.
 * S(a) = a^shape / (a^shape + halfSat^shape)
 */
export function hillSaturation(value: number, halfSat: number, shape: number): number {
  const x = Math.max(0, value);
  const k = Math.max(1e-6, halfSat);
  const s = Math.max(0.4, Math.min(3.0, shape));
  if (x === 0) return 0;
  const xs = Math.pow(x, s);
  const ks = Math.pow(k, s);
  return xs / (xs + ks);
}

/**
 * Derivative of Hill saturation with respect to x.
 */
export function hillSaturationDerivative(value: number, halfSat: number, shape: number): number {
  const x = Math.max(1e-6, value);
  const k = Math.max(1e-6, halfSat);
  const s = Math.max(0.4, Math.min(3.0, shape));
  const xs = Math.pow(x, s);
  const ks = Math.pow(k, s);
  return (s * ks * Math.pow(x, s - 1)) / Math.pow(xs + ks, 2);
}

/**
 * Compute regression evaluation metrics (R², Adj R², RMSE, MAE, MAPE).
 */
export function computeMetrics(
  actuals: number[],
  predicted: number[],
  numParams: number
): {
  r2: number;
  adjR2: number;
  rmse: number;
  mae: number;
  mape: number | null;
  mapeNote: string | null;
  nObs: number;
} {
  const n = actuals.length;
  if (n === 0) {
    return {
      r2: 0,
      adjR2: 0,
      rmse: 0,
      mae: 0,
      mape: null,
      mapeNote: 'No observations available.',
      nObs: 0,
    };
  }
  const yMean = mean(actuals);
  let ssRes = 0;
  let ssTot = 0;
  let absErr = 0;
  let pctErr = 0;
  let validMapeCount = 0;

  for (let i = 0; i < n; i++) {
    const err = actuals[i] - predicted[i];
    ssRes += err * err;
    ssTot += (actuals[i] - yMean) ** 2;
    absErr += Math.abs(err);
    if (Math.abs(actuals[i]) > 1e-6) {
      pctErr += Math.abs(err / actuals[i]);
      validMapeCount++;
    }
  }

  const r2 = ssTot > 1e-12 ? 1 - ssRes / ssTot : 0;
  const denom = n - numParams - 1;
  const adjR2 = denom > 0 ? 1 - ((1 - r2) * (n - 1)) / denom : r2;
  const rmse = Math.sqrt(ssRes / n);
  const mae = absErr / n;
  const mape = validMapeCount === n ? (pctErr / n) * 100 : null;
  const mapeNote =
    validMapeCount === n
      ? null
      : 'MAPE omitted because one or more actual sales values are zero.';

  return { r2, adjR2, rmse, mae, mape, mapeNote, nObs: n };
}
