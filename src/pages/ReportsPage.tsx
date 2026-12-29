import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileSpreadsheet, FileText, Save } from 'lucide-react';
import { api } from '../services/api.ts';
import { downloadCsvContent, fmtCurrency } from '../utils/format.ts';
import {
  LoadingGrid,
  PageHeader,
  PrimaryButton,
  SectionPanel,
  StatusBanner,
} from '../components/ui.tsx';

export function ReportsPage({ currencySymbol }: { currencySymbol: string }) {
  const [report, setReport] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const load = async (save = false) => {
    if (save) setSaving(true);
    else setLoading(true);
    setNotice(null);
    try {
      const data = await api.generateReport(save);
      setReport(data);
      if (save) setNotice({ type: 'success', message: 'Executive report snapshot saved to SQLite history.' });
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Unable to generate report.' });
    } finally {
      setLoading(false);
      setSaving(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.setTextColor(11, 22, 40);
    doc.text(String(report.title || 'Marketing Mix Modeling Report'), 40, 48);

    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated: ${new Date(report.generatedAt).toLocaleString()}`, 40, 64);

    let y = 88;
    const ds = report.datasetOverview;
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('1. Dataset Overview', 40, y);
    autoTable(doc, {
      startY: y + 8,
      head: [['Metric', 'Value']],
      body: [
        ['Dataset Name', ds.name],
        ['Source', ds.source],
        ['Observations / Columns', `${ds.rowCount} rows / ${ds.columnCount} columns`],
        ['Regions', ds.regions.join(', ')],
        ['Date Range', ds.dateRange],
        ['Data Status', ds.isCleaned ? 'Cleaned / Preprocessed' : 'Original Raw'],
      ],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [11, 22, 40] },
    });

    y = (doc as any).lastAutoTable.finalY + 24;
    if (report.modelComparison) {
      doc.setFontSize(12);
      doc.text('2. Model Evaluation & Comparison', 40, y);
      const cmp = report.modelComparison;
      autoTable(doc, {
        startY: y + 8,
        head: [['Model', 'Train R²', 'Test R²', 'Test RMSE', 'Test MAE']],
        body: [
          cmp.base
            ? [
                'Base OLS',
                cmp.base.train.r2.toFixed(4),
                cmp.base.test.r2.toFixed(4),
                fmtCurrency(cmp.base.test.rmse, currencySymbol),
                fmtCurrency(cmp.base.test.mae, currencySymbol),
              ]
            : ['Base OLS', '—', '—', '—', '—'],
          cmp.hierarchical
            ? [
                'Hierarchical MixedLM',
                cmp.hierarchical.train.r2.toFixed(4),
                cmp.hierarchical.test.r2.toFixed(4),
                fmtCurrency(cmp.hierarchical.test.rmse, currencySymbol),
                fmtCurrency(cmp.hierarchical.test.mae, currencySymbol),
              ]
            : ['Hierarchical MixedLM', '—', '—', '—', '—'],
        ],
        styles: { fontSize: 9 },
        headStyles: { fillColor: [37, 99, 235] },
      });
      y = (doc as any).lastAutoTable.finalY + 24;
    }

    if (report.contribution) {
      doc.setFontSize(12);
      doc.text('3. Marketing Channel Contributions', 40, y);
      autoTable(doc, {
        startY: y + 8,
        head: [['Channel', 'Spend', 'Attributed Lift', 'Lift Share', 'ROAS', 'ROI']],
        body: report.contribution.channels.map((c: any) => [
          c.label,
          fmtCurrency(c.spend, currencySymbol),
          fmtCurrency(c.contribution, currencySymbol),
          `${c.contributionShareOfIncrementalPct.toFixed(1)}%`,
          `${c.roas.toFixed(2)}x`,
          `${c.roiPct.toFixed(1)}%`,
        ]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [11, 22, 40] },
      });
      y = (doc as any).lastAutoTable.finalY + 24;
    }

    if (report.optimization && report.optimization.status !== 'infeasible') {
      if (y > 620) {
        doc.addPage();
        y = 48;
      }
      doc.setFontSize(12);
      doc.text('4. Budget Optimization Recommendations', 40, y);
      autoTable(doc, {
        startY: y + 8,
        head: [['Channel', 'Initial Budget', 'Optimized Budget', 'Delta', 'Expected Lift']],
        body: report.optimization.channels.map((c: any) => [
          c.label,
          fmtCurrency(c.initialBudget, currencySymbol),
          fmtCurrency(c.optimizedBudget, currencySymbol),
          `${c.deltaBudget >= 0 ? '+' : ''}${fmtCurrency(c.deltaBudget, currencySymbol)}`,
          fmtCurrency(c.expectedSalesOptimized, currencySymbol),
        ]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [13, 148, 136] },
      });
      y = (doc as any).lastAutoTable.finalY + 24;
    }

    if (y > 650) {
      doc.addPage();
      y = 48;
    }
    doc.setFontSize(12);
    doc.text('5. Executive Insights & Conclusion', 40, y);
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    const wrapped = doc.splitTextToSize(String(report.conclusion || ''), 515);
    doc.text(wrapped, 40, y + 18);

    doc.save('MixCast_MMM_Executive_Report.pdf');
  };

  const exportCsv = () => {
    if (!report) return;
    const rows: Array<Array<string | number>> = [];
    rows.push(['Section', 'Item', 'Metric', 'Value']);
    const ds = report.datasetOverview;
    rows.push(['Dataset', ds.name, 'Rows', ds.rowCount]);
    rows.push(['Dataset', ds.name, 'Regions', ds.regions.join(' / ')]);
    rows.push(['Dataset', ds.name, 'Date Range', ds.dateRange]);

    if (report.modelComparison?.base) {
      rows.push(['Model', 'Base OLS', 'Test R2', report.modelComparison.base.test.r2.toFixed(4)]);
      rows.push(['Model', 'Base OLS', 'Test RMSE', Math.round(report.modelComparison.base.test.rmse)]);
    }
    if (report.modelComparison?.hierarchical) {
      rows.push(['Model', 'Hierarchical MixedLM', 'Test R2', report.modelComparison.hierarchical.test.r2.toFixed(4)]);
      rows.push(['Model', 'Hierarchical MixedLM', 'Test RMSE', Math.round(report.modelComparison.hierarchical.test.rmse)]);
    }
    if (report.contribution) {
      for (const c of report.contribution.channels) {
        rows.push(['Contribution', c.label, 'Spend', c.spend]);
        rows.push(['Contribution', c.label, 'Attributed Lift', c.contribution]);
        rows.push(['Contribution', c.label, 'ROAS', c.roas.toFixed(2)]);
      }
    }
    if (report.optimization && report.optimization.status !== 'infeasible') {
      for (const c of report.optimization.channels) {
        rows.push(['Optimization', c.label, 'Initial Budget', c.initialBudget]);
        rows.push(['Optimization', c.label, 'Optimized Budget', c.optimizedBudget]);
        rows.push(['Optimization', c.label, 'Delta Budget', c.deltaBudget]);
      }
      rows.push(['Optimization', 'Total', 'Expected Incremental Sales', report.optimization.expectedIncrementalSales]);
    }
    downloadCsvContent('MixCast_MMM_Report.csv', rows[0] as string[], rows.slice(1));
  };

  if (loading) return <LoadingGrid cards={4} />;
  if (!report) return <StatusBanner type="error" message="Unable to build report." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Business Insights"
        description="Executive-ready Marketing Mix Modeling report dynamically synthesized from your active dataset, statistical models, and budget optimization."
        actions={
          <>
            <PrimaryButton variant="secondary" loading={saving} onClick={() => void load(true)}>
              <Save className="w-4 h-4" />
              Save Snapshot
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={exportCsv}>
              <FileSpreadsheet className="w-4 h-4" />
              Export CSV
            </PrimaryButton>
            <PrimaryButton onClick={exportPdf}>
              <Download className="w-4 h-4" />
              Export PDF
            </PrimaryButton>
          </>
        }
      />

      {notice && <StatusBanner type={notice.type} message={notice.message} onDismiss={() => setNotice(null)} />}

      {/* Executive Summary Banner */}
      <SectionPanel
        title={report.title}
        subtitle={`Generated ${new Date(report.generatedAt).toLocaleString()}`}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Dataset</span>
            <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{report.datasetOverview.name}</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">{report.datasetOverview.rowCount} rows · {report.datasetOverview.regions.length} regions</div>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Time Horizon</span>
            <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">{report.datasetOverview.dateRange}</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">{report.datasetOverview.isCleaned ? 'Cleaned dataset active' : 'Raw dataset active'}</div>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Recommended Model</span>
            <div className="font-medium text-blue-700 dark:text-blue-400 mt-0.5">{report.modelComparison?.winnerLabel ?? '—'}</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">Chronological holdout benchmark</div>
          </div>
        </div>
      </SectionPanel>

      {/* Preprocessing + Models */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionPanel title="Preprocessing Summary" subtitle="Data quality actions applied before modeling">
          {report.preprocessingSummary ? (
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div><dt className="text-slate-500 dark:text-slate-400">Before → After Rows</dt><dd className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5">{report.preprocessingSummary.beforeRows} → {report.preprocessingSummary.afterRows}</dd></div>
              <div><dt className="text-slate-500 dark:text-slate-400">Cells Imputed</dt><dd className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5">{report.preprocessingSummary.imputedCells}</dd></div>
              <div><dt className="text-slate-500 dark:text-slate-400">Outliers Capped</dt><dd className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5">{report.preprocessingSummary.cappedOutliers}</dd></div>
              <div><dt className="text-slate-500 dark:text-slate-400">Transforms</dt><dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{report.preprocessingSummary.applyAdstock ? 'Adstock' : 'None'} / {report.preprocessingSummary.applySaturation ? 'Hill Sat.' : 'Linear'}</dd></div>
            </dl>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">No preprocessing pipeline run yet on this dataset; models are using raw uploaded/generated records.</p>
          )}
        </SectionPanel>

        <SectionPanel title="Model Comparison Snapshot" subtitle="Out-of-sample chronological holdout accuracy">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-1.5 text-left font-medium">Model</th>
                <th className="py-1.5 text-right font-medium">Test R²</th>
                <th className="py-1.5 text-right font-medium">Test RMSE</th>
                <th className="py-1.5 text-right font-medium">Test MAE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
              <tr>
                <td className="py-2 font-medium text-slate-800 dark:text-slate-200">Base OLS</td>
                <td className="py-2 text-right font-mono tabular-nums">{report.baseModelSummary ? report.baseModelSummary.testR2.toFixed(4) : '—'}</td>
                <td className="py-2 text-right font-mono tabular-nums">{report.baseModelSummary ? fmtCurrency(report.baseModelSummary.testRmse, currencySymbol) : '—'}</td>
                <td className="py-2 text-right font-mono tabular-nums">{report.baseModelSummary ? fmtCurrency(report.baseModelSummary.testMae, currencySymbol) : '—'}</td>
              </tr>
              <tr>
                <td className="py-2 font-medium text-slate-800 dark:text-slate-200">Hierarchical MixedLM</td>
                <td className="py-2 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">{report.hierarchicalModelSummary ? report.hierarchicalModelSummary.testR2.toFixed(4) : '—'}</td>
                <td className="py-2 text-right font-mono tabular-nums">{report.hierarchicalModelSummary ? fmtCurrency(report.hierarchicalModelSummary.testRmse, currencySymbol) : '—'}</td>
                <td className="py-2 text-right font-mono tabular-nums">{report.hierarchicalModelSummary ? fmtCurrency(report.hierarchicalModelSummary.testMae, currencySymbol) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </SectionPanel>
      </div>

      {/* Contribution Summary */}
      {report.contribution && (
        <SectionPanel title="Marketing Channel Contribution" subtitle={`Baseline share: ${report.contribution.baselineSharePct.toFixed(1)}% · Incremental media share: ${report.contribution.incrementalSharePct.toFixed(1)}%`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 text-left font-medium">Channel</th>
                  <th className="py-2 pr-4 text-right font-medium">Spend</th>
                  <th className="py-2 pr-4 text-right font-medium">Attributed Lift</th>
                  <th className="py-2 pr-4 text-right font-medium">Share of Lift</th>
                  <th className="py-2 pr-4 text-right font-medium">ROAS</th>
                  <th className="py-2 text-right font-medium">ROI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
                {report.contribution.channels.map((c: any) => (
                  <tr key={c.channel}>
                    <td className="py-2 pr-4 font-medium text-slate-800 dark:text-slate-200">{c.label}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{fmtCurrency(c.spend, currencySymbol)}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">{fmtCurrency(c.contribution, currencySymbol)}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{c.contributionShareOfIncrementalPct.toFixed(1)}%</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{c.roas.toFixed(2)}x</td>
                    <td className="py-2 text-right font-mono tabular-nums">{c.roiPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionPanel>
      )}

      {/* Budget Optimization Recommendations */}
      {report.optimization && report.optimization.status !== 'infeasible' && (
        <SectionPanel
          title="Budget Allocation Recommendations"
          subtitle={`Total budget: ${fmtCurrency(report.optimization.totalOptimizedBudget, currencySymbol)} · Projected lift: +${fmtCurrency(report.optimization.expectedIncrementalSales, currencySymbol)} (+${report.optimization.expectedLiftPct.toFixed(2)}%)`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 text-left font-medium">Channel</th>
                  <th className="py-2 pr-4 text-right font-medium">Initial</th>
                  <th className="py-2 pr-4 text-right font-medium">Optimized</th>
                  <th className="py-2 pr-4 text-right font-medium">Recommended Change</th>
                  <th className="py-2 text-right font-medium">Expected Lift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
                {report.optimization.channels.map((c: any) => (
                  <tr key={c.channel}>
                    <td className="py-2 pr-4 font-medium text-slate-800 dark:text-slate-200">{c.label}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{fmtCurrency(c.initialBudget, currencySymbol)}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums font-medium text-blue-700 dark:text-blue-400">{fmtCurrency(c.optimizedBudget, currencySymbol)}</td>
                    <td className={`py-2 pr-4 text-right font-mono tabular-nums ${c.deltaBudget >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {c.deltaBudget >= 0 ? '+' : ''}{fmtCurrency(c.deltaBudget, currencySymbol)}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">{fmtCurrency(c.expectedSalesOptimized, currencySymbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionPanel>
      )}

      {/* Key Insights & Final Conclusion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionPanel title="Key Business Insights" subtitle="Dynamically generated from current model estimates">
          <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
            {(report.insights ?? []).map((item: string, i: number) => (
              <li key={i} className="leading-relaxed">{item}</li>
            ))}
          </ul>
        </SectionPanel>

        <SectionPanel title="Final Conclusion & Next Steps" subtitle="Summary recommendation for decision makers">
          <div className="flex items-start gap-3">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{report.conclusion}</p>
          </div>
        </SectionPanel>
      </div>
    </div>
  );
}
