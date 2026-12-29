import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ChannelKey } from '../types.ts';
import { CHANNEL_COLORS, REGION_COLORS } from '../utils/format.ts';

export type ThemeMode = 'light' | 'dark';

export interface ChartTheme {
  grid: string;
  tick: string;
  tooltipStyle: React.CSSProperties;
  tooltipLabelStyle: React.CSSProperties;
  tooltipItemStyle: React.CSSProperties;
  legendStyle: React.CSSProperties;
  cursorColor: string;
  actualLine: string;
  salesPrimary: string;
  referenceLine: string;
  baselineBar: string;
  neutralBar: string;
  channelColors: Record<ChannelKey, string>;
  regionColors: string[];
}

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  chartTheme: ChartTheme;
}

const STORAGE_KEY = 'mixcast-theme';

const DARK_CHANNEL_COLORS: Record<ChannelKey, string> = {
  TV_Spend: '#60A5FA',
  Social_Media: '#38BDF8',
  Google_Ads: '#2DD4BF',
  Newspaper: '#94A3B8',
};

const DARK_REGION_COLORS = ['#60A5FA', '#38BDF8', '#2DD4BF', '#FBBF24', '#A78BFA', '#F87171'];

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore storage access issues
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    root.classList.toggle('dark', isDark);
    root.style.colorScheme = theme;
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage access issues
    }
  }, [theme]);

  const setTheme = (mode: ThemeMode) => setThemeState(mode);
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const isDark = theme === 'dark';

  const chartTheme = useMemo<ChartTheme>(
    () => ({
      grid: isDark ? '#1E293B' : '#E2E8F0',
      tick: isDark ? '#94A3B8' : '#64748B',
      tooltipStyle: isDark
        ? {
            backgroundColor: '#0F172A',
            borderColor: '#334155',
            borderRadius: 8,
            fontSize: 12,
            color: '#F1F5F9',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)',
          }
        : {
            backgroundColor: '#FFFFFF',
            borderColor: '#E2E8F0',
            borderRadius: 8,
            fontSize: 12,
            color: '#0F172A',
          },
      tooltipLabelStyle: {
        color: isDark ? '#E2E8F0' : '#0F172A',
        fontWeight: 600,
        marginBottom: 4,
      },
      tooltipItemStyle: {
        color: isDark ? '#CBD5E1' : '#334155',
      },
      legendStyle: {
        fontSize: 12,
        color: isDark ? '#CBD5E1' : '#334155',
      },
      cursorColor: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)',
      actualLine: isDark ? '#F1F5F9' : '#0B1628',
      salesPrimary: isDark ? '#60A5FA' : '#1E3A8A',
      referenceLine: isDark ? '#94A3B8' : '#0B1628',
      baselineBar: isDark ? '#475569' : '#CBD5E1',
      neutralBar: isDark ? '#64748B' : '#94A3B8',
      channelColors: isDark ? DARK_CHANNEL_COLORS : CHANNEL_COLORS,
      regionColors: isDark ? DARK_REGION_COLORS : REGION_COLORS,
    }),
    [isDark]
  );

  return (
    <ThemeContext.Provider value={{ theme, isDark, setTheme, toggleTheme, chartTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
