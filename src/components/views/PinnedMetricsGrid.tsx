import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Pin,
  PinOff,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  formatHours,
  mean,
  percentile,
} from '../../utils/analytics';

export type MetricWidgetId =
  | 'ticket_volume'
  | 'median_resolution'
  | 'sla_compliance'
  | 'sla_breach_count'
  | 'active_backlog'
  | 'first_response_time'
  | 'top_incident_categories'
  | 'top_all_categories'
  | 'urgent_high_share'
  | 'reopened_tickets'
  | 'top_intake_channel'
  | 'unassigned_aging';

interface MetricDefinition {
  id: MetricWidgetId;
  title: string;
  description: string;
  group: 'Throughput' | 'SLA & Speed' | 'Categories & Quality';
}

export const METRIC_CATALOG: MetricDefinition[] = [
  {
    id: 'ticket_volume',
    title: 'Ticket Volume & Clearance',
    description: 'Total tickets, resolution clearance rate, and average intake per period.',
    group: 'Throughput',
  },
  {
    id: 'median_resolution',
    title: 'Median Resolution Time (P50)',
    description: 'Median and P90 resolution duration alongside first response speed.',
    group: 'SLA & Speed',
  },
  {
    id: 'sla_compliance',
    title: 'Overall SLA Compliance',
    description: 'Percentage of tickets meeting SLA targets vs total breach count.',
    group: 'SLA & Speed',
  },
  {
    id: 'sla_breach_count',
    title: 'SLA Breach Count',
    description: 'Total SLA breaches with high-severity breakdown and instant ticket drill-down.',
    group: 'SLA & Speed',
  },
  {
    id: 'active_backlog',
    title: 'Active Backlog & Reopens',
    description: 'Currently open or pending tickets, >48h aging count, and reopen rate.',
    group: 'Throughput',
  },
  {
    id: 'first_response_time',
    title: 'First Response Speed',
    description: 'P50 and P90 initial response latency across all channels.',
    group: 'SLA & Speed',
  },
  {
    id: 'top_incident_categories',
    title: 'Top Incident Categories',
    description: 'Highest-volume Incident categories with counts and SLA rates.',
    group: 'Categories & Quality',
  },
  {
    id: 'top_all_categories',
    title: 'Top Ticket Categories',
    description: 'Top 3 overall categories across Incidents and Service Requests.',
    group: 'Categories & Quality',
  },
  {
    id: 'urgent_high_share',
    title: 'Urgent & High Severity Queue',
    description: 'Share of Urgent/High priority tickets and unresolved high-priority count.',
    group: 'Throughput',
  },
  {
    id: 'reopened_tickets',
    title: 'Reopened Ticket Rate',
    description: 'Count and percentage of tickets reopened after initial resolution.',
    group: 'Categories & Quality',
  },
  {
    id: 'top_intake_channel',
    title: 'Primary Intake Channel',
    description: 'Most active Freshservice submission source and percentage share.',
    group: 'Throughput',
  },
  {
    id: 'unassigned_aging',
    title: 'Triage & Aging >48h Risk',
    description: 'Unassigned tickets and open backlog items older than 48 hours.',
    group: 'Categories & Quality',
  },
];

const DEFAULT_PINNED_METRICS: MetricWidgetId[] = [
  'ticket_volume',
  'median_resolution',
  'sla_compliance',
  'active_backlog',
];

const STORAGE_KEY = 'freshops_pinned_metrics_v1';

function loadSavedMetrics(): MetricWidgetId[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PINNED_METRICS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PINNED_METRICS;
    const validIds = new Set(METRIC_CATALOG.map((m) => m.id));
    const filtered = parsed.filter(
      (id): id is MetricWidgetId => typeof id === 'string' && validIds.has(id as MetricWidgetId)
    );
    return filtered.length > 0 ? filtered : DEFAULT_PINNED_METRICS;
  } catch {
    return DEFAULT_PINNED_METRICS;
  }
}

