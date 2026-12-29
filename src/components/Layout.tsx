import React, { useState } from 'react';
import {
  BarChart2,
  BrainCircuit,
  Database,
  FileText,
  GitCompare,
  Layers,
  LayoutDashboard,
  LineChart,
  Menu,
  Moon,
  PieChart,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DatasetMetadata, PageKey } from '../types.ts';
import { useTheme } from '../context/ThemeContext.tsx';

interface NavItem {
  key: PageKey;
  label: string;
  group: 'Overview' | 'Data' | 'Modeling' | 'Decision';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
  { key: 'datasets', label: 'Dataset Management', group: 'Data', icon: Database },
  { key: 'preprocessing', label: 'Data Preprocessing', group: 'Data', icon: Sliders },
  { key: 'eda', label: 'Exploratory Analysis', group: 'Data', icon: BarChart2 },
  { key: 'base-model', label: 'Base Model (OLS)', group: 'Modeling', icon: LineChart },
  { key: 'hierarchical-model', label: 'Hierarchical Model', group: 'Modeling', icon: Layers },
  { key: 'comparison', label: 'Model Comparison', group: 'Modeling', icon: GitCompare },
  { key: 'contribution', label: 'Marketing Contribution', group: 'Decision', icon: PieChart },
  { key: 'budget', label: 'Budget Allocation', group: 'Decision', icon: TrendingUp },
  { key: 'ai-analysis', label: 'AI Analysis', group: 'Decision', icon: BrainCircuit },
  { key: 'reports', label: 'Reports and Insights', group: 'Decision', icon: FileText },
  { key: 'settings', label: 'Settings', group: 'Decision', icon: Settings },
];

const NAV_GROUPS: Array<NavItem['group']> = ['Overview', 'Data', 'Modeling', 'Decision'];

export function Layout({
  activePage,
  onNavigate,
  activeDataset,
  children,
}: {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  activeDataset: DatasetMetadata | null;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, setTheme } = useTheme();

  const currentItem = NAV_ITEMS.find((i) => i.key === activePage) ?? NAV_ITEMS[0];

  const handleNav = (key: PageKey) => {
    onNavigate(key);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1628] dark:bg-[#050A14] dark:border-r dark:border-slate-800/80 text-slate-200 select-none transition-colors">
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <button
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-7 h-7 rounded-md bg-blue-600 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-semibold text-base tracking-tight text-white whitespace-nowrap">
            MixCast MMM
          </span>
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 clean-scroll" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group}>
            <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400 tracking-wide">
              {group}
            </div>
            <ul className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const active = item.key === activePage;
                return (
                  <li key={item.key}>
                    <button
                      onClick={() => handleNav(item.key)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#1D3354] dark:bg-blue-600/20 dark:text-blue-200 dark:ring-1 dark:ring-blue-500/30 text-white'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Active Dataset Summary Footer */}
      {activeDataset && (
        <div className="p-4 border-t border-white/10 text-xs text-slate-400 shrink-0">
          <div className="font-medium text-slate-200 truncate" title={activeDataset.name}>
            {activeDataset.name}
          </div>
          <div className="mt-1 tabular-nums">
            {activeDataset.rowCount.toLocaleString()} rows · {activeDataset.regions.length} regions
          </div>
          <div className="mt-0.5 tabular-nums truncate">
            {activeDataset.dateStart} to {activeDataset.dateEnd}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] dark:bg-[#070D19] transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 dark:bg-black/70"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-64 max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (strictly clean single row) */}
        <header className="h-16 bg-white dark:bg-[#0B1628] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0 transition-colors">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">MixCast MMM</span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{currentItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* Day / Night Mode Switcher */}
            <div
              className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80"
              role="group"
              aria-label="Display theme"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                title="Switch to Day Mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  theme === 'light'
                    ? 'bg-white text-amber-600 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Day</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                title="Switch to Night Mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  theme === 'dark'
                    ? 'bg-slate-800 text-blue-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Night</span>
              </button>
            </div>

            {activePage !== 'budget' && (
              <button
                onClick={() => handleNav('budget')}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Optimize Budget
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
