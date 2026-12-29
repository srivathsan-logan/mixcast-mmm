import React from 'react';
import { AlertCircle, BarChart3, CheckCircle2, Info } from 'lucide-react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-slate-200 dark:border-slate-800">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">{title}</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-3xl">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  subtext,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'neutral' | 'positive' | 'accent' | 'warning';
}) {
  const valueClass =
    tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'accent'
      ? 'text-blue-700 dark:text-blue-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-900 dark:text-slate-50';

  return (
    <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between min-h-[104px] transition-colors">
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
      <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${valueClass}`}>
        {value}
      </div>
      {subtext && <span className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">{subtext}</span>}
    </div>
  );
}

export function SectionPanel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-5 transition-colors ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function LoadingGrid({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-4 h-[104px]">
            <div className="h-3 w-24 bg-slate-200 dark:bg-slate-700 rounded" />
            <div className="h-7 w-32 bg-slate-200 dark:bg-slate-700 rounded mt-3" />
            <div className="h-3 w-20 bg-slate-100 dark:bg-slate-800 rounded mt-2" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg h-80" />
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg h-80" />
      </div>
    </div>
  );
}

export function StatusBanner({
  type,
  message,
  onDismiss,
}: {
  type: 'error' | 'success' | 'info';
  message: string;
  onDismiss?: () => void;
}) {
  const styles =
    type === 'error'
      ? 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/50 dark:border-red-900/70 dark:text-red-200'
      : type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-900/70 dark:text-emerald-200'
      : 'bg-blue-50 border-blue-200 text-blue-900 dark:bg-blue-950/50 dark:border-blue-900/70 dark:text-blue-200';

  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`flex items-start gap-2.5 border rounded-lg px-4 py-3 text-sm ${styles}`} role="alert">
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">{message}</div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-xs font-medium underline underline-offset-2 shrink-0 hover:opacity-80 cursor-pointer"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-lg p-12 text-center flex flex-col items-center justify-center">
      <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mb-3">
        <BarChart3 className="w-5 h-5" />
      </div>
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md">{description}</p>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  loading,
  type = 'button',
  variant = 'primary',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const cls =
    variant === 'primary'
      ? 'bg-blue-600 text-white hover:bg-blue-700 dark:hover:bg-blue-500 border border-blue-600 dark:border-blue-500'
      : variant === 'danger'
      ? 'bg-white text-red-700 hover:bg-red-50 border border-red-200 dark:bg-red-950/30 dark:text-red-300 dark:border-red-900/70 dark:hover:bg-red-950/60'
      : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800';

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${cls}`}
    >
      {loading && (
        <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
      )}
      {children}
    </button>
  );
}
