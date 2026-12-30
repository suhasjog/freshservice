import React, {useMemo, useState} from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  Lock,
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
import {isTicketActiveStatus, isTicketClosedStatus} from '../../utils/ticketStatus';
import type {HygieneFilterKind, HygieneOpenAgeBucket} from '../../utils/ticketHygiene';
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
    | 'breached_open'
    | '0_10d'
    | '11_30d'
    | '0_30d'
    | '31_60d'
    | '61_90d'
    | 'over_90d';
  priority?: string;
  priorityGroup?: 'all' | 'urgent_high' | 'medium_low';
  type?: string;
  category?: string;
  source?: string;
  station?: string;
  battalion?: string;
  slaOnly?: 'all' | 'breached' | 'met';
  hygieneFilter?: HygieneFilterKind;
  hygieneAgeBucket?: HygieneOpenAgeBucket;
  periodKey?: string;
  resolvedPeriodKey?: string;
  periodGranularity?: Granularity;
  dateRange?: {
    startDate: string;
    endDate: string;
    field: 'created' | 'resolved';
    label: string;
  };
}

interface ExecutiveDashboardViewProps {
  tickets: TicketRecord[];
  activeScopeLabel: string;
  selectedDepartment?: string;
  onChangeDepartment?: (dept: string) => void;
  canViewAllDepartments?: boolean;
  allowedDepartments?: string[];
  departmentSelector?: React.ReactNode;
  onInspectTicket?: (ticket: TicketRecord) => void;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
}

type TrajectoryMode = 'volume' | 'sla';
type MixMode = 'category' | 'priority' | 'aging';
type ScorecardSort = 'sla_risk' | 'volume' | 'backlog';

