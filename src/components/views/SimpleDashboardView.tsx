import React, {useEffect, useMemo, useRef, useState} from 'react';
import {TrendingUp} from 'lucide-react';
import type {DataSourceMeta, Granularity, TicketRecord} from '../../types/ticket';
import {
  computePercentChange,
  formatSignedPercent,
  mean,
  resolveActiveTimeslice,
  toLocalDayStr,
} from '../../utils/analytics';
import {
  buildInteractiveShareHtml,
  type DashboardFocusChartId,
  triggerFileDownload,
} from '../../utils/chartShare';
import {isTicketActiveStatus, isTicketClosedStatus} from '../../utils/ticketStatus';
import {ShareChartPopover} from '../ui/ShareChartPopover';
import type {ExecutiveDrilldownPatch} from './ExecutiveDashboardView';
import {KpiTrendModal, type KpiTrendRequest} from './KpiTrendModal';
import {SimpleExecutiveInsights} from './SimpleExecutiveInsights';

interface SimpleDashboardViewProps {
  tickets: TicketRecord[];
  granularity: Granularity;
  sourceKind?: DataSourceMeta['kind'];
  selectedPeriodKey: string | null;
  selectedDepartment?: string;
  departmentLabel?: string;
  canChangeDepartment?: boolean;
  freshserviceDomain?: string | null;
  focusedChartId?: DashboardFocusChartId | null;
  buildDashboardShareUrl?: (opts: {
    focusChart?: DashboardFocusChartId;
    drill?: ExecutiveDrilldownPatch;
  }) => string;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
  onOpenImport?: () => void;
}

