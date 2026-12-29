import { useEffect, useState } from 'react';
import { api } from './services/api.ts';
import type { AppSettings, DatasetMetadata, PageKey } from './types.ts';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { Layout } from './components/Layout.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { DatasetsPage } from './pages/DatasetsPage.tsx';
import { PreprocessingPage } from './pages/PreprocessingPage.tsx';
import { EdaPage } from './pages/EdaPage.tsx';
import { BaseModelPage } from './pages/BaseModelPage.tsx';
import { HierarchicalModelPage } from './pages/HierarchicalModelPage.tsx';
import { ComparisonPage } from './pages/ComparisonPage.tsx';
import { ContributionPage } from './pages/ContributionPage.tsx';
import { BudgetAllocationPage } from './pages/BudgetAllocationPage.tsx';
import { AiAnalysisPage } from './pages/AiAnalysisPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

export default function App() {
  const [activePage, setActivePage] = useState<PageKey>('dashboard');
  const [activeDataset, setActiveDataset] = useState<DatasetMetadata | null>(null);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [dataVersion, setDataVersion] = useState(0);

  const bumpVersion = () => setDataVersion((v) => v + 1);

  useEffect(() => {
    const boot = async () => {
      try {
        const [settings, list] = await Promise.all([api.getSettings(), api.listDatasets()]);
        setCurrencySymbol(settings.currencySymbol || '$');
        const active = list.datasets.find((d) => d.id === list.activeId) ?? null;
        setActiveDataset(active);
      } catch {
        // page-level loaders handle display of errors
      }
    };
    void boot();
  }, [dataVersion]);

  const handleSettingsChanged = (s: AppSettings) => {
    setCurrencySymbol(s.currencySymbol || '$');
    bumpVersion();
  };

  return (
    <ThemeProvider>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        activeDataset={activeDataset}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            currencySymbol={currencySymbol}
            onNavigate={setActivePage}
            dataVersion={dataVersion}
          />
        )}
        {activePage === 'datasets' && (
          <DatasetsPage
            currencySymbol={currencySymbol}
            onDatasetChanged={(ds) => {
              setActiveDataset(ds);
              setDataVersion((v) => v + 1);
            }}
          />
        )}
        {activePage === 'preprocessing' && (
          <PreprocessingPage currencySymbol={currencySymbol} onDataUpdated={bumpVersion} />
        )}
        {activePage === 'eda' && <EdaPage currencySymbol={currencySymbol} />}
        {activePage === 'base-model' && (
          <BaseModelPage currencySymbol={currencySymbol} onModelTrained={bumpVersion} />
        )}
        {activePage === 'hierarchical-model' && (
          <HierarchicalModelPage currencySymbol={currencySymbol} onModelTrained={bumpVersion} />
        )}
        {activePage === 'comparison' && (
          <ComparisonPage currencySymbol={currencySymbol} onNavigate={setActivePage} />
        )}
        {activePage === 'contribution' && (
          <ContributionPage currencySymbol={currencySymbol} onNavigate={setActivePage} />
        )}
        {activePage === 'budget' && (
          <BudgetAllocationPage
            currencySymbol={currencySymbol}
            onOptimized={bumpVersion}
            onNavigate={setActivePage}
          />
        )}
        {activePage === 'ai-analysis' && (
          <AiAnalysisPage
            currencySymbol={currencySymbol}
            onNavigate={setActivePage}
            dataVersion={dataVersion}
          />
        )}
        {activePage === 'reports' && <ReportsPage currencySymbol={currencySymbol} />}
        {activePage === 'settings' && (
          <SettingsPage
            onSettingsChanged={handleSettingsChanged}
            onAnalysisReset={bumpVersion}
          />
        )}
      </Layout>
    </ThemeProvider>
  );
}
