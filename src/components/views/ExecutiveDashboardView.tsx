import React, {useMemo, useState} from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react';
import type {Granularity, TicketRecord} from '../../types/ticket';
import {
  buildAgentWorkloadMatrix,
  buildPeriodBuckets,
  findDefaultCurrentPeriodKey,
  formatHours,
  mean,
  slicePeriodWindow,
} from '../../utils/analytics';
import {PeriodNavigatorBar} from '../ui/PeriodNavigatorBar';
import {getDefaultWindowSize, PeriodWindowControl} from '../ui/PeriodWindowControl';

export interface ExecutiveDrilldownPatch {
  group?: string;
  agent?: string;
  status?: string;
  statusGroup?: 'all' | 'active' | 'closed';
  agingBucket?: 'all' | 'over_48h' | 'over_7d' | 'breached_open';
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
  onInspectTicket: (ticket: TicketRecord) => void;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
}

type BreakdownDimension = 'department' | 'agent' | 'status';
type PriorityQuickFilter = 'all' | 'urgent_high' | 'medium_low';
type QueueQuickFilter = 'all' | 'active' | 'breached';
type TypeQuickFilter = 'all' | 'Incident' | 'Service Request' | 'Problem' | 'Change';
type CapacityTierFilter = 'all' | 'overloaded' | 'balanced' | 'underloaded';

