import React, {useMemo, useState} from 'react';
import {TrendingUp} from 'lucide-react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {computePercentChange} from '../../utils/analytics';
import {isTicketClosedStatus} from '../../utils/ticketStatus';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {KpiTrendModal, type KpiTrendRequest} from './KpiTrendModal';

export interface ExecutiveKpiDrilldownPatch {
  group?: string;
  statusGroup?: 'all' | 'active' | 'closed';
  slaOnly?: 'all' | 'breached';
  periodKey?: string;
  periodGranularity?: Granularity;
}

interface ExecutiveKpiSummaryProps {
  tickets: TicketRecord[];
  /** Full department-scoped history across all periods for comparative trend charts */
  trendTickets?: TicketRecord[];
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
  const resolved = list.filter((t) => isTicketClosedStatus(t.status));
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
  trendTickets,
  previousTickets = null,
  comparisonLabel,
  comparisonSuffix = 'from previous',
  scopeSummary,
  drillGroup,
  drillPeriodKey,
  drillGranularity,
  onDrillToExplorer,
}) => {
  const [trendRequest, setTrendRequest] = useState<KpiTrendRequest | null>(null);
  const effectiveGranularity: Granularity = drillGranularity ?? 'month';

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
      className="border-b border-md-outline-variant/60 pb-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-5 border-b border-md-outline-variant/50">
        <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
          Executive KPI Summary
        </h2>
        <span className="text-xs sm:text-sm text-md-on-surface-variant font-mono tabular-nums">
          {scopeSummary}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-y-8 lg:gap-y-0 pt-6">
        {/* 1. Organizational Throughput */}
        <button
          type="button"
          onClick={() =>
            setTrendRequest({
              metric: 'intake',
              title: 'Organizational Throughput',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  group: drillGroup,
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? drillGranularity,
                  statusGroup: 'all',
                }),
            })
          }
          className="text-left lg:pr-8 group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>Organizational Throughput</span>
            <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </div>
          <div className="mt-2.5 text-3xl sm:text-4xl xl:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
            {current.total}
          </div>
          <div className="mt-2.5 text-xs text-md-on-surface-variant font-mono tabular-nums">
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
            setTrendRequest({
              metric: 'clearancePct',
              title: 'Resolution Clearance Rate',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  group: drillGroup,
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? drillGranularity,
                  statusGroup: 'closed',
                }),
            })
          }
          className="text-left lg:px-8 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>Resolution Clearance Rate</span>
            <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </div>
          <div className="mt-2.5 text-3xl sm:text-4xl xl:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
            {current.clearancePct.toFixed(1)}%
          </div>
          <div className="mt-2.5 text-xs text-md-on-surface-variant font-mono tabular-nums">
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
            setTrendRequest({
              metric: 'slaCompliancePct',
              title: 'SLA Compliance Efficiency',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  group: drillGroup,
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? drillGranularity,
                  slaOnly: 'breached',
                }),
            })
          }
          className="text-left lg:px-8 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>SLA Compliance Efficiency</span>
            <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </div>
          <div
            className={`mt-2.5 text-3xl sm:text-4xl xl:text-5xl font-display font-bold tracking-tight font-mono tabular-nums group-hover:underline ${
              current.slaPct >= 90
                ? 'text-md-tertiary'
                : current.slaPct >= 80
                  ? 'text-md-warning'
                  : 'text-md-error'
            }`}
          >
            {current.slaPct.toFixed(1)}%
          </div>
          <div className="mt-2.5 text-xs text-md-on-surface-variant font-mono tabular-nums">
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
            setTrendRequest({
              metric: 'firstTimeFixPct',
              title: 'First-Time Resolution',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  group: drillGroup,
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? drillGranularity,
                  statusGroup: 'closed',
                }),
            })
          }
          className="text-left lg:pl-8 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>First-Time Resolution</span>
            <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
          </div>
          <div className="mt-2.5 text-3xl sm:text-4xl xl:text-5xl font-display font-bold tracking-tight font-mono tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
            {current.resolvedCount > 0 ? `${current.firstTimeFixPct.toFixed(1)}%` : '—'}
          </div>
          <div className="mt-2.5 text-xs text-md-on-surface-variant font-mono tabular-nums">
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

      <KpiTrendModal
        request={trendRequest}
        tickets={trendTickets ?? tickets}
        initialGranularity={effectiveGranularity}
        focusedPeriodKey={drillPeriodKey ?? null}
        scopeLabel={scopeSummary}
        onClose={() => setTrendRequest(null)}
      />
    </section>
  );
};
