import React, {useMemo} from 'react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {computePercentChange} from '../../utils/analytics';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';

export interface ExecutiveKpiDrilldownPatch {
  group?: string;
  statusGroup?: 'all' | 'active' | 'closed';
  slaOnly?: 'all' | 'breached';
  periodKey?: string;
  periodGranularity?: Granularity;
}

interface ExecutiveKpiSummaryProps {
  tickets: TicketRecord[];
  previousTickets?: TicketRecord[] | null;
  comparisonLabel?: string;
  comparisonSuffix?: string;
  scopeSummary: string;
  drillGroup?: string;
  drillPeriodKey?: string;
  drillGranularity?: Granularity;
  onDrillToExplorer: (patch: ExecutiveKpiDrilldownPatch) => void;
}

interface ThroughputSnapshot {
  total: number;
  resolvedCount: number;
  activeCount: number;
  clearancePct: number;
  slaPct: number;
  breachedCount: number;
  firstTimeFixPct: number;
  reopenedResolvedCount: number;
}

function summarizeThroughput(list: TicketRecord[]): ThroughputSnapshot {
  const total = list.length;
  const resolved = list.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
  const activeCount = total - resolved.length;
  const breachedCount = list.filter((t) => t.slaBreached).length;

  const clearancePct = total > 0 ? Number(((resolved.length / total) * 100).toFixed(1)) : 0;
  const slaPct =
    total > 0 ? Number((((total - breachedCount) / total) * 100).toFixed(1)) : 100;

  const reopenedResolvedCount = resolved.filter((t) => t.reopenedCount > 0).length;
  const firstTimeFixPct =
    resolved.length > 0
      ? Number((((resolved.length - reopenedResolvedCount) / resolved.length) * 100).toFixed(1))
      : 100;

  return {
    total,
    resolvedCount: resolved.length,
    activeCount,
    clearancePct,
    slaPct,
    breachedCount,
    firstTimeFixPct,
    reopenedResolvedCount,
  };
}

export const ExecutiveKpiSummary: React.FC<ExecutiveKpiSummaryProps> = ({
  tickets,
  previousTickets = null,
  comparisonLabel,
  comparisonSuffix = 'from previous',
  scopeSummary,
  drillGroup,
  drillPeriodKey,
  drillGranularity,
  onDrillToExplorer,
}) => {
  const summary = useMemo(() => {
    const current = summarizeThroughput(tickets);
    if (!previousTickets) {
      return {current, delta: null};
    }

    const prev = summarizeThroughput(previousTickets);
    return {
      current,
      delta: {
        totalPct: computePercentChange(current.total, prev.total),
        clearancePctDelta: computePercentChange(current.clearancePct, prev.clearancePct),
        slaPctDelta: computePercentChange(current.slaPct, prev.slaPct),
        ftfPctDelta:
          current.resolvedCount > 0 && prev.resolvedCount > 0
            ? computePercentChange(current.firstTimeFixPct, prev.firstTimeFixPct)
            : null,
      },
    };
  }, [tickets, previousTickets]);

  const {current, delta} = summary;

  return (
    <section
      aria-label="Executive KPI Summary"
      className="border-b border-slate-200 dark:border-slate-800 pb-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-5 border-b border-slate-200/80 dark:border-slate-800/80">
        <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
          Executive KPI Summary
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          {scopeSummary}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-y-8 lg:gap-y-0 pt-6">
        {/* 1. Organizational Throughput */}
        <button
          type="button"
          onClick={() =>
            onDrillToExplorer({
              group: drillGroup,
              periodKey: drillPeriodKey,
              periodGranularity: drillGranularity,
              statusGroup: 'all',
            })
          }
          className="text-left lg:pr-8 group cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Organizational Throughput
          </div>
          <div className="mt-2.5 text-4xl sm:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50 group-hover:text-[#0B2545] dark:group-hover:text-sky-300 transition-colors">
            {current.total}
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {current.resolvedCount} resolved · {current.activeCount} open
          </div>
          {delta && (
            <div className="mt-1 text-xs">
              <PercentChangeIndicator
                pct={delta.totalPct}
                sentiment="neutral"
                suffix={comparisonSuffix}
                fallbackText={comparisonLabel ? `vs ${comparisonLabel}` : undefined}
              />
            </div>
          )}
        </button>

        {/* 2. Resolution Clearance Efficiency */}
        <button
          type="button"
          onClick={() =>
            onDrillToExplorer({
              group: drillGroup,
              periodKey: drillPeriodKey,
              periodGranularity: drillGranularity,
              statusGroup: 'closed',
            })
          }
          className="text-left lg:px-8 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800/80 group cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Resolution Clearance Rate
          </div>
          <div className="mt-2.5 text-4xl sm:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50 group-hover:text-[#0B2545] dark:group-hover:text-sky-300 transition-colors">
            {current.clearancePct.toFixed(1)}%
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {current.resolvedCount} of {current.total} intake closed
          </div>
          {delta && (
            <div className="mt-1 text-xs">
              <PercentChangeIndicator
                pct={delta.clearancePctDelta}
                sentiment="higher_better"
                suffix={comparisonSuffix}
                fallbackText={comparisonLabel ? `vs ${comparisonLabel}` : undefined}
              />
            </div>
          )}
        </button>

        {/* 3. SLA Compliance Efficiency */}
        <button
          type="button"
          onClick={() =>
            onDrillToExplorer({
              group: drillGroup,
              periodKey: drillPeriodKey,
              periodGranularity: drillGranularity,
              slaOnly: 'breached',
            })
          }
          className="text-left lg:px-8 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800/80 group cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            SLA Compliance Efficiency
          </div>
          <div
            className={`mt-2.5 text-4xl sm:text-5xl font-display font-bold tracking-tight font-mono tabular-nums group-hover:underline ${
              current.slaPct >= 90
                ? 'text-emerald-700 dark:text-emerald-400'
                : current.slaPct >= 80
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-[#B91C1C] dark:text-red-400'
            }`}
          >
            {current.slaPct.toFixed(1)}%
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Target ≥90.0% · {current.breachedCount} breached
          </div>
          {delta && (
            <div className="mt-1 text-xs">
              <PercentChangeIndicator
                pct={delta.slaPctDelta}
                sentiment="higher_better"
                suffix={comparisonSuffix}
                fallbackText={comparisonLabel ? `vs ${comparisonLabel}` : undefined}
              />
            </div>
          )}
        </button>

        {/* 4. First-Time Resolution Efficiency */}
        <button
          type="button"
          onClick={() =>
            onDrillToExplorer({
              group: drillGroup,
              periodKey: drillPeriodKey,
              periodGranularity: drillGranularity,
              statusGroup: 'closed',
            })
          }
          className="text-left lg:pl-8 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800/80 group cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            First-Time Resolution
          </div>
          <div className="mt-2.5 text-4xl sm:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-50 group-hover:text-[#0B2545] dark:group-hover:text-sky-300 transition-colors">
            {current.resolvedCount > 0 ? `${current.firstTimeFixPct.toFixed(1)}%` : '—'}
          </div>
          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {current.reopenedResolvedCount} reopened after resolution
          </div>
          {delta && (
            <div className="mt-1 text-xs">
              <PercentChangeIndicator
                pct={delta.ftfPctDelta}
                sentiment="higher_better"
                suffix={comparisonSuffix}
                fallbackText={comparisonLabel ? `vs ${comparisonLabel}` : undefined}
              />
            </div>
          )}
        </button>
      </div>
    </section>
  );
};