function parseUtcDayNoon(dayStr: string): Date {
  const [y, m, d] = dayStr.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

function addDaysToDayStr(dayStr: string, deltaDays: number): string {
  const dt = parseUtcDayNoon(dayStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(startStr: string, endStr: string): number {
  const s = parseUtcDayNoon(startStr).getTime();
  const e = parseUtcDayNoon(endStr).getTime();
  return Math.max(1, Math.round((e - s) / 86400_000) + 1);
}

function formatReadableRange(startStr: string, endStr: string, fullMonthStyle = false): string {
  const s = parseUtcDayNoon(startStr);
  const e = parseUtcDayNoon(endStr);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const sameMonth = sameYear && s.getUTCMonth() === e.getUTCMonth();

  if (fullMonthStyle && sameMonth) {
    return s.toLocaleString('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'});
  }

  const startMonthLong = s.toLocaleString('en-US', {month: 'long', timeZone: 'UTC'});
  if (sameMonth) {
    return `${startMonthLong} ${s.getUTCDate()}–${e.getUTCDate()}`;
  }
  const startShort = s.toLocaleString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
  const endShort = e.toLocaleString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
  return `${startShort}–${endShort}`;
}

function formatShortRange(startStr: string, endStr: string, fullMonthStyle = false): string {
  const s = parseUtcDayNoon(startStr);
  const e = parseUtcDayNoon(endStr);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const sameMonth = sameYear && s.getUTCMonth() === e.getUTCMonth();

  const monthShort = s.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  if (fullMonthStyle && sameMonth) {
    return `${monthShort} ${s.getUTCFullYear()}`;
  }
  if (sameMonth) {
    return `${monthShort} ${s.getUTCDate()}–${e.getUTCDate()}`;
  }
  const endMonthShort = e.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  return `${monthShort} ${s.getUTCDate()}–${endMonthShort} ${e.getUTCDate()}`;
}

interface PeriodMetricsSummary {
  newTickets: TicketRecord[];
  resolvedTickets: TicketRecord[];
  newCount: number;
  resolvedCount: number;
  avgRespondHours: number | null;
  avgResolveDays: number | null;
}

function computePeriodMetrics(
  facilitiesTickets: TicketRecord[],
  startStr: string,
  endStr: string
): PeriodMetricsSummary {
  const newTickets: TicketRecord[] = [];
  const resolvedTickets: TicketRecord[] = [];

  for (const t of facilitiesTickets) {
    const cd = new Date(t.createdAt);
    if (!Number.isNaN(cd.getTime())) {
      const cDay = toLocalDayStr(cd);
      if (cDay >= startStr && cDay <= endStr) {
        newTickets.push(t);
      }
    }

    const resIso = t.resolvedAt || (isTicketClosedStatus(t.status) ? t.createdAt : null);
    if (resIso) {
      const rd = new Date(resIso);
      if (!Number.isNaN(rd.getTime())) {
        const rDay = toLocalDayStr(rd);
        if (rDay >= startStr && rDay <= endStr) {
          resolvedTickets.push(t);
        }
      }
    }
  }

  const frHours = newTickets
    .map((t) => t.firstResponseHours)
    .filter((h): h is number => h !== null && Number.isFinite(h));
  const avgRespondHours = frHours.length > 0 ? Number(mean(frHours).toFixed(1)) : null;

  const resDays = resolvedTickets
    .map((t) => (t.resolutionHours !== null && Number.isFinite(t.resolutionHours) ? t.resolutionHours / 24 : null))
    .filter((d): d is number => d !== null);
  const avgResolveDays = resDays.length > 0 ? Number(mean(resDays).toFixed(1)) : null;

  return {
    newTickets,
    resolvedTickets,
    newCount: newTickets.length,
    resolvedCount: resolvedTickets.length,
    avgRespondHours,
    avgResolveDays,
  };
}

interface DeltaDisplayProps {
  pct: number | null;
  sentiment: 'neutral' | 'higher_better' | 'lower_better';
  suffix: string;
}

const DeltaLine: React.FC<DeltaDisplayProps> = ({pct, sentiment, suffix}) => {
  if (pct === null) {
    return <span className="text-xs text-md-on-surface-variant">No prior data</span>;
  }

  const isUp = pct > 0;
  const isDown = pct < 0;
  const arrow = isUp ? '▲' : isDown ? '▼' : '•';

  let colorClass = 'text-md-on-surface-variant';
  if (sentiment === 'higher_better') {
    if (isUp) colorClass = 'text-emerald-700 dark:text-emerald-400';
    else if (isDown) colorClass = 'text-red-700 dark:text-red-400';
  } else if (sentiment === 'lower_better') {
    if (isDown) colorClass = 'text-emerald-700 dark:text-emerald-400';
    else if (isUp) colorClass = 'text-red-700 dark:text-red-400';
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs font-sans tabular-nums">
      <span className={`font-semibold ${colorClass}`}>
        {arrow} {formatSignedPercent(pct)}
      </span>
      <span className="text-md-on-surface-variant">{suffix}</span>
    </span>
  );
};

interface WeeklyPoint {
  weekStart: string;
  weekEnd: string;
  label: string;
  rangeLabel: string;
  opened: number;
  resolved: number;
}

interface AgingColumn {
  key: '0_10d' | '11_30d' | '31_60d' | '61_90d' | 'over_90d';
  label: string;
  count: number;
  isAlert: boolean;
}

export const SimpleDashboardView: React.FC<SimpleDashboardViewProps> = ({
  tickets,
  granularity,
  sourceKind = 'sample',
  selectedPeriodKey,
  selectedDepartment = 'Facilities',
  departmentLabel = 'Facilities',
  canChangeDepartment = true,
  freshserviceDomain,
  focusedChartId = null,
  buildDashboardShareUrl,
  onDrillToExplorer,
  onOpenImport,
}) => {
  const [hoveredWeekIdx, setHoveredWeekIdx] = useState<number | null>(null);
  const [hoveredAgeIdx, setHoveredAgeIdx] = useState<number | null>(null);
  const [trendRequest, setTrendRequest] = useState<KpiTrendRequest | null>(null);
  const weeklySectionRef = useRef<HTMLElement | null>(null);
  const agingSectionRef = useRef<HTMLElement | null>(null);
  const agentSectionRef = useRef<HTMLElement | null>(null);
  const weeklySvgRef = useRef<SVGSVGElement | null>(null);
  const agingSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!focusedChartId) return;
    const target =
      focusedChartId === 'weekly'
        ? weeklySectionRef.current
        : focusedChartId === 'aging'
          ? agingSectionRef.current
          : agentSectionRef.current;
    if (target) {
      requestAnimationFrame(() => {
        target.scrollIntoView({behavior: 'smooth', block: 'center'});
      });
    }
  }, [focusedChartId]);

  const facilitiesTickets = useMemo(() => {
    if (selectedDepartment === 'All') return tickets;
    const needle = selectedDepartment.trim().toLowerCase();
    return tickets.filter((t) => (t.group || '').trim().toLowerCase() === needle);
  }, [tickets, selectedDepartment]);

  const exactFacilitiesGroup = useMemo(() => {
    if (selectedDepartment === 'All') return undefined;
    const groups = new Set(facilitiesTickets.map((t) => t.group));
    return groups.size === 1 ? facilitiesTickets[0].group : selectedDepartment;
  }, [facilitiesTickets, selectedDepartment]);

  const referenceNowMs = useMemo(() => Date.now(), []);

  const timeslice = useMemo(
    () =>
      resolveActiveTimeslice(
        facilitiesTickets,
        granularity,
        selectedPeriodKey,
        new Date(referenceNowMs)
      ),
    [facilitiesTickets, granularity, selectedPeriodKey, referenceNowMs]
  );

  const activeBucket = timeslice.activeSlot;
  const previousBucket = timeslice.previousSlot;

  const comparisonWindow = useMemo(() => {
    if (!activeBucket) return null;
    const isPartialCurrent =
      activeBucket.isCurrentCalendarPeriod && timeslice.currEnd < activeBucket.endDate;
    const currStart = timeslice.currStart;
    const currEnd = timeslice.currEnd;

    const fullMonthView = !isPartialCurrent && granularity === 'month';
    const currLongLabel = formatReadableRange(currStart, currEnd, fullMonthView);
    const currShortLabel = formatShortRange(currStart, currEnd, fullMonthView);

    let prevStart: string | null = null;
    let prevEnd: string | null = null;
    let prevLongLabel: string | null = null;
    let prevShortLabel: string | null = null;

    if (previousBucket) {
      prevStart = previousBucket.startDate;
      if (isPartialCurrent) {
        const elapsedDays = diffDaysInclusive(currStart, currEnd);
        const alignedEnd = addDaysToDayStr(previousBucket.startDate, elapsedDays - 1);
        prevEnd = alignedEnd < previousBucket.endDate ? alignedEnd : previousBucket.endDate;
      } else {
        prevEnd = previousBucket.endDate;
      }
      prevLongLabel = formatReadableRange(prevStart, prevEnd, fullMonthView);
      prevShortLabel = formatShortRange(prevStart, prevEnd, fullMonthView);
    }

    return {
      currStart,
      currEnd,
      currLongLabel,
      currShortLabel,
      prevStart,
      prevEnd,
      prevLongLabel,
      prevShortLabel,
    };
  }, [activeBucket, previousBucket, timeslice.currStart, timeslice.currEnd, granularity]);

  const currentKpis = useMemo(() => {
    if (!comparisonWindow) {
      return computePeriodMetrics(facilitiesTickets, '1970-01-01', '2999-12-31');
    }
    return computePeriodMetrics(
      facilitiesTickets,
      comparisonWindow.currStart,
      comparisonWindow.currEnd
    );
  }, [facilitiesTickets, comparisonWindow]);

  const priorKpis = useMemo(() => {
    if (!comparisonWindow?.prevStart || !comparisonWindow?.prevEnd) return null;
    return computePeriodMetrics(
      facilitiesTickets,
      comparisonWindow.prevStart,
      comparisonWindow.prevEnd
    );
  }, [facilitiesTickets, comparisonWindow]);

  // Open now = ALL open Facilities tickets of ANY age
  const openNowTickets = useMemo(
    () => facilitiesTickets.filter((t) => isTicketActiveStatus(t.status)),
    [facilitiesTickets]
  );

  const newDeltaPct = priorKpis
    ? computePercentChange(currentKpis.newCount, priorKpis.newCount)
    : null;
  const resolvedDeltaPct = priorKpis
    ? computePercentChange(currentKpis.resolvedCount, priorKpis.resolvedCount)
    : null;
  const respondDeltaPct =
    priorKpis &&
    currentKpis.avgRespondHours !== null &&
    priorKpis.avgRespondHours !== null
      ? computePercentChange(currentKpis.avgRespondHours, priorKpis.avgRespondHours)
      : null;
  const resolveDeltaPct =
    priorKpis &&
    currentKpis.avgResolveDays !== null &&
    priorKpis.avgResolveDays !== null
      ? computePercentChange(currentKpis.avgResolveDays, priorKpis.avgResolveDays)
      : null;

  // Always last 12 weeks, regardless of selected period
  const last12WeeksSeries = useMemo<WeeklyPoint[]>(() => {
    if (facilitiesTickets.length === 0) return [];
    const anchor = new Date(referenceNowMs);
    const dayOfWeek = anchor.getDay() || 7;
    const anchorMonday = new Date(
      Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - (dayOfWeek - 1), 12, 0, 0)
    );

    const weeks: WeeklyPoint[] = [];
    for (let offset = 11; offset >= 0; offset--) {
      const monday = new Date(anchorMonday);
      monday.setUTCDate(anchorMonday.getUTCDate() - offset * 7);
      const sunday = new Date(monday);
      sunday.setUTCDate(monday.getUTCDate() + 6);

      const weekStart = monday.toISOString().slice(0, 10);
      const weekEnd = sunday.toISOString().slice(0, 10);
      const label = monday.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      const rangeLabel = formatShortRange(weekStart, weekEnd);

      let opened = 0;
      let resolved = 0;
      for (const t of facilitiesTickets) {
        const cd = new Date(t.createdAt);
        if (!Number.isNaN(cd.getTime())) {
          const cDay = toLocalDayStr(cd);
          if (cDay >= weekStart && cDay <= weekEnd) opened++;
        }
        const resIso = t.resolvedAt || (isTicketClosedStatus(t.status) ? t.createdAt : null);
        if (resIso) {
          const rd = new Date(resIso);
          if (!Number.isNaN(rd.getTime())) {
            const rDay = toLocalDayStr(rd);
            if (rDay >= weekStart && rDay <= weekEnd) resolved++;
          }
        }
      }

      weeks.push({weekStart, weekEnd, label, rangeLabel, opened, resolved});
    }

    return weeks;
  }, [facilitiesTickets, referenceNowMs]);

  // Open tickets by age (0-10, 11-30, 31-60, 61-90, 90+ day buckets)
  const agingColumns = useMemo<AgingColumn[]>(() => {
    let d0_10 = 0;
    let d11_30 = 0;
    let d31_60 = 0;
    let d61_90 = 0;
    let d90_plus = 0;

    for (const t of openNowTickets) {
      const ageDays = Math.max(0, (referenceNowMs - new Date(t.createdAt).getTime()) / (24 * 3600_000));
      if (ageDays <= 10) d0_10++;
      else if (ageDays <= 30) d11_30++;
      else if (ageDays <= 60) d31_60++;
      else if (ageDays <= 90) d61_90++;
      else d90_plus++;
    }

    return [
      {key: '0_10d', label: '0–10 days', count: d0_10, isAlert: false},
      {key: '11_30d', label: '11–30 days', count: d11_30, isAlert: false},
      {key: '31_60d', label: '31–60 days', count: d31_60, isAlert: false},
      {key: '61_90d', label: '61–90 days', count: d61_90, isAlert: true},
      {key: 'over_90d', label: '90+ days', count: d90_plus, isAlert: true},
    ];
  }, [openNowTickets, referenceNowMs]);

  // Tickets by agent: Open now + Resolved in selected period
  const agentRows = useMemo(() => {
    const map = new Map<string, {agent: string; openCount: number; resolvedCount: number}>();

    for (const t of openNowTickets) {
      const name = t.agent || 'Unassigned';
      const entry = map.get(name) || {agent: name, openCount: 0, resolvedCount: 0};
      entry.openCount++;
      map.set(name, entry);
    }

    for (const t of currentKpis.resolvedTickets) {
      const name = t.agent || 'Unassigned';
      const entry = map.get(name) || {agent: name, openCount: 0, resolvedCount: 0};
      entry.resolvedCount++;
      map.set(name, entry);
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        b.openCount - a.openCount ||
        b.resolvedCount - a.resolvedCount ||
        a.agent.localeCompare(b.agent)
    );
  }, [openNowTickets, currentKpis.resolvedTickets]);

  const maxAgentBarCount = useMemo(
    () => Math.max(1, ...agentRows.map((r) => Math.max(r.openCount, r.resolvedCount))),
    [agentRows]
  );

  // Weekly SVG line chart geometry
  const weeklyChart = useMemo(() => {
    const W = 580;
    const H = 252;
    const padL = 36;
    const padR = 22;
    const padT = 24;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxVal = Math.max(
      5,
      ...last12WeeksSeries.map((p) => Math.max(p.opened, p.resolved))
    );
    const step = maxVal <= 15 ? 5 : maxVal <= 40 ? 10 : Math.ceil(maxVal / 5 / 5) * 5;
    const yMax = Math.max(step, Math.ceil(maxVal / step) * step);
    const ticks: number[] = [];
    for (let v = 0; v <= yMax; v += step) ticks.push(v);

    const n = last12WeeksSeries.length;
    const xAt = (idx: number) =>
      n <= 1 ? padL + plotW / 2 : padL + (idx / (n - 1)) * plotW;
    const yAt = (val: number) => padT + plotH - (val / yMax) * plotH;

    const openedPath = last12WeeksSeries
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xAt(idx).toFixed(1)} ${yAt(p.opened).toFixed(1)}`)
      .join(' ');
    const resolvedPath = last12WeeksSeries
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xAt(idx).toFixed(1)} ${yAt(p.resolved).toFixed(1)}`)
      .join(' ');

    return {W, H, padL, padR, padT, padB, plotW, plotH, yMax, ticks, xAt, yAt, openedPath, resolvedPath};
  }, [last12WeeksSeries]);

  const agingMax = useMemo(() => {
    const maxVal = Math.max(4, ...agingColumns.map((c) => c.count));
    const step = maxVal <= 20 ? 5 : maxVal <= 50 ? 10 : Math.ceil(maxVal / 4 / 5) * 5;
    const yMax = Math.max(step, Math.ceil(maxVal / step) * step);
    const ticks: number[] = [];
    for (let v = 0; v <= yMax; v += step) ticks.push(v);
    return {yMax, ticks};
  }, [agingColumns]);

  const comparisonSuffix = comparisonWindow?.prevShortLabel
    ? `vs ${comparisonWindow.prevShortLabel}`
    : 'vs prior period';

  const groupDrillPatch = exactFacilitiesGroup ? {group: exactFacilitiesGroup} : {};

  const getDrillPortalUrl = (drill: ExecutiveDrilldownPatch): string =>
    buildDashboardShareUrl ? buildDashboardShareUrl({drill}) : '#';

  const getShareChartUrl = (focusChart: DashboardFocusChartId): string =>
    buildDashboardShareUrl ? buildDashboardShareUrl({focusChart}) : window.location.href;

  const getWeeklyTicketsForPoint = (pt: WeeklyPoint): TicketRecord[] =>
    facilitiesTickets.filter((t) => {
      const cd = new Date(t.createdAt);
      if (!Number.isNaN(cd.getTime())) {
        const cDay = toLocalDayStr(cd);
        if (cDay >= pt.weekStart && cDay <= pt.weekEnd) return true;
      }
      const resIso = t.resolvedAt || (isTicketClosedStatus(t.status) ? t.createdAt : null);
      if (resIso) {
        const rd = new Date(resIso);
        if (!Number.isNaN(rd.getTime())) {
          const rDay = toLocalDayStr(rd);
          if (rDay >= pt.weekStart && rDay <= pt.weekEnd) return true;
        }
      }
      return false;
    });

  const getAgingTicketsForBucket = (key: AgingColumn['key']): TicketRecord[] =>
    openNowTickets.filter((t) => {
      const ageDays = Math.max(0, (referenceNowMs - new Date(t.createdAt).getTime()) / (24 * 3600_000));
      if (key === '0_10d') return ageDays <= 10;
      if (key === '11_30d') return ageDays > 10 && ageDays <= 30;
      if (key === '31_60d') return ageDays > 30 && ageDays <= 60;
      if (key === '61_90d') return ageDays > 60 && ageDays <= 90;
      return ageDays > 90;
    });

  const getAgentTicketsForRow = (agentName: string): TicketRecord[] => {
    const seen = new Set<number>();
    const list: TicketRecord[] = [];
    for (const t of openNowTickets) {
      if ((t.agent || 'Unassigned') === agentName && !seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    for (const t of currentKpis.resolvedTickets) {
      if ((t.agent || 'Unassigned') === agentName && !seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list;
  };

  const escapeXml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const buildAgentChartSvgMarkup = (): string => {
    const rowH = 44;
    const labelW = 165;
    const svgW = 760;
    const barMaxW = svgW - labelW - 60;
    const svgH = Math.max(120, agentRows.length * rowH + 28);
    const rowsXml = agentRows
      .map((row, idx) => {
        const y = 16 + idx * rowH;
        const openW = row.openCount > 0 ? Math.max(6, (row.openCount / maxAgentBarCount) * barMaxW) : 0;
        const resW = row.resolvedCount > 0 ? Math.max(6, (row.resolvedCount / maxAgentBarCount) * barMaxW) : 0;
        const href = escapeXml(getDrillPortalUrl({...groupDrillPatch, agent: row.agent}));
        return `<a href="${href}" target="_blank" rel="noopener noreferrer" data-seg-idx="${idx}">
          <g>
            <text x="${labelW - 10}" y="${y + 18}" text-anchor="end" font-size="12" font-weight="500" fill="#0f172a">${escapeXml(row.agent.slice(0, 22))}</text>
            <rect x="${labelW}" y="${y + 4}" width="${openW.toFixed(1)}" height="14" rx="2" fill="#1D74E2" />
            <text x="${(labelW + openW + 6).toFixed(1)}" y="${y + 15}" font-size="11" fill="#475569">${row.openCount}</text>
            <rect x="${labelW}" y="${y + 22}" width="${resW.toFixed(1)}" height="14" rx="2" fill="#EA580C" />
            <text x="${(labelW + resW + 6).toFixed(1)}" y="${y + 33}" font-size="11" fill="#475569">${row.resolvedCount}</text>
          </g>
        </a>`;
      })
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;">${rowsXml}</svg>`;
  };

  const handleDownloadWeeklySvg = () => {
    if (!weeklySvgRef.current) return;
    const raw = new XMLSerializer().serializeToString(weeklySvgRef.current);
    triggerFileDownload(raw, `opened-vs-resolved-weekly-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.svg`, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadWeeklyHtml = () => {
    if (!weeklySvgRef.current) return;
    const raw = new XMLSerializer().serializeToString(weeklySvgRef.current);
    const html = buildInteractiveShareHtml({
      title: `Opened vs. resolved, by week — ${departmentLabel}`,
      subtitle: 'Last 12 weeks · Click any week point to inspect tickets & Freshservice links',
      svgMarkup: raw,
      liveShareUrl: getShareChartUrl('weekly'),
      freshserviceDomain,
      segments: last12WeeksSeries.map((pt) => {
        const drill: ExecutiveDrilldownPatch = {
          ...groupDrillPatch,
          dateRange: {
            startDate: pt.weekStart,
            endDate: pt.weekEnd,
            field: 'created',
            label: `Week of ${pt.rangeLabel}`,
          },
        };
        return {
          key: pt.weekStart,
          label: `Week of ${pt.rangeLabel}`,
          metricSummary: `Opened: ${pt.opened} · Resolved: ${pt.resolved}`,
          portalUrl: getDrillPortalUrl(drill),
          tickets: getWeeklyTicketsForPoint(pt),
        };
      }),
    });
    triggerFileDownload(html, `opened-vs-resolved-weekly-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.html`, 'text/html;charset=utf-8');
  };

  const handleDownloadAgingSvg = () => {
    if (!agingSvgRef.current) return;
    const raw = new XMLSerializer().serializeToString(agingSvgRef.current);
    triggerFileDownload(raw, `open-tickets-by-age-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.svg`, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadAgingHtml = () => {
    if (!agingSvgRef.current) return;
    const raw = new XMLSerializer().serializeToString(agingSvgRef.current);
    const html = buildInteractiveShareHtml({
      title: `Open tickets by age — ${departmentLabel}`,
      subtitle: 'Days since the ticket was opened · Click any column to inspect tickets & Freshservice links',
      svgMarkup: raw,
      liveShareUrl: getShareChartUrl('aging'),
      freshserviceDomain,
      segments: agingColumns.map((col) => {
        const drill: ExecutiveDrilldownPatch = {
          ...groupDrillPatch,
          statusGroup: 'active',
          agingBucket: col.key,
        };
        return {
          key: col.key,
          label: col.label,
          metricSummary: `${col.count} open`,
          portalUrl: getDrillPortalUrl(drill),
          tickets: getAgingTicketsForBucket(col.key),
        };
      }),
    });
    triggerFileDownload(html, `open-tickets-by-age-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.html`, 'text/html;charset=utf-8');
  };

  const handleDownloadAgentSvg = () => {
    if (agentRows.length === 0) return;
    triggerFileDownload(
      buildAgentChartSvgMarkup(),
      `tickets-by-agent-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleDownloadAgentHtml = () => {
    if (agentRows.length === 0) return;
    const html = buildInteractiveShareHtml({
      title: `Tickets by agent — ${departmentLabel}`,
      subtitle: `Open now, and resolved ${comparisonWindow?.currLongLabel ?? activeBucket?.label ?? 'this period'}`,
      svgMarkup: buildAgentChartSvgMarkup(),
      liveShareUrl: getShareChartUrl('agent'),
      freshserviceDomain,
      segments: agentRows.map((row) => ({
        key: row.agent,
        label: row.agent,
        metricSummary: `Open: ${row.openCount} · Resolved: ${row.resolvedCount}`,
        portalUrl: getDrillPortalUrl({...groupDrillPatch, agent: row.agent}),
        tickets: getAgentTicketsForRow(row.agent),
      })),
    });
    triggerFileDownload(html, `tickets-by-agent-${departmentLabel.toLowerCase().replace(/\s+/g, '-')}.html`, 'text/html;charset=utf-8');
  };

  if (facilitiesTickets.length === 0) {
    return (
      <div className="space-y-6">
        <div className="bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-10 text-center space-y-3">
          <h2 className="text-base font-display font-semibold text-md-on-surface">
            No {departmentLabel} tickets found in this dataset
          </h2>
          <p className="text-xs sm:text-sm text-md-on-surface-variant max-w-lg mx-auto">
            This view filters to {departmentLabel} tickets.{' '}
            {canChangeDepartment
              ? onOpenImport
                ? `Select another department, or sync Freshservice / import a dataset containing ${departmentLabel} tickets to populate this dashboard.`
                : `Select another assigned department or refresh live data to populate this dashboard.`
              : onOpenImport
                ? `Sync Freshservice or import a dataset containing ${departmentLabel} tickets to populate this dashboard.`
                : `Refresh live data or contact an administrator if you expect ${departmentLabel} tickets here.`}
          </p>
          {onOpenImport && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onOpenImport}
                className="px-4 py-2 text-xs font-semibold bg-md-primary text-md-on-primary rounded-full hover:brightness-110 transition-all cursor-pointer"
              >
                Import / Sync Data
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI summary */}
      <section aria-label="KPI summary" className="space-y-3">
        <div>
          <h2 className="text-sm sm:text-base font-display font-semibold text-md-on-surface">
            KPI summary
          </h2>
          {comparisonWindow && (
            <p className="text-xs sm:text-sm text-md-on-surface-variant mt-0.5">
              {comparisonWindow.currLongLabel}
              {comparisonWindow.prevLongLabel
                ? `, compared with ${comparisonWindow.prevLongLabel}`
                : ''}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* 1. New tickets */}
          <button
            type="button"
            onClick={() =>
              setTrendRequest({
                metric: 'intake',
                title: 'New tickets',
                onOpenExplorer: (periodKey, gran, bucket) =>
                  onDrillToExplorer(
                    bucket
                      ? {
                          ...groupDrillPatch,
                          dateRange: {
                            startDate: bucket.startDate,
                            endDate: bucket.endDate,
                            field: 'created',
                            label: `New tickets: ${bucket.label}`,
                          },
                        }
                      : {
                          ...groupDrillPatch,
                          periodKey: periodKey ?? activeBucket?.key,
                          periodGranularity: gran ?? granularity,
                          statusGroup: 'all',
                        }
                  ),
              })
            }
            title="Click to compare new tickets across periods"
            className="text-left bg-md-surface-lowest border border-md-outline-variant/75 hover:border-md-primary/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
              <span>New tickets</span>
              <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <div className="mt-2 text-3xl sm:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
              {currentKpis.newCount}
            </div>
            <div className="mt-2">
              <DeltaLine pct={newDeltaPct} sentiment="neutral" suffix={comparisonSuffix} />
            </div>
          </button>

          {/* 2. Open now */}
          <button
            type="button"
            onClick={() =>
              setTrendRequest({
                metric: 'activeCount',
                title: 'Open tickets',
                onOpenExplorer: (periodKey, gran) =>
                  onDrillToExplorer({
                    ...groupDrillPatch,
                    periodKey: periodKey ?? activeBucket?.key,
                    periodGranularity: gran ?? granularity,
                    statusGroup: 'active',
                  }),
              })
            }
            title={`Click to compare open ${departmentLabel} tickets across periods`}
            className="text-left bg-md-surface-lowest border border-md-outline-variant/75 hover:border-md-primary/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
              <span>Open now</span>
              <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <div className="mt-2 text-3xl sm:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
              {openNowTickets.length}
            </div>
            <div className="mt-2 text-xs text-md-on-surface-variant">
              All open tickets, any age
            </div>
          </button>

          {/* 3. Resolved tickets */}
          <button
            type="button"
            onClick={() =>
              setTrendRequest({
                metric: 'resolvedCount',
                title: 'Resolved tickets',
                onOpenExplorer: (periodKey, gran, bucket) =>
                  onDrillToExplorer(
                    bucket
                      ? {
                          ...groupDrillPatch,
                          dateRange: {
                            startDate: bucket.startDate,
                            endDate: bucket.endDate,
                            field: 'resolved',
                            label: `Resolved: ${bucket.label}`,
                          },
                        }
                      : {
                          ...groupDrillPatch,
                          periodKey: periodKey ?? activeBucket?.key,
                          periodGranularity: gran ?? granularity,
                          statusGroup: 'closed',
                        }
                  ),
              })
            }
            title={`Click to compare resolved ${departmentLabel} tickets across periods`}
            className="text-left bg-md-surface-lowest border border-md-outline-variant/75 hover:border-md-primary/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
              <span>Resolved tickets</span>
              <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <div className="mt-2 text-3xl sm:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
              {currentKpis.resolvedCount}
            </div>
            <div className="mt-2">
              <DeltaLine
                pct={resolvedDeltaPct}
                sentiment="higher_better"
                suffix={comparisonSuffix}
              />
            </div>
          </button>

          {/* 4. Average time to respond */}
          <button
            type="button"
            onClick={() =>
              setTrendRequest({
                metric: 'avgFirstResponseHours',
                title: 'Average time to respond',
                onOpenExplorer: (periodKey, gran, bucket) =>
                  onDrillToExplorer(
                    bucket
                      ? {
                          ...groupDrillPatch,
                          dateRange: {
                            startDate: bucket.startDate,
                            endDate: bucket.endDate,
                            field: 'created',
                            label: `Response time sample: ${bucket.label}`,
                          },
                        }
                      : {
                          ...groupDrillPatch,
                          periodKey: periodKey ?? activeBucket?.key,
                          periodGranularity: gran ?? granularity,
                          statusGroup: 'all',
                        }
                  ),
              })
            }
            title="Click to compare first-response time across periods"
            className="text-left bg-md-surface-lowest border border-md-outline-variant/75 hover:border-md-primary/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
              <span>Average time to respond</span>
              <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl sm:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
                {currentKpis.avgRespondHours !== null ? currentKpis.avgRespondHours.toFixed(1) : '—'}
              </span>
              {currentKpis.avgRespondHours !== null && (
                <span className="text-sm font-normal text-md-on-surface-variant">hours</span>
              )}
            </div>
            <div className="mt-2">
              <DeltaLine
                pct={respondDeltaPct}
                sentiment="lower_better"
                suffix={comparisonSuffix}
              />
            </div>
          </button>

          {/* 5. Average time to resolve */}
          <button
            type="button"
            onClick={() =>
              setTrendRequest({
                metric: 'avgResolutionDays',
                title: 'Average time to resolve',
                onOpenExplorer: (periodKey, gran, bucket) =>
                  onDrillToExplorer(
                    bucket
                      ? {
                          ...groupDrillPatch,
                          dateRange: {
                            startDate: bucket.startDate,
                            endDate: bucket.endDate,
                            field: 'resolved',
                            label: `Resolution time sample: ${bucket.label}`,
                          },
                        }
                      : {
                          ...groupDrillPatch,
                          periodKey: periodKey ?? activeBucket?.key,
                          periodGranularity: gran ?? granularity,
                          statusGroup: 'closed',
                        }
                  ),
              })
            }
            title="Click to compare resolution time across periods"
            className="text-left bg-md-surface-lowest border border-md-outline-variant/75 hover:border-md-primary/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
              <span>Average time to resolve</span>
              <TrendingUp className="w-3.5 h-3.5 text-md-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl sm:text-4xl font-display font-bold tracking-tight tabular-nums text-md-on-surface group-hover:text-md-primary transition-colors">
                {currentKpis.avgResolveDays !== null ? currentKpis.avgResolveDays.toFixed(1) : '—'}
              </span>
              {currentKpis.avgResolveDays !== null && (
                <span className="text-sm font-normal text-md-on-surface-variant">days</span>
              )}
            </div>
            <div className="mt-2">
              <DeltaLine
                pct={resolveDeltaPct}
                sentiment="lower_better"
                suffix={comparisonSuffix}
              />
            </div>
          </button>
        </div>

        <KpiTrendModal
          request={trendRequest}
          tickets={facilitiesTickets}
          initialGranularity={granularity}
          focusedPeriodKey={activeBucket?.key ?? null}
          scopeLabel={departmentLabel}
          onClose={() => setTrendRequest(null)}
        />

        {/* Ticket count for selected timeslice */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs sm:text-sm text-md-on-surface-variant">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-md-primary">{departmentLabel}</span>
            {activeBucket?.label && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-md-on-surface">{activeBucket.label}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-semibold text-md-on-surface">
              {timeslice.timesliceTickets.length}{' '}
              {timeslice.timesliceTickets.length === 1 ? 'ticket' : 'tickets'}
            </span>
            <span className="text-xs text-md-on-surface-variant">
              ({facilitiesTickets.length} total imported)
            </span>
          </div>

          {sourceKind === 'sample' && (
            <span className="inline-block px-2.5 py-0.5 text-xs font-medium rounded-md border border-amber-700/60 dark:border-amber-400/50 text-amber-900 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30">
              Mockup: all numbers and names are made up
            </span>
          )}
        </div>
      </section>

      {/* AI Summary and recommendations */}
      <SimpleExecutiveInsights
        departmentName={departmentLabel}
        periodLabel={comparisonWindow?.currLongLabel ?? activeBucket?.label ?? 'Current period'}
        previousPeriodLabel={comparisonWindow?.prevLongLabel ?? null}
        openedCount={currentKpis.newCount}
        priorOpenedCount={priorKpis ? priorKpis.newCount : null}
        resolvedCount={currentKpis.resolvedCount}
        priorResolvedCount={priorKpis ? priorKpis.resolvedCount : null}
        openNowCount={openNowTickets.length}
        agingBuckets={{
          d0_30: agingColumns[0].count + agingColumns[1].count,
          d31_60: agingColumns[2].count,
          d61_90: agingColumns[3].count,
          d90_plus: agingColumns[4].count,
        }}
        periodTickets={currentKpis.newTickets}
        openTickets={openNowTickets}
        referenceNowMs={referenceNowMs}
      />

      {/* Middle 2-column row: Opened vs. resolved by week + Open tickets by age */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left: Opened vs. resolved, by week (always last 12 weeks) */}
        <section
          ref={weeklySectionRef}
          aria-label="Opened vs. resolved, by week"
          className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-shadow ${
            focusedChartId === 'weekly' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
          }`}
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                  Opened vs. resolved, by week
                </h2>
                <p className="text-xs text-md-on-surface-variant">
                  Always the last 12 weeks, whatever period is picked
                </p>
              </div>
              {last12WeeksSeries.length > 0 && (
                <ShareChartPopover
                  compact
                  getShareUrl={() => getShareChartUrl('weekly')}
                  onDownloadInteractiveHtml={handleDownloadWeeklyHtml}
                  onDownloadSvg={handleDownloadWeeklySvg}
                />
              )}
            </div>
            <div className="flex items-center gap-4 pt-1 text-xs font-medium text-md-on-surface">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#1D74E2] dark:bg-blue-400" />
                Opened
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EA580C] dark:bg-orange-400" />
                Resolved
              </span>
            </div>
          </div>

          <div className="relative flex-1 flex items-center">
            {last12WeeksSeries.length === 0 ? (
              <p className="text-xs text-md-on-surface-variant py-12 text-center w-full">
                No weekly activity available.
              </p>
            ) : (
              <>
                <svg
                  ref={weeklySvgRef}
                  viewBox={`0 0 ${weeklyChart.W} ${weeklyChart.H}`}
                  className="w-full h-auto overflow-visible select-none"
                  role="img"
                  aria-label={`Line chart comparing weekly opened vs resolved ${departmentLabel} tickets over the last 12 weeks`}
                >
                  {/* Horizontal gridlines & Y-axis labels */}
                  {weeklyChart.ticks.map((tick) => {
                    const y = weeklyChart.yAt(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={weeklyChart.padL}
                          x2={weeklyChart.W - weeklyChart.padR}
                          y1={y}
                          y2={y}
                          stroke="#e2e8f0"
                          className="text-md-outline-variant/40 stroke-current"
                          strokeWidth={1}
                        />
                        <text
                          x={weeklyChart.padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="#64748b"
                          className="fill-md-on-surface-variant text-[11px] font-sans tabular-nums"
                        >
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {/* Hovered week guide line */}
                  {hoveredWeekIdx !== null && last12WeeksSeries[hoveredWeekIdx] && (
                    <line
                      x1={weeklyChart.xAt(hoveredWeekIdx)}
                      x2={weeklyChart.xAt(hoveredWeekIdx)}
                      y1={weeklyChart.padT}
                      y2={weeklyChart.H - weeklyChart.padB}
                      stroke="currentColor"
                      className="text-md-outline/50"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                  )}

                  {/* Opened & Resolved polylines */}
                  <path
                    d={weeklyChart.openedPath}
                    fill="none"
                    stroke="#1D74E2"
                    className="dark:stroke-blue-400"
                    strokeWidth={2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <path
                    d={weeklyChart.resolvedPath}
                    fill="none"
                    stroke="#EA580C"
                    className="dark:stroke-orange-400"
                    strokeWidth={2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Data point dots + numeric labels + X-axis labels + interactive hit targets */}
                  {last12WeeksSeries.map((pt, idx) => {
                    const cx = weeklyChart.xAt(idx);
                    const cyOpened = weeklyChart.yAt(pt.opened);
                    const cyResolved = weeklyChart.yAt(pt.resolved);
                    const isHovered = hoveredWeekIdx === idx;
                    const bottomLimit = weeklyChart.padT + weeklyChart.plotH - 4;
                    const tooClose = Math.abs(cyOpened - cyResolved) < 18;
                    const openedAboveY = Math.max(12, cyOpened - 8);
                    const resolvedAboveY = Math.max(12, cyResolved - 8);

                    let openedLabelY = openedAboveY;
                    let resolvedLabelY = resolvedAboveY;
                    if (tooClose) {
                      if (pt.opened >= pt.resolved) {
                        openedLabelY = openedAboveY;
                        resolvedLabelY =
                          cyResolved + 15 <= bottomLimit
                            ? cyResolved + 15
                            : Math.max(12, cyOpened - 20);
                      } else {
                        resolvedLabelY = resolvedAboveY;
                        openedLabelY =
                          cyOpened + 15 <= bottomLimit
                            ? cyOpened + 15
                            : Math.max(12, cyResolved - 20);
                      }
                    }

                    const weekDrillPatch: ExecutiveDrilldownPatch = {
                      ...groupDrillPatch,
                      dateRange: {
                        startDate: pt.weekStart,
                        endDate: pt.weekEnd,
                        field: 'created',
                        label: `Week of ${pt.rangeLabel}`,
                      },
                    };
                    return (
                      <a
                        key={pt.weekStart}
                        href={getDrillPortalUrl(weekDrillPatch)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-seg-idx={idx}
                        onClick={(e) => {
                          e.preventDefault();
                          onDrillToExplorer(weekDrillPatch);
                        }}
                        className="cursor-pointer"
                      >
                        <g
                          onMouseEnter={() => setHoveredWeekIdx(idx)}
                          onMouseLeave={() => setHoveredWeekIdx(null)}
                        >
                        <rect
                          x={cx - weeklyChart.plotW / 24}
                          y={weeklyChart.padT}
                          width={weeklyChart.plotW / 12}
                          height={weeklyChart.plotH + weeklyChart.padB}
                          fill="transparent"
                        />
                        <circle
                          cx={cx}
                          cy={cyOpened}
                          r={isHovered ? 5 : 3.5}
                          fill="#1D74E2"
                          className="dark:fill-blue-400 transition-all"
                        />
                        <circle
                          cx={cx}
                          cy={cyResolved}
                          r={isHovered ? 5 : 3.5}
                          fill="#EA580C"
                          className="dark:fill-orange-400 transition-all"
                        />
                        <text
                          x={cx}
                          y={openedLabelY}
                          textAnchor="middle"
                          fill="#1D74E2"
                          style={{paintOrder: 'stroke'}}
                          stroke="var(--md-surface-lowest, #ffffff)"
                          strokeWidth={3}
                          strokeLinejoin="round"
                          className="fill-[#1D74E2] dark:fill-blue-300 text-[10px] font-semibold font-sans tabular-nums pointer-events-none"
                        >
                          {pt.opened}
                        </text>
                        <text
                          x={cx}
                          y={resolvedLabelY}
                          textAnchor="middle"
                          fill="#EA580C"
                          style={{paintOrder: 'stroke'}}
                          stroke="var(--md-surface-lowest, #ffffff)"
                          strokeWidth={3}
                          strokeLinejoin="round"
                          className="fill-[#EA580C] dark:fill-orange-300 text-[10px] font-semibold font-sans tabular-nums pointer-events-none"
                        >
                          {pt.resolved}
                        </text>
                        <text
                          x={cx}
                          y={weeklyChart.H - 10}
                          textAnchor="middle"
                          fill="#64748b"
                          className={`text-[10.5px] font-sans ${
                            isHovered
                              ? 'fill-md-on-surface font-semibold'
                              : 'fill-md-on-surface-variant'
                          }`}
                        >
                          {pt.label}
                        </text>
                        </g>
                      </a>
                    );
                  })}
                </svg>

                {hoveredWeekIdx !== null && last12WeeksSeries[hoveredWeekIdx] && (
                  <div
                    role="status"
                    className="pointer-events-none absolute top-1 right-2 rounded-xl px-3 py-2 text-xs shadow-lg border bg-[var(--md-tooltip-bg)] text-[var(--md-tooltip-text)] border-[var(--md-tooltip-border)]"
                  >
                    <div className="font-semibold mb-1">
                      Week of {last12WeeksSeries[hoveredWeekIdx].rangeLabel}
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-blue-500" />
                        Opened: <strong>{last12WeeksSeries[hoveredWeekIdx].opened}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-orange-500" />
                        Resolved: <strong>{last12WeeksSeries[hoveredWeekIdx].resolved}</strong>
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Right: Open tickets by age (0-10, 11-30, 31-60, 61-90, 90+ days) */}
        <section
          ref={agingSectionRef}
          aria-label="Open tickets by age"
          className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-shadow ${
            focusedChartId === 'aging' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                Open tickets by age
              </h2>
              <p className="text-xs text-md-on-surface-variant">Days since the ticket was opened</p>
            </div>
            <ShareChartPopover
              compact
              getShareUrl={() => getShareChartUrl('aging')}
              onDownloadInteractiveHtml={handleDownloadAgingHtml}
              onDownloadSvg={handleDownloadAgingSvg}
            />
          </div>

          <div className="relative flex-1 flex items-center">
            <svg
              ref={agingSvgRef}
              viewBox="0 0 540 240"
              className="w-full h-auto overflow-visible select-none"
              role="img"
              aria-label={`Column chart of open ${departmentLabel} tickets by age: ${agingColumns
                .map((c) => `${c.label}: ${c.count}`)
                .join(', ')}`}
            >
              {/* Gridlines & Y-axis */}
              {agingMax.ticks.map((tick) => {
                const y = 20 + 186 - (tick / agingMax.yMax) * 186;
                return (
                  <g key={tick}>
                    <line
                      x1={38}
                      x2={526}
                      y1={y}
                      y2={y}
                      stroke="#e2e8f0"
                      className="text-md-outline-variant/40 stroke-current"
                      strokeWidth={1}
                    />
                    <text
                      x={30}
                      y={y + 4}
                      textAnchor="end"
                      fill="#64748b"
                      className="fill-md-on-surface-variant text-[11px] font-sans tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* 5 Aging Columns */}
              {agingColumns.map((col, idx) => {
                const slotW = (526 - 38) / agingColumns.length;
                const barW = Math.min(82, slotW * 0.62);
                const x = 38 + idx * slotW + (slotW - barW) / 2;
                const barH = Math.max(col.count > 0 ? 4 : 0, (col.count / agingMax.yMax) * 186);
                const y = 20 + 186 - barH;
                const isHovered = hoveredAgeIdx === idx;
                const fillClass = col.isAlert
                  ? 'fill-[#DC2626] dark:fill-red-500'
                  : 'fill-[#1D74E2] dark:fill-blue-500';

                const ageDrillPatch: ExecutiveDrilldownPatch = {
                  ...groupDrillPatch,
                  statusGroup: 'active',
                  agingBucket: col.key,
                };
                return (
                  <a
                    key={col.key}
                    href={getDrillPortalUrl(ageDrillPatch)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-seg-idx={idx}
                    onClick={(e) => {
                      e.preventDefault();
                      onDrillToExplorer(ageDrillPatch);
                    }}
                    className="cursor-pointer"
                  >
                    <g
                      onMouseEnter={() => setHoveredAgeIdx(idx)}
                      onMouseLeave={() => setHoveredAgeIdx(null)}
                    >
                    <rect
                      x={38 + idx * slotW}
                      y={16}
                      width={slotW}
                      height={220}
                      fill="transparent"
                    />
                    {barH > 0 && (
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        rx={3}
                        fill={col.isAlert ? '#DC2626' : '#1D74E2'}
                        className={`${fillClass} transition-opacity ${
                          isHovered ? 'opacity-85' : 'opacity-100'
                        }`}
                      />
                    )}
                    <text
                      x={x + barW / 2}
                      y={Math.max(14, y - 6)}
                      textAnchor="middle"
                      fill="#0f172a"
                      className="fill-md-on-surface text-xs font-semibold font-sans tabular-nums"
                    >
                      {col.count}
                    </text>
                    <text
                      x={x + barW / 2}
                      y={226}
                      textAnchor="middle"
                      fill="#64748b"
                      className={`text-[11.5px] font-sans ${
                        isHovered
                          ? 'fill-md-on-surface font-semibold'
                          : 'fill-md-on-surface-variant'
                      }`}
                    >
                      {col.label}
                    </text>
                    </g>
                  </a>
                );
              })}
            </svg>

            {hoveredAgeIdx !== null && agingColumns[hoveredAgeIdx] && (
              <div
                role="status"
                className="pointer-events-none absolute top-1 right-2 rounded-xl px-3 py-2 text-xs shadow-lg border bg-[var(--md-tooltip-bg)] text-[var(--md-tooltip-text)] border-[var(--md-tooltip-border)] tabular-nums"
              >
                <span className="font-semibold">{agingColumns[hoveredAgeIdx].label}:</span>{' '}
                {agingColumns[hoveredAgeIdx].count} open{' '}
                {openNowTickets.length > 0
                  ? `(${Math.round(
                      (agingColumns[hoveredAgeIdx].count / openNowTickets.length) * 100
                    )}%)`
                  : ''}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom full-width chart: Tickets by agent (Open now + Resolved in period) */}
      <section
        ref={agentSectionRef}
        aria-label="Tickets by agent"
        className={`bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl p-5 sm:p-6 space-y-4 transition-shadow ${
          focusedChartId === 'agent' ? 'ring-2 ring-md-primary/60 shadow-lg' : ''
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
                Tickets by agent
              </h2>
              <p className="text-xs text-md-on-surface-variant">
                Open now, and resolved {comparisonWindow?.currLongLabel ?? activeBucket?.label ?? 'this period'}
              </p>
            </div>
            {agentRows.length > 0 && (
              <ShareChartPopover
                compact
                getShareUrl={() => getShareChartUrl('agent')}
                onDownloadInteractiveHtml={handleDownloadAgentHtml}
                onDownloadSvg={handleDownloadAgentSvg}
              />
            )}
          </div>
          <div className="flex items-center gap-4 pt-1 text-xs font-medium text-md-on-surface">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#1D74E2] dark:bg-blue-400" />
              Open
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EA580C] dark:bg-orange-400" />
              Resolved
            </span>
          </div>
        </div>

        {agentRows.length === 0 ? (
          <p className="text-xs sm:text-sm text-md-on-surface-variant py-6 text-center">
            No open or resolved {departmentLabel} tickets assigned to agents in this view.
          </p>
        ) : (
          <div className="relative space-y-3 pt-1">
            {agentRows.map((row) => {
              const openWidthPct = (row.openCount / maxAgentBarCount) * 100;
              const resolvedWidthPct = (row.resolvedCount / maxAgentBarCount) * 100;
              return (
                <div
                  key={row.agent}
                  className="grid grid-cols-12 items-center gap-3 py-1 rounded-xl hover:bg-md-surface-low/80 px-2 -mx-2 transition-colors"
                >
                  <div className="col-span-4 sm:col-span-3 md:col-span-2 text-right pr-2 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        onDrillToExplorer({
                          ...groupDrillPatch,
                          agent: row.agent,
                        })
                      }
                      className="text-xs sm:text-sm font-medium text-md-on-surface hover:text-md-primary truncate max-w-full cursor-pointer"
                    >
                      {row.agent}
                    </button>
                  </div>

                  <div className="col-span-8 sm:col-span-9 md:col-span-10 space-y-1 border-l border-md-outline-variant/60 pl-0.5">
                    {/* Open bar */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onDrillToExplorer({
                            ...groupDrillPatch,
                            agent: row.agent,
                            statusGroup: 'active',
                          })
                        }
                        title={`${row.agent} · Open now: ${row.openCount}`}
                        style={{
                          width:
                            row.openCount > 0
                              ? `max(6px, ${(openWidthPct * 0.92).toFixed(2)}%)`
                              : '0px',
                        }}
                        className="h-4 bg-[#1D74E2] dark:bg-blue-500 hover:brightness-110 rounded-r-xs transition-all cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-sans tabular-nums text-md-on-surface-variant shrink-0">
                        {row.openCount}
                      </span>
                    </div>

                    {/* Resolved bar */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          comparisonWindow &&
                          onDrillToExplorer({
                            ...groupDrillPatch,
                            agent: row.agent,
                            dateRange: {
                              startDate: comparisonWindow.currStart,
                              endDate: comparisonWindow.currEnd,
                              field: 'resolved',
                              label: `Resolved by ${row.agent}: ${comparisonWindow.currLongLabel}`,
                            },
                          })
                        }
                        title={`${row.agent} · Resolved ${comparisonWindow?.currLongLabel ?? ''}: ${row.resolvedCount}`}
                        style={{
                          width:
                            row.resolvedCount > 0
                              ? `max(6px, ${(resolvedWidthPct * 0.92).toFixed(2)}%)`
                              : '0px',
                        }}
                        className="h-4 bg-[#EA580C] dark:bg-orange-500 hover:brightness-110 rounded-r-xs transition-all cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-sans tabular-nums text-md-on-surface-variant shrink-0">
                        {row.resolvedCount}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
