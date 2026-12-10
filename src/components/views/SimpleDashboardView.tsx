import React, {useCallback, useMemo, useState} from 'react';
import type {Granularity, PeriodBucket, TicketPriority, TicketRecord} from '../../types/ticket';
import {
  buildTicketAgingByPriority,
  buildTicketsByAgentPriority,
  computePercentChange,
  findDefaultCurrentPeriodKey,
  formatHours,
  type TicketAgingBucketKey,
} from '../../utils/analytics';
import {DonutChart, type DonutSegment} from '../ui/DonutChart';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {PeriodNavigatorBar} from '../ui/PeriodNavigatorBar';
import {isTicketActiveStatus, isTicketClosedStatus} from '../../utils/ticketStatus';
import type {ExecutiveDrilldownPatch} from './ExecutiveDashboardView';
import {SimpleExecutiveInsights} from './SimpleExecutiveInsights';

interface SimpleDashboardViewProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  activeScopeLabel: string;
  onChangeGranularity: (g: Granularity) => void;
  selectedPeriodKey: string | null;
  onSelectPeriodKey: (key: string) => void;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
}

const PRIORITY_SERIES: Array<{
  key: 'urgent' | 'high' | 'medium' | 'low';
  label: TicketPriority;
  barClass: string;
  swatchClass: string;
  strokeClass: string;
  textClass: string;
}> = [
  {
    key: 'urgent',
    label: 'Urgent',
    barClass: 'bg-md-error text-md-on-error hover:brightness-110',
    swatchClass: 'bg-md-error',
    strokeClass: 'stroke-md-error',
    textClass: 'text-md-error',
  },
  {
    key: 'high',
    label: 'High',
    barClass: 'bg-md-warning text-white dark:text-md-bg hover:brightness-110',
    swatchClass: 'bg-md-warning',
    strokeClass: 'stroke-md-warning',
    textClass: 'text-md-warning',
  },
  {
    key: 'medium',
    label: 'Medium',
    barClass: 'bg-md-primary text-md-on-primary hover:brightness-110',
    swatchClass: 'bg-md-primary',
    strokeClass: 'stroke-md-primary',
    textClass: 'text-md-primary',
  },
  {
    key: 'low',
    label: 'Low',
    barClass: 'bg-md-outline text-white dark:text-md-bg hover:brightness-110',
    swatchClass: 'bg-md-outline',
    strokeClass: 'stroke-md-outline',
    textClass: 'text-md-on-surface-variant',
  },
];

const AGING_BUCKETS: Array<{
  key: TicketAgingBucketKey;
  label: string;
  sublabel: string;
  barClass: string;
  segmentTextClass: string;
  swatchClass: string;
  strokeClass: string;
  countClass: string;
}> = [
  {
    key: '0_24h',
    label: '0–24h',
    sublabel: 'Fresh',
    barClass: 'bg-md-primary hover:brightness-110',
    segmentTextClass: 'text-md-on-primary',
    swatchClass: 'bg-md-primary',
    strokeClass: 'stroke-md-primary',
    countClass: 'text-md-primary',
  },
  {
    key: '24_48h',
    label: '24–48h',
    sublabel: 'Watch',
    barClass: 'bg-md-secondary-container hover:brightness-95',
    segmentTextClass: 'text-md-on-secondary-container',
    swatchClass: 'bg-md-secondary-container',
    strokeClass: 'stroke-md-secondary-container',
    countClass: 'text-md-on-surface',
  },
  {
    key: '48h_7d',
    label: '48h–7d',
    sublabel: 'Aging',
    barClass: 'bg-md-warning hover:brightness-110',
    segmentTextClass: 'text-white dark:text-md-bg',
    swatchClass: 'bg-md-warning',
    strokeClass: 'stroke-md-warning',
    countClass: 'text-md-warning',
  },
  {
    key: 'over_7d',
    label: '>7d',
    sublabel: 'Critical',
    barClass: 'bg-md-error hover:brightness-110',
    segmentTextClass: 'text-md-on-error',
    swatchClass: 'bg-md-error',
    strokeClass: 'stroke-md-error',
    countClass: 'text-md-error',
  },
];

function priorityLabelClass(priority: TicketPriority): string {
  switch (priority) {
    case 'Urgent':
      return 'text-md-error';
    case 'High':
      return 'text-md-warning';
    case 'Medium':
      return 'text-md-primary';
    case 'Low':
      return 'text-md-on-surface-variant';
  }
}