export const ExecutiveDashboardView: React.FC<ExecutiveDashboardViewProps> = ({
  tickets,
  activeScopeLabel,
  selectedDepartment,
  onChangeDepartment,
  canViewAllDepartments = true,
  allowedDepartments,
  departmentSelector,
  onDrillToExplorer,
}) => {
  const groups = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tickets) {
      const clean = (t.group || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    if (allowedDepartments) {
      for (const dept of allowedDepartments) {
        const clean = dept.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!map.has(key)) map.set(key, clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [tickets, allowedDepartments]);

  const isDepartmentLocked = !canViewAllDepartments && groups.length <= 1;

  // Executive scope defaults to Current Month + Period-over-Period Comparison
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [scopeMode, setScopeMode] = useState<'period' | 'all'>('period');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [compareTrends, setCompareTrends] = useState<boolean>(true);
  const [internalGroupFilter, setInternalGroupFilter] = useState<string>('All');
  const rawGroupFilter = selectedDepartment ?? internalGroupFilter;
  const groupFilter = isDepartmentLocked && groups.length === 1 ? groups[0] : rawGroupFilter;
  const setGroupFilter = (next: string) => {
    setInternalGroupFilter(next);
    onChangeDepartment?.(next);
  };

  // Strategic chart & scorecard controls
  const [trajectoryMode, setTrajectoryMode] = useState<TrajectoryMode>('volume');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [scorecardSort, setScorecardSort] = useState<ScorecardSort>('sla_risk');
  const [mixMode, setMixMode] = useState<MixMode>('category');

  const groupScopedAllTickets = useMemo(() => {
    if (groupFilter === 'All') return tickets;
    const target = groupFilter.trim().toLowerCase();
    return tickets.filter((t) => (t.group || '').trim().toLowerCase() === target);
  }, [tickets, groupFilter]);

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
      const open = list.filter((t) => isTicketActiveStatus(t.status));
      const aging48h = open.filter(
        (t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000
      ).length;
      const breached = list.filter((t) => t.slaBreached).length;
      const slaPct = total > 0 ? Number((((total - breached) / total) * 100).toFixed(1)) : 100;
      const resHours = list
        .filter((t) => isTicketClosedStatus(t.status))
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
    const active = scopedTickets.filter((t) => isTicketActiveStatus(t.status));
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
      <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-10 text-center space-y-2">
        <h2 className="text-base font-display font-semibold text-md-on-surface">
          No Tickets Available
        </h2>
        <p className="text-xs text-md-on-surface-variant">
          {canViewAllDepartments
            ? 'Load or sync Freshservice ticket records to view the Executive Dashboard.'
            : `No Freshservice ticket records are currently available for ${activeScopeLabel}.`}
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
          <div className="flex flex-wrap items-center gap-2 text-xs text-md-on-surface-variant">
            <span className="font-semibold text-md-primary">
              {groupFilter === 'All' ? 'Executive Dashboard' : `Executive Dashboard - ${groupFilter}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {groupFilter === 'All'
                ? canViewAllDepartments
                  ? 'All Departments'
                  : 'Assigned Departments'
                : groupFilter}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-medium ${
                comparisonContext.slaPct >= 90
                  ? 'text-md-tertiary'
                  : comparisonContext.slaPct >= 80
                    ? 'text-md-warning'
                    : 'text-md-error'
              }`}
            >
              {postureLabel}
            </span>
          </div>
          <h2 className="mt-1 text-2xl font-display font-bold tracking-tight text-md-on-surface">
            {groupFilter === 'All'
              ? 'IT Service Delivery & SLA Posture'
              : `${groupFilter} Service Delivery & SLA Posture`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Cadence Switcher */}
          <div className="inline-flex items-center gap-0.5 p-1 bg-md-surface-container rounded-full">
            {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGranularity(g);
                  setSelectedPeriodKey(null);
                  setHoveredTrendIdx(null);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  granularity === g
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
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
                className="p-1.5 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-low disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <select
                aria-label={`Select ${granularity}`}
                value={activeBucket?.key ?? ''}
                onChange={(e) => setSelectedPeriodKey(e.target.value)}
                className="text-xs font-medium bg-md-surface-lowest border border-md-outline-variant rounded-full px-3 py-1.5 text-md-on-surface"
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
                className="p-1.5 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-low disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {!isViewingCurrent && defaultCurrentKey && (
                <button
                  type="button"
                  onClick={() => setSelectedPeriodKey(defaultCurrentKey)}
                  className="px-3 py-1.5 text-xs font-medium text-md-on-primary-container bg-md-primary-container rounded-full whitespace-nowrap shrink-0 cursor-pointer hover:brightness-95"
                >
                  Current
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setScopeMode((prev) => (prev === 'period' ? 'all' : 'period'))}
            className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'all'
                ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                : 'bg-md-surface-lowest text-md-on-surface border-md-outline-variant hover:bg-md-surface-low'
            }`}
          >
            {scopeMode === 'all' ? 'All History' : 'Period View'}
          </button>

          <button
            type="button"
            aria-pressed={compareTrends}
            onClick={() => setCompareTrends((prev) => !prev)}
            title="Toggle period-over-period comparisons"
            className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              compareTrends
                ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                : 'bg-md-surface-lowest text-md-on-surface-variant border-md-outline-variant hover:bg-md-surface-low'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>

          {departmentSelector ? (
            departmentSelector
          ) : isDepartmentLocked ? (
            <span
              title="Scoped to your assigned department"
              className="inline-flex items-center gap-1.5 text-xs font-medium bg-md-surface-container/75 border border-md-outline-variant/80 rounded-full px-3 py-1.5 text-md-on-surface-variant whitespace-nowrap"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span className="max-w-[180px] truncate">{groups[0] ?? activeScopeLabel}</span>
            </span>
          ) : (
            <select
              aria-label="Filter Executive Dashboard by department"
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setSelectedPeriodKey(null);
              }}
              className="text-xs font-medium bg-md-surface-lowest border border-md-outline-variant rounded-full px-3 py-1.5 text-md-on-surface"
            >
              {(canViewAllDepartments || groups.length > 1) && (
                <option value="All">
                  {canViewAllDepartments
                    ? 'All Departments'
                    : `All Assigned Departments (${groups.length})`}
                </option>
              )}
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}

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
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            Explore Tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Top-Level Executive KPI Summary */}
      <ExecutiveKpiSummary
        tickets={scopedTickets}
        trendTickets={groupScopedAllTickets}
        previousTickets={comparisonContext.previousTickets}
        comparisonLabel={comparisonContext.comparisonLabel}
        comparisonSuffix={comparisonContext.comparisonSuffix}
        scopeSummary={activeScopeSummary}
        drillGroup={drillGroup}
        drillPeriodKey={drillPeriodKey}
        drillGranularity={granularity}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* Row 2: Strategic Trajectory & Leadership Risk Highlights (7 / 5) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Delivery & SLA Trajectory */}
        <section
          aria-label="Service Delivery Trajectory"
          className="xl:col-span-7 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 flex flex-col justify-between space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-md-on-surface">
                {trajectoryMode === 'volume'
                  ? `Service Intake vs Resolution (${trendBuckets.length} ${granularity}s)`
                  : `SLA Attainment Trajectory (${trendBuckets.length} ${granularity}s)`}
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                {trajectoryMode === 'volume'
                  ? 'Track whether closure capacity keeps pace with incoming demand'
                  : 'Period-by-period SLA compliance against the 90% service objective'}
              </p>
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 bg-md-surface-container rounded-full">
              <button
                type="button"
                onClick={() => setTrajectoryMode('volume')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trajectoryMode === 'volume'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Throughput
              </button>
              <button
                type="button"
                onClick={() => setTrajectoryMode('sla')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trajectoryMode === 'sla'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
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
                          className="stroke-md-outline-variant/40"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-md-on-surface-variant text-[10px] font-mono tabular-nums"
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
                        className="stroke-md-primary"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYVol(b.createdCount)}`)
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-md-tertiary"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYVol(b.resolvedCount)}`)
                          .join(' ')}
                      />
                      {compareTrends && (
                        <polyline
                          fill="none"
                          strokeWidth="1.5"
                          strokeDasharray="4 3"
                          className="stroke-md-outline"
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
                          className="stroke-md-outline-variant/40"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-md-on-surface-variant text-[10px] font-mono tabular-nums"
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
                    className="stroke-md-warning"
                  />
                  <text
                    x={chartW - padR}
                    y={cYSla(90) - 4}
                    textAnchor="end"
                    className="fill-md-warning text-[9px] font-mono tabular-nums"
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
                        className="stroke-md-primary"
                        points={trendBuckets
                          .map((b, i) => `${cX(i)},${cYSla(b.slaCompliancePct)}`)
                          .join(' ')}
                      />
                      {compareTrends && (
                        <polyline
                          fill="none"
                          strokeWidth="1.5"
                          strokeDasharray="4 3"
                          className="stroke-md-outline"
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
                          ? 'fill-md-error stroke-md-surface-lowest stroke-[1.5]'
                          : isFocused
                            ? 'fill-md-primary stroke-md-surface-lowest stroke-2'
                            : 'fill-md-primary'
                      }
                    />
                    {showLabel && (
                      <text
                        x={cX(i)}
                        y={chartH - 5}
                        textAnchor="middle"
                        className={`text-[10px] font-mono tabular-nums ${
                          isFocused
                            ? 'fill-md-primary font-semibold'
                            : 'fill-md-on-surface-variant'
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

          <div className="pt-3 border-t border-md-outline-variant/50 flex flex-wrap items-center justify-between gap-2 text-xs text-md-on-surface-variant">
            <div className="flex flex-wrap items-center gap-4">
              {trajectoryMode === 'volume' ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-md-primary inline-block" />
                    Intake
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-md-tertiary inline-block" />
                    Resolved
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-md-primary inline-block" />
                  SLA Compliance %
                </span>
              )}
              {compareTrends && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-md-outline inline-block" />
                  Prior Period
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-md-on-surface">
              {hoveredTrend
                ? `${hoveredTrend.label} · ${hoveredTrend.createdCount} in / ${hoveredTrend.resolvedCount} out · ${hoveredTrend.slaCompliancePct}% SLA`
                : 'Click any period point to focus'}
            </span>
          </div>
        </section>

        {/* Right: Leadership Highlights & Risk Watch */}
        <section
          aria-label="Leadership Highlights and Risks"
          className="xl:col-span-5 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-md-outline-variant/50">
              <div>
                <h3 className="text-sm font-display font-semibold text-md-on-surface">
                  Executive Risk &amp; Highlight Brief
                </h3>
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  High-priority operational shifts requiring leadership awareness
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-md-outline">
                {executiveHighlights.length} signals
              </span>
            </div>

            {executiveHighlights.length === 0 ? (
              <div className="py-10 text-center text-xs text-md-on-surface-variant">
                Service levels and demand volume are operating within normal expectations.
              </div>
            ) : (
              <div className="divide-y divide-md-outline-variant/40">
                {executiveHighlights.map((item) => (
                  <div key={item.id} className="py-3.5 first:pt-3 last:pb-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          item.severity === 'critical'
                            ? 'text-md-error'
                            : item.severity === 'warning'
                              ? 'text-md-warning'
                              : item.severity === 'positive'
                                ? 'text-md-tertiary'
                                : 'text-md-primary'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="font-mono tabular-nums text-md-on-surface-variant">
                        {item.metricLabel}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-md-on-surface leading-snug">
                      {item.title}
                    </div>
                    <p className="text-xs text-md-on-surface-variant leading-relaxed">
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
                      className="inline-flex items-center gap-1 text-xs font-medium text-md-primary hover:underline pt-0.5 cursor-pointer"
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
          className="xl:col-span-7 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-md-on-surface">
                Support Group Scorecard
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                SLA attainment, backlog pressure, and resolution speed by group
              </p>
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 bg-md-surface-container rounded-full">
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
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scorecardSort === tab.id
                      ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {groupScorecard.length === 0 ? (
            <div className="py-10 text-center text-xs text-md-on-surface-variant border-t border-md-outline-variant/50">
              No group records in the selected period.
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-md-outline-variant/50">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-md-outline-variant/60 text-md-on-surface-variant">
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
                <tbody className="divide-y divide-md-outline-variant/40">
                  {groupScorecard.map((row) => {
                    const slaStatusText =
                      row.slaPct >= 90
                        ? 'On Target'
                        : row.slaPct >= 80
                          ? 'Watch'
                          : 'At Risk';
                    const slaStatusClass =
                      row.slaPct >= 90
                        ? 'text-md-tertiary'
                        : row.slaPct >= 80
                          ? 'text-md-warning'
                          : 'text-md-error';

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
                        className="hover:bg-md-surface-low transition-colors cursor-pointer group"
                      >
                        <td className="py-2.5 pr-3 font-medium text-md-on-surface group-hover:text-md-primary">
                          {row.group}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-md-on-surface">
                          {row.total}
                          {row.volPct !== null && (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                row.volPct > 0
                                  ? 'text-md-on-surface-variant'
                                  : 'text-md-tertiary'
                              }`}
                            >
                              {row.volPct >= 0 ? `+${row.volPct}%` : `${row.volPct}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-md-on-surface-variant">
                          {row.openCount}
                          {row.aging48h > 0 && (
                            <span className="ml-1 text-[11px] text-md-warning">
                              ({row.aging48h})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-md-on-surface-variant">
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

          <div className="pt-2 border-t border-md-outline-variant/50 text-xs text-md-on-surface-variant flex items-center justify-between gap-2">
            <span>
              {groupScorecard.length} active {groupScorecard.length === 1 ? 'group' : 'groups'}
            </span>
            <span>Click any group row to inspect tickets</span>
          </div>
        </section>

        {/* Right: Demand & Backlog Composition */}
        <section
          aria-label="Demand and Backlog Composition"
          className="xl:col-span-5 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-semibold text-md-on-surface">
                Demand &amp; Backlog Mix
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Where ticket volume and SLA exposure concentrate
              </p>
            </div>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full">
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
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mixMode === tab.id
                      ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {mixRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-md-on-surface-variant border-t border-md-outline-variant/50">
              No records in scope.
            </div>
          ) : (
            <div className="space-y-3.5 pt-2 border-t border-md-outline-variant/50">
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
                    <span className="font-medium text-md-on-surface group-hover:text-md-primary truncate">
                      {row.label}
                    </span>
                    <span className="font-mono tabular-nums text-md-on-surface-variant shrink-0">
                      <strong className="text-md-on-surface">{row.count}</strong>{' '}
                      <span
                        className={
                          row.slaWarn
                            ? 'text-md-error'
                            : 'text-md-on-surface-variant'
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
                      className="fill-md-surface-container"
                    />
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(4, Math.min(100, row.sharePct))}
                      height={6}
                      rx={3}
                      className={
                        row.slaWarn
                          ? 'fill-md-error transition-opacity group-hover:opacity-85'
                          : 'fill-md-primary transition-opacity group-hover:opacity-85'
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
