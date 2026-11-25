import React, {useMemo, useState} from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
} from 'lucide-react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  buildPeriodBuckets,
  buildPriorityBreakdowns,
  buildTopInsights,
  computePercentChange,
  findDefaultCurrentPeriodKey,
  formatHours,
  generateActionableInsights,
  percentile,
  slicePeriodWindow,
} from '../../utils/analytics';
import {getDefaultWindowSize} from '../ui/PeriodWindowControl';
import {ExecutiveKpiSummary} from './ExecutiveKpiSummary';

export interface ExecutiveDrilldownPatch {
  group?: string;
  agent?: string;
  status?: string;
  statusGroup?: 'all' | 'active' | 'closed';
  agingBucket?:
    | 'all'
    | '0_24h'
    | '24_48h'
    | '48h_7d'
    | 'over_48h'
    | 'over_7d'
    | 'breached_open';
  priority?: string;
  priorityGroup?: 'all' | 'urgent_high' | 'medium_low';
  type?: string;
  category?: string;
  slaOnly?: 'all' | 'breached';
  periodKey?: string;
  periodGranularity?: Granularity;
}

interface ExecutiveDashboardViewProps {
  tickets: TicketRecord[];
  activeScopeLabel: string;
  onInspectTicket?: (ticket: TicketRecord) => void;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
}

type TrajectoryMode = 'volume' | 'sla';
type MixMode = 'category' | 'priority' | 'aging';
type ScorecardSort = 'sla_risk' | 'volume' | 'backlog';