function summarizeOpenClosed(list: TicketRecord[]) {
  const total = list.length;
  const openTickets = list.filter((t) => isTicketActiveStatus(t.status));
  const closedTickets = list.filter((t) => isTicketClosedStatus(t.status));
  const openCount = openTickets.length;
  const closedCount = closedTickets.length;
  const openPct = total > 0 ? Number(((openCount / total) * 100).toFixed(1)) : 0;
  const closedPct = total > 0 ? Number(((closedCount / total) * 100).toFixed(1)) : 0;
  const openUrgentHigh = openTickets.filter(
    (t) => t.priority === 'Urgent' || t.priority === 'High'
  ).length;
  const breachedCount = list.filter((t) => t.slaBreached).length;
  const slaPct = total > 0 ? Number((((total - breachedCount) / total) * 100).toFixed(1)) : 100;

  return {
    total,
    openCount,
    closedCount,
    openPct,
    closedPct,
    openUrgentHigh,
    breachedCount,
    slaPct,
  };
}

export const SimpleDashboardView: React.FC<SimpleDashboardViewProps> = ({
  tickets,
  buckets,
  granularity,
  activeScopeLabel,
  onChangeGranularity,
  selectedPeriodKey,
  onSelectPeriodKey,
  onDrillToExplorer,
}) => {
  const [scopeMode, setScopeMode] = useState<'period' | 'all'>('period');
  const [comparePreviousPeriod, setComparePreviousPeriod] = useState<boolean>(true);
  const [agentScope, setAgentScope] = useState<'all' | 'open'>('all');

  const defaultCurrentKey = useMemo(
    () => findDefaultCurrentPeriodKey(buckets, granularity),
    [buckets, granularity]
  );

  const activeBucket = useMemo(() => {
    if (buckets.length === 0) return null;
    if (selectedPeriodKey) {
      const matched = buckets.find((b) => b.key === selectedPeriodKey);
      if (matched) return matched;
    }
    if (defaultCurrentKey) {
      const current = buckets.find((b) => b.key === defaultCurrentKey);
      if (current) return current;
    }
    return buckets[buckets.length - 1];
  }, [buckets, selectedPeriodKey, defaultCurrentKey]);

  const activeBucketIdx = useMemo(
    () => (activeBucket ? buckets.findIndex((b) => b.key === activeBucket.key) : -1),
    [buckets, activeBucket]
  );

  const previousBucket = useMemo(() => {
    if (activeBucketIdx <= 0) return null;
    return buckets[activeBucketIdx - 1];
  }, [buckets, activeBucketIdx]);

  const timeScopedTickets = useMemo(() => {
    if (scopeMode === 'period' && activeBucket) {
      return activeBucket.tickets;
    }
    return tickets;
  }, [scopeMode, activeBucket, tickets]);

  const drillPeriodKey = scopeMode === 'period' && activeBucket ? activeBucket.key : undefined;
  const drillGranularity = scopeMode === 'period' ? granularity : undefined;
  const activeTimeLabel =
    scopeMode === 'period' && activeBucket
      ? activeBucket.label
      : `All History (${buckets.length} ${granularity}s)`;

  const kpis = useMemo(() => summarizeOpenClosed(timeScopedTickets), [timeScopedTickets]);

  const prevKpis = useMemo(() => {
    if (!comparePreviousPeriod || scopeMode !== 'period' || !previousBucket) return null;
    return summarizeOpenClosed(previousBucket.tickets);
  }, [comparePreviousPeriod, scopeMode, previousBucket]);

  const totalDeltaPct = prevKpis ? computePercentChange(kpis.total, prevKpis.total) : null;
  const openDeltaPct = prevKpis ? computePercentChange(kpis.openCount, prevKpis.openCount) : null;
  const closedDeltaPct = prevKpis ? computePercentChange(kpis.closedCount, prevKpis.closedCount) : null;
  const breachedDeltaPct = prevKpis
    ? computePercentChange(kpis.breachedCount, prevKpis.breachedCount)
    : null;
  const comparisonSuffix = previousBucket ? `vs ${previousBucket.label}` : 'from previous';

  const agentRows = useMemo(
    () => buildTicketsByAgentPriority(timeScopedTickets, agentScope),
    [timeScopedTickets, agentScope]
  );
  const maxAgentTotal = useMemo(
    () => Math.max(1, ...agentRows.map((r) => r.total)),
    [agentRows]
  );

  const agentPriorityTotals = useMemo(
    () =>
      agentRows.reduce(
        (acc, r) => {
          acc.urgent += r.urgent;
          acc.high += r.high;
          acc.medium += r.medium;
          acc.low += r.low;
          return acc;
        },
        {urgent: 0, high: 0, medium: 0, low: 0}
      ),
    [agentRows]
  );

  const priorityAging = useMemo(
    () => buildTicketAgingByPriority(timeScopedTickets),
    [timeScopedTickets]
  );

  const priorityDonutSegments = useMemo<DonutSegment[]>(
    () =>
      PRIORITY_SERIES.map((series) => ({
        key: series.label,
        label: series.label,
        value: agentPriorityTotals[series.key],
        strokeClass: series.strokeClass,
        swatchClass: series.swatchClass,
        valueClass: series.textClass,
      })),
    [agentPriorityTotals]
  );

  const agentPriorityScopeTotal =
    agentPriorityTotals.urgent +
    agentPriorityTotals.high +
    agentPriorityTotals.medium +
    agentPriorityTotals.low;

  const agingDonutSegments = useMemo<DonutSegment[]>(
    () =>
      AGING_BUCKETS.map((bucket) => ({
        key: bucket.key,
        label: bucket.label,
        sublabel: bucket.sublabel,
        value: priorityAging.columnTotals[bucket.key],
        strokeClass: bucket.strokeClass,
        swatchClass: bucket.swatchClass,
        valueClass: bucket.countClass,
      })),
    [priorityAging]
  );

  const drillWithTime = useCallback(
    (patch: ExecutiveDrilldownPatch): ExecutiveDrilldownPatch => ({
      ...patch,
      ...(drillPeriodKey ? {periodKey: drillPeriodKey, periodGranularity: drillGranularity} : {}),
    }),
    [drillPeriodKey, drillGranularity]
  );

  return (
    <div className="space-y-6">
      {/* Shared Time Filter & Period Navigation Bar */}
      <PeriodNavigatorBar
        granularity={granularity}
        onChangeGranularity={onChangeGranularity}
        buckets={buckets}
        activeBucket={activeBucket}
        previousBucket={previousBucket}
        defaultCurrentKey={defaultCurrentKey}
        onSelectPeriodKey={onSelectPeriodKey}
        scopeMode={scopeMode}
        onChangeScopeMode={setScopeMode}
        compareTrends={comparePreviousPeriod}
        onToggleCompareTrends={() => setComparePreviousPeriod((prev) => !prev)}
      />

      {timeScopedTickets.length === 0 ? (
        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-10 text-center space-y-2">
          <h2 className="text-base font-display font-semibold text-md-on-surface">
            No tickets in {activeTimeLabel}
          </h2>
          <p className="text-xs text-md-on-surface-variant">
            Select another period or switch to All History to view open vs closed totals, agent workload by priority, and priority aging.
          </p>
        </div>
      ) : (
        <>
          {/* 1. Simplified KPI Summary: Open vs Closed Tickets */}
          <section
            aria-label="Simplified KPI Summary"
            className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-md-outline-variant/50">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                  KPI Summary
                </h2>
                <span className="text-xs sm:text-sm text-md-on-surface-variant">
                  {activeTimeLabel} · {activeScopeLabel}
                </span>
              </div>
              <span className="text-xs sm:text-sm font-sans tabular-nums text-md-on-surface-variant">
                On Time: {kpis.slaPct.toFixed(1)}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <button
                type="button"
                onClick={() => onDrillToExplorer(drillWithTime({statusGroup: 'all'}))}
                className="text-left group cursor-pointer"
              >
                <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">
                  Total Tickets
                </div>
                <div className="mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
                  {kpis.total}
                </div>
                {prevKpis && (
                  <div className="mt-1.5 text-xs">
                    <PercentChangeIndicator
                      pct={totalDeltaPct}
                      sentiment="neutral"
                      suffix={comparisonSuffix}
                      fallbackText={`Prev: ${prevKpis.total}`}
                    />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onDrillToExplorer(drillWithTime({statusGroup: 'active'}))}
                className="text-left lg:pl-6 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
              >
                <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">
                  Open Tickets
                </div>
                <div className="mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-display font-bold tracking-tight tabular-nums text-md-warning group-hover:underline">
                  {kpis.openCount}
                </div>
                <div className="mt-1.5 text-xs sm:text-sm text-md-on-surface-variant tabular-nums">
                  {kpis.openUrgentHigh} Urgent/High
                </div>
                {prevKpis && (
                  <div className="mt-1 text-xs">
                    <PercentChangeIndicator
                      pct={openDeltaPct}
                      sentiment="lower_better"
                      suffix={comparisonSuffix}
                      fallbackText={`Prev: ${prevKpis.openCount}`}
                    />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onDrillToExplorer(drillWithTime({statusGroup: 'closed'}))}
                className="text-left lg:pl-6 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
              >
                <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">
                  Closed Tickets
                </div>
                <div className="mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-display font-bold tracking-tight tabular-nums text-md-tertiary group-hover:underline">
                  {kpis.closedCount}
                </div>
                {prevKpis && (
                  <div className="mt-1.5 text-xs">
                    <PercentChangeIndicator
                      pct={closedDeltaPct}
                      sentiment="higher_better"
                      suffix={comparisonSuffix}
                      fallbackText={`Prev: ${prevKpis.closedCount}`}
                    />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onDrillToExplorer(drillWithTime({slaOnly: 'breached'}))}
                className="text-left lg:pl-6 lg:border-l lg:border-md-outline-variant/60 group cursor-pointer"
              >
                <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">
                  Open vs Closed
                </div>
                <div className="mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface">
                  {kpis.openPct}%{' '}
                  <span className="text-base sm:text-lg font-normal text-md-outline">/</span>{' '}
                  {kpis.closedPct}%
                </div>
                <div className="mt-1.5 text-xs sm:text-sm text-md-on-surface-variant tabular-nums">
                  {kpis.breachedCount} overdue
                </div>
                {prevKpis && (
                  <div className="mt-1 text-xs">
                    <PercentChangeIndicator
                      pct={breachedDeltaPct}
                      sentiment="lower_better"
                      suffix={`overdue ${comparisonSuffix}`}
                      fallbackText={`Prev overdue: ${prevKpis.breachedCount}`}
                    />
                  </div>
                )}
              </button>
            </div>

            {/* Clean Open vs Closed Proportion Bar (Hover for exact breakdown) */}
            <div className="pt-1">
              <div
                className="w-full h-3 rounded-full overflow-hidden bg-md-surface-container flex"
                role="img"
                aria-label={`Open tickets: ${kpis.openCount} (${kpis.openPct}%), Closed tickets: ${kpis.closedCount} (${kpis.closedPct}%)`}
              >
                {kpis.openCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onDrillToExplorer(drillWithTime({statusGroup: 'active'}))}
                    style={{width: `${kpis.openPct}%`}}
                    title={`Open: ${kpis.openCount} (${kpis.openPct}%)`}
                    className="h-full bg-md-warning hover:brightness-95 transition-all cursor-pointer"
                  />
                )}
                {kpis.closedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onDrillToExplorer(drillWithTime({statusGroup: 'closed'}))}
                    style={{width: `${kpis.closedPct}%`}}
                    title={`Closed: ${kpis.closedCount} (${kpis.closedPct}%)`}
                    className="h-full bg-md-tertiary hover:brightness-95 transition-all cursor-pointer"
                  />
                )}
              </div>
            </div>
          </section>

          {/* 2. Executive Insights for Selected Group & Timeframe */}
          <SimpleExecutiveInsights
            tickets={timeScopedTickets}
            previousTickets={
              comparePreviousPeriod && scopeMode === 'period' && previousBucket
                ? previousBucket.tickets
                : null
            }
            previousLabel={previousBucket ? previousBucket.label : null}
            kpis={kpis}
            prevKpis={prevKpis}
            agentRows={agentRows}
            priorityAging={priorityAging}
            onDrillToExplorer={onDrillToExplorer}
            drillWithTime={drillWithTime}
          />

          {/* 3 & 4. Tickets by Agents + Ticket Aging by Priority (Unified Side-by-Side Row) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            {/* Tickets by Agents (Priority Donut + Stacked Bar Chart by Priority) */}
            <section
              aria-label="Tickets by Agents by Priority"
              className="xl:col-span-6 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 flex flex-col space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                  Tickets by Agents
                </h2>

                <div
                  role="group"
                  aria-label="Filter agent chart ticket status"
                  className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setAgentScope('all')}
                    className={`px-3 py-1 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      agentScope === 'all'
                        ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                        : 'text-md-on-surface-variant hover:text-md-on-surface'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgentScope('open')}
                    className={`px-3 py-1 text-xs sm:text-sm font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      agentScope === 'open'
                        ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                        : 'text-md-on-surface-variant hover:text-md-on-surface'
                    }`}
                  >
                    Open
                  </button>
                </div>
              </div>

              {/* Priority Mix Donut (Hover slice or label for exact count & %) */}
              <div className="py-3 border-y border-md-outline-variant/50">
                <DonutChart
                  segments={priorityDonutSegments}
                  centerValue={agentPriorityScopeTotal}
                  centerLabel={agentScope === 'open' ? 'Open' : 'Tickets'}
                  size={136}
                  strokeWidth={20}
                  showZeroInLegend
                  layout="compact"
                  legendMode="compact"
                  ariaLabel={`Tickets by priority across ${agentPriorityScopeTotal} ${
                    agentScope === 'open' ? 'open ' : ''
                  }tickets`}
                  onSelectSegment={(seg) =>
                    onDrillToExplorer(
                      drillWithTime({
                        priority: seg.key,
                        statusGroup: agentScope === 'open' ? 'active' : 'all',
                      })
                    )
                  }
                />
              </div>

              {agentRows.length === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-md-on-surface-variant">
                  No {agentScope === 'open' ? 'open ' : ''}tickets assigned to agents in {activeTimeLabel}.
                </div>
              ) : (
                <div className="space-y-2 flex-1">
                  {agentRows.map((row) => {
                    const rowTooltip = `${row.agent} (${row.group}) — ${row.total} total (${row.openCount} open): ${row.urgent} Urgent, ${row.high} High, ${row.medium} Medium, ${row.low} Low`;
                    return (
                      <div
                        key={row.agent}
                        title={rowTooltip}
                        className="grid grid-cols-12 items-center gap-3 py-1.5 rounded-xl hover:bg-md-surface-low px-2.5 -mx-2.5 transition-colors"
                      >
                        <div className="col-span-4 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              onDrillToExplorer(
                                drillWithTime({
                                  agent: row.agent,
                                  statusGroup: agentScope === 'open' ? 'active' : 'all',
                                })
                              )
                            }
                            className="text-left block max-w-full cursor-pointer group"
                          >
                            <div className="text-xs sm:text-sm font-semibold text-md-on-surface truncate group-hover:text-md-primary">
                              {row.agent}
                            </div>
                          </button>
                        </div>

                        <div className="col-span-7">
                          <div
                            className="w-full h-5 sm:h-6 bg-md-surface-container rounded-full overflow-hidden flex"
                            role="img"
                            aria-label={`${row.agent}: ${row.urgent} Urgent, ${row.high} High, ${row.medium} Medium, ${row.low} Low`}
                          >
                            {PRIORITY_SERIES.map((series) => {
                              const count = row[series.key];
                              if (count <= 0) return null;
                              const widthPct = (count / maxAgentTotal) * 100;
                              return (
                                <button
                                  key={series.key}
                                  type="button"
                                  onClick={() =>
                                    onDrillToExplorer(
                                      drillWithTime({
                                        agent: row.agent,
                                        priority: series.label,
                                        statusGroup: agentScope === 'open' ? 'active' : 'all',
                                      })
                                    )
                                  }
                                  style={{width: `${widthPct}%`}}
                                  title={`${row.agent} · ${series.label}: ${count} ticket${count === 1 ? '' : 's'}`}
                                  className={`h-full transition-colors flex items-center justify-center text-[11px] sm:text-xs tabular-nums font-semibold cursor-pointer ${series.barClass}`}
                                >
                                  {widthPct >= 10 ? count : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="col-span-1 text-right tabular-nums text-xs sm:text-sm font-semibold text-md-on-surface">
                          {row.total}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. Ticket Aging by Priority (Clean Age-Band Summary + Visual Priority Bars) */}
            <section
              aria-label="Ticket Aging by Priority"
              className="xl:col-span-6 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 flex flex-col space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                  Ticket Aging by Priority
                </h2>
              </div>

              {/* Active Queue Age Breakdown Donut (Hover slice or label for exact count & %) */}
              <div className="py-3 border-y border-md-outline-variant/50">
                <DonutChart
                  segments={agingDonutSegments}
                  centerValue={priorityAging.totalOpen}
                  centerLabel="Open"
                  size={136}
                  strokeWidth={20}
                  showZeroInLegend
                  layout="compact"
                  legendMode="compact"
                  ariaLabel={`Active queue age distribution across ${priorityAging.totalOpen} open tickets`}
                  onSelectSegment={(seg) =>
                    onDrillToExplorer(
                      drillWithTime({
                        agingBucket: seg.key as TicketAgingBucketKey,
                        statusGroup: 'active',
                      })
                    )
                  }
                />
              </div>

              {priorityAging.totalOpen === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-md-on-surface-variant flex-1 flex items-center justify-center">
                  No open or waiting tickets exist in {activeTimeLabel}.
                </div>
              ) : (
                <div className="space-y-4 flex-1">
                  {priorityAging.rows.map((row) => {
                    const avgAgeText =
                      row.avgAgeHours >= 48
                        ? `${(row.avgAgeHours / 24).toFixed(1)}d`
                        : formatHours(row.avgAgeHours);
                    const maxAgeText =
                      row.oldestAgeHours >= 48
                        ? `${(row.oldestAgeHours / 24).toFixed(1)}d`
                        : formatHours(row.oldestAgeHours);
                    const rowTooltip =
                      row.totalOpen > 0
                        ? `${row.priority}: ${row.totalOpen} open (${row.over48hCount} >48h · avg ${avgAgeText} · max ${maxAgeText})`
                        : `No open ${row.priority.toLowerCase()} tickets`;

                    return (
                      <div
                        key={row.priority}
                        title={rowTooltip}
                        className="space-y-1.5 rounded-2xl px-2.5 py-2 -mx-2.5 transition-colors hover:bg-md-surface-low"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <button
                            type="button"
                            disabled={row.totalOpen === 0}
                            onClick={() =>
                              onDrillToExplorer(
                                drillWithTime({
                                  priority: row.priority,
                                  statusGroup: 'active',
                                })
                              )
                            }
                            className={`text-sm sm:text-base font-semibold ${priorityLabelClass(
                              row.priority
                            )} disabled:opacity-50 cursor-pointer hover:underline whitespace-nowrap`}
                          >
                            {row.priority}
                          </button>

                          <span
                            className={`text-sm sm:text-base font-semibold tabular-nums ${
                              row.totalOpen > 0 ? 'text-md-on-surface' : 'text-md-outline'
                            }`}
                          >
                            {row.totalOpen}
                          </span>
                        </div>

                        {row.totalOpen === 0 ? (
                          <div className="w-full h-7 rounded-full bg-md-surface-container" />
                        ) : (
                          <div
                            className="w-full h-7 bg-md-surface-container rounded-full overflow-hidden flex gap-px"
                            role="img"
                            aria-label={`${row.priority} aging: ${row.buckets['0_24h']} under 24h, ${row.buckets['24_48h']} 24–48h, ${row.buckets['48h_7d']} 48h–7d, ${row.buckets.over_7d} over 7d`}
                          >
                            {AGING_BUCKETS.map((bucket) => {
                              const count = row.buckets[bucket.key];
                              if (count <= 0) return null;
                              const pct = (count / row.totalOpen) * 100;
                              return (
                                <button
                                  key={bucket.key}
                                  type="button"
                                  onClick={() =>
                                    onDrillToExplorer(
                                      drillWithTime({
                                        priority: row.priority,
                                        agingBucket: bucket.key,
                                        statusGroup: 'active',
                                      })
                                    )
                                  }
                                  style={{width: `${pct}%`}}
                                  title={`${row.priority} · ${bucket.label}: ${count} open (${Math.round(pct)}%)`}
                                  className={`h-full transition-colors flex items-center justify-center text-xs tabular-nums font-semibold cursor-pointer ${bucket.barClass} ${bucket.segmentTextClass}`}
                                >
                                  {pct >= 9 ? count : null}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
