import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {DataSourceMeta, Granularity, TicketPriority, TicketRecord} from '../../types/ticket';
import {computePercentChange, formatSignedPercent} from '../../utils/analytics';
import {
  buildInteractiveShareHtml,
  type DashboardFocusChartId,
  triggerFileDownload,
} from '../../utils/chartShare';
import {
  getOpenAgeHours,
  type HygieneOpenAgeBucket,
  isTicketAnyHygieneIssue,
  isTicketClosedWithoutResolution,
  isTicketOpenOver8Hours,
  isTicketUnassigned,
  needsResolutionNoteVerification,
} from '../../utils/ticketHygiene';
import {extractTicketBattalion, extractTicketLocation} from '../../utils/ticketLocation';
import {ShareChartPopover} from '../ui/ShareChartPopover';
import type {ExecutiveDrilldownPatch} from './ExecutiveDashboardView';

interface TicketHygieneViewProps {
  tickets: TicketRecord[];
  timesliceTickets: TicketRecord[];
  prevTimesliceTickets?: TicketRecord[];
  granularity: Granularity;
  currStart: string;
  currEnd: string;
  currRangeLabel?: string;
  prevStart?: string | null;
  prevEnd?: string | null;
  prevRangeLabel?: string | null;
  timesliceLabel: string | null;
  departmentLabel: string;
  groupDrillPatch?: Partial<ExecutiveDrilldownPatch>;
  freshserviceDomain?: string | null;
  sourceKind?: DataSourceMeta['kind'];
  scopeMode?: 'timeslice' | 'all';
  onChangeScopeMode?: (mode: 'timeslice' | 'all') => void;
  isHydratingResolutionNotes?: boolean;
  focusedChartId?: DashboardFocusChartId | null;
  buildShareUrl?: (opts: {
    focusChart?: DashboardFocusChartId;
    drill?: ExecutiveDrilldownPatch;
  }) => string;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
}

interface BarColumnItem {
  key: string;
  label: string;
  count: number;
  prevCount: number;
  fill: string;
  darkFillClass: string;
  tickets: TicketRecord[];
  drillPatch: ExecutiveDrilldownPatch;
  prevDrillPatch: ExecutiveDrilldownPatch;
}

const PRIORITY_TIERS: Array<{
  priority: TicketPriority;
  fill: string;
  darkFillClass: string;
}> = [
  {priority: 'Urgent', fill: '#DC2626', darkFillClass: 'dark:fill-red-500'},
  {priority: 'High', fill: '#EA580C', darkFillClass: 'dark:fill-orange-500'},
  {priority: 'Medium', fill: '#1D74E2', darkFillClass: 'dark:fill-blue-500'},
  {priority: 'Low', fill: '#64748B', darkFillClass: 'dark:fill-slate-400'},
];

const OPEN_AGE_TIERS: Array<{
  key: Exclude<HygieneOpenAgeBucket, 'all'>;
  label: string;
  fill: string;
  darkFillClass: string;
}> = [
  {key: '8_24h', label: '8–24h', fill: '#D97706', darkFillClass: 'dark:fill-amber-500'},
  {key: '1_3d', label: '1–3 days', fill: '#EA580C', darkFillClass: 'dark:fill-orange-500'},
  {key: '3_7d', label: '3–7 days', fill: '#DC2626', darkFillClass: 'dark:fill-red-500'},
  {key: 'over_7d', label: '7+ days', fill: '#991B1B', darkFillClass: 'dark:fill-red-600'},
];