function matchesPriorityQuick(t: TicketRecord, filter: PriorityQuickFilter): boolean {
  if (filter === 'all') return true;
  const isHigh = t.priority === 'Urgent' || t.priority === 'High';
  return filter === 'urgent_high' ? isHigh : !isHigh;
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const start = {x: cx + r * Math.cos(rad(endAngleDeg)), y: cy + r * Math.sin(rad(endAngleDeg))};
  const end = {x: cx + r * Math.cos(rad(startAngleDeg)), y: cy + r * Math.sin(rad(startAngleDeg))};
  const largeArc = endAngleDeg - startAngleDeg <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const ExecutiveDashboardView: React.FC<ExecutiveDashboardViewProps> = ({
  tickets,
  activeScopeLabel,
  onInspectTicket,
  onDrillToExplorer,
}) => {
  const departments = useMemo(
    () => Array.from(new Set(tickets.map((t) => t.group))).sort((a, b) => a.localeCompare(b)),
    [tickets]
  );

  // Headline Overview: Service Operations & Risk Overview department & period focus
  const [headlineDept, setHeadlineDept] = useState<string>('All');
  const [execGranularity, setExecGranularity] = useState<Granularity>('week');
  const [execScopeMode, setExecScopeMode] = useState<'period' | 'all'>('period');
  const [execPeriodKey, setExecPeriodKey] = useState<string | null>(null);
  const [execCompareTrends, setExecCompareTrends] = useState<boolean>(true);

  // Widget 1: Service Demand & Status Portfolio
  const [breakdownDim, setBreakdownDim] = useState<BreakdownDimension>('department');
  const [w1Dept, setW1Dept] = useState<string>('All');
  const [w1Priority, setW1Priority] = useState<PriorityQuickFilter>('all');
  const [w1Queue, setW1Queue] = useState<QueueQuickFilter>('all');
  const [w1ShowAll, setW1ShowAll] = useState<boolean>(false);
  const [hoveredStatusSlice, setHoveredStatusSlice] = useState<string | null>(null);
  const [hoveredBreakdownRow, setHoveredBreakdownRow] = useState<string | null>(null);

  // Widget 2: Backlog Aging & SLA Risk
  const [w2Dept, setW2Dept] = useState<string>('All');
  const [w2Priority, setW2Priority] = useState<PriorityQuickFilter>('all');

  // Widget 3: Opened vs. Resolved Throughput
  const [trendGranularity, setTrendGranularity] = useState<Granularity>('week');
  const [w3WindowSize, setW3WindowSize] = useState<number>(12);
  const [w3WindowOffset, setW3WindowOffset] = useState<number>(0);
  const [w3Dept, setW3Dept] = useState<string>('All');
  const [w3Type, setW3Type] = useState<TypeQuickFilter>('all');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  // Widget 4: Workforce Workload & Capacity Balance
  const [w4Dept, setW4Dept] = useState<string>('All');
  const [w4Tier, setW4Tier] = useState<CapacityTierFilter>('all');
  const [w4ShowAll, setW4ShowAll] = useState<boolean>(false);

  // Widget 5: Strategic Demand Horizon
  const [timeGranularity, setTimeGranularity] = useState<Granularity>('week');
  const [w5WindowSize, setW5WindowSize] = useState<number>(12);
  const [w5WindowOffset, setW5WindowOffset] = useState<number>(0);
  const [w5Dept, setW5Dept] = useState<string>('All');
  const [w5Priority, setW5Priority] = useState<PriorityQuickFilter>('all');
  const [w5Type, setW5Type] = useState<TypeQuickFilter>('all');
  const [hoveredTimeIdx, setHoveredTimeIdx] = useState<number | null>(null);

  const execAllBuckets = useMemo(
    () => buildPeriodBuckets(tickets, execGranularity),
    [tickets, execGranularity]
  );

  const execDefaultCurrentKey = useMemo(
    () => findDefaultCurrentPeriodKey(execAllBuckets, execGranularity),
    [execAllBuckets, execGranularity]
  );

  const execActiveBucket = useMemo(() => {
    if (execAllBuckets.length === 0) return null;
    if (execPeriodKey) {
      const matched = execAllBuckets.find((b) => b.key === execPeriodKey);
      if (matched) return matched;
    }
    if (execDefaultCurrentKey) {
      const curr = execAllBuckets.find((b) => b.key === execDefaultCurrentKey);
      if (curr) return curr;
    }
    return execAllBuckets[execAllBuckets.length - 1];
  }, [execAllBuckets, execPeriodKey, execDefaultCurrentKey]);

  const execActiveIdx = useMemo(
    () => (execActiveBucket ? execAllBuckets.findIndex((b) => b.key === execActiveBucket.key) : -1),
    [execAllBuckets, execActiveBucket]
  );

  const execPrevBucket = useMemo(
    () => (execActiveIdx > 0 ? execAllBuckets[execActiveIdx - 1] : null),
    [execAllBuckets, execActiveIdx]
  );

  const execBaseTickets = useMemo(() => {
    if (execScopeMode === 'period' && execActiveBucket) {
      return execActiveBucket.tickets;
    }
    return tickets;
  }, [tickets, execScopeMode, execActiveBucket]);

  const handleChangeExecGranularity = (next: Granularity) => {
    setExecGranularity(next);
    setExecPeriodKey(null);
    setTrendGranularity(next);
    setW3WindowSize(getDefaultWindowSize(next));
    setW3WindowOffset(0);
    setTimeGranularity(next);
    setW5WindowSize(getDefaultWindowSize(next));
    setW5WindowOffset(0);
    setHoveredTrendIdx(null);
    setHoveredTimeIdx(null);
  };

  // Executive Headline KPIs
  const handleHeadlineDeptChange = (nextDept: string) => {
    setHeadlineDept(nextDept);
    setW1Dept(nextDept);
    setW2Dept(nextDept);
    setW3Dept(nextDept);
    setW4Dept(nextDept);
    setW5Dept(nextDept);
    setW1ShowAll(false);
    setW4ShowAll(false);
    setW3WindowOffset(0);
    setW5WindowOffset(0);
    setHoveredStatusSlice(null);
    setHoveredBreakdownRow(null);
    setHoveredTrendIdx(null);
    setHoveredTimeIdx(null);
  };

  const headlineTickets = useMemo(
    () => (headlineDept === 'All' ? execBaseTickets : execBaseTickets.filter((t) => t.group === headlineDept)),
    [execBaseTickets, headlineDept]
  );

  const execHeadline = useMemo(() => {
    const computeMetrics = (list: TicketRecord[]) => {
      const total = list.length;
      const active = list.filter((t) => t.status === 'Open' || t.status === 'Pending');
      const breached = list.filter((t) => t.slaBreached);
      const slaPct = total > 0 ? Number((((total - breached.length) / total) * 100).toFixed(1)) : 100;
      const nowMs = Date.now();
      const longAging = active.filter(
        (t) => nowMs - new Date(t.createdAt).getTime() > 7 * 24 * 3600_000
      ).length;
      return {
        total,
        activeCount: active.length,
        breachedCount: breached.length,
        slaPct,
        longAging,
      };
    };

    const current = computeMetrics(headlineTickets);
    let prevDelta: {
      label: string;
      totalDiff: number;
      activeDiff: number;
      slaDiffPts: number;
      agingDiff: number;
    } | null = null;

    if (execScopeMode === 'period' && execCompareTrends && execPrevBucket) {
      const prevList =
        headlineDept === 'All'
          ? execPrevBucket.tickets
          : execPrevBucket.tickets.filter((t) => t.group === headlineDept);
      const prev = computeMetrics(prevList);
      prevDelta = {
        label: execPrevBucket.label,
        totalDiff: current.total - prev.total,
        activeDiff: current.activeCount - prev.activeCount,
        slaDiffPts: Number((current.slaPct - prev.slaPct).toFixed(1)),
        agingDiff: current.longAging - prev.longAging,
      };
    }

    return {
      ...current,
      prevDelta,
    };
  }, [headlineTickets, execScopeMode, execCompareTrends, execPrevBucket, headlineDept]);

  // --- Widget 1 Data ---
  const w1Tickets = useMemo(() => {
    return execBaseTickets.filter((t) => {
      if (w1Dept !== 'All' && t.group !== w1Dept) return false;
      if (!matchesPriorityQuick(t, w1Priority)) return false;
      if (w1Queue === 'active' && t.status !== 'Open' && t.status !== 'Pending') return false;
      if (w1Queue === 'breached' && !t.slaBreached) return false;
      return true;
    });
  }, [execBaseTickets, w1Dept, w1Priority, w1Queue]);

  const breakdownData = useMemo(() => {
    const buildRows = (getter: (t: TicketRecord) => string, orderOverride?: string[]) => {
      const map = new Map<string, {label: string; total: number; active: number; closed: number}>();
      for (const t of w1Tickets) {
        const key = getter(t) || 'Unspecified';
        const row = map.get(key) || {label: key, total: 0, active: 0, closed: 0};
        row.total += 1;
        if (t.status === 'Open' || t.status === 'Pending') row.active += 1;
        else row.closed += 1;
        map.set(key, row);
      }

      const rows = Array.from(map.values()).map((r) => ({
        ...r,
        sharePct: w1Tickets.length > 0 ? Number(((r.total / w1Tickets.length) * 100).toFixed(0)) : 0,
      }));

      if (orderOverride) {
        return rows.sort(
          (a, b) => (orderOverride.indexOf(a.label) >>> 0) - (orderOverride.indexOf(b.label) >>> 0)
        );
      }
      return rows.sort((a, b) => b.total - a.total);
    };

    return {
      department: buildRows((t) => t.group),
      category: buildRows((t) => t.category),
      agent: buildRows((t) => t.agent),
      status: buildRows((t) => t.status, ['Open', 'Pending', 'Resolved', 'Closed']),
    };
  }, [w1Tickets]);

  const isDeptFocusedCategoryView = breakdownDim === 'department' && w1Dept !== 'All';
  const activeBreakdownRows = isDeptFocusedCategoryView
    ? breakdownData.category
    : breakdownData[breakdownDim];
  const visibleBreakdownRows =
    breakdownDim === 'status' || w1ShowAll
      ? activeBreakdownRows
      : activeBreakdownRows.slice(0, 6);
  const maxBreakdownCount = Math.max(1, ...activeBreakdownRows.map((r) => r.total));
  const w1AxisTickUnit =
    maxBreakdownCount <= 16
      ? Math.max(1, Math.ceil(maxBreakdownCount / 4))
      : maxBreakdownCount <= 80
        ? Math.ceil(maxBreakdownCount / 20) * 5
        : Math.ceil(maxBreakdownCount / 40) * 10;
  const w1AxisMax = w1AxisTickUnit * 4;
  const w1TopLead = activeBreakdownRows[0] || null;

  const statusDonutSlices = useMemo(() => {
    const STATUS_STYLES: Record<string, {stroke: string; swatch: string}> = {
      Open: {
        stroke: 'stroke-[#B91C1C] dark:stroke-red-500',
        swatch: 'bg-[#B91C1C] dark:bg-red-500',
      },
      Pending: {
        stroke: 'stroke-[#D97706] dark:stroke-amber-500',
        swatch: 'bg-[#D97706] dark:bg-amber-500',
      },
      Resolved: {
        stroke: 'stroke-[#0B2545] dark:stroke-sky-400',
        swatch: 'bg-[#0B2545] dark:bg-sky-400',
      },
      Closed: {
        stroke: 'stroke-[#16A34A] dark:stroke-emerald-500',
        swatch: 'bg-[#16A34A] dark:bg-emerald-500',
      },
    };
    const rows = breakdownData.status;
    const total = Math.max(1, rows.reduce((acc, r) => acc + r.total, 0));
    let cursorDeg = 0;
    return rows.map((r) => {
      const spanDeg = (r.total / total) * 360;
      const isFullCircle = spanDeg >= 359.5;
      const startDeg = cursorDeg;
      const endDeg = cursorDeg + Math.max(0.5, spanDeg - (rows.length > 1 ? 1.5 : 0));
      cursorDeg += spanDeg;
      const style = STATUS_STYLES[r.label] || {
        stroke: 'stroke-slate-500 dark:stroke-slate-400',
        swatch: 'bg-slate-500 dark:bg-slate-400',
      };
      return {
        ...r,
        strokeClass: style.stroke,
        swatchClass: style.swatch,
        startDeg,
        endDeg,
        isFullCircle,
      };
    });
  }, [breakdownData.status]);

  // --- Widget 2 Data ---
  const w2Tickets = useMemo(() => {
    return execBaseTickets.filter((t) => {
      if (w2Dept !== 'All' && t.group !== w2Dept) return false;
      if (!matchesPriorityQuick(t, w2Priority)) return false;
      return true;
    });
  }, [execBaseTickets, w2Dept, w2Priority]);

  const queueAndAging = useMemo(() => {
    const nowMs = Date.now();
    const active = w2Tickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const closed = w2Tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
    const allBreached = w2Tickets.filter((t) => t.slaBreached);
    const breachedOpen = active.filter((t) => t.slaBreached);

    let freshUnder48h = 0;
    let aging2To7Days = 0;
    let agingOver7Days = 0;

    const agedQueue = active
      .map((t) => {
        const ageHours = Math.max(0, (nowMs - new Date(t.createdAt).getTime()) / 3600_000);
        if (ageHours <= 48) freshUnder48h++;
        else if (ageHours <= 7 * 24) aging2To7Days++;
        else agingOver7Days++;
        return {ticket: t, ageHours};
      })
      .sort((a, b) => {
        if (a.ticket.slaBreached !== b.ticket.slaBreached) {
          return a.ticket.slaBreached ? -1 : 1;
        }
        return b.ageHours - a.ageHours;
      });

    const topRiskTickets =
      agedQueue.length > 0
        ? agedQueue.slice(0, 3)
        : [...allBreached]
            .sort(
              (a, b) =>
                (b.resolutionHours ?? 0) - (a.resolutionHours ?? 0) ||
                new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            )
            .slice(0, 3)
            .map((t) => ({
              ticket: t,
              ageHours:
                t.resolutionHours ??
                Math.max(0, (nowMs - new Date(t.createdAt).getTime()) / 3600_000),
            }));

    return {
      total: w2Tickets.length,
      activeCount: active.length,
      closedCount: closed.length,
      allBreachedCount: allBreached.length,
      breachedOpenCount: breachedOpen.length,
      freshUnder48h,
      aging2To7Days,
      agingOver7Days,
      agingOver48h: aging2To7Days + agingOver7Days,
      topRiskTickets,
      showingClosedBreachesFallback: agedQueue.length === 0 && allBreached.length > 0,
    };
  }, [w2Tickets]);

  // --- Widget 3 Data ---
  const w3Tickets = useMemo(() => {
    return tickets.filter((t) => {
      if (w3Dept !== 'All' && t.group !== w3Dept) return false;
      if (w3Type !== 'all' && t.type !== w3Type) return false;
      return true;
    });
  }, [tickets, w3Dept, w3Type]);

  const w3AllBuckets = useMemo(
    () => buildPeriodBuckets(w3Tickets, trendGranularity),
    [w3Tickets, trendGranularity]
  );

  const w3WindowSlice = useMemo(
    () => slicePeriodWindow(w3AllBuckets, w3WindowSize, w3WindowOffset),
    [w3AllBuckets, w3WindowSize, w3WindowOffset]
  );
  const openedResolvedBuckets = w3WindowSlice.visible;
  const openedResolvedPrev = useMemo(
    () =>
      openedResolvedBuckets.map((_, i) => {
        const globalIdx = w3WindowSlice.startIdx + i;
        return globalIdx > 0 ? w3AllBuckets[globalIdx - 1] : null;
      }),
    [openedResolvedBuckets, w3WindowSlice.startIdx, w3AllBuckets]
  );

  const trendSummary = useMemo(() => {
    if (openedResolvedBuckets.length === 0) {
      return {totalOpened: 0, totalResolved: 0, netDelta: 0, clearancePct: 100};
    }
    const totalOpened = openedResolvedBuckets.reduce((acc, b) => acc + b.createdCount, 0);
    const totalResolved = openedResolvedBuckets.reduce((acc, b) => acc + b.resolvedCount, 0);
    const netDelta = totalOpened - totalResolved;
    const clearancePct =
      totalOpened > 0 ? Number(((totalResolved / totalOpened) * 100).toFixed(0)) : 100;
    return {totalOpened, totalResolved, netDelta, clearancePct};
  }, [openedResolvedBuckets]);

  // --- Widget 4 Data ---
  const w4Tickets = useMemo(() => {
    return execBaseTickets.filter((t) => {
      if (w4Dept !== 'All' && t.group !== w4Dept) return false;
      return true;
    });
  }, [execBaseTickets, w4Dept]);

  const workloadMatrix = useMemo(() => buildAgentWorkloadMatrix(w4Tickets), [w4Tickets]);
  const workloadDistribution = useMemo(() => {
    const teamAvgTickets =
      workloadMatrix.agents.length > 0
        ? mean(workloadMatrix.agents.map((a) => a.totalTickets))
        : 1;

    const allRows = workloadMatrix.agents.map((a) => {
      const loadRatioPct =
        teamAvgTickets > 0 ? Math.round((a.totalTickets / teamAvgTickets) * 100) : 100;
      const tier: 'overloaded' | 'balanced' | 'underloaded' =
        loadRatioPct > 115 ? 'overloaded' : loadRatioPct < 80 ? 'underloaded' : 'balanced';
      return {
        agent: a.agent,
        totalTickets: a.totalTickets,
        loadRatioPct,
        tier,
      };
    });

    const filteredRows =
      w4Tier === 'all' ? allRows : allRows.filter((r) => r.tier === w4Tier);

    return {
      balanceScorePct: workloadMatrix.balanceScorePct,
      teamAvgTickets: Math.round(teamAvgTickets),
      overloadedCount: allRows.filter((r) => r.tier === 'overloaded').length,
      rows: filteredRows,
    };
  }, [workloadMatrix, w4Tier]);

  const visibleWorkloadRows = w4ShowAll
    ? workloadDistribution.rows
    : workloadDistribution.rows.slice(0, 6);

  // --- Widget 5 Data ---
  const w5Tickets = useMemo(() => {
    return tickets.filter((t) => {
      if (w5Dept !== 'All' && t.group !== w5Dept) return false;
      if (!matchesPriorityQuick(t, w5Priority)) return false;
      if (w5Type !== 'all' && t.type !== w5Type) return false;
      return true;
    });
  }, [tickets, w5Dept, w5Priority, w5Type]);

  const w5AllBuckets = useMemo(
    () => buildPeriodBuckets(w5Tickets, timeGranularity),
    [w5Tickets, timeGranularity]
  );

  const w5WindowSlice = useMemo(
    () => slicePeriodWindow(w5AllBuckets, w5WindowSize, w5WindowOffset),
    [w5AllBuckets, w5WindowSize, w5WindowOffset]
  );
  const timeBuckets = w5WindowSlice.visible;
  const timePrevBuckets = useMemo(
    () =>
      timeBuckets.map((_, i) => {
        const globalIdx = w5WindowSlice.startIdx + i;
        return globalIdx > 0 ? w5AllBuckets[globalIdx - 1] : null;
      }),
    [timeBuckets, w5WindowSlice.startIdx, w5AllBuckets]
  );

  const timeAnalytics = useMemo(() => {
    if (timeBuckets.length === 0) {
      return {movingAvg: [] as number[], peak: null, latestDeltaPct: 0, avgVolume: 0};
    }
    const movingAvg = timeBuckets.map((_, i) => {
      const windowSlice = timeBuckets.slice(Math.max(0, i - 2), i + 1);
      return Number(mean(windowSlice.map((b) => b.createdCount)).toFixed(1));
    });
    const peak = [...timeBuckets].sort((a, b) => b.createdCount - a.createdCount)[0] || null;
    const latest = timeBuckets[timeBuckets.length - 1];
    const prev = timeBuckets.length > 1 ? timeBuckets[timeBuckets.length - 2] : null;
    const latestDeltaPct =
      prev && prev.createdCount > 0
        ? Number((((latest.createdCount - prev.createdCount) / prev.createdCount) * 100).toFixed(1))
        : 0;
    const avgVolume = Math.round(mean(timeBuckets.map((b) => b.createdCount)));
    return {movingAvg, peak, latestDeltaPct, avgVolume};
  }, [timeBuckets]);

  if (tickets.length === 0) {
    return (
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
        <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
          No Tickets in Current Filter Scope
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Adjust or reset the top-level filters above to view the Executive Briefing.
        </p>
      </div>
    );
  }

  // Geometry: Widget 3 Dual-Series Area+Line Chart
  const trendW = 540;
  const trendH = 210;
  const tPadL = 34;
  const tPadR = 14;
  const tPadT = 14;
  const tPadB = 30;
  const tPlotW = trendW - tPadL - tPadR;
  const tPlotH = trendH - tPadT - tPadB;
  const tMaxY = Math.max(
    10,
    ...openedResolvedBuckets.map((b) => Math.max(b.createdCount, b.resolvedCount))
  );
  const tYCeil = Math.ceil(tMaxY / 5) * 5;
  const tX = (i: number) =>
    openedResolvedBuckets.length <= 1
      ? tPadL + tPlotW / 2
      : tPadL + (i / (openedResolvedBuckets.length - 1)) * tPlotW;
  const tY = (v: number) => tPadT + tPlotH - (v / tYCeil) * tPlotH;
  const tBaselineY = tPadT + tPlotH;
  const openedAreaPath =
    openedResolvedBuckets.length > 1
      ? `M ${tX(0)},${tBaselineY} L ${openedResolvedBuckets
          .map((b, i) => `${tX(i)},${tY(b.createdCount)}`)
          .join(' L ')} L ${tX(openedResolvedBuckets.length - 1)},${tBaselineY} Z`
      : '';
  const trendLabelStride = Math.max(1, Math.ceil(openedResolvedBuckets.length / 8));

  // Geometry: Widget 5 Combo Column + Moving Average Chart
  const timeW = 920;
  const timeH = 230;
  const mPadL = 40;
  const mPadR = 18;
  const mPadT = 16;
  const mPadB = 32;
  const mPlotW = timeW - mPadL - mPadR;
  const mPlotH = timeH - mPadT - mPadB;
  const mMaxY = Math.max(10, ...timeBuckets.map((b) => b.createdCount));
  const mYCeil = Math.ceil(mMaxY / 5) * 5;
  const mStepX = mPlotW / Math.max(1, timeBuckets.length);
  const mBarW = Math.min(34, Math.max(5, mStepX * 0.52));
  const mY = (v: number) => mPadT + mPlotH - (v / mYCeil) * mPlotH;
  const timeLabelStride = Math.max(1, Math.ceil(timeBuckets.length / 12));

  const hoveredTrend = hoveredTrendIdx !== null ? openedResolvedBuckets[hoveredTrendIdx] : null;
  const hoveredTime = hoveredTimeIdx !== null ? timeBuckets[hoveredTimeIdx] : null;

  const selectExecPeriodAndEnsureVisible = (periodKey: string) => {
    setExecPeriodKey(periodKey);
    const syncWindow = (
      allBuckets: typeof w3AllBuckets,
      size: number,
      slice: typeof w3WindowSlice,
      setOffset: React.Dispatch<React.SetStateAction<number>>
    ) => {
      if (size <= 0 || allBuckets.length <= size) return;
      const idx = allBuckets.findIndex((b) => b.key === periodKey);
      if (idx < 0) return;
      if (idx < slice.startIdx) {
        const targetEnd = Math.min(allBuckets.length, idx + Math.max(1, Math.floor(size * 0.75)));
        setOffset(Math.max(0, allBuckets.length - targetEnd));
      } else if (idx >= slice.endIdx) {
        const targetEnd = Math.min(allBuckets.length, idx + Math.max(1, Math.floor(size * 0.25)));
        setOffset(Math.max(0, allBuckets.length - targetEnd));
      }
    };
    syncWindow(w3AllBuckets, w3WindowSize, w3WindowSlice, setW3WindowOffset);
    syncWindow(w5AllBuckets, w5WindowSize, w5WindowSlice, setW5WindowOffset);
  };

  const activeExecDrillPeriodKey =
    execScopeMode === 'period' && execActiveBucket ? execActiveBucket.key : undefined;
  const activeExecDrillGranularity = execScopeMode === 'period' ? execGranularity : undefined;

  return (
    <div className="space-y-8">
      {/* Top Period Focus & Trend Comparison Bar (Defaults to Current Week / Month / Quarter) */}
      <PeriodNavigatorBar
        granularity={execGranularity}
        onChangeGranularity={handleChangeExecGranularity}
        buckets={execAllBuckets}
        activeBucket={execActiveBucket}
        previousBucket={execPrevBucket}
        defaultCurrentKey={execDefaultCurrentKey}
        onSelectPeriodKey={selectExecPeriodAndEnsureVisible}
        scopeMode={execScopeMode}
        onChangeScopeMode={setExecScopeMode}
        compareTrends={execCompareTrends}
        onToggleCompareTrends={() => setExecCompareTrends((prev) => !prev)}
      />

      {/* Executive Briefing Strip (Clean, Zero Nested Boxes) */}
      <section
        aria-label="Executive Briefing Summary"
        className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#B91C1C] dark:text-red-400">
              Executive Leadership Briefing ·{' '}
              {execScopeMode === 'period' && execActiveBucket
                ? `${execActiveBucket.label} · `
                : 'All History · '}
              {headlineDept === 'All' ? activeScopeLabel : `${headlineDept} (All Widgets)`}
            </p>
            <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              Service Operations &amp; Risk Overview
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <select
                aria-label="Executive dashboard top-level department filter"
                title="Filter all Executive Dashboard widgets by department"
                value={headlineDept}
                onChange={(e) => handleHeadlineDeptChange(e.target.value)}
                className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-700 dark:text-slate-200"
              >
                <option value="All">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {headlineDept !== 'All' && (
                <button
                  type="button"
                  onClick={() => handleHeadlineDeptChange('All')}
                  className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer px-1"
                >
                  Reset
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                onDrillToExplorer({
                  group: headlineDept !== 'All' ? headlineDept : undefined,
                  periodKey: activeExecDrillPeriodKey,
                  periodGranularity: activeExecDrillGranularity,
                  statusGroup: 'all',
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0B2545] text-white hover:bg-[#13315C] dark:bg-sky-600 dark:hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Ticket Tracker
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4 Clean Unboxed Headline Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() =>
              onDrillToExplorer({
                group: headlineDept !== 'All' ? headlineDept : undefined,
                periodKey: activeExecDrillPeriodKey,
                periodGranularity: activeExecDrillGranularity,
                statusGroup: 'all',
              })
            }
            className="text-left group cursor-pointer"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Volume</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 group-hover:text-[#0B2545] dark:group-hover:text-sky-300">
              {execHeadline.total}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {execHeadline.prevDelta ? (
                <span
                  className={
                    execHeadline.prevDelta.totalDiff > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {execHeadline.prevDelta.totalDiff >= 0
                    ? `+${execHeadline.prevDelta.totalDiff}`
                    : execHeadline.prevDelta.totalDiff}{' '}
                  vs {execHeadline.prevDelta.label}
                </span>
              ) : headlineDept === 'All' ? (
                'All tickets in scope'
              ) : (
                `${headlineDept} tickets`
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onDrillToExplorer({
                group: headlineDept !== 'All' ? headlineDept : undefined,
                periodKey: activeExecDrillPeriodKey,
                periodGranularity: activeExecDrillGranularity,
                statusGroup: 'active',
              })
            }
            className="text-left lg:pl-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 group cursor-pointer"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">Active Backlog</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0B2545] dark:text-sky-300 group-hover:underline">
              {execHeadline.activeCount}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {execHeadline.prevDelta ? (
                <span
                  className={
                    execHeadline.prevDelta.activeDiff > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {execHeadline.prevDelta.activeDiff >= 0
                    ? `+${execHeadline.prevDelta.activeDiff}`
                    : execHeadline.prevDelta.activeDiff}{' '}
                  vs {execHeadline.prevDelta.label}
                </span>
              ) : (
                'Open & pending queue'
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onDrillToExplorer({
                group: headlineDept !== 'All' ? headlineDept : undefined,
                periodKey: activeExecDrillPeriodKey,
                periodGranularity: activeExecDrillGranularity,
                slaOnly: 'breached',
              })
            }
            className="text-left lg:pl-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 group cursor-pointer"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">SLA Compliance</div>
            <div
              className={`mt-1 text-2xl font-bold font-mono tabular-nums group-hover:underline ${
                execHeadline.slaPct >= 90 ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
              }`}
            >
              {execHeadline.slaPct}%
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {execHeadline.prevDelta ? (
                <span
                  className={
                    execHeadline.prevDelta.slaDiffPts >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[#B91C1C] dark:text-red-400'
                  }
                >
                  {execHeadline.prevDelta.slaDiffPts >= 0
                    ? `+${execHeadline.prevDelta.slaDiffPts}`
                    : execHeadline.prevDelta.slaDiffPts}{' '}
                  pts vs {execHeadline.prevDelta.label}
                </span>
              ) : (
                `${execHeadline.breachedCount} missed SLA`
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onDrillToExplorer({
                group: headlineDept !== 'All' ? headlineDept : undefined,
                periodKey: activeExecDrillPeriodKey,
                periodGranularity: activeExecDrillGranularity,
                agingBucket: 'over_7d',
              })
            }
            className="text-left lg:pl-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 group cursor-pointer"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">Aged Over 7 Days</div>
            <div
              className={`mt-1 text-2xl font-bold font-mono tabular-nums group-hover:underline ${
                execHeadline.longAging > 0 ? 'text-[#B91C1C] dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {execHeadline.longAging}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {execHeadline.prevDelta ? (
                <span
                  className={
                    execHeadline.prevDelta.agingDiff > 0
                      ? 'text-[#B91C1C] dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {execHeadline.prevDelta.agingDiff >= 0
                    ? `+${execHeadline.prevDelta.agingDiff}`
                    : execHeadline.prevDelta.agingDiff}{' '}
                  vs {execHeadline.prevDelta.label}
                </span>
              ) : (
                'Open backlog exposure'
              )}
            </div>
          </button>
        </div>
      </section>

      {/* =========================================================================
          SECTION I: PORTFOLIO DEMAND & DELIVERY RISK
          ========================================================================= */}
      <section aria-label="Portfolio Demand and Delivery Risk" className="space-y-4">
        <h3 className="text-sm font-display font-bold text-[#0B2545] dark:text-sky-300 pb-2 border-b border-slate-300/70 dark:border-slate-800">
          I. Demand Portfolio &amp; Delivery Risk
        </h3>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* WIDGET 1: Service Demand & Status Portfolio */}
          <article className="xl:col-span-6 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    Service Demand &amp; Status Portfolio
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isDeptFocusedCategoryView && w1TopLead
                      ? `Categories in ${w1Dept} · Top: ${w1TopLead.label} (${w1TopLead.sharePct}%)`
                      : w1TopLead
                        ? `Largest share: ${w1TopLead.label} (${w1TopLead.sharePct}% of ${w1Tickets.length})`
                        : 'Click any bar or slice to inspect tickets'}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                  {(
                    [
                      {id: 'department', label: 'Department'},
                      {id: 'agent', label: 'Agent'},
                      {id: 'status', label: 'Status'},
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setBreakdownDim(tab.id);
                        setW1ShowAll(false);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        breakdownDim === tab.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sleek Inline Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <select
                  aria-label="Portfolio department quick filter"
                  value={w1Dept}
                  onChange={(e) => setW1Dept(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="All">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Portfolio priority quick filter"
                  value={w1Priority}
                  onChange={(e) => setW1Priority(e.target.value as PriorityQuickFilter)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Priorities</option>
                  <option value="urgent_high">Urgent &amp; High</option>
                  <option value="medium_low">Medium &amp; Low</option>
                </select>
                <select
                  aria-label="Portfolio queue quick filter"
                  value={w1Queue}
                  onChange={(e) => setW1Queue(e.target.value as QueueQuickFilter)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Queues</option>
                  <option value="active">Active Only</option>
                  <option value="breached">SLA Breached</option>
                </select>
                {(w1Dept !== 'All' || w1Priority !== 'all' || w1Queue !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setW1Dept('All');
                      setW1Priority('all');
                      setW1Queue('all');
                    }}
                    className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {w1Tickets.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No tickets match the selected quick filters.
              </div>
            ) : breakdownDim === 'status' ? (
              /* Status Donut Chart (Handles single 100% status slice cleanly) */
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center py-2">
                <div className="sm:col-span-5 flex justify-center">
                  <svg viewBox="0 0 200 200" className="w-44 h-44">
                    <circle
                      cx={100}
                      cy={100}
                      r={70}
                      fill="none"
                      strokeWidth={24}
                      className="stroke-slate-100 dark:stroke-slate-800"
                    />
                    {statusDonutSlices.map((s) =>
                      s.isFullCircle ? (
                        <circle
                          key={s.label}
                          cx={100}
                          cy={100}
                          r={70}
                          fill="none"
                          strokeWidth={hoveredStatusSlice === s.label ? 28 : 24}
                          className={`cursor-pointer transition-all ${s.strokeClass}`}
                          onMouseEnter={() => setHoveredStatusSlice(s.label)}
                          onMouseLeave={() => setHoveredStatusSlice(null)}
                          onClick={() =>
                            onDrillToExplorer({
                              group: w1Dept !== 'All' ? w1Dept : undefined,
                              status: s.label,
                              priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                              slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                              periodKey: activeExecDrillPeriodKey,
                              periodGranularity: activeExecDrillGranularity,
                            })
                          }
                        />
                      ) : (
                        <path
                          key={s.label}
                          d={describeArc(100, 100, 70, s.startDeg, s.endDeg)}
                          fill="none"
                          strokeWidth={hoveredStatusSlice === s.label ? 28 : 24}
                          className={`cursor-pointer transition-all ${s.strokeClass}`}
                          onMouseEnter={() => setHoveredStatusSlice(s.label)}
                          onMouseLeave={() => setHoveredStatusSlice(null)}
                          onClick={() =>
                            onDrillToExplorer({
                              group: w1Dept !== 'All' ? w1Dept : undefined,
                              status: s.label,
                              priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                              slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                              periodKey: activeExecDrillPeriodKey,
                              periodGranularity: activeExecDrillGranularity,
                            })
                          }
                        />
                      )
                    )}
                    <text
                      x={100}
                      y={96}
                      textAnchor="middle"
                      className="fill-slate-900 dark:fill-slate-100 text-xl font-bold font-mono tabular-nums"
                    >
                      {w1Tickets.length}
                    </text>
                    <text
                      x={100}
                      y={114}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                    >
                      Tickets
                    </text>
                  </svg>
                </div>

                <div className="sm:col-span-7 divide-y divide-slate-100 dark:divide-slate-800">
                  {statusDonutSlices.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onMouseEnter={() => setHoveredStatusSlice(s.label)}
                      onMouseLeave={() => setHoveredStatusSlice(null)}
                      onClick={() =>
                        onDrillToExplorer({
                          group: w1Dept !== 'All' ? w1Dept : undefined,
                          status: s.label,
                          priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                          slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                          periodKey: activeExecDrillPeriodKey,
                          periodGranularity: activeExecDrillGranularity,
                        })
                      }
                      className={`w-full flex items-center justify-between py-2.5 px-2 rounded-md text-xs transition-colors cursor-pointer ${
                        hoveredStatusSlice === s.label
                          ? 'bg-slate-50 dark:bg-slate-800/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${s.swatchClass}`} />
                        {s.label}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <strong className="text-slate-900 dark:text-slate-100">{s.total}</strong> · {s.sharePct}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Crisp SVG Horizontal Stacked Bar Chart with Scale Gridlines */
              (() => {
                const svgW = 560;
                const chartLeft = 152;
                const chartRight = 472;
                const plotW = chartRight - chartLeft;
                const rowH = 38;
                const padTop = 8;
                const axisH = 22;
                const svgH = padTop + visibleBreakdownRows.length * rowH + axisH;

                return (
                  <div className="w-full">
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto overflow-visible">
                      {/* Vertical Axis Gridlines */}
                      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                        const x = chartLeft + plotW * t;
                        return (
                          <g key={t}>
                            <line
                              x1={x}
                              y1={padTop}
                              x2={x}
                              y2={svgH - axisH}
                              strokeWidth="1"
                              strokeDasharray={t === 0 ? undefined : '3 3'}
                              className={
                                t === 0
                                  ? 'stroke-slate-300 dark:stroke-slate-700'
                                  : 'stroke-slate-200 dark:stroke-slate-800'
                              }
                            />
                            <text
                              x={x}
                              y={svgH - 5}
                              textAnchor="middle"
                              className="fill-slate-400 dark:fill-slate-500 text-[9.5px] font-mono tabular-nums"
                            >
                              {Math.round(w1AxisMax * t)}
                            </text>
                          </g>
                        );
                      })}

                      {visibleBreakdownRows.map((row, idx) => {
                        const rowY = padTop + idx * rowH;
                        const barY = rowY + 9;
                        const barH = 18;
                        const closedW = (row.closed / w1AxisMax) * plotW;
                        const activeW = (row.active / w1AxisMax) * plotW;
                        const totalW = closedW + activeW;
                        const isHover = hoveredBreakdownRow === row.label;
                        const displayLabel =
                          row.label.length > 20 ? `${row.label.slice(0, 19)}…` : row.label;

                        const handleDrill = () => {
                          if (isDeptFocusedCategoryView) {
                            onDrillToExplorer({
                              group: w1Dept,
                              category: row.label,
                              priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                              statusGroup: w1Queue === 'active' ? 'active' : 'all',
                              slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                              periodKey: activeExecDrillPeriodKey,
                              periodGranularity: activeExecDrillGranularity,
                            });
                          } else if (breakdownDim === 'department') {
                            onDrillToExplorer({
                              group: row.label,
                              priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                              statusGroup: w1Queue === 'active' ? 'active' : 'all',
                              slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                              periodKey: activeExecDrillPeriodKey,
                              periodGranularity: activeExecDrillGranularity,
                            });
                          } else {
                            onDrillToExplorer({
                              group: w1Dept !== 'All' ? w1Dept : undefined,
                              agent: row.label,
                              priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                              statusGroup: w1Queue === 'active' ? 'active' : 'all',
                              slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                              periodKey: activeExecDrillPeriodKey,
                              periodGranularity: activeExecDrillGranularity,
                            });
                          }
                        };

                        return (
                          <g
                            key={row.label}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredBreakdownRow(row.label)}
                            onMouseLeave={() => setHoveredBreakdownRow(null)}
                            onClick={handleDrill}
                          >
                            <title>
                              {row.label}: {row.total} total ({row.closed} closed, {row.active} active)
                            </title>
                            <rect
                              x={0}
                              y={rowY + 2}
                              width={svgW}
                              height={rowH - 4}
                              rx={6}
                              className={
                                isHover
                                  ? 'fill-slate-50 dark:fill-slate-800/60'
                                  : 'fill-transparent'
                              }
                            />
                            <text
                              x={4}
                              y={barY + 13}
                              textAnchor="start"
                              className={`text-[11px] font-medium ${
                                isHover
                                  ? 'fill-[#0B2545] dark:fill-sky-300'
                                  : 'fill-slate-800 dark:fill-slate-200'
                              }`}
                            >
                              {displayLabel}
                            </text>
                            {/* Track */}
                            <rect
                              x={chartLeft}
                              y={barY}
                              width={plotW}
                              height={barH}
                              rx={4}
                              className="fill-slate-100 dark:fill-slate-800"
                            />
                            {totalW > 0 && (
                              <>
                                <defs>
                                  <clipPath id={`w1-bar-clip-${idx}`}>
                                    <rect
                                      x={chartLeft}
                                      y={barY}
                                      width={Math.max(4, totalW)}
                                      height={barH}
                                      rx={4}
                                    />
                                  </clipPath>
                                </defs>
                                <g clipPath={`url(#w1-bar-clip-${idx})`}>
                                  {closedW > 0 && (
                                    <rect
                                      x={chartLeft}
                                      y={barY}
                                      width={closedW}
                                      height={barH}
                                      className={
                                        isHover
                                          ? 'fill-[#15803D] dark:fill-emerald-400'
                                          : 'fill-[#16A34A] dark:fill-emerald-500'
                                      }
                                    />
                                  )}
                                  {activeW > 0 && (
                                    <rect
                                      x={chartLeft + closedW}
                                      y={barY}
                                      width={activeW}
                                      height={barH}
                                      className={
                                        isHover
                                          ? 'fill-[#B91C1C] dark:fill-red-500'
                                          : 'fill-[#0B2545] dark:fill-sky-500'
                                      }
                                    />
                                  )}
                                </g>
                              </>
                            )}
                            {/* End-of-bar crisp label */}
                            <text
                              x={svgW - 4}
                              y={barY + 13}
                              textAnchor="end"
                              className="fill-slate-700 dark:fill-slate-300 text-[11px] font-mono tabular-nums"
                            >
                              <tspan className="font-bold fill-slate-900 dark:fill-slate-100">
                                {row.total}
                              </tspan>{' '}
                              <tspan className="fill-slate-500 dark:fill-slate-400">
                                ({row.sharePct}%)
                              </tspan>
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                );
              })()
            )}

            <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              {breakdownDim !== 'status' ? (
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500 inline-block" />
                    Closed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0B2545] dark:bg-sky-500 inline-block" />
                    Active
                  </span>
                  {activeBreakdownRows.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setW1ShowAll((prev) => !prev)}
                      className="font-medium text-[#0B2545] dark:text-sky-300 hover:underline cursor-pointer"
                    >
                      {w1ShowAll ? 'Show Top 6' : `Show all (${activeBreakdownRows.length})`}
                    </button>
                  )}
                </div>
              ) : (
                <span>Click any slice to inspect</span>
              )}
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w1Dept !== 'All' ? w1Dept : undefined,
                    priorityGroup: w1Priority !== 'all' ? w1Priority : undefined,
                    statusGroup: w1Queue === 'active' ? 'active' : 'all',
                    slaOnly: w1Queue === 'breached' ? 'breached' : 'all',
                    periodKey: activeExecDrillPeriodKey,
                    periodGranularity: activeExecDrillGranularity,
                  })
                }
                className="font-medium text-[#0B2545] dark:text-sky-300 hover:text-[#B91C1C] dark:hover:text-red-400 cursor-pointer"
              >
                Inspect in Tracker →
              </button>
            </div>
          </article>

          {/* WIDGET 2: Backlog Aging & SLA Risk */}
          <article className="xl:col-span-6 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    Backlog Aging &amp; SLA Risk
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {queueAndAging.breachedOpenCount} active tickets have breached SLA ·{' '}
                    {queueAndAging.agingOver7Days} open longer than 7 days
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w2Dept !== 'All' ? w2Dept : undefined,
                      priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                      slaOnly: 'breached',
                      periodKey: activeExecDrillPeriodKey,
                      periodGranularity: activeExecDrillGranularity,
                    })
                  }
                  className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline whitespace-nowrap cursor-pointer"
                >
                  View {queueAndAging.allBreachedCount} breaches →
                </button>
              </div>

              {/* Sleek Inline Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <select
                  aria-label="Aging exposure department filter"
                  value={w2Dept}
                  onChange={(e) => setW2Dept(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="All">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Aging exposure priority filter"
                  value={w2Priority}
                  onChange={(e) => setW2Priority(e.target.value as PriorityQuickFilter)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Priorities</option>
                  <option value="urgent_high">Urgent &amp; High</option>
                  <option value="medium_low">Medium &amp; Low</option>
                </select>
                {(w2Dept !== 'All' || w2Priority !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setW2Dept('All');
                      setW2Priority('all');
                    }}
                    className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Clean Unboxed Queue Stats */}
            <div className="grid grid-cols-3 gap-4 py-3 border-y border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w2Dept !== 'All' ? w2Dept : undefined,
                    priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                    statusGroup: 'active',
                    periodKey: activeExecDrillPeriodKey,
                    periodGranularity: activeExecDrillGranularity,
                  })
                }
                className="text-left cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Opened / Active</div>
                <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 group-hover:text-[#0B2545] dark:group-hover:text-sky-300">
                  {queueAndAging.activeCount}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w2Dept !== 'All' ? w2Dept : undefined,
                    priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                    statusGroup: 'closed',
                    periodKey: activeExecDrillPeriodKey,
                    periodGranularity: activeExecDrillGranularity,
                  })
                }
                className="text-left pl-4 border-l border-slate-200 dark:border-slate-800 cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Closed / Resolved</div>
                <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 group-hover:underline">
                  {queueAndAging.closedCount}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w2Dept !== 'All' ? w2Dept : undefined,
                    priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                    slaOnly: 'breached',
                    periodKey: activeExecDrillPeriodKey,
                    periodGranularity: activeExecDrillGranularity,
                  })
                }
                className="text-left pl-4 border-l border-slate-200 dark:border-slate-800 cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Missed SLA</div>
                <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-red-400 group-hover:underline">
                  {queueAndAging.allBreachedCount}
                </div>
              </button>
            </div>

            {/* Proportional Active Queue Aging Bar */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Active Backlog Age Distribution</span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {queueAndAging.activeCount} open
                </span>
              </div>

              <div className="w-full h-3.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                {queueAndAging.activeCount > 0 ? (
                  <>
                    <button
                      type="button"
                      title={`Under 48h: ${queueAndAging.freshUnder48h}`}
                      onClick={() =>
                        onDrillToExplorer({
                          group: w2Dept !== 'All' ? w2Dept : undefined,
                          priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                          statusGroup: 'active',
                          periodKey: activeExecDrillPeriodKey,
                          periodGranularity: activeExecDrillGranularity,
                        })
                      }
                      style={{
                        width: `${(queueAndAging.freshUnder48h / queueAndAging.activeCount) * 100}%`,
                      }}
                      className="h-full bg-[#0B2545] dark:bg-sky-500 hover:opacity-90 cursor-pointer"
                    />
                    <button
                      type="button"
                      title={`2–7 days: ${queueAndAging.aging2To7Days}`}
                      onClick={() =>
                        onDrillToExplorer({
                          group: w2Dept !== 'All' ? w2Dept : undefined,
                          priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                          agingBucket: 'over_48h',
                          periodKey: activeExecDrillPeriodKey,
                          periodGranularity: activeExecDrillGranularity,
                        })
                      }
                      style={{
                        width: `${(queueAndAging.aging2To7Days / queueAndAging.activeCount) * 100}%`,
                      }}
                      className="h-full bg-[#D97706] dark:bg-amber-500 hover:opacity-90 cursor-pointer"
                    />
                    <button
                      type="button"
                      title={`Over 7 days: ${queueAndAging.agingOver7Days}`}
                      onClick={() =>
                        onDrillToExplorer({
                          group: w2Dept !== 'All' ? w2Dept : undefined,
                          priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                          agingBucket: 'over_7d',
                          periodKey: activeExecDrillPeriodKey,
                          periodGranularity: activeExecDrillGranularity,
                        })
                      }
                      style={{
                        width: `${(queueAndAging.agingOver7Days / queueAndAging.activeCount) * 100}%`,
                      }}
                      className="h-full bg-[#B91C1C] dark:bg-red-500 hover:opacity-90 cursor-pointer"
                    />
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w2Dept !== 'All' ? w2Dept : undefined,
                      priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                      statusGroup: 'active',
                      periodKey: activeExecDrillPeriodKey,
                      periodGranularity: activeExecDrillGranularity,
                    })
                  }
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0B2545] dark:bg-sky-500" />
                  <span>&lt;48h:</span>
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {queueAndAging.freshUnder48h}
                  </strong>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w2Dept !== 'All' ? w2Dept : undefined,
                      priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                      agingBucket: 'over_48h',
                      periodKey: activeExecDrillPeriodKey,
                      periodGranularity: activeExecDrillGranularity,
                    })
                  }
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706] dark:bg-amber-500" />
                  <span>2–7d:</span>
                  <strong className="font-mono tabular-nums text-amber-800 dark:text-amber-400">
                    {queueAndAging.aging2To7Days}
                  </strong>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w2Dept !== 'All' ? w2Dept : undefined,
                      priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                      agingBucket: 'over_7d',
                      periodKey: activeExecDrillPeriodKey,
                      periodGranularity: activeExecDrillGranularity,
                    })
                  }
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#B91C1C] dark:bg-red-500" />
                  <span>&gt;7d:</span>
                  <strong className="font-mono tabular-nums text-[#B91C1C] dark:text-red-400">
                    {queueAndAging.agingOver7Days}
                  </strong>
                </button>
              </div>
            </div>

            {/* Concise Top-3 Escalation Watchlist */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {queueAndAging.showingClosedBreachesFallback
                    ? 'Top SLA-Breached Tickets'
                    : 'Top 3 Escalation Watchlist'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w2Dept !== 'All' ? w2Dept : undefined,
                      priorityGroup: w2Priority !== 'all' ? w2Priority : undefined,
                      agingBucket: queueAndAging.agingOver48h > 0 ? 'over_48h' : 'all',
                      slaOnly: queueAndAging.agingOver48h === 0 ? 'breached' : 'all',
                      periodKey: activeExecDrillPeriodKey,
                      periodGranularity: activeExecDrillGranularity,
                    })
                  }
                  className="font-medium text-[#0B2545] dark:text-sky-300 hover:text-[#B91C1C] dark:hover:text-red-400 cursor-pointer"
                >
                  Inspect watchlist →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                {queueAndAging.topRiskTickets.length > 0 ? (
                  queueAndAging.topRiskTickets.map(({ticket, ageHours}) => (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => onInspectTicket(ticket)}
                      className="w-full py-2 px-1 -mx-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 text-xs text-left cursor-pointer"
                    >
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-slate-400 dark:text-slate-500 mr-1.5">#{ticket.id}</span>
                        {ticket.subject}
                      </span>
                      <span className="font-mono tabular-nums shrink-0 text-slate-600 dark:text-slate-300">
                        {ageHours >= 48 ? `${(ageHours / 24).toFixed(0)}d` : formatHours(ageHours)}
                        <span
                          className={`ml-2 font-sans font-medium ${
                            ticket.slaBreached
                              ? 'text-[#B91C1C] dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {ticket.slaBreached ? 'Breached' : 'Met'}
                        </span>
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    No aging or SLA-breached tickets in this slice.
                  </div>
                )}
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* =========================================================================
          SECTION II: THROUGHPUT & WORKFORCE CAPACITY
          ========================================================================= */}
      <section aria-label="Throughput and Workforce Capacity" className="space-y-4">
        <h3 className="text-sm font-display font-bold text-[#0B2545] dark:text-sky-300 pb-2 border-b border-slate-300/70 dark:border-slate-800">
          II. Resolution Velocity &amp; Workforce Capacity
        </h3>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* WIDGET 3: Opened vs. Resolved Trend */}
          <article className="xl:col-span-6 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    Opened vs. Resolved Trend
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {trendSummary.clearancePct}% clearance rate across displayed periods
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <PeriodWindowControl
                    compact
                    granularity={trendGranularity}
                    totalPeriods={w3AllBuckets.length}
                    windowSize={w3WindowSize}
                    windowOffset={w3WindowOffset}
                    onChangeWindowSize={(size) => {
                      setW3WindowSize(size);
                      setHoveredTrendIdx(null);
                    }}
                    onChangeWindowOffset={(offset) => {
                      setW3WindowOffset(offset);
                      setHoveredTrendIdx(null);
                    }}
                  />
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                    {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setTrendGranularity(g);
                          setW3WindowSize(getDefaultWindowSize(g));
                          setW3WindowOffset(0);
                          setHoveredTrendIdx(null);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          trendGranularity === g
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sleek Inline Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <select
                  aria-label="Velocity department quick filter"
                  value={w3Dept}
                  onChange={(e) => setW3Dept(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="All">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Velocity ticket type quick filter"
                  value={w3Type}
                  onChange={(e) => setW3Type(e.target.value as TypeQuickFilter)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Ticket Types</option>
                  <option value="Incident">Incident</option>
                  <option value="Service Request">Service Request</option>
                  <option value="Problem">Problem</option>
                  <option value="Change">Change</option>
                </select>
                {(w3Dept !== 'All' || w3Type !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setW3Dept('All');
                      setW3Type('all');
                    }}
                    className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Clean Unboxed Velocity Summary */}
            <div className="grid grid-cols-3 gap-4 py-3 border-y border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w3Dept !== 'All' ? w3Dept : undefined,
                    type: w3Type !== 'all' ? w3Type : undefined,
                    statusGroup: 'all',
                  })
                }
                className="text-left cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Opened</div>
                <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-[#0B2545] dark:text-sky-300 group-hover:underline">
                  {trendSummary.totalOpened}
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w3Dept !== 'All' ? w3Dept : undefined,
                    type: w3Type !== 'all' ? w3Type : undefined,
                    statusGroup: 'closed',
                  })
                }
                className="text-left pl-4 border-l border-slate-200 dark:border-slate-800 cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Resolved</div>
                <div className="mt-0.5 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 group-hover:underline">
                  {trendSummary.totalResolved}
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    group: w3Dept !== 'All' ? w3Dept : undefined,
                    type: w3Type !== 'all' ? w3Type : undefined,
                    statusGroup: 'active',
                  })
                }
                className="text-left pl-4 border-l border-slate-200 dark:border-slate-800 cursor-pointer group"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">Net Backlog</div>
                <div
                  className={`mt-0.5 text-xl font-bold font-mono tabular-nums group-hover:underline ${
                    trendSummary.netDelta > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {trendSummary.netDelta > 0 ? `+${trendSummary.netDelta}` : trendSummary.netDelta}
                </div>
              </button>
            </div>

            {openedResolvedBuckets.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No period data matches the selected quick filters.
              </div>
            ) : (
              <div className="space-y-2">
                <svg viewBox={`0 0 ${trendW} ${trendH}`} className="w-full h-auto overflow-visible">
                  {[0, 0.5, 1].map((t) => {
                    const y = tPadT + tPlotH * (1 - t);
                    return (
                      <g key={t}>
                        <line
                          x1={tPadL}
                          y1={y}
                          x2={trendW - tPadR}
                          y2={y}
                          strokeWidth="1"
                          className="stroke-slate-200 dark:stroke-slate-800"
                        />
                        <text
                          x={tPadL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 dark:fill-slate-500 text-[9.5px] font-mono tabular-nums"
                        >
                          {Math.round(tYCeil * t)}
                        </text>
                      </g>
                    );
                  })}

                  {openedAreaPath && (
                    <path
                      d={openedAreaPath}
                      className="fill-[#0B2545] dark:fill-sky-400"
                      fillOpacity="0.08"
                    />
                  )}

                  {openedResolvedBuckets.length > 1 && (
                    <>
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-[#0B2545] dark:stroke-sky-400"
                        points={openedResolvedBuckets
                          .map((b, i) => `${tX(i)},${tY(b.createdCount)}`)
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-[#16A34A] dark:stroke-emerald-500"
                        points={openedResolvedBuckets
                          .map((b, i) => `${tX(i)},${tY(b.resolvedCount)}`)
                          .join(' ')}
                      />
                      {execCompareTrends && (
                        <polyline
                          fill="none"
                          strokeWidth="1.75"
                          strokeDasharray="5 4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="stroke-slate-400 dark:stroke-slate-400 pointer-events-none"
                          points={openedResolvedBuckets
                            .map((_b, i) => {
                              const prev = openedResolvedPrev[i];
                              return prev ? `${tX(i)},${tY(prev.createdCount)}` : null;
                            })
                            .filter(Boolean)
                            .join(' ')}
                        />
                      )}
                    </>
                  )}

                  {openedResolvedBuckets.map((b, i) => {
                    const cx = tX(i);
                    const showLabel =
                      i % trendLabelStride === 0 || i === openedResolvedBuckets.length - 1;
                    const isHover = i === hoveredTrendIdx;
                    const isActiveExecPeriod =
                      execScopeMode === 'period' &&
                      trendGranularity === execGranularity &&
                      b.key === execActiveBucket?.key;
                    return (
                      <g
                        key={b.key}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredTrendIdx(i)}
                        onMouseLeave={() => setHoveredTrendIdx(null)}
                        onClick={() => {
                          if (trendGranularity === execGranularity) {
                            setExecScopeMode('period');
                            setExecPeriodKey(b.key);
                          } else {
                            onDrillToExplorer({
                              group: w3Dept !== 'All' ? w3Dept : undefined,
                              type: w3Type !== 'all' ? w3Type : undefined,
                              periodKey: b.key,
                              periodGranularity: trendGranularity,
                            });
                          }
                        }}
                      >
                        <rect
                          x={cx - Math.max(12, tPlotW / Math.max(1, openedResolvedBuckets.length * 2))}
                          y={tPadT}
                          width={Math.max(24, tPlotW / Math.max(1, openedResolvedBuckets.length))}
                          height={tPlotH}
                          className={
                            isActiveExecPeriod
                              ? 'fill-sky-100 dark:fill-sky-900/45'
                              : isHover
                                ? 'fill-slate-200 dark:fill-slate-700'
                                : 'fill-transparent'
                          }
                          opacity={isActiveExecPeriod ? 0.55 : isHover ? 0.35 : 0}
                        />
                        <circle
                          cx={cx}
                          cy={tY(b.createdCount)}
                          r={isHover || isActiveExecPeriod ? 4.5 : 3}
                          strokeWidth="1.5"
                          className="fill-[#0B2545] dark:fill-sky-400 stroke-white dark:stroke-[#0F1B2E]"
                        />
                        <circle
                          cx={cx}
                          cy={tY(b.resolvedCount)}
                          r={isHover || isActiveExecPeriod ? 4.5 : 3}
                          strokeWidth="1.5"
                          className="fill-[#16A34A] dark:fill-emerald-500 stroke-white dark:stroke-[#0F1B2E]"
                        />
                        {showLabel && (
                          <text
                            x={cx}
                            y={trendH - 8}
                            textAnchor="middle"
                            className={`text-[9.5px] font-mono tabular-nums ${
                              isActiveExecPeriod
                                ? 'fill-sky-800 dark:fill-sky-300 font-semibold'
                                : 'fill-slate-500 dark:fill-slate-400'
                            }`}
                          >
                            {trendGranularity === 'week' ? b.key.slice(5) : b.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-[#0B2545] dark:bg-sky-400 inline-block" />
                      Opened
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-500 inline-block" />
                      Resolved
                    </span>
                    {execCompareTrends && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 border-t-2 border-dashed border-slate-400 inline-block" />
                        Prev Period Opened
                      </span>
                    )}
                  </div>
                  {hoveredTrend ? (
                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium">
                      {hoveredTrend.label}: {hoveredTrend.createdCount} opened ·{' '}
                      {hoveredTrend.resolvedCount} resolved
                    </span>
                  ) : (
                    <span>Click any point to focus period</span>
                  )}
                </div>
              </div>
            )}
          </article>

          {/* WIDGET 4: Workload Distribution & Capacity */}
          <article className="xl:col-span-6 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    Workload Distribution &amp; Capacity
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {workloadDistribution.overloadedCount > 0
                      ? `${workloadDistribution.overloadedCount} agents exceed 115% team capacity norm`
                      : 'Team workload is balanced within target capacity'}
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 shrink-0">
                  Balance Score:{' '}
                  <strong
                    className={
                      workloadDistribution.balanceScorePct >= 75
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {workloadDistribution.balanceScorePct}%
                  </strong>
                </span>
              </div>

              {/* Sleek Inline Quick Filters */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <select
                  aria-label="Workload department quick filter"
                  value={w4Dept}
                  onChange={(e) => setW4Dept(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="All">All Departments</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Workload tier quick filter"
                  value={w4Tier}
                  onChange={(e) => setW4Tier(e.target.value as CapacityTierFilter)}
                  className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Capacity Tiers</option>
                  <option value="overloaded">Overloaded (&gt;115%)</option>
                  <option value="balanced">Balanced (80–115%)</option>
                  <option value="underloaded">Available (&lt;80%)</option>
                </select>
                {(w4Dept !== 'All' || w4Tier !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setW4Dept('All');
                      setW4Tier('all');
                    }}
                    className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {visibleWorkloadRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No agents match the selected capacity tier or department.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleWorkloadRows.map((r) => {
                  const barWidthPct = Math.min(100, (r.loadRatioPct / 180) * 100);
                  const barColor =
                    r.tier === 'overloaded'
                      ? 'bg-[#B91C1C] dark:bg-red-500'
                      : r.tier === 'underloaded'
                        ? 'bg-sky-600 dark:bg-sky-400'
                        : 'bg-[#0B2545] dark:bg-sky-500';

                  return (
                    <button
                      key={r.agent}
                      type="button"
                      onClick={() =>
                        onDrillToExplorer({
                          agent: r.agent,
                          group: w4Dept !== 'All' ? w4Dept : undefined,
                          periodKey: activeExecDrillPeriodKey,
                          periodGranularity: activeExecDrillGranularity,
                        })
                      }
                      className="w-full text-left py-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-[#0B2545] dark:group-hover:text-sky-300 truncate">
                          {r.agent}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                          <strong className="text-slate-900 dark:text-slate-100">{r.totalTickets}</strong> ·{' '}
                          <span
                            className={
                              r.tier === 'overloaded'
                                ? 'text-[#B91C1C] dark:text-red-400 font-semibold'
                                : r.tier === 'underloaded'
                                  ? 'text-sky-700 dark:text-sky-400'
                                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {r.loadRatioPct}%
                          </span>
                        </span>
                      </div>
                      <div className="relative w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        {/* Balanced 80%–115% target corridor */}
                        <div
                          style={{left: '44.4%', width: '19.5%'}}
                          className="absolute top-0 bottom-0 bg-emerald-500/15"
                        />
                        {/* 100% Team Norm marker */}
                        <div
                          style={{left: '55.6%'}}
                          className="absolute top-0 bottom-0 w-px bg-slate-500 dark:bg-slate-400 z-10"
                        />
                        {/* 115% Overload limit */}
                        <div
                          style={{left: '63.9%'}}
                          className="absolute top-0 bottom-0 w-px bg-[#B91C1C]/60 dark:bg-red-400/70 z-10"
                        />
                        <div
                          style={{width: `${barWidthPct}%`}}
                          className={`relative h-full rounded-full ${barColor}`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Team norm: <strong className="font-mono text-slate-700 dark:text-slate-200">{workloadDistribution.teamAvgTickets}</strong> / agent · 115% limit
              </span>
              {workloadDistribution.rows.length > 6 && (
                <button
                  type="button"
                  onClick={() => setW4ShowAll((prev) => !prev)}
                  className="font-medium text-[#0B2545] dark:text-sky-300 hover:underline cursor-pointer"
                >
                  {w4ShowAll ? 'Show Top 6' : `Show all (${workloadDistribution.rows.length})`}
                </button>
              )}
            </div>
          </article>
        </div>
      </section>

      {/* =========================================================================
          SECTION III: STRATEGIC DEMAND HORIZON
          ========================================================================= */}
      <section aria-label="Strategic Demand Horizon" className="space-y-4">
        <h3 className="text-sm font-display font-bold text-[#0B2545] dark:text-sky-300 pb-2 border-b border-slate-300/70 dark:border-slate-800">
          III. Ticket Volume Trajectory
        </h3>

        <article className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h4 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                Demand Volume by Time ({timeGranularity === 'week' ? 'Weekly' : timeGranularity === 'month' ? 'Monthly' : 'Quarterly'})
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Incoming volume columns with 3-period moving average · Click any bar to inspect tickets
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <PeriodWindowControl
                granularity={timeGranularity}
                totalPeriods={w5AllBuckets.length}
                windowSize={w5WindowSize}
                windowOffset={w5WindowOffset}
                onChangeWindowSize={(size) => {
                  setW5WindowSize(size);
                  setHoveredTimeIdx(null);
                }}
                onChangeWindowOffset={(offset) => {
                  setW5WindowOffset(offset);
                  setHoveredTimeIdx(null);
                }}
              />
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      setTimeGranularity(g);
                      setW5WindowSize(getDefaultWindowSize(g));
                      setW5WindowOffset(0);
                      setHoveredTimeIdx(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      timeGranularity === g
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sleek Inline Quick Filters + Headline Stats on one clean row */}
          <div className="flex flex-wrap items-center justify-between gap-4 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
              <select
                aria-label="Time cadence department quick filter"
                value={w5Dept}
                onChange={(e) => setW5Dept(e.target.value)}
                className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
              >
                <option value="All">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Time cadence priority quick filter"
                value={w5Priority}
                onChange={(e) => setW5Priority(e.target.value as PriorityQuickFilter)}
                className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Priorities</option>
                <option value="urgent_high">Urgent &amp; High</option>
                <option value="medium_low">Medium &amp; Low</option>
              </select>
              <select
                aria-label="Time cadence ticket type quick filter"
                value={w5Type}
                onChange={(e) => setW5Type(e.target.value as TypeQuickFilter)}
                className="text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Ticket Types</option>
                <option value="Incident">Incident</option>
                <option value="Service Request">Service Request</option>
                <option value="Problem">Problem</option>
                <option value="Change">Change</option>
              </select>
              {(w5Dept !== 'All' || w5Priority !== 'all' || w5Type !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setW5Dept('All');
                    setW5Priority('all');
                    setW5Type('all');
                  }}
                  className="text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-5 text-slate-600 dark:text-slate-300">
              <span>
                Avg / {timeGranularity}:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {timeAnalytics.avgVolume}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                Shift:{' '}
                <strong
                  className={`inline-flex items-center font-mono tabular-nums ${
                    timeAnalytics.latestDeltaPct > 0
                      ? 'text-[#B91C1C] dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {timeAnalytics.latestDeltaPct > 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {timeAnalytics.latestDeltaPct > 0
                    ? `+${timeAnalytics.latestDeltaPct}%`
                    : `${timeAnalytics.latestDeltaPct}%`}
                </strong>
              </span>
              {timeAnalytics.peak && (
                <button
                  type="button"
                  onClick={() =>
                    onDrillToExplorer({
                      group: w5Dept !== 'All' ? w5Dept : undefined,
                      priorityGroup: w5Priority !== 'all' ? w5Priority : undefined,
                      type: w5Type !== 'all' ? w5Type : undefined,
                      periodKey: timeAnalytics.peak!.key,
                      periodGranularity: timeGranularity,
                    })
                  }
                  className="font-medium text-[#0B2545] dark:text-sky-300 hover:text-[#B91C1C] dark:hover:text-red-400 cursor-pointer"
                >
                  Peak: <span className="font-mono tabular-nums">{timeAnalytics.peak.label}</span> (
                  {timeAnalytics.peak.createdCount}) →
                </button>
              )}
            </div>
          </div>

          {timeBuckets.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No period records match the selected quick filters.
            </div>
          ) : (
            <div className="space-y-2">
              <svg viewBox={`0 0 ${timeW} ${timeH}`} className="w-full h-auto overflow-visible">
                {[0, 0.5, 1].map((t) => {
                  const y = mPadT + mPlotH * (1 - t);
                  return (
                    <g key={t}>
                      <line
                        x1={mPadL}
                        y1={y}
                        x2={timeW - mPadR}
                        y2={y}
                        strokeWidth="1"
                        className="stroke-slate-200 dark:stroke-slate-800"
                      />
                      <text
                        x={mPadL - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {Math.round(mYCeil * t)}
                      </text>
                    </g>
                  );
                })}

                {timeBuckets.map((b, i) => {
                  const cx = mPadL + mStepX * i + mStepX / 2;
                  const h = (b.createdCount / mYCeil) * mPlotH;
                  const isHover = i === hoveredTimeIdx;
                  const isActiveExecPeriod =
                    execScopeMode === 'period' &&
                    timeGranularity === execGranularity &&
                    b.key === execActiveBucket?.key;
                  const showLabel =
                    i % timeLabelStride === 0 || i === timeBuckets.length - 1 || isActiveExecPeriod;
                  return (
                    <g
                      key={b.key}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredTimeIdx(i)}
                      onMouseLeave={() => setHoveredTimeIdx(null)}
                      onClick={() => {
                        if (timeGranularity === execGranularity) {
                          setExecScopeMode('period');
                          setExecPeriodKey(b.key);
                        } else {
                          onDrillToExplorer({
                            group: w5Dept !== 'All' ? w5Dept : undefined,
                            priorityGroup: w5Priority !== 'all' ? w5Priority : undefined,
                            type: w5Type !== 'all' ? w5Type : undefined,
                            periodKey: b.key,
                            periodGranularity: timeGranularity,
                          });
                        }
                      }}
                    >
                      <rect
                        x={mPadL + mStepX * i + 2}
                        y={mPadT}
                        width={Math.max(10, mStepX - 4)}
                        height={mPlotH}
                        rx={4}
                        className={
                          isActiveExecPeriod
                            ? 'fill-sky-100 dark:fill-sky-900/45'
                            : 'fill-slate-200 dark:fill-slate-700'
                        }
                        opacity={isActiveExecPeriod ? 0.7 : isHover ? 0.5 : 0}
                      />
                      <rect
                        x={cx - mBarW / 2}
                        y={mY(b.createdCount)}
                        width={mBarW}
                        height={Math.max(2, h)}
                        rx={2}
                        className={
                          isHover
                            ? 'fill-[#B91C1C] dark:fill-red-400'
                            : isActiveExecPeriod
                              ? 'fill-sky-600 dark:fill-sky-400'
                              : 'fill-[#0B2545] dark:fill-sky-500'
                        }
                      />
                      {showLabel && (
                        <text
                          x={cx}
                          y={timeH - 8}
                          textAnchor="middle"
                          className={`text-[10px] font-mono tabular-nums ${
                            isActiveExecPeriod
                              ? 'fill-sky-800 dark:fill-sky-300 font-semibold'
                              : 'fill-slate-500 dark:fill-slate-400'
                          }`}
                        >
                          {timeGranularity === 'week' ? b.key.slice(5) : b.label}
                        </text>
                      )}
                    </g>
                  );
                })}

                {timeBuckets.length > 1 && (
                  <polyline
                    fill="none"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={timeBuckets
                      .map((_, i) => {
                        const cx = mPadL + mStepX * i + mStepX / 2;
                        return `${cx},${mY(timeAnalytics.movingAvg[i])}`;
                      })
                      .join(' ')}
                    className="pointer-events-none stroke-[#D97706] dark:stroke-amber-400"
                  />
                )}

                {execCompareTrends && timeBuckets.length > 1 && (
                  <polyline
                    fill="none"
                    strokeWidth="1.75"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={timeBuckets
                      .map((_, i) => {
                        const prev = timePrevBuckets[i];
                        if (!prev) return null;
                        const cx = mPadL + mStepX * i + mStepX / 2;
                        return `${cx},${mY(prev.createdCount)}`;
                      })
                      .filter(Boolean)
                      .join(' ')}
                    className="pointer-events-none stroke-slate-400 dark:stroke-slate-300"
                  />
                )}
              </svg>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0B2545] dark:bg-sky-500 inline-block" />
                    Volume
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-0.5 bg-[#D97706] dark:bg-amber-400 inline-block" />
                    3-Period Moving Avg
                  </span>
                  {execCompareTrends && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 border-t-2 border-dashed border-slate-400 inline-block" />
                      Prev Period Volume
                    </span>
                  )}
                </div>
                {hoveredTime ? (
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium">
                    {hoveredTime.label}: {hoveredTime.createdCount} created ·{' '}
                    {hoveredTime.resolvedCount} resolved · {hoveredTime.slaCompliancePct}% SLA
                  </span>
                ) : (
                  <span>Click any bar to focus period</span>
                )}
              </div>
            </div>
          )}
        </article>
      </section>
    </div>
  );
};