export const ExecutiveDashboardView: React.FC<ExecutiveDashboardViewProps> = ({
  tickets,
  activeScopeLabel,
  onDrillToExplorer,
}) => {
  const groups = useMemo(
    () => Array.from(new Set(tickets.map((t) => t.group))).sort((a, b) => a.localeCompare(b)),
    [tickets]
  );

  // Executive scope defaults to Current Week + Period-over-Period Comparison
  const [granularity, setGranularity] = useState<Granularity>('week');
  const [scopeMode, setScopeMode] = useState<'period' | 'all'>('period');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [compareTrends, setCompareTrends] = useState<boolean>(true);
  const [groupFilter, setGroupFilter] = useState<string>('All');

  // Strategic chart & scorecard controls
  const [trajectoryMode, setTrajectoryMode] = useState<TrajectoryMode>('volume');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [scorecardSort, setScorecardSort] = useState<ScorecardSort>('sla_risk');
  const [mixMode, setMixMode] = useState<MixMode>('category');

  const groupScopedAllTickets = useMemo(
    () =>
      groupFilter === 'All'
        ? tickets
        : tickets.filter((t) => t.group === groupFilter),
    [tickets, groupFilter]
  );

  const allBuckets = useMemo(
    () => buildPeriodBuckets(groupScopedAllTickets, granularity),
    [groupScopedAllTickets, granularity]
  );

  const defaultCurrentKey = useMemo(
    () => findDefaultCurrentPeriodKey(allBuckets, granularity),
    [allBuckets, granularity]
  );

  const activeBucket = useMemo(() => {
    if (allBuckets.length === 0) return null;
    if (selectedPeriodKey) {
      const matched = allBuckets.find((b) => b.key === selectedPeriodKey);
      if (matched) return matched;
    }
    if (defaultCurrentKey) {
      const current = allBuckets.find((b) => b.key === defaultCurrentKey);
      if (current) return current;
    }
    return allBuckets[allBuckets.length - 1];
  }, [allBuckets, selectedPeriodKey, defaultCurrentKey]);

  const activeBucketIdx = useMemo(
    () => (activeBucket ? allBuckets.findIndex((b) => b.key === activeBucket.key) : -1),
    [allBuckets, activeBucket]
  );

  const prevBucket = useMemo(
    () => (activeBucketIdx > 0 ? allBuckets[activeBucketIdx - 1] : null),
    [allBuckets, activeBucketIdx]
  );

  const scopedTickets = useMemo(() => {
    if (scopeMode === 'period' && activeBucket) return activeBucket.tickets;
    return groupScopedAllTickets;
  }, [scopeMode, activeBucket, groupScopedAllTickets]);

  const prevScopedTickets = useMemo(() => {
    if (scopeMode === 'period') return prevBucket ? prevBucket.tickets : null;
    if (allBuckets.length >= 2) {
      const mid = Math.floor(allBuckets.length / 2);
      return allBuckets.slice(0, mid).flatMap((b) => b.tickets);
    }
    return null;
  }, [scopeMode, prevBucket, allBuckets]);

  const comparisonContext = useMemo(() => {
    const total = scopedTickets.length;
    const breached = scopedTickets.filter((t) => t.slaBreached).length;
    const slaPct = total > 0 ? Number((((total - breached) / total) * 100).toFixed(1)) : 100;

    if (!compareTrends) {
      return {
        slaPct,
        previousTickets: null as TicketRecord[] | null,
        comparisonLabel: undefined as string | undefined,
        comparisonSuffix: 'from previous',
      };
    }

    if (scopeMode === 'period' && prevBucket) {
      return {
        slaPct,
        previousTickets: prevBucket.tickets,
        comparisonLabel: prevBucket.label,
        comparisonSuffix: 'from previous',
      };
    }

    if (scopeMode === 'all' && allBuckets.length >= 2) {
      const mid = Math.floor(allBuckets.length / 2);
      const priorTickets = allBuckets.slice(0, mid).flatMap((b) => b.tickets);
      const unitChar = granularity === 'week' ? 'w' : granularity === 'month' ? 'm' : 'q';
      const label = `prior ${mid}${unitChar}`;
      return {
        slaPct,
        previousTickets: priorTickets,
        comparisonLabel: label,
        comparisonSuffix: `vs ${label}`,
      };
    }

    return {
      slaPct,
      previousTickets: null as TicketRecord[] | null,
      comparisonLabel: undefined as string | undefined,
      comparisonSuffix: 'from previous',
    };
  }, [scopedTickets, compareTrends, scopeMode, prevBucket, allBuckets, granularity]);

  // Executive Trajectory Window (8w / 12m / 4q)
  const trendWindowSize = getDefaultWindowSize(granularity);
  const trendSlice = useMemo(
    () => slicePeriodWindow(allBuckets, trendWindowSize, 0),
    [allBuckets, trendWindowSize]
  );
  const trendBuckets = trendSlice.visible;
  const trendPrevBuckets = useMemo(
    () =>
      trendBuckets.map((_, i) => {
        const globalIdx = trendSlice.startIdx + i;
        return globalIdx > 0 ? allBuckets[globalIdx - 1] : null;
      }),
    [trendBuckets, trendSlice.startIdx, allBuckets]
  );

  // Executive Risk & Strategic Highlights (curated, high-signal, max 4 items)
  const executiveHighlights = useMemo(() => {
    const actionable = generateActionableInsights(scopedTickets, trendBuckets);
    const periodHighlights = buildTopInsights(
      groupScopedAllTickets,
      allBuckets,
      granularity,
      'standard',
      trendBuckets
    );

    interface HighlightItem {
      id: string;
      severity: 'critical' | 'warning' | 'positive' | 'info';
      label: string;
      title: string;
      detail: string;
      metricLabel: string;
      patch: ExecutiveDrilldownPatch;
    }

    const items: HighlightItem[] = [];

    for (const ins of actionable) {
      items.push({
        id: `act-${ins.id}`,
        severity: ins.severity,
        label:
          ins.severity === 'critical'
            ? 'Risk Alert'
            : ins.severity === 'warning'
              ? 'Watchlist'
              : 'Positive Shift',
        title: ins.title,
        detail: ins.detail,
        metricLabel: ins.metricLabel,
        patch: ins.filterPatch,
      });
    }

    for (const top of periodHighlights) {
      if (items.length >= 4) break;
      const alreadySimilar = items.some((x) => x.title === top.title);
      if (alreadySimilar) continue;
      items.push({
        id: `top-${top.id}`,
        severity: top.severity,
        label:
          top.severity === 'critical'
            ? 'Risk Alert'
            : top.severity === 'warning'
              ? 'Watchlist'
              : top.severity === 'positive'
                ? 'Positive Shift'
                : 'Trend Signal',
        title: top.title,
        detail: top.annotation,
        metricLabel: top.metricLabel,
        patch: top.filterPatch,
      });
    }

    return items.slice(0, 4);
  }, [scopedTickets, groupScopedAllTickets, allBuckets, trendBuckets, granularity]);

  // Support Group Performance Scorecard
  const groupScorecard = useMemo(() => {
    const nowMs = Date.now();
    const prevCounts = new Map<string, number>();
    if (prevScopedTickets) {
      for (const t of prevScopedTickets) {
        prevCounts.set(t.group, (prevCounts.get(t.group) || 0) + 1);
      }
    }

    const byGroup = new Map<string, TicketRecord[]>();
    for (const t of scopedTickets) {
      const arr = byGroup.get(t.group);
      if (arr) arr.push(t);
      else byGroup.set(t.group, [t]);
    }

    const rows = Array.from(byGroup.entries()).map(([group, list]) => {
      const total = list.length;
      const open = list.filter((t) => t.status === 'Open' || t.status === 'Pending');
      const aging48h = open.filter(
        (t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000
      ).length;
      const breached = list.filter((t) => t.slaBreached).length;
      const slaPct = total > 0 ? Number((((total - breached) / total) * 100).toFixed(1)) : 100;
      const resHours = list
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const medianResHours = resHours.length > 0 ? percentile(resHours, 0.5) : null;
      const prevVol = prevCounts.get(group);
      const volPct =
        compareTrends && prevScopedTickets && prevVol !== undefined
          ? computePercentChange(total, prevVol)
          : null;

      return {
        group,
        total,
        openCount: open.length,
        aging48h,
        breached,
        slaPct,
        medianResHours,
        volPct,
      };
    });

    rows.sort((a, b) => {
      if (scorecardSort === 'sla_risk') {
        if (a.slaPct !== b.slaPct) return a.slaPct - b.slaPct;
        return b.breached - a.breached;
      }
      if (scorecardSort === 'backlog') {
        if (b.openCount !== a.openCount) return b.openCount - a.openCount;
        return b.aging48h - a.aging48h;
      }
      return b.total - a.total;
    });

    return rows;
  }, [scopedTickets, prevScopedTickets, compareTrends, scorecardSort]);

  // Demand & Risk Composition
  const mixRows = useMemo(() => {
    const total = Math.max(1, scopedTickets.length);

    if (mixMode === 'category') {
      return buildCategoryBreakdowns(scopedTickets)
        .slice(0, 6)
        .map((c) => ({
          label: c.category,
          count: c.count,
          sharePct: Math.round(c.sharePct),
          detail: `${c.slaCompliancePct}% SLA`,
          slaWarn: c.slaCompliancePct < 90,
          patch: {category: c.category} as ExecutiveDrilldownPatch,
        }));
    }

    if (mixMode === 'priority') {
      return buildPriorityBreakdowns(scopedTickets)
        .filter((p) => p.count > 0)
        .map((p) => ({
          label: p.priority,
          count: p.count,
          sharePct: Math.round((p.count / total) * 100),
          detail: `${p.slaCompliancePct}% SLA`,
          slaWarn: p.slaCompliancePct < 88,
          patch: {priority: p.priority} as ExecutiveDrilldownPatch,
        }));
    }

    // Backlog Aging
    const nowMs = Date.now();
    const active = scopedTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const activeTotal = Math.max(1, active.length);
    const agingBuckets: Array<{
      key: ExecutiveDrilldownPatch['agingBucket'];
      label: string;
      count: number;
      slaWarn: boolean;
    }> = [
      {key: '0_24h', label: '0–24h (Current)', count: 0, slaWarn: false},
      {key: '24_48h', label: '24–48h (Watch)', count: 0, slaWarn: false},
      {key: '48h_7d', label: '48h–7d (Aging)', count: 0, slaWarn: true},
      {key: 'over_7d', label: '>7d (Critical)', count: 0, slaWarn: true},
    ];
    for (const t of active) {
      const ageHrs = Math.max(0, (nowMs - new Date(t.createdAt).getTime()) / 3600_000);
      if (ageHrs <= 24) agingBuckets[0].count += 1;
      else if (ageHrs <= 48) agingBuckets[1].count += 1;
      else if (ageHrs <= 7 * 24) agingBuckets[2].count += 1;
      else agingBuckets[3].count += 1;
    }
    return agingBuckets.map((b) => ({
      label: b.label,
      count: b.count,
      sharePct: Math.round((b.count / activeTotal) * 100),
      detail: `${Math.round((b.count / activeTotal) * 100)}% open`,
      slaWarn: b.slaWarn && b.count > 0,
      patch: {agingBucket: b.key, statusGroup: 'active'} as ExecutiveDrilldownPatch,
    }));
  }, [scopedTickets, mixMode]);

  const drillPeriodKey = scopeMode === 'period' && activeBucket ? activeBucket.key : undefined;
  const drillGranularity = scopeMode === 'period' ? granularity : undefined;
  const drillGroup = groupFilter !== 'All' ? groupFilter : undefined;
  const isViewingCurrent = activeBucket?.key === defaultCurrentKey;

  // Trajectory Chart Geometry
  const chartW = 540;
  const chartH = 196;
  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const maxVolY = Math.max(
    8,
    ...trendBuckets.map((b) => Math.max(b.createdCount, b.resolvedCount))
  );
  const volCeil = Math.ceil(maxVolY / 5) * 5;
  const minSlaY = Math.max(
    0,
    Math.min(
      80,
      Math.floor(Math.min(...trendBuckets.map((b) => b.slaCompliancePct), 90) / 10) * 10
    )
  );
  const slaSpan = Math.max(10, 100 - minSlaY);

  const cX = (i: number) =>
    trendBuckets.length <= 1
      ? padL + plotW / 2
      : padL + (i / (trendBuckets.length - 1)) * plotW;

  const cYVol = (v: number) => padT + plotH - (v / volCeil) * plotH;
  const cYSla = (pct: number) =>
    padT + plotH - ((Math.max(minSlaY, Math.min(100, pct)) - minSlaY) / slaSpan) * plotH;

  const trendStride = Math.max(1, Math.ceil(trendBuckets.length / 6));
  const hoveredTrend = hoveredTrendIdx !== null ? trendBuckets[hoveredTrendIdx] : null;

  if (tickets.length === 0) {
    return (
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
        <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
          No Tickets Available
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Load or sync Freshservice ticket records to view the Executive Dashboard.
        </p>
      </div>
    );
  }

  const postureLabel =
    comparisonContext.slaPct >= 90
      ? 'SLA On Target'
      : comparisonContext.slaPct >= 80
        ? 'SLA Watch'
        : 'SLA Below Target';

  const activeScopeSummary =
    scopeMode === 'period' && activeBucket
      ? `${activeBucket.label} (${activeBucket.startDate} to ${activeBucket.endDate}) · ${groupFilter === 'All' ? activeScopeLabel : groupFilter}`
      : `All History (${allBuckets.length} ${granularity}s) · ${groupFilter === 'All' ? activeScopeLabel : groupFilter}`;

  return (
    <div className="space-y-8">
      {/* Minimal Executive Scope & Period Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-[#0B2545] dark:text-sky-300">
              Executive Dashboard
            </span>
            <span aria-hidden="true">·</span>
            <span>{groupFilter === 'All' ? activeScopeLabel : groupFilter}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-medium ${
                comparisonContext.slaPct >= 90
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : comparisonContext.slaPct >= 80
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-[#B91C1C] dark:text-red-400'
              }`}
            >
              {postureLabel}
            </span>
          </div>
          <h2 className="mt-1 text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-50">
            IT Service Delivery &amp; SLA Posture
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Cadence Switcher */}
          <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
            {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGranularity(g);
                  setSelectedPeriodKey(null);
                  setHoveredTrendIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  granularity === g
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
              </button>
            ))}
          </div>

          {/* Period Navigation */}
          {scopeMode === 'period' && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={activeBucketIdx <= 0}
                onClick={() => {
                  if (activeBucketIdx > 0) {
                    setSelectedPeriodKey(allBuckets[activeBucketIdx - 1].key);
                  }
                }}
                aria-label={`Previous ${granularity}`}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <select
                aria-label={`Select ${granularity}`}
                value={activeBucket?.key ?? ''}
                onChange={(e) => setSelectedPeriodKey(e.target.value)}
                className="text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-100"
              >
                {allBuckets.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.label}
                    {b.key === defaultCurrentKey ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={activeBucketIdx < 0 || activeBucketIdx >= allBuckets.length - 1}
                onClick={() => {
                  if (activeBucketIdx < allBuckets.length - 1) {
                    setSelectedPeriodKey(allBuckets[activeBucketIdx + 1].key);
                  }
                }}
                aria-label={`Next ${granularity}`}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {!isViewingCurrent && defaultCurrentKey && (
                <button
                  type="button"
                  onClick={() => setSelectedPeriodKey(defaultCurrentKey)}
                  className="px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Current
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setScopeMode((prev) => (prev === 'period' ? 'all' : 'period'))}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'all'
                ? 'bg-[#0B2545] dark:bg-sky-600 text-white border-[#0B2545] dark:border-sky-500'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {scopeMode === 'all' ? 'All History' : 'Period View'}
          </button>

          <button
            type="button"
            aria-pressed={compareTrends}
            onClick={() => setCompareTrends((prev) => !prev)}
            title="Toggle period-over-period comparisons"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              compareTrends
                ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>

          <select
            aria-label="Filter Executive Dashboard by group"
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setSelectedPeriodKey(null);
            }}
            className="text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200"
          >
            <option value="All">All Groups</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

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
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#0B2545] text-white hover:bg-[#13315C] dark:bg-sky-600 dark:hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Explore Tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Top-Level Executive KPI Summary */}
      <ExecutiveKpiSummary
        tickets={scopedTickets}
        previousTickets={comparisonContext.previousTickets}
        comparisonLabel={comparisonContext.comparisonLabel}
        comparisonSuffix={comparisonContext.comparisonSuffix}
        scopeSummary={activeScopeSummary}
        drillGroup={drillGroup}
        drillPeriodKey={drillPeriodKey}
        drillGranularity={drillGranularity}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* Row 2: Strategic Trajectory & Leadership Risk Highlights (7 / 5) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Delivery & SLA Trajectory */}
        <section
          aria-label="Service Delivery Trajectory"
          className="xl:col-span-7 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                {trajectoryMode === 'volume'
                  ? `Service Intake vs Resolution (${trendBuckets.length} ${granularity}s)`
                  : `SLA Attainment Trajectory (${trendBuckets.length} ${granularity}s)`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {trajectoryMode === 'volume'
                  ? 'Track whether closure capacity keeps pace with incoming demand'
                  : 'Period-by-period SLA compliance against the 90% service objective'}
              </p>
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
              <button
                type="button"
                onClick={() => setTrajectoryMode('volume')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trajectoryMode === 'volume'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Throughput
              </button>
              <button
                type="button"
                onClick={() => setTrajectoryMode('sla')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trajectoryMode === 'sla'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                SLA %
              </button>
            </div>
          </div>

          {trendBuckets.length > 0 && (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto overflow-visible">
              {trajectoryMode === 'volume' ? (
                <>
                  {[0, 0.5, 1].map((t) => {
                    const y = padT + plotH * (1 - t);
                    return (
                      <g key={t}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          strokeWidth="1"
                          className="stroke-slate-200 dark:stroke-slate-800"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                        >
                          {Math.round(volCeil * t)}
                        </text>
                      </g>
                    );
                  })}

                  {trendBuckets.length > 1 && (
                    <>
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-[#0B2545] dark:stroke-sky-400"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYVol(b.createdCount)}`)
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-[#16A34A] dark:stroke-emerald-500"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYVol(b.resolvedCount)}`)
                          .join(' ')}
                      />
                      {compareTrends && (
                        <polyline
                          fill="none"
                          strokeWidth="1.5"
                          strokeDasharray="4 3"
                          className="stroke-slate-400 dark:stroke-slate-500"
                          points={trendBuckets
                            .map((_, i) => {
                              const prev = trendPrevBuckets[i];
                              return prev ? `${cX(i)},${cYVol(prev.createdCount)}` : null;
                            })
                            .filter(Boolean)
                            .join(' ')}
                        />
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {[minSlaY, Math.round((minSlaY + 100) / 2), 100].map((val) => {
                    const y = cYSla(val);
                    return (
                      <g key={val}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          strokeWidth="1"
                          className="stroke-slate-200 dark:stroke-slate-800"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                        >
                          {val}%
                        </text>
                      </g>
                    );
                  })}

                  {/* 90% Target Threshold Line */}
                  <line
                    x1={padL}
                    y1={cYSla(90)}
                    x2={chartW - padR}
                    y2={cYSla(90)}
                    strokeWidth="1.25"
                    strokeDasharray="4 3"
                    className="stroke-amber-500/80 dark:stroke-amber-400/70"
                  />
                  <text
                    x={chartW - padR}
                    y={cYSla(90) - 4}
                    textAnchor="end"
                    className="fill-amber-700 dark:fill-amber-400 text-[9px] font-mono tabular-nums"
                  >
                    90% target
                  </text>

                  {trendBuckets.length > 1 && (
                    <>
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-[#0B2545] dark:stroke-sky-400"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYSla(b.slaCompliancePct)}`)
                          .join(' ')}
                      />
                      {compareTrends && (
                        <polyline
                          fill="none"
                          strokeWidth="1.5"
                          strokeDasharray="4 3"
                          className="stroke-slate-400 dark:stroke-slate-500"
                          points={trendBuckets
                            .map((_, i) => {
                              const prev = trendPrevBuckets[i];
                              return prev ? `${cX(i)},${cYSla(prev.slaCompliancePct)}` : null;
                            })
                            .filter(Boolean)
                            .join(' ')}
                        />
                      )}
                    </>
                  )}
                </>
              )}

              {trendBuckets.map((b, i) => {
                const isFocused = scopeMode === 'period' && b.key === activeBucket?.key;
                const isHovered = hoveredTrendIdx === i;
                const showLabel =
                  i % trendStride === 0 || i === trendBuckets.length - 1 || isFocused;
                const yPoint =
                  trajectoryMode === 'volume'
                    ? cYVol(b.createdCount)
                    : cYSla(b.slaCompliancePct);
                const pointWarn = trajectoryMode === 'sla' && b.slaCompliancePct < 90;

                return (
                  <g
                    key={b.key}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredTrendIdx(i)}
                    onMouseLeave={() => setHoveredTrendIdx(null)}
                    onClick={() => {
                      setScopeMode('period');
                      setSelectedPeriodKey(b.key);
                    }}
                  >
                    <rect
                      x={cX(i) - 14}
                      y={padT}
                      width={28}
                      height={plotH}
                      fill="transparent"
                    />
                    <circle
                      cx={cX(i)}
                      cy={yPoint}
                      r={isFocused || isHovered ? 4.5 : 3}
                      className={
                        pointWarn
                          ? 'fill-[#B91C1C] dark:fill-red-400 stroke-white dark:stroke-[#0F1B2E] stroke-[1.5]'
                          : isFocused
                            ? 'fill-sky-600 dark:fill-sky-300 stroke-white dark:stroke-[#0F1B2E] stroke-2'
                            : 'fill-[#0B2545] dark:fill-sky-400'
                      }
                    />
                    {showLabel && (
                      <text
                        x={cX(i)}
                        y={chartH - 5}
                        textAnchor="middle"
                        className={`text-[10px] font-mono tabular-nums ${
                          isFocused
                            ? 'fill-sky-700 dark:fill-sky-300 font-semibold'
                            : 'fill-slate-500 dark:fill-slate-400'
                        }`}
                      >
                        {granularity === 'week' ? b.key.slice(5) : b.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              {trajectoryMode === 'volume' ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-[#0B2545] dark:bg-sky-400 inline-block" />
                    Intake
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-[#16A34A] dark:bg-emerald-500 inline-block" />
                    Resolved
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#0B2545] dark:bg-sky-400 inline-block" />
                  SLA Compliance %
                </span>
              )}
              {compareTrends && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-slate-400 inline-block" />
                  Prior Period
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {hoveredTrend
                ? `${hoveredTrend.label} · ${hoveredTrend.createdCount} in / ${hoveredTrend.resolvedCount} out · ${hoveredTrend.slaCompliancePct}% SLA`
                : 'Click any period point to focus'}
            </span>
          </div>
        </section>

        {/* Right: Leadership Highlights & Risk Watch */}
        <section
          aria-label="Leadership Highlights and Risks"
          className="xl:col-span-5 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                  Executive Risk &amp; Highlight Brief
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  High-priority operational shifts requiring leadership awareness
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {executiveHighlights.length} signals
              </span>
            </div>

            {executiveHighlights.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Service levels and demand volume are operating within normal expectations.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {executiveHighlights.map((item) => (
                  <div key={item.id} className="py-3.5 first:pt-3 last:pb-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          item.severity === 'critical'
                            ? 'text-[#B91C1C] dark:text-red-400'
                            : item.severity === 'warning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : item.severity === 'positive'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {item.metricLabel}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {item.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.detail}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onDrillToExplorer({
                          ...item.patch,
                          group: item.patch.group ?? drillGroup,
                          periodKey: item.patch.periodKey ?? drillPeriodKey,
                          periodGranularity: drillGranularity,
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0B2545] dark:text-sky-400 hover:underline pt-0.5 cursor-pointer"
                    >
                      Inspect tickets
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 3: Support Group Accountability Scorecard & Demand Mix (7 / 5) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Group Accountability Scorecard */}
        <section
          aria-label="Support Group Performance Scorecard"
          className="xl:col-span-7 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Support Group Scorecard
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                SLA attainment, backlog pressure, and resolution speed by group
              </p>
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
              {(
                [
                  {id: 'sla_risk', label: 'SLA Risk'},
                  {id: 'volume', label: 'Volume'},
                  {id: 'backlog', label: 'Backlog'},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScorecardSort(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scorecardSort === tab.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {groupScorecard.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
              No group records in the selected period.
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Group</th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">
                      Intake
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">
                      Open (&gt;48h)
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">
                      Median Res.
                    </th>
                    <th className="py-2.5 pl-2.5 text-right font-medium whitespace-nowrap">
                      SLA Attainment
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {groupScorecard.map((row) => {
                    const slaStatusText =
                      row.slaPct >= 90
                        ? 'On Target'
                        : row.slaPct >= 80
                          ? 'Watch'
                          : 'At Risk';
                    const slaStatusClass =
                      row.slaPct >= 90
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.slaPct >= 80
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-[#B91C1C] dark:text-red-400';

                    return (
                      <tr
                        key={row.group}
                        onClick={() =>
                          onDrillToExplorer({
                            group: row.group,
                            periodKey: drillPeriodKey,
                            periodGranularity: drillGranularity,
                          })
                        }
                        className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
                      >
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-300">
                          {row.group}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                          {row.total}
                          {row.volPct !== null && (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                row.volPct > 0
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {row.volPct >= 0 ? `+${row.volPct}%` : `${row.volPct}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row.openCount}
                          {row.aging48h > 0 && (
                            <span className="ml-1 text-[11px] text-amber-700 dark:text-amber-400">
                              ({row.aging48h})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row.medianResHours !== null ? formatHours(row.medianResHours) : '—'}
                        </td>
                        <td
                          className={`py-2.5 pl-2.5 text-right font-mono tabular-nums whitespace-nowrap font-medium ${slaStatusClass}`}
                        >
                          {row.slaPct}%{' '}
                          <span className="font-sans text-[11px] font-normal">
                            · {slaStatusText}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
            <span>{groupScorecard.length} active groups</span>
            <span>Click any group row to inspect tickets</span>
          </div>
        </section>

        {/* Right: Demand & Backlog Composition */}
        <section
          aria-label="Demand and Backlog Composition"
          className="xl:col-span-5 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Demand &amp; Backlog Mix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Where ticket volume and SLA exposure concentrate
              </p>
            </div>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
              {(
                [
                  {id: 'category', label: 'Category'},
                  {id: 'priority', label: 'Priority'},
                  {id: 'aging', label: 'Aging'},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMixMode(tab.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mixMode === tab.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {mixRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
              No records in scope.
            </div>
          ) : (
            <div className="space-y-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {mixRows.map((row) => (
                <button
                  key={row.label}
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      ...row.patch,
                      group: drillGroup,
                      periodKey: drillPeriodKey,
                      periodGranularity: drillGranularity,
                    })
                  }
                  className="w-full text-left group cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-sky-700 dark:group-hover:text-sky-300 truncate">
                      {row.label}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                      <strong className="text-slate-900 dark:text-slate-100">{row.count}</strong>{' '}
                      <span
                        className={
                          row.slaWarn
                            ? 'text-[#B91C1C] dark:text-red-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        ({row.detail})
                      </span>
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="w-full h-1.5 rounded-full overflow-hidden block"
                  >
                    <rect
                      x={0}
                      y={0}
                      width={100}
                      height={6}
                      rx={3}
                      className="fill-slate-100 dark:fill-slate-800"
                    />
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(4, Math.min(100, row.sharePct))}
                      height={6}
                      rx={3}
                      className={
                        row.slaWarn
                          ? 'fill-[#B91C1C] dark:fill-red-500 group-hover:fill-red-700 dark:group-hover:fill-red-400 transition-colors'
                          : 'fill-[#0B2545] dark:fill-sky-500 group-hover:fill-sky-700 dark:group-hover:fill-sky-400 transition-colors'
                      }
                    />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