function computeAxisTicks(counts: number[], minMax = 4): {yMax: number; ticks: number[]} {
  const maxVal = Math.max(minMax, ...counts);
  const step =
    maxVal <= 8 ? 2 : maxVal <= 20 ? 5 : maxVal <= 50 ? 10 : Math.ceil(maxVal / 4 / 5) * 5;
  const yMax = Math.max(step, Math.ceil(maxVal / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax; v += step) ticks.push(v);
  return {yMax, ticks};
}

interface HygieneDeltaLineProps {
  current: number;
  previous: number;
  prevLabel: string | null;
  hasComparison: boolean;
  lowerIsBetter?: boolean;
}

const HygieneDeltaLine: React.FC<HygieneDeltaLineProps> = ({
  current,
  previous,
  prevLabel,
  hasComparison,
  lowerIsBetter = true,
}) => {
  if (!hasComparison || !prevLabel) {
    return (
      <div className="text-xs text-md-on-surface-variant mt-1">
        No prior period in dataset
      </div>
    );
  }

  const pct = computePercentChange(current, previous);
  const diff = current - previous;
  const isUp = diff > 0;
  const isDown = diff < 0;
  const arrow = isUp ? '▲' : isDown ? '▼' : '•';

  let colorClass = 'text-md-on-surface-variant';
  if (lowerIsBetter) {
    if (isDown) colorClass = 'text-emerald-700 dark:text-emerald-400';
    else if (isUp) colorClass = 'text-red-700 dark:text-red-400';
  } else {
    if (isUp) colorClass = 'text-emerald-700 dark:text-emerald-400';
    else if (isDown) colorClass = 'text-red-700 dark:text-red-400';
  }

  const changeText =
    pct !== null
      ? formatSignedPercent(pct)
      : diff > 0
        ? `+${diff}`
        : diff < 0
          ? `${diff}`
          : '0%';

  return (
    <div className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-xs font-sans tabular-nums">
      <span className={`font-semibold ${colorClass}`}>
        {arrow} {changeText}
      </span>
      <span className="text-md-on-surface-variant">
        vs {prevLabel} ({previous})
      </span>
    </div>
  );
};

export const TicketHygieneView: React.FC<TicketHygieneViewProps> = ({
  tickets,
  timesliceTickets,
  prevTimesliceTickets = [],
  granularity,
  currStart,
  currEnd,
  currRangeLabel,
  prevStart = null,
  prevEnd = null,
  prevRangeLabel = null,
  timesliceLabel,
  departmentLabel,
  groupDrillPatch = {},
  freshserviceDomain,
  sourceKind = 'sample',
  scopeMode: controlledScopeMode,
  onChangeScopeMode,
  isHydratingResolutionNotes = false,
  focusedChartId = null,
  buildShareUrl,
  onDrillToExplorer,
}) => {
  const [internalScopeMode, setInternalScopeMode] = useState<'timeslice' | 'all'>('timeslice');
  const scopeMode = controlledScopeMode ?? internalScopeMode;
  const setScopeMode = (mode: 'timeslice' | 'all') => {
    if (onChangeScopeMode) onChangeScopeMode(mode);
    else setInternalScopeMode(mode);
  };
  const [locationDimension, setLocationDimension] = useState<'station' | 'battalion'>('station');
  const [locationQueueScope, setLocationQueueScope] = useState<'all' | 'hygiene'>('all');
  const [hoveredUnassignedIdx, setHoveredUnassignedIdx] = useState<number | null>(null);
  const [hoveredOpen8hIdx, setHoveredOpen8hIdx] = useState<number | null>(null);
  const [hoveredLocationIdx, setHoveredLocationIdx] = useState<number | null>(null);

  const unassignedSectionRef = useRef<HTMLElement | null>(null);
  const open8hSectionRef = useRef<HTMLElement | null>(null);
  const noResSectionRef = useRef<HTMLElement | null>(null);
  const locationSectionRef = useRef<HTMLElement | null>(null);

  const unassignedSvgRef = useRef<SVGSVGElement | null>(null);
  const open8hSvgRef = useRef<SVGSVGElement | null>(null);
  const noResSvgRef = useRef<SVGSVGElement | null>(null);
  const locationSvgRef = useRef<SVGSVGElement | null>(null);

  const nowMs = useMemo(() => Date.now(), []);

  useEffect(() => {
    if (!focusedChartId) return;
    const target =
      focusedChartId === 'hygiene_unassigned'
        ? unassignedSectionRef.current
        : focusedChartId === 'hygiene_open_8h'
          ? open8hSectionRef.current
          : focusedChartId === 'hygiene_no_resolution'
            ? noResSectionRef.current
            : focusedChartId === 'hygiene_location'
              ? locationSectionRef.current
              : null;
    if (target) {
      requestAnimationFrame(() => {
        target.scrollIntoView({behavior: 'smooth', block: 'center'});
      });
    }
  }, [focusedChartId]);

  const hasPrevComparison = scopeMode === 'timeslice' && Boolean(prevStart && prevEnd);
  const effectiveCurrLabel = currRangeLabel || timesliceLabel || `${currStart}–${currEnd}`;
  const activeTickets = scopeMode === 'timeslice' ? timesliceTickets : tickets;
  const activePrevTickets = useMemo(
    () => (hasPrevComparison ? prevTimesliceTickets : []),
    [hasPrevComparison, prevTimesliceTickets]
  );

  const dateRangePatch = useMemo<Partial<ExecutiveDrilldownPatch>>(() => {
    if (scopeMode !== 'timeslice' || !currStart || !currEnd) return {};
    return {
      dateRange: {
        startDate: currStart,
        endDate: currEnd,
        field: 'created',
        label: effectiveCurrLabel
          ? `Created in ${effectiveCurrLabel}`
          : `Created ${currStart}–${currEnd}`,
      },
    };
  }, [scopeMode, currStart, currEnd, effectiveCurrLabel]);

  const prevDateRangePatch = useMemo<Partial<ExecutiveDrilldownPatch>>(() => {
    if (!hasPrevComparison || !prevStart || !prevEnd) return {};
    return {
      dateRange: {
        startDate: prevStart,
        endDate: prevEnd,
        field: 'created',
        label: prevRangeLabel
          ? `Created in ${prevRangeLabel}`
          : `Created ${prevStart}–${prevEnd}`,
      },
    };
  }, [hasPrevComparison, prevStart, prevEnd, prevRangeLabel]);

  // 1. Unassigned active tickets (current & prior)
  const unassignedTickets = useMemo(
    () => activeTickets.filter((t) => isTicketUnassigned(t)),
    [activeTickets]
  );
  const prevUnassignedTickets = useMemo(
    () => activePrevTickets.filter((t) => isTicketUnassigned(t)),
    [activePrevTickets]
  );

  // 2. Open > 8h tickets (current & prior)
  const openOver8hTickets = useMemo(
    () => activeTickets.filter((t) => isTicketOpenOver8Hours(t, nowMs)),
    [activeTickets, nowMs]
  );
  const prevOpenOver8hTickets = useMemo(
    () => activePrevTickets.filter((t) => isTicketOpenOver8Hours(t, nowMs)),
    [activePrevTickets, nowMs]
  );

  // 3. Closed without resolution (current & prior)
  const closedNoResTickets = useMemo(
    () => activeTickets.filter((t) => isTicketClosedWithoutResolution(t)),
    [activeTickets]
  );
  const prevClosedNoResTickets = useMemo(
    () => activePrevTickets.filter((t) => isTicketClosedWithoutResolution(t)),
    [activePrevTickets]
  );
  const unverifiedClosedCount = useMemo(
    () =>
      activeTickets.filter((t) => needsResolutionNoteVerification(t)).length +
      activePrevTickets.filter((t) => needsResolutionNoteVerification(t)).length,
    [activeTickets, activePrevTickets]
  );

  const unassignedColumns = useMemo<BarColumnItem[]>(
    () =>
      PRIORITY_TIERS.map((tier) => {
        const matched = unassignedTickets.filter((t) => t.priority === tier.priority);
        const prevMatched = prevUnassignedTickets.filter((t) => t.priority === tier.priority);
        return {
          key: tier.priority,
          label: tier.priority,
          count: matched.length,
          prevCount: prevMatched.length,
          fill: tier.fill,
          darkFillClass: tier.darkFillClass,
          tickets: matched,
          drillPatch: {
            ...groupDrillPatch,
            ...dateRangePatch,
            hygieneFilter: 'unassigned',
            priority: tier.priority,
          },
          prevDrillPatch: {
            ...groupDrillPatch,
            ...prevDateRangePatch,
            hygieneFilter: 'unassigned',
            priority: tier.priority,
          },
        };
      }),
    [unassignedTickets, prevUnassignedTickets, groupDrillPatch, dateRangePatch, prevDateRangePatch]
  );

  const open8hColumns = useMemo<BarColumnItem[]>(
    () =>
      OPEN_AGE_TIERS.map((tier) => {
        const matchesTier = (t: TicketRecord) => {
          const hrs = getOpenAgeHours(t, nowMs);
          if (tier.key === '8_24h') return hrs > 8 && hrs <= 24;
          if (tier.key === '1_3d') return hrs > 24 && hrs <= 72;
          if (tier.key === '3_7d') return hrs > 72 && hrs <= 168;
          return hrs > 168;
        };
        const matched = openOver8hTickets.filter(matchesTier);
        const prevMatched = prevOpenOver8hTickets.filter(matchesTier);
        return {
          key: tier.key,
          label: tier.label,
          count: matched.length,
          prevCount: prevMatched.length,
          fill: tier.fill,
          darkFillClass: tier.darkFillClass,
          tickets: matched,
          drillPatch: {
            ...groupDrillPatch,
            ...dateRangePatch,
            hygieneFilter: 'open_gt_8h',
            hygieneAgeBucket: tier.key,
          },
          prevDrillPatch: {
            ...groupDrillPatch,
            ...prevDateRangePatch,
            hygieneFilter: 'open_gt_8h',
            hygieneAgeBucket: tier.key,
          },
        };
      }),
    [openOver8hTickets, prevOpenOver8hTickets, nowMs, groupDrillPatch, dateRangePatch, prevDateRangePatch]
  );

  const closedNoResAgentRows = useMemo(() => {
    const currMap = new Map<string, TicketRecord[]>();
    const prevMap = new Map<string, TicketRecord[]>();

    for (const t of closedNoResTickets) {
      const name = t.agent || 'Unassigned';
      const arr = currMap.get(name) || [];
      arr.push(t);
      currMap.set(name, arr);
    }
    for (const t of prevClosedNoResTickets) {
      const name = t.agent || 'Unassigned';
      const arr = prevMap.get(name) || [];
      arr.push(t);
      prevMap.set(name, arr);
    }

    const allAgents = new Set<string>([...currMap.keys(), ...prevMap.keys()]);
    const sorted = Array.from(allAgents)
      .map((agent) => {
        const currList = currMap.get(agent) || [];
        const prevList = prevMap.get(agent) || [];
        return {
          agent,
          count: currList.length,
          prevCount: prevList.length,
          tickets: currList,
          prevTickets: prevList,
        };
      })
      .sort(
        (a, b) =>
          b.count - a.count || b.prevCount - a.prevCount || a.agent.localeCompare(b.agent)
      );

    if (sorted.length <= 6) {
      return sorted.map((row) => ({
        key: row.agent,
        label: row.agent,
        count: row.count,
        prevCount: row.prevCount,
        tickets: row.tickets,
        drillPatch: {
          ...groupDrillPatch,
          ...dateRangePatch,
          hygieneFilter: 'closed_no_resolution' as const,
          agent: row.agent,
        },
        prevDrillPatch: {
          ...groupDrillPatch,
          ...prevDateRangePatch,
          hygieneFilter: 'closed_no_resolution' as const,
          agent: row.agent,
        },
      }));
    }

    const topFive: Array<{
      key: string;
      label: string;
      count: number;
      prevCount: number;
      tickets: TicketRecord[];
      drillPatch: ExecutiveDrilldownPatch;
      prevDrillPatch: ExecutiveDrilldownPatch;
    }> = sorted.slice(0, 5).map((row) => ({
      key: row.agent,
      label: row.agent,
      count: row.count,
      prevCount: row.prevCount,
      tickets: row.tickets,
      drillPatch: {
        ...groupDrillPatch,
        ...dateRangePatch,
        hygieneFilter: 'closed_no_resolution' as const,
        agent: row.agent,
      },
      prevDrillPatch: {
        ...groupDrillPatch,
        ...prevDateRangePatch,
        hygieneFilter: 'closed_no_resolution' as const,
        agent: row.agent,
      },
    }));
    const restCurrTickets = sorted.slice(5).flatMap((r) => r.tickets);
    const restPrevTickets = sorted.slice(5).flatMap((r) => r.prevTickets);
    topFive.push({
      key: '__other__',
      label: `Other (${sorted.length - 5} agents)`,
      count: restCurrTickets.length,
      prevCount: restPrevTickets.length,
      tickets: restCurrTickets,
      drillPatch: {
        ...groupDrillPatch,
        ...dateRangePatch,
        hygieneFilter: 'closed_no_resolution' as const,
      },
      prevDrillPatch: {
        ...groupDrillPatch,
        ...prevDateRangePatch,
        hygieneFilter: 'closed_no_resolution' as const,
      },
    });
    return topFive;
  }, [closedNoResTickets, prevClosedNoResTickets, groupDrillPatch, dateRangePatch, prevDateRangePatch]);

  // 4. Ticket concentration by Location / Station or Battalion
  const locationCurrPool = useMemo(
    () =>
      locationQueueScope === 'hygiene'
        ? activeTickets.filter((t) => isTicketAnyHygieneIssue(t, nowMs))
        : activeTickets,
    [activeTickets, locationQueueScope, nowMs]
  );

  const locationPrevPool = useMemo(
    () =>
      locationQueueScope === 'hygiene'
        ? activePrevTickets.filter((t) => isTicketAnyHygieneIssue(t, nowMs))
        : activePrevTickets,
    [activePrevTickets, locationQueueScope, nowMs]
  );

  const locationRows = useMemo(() => {
    const getKey = (t: TicketRecord) =>
      locationDimension === 'station' ? extractTicketLocation(t) : extractTicketBattalion(t);

    const currMap = new Map<string, TicketRecord[]>();
    const prevMap = new Map<string, TicketRecord[]>();

    for (const t of locationCurrPool) {
      const k = getKey(t);
      const arr = currMap.get(k) || [];
      arr.push(t);
      currMap.set(k, arr);
    }
    for (const t of locationPrevPool) {
      const k = getKey(t);
      const arr = prevMap.get(k) || [];
      arr.push(t);
      prevMap.set(k, arr);
    }

    const keys = Array.from(new Set([...currMap.keys(), ...prevMap.keys()]));
    const totalCurr = Math.max(1, locationCurrPool.length);

    const sorted = keys
      .map((name) => {
        const currList = currMap.get(name) || [];
        const prevList = prevMap.get(name) || [];
        const hygieneCount = currList.filter((t) => isTicketAnyHygieneIssue(t, nowMs)).length;
        return {
          name,
          count: currList.length,
          prevCount: prevList.length,
          sharePct: locationCurrPool.length > 0 ? Math.round((currList.length / totalCurr) * 100) : 0,
          hygieneCount,
          tickets: currList,
          prevTickets: prevList,
        };
      })
      .sort((a, b) => {
        if (a.name === 'Unspecified' && b.name !== 'Unspecified') return 1;
        if (b.name === 'Unspecified' && a.name !== 'Unspecified') return -1;
        return b.count - a.count || b.prevCount - a.prevCount || a.name.localeCompare(b.name);
      });

    const buildDrillPatch = (
      name: string | null,
      periodPatch: Partial<ExecutiveDrilldownPatch>
    ): ExecutiveDrilldownPatch => ({
      ...groupDrillPatch,
      ...periodPatch,
      ...(locationQueueScope === 'hygiene' ? {hygieneFilter: 'any_hygiene' as const} : {}),
      ...(name
        ? locationDimension === 'station'
          ? {station: name}
          : {battalion: name}
        : {}),
    });

    if (sorted.length <= 10) {
      return sorted.map((row) => ({
        key: row.name,
        label: row.name,
        count: row.count,
        prevCount: row.prevCount,
        sharePct: row.sharePct,
        hygieneCount: row.hygieneCount,
        tickets: row.tickets,
        drillPatch: buildDrillPatch(row.name, dateRangePatch),
        prevDrillPatch: buildDrillPatch(row.name, prevDateRangePatch),
      }));
    }

    const topNine = sorted.slice(0, 9).map((row) => ({
      key: row.name,
      label: row.name,
      count: row.count,
      prevCount: row.prevCount,
      sharePct: row.sharePct,
      hygieneCount: row.hygieneCount,
      tickets: row.tickets,
      drillPatch: buildDrillPatch(row.name, dateRangePatch),
      prevDrillPatch: buildDrillPatch(row.name, prevDateRangePatch),
    }));

    const restCurr = sorted.slice(9).flatMap((r) => r.tickets);
    const restPrev = sorted.slice(9).flatMap((r) => r.prevTickets);
    topNine.push({
      key: '__other__',
      label: `Other (${sorted.length - 9} ${locationDimension === 'station' ? 'locations' : 'battalions'})`,
      count: restCurr.length,
      prevCount: restPrev.length,
      sharePct: locationCurrPool.length > 0 ? Math.round((restCurr.length / totalCurr) * 100) : 0,
      hygieneCount: restCurr.filter((t) => isTicketAnyHygieneIssue(t, nowMs)).length,
      tickets: restCurr,
      drillPatch: buildDrillPatch(null, dateRangePatch),
      prevDrillPatch: buildDrillPatch(null, prevDateRangePatch),
    });

    return topNine;
  }, [
    locationCurrPool,
    locationPrevPool,
    locationDimension,
    locationQueueScope,
    nowMs,
    groupDrillPatch,
    dateRangePatch,
    prevDateRangePatch,
  ]);

  const topLocationEntry = useMemo(
    () => locationRows.find((r) => r.key !== '__other__' && r.key !== 'Unspecified' && r.count > 0) ?? locationRows[0] ?? null,
    [locationRows]
  );

  const unassignedAxis = useMemo(
    () =>
      computeAxisTicks(
        unassignedColumns.flatMap((c) => (hasPrevComparison ? [c.count, c.prevCount] : [c.count]))
      ),
    [unassignedColumns, hasPrevComparison]
  );
  const open8hAxis = useMemo(
    () =>
      computeAxisTicks(
        open8hColumns.flatMap((c) => (hasPrevComparison ? [c.count, c.prevCount] : [c.count]))
      ),
    [open8hColumns, hasPrevComparison]
  );
  const maxNoResCount = useMemo(
    () =>
      Math.max(
        1,
        ...closedNoResAgentRows.flatMap((r) =>
          hasPrevComparison ? [r.count, r.prevCount] : [r.count]
        )
      ),
    [closedNoResAgentRows, hasPrevComparison]
  );
  const maxLocationCount = useMemo(
    () =>
      Math.max(
        1,
        ...locationRows.flatMap((r) =>
          hasPrevComparison ? [r.count, r.prevCount] : [r.count]
        )
      ),
    [locationRows, hasPrevComparison]
  );

  const getDrillUrl = (drill: ExecutiveDrilldownPatch) =>
    buildShareUrl ? buildShareUrl({drill}) : '#';
  const getChartShareUrl = (focusChart: DashboardFocusChartId) =>
    buildShareUrl
      ? buildShareUrl({focusChart})
      : typeof window !== 'undefined'
        ? window.location.href
        : '';

  const deptSlug = departmentLabel.toLowerCase().replace(/\s+/g, '-');
  const activeScopeSummary =
    scopeMode === 'timeslice'
      ? hasPrevComparison && prevRangeLabel
        ? `${effectiveCurrLabel} vs ${prevRangeLabel}`
        : effectiveCurrLabel
      : `All imported dates (${granularity}ly view)`;

  const handleDownloadSvg = (ref: React.RefObject<SVGSVGElement | null>, filename: string) => {
    if (!ref.current) return;
    const raw = new XMLSerializer().serializeToString(ref.current);
    triggerFileDownload(raw, filename, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadHtml = (
    ref: React.RefObject<SVGSVGElement | null>,
    focusChart: DashboardFocusChartId,
    title: string,
    subtitle: string,
    filename: string,
    segments: Array<{
      key: string;
      label: string;
      metricSummary: string;
      drillPatch: ExecutiveDrilldownPatch;
      tickets: TicketRecord[];
    }>
  ) => {
    if (!ref.current) return;
    const raw = new XMLSerializer().serializeToString(ref.current);
    const html = buildInteractiveShareHtml({
      title: `${title} — ${departmentLabel}`,
      subtitle: `${activeScopeSummary} · ${subtitle}`,
      svgMarkup: raw,
      liveShareUrl: getChartShareUrl(focusChart),
      freshserviceDomain,
      segments: segments.map((s) => ({
        key: s.key,
        label: s.label,
        metricSummary: s.metricSummary,
        portalUrl: getDrillUrl(s.drillPatch),
        tickets: s.tickets,
      })),
    });
    triggerFileDownload(html, filename, 'text/html;charset=utf-8');
  };

  const renderVerticalBarChart = (
    svgRef: React.RefObject<SVGSVGElement | null>,
    columns: BarColumnItem[],
    axis: {yMax: number; ticks: number[]},
    hoveredIdx: number | null,
    setHoveredIdx: (idx: number | null) => void,
    ariaLabel: string,
    totalCount: number,
    prevTotalCount: number
  ) => {
    const W = 420;
    const H = 212;
    const padL = 34;
    const padR = 14;
    const padT = 22;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const slotW = plotW / columns.length;

    return (
      <div className="relative flex-1 flex items-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto overflow-visible select-none"
          role="img"
          aria-label={ariaLabel}
        >
          {axis.ticks.map((tick) => {
            const y = padT + plotH - (tick / axis.yMax) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  className="text-md-outline-variant/40 stroke-current"
                  strokeWidth={1}
                />
                <text
                  x={padL - 7}
                  y={y + 4}
                  textAnchor="end"
                  fill="#64748b"
                  className="fill-md-on-surface-variant text-[10.5px] font-sans tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {columns.map((col, idx) => {
            const isHovered = hoveredIdx === idx;
            const slotLeft = padL + idx * slotW;
            const barGap = 4;
            const singleBarW = Math.min(54, slotW * 0.56);
            const groupedBarW = Math.min(26, (slotW * 0.68 - barGap) / 2);

            const currH = Math.max(col.count > 0 ? 4 : 0, (col.count / axis.yMax) * plotH);
            const currY = padT + plotH - currH;
            const prevH = Math.max(col.prevCount > 0 ? 4 : 0, (col.prevCount / axis.yMax) * plotH);
            const prevY = padT + plotH - prevH;

            const currX = hasPrevComparison
              ? slotLeft + (slotW - (groupedBarW * 2 + barGap)) / 2
              : slotLeft + (slotW - singleBarW) / 2;
            const prevX = currX + groupedBarW + barGap;

            return (
              <g
                key={col.key}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <a
                  href={getDrillUrl(col.drillPatch)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-seg-idx={idx}
                  onClick={(e) => {
                    e.preventDefault();
                    onDrillToExplorer(col.drillPatch);
                  }}
                  className="cursor-pointer"
                >
                  <rect
                    x={slotLeft}
                    y={padT - 8}
                    width={hasPrevComparison ? slotW / 2 : slotW}
                    height={plotH + padB + 8}
                    fill="transparent"
                  />
                  {currH > 0 && (
                    <rect
                      x={currX}
                      y={currY}
                      width={hasPrevComparison ? groupedBarW : singleBarW}
                      height={currH}
                      rx={3}
                      fill={col.fill}
                      className={`${col.darkFillClass} transition-opacity ${
                        isHovered ? 'opacity-85' : 'opacity-100'
                      }`}
                    />
                  )}
                  <text
                    x={currX + (hasPrevComparison ? groupedBarW : singleBarW) / 2}
                    y={Math.max(13, currY - 6)}
                    textAnchor="middle"
                    fill="#0f172a"
                    className="fill-md-on-surface text-[11px] font-semibold font-sans tabular-nums"
                  >
                    {col.count}
                  </text>
                </a>

                {hasPrevComparison && (
                  <a
                    href={getDrillUrl(col.prevDrillPatch)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      onDrillToExplorer(col.prevDrillPatch);
                    }}
                    className="cursor-pointer"
                  >
                    <rect
                      x={slotLeft + slotW / 2}
                      y={padT - 8}
                      width={slotW / 2}
                      height={plotH + padB + 8}
                      fill="transparent"
                    />
                    {prevH > 0 && (
                      <rect
                        x={prevX}
                        y={prevY}
                        width={groupedBarW}
                        height={prevH}
                        rx={3}
                        fill="#CBD5E1"
                        stroke="#94A3B8"
                        strokeWidth={1}
                        className={`fill-slate-300 dark:fill-slate-600 stroke-slate-400 dark:stroke-slate-500 transition-opacity ${
                          isHovered ? 'opacity-80' : 'opacity-95'
                        }`}
                      />
                    )}
                    <text
                      x={prevX + groupedBarW / 2}
                      y={Math.max(13, prevY - 6)}
                      textAnchor="middle"
                      fill="#64748b"
                      className="fill-md-on-surface-variant text-[10px] font-medium font-sans tabular-nums"
                    >
                      {col.prevCount}
                    </text>
                  </a>
                )}

                <text
                  x={slotLeft + slotW / 2}
                  y={H - 9}
                  textAnchor="middle"
                  fill="#64748b"
                  className={`text-[11px] font-sans pointer-events-none ${
                    isHovered
                      ? 'fill-md-on-surface font-semibold'
                      : 'fill-md-on-surface-variant'
                  }`}
                >
                  {col.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hoveredIdx !== null && columns[hoveredIdx] && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 right-1 rounded-xl px-2.5 py-1.5 text-xs shadow-lg border bg-[var(--md-tooltip-bg)] text-[var(--md-tooltip-text)] border-[var(--md-tooltip-border)] tabular-nums z-10"
          >
            <div className="font-semibold">{columns[hoveredIdx].label}</div>
            <div>
              Current: {columns[hoveredIdx].count}
              {totalCount > 0
                ? ` (${Math.round((columns[hoveredIdx].count / totalCount) * 100)}%)`
                : ''}
            </div>
            {hasPrevComparison && (
              <div className="text-[11px] opacity-85">
                Prior ({prevRangeLabel}): {columns[hoveredIdx].prevCount}
                {prevTotalCount > 0
                  ? ` (${Math.round((columns[hoveredIdx].prevCount / prevTotalCount) * 100)}%)`
                  : ''}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Timeslice Scope Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
            Ticket hygiene overview
          </h2>
          <p className="text-xs sm:text-sm text-md-on-surface-variant mt-0.5 tabular-nums">
            <span>{departmentLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>{activeScopeSummary}</span>
            <span aria-hidden="true"> · </span>
            <span>{activeTickets.length} tickets evaluated</span>
            <span aria-hidden="true"> · </span>
            <span>{unassignedTickets.length} unassigned</span>
            <span aria-hidden="true"> · </span>
            <span>{openOver8hTickets.length} open &gt; 8 hrs</span>
            <span aria-hidden="true"> · </span>
            <span>{closedNoResTickets.length} closed without resolution</span>
          </p>
        </div>

        <div
          role="group"
          aria-label="Ticket hygiene date scope"
          className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full"
        >
          <button
            type="button"
            onClick={() => setScopeMode('timeslice')}
            className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'timeslice'
                ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                : 'text-md-on-surface-variant hover:text-md-on-surface'
            }`}
          >
            Selected Timeslice{timesliceLabel ? ` (${timesliceLabel})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setScopeMode('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'all'
                ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                : 'text-md-on-surface-variant hover:text-md-on-surface'
            }`}
          >
            All Imported Dates ({tickets.length})
          </button>
        </div>
      </div>

      {/* 3 Core Hygiene Charts with Previous Period Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* 1. Unassigned tickets */}
        <section
          ref={unassignedSectionRef}
          aria-label="Unassigned tickets"
          className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-shadow ${
            focusedChartId === 'hygiene_unassigned' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-display font-semibold text-md-on-surface">
                Unassigned tickets
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Active tickets with no assigned agent
              </p>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    ...groupDrillPatch,
                    ...dateRangePatch,
                    hygieneFilter: 'unassigned',
                  })
                }
                className="mt-2 inline-flex items-baseline gap-1.5 text-2xl font-display font-bold tracking-tight tabular-nums text-md-on-surface hover:text-md-primary transition-colors cursor-pointer"
              >
                <span>{unassignedTickets.length}</span>
                <span className="text-xs font-sans font-normal text-md-on-surface-variant">
                  {unassignedTickets.length === 1 ? 'ticket' : 'tickets'}
                </span>
              </button>
              <HygieneDeltaLine
                current={unassignedTickets.length}
                previous={prevUnassignedTickets.length}
                prevLabel={prevRangeLabel}
                hasComparison={hasPrevComparison}
                lowerIsBetter
              />
            </div>
            <ShareChartPopover
              compact
              getShareUrl={() => getChartShareUrl('hygiene_unassigned')}
              onDownloadInteractiveHtml={() =>
                handleDownloadHtml(
                  unassignedSvgRef,
                  'hygiene_unassigned',
                  'Unassigned tickets by priority',
                  'Active tickets with no assigned agent · Click any bar to inspect tickets & Freshservice links',
                  `hygiene-unassigned-${deptSlug}.html`,
                  unassignedColumns.map((col) => ({
                    key: col.key,
                    label: col.label,
                    metricSummary: hasPrevComparison
                      ? `${col.count} unassigned (prior: ${col.prevCount})`
                      : `${col.count} unassigned`,
                    drillPatch: col.drillPatch,
                    tickets: col.tickets,
                  }))
                )
              }
              onDownloadSvg={() =>
                handleDownloadSvg(unassignedSvgRef, `hygiene-unassigned-${deptSlug}.svg`)
              }
            />
          </div>

          {hasPrevComparison && (
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-md-on-surface-variant">
              <span className="inline-flex items-center gap-1.5 font-medium text-md-on-surface">
                <span className="w-3 h-2.5 rounded-xs bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#1D74E2]" />
                {effectiveCurrLabel} (by priority)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 border border-slate-400 dark:border-slate-500" />
                {prevRangeLabel}
              </span>
            </div>
          )}

          {renderVerticalBarChart(
            unassignedSvgRef,
            unassignedColumns,
            unassignedAxis,
            hoveredUnassignedIdx,
            setHoveredUnassignedIdx,
            `Unassigned ${departmentLabel} tickets by priority: ${unassignedColumns
              .map((c) => `${c.label}: ${c.count}`)
              .join(', ')}`,
            unassignedTickets.length,
            prevUnassignedTickets.length
          )}
        </section>

        {/* 2. Tickets in open status for more than 8 hrs */}
        <section
          ref={open8hSectionRef}
          aria-label="Tickets in open status for more than 8 hours"
          className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-shadow ${
            focusedChartId === 'hygiene_open_8h' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-display font-semibold text-md-on-surface">
                Open status &gt; 8 hrs
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Tickets sitting in Open status past 8 hours
              </p>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    ...groupDrillPatch,
                    ...dateRangePatch,
                    hygieneFilter: 'open_gt_8h',
                  })
                }
                className="mt-2 inline-flex items-baseline gap-1.5 text-2xl font-display font-bold tracking-tight tabular-nums text-md-on-surface hover:text-md-primary transition-colors cursor-pointer"
              >
                <span>{openOver8hTickets.length}</span>
                <span className="text-xs font-sans font-normal text-md-on-surface-variant">
                  {openOver8hTickets.length === 1 ? 'ticket' : 'tickets'}
                </span>
              </button>
              <HygieneDeltaLine
                current={openOver8hTickets.length}
                previous={prevOpenOver8hTickets.length}
                prevLabel={prevRangeLabel}
                hasComparison={hasPrevComparison}
                lowerIsBetter
              />
            </div>
            <ShareChartPopover
              compact
              getShareUrl={() => getChartShareUrl('hygiene_open_8h')}
              onDownloadInteractiveHtml={() =>
                handleDownloadHtml(
                  open8hSvgRef,
                  'hygiene_open_8h',
                  'Open status > 8 hours',
                  'Tickets sitting in Open status for more than 8 hours · Click any bar to inspect tickets & Freshservice links',
                  `hygiene-open-over-8h-${deptSlug}.html`,
                  open8hColumns.map((col) => ({
                    key: col.key,
                    label: col.label,
                    metricSummary: hasPrevComparison
                      ? `${col.count} open (prior: ${col.prevCount})`
                      : `${col.count} open`,
                    drillPatch: col.drillPatch,
                    tickets: col.tickets,
                  }))
                )
              }
              onDownloadSvg={() =>
                handleDownloadSvg(open8hSvgRef, `hygiene-open-over-8h-${deptSlug}.svg`)
              }
            />
          </div>

          {hasPrevComparison && (
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-md-on-surface-variant">
              <span className="inline-flex items-center gap-1.5 font-medium text-md-on-surface">
                <span className="w-3 h-2.5 rounded-xs bg-gradient-to-r from-[#D97706] via-[#EA580C] to-[#991B1B]" />
                {effectiveCurrLabel} (by age)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 border border-slate-400 dark:border-slate-500" />
                {prevRangeLabel}
              </span>
            </div>
          )}

          {renderVerticalBarChart(
            open8hSvgRef,
            open8hColumns,
            open8hAxis,
            hoveredOpen8hIdx,
            setHoveredOpen8hIdx,
            `${departmentLabel} tickets in Open status over 8 hours: ${open8hColumns
              .map((c) => `${c.label}: ${c.count}`)
              .join(', ')}`,
            openOver8hTickets.length,
            prevOpenOver8hTickets.length
          )}
        </section>

        {/* 3. Closed tickets without resolution */}
        <section
          ref={noResSectionRef}
          aria-label="Closed tickets without resolution"
          className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-shadow ${
            focusedChartId === 'hygiene_no_resolution' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-display font-semibold text-md-on-surface">
                Closed without resolution
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Closed or resolved tickets missing a resolution note
              </p>
              <button
                type="button"
                onClick={() =>
                  onDrillToExplorer({
                    ...groupDrillPatch,
                    ...dateRangePatch,
                    hygieneFilter: 'closed_no_resolution',
                  })
                }
                className="mt-2 inline-flex items-baseline gap-1.5 text-2xl font-display font-bold tracking-tight tabular-nums text-md-on-surface hover:text-md-primary transition-colors cursor-pointer"
              >
                <span>{closedNoResTickets.length}</span>
                <span className="text-xs font-sans font-normal text-md-on-surface-variant">
                  {closedNoResTickets.length === 1 ? 'ticket' : 'tickets'}
                </span>
              </button>
              <HygieneDeltaLine
                current={closedNoResTickets.length}
                previous={prevClosedNoResTickets.length}
                prevLabel={prevRangeLabel}
                hasComparison={hasPrevComparison}
                lowerIsBetter
              />
              {sourceKind === 'freshservice_api' && (isHydratingResolutionNotes || unverifiedClosedCount > 0) && (
                <p className="text-[11px] text-md-on-surface-variant mt-1 tabular-nums">
                  Verifying resolution notes ({unverifiedClosedCount} remaining)…
                </p>
              )}
            </div>
            {closedNoResAgentRows.length > 0 && (
              <ShareChartPopover
                compact
                getShareUrl={() => getChartShareUrl('hygiene_no_resolution')}
                onDownloadInteractiveHtml={() =>
                  handleDownloadHtml(
                    noResSvgRef,
                    'hygiene_no_resolution',
                    'Closed tickets without resolution',
                    'Closed or resolved tickets missing resolution notes by agent · Click any row to inspect tickets',
                    `hygiene-closed-no-resolution-${deptSlug}.html`,
                    closedNoResAgentRows.map((row) => ({
                      key: row.key,
                      label: row.label,
                      metricSummary: hasPrevComparison
                        ? `${row.count} missing (prior: ${row.prevCount})`
                        : `${row.count} missing resolution`,
                      drillPatch: row.drillPatch,
                      tickets: row.tickets,
                    }))
                  )
                }
                onDownloadSvg={() =>
                  handleDownloadSvg(noResSvgRef, `hygiene-closed-no-resolution-${deptSlug}.svg`)
                }
              />
            )}
          </div>

          {hasPrevComparison && closedNoResAgentRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-md-on-surface-variant">
              <span className="inline-flex items-center gap-1.5 font-medium text-md-on-surface">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#EA580C]" />
                {effectiveCurrLabel}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 border border-slate-400 dark:border-slate-500" />
                {prevRangeLabel}
              </span>
            </div>
          )}

          {closedNoResAgentRows.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-center">
              <p className="text-xs text-md-on-surface-variant">
                {sourceKind === 'freshservice_api' && (isHydratingResolutionNotes || unverifiedClosedCount > 0)
                  ? `Checking Freshservice resolution notes (${unverifiedClosedCount} remaining)…`
                  : unverifiedClosedCount > 0
                    ? 'Resolution notes were not included in this imported file.'
                    : `All closed ${departmentLabel} tickets in this view have a recorded resolution note.`}
              </p>
            </div>
          ) : (
            <div className="relative flex-1 flex items-center">
              <svg
                ref={noResSvgRef}
                viewBox="0 0 420 212"
                className="w-full h-auto overflow-visible select-none"
                role="img"
                aria-label={`Closed ${departmentLabel} tickets without resolution notes by agent`}
              >
                {(() => {
                  const W = 420;
                  const H = 212;
                  const labelW = 134;
                  const rightPad = 36;
                  const barMaxW = W - labelW - rightPad;
                  const rowCount = closedNoResAgentRows.length;
                  const slotH = (H - 12) / Math.max(rowCount, 1);

                  return closedNoResAgentRows.map((row, idx) => {
                    const rowTop = 6 + idx * slotH;
                    const yCenter = rowTop + slotH / 2;
                    const currW = row.count > 0 ? Math.max(6, (row.count / maxNoResCount) * barMaxW) : 0;
                    const prevW =
                      row.prevCount > 0 ? Math.max(6, (row.prevCount / maxNoResCount) * barMaxW) : 0;
                    const displayLabel =
                      row.label.length > 18 ? `${row.label.slice(0, 17)}…` : row.label;

                    const singleBarH = Math.min(18, slotH * 0.56);
                    const dualBarH = Math.min(11, slotH * 0.34);
                    const currY = hasPrevComparison ? yCenter - dualBarH - 1.5 : yCenter - singleBarH / 2;
                    const prevY = yCenter + 1.5;

                    return (
                      <g key={row.key}>
                        <text
                          x={labelW - 10}
                          y={yCenter + 4}
                          textAnchor="end"
                          fill="#334155"
                          className="fill-md-on-surface text-[11px] font-sans"
                        >
                          {displayLabel}
                        </text>

                        <a
                          href={getDrillUrl(row.drillPatch)}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-seg-idx={idx}
                          onClick={(e) => {
                            e.preventDefault();
                            onDrillToExplorer(row.drillPatch);
                          }}
                          className="cursor-pointer"
                        >
                          <rect
                            x={0}
                            y={rowTop}
                            width={W}
                            height={hasPrevComparison ? slotH / 2 : slotH}
                            fill="transparent"
                          />
                          {currW > 0 && (
                            <rect
                              x={labelW}
                              y={currY}
                              width={currW}
                              height={hasPrevComparison ? dualBarH : singleBarH}
                              rx={2.5}
                              fill="#EA580C"
                              className="fill-[#EA580C] dark:fill-orange-500 hover:opacity-85 transition-opacity"
                            />
                          )}
                          <text
                            x={labelW + currW + 6}
                            y={currY + (hasPrevComparison ? dualBarH : singleBarH) / 2 + 3.5}
                            textAnchor="start"
                            fill="#0f172a"
                            className="fill-md-on-surface text-[10.5px] font-semibold font-sans tabular-nums"
                          >
                            {row.count}
                          </text>
                        </a>

                        {hasPrevComparison && (
                          <a
                            href={getDrillUrl(row.prevDrillPatch)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.preventDefault();
                              onDrillToExplorer(row.prevDrillPatch);
                            }}
                            className="cursor-pointer"
                          >
                            <rect
                              x={0}
                              y={rowTop + slotH / 2}
                              width={W}
                              height={slotH / 2}
                              fill="transparent"
                            />
                            {prevW > 0 && (
                              <rect
                                x={labelW}
                                y={prevY}
                                width={prevW}
                                height={dualBarH}
                                rx={2.5}
                                fill="#CBD5E1"
                                stroke="#94A3B8"
                                strokeWidth={1}
                                className="fill-slate-300 dark:fill-slate-600 stroke-slate-400 dark:stroke-slate-500 hover:opacity-85 transition-opacity"
                              />
                            )}
                            <text
                              x={labelW + prevW + 6}
                              y={prevY + dualBarH / 2 + 3.5}
                              textAnchor="start"
                              fill="#64748b"
                              className="fill-md-on-surface-variant text-[10px] font-medium font-sans tabular-nums"
                            >
                              {row.prevCount}
                            </text>
                          </a>
                        )}
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          )}
        </section>
      </div>

      {/* 4. Ticket Concentration by Location / Battalion */}
      <section
        ref={locationSectionRef}
        aria-label="Ticket concentration by location and battalion"
        className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 space-y-4 transition-shadow ${
          focusedChartId === 'hygiene_location' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-display font-semibold text-md-on-surface">
              Ticket concentration by {locationDimension === 'station' ? 'location' : 'battalion'}
            </h3>
            <p className="text-xs text-md-on-surface-variant tabular-nums">
              {locationQueueScope === 'all' ? 'All tickets' : 'Tickets with hygiene issues'} across{' '}
              {departmentLabel} · {activeScopeSummary}
              {hasPrevComparison && (
                <span>
                  {' '}
                  · {locationCurrPool.length} current vs {locationPrevPool.length} prior
                </span>
              )}
            </p>
            {topLocationEntry && locationCurrPool.length > 0 && (
              <p className="text-xs text-md-on-surface pt-0.5 tabular-nums">
                Top concentration:{' '}
                <span className="font-semibold text-md-primary">{topLocationEntry.label}</span>{' '}
                accounts for <span className="font-semibold">{topLocationEntry.sharePct}%</span> (
                {topLocationEntry.count} of {locationCurrPool.length})
                {hasPrevComparison && (
                  <span className="text-md-on-surface-variant">
                    {' '}
                    · prior period: {topLocationEntry.prevCount}
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Dimension toggle: Location vs Battalion */}
            <div
              role="group"
              aria-label="Group concentration by location or battalion"
              className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full"
            >
              <button
                type="button"
                onClick={() => setLocationDimension('station')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  locationDimension === 'station'
                    ? 'bg-md-primary text-md-on-primary shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Location / Station
              </button>
              <button
                type="button"
                onClick={() => setLocationDimension('battalion')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  locationDimension === 'battalion'
                    ? 'bg-md-primary text-md-on-primary shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Battalion
              </button>
            </div>

            {/* Scope toggle: All Tickets vs Hygiene Issues */}
            <div
              role="group"
              aria-label="Filter concentration chart by ticket type"
              className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full"
            >
              <button
                type="button"
                onClick={() => setLocationQueueScope('all')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  locationQueueScope === 'all'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                All Tickets
              </button>
              <button
                type="button"
                onClick={() => setLocationQueueScope('hygiene')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  locationQueueScope === 'hygiene'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Hygiene Issues
              </button>
            </div>

            {locationRows.length > 0 && (
              <ShareChartPopover
                compact
                getShareUrl={() => getChartShareUrl('hygiene_location')}
                onDownloadInteractiveHtml={() =>
                  handleDownloadHtml(
                    locationSvgRef,
                    'hygiene_location',
                    `Ticket concentration by ${locationDimension === 'station' ? 'location' : 'battalion'}`,
                    `${locationQueueScope === 'all' ? 'All tickets' : 'Tickets with hygiene issues'} · Click any bar to inspect tickets`,
                    `hygiene-concentration-${locationDimension}-${deptSlug}.html`,
                    locationRows.map((row) => ({
                      key: row.key,
                      label: row.label,
                      metricSummary: hasPrevComparison
                        ? `${row.count} (${row.sharePct}%) · prior: ${row.prevCount}`
                        : `${row.count} (${row.sharePct}%)`,
                      drillPatch: row.drillPatch,
                      tickets: row.tickets,
                    }))
                  )
                }
                onDownloadSvg={() =>
                  handleDownloadSvg(
                    locationSvgRef,
                    `hygiene-concentration-${locationDimension}-${deptSlug}.svg`
                  )
                }
              />
            )}
          </div>
        </div>

        {hasPrevComparison && locationRows.length > 0 && (
          <div className="flex flex-wrap items-center gap-5 text-xs text-md-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 font-medium text-md-on-surface">
              <span
                className={`w-2.5 h-2.5 rounded-xs ${
                  locationQueueScope === 'hygiene' ? 'bg-[#EA580C]' : 'bg-[#1D74E2]'
                }`}
              />
              {effectiveCurrLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 border border-slate-400 dark:border-slate-500" />
              {prevRangeLabel}
            </span>
          </div>
        )}

        {locationRows.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-xs sm:text-sm text-md-on-surface-variant">
              No {locationQueueScope === 'hygiene' ? 'hygiene-flagged ' : ''}tickets found for{' '}
              {departmentLabel} in this scope.
            </p>
          </div>
        ) : (
          <div className="relative">
            <svg
              ref={locationSvgRef}
              viewBox={`0 0 860 ${Math.max(160, locationRows.length * (hasPrevComparison ? 46 : 36) + 16)}`}
              className="w-full h-auto overflow-visible select-none"
              role="img"
              aria-label={`Ticket concentration by ${locationDimension === 'station' ? 'location' : 'battalion'} for ${departmentLabel}`}
            >
              {(() => {
                const W = 860;
                const rowStep = hasPrevComparison ? 46 : 36;
                const labelW = 165;
                const rightPad = 128;
                const barMaxW = W - labelW - rightPad;
                const primaryFill = locationQueueScope === 'hygiene' ? '#EA580C' : '#1D74E2';
                const primaryDarkClass =
                  locationQueueScope === 'hygiene' ? 'dark:fill-orange-500' : 'dark:fill-blue-500';

                return locationRows.map((row, idx) => {
                  const rowTop = 8 + idx * rowStep;
                  const yCenter = rowTop + rowStep / 2;
                  const currW =
                    row.count > 0 ? Math.max(8, (row.count / maxLocationCount) * barMaxW) : 0;
                  const prevW =
                    row.prevCount > 0
                      ? Math.max(8, (row.prevCount / maxLocationCount) * barMaxW)
                      : 0;
                  const isHovered = hoveredLocationIdx === idx;
                  const displayLabel =
                    row.label.length > 22 ? `${row.label.slice(0, 21)}…` : row.label;

                  const singleBarH = 18;
                  const dualBarH = 12;
                  const currY = hasPrevComparison ? yCenter - dualBarH - 1.5 : yCenter - singleBarH / 2;
                  const prevY = yCenter + 1.5;

                  return (
                    <g
                      key={row.key}
                      onMouseEnter={() => setHoveredLocationIdx(idx)}
                      onMouseLeave={() => setHoveredLocationIdx(null)}
                    >
                      {idx > 0 && (
                        <line
                          x1={labelW}
                          x2={W - 12}
                          y1={rowTop}
                          y2={rowTop}
                          stroke="#e2e8f0"
                          className="text-md-outline-variant/30 stroke-current"
                          strokeWidth={1}
                        />
                      )}

                      <text
                        x={labelW - 12}
                        y={yCenter + 4}
                        textAnchor="end"
                        fill="#334155"
                        className={`text-xs font-sans ${
                          isHovered
                            ? 'fill-md-primary font-semibold'
                            : 'fill-md-on-surface font-medium'
                        }`}
                      >
                        {displayLabel}
                      </text>

                      <a
                        href={getDrillUrl(row.drillPatch)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-seg-idx={idx}
                        onClick={(e) => {
                          e.preventDefault();
                          onDrillToExplorer(row.drillPatch);
                        }}
                        className="cursor-pointer"
                      >
                        <rect
                          x={0}
                          y={rowTop}
                          width={W}
                          height={hasPrevComparison ? rowStep / 2 : rowStep}
                          fill="transparent"
                        />
                        {currW > 0 && (
                          <rect
                            x={labelW}
                            y={currY}
                            width={currW}
                            height={hasPrevComparison ? dualBarH : singleBarH}
                            rx={3}
                            fill={primaryFill}
                            className={`${primaryDarkClass} transition-opacity ${
                              isHovered ? 'opacity-85' : 'opacity-100'
                            }`}
                          />
                        )}
                        <text
                          x={labelW + currW + 8}
                          y={currY + (hasPrevComparison ? dualBarH : singleBarH) / 2 + 4}
                          textAnchor="start"
                          fill="#0f172a"
                          className="fill-md-on-surface text-xs font-semibold font-sans tabular-nums"
                        >
                          {row.count} ({row.sharePct}%)
                        </text>
                      </a>

                      {hasPrevComparison && (
                        <a
                          href={getDrillUrl(row.prevDrillPatch)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            onDrillToExplorer(row.prevDrillPatch);
                          }}
                          className="cursor-pointer"
                        >
                          <rect
                            x={0}
                            y={rowTop + rowStep / 2}
                            width={W}
                            height={rowStep / 2}
                            fill="transparent"
                          />
                          {prevW > 0 && (
                            <rect
                              x={labelW}
                              y={prevY}
                              width={prevW}
                              height={dualBarH}
                              rx={3}
                              fill="#CBD5E1"
                              stroke="#94A3B8"
                              strokeWidth={1}
                              className="fill-slate-300 dark:fill-slate-600 stroke-slate-400 dark:stroke-slate-500 transition-opacity hover:opacity-85"
                            />
                          )}
                          <text
                            x={labelW + prevW + 8}
                            y={prevY + dualBarH / 2 + 3.5}
                            textAnchor="start"
                            fill="#64748b"
                            className="fill-md-on-surface-variant text-[11px] font-medium font-sans tabular-nums"
                          >
                            {row.prevCount} prior
                          </text>
                        </a>
                      )}
                    </g>
                  );
                });
              })()}
            </svg>

            {hoveredLocationIdx !== null && locationRows[hoveredLocationIdx] && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 right-1 rounded-xl px-3 py-2 text-xs shadow-lg border bg-[var(--md-tooltip-bg)] text-[var(--md-tooltip-text)] border-[var(--md-tooltip-border)] tabular-nums z-10"
              >
                <div className="font-semibold">{locationRows[hoveredLocationIdx].label}</div>
                <div>
                  Current: {locationRows[hoveredLocationIdx].count} tickets (
                  {locationRows[hoveredLocationIdx].sharePct}% share)
                </div>
                {locationQueueScope === 'all' && (
                  <div className="text-[11px] opacity-90">
                    Hygiene issues: {locationRows[hoveredLocationIdx].hygieneCount}
                  </div>
                )}
                {hasPrevComparison && (
                  <div className="text-[11px] opacity-85">
                    Prior ({prevRangeLabel}): {locationRows[hoveredLocationIdx].prevCount}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
