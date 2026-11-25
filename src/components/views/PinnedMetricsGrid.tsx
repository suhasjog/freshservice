import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  buildDaily7DayTrends,
  buildSummaryTrendDrivers,
  computePercentChange,
  formatHours,
  mean,
  percentile,
} from '../../utils/analytics';
import {DailySparkline} from '../charts/DailySparkline';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {TrendDriverLine} from '../ui/TrendDriverLine';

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
  focusedBucket?: PeriodBucket | null;
  previousBucket?: PeriodBucket | null;
  scopeMode?: 'period' | 'all';
  compareTrends?: boolean;
  criticalVolumeExceeded?: boolean;
  criticalVolumeThreshold?: number;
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
  focusedBucket = null,
  previousBucket = null,
  scopeMode = 'period',
  compareTrends = true,
  criticalVolumeExceeded = false,
  criticalVolumeThreshold,
  onDrillToExplorer,
}) => {
  const [pinnedIds, setPinnedIds] = useState<MetricWidgetId[]>(loadSavedMetrics);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [metricSearch, setMetricSearch] = useState('');
  const [metricGroupFilter, setMetricGroupFilter] = useState<'All' | MetricDefinition['group']>('All');
  const [catalogPinFilter, setCatalogPinFilter] = useState<'all' | 'pinned' | 'unpinned'>('all');

  const isPeriodScoped = scopeMode === 'period' && focusedBucket !== null;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedIds]);

  const computed = useMemo(() => {
    const scopeTickets = isPeriodScoped && focusedBucket ? focusedBucket.tickets : tickets;
    const total = scopeTickets.length;
    const resolved = scopeTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
    const open = scopeTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const resHrs = resolved.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
    const frMins = scopeTickets
      .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
      .filter((m): m is number => m !== null);

    const breachedTickets = scopeTickets.filter((t) => t.slaBreached);
    const breachedHighUrgent = breachedTickets.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    ).length;
    const reopenedTickets = scopeTickets.filter((t) => t.reopenedCount > 0);
    const nowMs = Date.now();
    const agingOver48h = open.filter((t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000);
    const unassignedOpen = open.filter((t) => t.agent === 'Unassigned');

    const incidentTickets = scopeTickets.filter((t) => t.type === 'Incident');
    const topIncidentCategories = buildCategoryBreakdowns(incidentTickets).slice(0, 3);
    const topAllCategories = buildCategoryBreakdowns(scopeTickets).slice(0, 3);

    const urgentHigh = scopeTickets.filter((t) => t.priority === 'Urgent' || t.priority === 'High');
    const openUrgentHigh = urgentHigh.filter((t) => t.status === 'Open' || t.status === 'Pending');

    const sourceMap = new Map<string, number>();
    for (const t of scopeTickets) {
      sourceMap.set(t.source, (sourceMap.get(t.source) || 0) + 1);
    }
    const sortedSources = Array.from(sourceMap.entries()).sort((a, b) => b[1] - a[1]);
    const topSource = sortedSources[0] || ['Portal', 0];
    const secondSource = sortedSources[1] || null;

    const topSourceName = topSource[0];
    const anchorDateStr = isPeriodScoped && focusedBucket ? focusedBucket.endDate : undefined;

    const medianResVal = percentile(resHrs, 0.5);
    const slaPctNum = total > 0 ? ((total - breachedTickets.length) / total) * 100 : 100;
    const medianFrMinVal = Math.round(percentile(frMins, 0.5));
    const reopenRateNum = total > 0 ? (reopenedTickets.length / total) * 100 : 0;

    let prevDelta: {
      label: string;
      suffix: string;
      volDiff: number;
      volPct: number | null;
      medResDiff: number;
      medResPct: number | null;
      slaDiffPts: number;
      slaPctDelta: number | null;
      breachDiff: number;
      breachPctDelta: number | null;
      openDiff: number;
      openPctDelta: number | null;
      frDiffMin: number;
      frPctDelta: number | null;
      urgentHighDiff: number;
      urgentHighPctDelta: number | null;
      reopenPctDelta: number | null;
      topSourcePctDelta: number | null;
      agingPctDelta: number | null;
    } | null = null;

    if (isPeriodScoped && compareTrends && previousBucket) {
      const prevTickets = previousBucket.tickets;
      const prevUrgentHighCount = prevTickets.filter(
        (t) => t.priority === 'Urgent' || t.priority === 'High'
      ).length;
      const prevReopenedCount = prevTickets.filter((t) => t.reopenedCount > 0).length;
      const prevReopenRate = prevTickets.length > 0 ? (prevReopenedCount / prevTickets.length) * 100 : 0;
      const prevTopSourceCount = prevTickets.filter((t) => t.source === topSourceName).length;
      const prevOpen = prevTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
      const prevEndMs = new Date(`${previousBucket.endDate}T23:59:59Z`).getTime();
      const prevAgingCount = prevOpen.filter(
        (t) => prevEndMs - new Date(t.createdAt).getTime() > 48 * 3600_000
      ).length;

      prevDelta = {
        label: previousBucket.label,
        suffix: 'from previous',
        volDiff: total - previousBucket.createdCount,
        volPct: computePercentChange(total, previousBucket.createdCount),
        medResDiff: Number((medianResVal - previousBucket.medianResolutionHours).toFixed(1)),
        medResPct: computePercentChange(medianResVal, previousBucket.medianResolutionHours),
        slaDiffPts: Number((slaPctNum - previousBucket.slaCompliancePct).toFixed(1)),
        slaPctDelta: computePercentChange(slaPctNum, previousBucket.slaCompliancePct),
        breachDiff: breachedTickets.length - previousBucket.slaBreachedCount,
        breachPctDelta: computePercentChange(
          breachedTickets.length,
          previousBucket.slaBreachedCount
        ),
        openDiff: open.length - previousBucket.openBacklogCount,
        openPctDelta: computePercentChange(open.length, previousBucket.openBacklogCount),
        frDiffMin: medianFrMinVal - previousBucket.medianFirstResponseMinutes,
        frPctDelta: computePercentChange(medianFrMinVal, previousBucket.medianFirstResponseMinutes),
        urgentHighDiff: urgentHigh.length - prevUrgentHighCount,
        urgentHighPctDelta: computePercentChange(urgentHigh.length, prevUrgentHighCount),
        reopenPctDelta: computePercentChange(reopenRateNum, prevReopenRate),
        topSourcePctDelta: computePercentChange(topSource[1], prevTopSourceCount),
        agingPctDelta: computePercentChange(agingOver48h.length, prevAgingCount),
      };
    } else if (!isPeriodScoped && compareTrends && buckets.length >= 2) {
      const mid = Math.floor(buckets.length / 2);
      const priorBuckets = buckets.slice(0, mid);
      const recentBuckets = buckets.slice(buckets.length - mid);
      const priorTickets = priorBuckets.flatMap((b) => b.tickets);
      const recentTickets = recentBuckets.flatMap((b) => b.tickets);
      const priorRes = priorTickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null);
      const recentRes = recentTickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null);
      const priorMedRes = percentile(priorRes, 0.5);
      const recentMedRes = percentile(recentRes, 0.5);
      const priorBreaches = priorTickets.filter((t) => t.slaBreached).length;
      const recentBreaches = recentTickets.filter((t) => t.slaBreached).length;
      const priorSla =
        priorTickets.length > 0
          ? ((priorTickets.length - priorBreaches) / priorTickets.length) * 100
          : 100;
      const recentSla =
        recentTickets.length > 0
          ? ((recentTickets.length - recentBreaches) / recentTickets.length) * 100
          : 100;
      const priorOpen = priorTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
      const recentOpen = recentTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
      const priorFr = priorTickets
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((m): m is number => m !== null);
      const recentFr = recentTickets
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((m): m is number => m !== null);
      const priorMedFr = Math.round(percentile(priorFr, 0.5));
      const recentMedFr = Math.round(percentile(recentFr, 0.5));
      const priorUrgentHigh = priorTickets.filter(
        (t) => t.priority === 'Urgent' || t.priority === 'High'
      ).length;
      const recentUrgentHigh = recentTickets.filter(
        (t) => t.priority === 'Urgent' || t.priority === 'High'
      ).length;
      const priorReopenRate =
        priorTickets.length > 0
          ? (priorTickets.filter((t) => t.reopenedCount > 0).length / priorTickets.length) * 100
          : 0;
      const recentReopenRate =
        recentTickets.length > 0
          ? (recentTickets.filter((t) => t.reopenedCount > 0).length / recentTickets.length) * 100
          : 0;
      const priorTopSrc = priorTickets.filter((t) => t.source === topSourceName).length;
      const recentTopSrc = recentTickets.filter((t) => t.source === topSourceName).length;
      const priorEndMs = new Date(`${priorBuckets[priorBuckets.length - 1].endDate}T23:59:59Z`).getTime();
      const priorAging = priorOpen.filter(
        (t) => priorEndMs - new Date(t.createdAt).getTime() > 48 * 3600_000
      ).length;
      const recentAging = recentOpen.filter(
        (t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000
      ).length;
      const unitChar = granularity === 'week' ? 'w' : granularity === 'month' ? 'm' : 'q';
      const priorLabel = `prior ${mid}${unitChar}`;

      prevDelta = {
        label: priorLabel,
        suffix: `vs ${priorLabel}`,
        volDiff: recentTickets.length - priorTickets.length,
        volPct: computePercentChange(recentTickets.length, priorTickets.length),
        medResDiff: Number((recentMedRes - priorMedRes).toFixed(1)),
        medResPct: computePercentChange(recentMedRes, priorMedRes),
        slaDiffPts: Number((recentSla - priorSla).toFixed(1)),
        slaPctDelta: computePercentChange(recentSla, priorSla),
        breachDiff: recentBreaches - priorBreaches,
        breachPctDelta: computePercentChange(recentBreaches, priorBreaches),
        openDiff: recentOpen.length - priorOpen.length,
        openPctDelta: computePercentChange(recentOpen.length, priorOpen.length),
        frDiffMin: recentMedFr - priorMedFr,
        frPctDelta: computePercentChange(recentMedFr, priorMedFr),
        urgentHighDiff: recentUrgentHigh - priorUrgentHigh,
        urgentHighPctDelta: computePercentChange(recentUrgentHigh, priorUrgentHigh),
        reopenPctDelta: computePercentChange(recentReopenRate, priorReopenRate),
        topSourcePctDelta: computePercentChange(recentTopSrc, priorTopSrc),
        agingPctDelta: computePercentChange(recentAging, priorAging),
      };
    }

    return {
      total,
      resolvedCount: resolved.length,
      clearancePct: total > 0 ? ((resolved.length / total) * 100).toFixed(1) : '0.0',
      openCount: open.length,
      agingOver48hCount: agingOver48h.length,
      unassignedOpenCount: unassignedOpen.length,
      medianRes: medianResVal,
      p90Res: percentile(resHrs, 0.9),
      medianFrMin: medianFrMinVal,
      p90FrMin: Math.round(percentile(frMins, 0.9)),
      pendingFrCount: scopeTickets.filter((t) => t.firstResponseHours === null).length,
      slaPct: slaPctNum.toFixed(1),
      breachedCount: breachedTickets.length,
      breachRatePct: total > 0 ? ((breachedTickets.length / total) * 100).toFixed(1) : '0.0',
      breachedHighUrgent,
      reopenedCount: reopenedTickets.length,
      reopenPct: reopenRateNum.toFixed(1),
      avgPeriodVol: buckets.length > 0 ? Math.round(mean(buckets.map((b) => b.createdCount))) : 0,
      topIncidentCategories,
      incidentTotal: incidentTickets.length,
      topAllCategories,
      urgentHighCount: urgentHigh.length,
      urgentHighPct: total > 0 ? ((urgentHigh.length / total) * 100).toFixed(1) : '0.0',
      openUrgentHighCount: openUrgentHigh.length,
      topSourceName,
      topSourceCount: topSource[1],
      topSourcePct: total > 0 ? ((topSource[1] / total) * 100).toFixed(0) : '0',
      secondSourceText: secondSource
        ? `${secondSource[0]}: ${secondSource[1]} (${total > 0 ? ((secondSource[1] / total) * 100).toFixed(0) : 0}%)`
        : 'Single channel',
      dailyTrends: buildDaily7DayTrends(tickets, anchorDateStr, topSourceName),
      trendDrivers: buildSummaryTrendDrivers(
        scopeTickets,
        buildDaily7DayTrends(tickets, anchorDateStr, topSourceName),
        isPeriodScoped && previousBucket ? previousBucket.tickets : null,
        topSourceName
      ),
      prevDelta,
    };
  }, [tickets, buckets, granularity, isPeriodScoped, focusedBucket, previousBucket, compareTrends]);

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

  const catalogById = useMemo(() => {
    const map = new Map<MetricWidgetId, MetricDefinition>();
    for (const m of METRIC_CATALOG) map.set(m.id, m);
    return map;
  }, []);

  const hasMetricFilter = metricSearch.trim() !== '' || metricGroupFilter !== 'All';

  const visiblePinnedIds = useMemo(() => {
    const q = metricSearch.trim().toLowerCase();
    return pinnedIds.filter((id) => {
      const def = catalogById.get(id);
      if (!def) return false;
      if (metricGroupFilter !== 'All' && def.group !== metricGroupFilter) return false;
      if (
        q &&
        !def.title.toLowerCase().includes(q) &&
        !def.description.toLowerCase().includes(q) &&
        !def.group.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pinnedIds, catalogById, metricSearch, metricGroupFilter]);

  const filteredCatalogMetrics = useMemo(() => {
    const q = metricSearch.trim().toLowerCase();
    return METRIC_CATALOG.filter((m) => {
      const isPinned = pinnedIds.includes(m.id);
      if (catalogPinFilter === 'pinned' && !isPinned) return false;
      if (catalogPinFilter === 'unpinned' && isPinned) return false;
      if (metricGroupFilter !== 'All' && m.group !== metricGroupFilter) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !m.description.toLowerCase().includes(q) &&
        !m.group.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pinnedIds, catalogPinFilter, metricGroupFilter, metricSearch]);

  const clearMetricFilters = () => {
    setMetricSearch('');
    setMetricGroupFilter('All');
    setCatalogPinFilter('all');
  };

  const renderCardBody = (id: MetricWidgetId) => {
    switch (id) {
      case 'ticket_volume':
        return (
          <>
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Ticket Volume &amp; Clearance</span>
              {criticalVolumeExceeded && (
                <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  criticalVolumeExceeded ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {computed.total}
              </span>
              <DailySparkline
                points={computed.dailyTrends.intake}
                metricLabel="Ticket intake"
                tone={criticalVolumeExceeded ? 'danger' : 'navy'}
                polarity="neutral"
                extraTitle={`${computed.clearancePct}% resolved`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.intake} className="mt-1.5" />
            <div
              className={`mt-1.5 text-xs ${
                criticalVolumeExceeded ? 'text-red-700 dark:text-red-400 font-medium font-mono tabular-nums' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {criticalVolumeExceeded && criticalVolumeThreshold ? (
                `Exceeds critical limit (${criticalVolumeThreshold})`
              ) : computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.volPct}
                  sentiment="neutral"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.prevDelta.volDiff >= 0 ? `+${computed.prevDelta.volDiff}` : computed.prevDelta.volDiff} vs ${computed.prevDelta.label}`}
                  title={`${computed.prevDelta.volDiff >= 0 ? `+${computed.prevDelta.volDiff}` : computed.prevDelta.volDiff} tickets vs ${computed.prevDelta.label}`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {computed.resolvedCount} closed · avg {computed.avgPeriodVol}/{granularity}
                </span>
              )}
            </div>
          </>
        );

      case 'median_resolution':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Median Resolution Time (P50)</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {formatHours(computed.medianRes)}
              </span>
              <DailySparkline
                points={computed.dailyTrends.medianResolutionHours}
                metricLabel="Median resolution"
                tone="slate"
                polarity="higher_worse"
                extraTitle={`P90: ${formatHours(computed.p90Res)}`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.medianResolutionHours} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.medResPct}
                  sentiment="lower_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.prevDelta.medResDiff >= 0 ? `+${computed.prevDelta.medResDiff}h` : `${computed.prevDelta.medResDiff}h`} vs ${computed.prevDelta.label}`}
                  title={`${computed.prevDelta.medResDiff >= 0 ? `+${computed.prevDelta.medResDiff}h` : `${computed.prevDelta.medResDiff}h`} vs ${computed.prevDelta.label} · FR ${computed.medianFrMin}m`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  First response median: {computed.medianFrMin} min
                </span>
              )}
            </div>
          </>
        );

      case 'sla_compliance':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Overall SLA Compliance</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  Number(computed.slaPct) >= 90 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {computed.slaPct}%
              </span>
              <DailySparkline
                points={computed.dailyTrends.slaCompliancePct}
                metricLabel="SLA compliance"
                tone={Number(computed.slaPct) >= 90 ? 'positive' : 'amber'}
                polarity="higher_better"
                extraTitle={`${computed.breachedCount} breached`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.slaCompliancePct} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.slaPctDelta}
                  sentiment="higher_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.prevDelta.slaDiffPts >= 0 ? `+${computed.prevDelta.slaDiffPts}` : computed.prevDelta.slaDiffPts} pts vs ${computed.prevDelta.label}`}
                  title={`${computed.prevDelta.slaDiffPts >= 0 ? `+${computed.prevDelta.slaDiffPts}` : computed.prevDelta.slaDiffPts} pts vs ${computed.prevDelta.label} (target ≥90%)`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  Target threshold ≥ 90.0% across priorities
                </span>
              )}
            </div>
          </>
        );

      case 'sla_breach_count':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">SLA Breach Count</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  computed.breachedCount > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {computed.breachedCount}
              </span>
              <DailySparkline
                points={computed.dailyTrends.slaBreached}
                metricLabel="SLA breaches"
                tone={computed.breachedCount > 0 ? 'danger' : 'positive'}
                polarity="higher_worse"
                extraTitle={`${computed.breachRatePct}% of tickets`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.slaBreached} className="mt-1.5" />
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {computed.prevDelta ? (
                  <PercentChangeIndicator
                    pct={computed.prevDelta.breachPctDelta}
                    sentiment="lower_better"
                    suffix={computed.prevDelta.suffix}
                    fallbackText={`${computed.prevDelta.breachDiff >= 0 ? `+${computed.prevDelta.breachDiff}` : computed.prevDelta.breachDiff} vs ${computed.prevDelta.label}`}
                    title={`${computed.breachedHighUrgent} Urgent/High`}
                  />
                ) : (
                  <span className="font-mono tabular-nums">{computed.breachedHighUrgent} Urgent/High</span>
                )}
              </span>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    periodKey: isPeriodScoped && focusedBucket ? focusedBucket.key : undefined,
                    slaOnly: 'breached',
                  })
                }
                className="text-sky-700 dark:text-sky-400 hover:underline font-medium cursor-pointer shrink-0"
              >
                Inspect breaches
              </button>
            </div>
          </>
        );

      case 'active_backlog':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Backlog &amp; Reopens</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {computed.openCount}
              </span>
              <DailySparkline
                points={computed.dailyTrends.activeOpen}
                metricLabel="Active backlog"
                tone="slate"
                polarity="higher_worse"
                extraTitle={`${computed.reopenPct}% reopen rate`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.activeOpen} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.openPctDelta}
                  sentiment="lower_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.prevDelta.openDiff >= 0 ? `+${computed.prevDelta.openDiff}` : computed.prevDelta.openDiff} open vs ${computed.prevDelta.label}`}
                  title={`${computed.prevDelta.openDiff >= 0 ? `+${computed.prevDelta.openDiff}` : computed.prevDelta.openDiff} open vs ${computed.prevDelta.label} · ${computed.agingOver48hCount} >48h`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {computed.agingOver48hCount} open tickets aging &gt;48h
                </span>
              )}
            </div>
          </>
        );

      case 'first_response_time':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">First Response Speed</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {computed.medianFrMin}m
              </span>
              <DailySparkline
                points={computed.dailyTrends.firstResponseMin}
                metricLabel="First response"
                tone="slate"
                polarity="higher_worse"
                extraTitle={`P90: ${computed.p90FrMin}m`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.firstResponseMin} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.frPctDelta}
                  sentiment="lower_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.prevDelta.frDiffMin >= 0 ? `+${computed.prevDelta.frDiffMin}m` : `${computed.prevDelta.frDiffMin}m`} vs ${computed.prevDelta.label}`}
                  title={`${computed.pendingFrCount} awaiting initial response`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {computed.pendingFrCount} awaiting initial response
                </span>
              )}
            </div>
          </>
        );

      case 'top_incident_categories':
        return (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500 dark:text-slate-400">Top Incident Categories</span>
              <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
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
                    className="w-full flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                      {cat.count} ·{' '}
                      <span className={cat.slaCompliancePct < 90 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                        {cat.slaCompliancePct}%
                      </span>
                    </span>
                  </button>
                ))
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-2">No Incident records in scope</div>
              )}
            </div>
          </>
        );

      case 'top_all_categories':
        return (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500 dark:text-slate-400">Top Ticket Categories</span>
              <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">All types</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {computed.topAllCategories.length > 0 ? (
                computed.topAllCategories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => onDrillToExplorer({category: cat.category})}
                    className="w-full flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer text-left"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                      {cat.count} ({cat.sharePct}%)
                    </span>
                  </button>
                ))
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-2">No categories available</div>
              )}
            </div>
          </>
        );

      case 'urgent_high_share':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Urgent &amp; High Severity Queue
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {computed.urgentHighCount}
              </span>
              <DailySparkline
                points={computed.dailyTrends.urgentHigh}
                metricLabel="Urgent & High intake"
                tone="amber"
                polarity="higher_worse"
                extraTitle={`${computed.urgentHighPct}% of tickets`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.urgentHigh} className="mt-1.5" />
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {computed.prevDelta ? (
                  <PercentChangeIndicator
                    pct={computed.prevDelta.urgentHighPctDelta}
                    sentiment="neutral"
                    suffix={computed.prevDelta.suffix}
                    fallbackText={`${computed.prevDelta.urgentHighDiff >= 0 ? `+${computed.prevDelta.urgentHighDiff}` : computed.prevDelta.urgentHighDiff} vs ${computed.prevDelta.label}`}
                    title={`${computed.openUrgentHighCount} currently open`}
                  />
                ) : (
                  <span className="font-mono tabular-nums">{computed.openUrgentHighCount} currently open</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => onDrillToExplorer({priority: 'High'})}
                className="text-sky-700 dark:text-sky-400 hover:underline font-medium cursor-pointer shrink-0"
              >
                Filter High
              </button>
            </div>
          </>
        );

      case 'reopened_tickets':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Reopened Ticket Rate</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {computed.reopenPct}%
              </span>
              <DailySparkline
                points={computed.dailyTrends.reopenedRatePct}
                metricLabel="Reopen rate"
                tone="slate"
                polarity="higher_worse"
                extraTitle={`${computed.reopenedCount} tickets`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.reopenedRatePct} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.reopenPctDelta}
                  sentiment="lower_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText="Tickets reopened after resolution"
                />
              ) : (
                'Tickets reopened after initial resolution'
              )}
            </div>
          </>
        );

      case 'top_intake_channel':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Primary Intake Channel
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {computed.topSourceName}
              </span>
              <DailySparkline
                points={computed.dailyTrends.topSourceCount}
                metricLabel={`${computed.topSourceName} intake`}
                tone="navy"
                polarity="neutral"
                extraTitle={`${computed.topSourcePct}% share`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.topSourceCount} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.topSourcePctDelta}
                  sentiment="neutral"
                  suffix={computed.prevDelta.suffix}
                  fallbackText={`${computed.topSourceCount} tickets · Next: ${computed.secondSourceText}`}
                  title={`${computed.topSourceCount} tickets · Next: ${computed.secondSourceText}`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {computed.topSourceCount} tickets · Next: {computed.secondSourceText}
                </span>
              )}
            </div>
          </>
        );

      case 'unassigned_aging':
        return (
          <>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Triage &amp; Aging &gt;48h Risk</div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span
                className={`text-2xl font-display font-semibold font-mono tabular-nums ${
                  computed.agingOver48hCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {computed.agingOver48hCount}
              </span>
              <DailySparkline
                points={computed.dailyTrends.agingOver48h}
                metricLabel="Aging >48h backlog"
                tone={computed.agingOver48hCount > 0 ? 'amber' : 'positive'}
                polarity="higher_worse"
                extraTitle={`${computed.unassignedOpenCount} unassigned`}
              />
            </div>
            <TrendDriverLine driver={computed.trendDrivers.agingOver48h} className="mt-1.5" />
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {computed.prevDelta ? (
                <PercentChangeIndicator
                  pct={computed.prevDelta.agingPctDelta}
                  sentiment="lower_better"
                  suffix={computed.prevDelta.suffix}
                  fallbackText="Open tickets exceeding 48h queue age"
                />
              ) : (
                'Open tickets exceeding 48h queue age'
              )}
            </div>
          </>
        );
    }
  };

  return (
    <section aria-label="Pinned overview metrics" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-100 text-sm font-display">
            Pinned Metrics
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {hasMetricFilter
              ? `${visiblePinnedIds.length} of ${pinnedIds.length} shown`
              : `${pinnedIds.length} active`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={metricSearch}
              onChange={(e) => setMetricSearch(e.target.value)}
              placeholder="Filter metrics..."
              aria-label="Filter metrics by name or keyword"
              className="w-44 pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-sky-600"
            />
            {metricSearch && (
              <button
                type="button"
                onClick={() => setMetricSearch('')}
                aria-label="Clear metric search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter metrics by category"
            value={metricGroupFilter}
            onChange={(e) =>
              setMetricGroupFilter(e.target.value as 'All' | MetricDefinition['group'])
            }
            className="text-xs font-medium bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus-visible:outline-2 focus-visible:outline-sky-600"
          >
            <option value="All">All Metric Groups</option>
            <option value="Throughput">Throughput</option>
            <option value="SLA & Speed">SLA & Speed</option>
            <option value="Categories & Quality">Categories & Quality</option>
          </select>

          {hasMetricFilter && (
            <button
              type="button"
              onClick={clearMetricFilters}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
          )}

          {!isDefaultOrder && (
            <button
              type="button"
              onClick={resetToDefault}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                : 'bg-white dark:bg-[#0F1B2E] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {isCustomizing ? 'Done Customizing' : 'Customize Metrics'}
          </button>
        </div>
      </div>

      {/* Inline Metric Catalog Picker */}
      {isCustomizing && (
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Pin or Unpin Overview Metrics
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Filter and select metrics to display on your Overview board. Preferences are saved automatically in this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCustomizing(false)}
              aria-label="Close metric picker"
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Catalog Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Throughput', 'SLA & Speed', 'Categories & Quality'] as const).map(
                (group) => (
                  <button
                    key={group}
                    type="button"
                    onClick={() => setMetricGroupFilter(group)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      metricGroupFilter === group
                        ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {group}
                  </button>
                )
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden text-xs">
                {(
                  [
                    {id: 'all', label: `All (${METRIC_CATALOG.length})`},
                    {id: 'pinned', label: `Pinned (${pinnedIds.length})`},
                    {
                      id: 'unpinned',
                      label: `Unpinned (${METRIC_CATALOG.length - pinnedIds.length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCatalogPinFilter(tab.id)}
                    className={`px-2.5 py-1 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      catalogPinFilter === tab.id
                        ? 'bg-sky-700 dark:bg-sky-600 text-white'
                        : 'bg-white dark:bg-[#0F1B2E] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {filteredCatalogMetrics.length} shown
              </span>
            </div>
          </div>

          {filteredCatalogMetrics.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredCatalogMetrics.map((metric) => {
                const isPinned = pinnedIds.includes(metric.id);
                const disableUnpin = isPinned && pinnedIds.length <= 1;

                return (
                  <div
                    key={metric.id}
                    className={`flex items-start justify-between gap-3 p-3.5 rounded-lg border transition-colors ${
                      isPinned
                        ? 'border-sky-200 dark:border-sky-800/80 bg-sky-50/40 dark:bg-sky-950/35'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-400 dark:text-slate-500 font-medium">{metric.group}</div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">{metric.title}</div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {metric.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={disableUnpin}
                      onClick={() => togglePin(metric.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                        isPinned
                          ? 'bg-sky-700 dark:bg-sky-600 text-white border-sky-700 dark:border-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500'
                          : 'bg-white dark:bg-[#0F1B2E] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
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
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
              <div>No metrics match the active search or category filter.</div>
              <button
                type="button"
                onClick={clearMetricFilters}
                className="text-sky-700 dark:text-sky-400 font-medium hover:underline cursor-pointer"
              >
                Reset metric filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* Pinned Metric Cards Grid */}
      {visiblePinnedIds.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {visiblePinnedIds.map((id) => {
            const actualIdx = pinnedIds.indexOf(id);
            const isVolumeAlertCard = id === 'ticket_volume' && criticalVolumeExceeded;
            return (
              <div
                key={id}
                className={`rounded-xl p-5 flex flex-col justify-between border ${
                  isVolumeAlertCard
                    ? 'bg-red-50/45 dark:bg-red-950/35 border-red-300 dark:border-red-900/70'
                    : 'bg-white dark:bg-[#0F1B2E] border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>{renderCardBody(id)}</div>

                {isCustomizing && (
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={actualIdx <= 0}
                        onClick={() => moveWidget(id, -1)}
                        aria-label="Move metric left"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={actualIdx >= pinnedIds.length - 1}
                        onClick={() => moveWidget(id, 1)}
                        aria-label="Move metric right"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={pinnedIds.length <= 1}
                      onClick={() => togglePin(id)}
                      className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      Unpin
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
          <div>No pinned metrics match the active metric filter.</div>
          <button
            type="button"
            onClick={clearMetricFilters}
            className="text-sky-700 dark:text-sky-400 font-medium hover:underline cursor-pointer"
          >
            Clear metric filter
          </button>
        </div>
      )}
    </section>
  );
};