interface PinnedMetricsGridProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  onDrillToExplorer: (filters: {
    periodKey?: string;
    category?: string;
    priority?: string;
    slaOnly?: 'all' | 'breached';
  }) => void;
}

export const PinnedMetricsGrid: React.FC<PinnedMetricsGridProps> = ({
  tickets,
  buckets,
  granularity,
  onDrillToExplorer,
}) => {
  const [pinnedIds, setPinnedIds] = useState<MetricWidgetId[]>(loadSavedMetrics);
  const [isCustomizing, setIsCustomizing] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedIds]);

  const computed = useMemo(() => {
    const total = tickets.length;
    const resolved = tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
    const open = tickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const resHrs = resolved.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
    const frMins = tickets
      .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
      .filter((m): m is number => m !== null);

    const breachedTickets = tickets.filter((t) => t.slaBreached);
    const breachedHighUrgent = breachedTickets.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    ).length;
    const reopenedTickets = tickets.filter((t) => t.reopenedCount > 0);
    const nowMs = Date.now();
    const agingOver48h = open.filter((t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000);
    const unassignedOpen = open.filter((t) => t.agent === 'Unassigned');

    const incidentTickets = tickets.filter((t) => t.type === 'Incident');
    const topIncidentCategories = buildCategoryBreakdowns(incidentTickets).slice(0, 3);
    const topAllCategories = buildCategoryBreakdowns(tickets).slice(0, 3);

    const urgentHigh = tickets.filter((t) => t.priority === 'Urgent' || t.priority === 'High');
    const openUrgentHigh = urgentHigh.filter((t) => t.status === 'Open' || t.status === 'Pending');

    const sourceMap = new Map<string, number>();
    for (const t of tickets) {
      sourceMap.set(t.source, (sourceMap.get(t.source) || 0) + 1);
    }
    const sortedSources = Array.from(sourceMap.entries()).sort((a, b) => b[1] - a[1]);
    const topSource = sortedSources[0] || ['Portal', 0];
    const secondSource = sortedSources[1] || null;

    return {
      total,
      resolvedCount: resolved.length,
      clearancePct: total > 0 ? ((resolved.length / total) * 100).toFixed(1) : '0.0',
      openCount: open.length,
      agingOver48hCount: agingOver48h.length,
      unassignedOpenCount: unassignedOpen.length,
      medianRes: percentile(resHrs, 0.5),
      p90Res: percentile(resHrs, 0.9),
      medianFrMin: Math.round(percentile(frMins, 0.5)),
      p90FrMin: Math.round(percentile(frMins, 0.9)),
      pendingFrCount: tickets.filter((t) => t.firstResponseHours === null).length,
      slaPct: total > 0 ? (((total - breachedTickets.length) / total) * 100).toFixed(1) : '100.0',
      breachedCount: breachedTickets.length,
      breachRatePct: total > 0 ? ((breachedTickets.length / total) * 100).toFixed(1) : '0.0',
      breachedHighUrgent,
      reopenedCount: reopenedTickets.length,
      reopenPct: total > 0 ? ((reopenedTickets.length / total) * 100).toFixed(1) : '0.0',
      avgPeriodVol: buckets.length > 0 ? Math.round(mean(buckets.map((b) => b.createdCount))) : 0,
      topIncidentCategories,
      incidentTotal: incidentTickets.length,
      topAllCategories,
      urgentHighCount: urgentHigh.length,
      urgentHighPct: total > 0 ? ((urgentHigh.length / total) * 100).toFixed(1) : '0.0',
      openUrgentHighCount: openUrgentHigh.length,
      topSourceName: topSource[0],
      topSourceCount: topSource[1],
      topSourcePct: total > 0 ? ((topSource[1] / total) * 100).toFixed(0) : '0',
      secondSourceText: secondSource
        ? `${secondSource[0]}: ${secondSource[1]} (${total > 0 ? ((secondSource[1] / total) * 100).toFixed(0) : 0}%)`
        : 'Single channel',
    };
  }, [tickets, buckets]);

  const isDefaultOrder =
    pinnedIds.length === DEFAULT_PINNED_METRICS.length &&
    pinnedIds.every((id, i) => id === DEFAULT_PINNED_METRICS[i]);

  const togglePin = (id: MetricWidgetId) => {
    setPinnedIds((prev) => {
      if (prev.includes(id)) {
        // Always keep at least 1 widget pinned
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const moveWidget = (id: MetricWidgetId, direction: -1 | 1) => {
    setPinnedIds((prev) => {
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const resetToDefault = () => {
    setPinnedIds(DEFAULT_PINNED_METRICS);
  };

  const renderCardBody = (id: MetricWidgetId) => {
    switch (id) {
      case 'ticket_volume':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Ticket Volume & Clearance</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {computed.total}
              </span>
              <span className="text-xs font-mono tabular-nums text-emerald-700 font-medium">
                {computed.clearancePct}% resolved
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              {computed.resolvedCount} closed · avg {computed.avgPeriodVol}/{granularity}
            </div>
          </>
        );

      case 'median_resolution':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Median Resolution Time (P50)</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {formatHours(computed.medianRes)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                P90: {formatHours(computed.p90Res)}
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              First response median: {computed.medianFrMin} min
            </div>
          </>
        );

      case 'sla_compliance':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Overall SLA Compliance</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  Number(computed.slaPct) >= 90 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {computed.slaPct}%
              </span>
              <span className="text-xs font-mono tabular-nums text-red-700">
                {computed.breachedCount} breached
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Target threshold ≥ 90.0% across priorities
            </div>
          </>
        );

      case 'sla_breach_count':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">SLA Breach Count</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  computed.breachedCount > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {computed.breachedCount}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {computed.breachRatePct}% of tickets
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 font-mono tabular-nums">
                {computed.breachedHighUrgent} Urgent/High
              </span>
              <button
                type="button"
                onClick={() => onDrillToExplorer({slaOnly: 'breached'})}
                className="text-sky-700 hover:underline font-medium cursor-pointer"
              >
                Inspect breaches
              </button>
            </div>
          </>
        );

      case 'active_backlog':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Active Backlog & Reopens</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {computed.openCount}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {computed.reopenPct}% reopen rate
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              {computed.agingOver48hCount} open tickets aging &gt;48h
            </div>
          </>
        );

      case 'first_response_time':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">First Response Speed</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {computed.medianFrMin}m
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                P90: {computed.p90FrMin}m
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              {computed.pendingFrCount} awaiting initial response
            </div>
          </>
        );

      case 'top_incident_categories':
        return (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500">Top Incident Categories</span>
              <span className="font-mono tabular-nums text-slate-400">
                {computed.incidentTotal} total
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {computed.topIncidentCategories.length > 0 ? (
                computed.topIncidentCategories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => onDrillToExplorer({category: cat.category})}
                    className="w-full flex items-center justify-between gap-2 text-xs hover:bg-slate-50 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0">
                      {cat.count} ·{' '}
                      <span className={cat.slaCompliancePct < 90 ? 'text-red-700' : 'text-emerald-700'}>
                        {cat.slaCompliancePct}%
                      </span>
                    </span>
                  </button>
                ))
              ) : (
                <div className="text-xs text-slate-500 py-2">No Incident records in scope</div>
              )}
            </div>
          </>
        );

      case 'top_all_categories':
        return (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500">Top Ticket Categories</span>
              <span className="font-mono tabular-nums text-slate-400">All types</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {computed.topAllCategories.length > 0 ? (
                computed.topAllCategories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => onDrillToExplorer({category: cat.category})}
                    className="w-full flex items-center justify-between gap-2 text-xs hover:bg-slate-50 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0">
                      {cat.count} ({cat.sharePct}%)
                    </span>
                  </button>
                ))
              ) : (
                <div className="text-xs text-slate-500 py-2">No categories available</div>
              )}
            </div>
          </>
        );

      case 'urgent_high_share':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Urgent & High Severity Queue</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {computed.urgentHighCount}
              </span>
              <span className="text-xs font-mono tabular-nums text-amber-700 font-medium">
                {computed.urgentHighPct}% of total
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 font-mono tabular-nums">
                {computed.openUrgentHighCount} currently open
              </span>
              <button
                type="button"
                onClick={() => onDrillToExplorer({priority: 'High'})}
                className="text-sky-700 hover:underline font-medium cursor-pointer"
              >
                Filter High
              </button>
            </div>
          </>
        );

      case 'reopened_tickets':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Reopened Ticket Rate</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
                {computed.reopenPct}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {computed.reopenedCount} tickets
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Tickets reopened after initial resolution
            </div>
          </>
        );

      case 'top_intake_channel':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Primary Intake Channel</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900">
                {computed.topSourceName}
              </span>
              <span className="text-xs font-mono tabular-nums text-sky-800 font-medium">
                {computed.topSourcePct}% share
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
              {computed.topSourceCount} tickets · Next: {computed.secondSourceText}
            </div>
          </>
        );

      case 'unassigned_aging':
        return (
          <>
            <div className="text-xs font-medium text-slate-500">Triage & Aging &gt;48h Risk</div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  computed.agingOver48hCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {computed.agingOver48hCount}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {computed.unassignedOpenCount} unassigned
              </span>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Open tickets exceeding 48h queue age
            </div>
          </>
        );
    }
  };

  return (
    <section aria-label="Pinned overview metrics" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-semibold text-slate-800 text-sm font-display">
            Pinned Metrics
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{pinnedIds.length} active</span>
        </div>

        <div className="flex items-center gap-2">
          {!isDefaultOrder && (
            <button
              type="button"
              onClick={resetToDefault}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCustomizing((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isCustomizing
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {isCustomizing ? 'Done Customizing' : 'Customize Metrics'}
          </button>
        </div>
      </div>

      {/* Inline Metric Catalog Picker */}
      {isCustomizing && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Pin or Unpin Overview Metrics
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select metrics to display on your Overview board. Preferences are saved automatically in this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCustomizing(false)}
              aria-label="Close metric picker"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {METRIC_CATALOG.map((metric) => {
              const isPinned = pinnedIds.includes(metric.id);
              const disableUnpin = isPinned && pinnedIds.length <= 1;

              return (
                <div
                  key={metric.id}
                  className={`flex items-start justify-between gap-3 p-3.5 rounded-lg border transition-colors ${
                    isPinned ? 'border-sky-200 bg-sky-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400 font-medium">{metric.group}</div>
                    <div className="text-sm font-medium text-slate-900 mt-0.5">{metric.title}</div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                      {metric.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={disableUnpin}
                    onClick={() => togglePin(metric.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                      isPinned
                        ? 'bg-sky-700 text-white border-sky-700 hover:bg-sky-800'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {isPinned ? (
                      <>
                        <PinOff className="w-3 h-3" />
                        Pinned
                      </>
                    ) : (
                      <>
                        <Pin className="w-3 h-3" />
                        Pin
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pinned Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {pinnedIds.map((id, idx) => (
          <div
            key={id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
          >
            <div>{renderCardBody(id)}</div>

            {isCustomizing && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveWidget(id, -1)}
                    aria-label="Move metric left"
                    className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === pinnedIds.length - 1}
                    onClick={() => moveWidget(id, 1)}
                    aria-label="Move metric right"
                    className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={pinnedIds.length <= 1}
                  onClick={() => togglePin(id)}
                  className="text-xs font-medium text-red-700 hover:underline disabled:opacity-40 cursor-pointer"
                >
                  Unpin
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
