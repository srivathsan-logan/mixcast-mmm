# MixCast MMM Studio

Full-stack Marketing Mix Modeling (MMM) platform featuring Base OLS regression, Hierarchical Linear Mixed-Effects modeling (partial pooling across regions via EM/REML), counterfactual marketing channel contribution & ROAS attribution, and constrained nonlinear budget allocation optimization over adstock and Hill diminishing-returns response curves.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Recharts, jsPDF + jspdf-autotable, Lucide icons
- **Backend**: Node.js, Express, REST APIs, Multer (in-memory CSV/Excel uploads), SheetJS (`xlsx`)
- **Statistical & Optimization Engines**: Custom TypeScript numerical libraries (`server/math/`) implementing exact OLS inference, EM/REML Linear Mixed-Effects (`MixedLM`), geometric adstock, Hill saturation, Tukey IQR outlier detection, Pearson correlations, and bounded-simplex projected gradient optimization with KKT verification
- **Database**: SQLite via Node.js 22 `node:sqlite` (`data/mmm_studio.db`)

## Key Pages

1. **Dashboard** — Dynamic KPIs and 5 core interactive charts
2. **Dataset Management** — CSV/Excel upload with interactive column mapping, validation, synthetic multi-region generator, search/filter preview, CSV download, and dataset library
3. **Data Preprocessing** — Missing value imputation, duplicate removal, IQR outlier capping/removal, region encoding, scaling, geometric adstock, and Hill saturation
4. **Exploratory Analysis** — Correlation heatmap, spend histograms, scatter plots, sales trends, regional comparisons, and IQR box plots
5. **Base Model (OLS)** — Chronological split, coefficients with SE/t-stat/p-value/95% CI, Durbin-Watson, residual plot, actual vs predicted chart, and sales predictor
6. **Hierarchical Model (MixedLM)** — Random intercepts and slopes by Region, BLUP partial pooling, ICC, convergence metrics, and region deep-dive charts
7. **Model Comparison** — Side-by-side chronological holdout evaluation and automated winner summary
8. **Marketing Contribution** — Counterfactual sales decomposition, baseline vs incremental lift, regional breakdown, ROAS/ROI, and documented attribution assumptions
9. **Budget Allocation** — Interactive constrained optimization (Maximize Sales, Revenue, or ROI) with min/max channel bounds, model/region selection, before/after charts, and fitted response curves
10. **Reports & Insights** — Dynamic executive summary with downloadable PDF and CSV exports
11. **Settings** — Default parameters, SQLite analysis history, and Reset Analysis action

## Main API Endpoints

- `GET /api/health`
- `GET /api/dashboard/summary`
- `POST /api/dataset/inspect` & `POST /api/upload-dataset`
- `POST /api/dataset/generate-sample`
- `GET /api/dataset/preview` & `GET /api/dataset/download`
- `POST /api/preprocess` & `GET /api/preprocess/latest`
- `POST /api/eda`
- `POST /api/train/base-model`, `GET /api/model/base/latest`, `POST /api/model/base/predict`
- `POST /api/train/hierarchical-model`, `GET /api/model/hierarchical/latest`
- `GET /api/model/compare`
- `GET /api/marketing/contribution`
- `POST /api/budget/optimize`, `GET /api/budget/latest`
- `GET /api/report/generate`
- `GET /api/history`, `POST /api/analysis/reset`
- `GET /api/settings`, `POST /api/settings`

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.
