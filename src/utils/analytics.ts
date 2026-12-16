import type {
  ActionableInsight,
  AgentProfile,
  AgentWeekCell,
  AnomalySensitivity,
  CategoryBreakdown,
  ForecastPoint,
  Granularity,
  PeriodBucket,
  PriorityBreakdown,
  ResourcePlanConfig,
  TicketPriority,
  TicketRecord,
  TopInsightAnnotation,
  VolumeAnomaly,
} from '../types/ticket';
import {isTicketActiveStatus, isTicketClosedStatus} from './ticketStatus';

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0.0h';
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function slicePeriodWindow<T>(
  items: T[],
  windowSize: number,
  offsetFromEnd = 0
): {
  visible: T[];
  startIdx: number;
  endIdx: number;
  maxOffset: number;
} {
  const total = items.length;
  if (total === 0) {
    return {visible: [], startIdx: 0, endIdx: 0, maxOffset: 0};
  }
  if (windowSize <= 0 || windowSize >= total) {
    return {visible: items, startIdx: 0, endIdx: total, maxOffset: 0};
  }
  const maxOffset = Math.max(0, total - windowSize);
  const clampedOffset = Math.max(0, Math.min(maxOffset, offsetFromEnd));
  const endIdx = total - clampedOffset;
  const startIdx = Math.max(0, endIdx - windowSize);
  return {
    visible: items.slice(startIdx, endIdx),
    startIdx,
    endIdx,
    maxOffset,
  };
}

export function getIsoWeekInfo(date: Date): {key: string; label: string; startDate: string; endDate: string} {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400_000 + 1) / 7);
  const isoYear = d.getUTCFullYear();

  // Compute Monday of that ISO week
  const monday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const origDay = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - (origDay - 1));
  const sunday = new Date(monday.getTime() + 6 * 86400_000);

  const monthShort = monday.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  const dayNumLabel = monday.getUTCDate();

  return {
    key: `${isoYear}-W${String(weekNo).padStart(2, '0')}`,
    label: `W${String(weekNo).padStart(2, '0')} (${monthShort} ${dayNumLabel})`,
    startDate: monday.toISOString().slice(0, 10),
    endDate: sunday.toISOString().slice(0, 10),
  };
}

export function getPeriodInfo(
  date: Date,
  granularity: Granularity
): {key: string; label: string; startDate: string; endDate: string} {
  if (granularity === 'week') {
    return getIsoWeekInfo(date);
  }
  const y = date.getFullYear();
  const m = date.getMonth();
  if (granularity === 'month') {
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 0));
    const label = start.toLocaleString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
    return {
      key: `${y}-${String(m + 1).padStart(2, '0')}`,
      label,
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
    };
  }

  const q = Math.floor(m / 3) + 1;
  const start = new Date(Date.UTC(y, (q - 1) * 3, 1));
  const end = new Date(Date.UTC(y, q * 3, 0));
  return {
    key: `${y}-Q${q}`,
    label: `Q${q} ${y}`,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export function buildPeriodBuckets(tickets: TicketRecord[], granularity: Granularity): PeriodBucket[] {
  const map = new Map<
    string,
    {
      key: string;
      label: string;
      startDate: string;
      endDate: string;
      tickets: TicketRecord[];
    }
  >();

  for (const t of tickets) {
    const d = new Date(t.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const info = getPeriodInfo(d, granularity);
    const existing = map.get(info.key);
    if (existing) {
      existing.tickets.push(t);
    } else {
      map.set(info.key, {...info, tickets: [t]});
    }
  }

  const buckets: PeriodBucket[] = Array.from(map.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((entry) => {
      const resolved = entry.tickets.filter((t) => isTicketClosedStatus(t.status));
      const openBacklogCount = entry.tickets.filter((t) => isTicketActiveStatus(t.status)).length;
      const resHours = resolved
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const frMinutes = entry.tickets
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((m): m is number => m !== null && Number.isFinite(m));

      const slaBreachedCount = entry.tickets.filter((t) => t.slaBreached).length;
      const slaCompliantCount = entry.tickets.length - slaBreachedCount;
      const slaCompliancePct =
        entry.tickets.length > 0 ? Number(((slaCompliantCount / entry.tickets.length) * 100).toFixed(1)) : 100;

      return {
        key: entry.key,
        label: entry.label,
        startDate: entry.startDate,
        endDate: entry.endDate,
        createdCount: entry.tickets.length,
        resolvedCount: resolved.length,
        openBacklogCount,
        slaCompliantCount,
        slaBreachedCount,
        slaCompliancePct,
        medianResolutionHours: Number(percentile(resHours, 0.5).toFixed(2)),
        p90ResolutionHours: Number(percentile(resHours, 0.9).toFixed(2)),
        meanResolutionHours: Number(mean(resHours).toFixed(2)),
        medianFirstResponseMinutes: Math.round(percentile(frMinutes, 0.5)),
        reopenedCount: entry.tickets.reduce((acc, t) => acc + t.reopenedCount, 0),
        tickets: entry.tickets,
      };
    });

  return buckets;
}

export function findDefaultCurrentPeriodKey(
  buckets: Array<{key: string}>,
  granularity: Granularity,
  referenceDate = new Date()
): string | null {
  if (buckets.length === 0) return null;
  const currentKey = getPeriodInfo(referenceDate, granularity).key;
  if (buckets.some((b) => b.key === currentKey)) {
    return currentKey;
  }
  return buckets[buckets.length - 1]?.key ?? null;
}

export function toLocalDayStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export interface CalendarPeriodSlot {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  tickets: TicketRecord[];
  ticketCount: number;
  isCurrentCalendarPeriod: boolean;
}

export interface ResolvedTimeslice {
  slots: CalendarPeriodSlot[];
  activeSlot: CalendarPeriodSlot | null;
  activeIdx: number;
  previousSlot: CalendarPeriodSlot | null;
  currentCalendarKey: string;
  minTicketDay: string | null;
  maxTicketDay: string | null;
  latestSlotWithData: CalendarPeriodSlot | null;
  isOutsideImportedData: boolean;
  currStart: string;
  currEnd: string;
  timesliceTickets: TicketRecord[];
}

function stepToNextPeriodDate(date: Date, granularity: Granularity): Date {
  if (granularity === 'week') {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7, 12, 0, 0);
  }
  if (granularity === 'month') {
    return new Date(date.getFullYear(), date.getMonth() + 1, 15, 12, 0, 0);
  }
  return new Date(date.getFullYear(), date.getMonth() + 3, 15, 12, 0, 0);
}

export function buildCalendarPeriodSlots(
  tickets: TicketRecord[],
  granularity: Granularity,
  referenceDate = new Date()
): {
  slots: CalendarPeriodSlot[];
  minTicketDay: string | null;
  maxTicketDay: string | null;
  currentCalendarKey: string;
} {
  const currentInfo = getPeriodInfo(referenceDate, granularity);
  let minCreatedDate: Date | null = null;
  let maxCreatedDate: Date | null = null;
  let minTicketDay: string | null = null;
  let maxTicketDay: string | null = null;

  const grouped = new Map<string, TicketRecord[]>();

  for (const t of tickets) {
    const d = new Date(t.createdAt);
    const ts = d.getTime();
    if (Number.isNaN(ts)) continue;
    const dayStr = toLocalDayStr(d);
    if (!minCreatedDate || ts < minCreatedDate.getTime()) minCreatedDate = d;
    if (!maxCreatedDate || ts > maxCreatedDate.getTime()) maxCreatedDate = d;
    if (!minTicketDay || dayStr < minTicketDay) minTicketDay = dayStr;
    if (!maxTicketDay || dayStr > maxTicketDay) maxTicketDay = dayStr;

    const info = getPeriodInfo(d, granularity);
    const list = grouped.get(info.key);
    if (list) list.push(t);
    else grouped.set(info.key, [t]);
  }

  const startAnchor =
    minCreatedDate && minCreatedDate.getTime() < referenceDate.getTime()
      ? minCreatedDate
      : referenceDate;
  const endAnchor =
    maxCreatedDate && maxCreatedDate.getTime() > referenceDate.getTime()
      ? maxCreatedDate
      : referenceDate;

  const endInfo = getPeriodInfo(endAnchor, granularity);
  const slots: CalendarPeriodSlot[] = [];
  const seenKeys = new Set<string>();
  let cursor = new Date(
    startAnchor.getFullYear(),
    startAnchor.getMonth(),
    startAnchor.getDate(),
    12,
    0,
    0
  );

  for (let guard = 0; guard < 360; guard++) {
    const info = getPeriodInfo(cursor, granularity);
    if (!seenKeys.has(info.key)) {
      seenKeys.add(info.key);
      const slotTickets = grouped.get(info.key) ?? [];
      slots.push({
        key: info.key,
        label: info.label,
        startDate: info.startDate,
        endDate: info.endDate,
        tickets: slotTickets,
        ticketCount: slotTickets.length,
        isCurrentCalendarPeriod: info.key === currentInfo.key,
      });
    }
    if (info.key >= endInfo.key) break;
    cursor = stepToNextPeriodDate(cursor, granularity);
  }

  return {
    slots,
    minTicketDay,
    maxTicketDay,
    currentCalendarKey: currentInfo.key,
  };
}

export function resolveActiveTimeslice(
  tickets: TicketRecord[],
  granularity: Granularity,
  selectedPeriodKey: string | null,
  referenceDate = new Date()
): ResolvedTimeslice {
  const {slots, minTicketDay, maxTicketDay, currentCalendarKey} = buildCalendarPeriodSlots(
    tickets,
    granularity,
    referenceDate
  );

  let activeIdx = -1;
  if (selectedPeriodKey) {
    activeIdx = slots.findIndex((s) => s.key === selectedPeriodKey);
  }
  if (activeIdx < 0) {
    activeIdx = slots.findIndex((s) => s.key === currentCalendarKey);
  }
  if (activeIdx < 0 && slots.length > 0) {
    activeIdx = slots.length - 1;
  }

  const activeSlot = activeIdx >= 0 ? slots[activeIdx] : null;
  const previousSlot = activeIdx > 0 ? slots[activeIdx - 1] : null;
  const latestSlotWithData =
    [...slots].reverse().find((s) => s.ticketCount > 0) ?? null;

  const referenceDayStr = toLocalDayStr(referenceDate);
  const currStart = activeSlot?.startDate ?? referenceDayStr;
  const isPartialCurrent = Boolean(
    activeSlot?.isCurrentCalendarPeriod && referenceDayStr < activeSlot.endDate
  );
  const currEnd = activeSlot
    ? isPartialCurrent && referenceDayStr >= currStart
      ? referenceDayStr
      : activeSlot.endDate
    : referenceDayStr;

  const isOutsideImportedData =
    !activeSlot ||
    minTicketDay === null ||
    maxTicketDay === null ||
    activeSlot.endDate < minTicketDay ||
    activeSlot.startDate > maxTicketDay;

  const timesliceTickets = activeSlot
    ? activeSlot.tickets.filter((t) => {
        const d = new Date(t.createdAt);
        if (Number.isNaN(d.getTime())) return false;
        const dayStr = toLocalDayStr(d);
        return dayStr >= currStart && dayStr <= currEnd;
      })
    : [];

  return {
    slots,
    activeSlot,
    activeIdx,
    previousSlot,
    currentCalendarKey,
    minTicketDay,
    maxTicketDay,
    latestSlotWithData,
    isOutsideImportedData,
    currStart,
    currEnd,
    timesliceTickets,
  };
}

export interface TimesliceComparison {
  currStart: string;
  currEnd: string;
  currLabel: string;
  prevStart: string | null;
  prevEnd: string | null;
  prevLabel: string | null;
  prevTickets: TicketRecord[];
}

function parseUtcDayNoonForRange(dayStr: string): Date {
  const [y, m, d] = dayStr.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

function formatComparisonDayRange(startStr: string, endStr: string, fullMonthStyle: boolean): string {
  const s = parseUtcDayNoonForRange(startStr);
  const e = parseUtcDayNoonForRange(endStr);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const sameMonth = sameYear && s.getUTCMonth() === e.getUTCMonth();

  if (fullMonthStyle && sameMonth) {
    return s.toLocaleString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
  }
  const startMonthShort = s.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  if (sameMonth) {
    return `${startMonthShort} ${s.getUTCDate()}–${e.getUTCDate()}`;
  }
  const endMonthShort = e.toLocaleString('en-US', {month: 'short', timeZone: 'UTC'});
  return `${startMonthShort} ${s.getUTCDate()}–${endMonthShort} ${e.getUTCDate()}`;
}

export function resolveTimesliceComparison(
  timeslice: ResolvedTimeslice,
  granularity: Granularity
): TimesliceComparison {
  const activeBucket = timeslice.activeSlot;
  const previousBucket = timeslice.previousSlot;
  const currStart = timeslice.currStart;
  const currEnd = timeslice.currEnd;

  const isPartialCurrent = Boolean(
    activeBucket?.isCurrentCalendarPeriod && currEnd < activeBucket.endDate
  );
  const fullMonthView = !isPartialCurrent && granularity === 'month';
  const currLabel = activeBucket
    ? granularity === 'quarter' && !isPartialCurrent
      ? activeBucket.label
      : formatComparisonDayRange(currStart, currEnd, fullMonthView)
    : '';

  let prevStart: string | null = null;
  let prevEnd: string | null = null;
  let prevLabel: string | null = null;
  let prevTickets: TicketRecord[] = [];

  if (previousBucket) {
    prevStart = previousBucket.startDate;
    if (isPartialCurrent) {
      const sMs = parseUtcDayNoonForRange(currStart).getTime();
      const eMs = parseUtcDayNoonForRange(currEnd).getTime();
      const elapsedDays = Math.max(1, Math.round((eMs - sMs) / 86400_000) + 1);
      const dt = parseUtcDayNoonForRange(previousBucket.startDate);
      dt.setUTCDate(dt.getUTCDate() + elapsedDays - 1);
      const alignedEnd = dt.toISOString().slice(0, 10);
      prevEnd = alignedEnd < previousBucket.endDate ? alignedEnd : previousBucket.endDate;
    } else {
      prevEnd = previousBucket.endDate;
    }

    prevLabel =
      granularity === 'quarter' && !isPartialCurrent
        ? previousBucket.label
        : formatComparisonDayRange(prevStart, prevEnd, fullMonthView);

    prevTickets = previousBucket.tickets.filter((t) => {
      const d = new Date(t.createdAt);
      if (Number.isNaN(d.getTime())) return false;
      const dayStr = toLocalDayStr(d);
      return dayStr >= prevStart! && dayStr <= prevEnd!;
    });
  }

  return {
    currStart,
    currEnd,
    currLabel,
    prevStart,
    prevEnd,
    prevLabel,
    prevTickets,
  };
}

export function computePercentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  const raw = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Number(raw.toFixed(1));
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.05 ? 0 : rounded;
}

export function formatSignedPercent(pct: number): string {
  const clean = Object.is(pct, -0) || Math.abs(pct) < 0.05 ? 0 : Number(pct.toFixed(1));
  const absStr = Number.isInteger(clean) ? String(Math.abs(clean)) : Math.abs(clean).toFixed(1);
  if (clean > 0) return `+${absStr}%`;
  if (clean < 0) return `-${absStr}%`;
  return '0%';
}

export interface WeeklySparklinePoint {
  key: string;
  label: string;
  count: number;
}

export function buildWeeklyIncomingTrend(
  tickets: TicketRecord[],
  weeksCount = 4,
  anchorDateStr?: string
): WeeklySparklinePoint[] {
  if (tickets.length === 0 || weeksCount <= 0) return [];

  let latestDate: Date | null = null;
  const weekCounts = new Map<string, number>();

  for (const t of tickets) {
    const d = new Date(t.createdAt);
    const ts = d.getTime();
    if (Number.isNaN(ts)) continue;
    if (!latestDate || ts > latestDate.getTime()) {
      latestDate = d;
    }
    const info = getIsoWeekInfo(d);
    weekCounts.set(info.key, (weekCounts.get(info.key) || 0) + 1);
  }

  const parsedAnchor = anchorDateStr ? new Date(`${anchorDateStr}T12:00:00Z`) : null;
  const effectiveAnchor =
    parsedAnchor && !Number.isNaN(parsedAnchor.getTime()) ? parsedAnchor : latestDate;

  if (!effectiveAnchor) return [];

  const anchorNoon = new Date(
    Date.UTC(
      effectiveAnchor.getUTCFullYear(),
      effectiveAnchor.getUTCMonth(),
      effectiveAnchor.getUTCDate(),
      12,
      0,
      0
    )
  );

  const points: WeeklySparklinePoint[] = [];
  for (let offset = weeksCount - 1; offset >= 0; offset--) {
    const refDate = new Date(anchorNoon);
    refDate.setUTCDate(anchorNoon.getUTCDate() - offset * 7);
    const info = getIsoWeekInfo(refDate);
    points.push({
      key: info.key,
      label: info.label,
      count: weekCounts.get(info.key) ?? 0,
    });
  }

  return points;
}

export interface SparklineDayContributor {
  name: string;
  count: number;
  sharePct: number;
}

export interface DailySparklinePoint {
  key: string;
  label: string;
  value: number;
  displayValue: string;
  contextHint?: string;
  topCategory?: SparklineDayContributor;
  topAgent?: SparklineDayContributor;
  topGroup?: string;
  dayTicketCount?: number;
  sampleSubjects?: string[];
  categoryCounts?: Record<string, number>;
  agentCounts?: Record<string, number>;
}

export interface Daily7DayTrends {
  intake: DailySparklinePoint[];
  resolved: DailySparklinePoint[];
  activeOpen: DailySparklinePoint[];
  avgResolutionHours: DailySparklinePoint[];
  medianResolutionHours: DailySparklinePoint[];
  slaCompliancePct: DailySparklinePoint[];
  slaBreached: DailySparklinePoint[];
  firstResponseMin: DailySparklinePoint[];
  urgentHigh: DailySparklinePoint[];
  reopenedRatePct: DailySparklinePoint[];
  topSourceCount: DailySparklinePoint[];
  agingOver48h: DailySparklinePoint[];
}

function toDayKeyFromDate(d: Date): string {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
    .toISOString()
    .slice(0, 10);
}

export function buildDaily7DayTrends(
  tickets: TicketRecord[],
  anchorDateStr?: string,
  primarySourceName?: string
): Daily7DayTrends {
  const empty: Daily7DayTrends = {
    intake: [],
    resolved: [],
    activeOpen: [],
    avgResolutionHours: [],
    medianResolutionHours: [],
    slaCompliancePct: [],
    slaBreached: [],
    firstResponseMin: [],
    urgentHigh: [],
    reopenedRatePct: [],
    topSourceCount: [],
    agingOver48h: [],
  };

  if (tickets.length === 0) return empty;

  let latestDate: Date | null = null;
  let latestTs = -Infinity;

  interface ParsedTicket {
    ticket: TicketRecord;
    createdMs: number;
    createdDayKey: string;
    resolvedMs: number | null;
    resolvedDayKey: string | null;
  }

  const parsedTickets: ParsedTicket[] = [];
  const createdByDay = new Map<string, TicketRecord[]>();
  const resolvedByDay = new Map<string, TicketRecord[]>();

  for (const t of tickets) {
    const cd = new Date(t.createdAt);
    const createdMs = cd.getTime();
    if (Number.isNaN(createdMs)) continue;

    if (createdMs > latestTs) {
      latestTs = createdMs;
      latestDate = cd;
    }

    const createdDayKey = toDayKeyFromDate(cd);
    const createdList = createdByDay.get(createdDayKey);
    if (createdList) createdList.push(t);
    else createdByDay.set(createdDayKey, [t]);

    let resolvedMs: number | null = null;
    let resolvedDayKey: string | null = null;
    if (t.resolvedAt) {
      const rd = new Date(t.resolvedAt);
      if (!Number.isNaN(rd.getTime())) {
        resolvedMs = rd.getTime();
        resolvedDayKey = toDayKeyFromDate(rd);
        const resList = resolvedByDay.get(resolvedDayKey);
        if (resList) resList.push(t);
        else resolvedByDay.set(resolvedDayKey, [t]);
      }
    }

    parsedTickets.push({
      ticket: t,
      createdMs,
      createdDayKey,
      resolvedMs,
      resolvedDayKey,
    });
  }

  if (!latestDate) return empty;

  // Cap anchor at latestDate when the selected period extends into the future (e.g. current incomplete week)
  const latestNoon = new Date(
    Date.UTC(latestDate.getFullYear(), latestDate.getMonth(), latestDate.getDate(), 12, 0, 0)
  );
  const parsedAnchor = anchorDateStr ? new Date(`${anchorDateStr}T12:00:00Z`) : null;
  const effectiveAnchor =
    parsedAnchor && !Number.isNaN(parsedAnchor.getTime()) && parsedAnchor.getTime() <= latestNoon.getTime()
      ? parsedAnchor
      : latestNoon;

  const days: Array<{key: string; label: string; dayEndMs: number}> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(effectiveAnchor);
    d.setUTCDate(effectiveAnchor.getUTCDate() - offset);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
    const dayEndMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999);
    days.push({key, label, dayEndMs});
  }

  const resolvedAllHrs = tickets
    .map((t) => t.resolutionHours)
    .filter((h): h is number => h !== null && Number.isFinite(h));
  const frAllMins = tickets
    .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
    .filter((m): m is number => m !== null && Number.isFinite(m));

  const fallbackAvgRes = resolvedAllHrs.length > 0 ? Number(mean(resolvedAllHrs).toFixed(1)) : 0;
  const fallbackMedRes = resolvedAllHrs.length > 0 ? Number(percentile(resolvedAllHrs, 0.5).toFixed(1)) : 0;
  const fallbackMedFr = frAllMins.length > 0 ? Math.round(percentile(frAllMins, 0.5)) : 0;
  const fallbackSlaPct =
    tickets.length > 0
      ? Number((((tickets.length - tickets.filter((t) => t.slaBreached).length) / tickets.length) * 100).toFixed(1))
      : 100;

  let lastAvgRes = fallbackAvgRes;
  let lastMedRes = fallbackMedRes;
  let lastSlaPct = fallbackSlaPct;
  let lastMedFr = fallbackMedFr;

  interface DayDriverSummary {
    contextHint?: string;
    topCategory?: SparklineDayContributor;
    topAgent?: SparklineDayContributor;
    topGroup?: string;
    dayTicketCount: number;
    sampleSubjects?: string[];
    categoryCounts?: Record<string, number>;
    agentCounts?: Record<string, number>;
  }

  const summarizeDayDrivers = (list: TicketRecord[], noun: string): DayDriverSummary => {
    if (list.length === 0) {
      return {dayTicketCount: 0};
    }

    const catCounts: Record<string, number> = {};
    const agCounts: Record<string, number> = {};
    const grpCounts: Record<string, number> = {};

    for (const item of list) {
      const cat = item.category || 'Uncategorized';
      catCounts[cat] = (catCounts[cat] || 0) + 1;

      const ag = item.agent || 'Unassigned';
      agCounts[ag] = (agCounts[ag] || 0) + 1;

      const grp = item.group || 'Service Desk';
      grpCounts[grp] = (grpCounts[grp] || 0) + 1;
    }

    const sortedCats = Object.entries(catCounts).sort((a, b) => b[1] - a[1]);
    const sortedAgents = Object.entries(agCounts).sort((a, b) => {
      // Prefer named agents over 'Unassigned' if tied
      if (b[1] !== a[1]) return b[1] - a[1];
      if (a[0] === 'Unassigned') return 1;
      if (b[0] === 'Unassigned') return -1;
      return a[0].localeCompare(b[0]);
    });
    const sortedGroups = Object.entries(grpCounts).sort((a, b) => b[1] - a[1]);

    const topCatEntry = sortedCats[0];
    const topAgentEntry = sortedAgents[0];
    const topGroupEntry = sortedGroups[0];

    const total = list.length;
    const topCategory = topCatEntry
      ? {
          name: topCatEntry[0],
          count: topCatEntry[1],
          sharePct: Math.round((topCatEntry[1] / total) * 100),
        }
      : undefined;

    const topAgent = topAgentEntry
      ? {
          name: topAgentEntry[0],
          count: topAgentEntry[1],
          sharePct: Math.round((topAgentEntry[1] / total) * 100),
        }
      : undefined;

    const sampleSubjects = list
      .slice(0, 2)
      .map((t) => `#${t.id} ${t.subject}`.trim());

    return {
      contextHint: topCatEntry ? `${topCatEntry[0]} Category (${topCatEntry[1]} ${noun})` : undefined,
      topCategory,
      topAgent,
      topGroup: topGroupEntry ? topGroupEntry[0] : undefined,
      dayTicketCount: total,
      sampleSubjects,
      categoryCounts: catCounts,
      agentCounts: agCounts,
    };
  };

  for (const day of days) {
    const createdDay = createdByDay.get(day.key) ?? [];
    const resolvedDay = resolvedByDay.get(day.key) ?? [];

    // 1. Intake
    const intakeDrivers = summarizeDayDrivers(createdDay, 'tickets');
    empty.intake.push({
      key: day.key,
      label: day.label,
      value: createdDay.length,
      displayValue: String(createdDay.length),
      ...intakeDrivers,
    });

    // 2. Resolved
    const resolvedDrivers = summarizeDayDrivers(resolvedDay, 'closed');
    empty.resolved.push({
      key: day.key,
      label: day.label,
      value: resolvedDay.length,
      displayValue: String(resolvedDay.length),
      ...resolvedDrivers,
    });

    // 3. Active open backlog & >48h aging as of end of day
    const openDayList: TicketRecord[] = [];
    const aging48hDayList: TicketRecord[] = [];
    for (const pt of parsedTickets) {
      if (pt.createdMs > day.dayEndMs) continue;
      const isOpenAtDayEnd =
        pt.resolvedMs !== null
          ? pt.resolvedMs > day.dayEndMs
          : isTicketActiveStatus(pt.ticket.status);
      if (isOpenAtDayEnd) {
        openDayList.push(pt.ticket);
        if (day.dayEndMs - pt.createdMs > 48 * 3600_000) {
          aging48hDayList.push(pt.ticket);
        }
      }
    }
    const openDrivers = summarizeDayDrivers(openDayList, 'open');
    empty.activeOpen.push({
      key: day.key,
      label: day.label,
      value: openDayList.length,
      displayValue: String(openDayList.length),
      ...openDrivers,
    });
    const agingDrivers = summarizeDayDrivers(aging48hDayList, '>48h');
    empty.agingOver48h.push({
      key: day.key,
      label: day.label,
      value: aging48hDayList.length,
      displayValue: String(aging48hDayList.length),
      ...agingDrivers,
    });

    // 4. Resolution duration (prefer resolved on day, fallback to created-on-day resolved, else carry prior level)
    const resSourceList = resolvedDay.length > 0 ? resolvedDay : createdDay;
    const dayResHrs = resSourceList
      .map((t) => t.resolutionHours)
      .filter((h): h is number => h !== null && Number.isFinite(h));
    if (dayResHrs.length > 0) {
      const avgH = Number(mean(dayResHrs).toFixed(1));
      const medH = Number(percentile(dayResHrs, 0.5).toFixed(1));
      lastAvgRes = avgH;
      lastMedRes = medH;
      const slowList = [...resSourceList]
        .filter((t) => t.resolutionHours !== null)
        .sort((a, b) => (b.resolutionHours ?? 0) - (a.resolutionHours ?? 0))
        .slice(0, Math.max(1, Math.ceil(resSourceList.length / 2)));
      const resDrivers = summarizeDayDrivers(slowList, 'slow');
      empty.avgResolutionHours.push({
        key: day.key,
        label: day.label,
        value: avgH,
        displayValue: formatHours(avgH),
        ...resDrivers,
      });
      empty.medianResolutionHours.push({
        key: day.key,
        label: day.label,
        value: medH,
        displayValue: formatHours(medH),
        ...resDrivers,
      });
    } else {
      empty.avgResolutionHours.push({
        key: day.key,
        label: day.label,
        value: lastAvgRes,
        displayValue: 'No resolved',
      });
      empty.medianResolutionHours.push({
        key: day.key,
        label: day.label,
        value: lastMedRes,
        displayValue: 'No resolved',
      });
    }

    // 5. SLA Compliance % and Breach count
    const breachedTicketsDay = createdDay.filter((t) => t.slaBreached);
    const breachedDay = breachedTicketsDay.length;
    const breachDrivers = summarizeDayDrivers(breachedTicketsDay, 'misses');
    empty.slaBreached.push({
      key: day.key,
      label: day.label,
      value: breachedDay,
      displayValue: String(breachedDay),
      ...breachDrivers,
    });
    if (createdDay.length > 0) {
      const slaPct = Number((((createdDay.length - breachedDay) / createdDay.length) * 100).toFixed(1));
      lastSlaPct = slaPct;
      const slaDrivers =
        breachedDay > 0
          ? summarizeDayDrivers(breachedTicketsDay, 'breached')
          : summarizeDayDrivers(createdDay, 'within SLA');
      empty.slaCompliancePct.push({
        key: day.key,
        label: day.label,
        value: slaPct,
        displayValue: `${slaPct.toFixed(1)}%`,
        ...slaDrivers,
      });
    } else {
      empty.slaCompliancePct.push({
        key: day.key,
        label: day.label,
        value: lastSlaPct,
        displayValue: 'No intake',
      });
    }

    // 6. First Response Time (median minutes)
    const dayFrMins = createdDay
      .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
      .filter((m): m is number => m !== null && Number.isFinite(m));
    if (dayFrMins.length > 0) {
      const medFr = Math.round(percentile(dayFrMins, 0.5));
      lastMedFr = medFr;
      const slowFrList = [...createdDay]
        .filter((t) => t.firstResponseHours !== null)
        .sort((a, b) => (b.firstResponseHours ?? 0) - (a.firstResponseHours ?? 0))
        .slice(0, Math.max(1, Math.ceil(createdDay.length / 2)));
      const frDrivers = summarizeDayDrivers(slowFrList, 'slow FR');
      empty.firstResponseMin.push({
        key: day.key,
        label: day.label,
        value: medFr,
        displayValue: `${medFr}m`,
        ...frDrivers,
      });
    } else {
      empty.firstResponseMin.push({
        key: day.key,
        label: day.label,
        value: lastMedFr,
        displayValue: 'No intake',
      });
    }

    // 7. Urgent / High count
    const uhList = createdDay.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    );
    const uhDrivers = summarizeDayDrivers(uhList, 'Urgent/High');
    empty.urgentHigh.push({
      key: day.key,
      label: day.label,
      value: uhList.length,
      displayValue: String(uhList.length),
      ...uhDrivers,
    });

    // 8. Reopened rate %
    const reopenedList = createdDay.filter((t) => t.reopenedCount > 0);
    const reopenPct =
      createdDay.length > 0
        ? Number(((reopenedList.length / createdDay.length) * 100).toFixed(1))
        : 0;
    const reopenDrivers = summarizeDayDrivers(reopenedList, 'reopened');
    empty.reopenedRatePct.push({
      key: day.key,
      label: day.label,
      value: reopenPct,
      displayValue: createdDay.length > 0 ? `${reopenPct.toFixed(1)}%` : '0%',
      ...reopenDrivers,
    });

    // 9. Top intake source count
    const srcList = primarySourceName
      ? createdDay.filter((t) => t.source === primarySourceName)
      : [];
    const srcDrivers = summarizeDayDrivers(srcList, primarySourceName ?? 'source');
    empty.topSourceCount.push({
      key: day.key,
      label: day.label,
      value: srcList.length,
      displayValue: String(srcList.length),
      ...srcDrivers,
    });
  }

  return empty;
}

export function buildCategoryBreakdowns(tickets: TicketRecord[]): CategoryBreakdown[] {
  const map = new Map<string, TicketRecord[]>();
  for (const t of tickets) {
    const list = map.get(t.category) || [];
    list.push(t);
    map.set(t.category, list);
  }
  const total = tickets.length || 1;

  return Array.from(map.entries())
    .map(([category, list]) => {
      const resolved = list.filter((t) => t.resolutionHours !== null);
      const resHrs = resolved.map((t) => t.resolutionHours as number);
      const slaBreachedCount = list.filter((t) => t.slaBreached).length;
      return {
        category,
        count: list.length,
        resolvedCount: resolved.length,
        sharePct: Number(((list.length / total) * 100).toFixed(1)),
        medianResolutionHours: Number(percentile(resHrs, 0.5).toFixed(2)),
        slaBreachedCount,
        slaCompliancePct: Number((((list.length - slaBreachedCount) / list.length) * 100).toFixed(1)),
      };
    })
    .sort((a, b) => b.count - a.count);
}

const PRIORITY_ORDER: TicketPriority[] = ['Urgent', 'High', 'Medium', 'Low'];
const SLA_TARGETS: Record<TicketPriority, number> = {
  Urgent: 4,
  High: 8,
  Medium: 24,
  Low: 72,
};

export function buildPriorityBreakdowns(tickets: TicketRecord[]): PriorityBreakdown[] {
  return PRIORITY_ORDER.map((priority) => {
    const list = tickets.filter((t) => t.priority === priority);
    const resolved = list.filter((t) => t.resolutionHours !== null);
    const resHrs = resolved.map((t) => t.resolutionHours as number);
    const breachedCount = list.filter((t) => t.slaBreached).length;
    return {
      priority,
      count: list.length,
      resolvedCount: resolved.length,
      slaTargetHours: SLA_TARGETS[priority],
      medianResolutionHours: Number(percentile(resHrs, 0.5).toFixed(2)),
      p90ResolutionHours: Number(percentile(resHrs, 0.9).toFixed(2)),
      slaCompliancePct: list.length > 0 ? Number((((list.length - breachedCount) / list.length) * 100).toFixed(1)) : 100,
      breachedCount,
    };
  });
}

const EFFORT_WEIGHT: Record<TicketPriority, number> = {
  Urgent: 3.0,
  High: 2.0,
  Medium: 1.2,
  Low: 0.8,
};

export function buildAgentWorkloadMatrix(
  tickets: TicketRecord[],
  weeklyCapacityTarget = 6
): {
  weekHeaders: Array<{key: string; label: string; startDate: string; endDate: string}>;
  agents: AgentProfile[];
  balanceScorePct: number;
  rebalanceNote: string;
} {
  const weekMap = new Map<string, {key: string; label: string; startDate: string; endDate: string}>();
  const agentMeta = new Map<string, {group: string; tickets: TicketRecord[]}>();

  for (const t of tickets) {
    const d = new Date(t.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const wInfo = getIsoWeekInfo(d);
    weekMap.set(wInfo.key, wInfo);

    const existing = agentMeta.get(t.agent);
    if (existing) {
      existing.tickets.push(t);
    } else {
      agentMeta.set(t.agent, {group: t.group, tickets: [t]});
    }
  }

  const weekHeaders = Array.from(weekMap.values()).sort((a, b) => a.key.localeCompare(b.key));
  const numWeeks = Math.max(1, weekHeaders.length);
  // Auto-scale per-agent weekly ticket target based on dataset density if not overridden
  const totalTickets = tickets.length;
  const numAgents = Math.max(1, agentMeta.size);
  const autoTarget = Math.max(weeklyCapacityTarget, Math.round((totalTickets / numWeeks / numAgents) * 1.15));

  const agents: AgentProfile[] = Array.from(agentMeta.entries())
    .map(([agent, info]) => {
      const weeks: Record<string, AgentWeekCell> = {};

      for (const wh of weekHeaders) {
        const cellTickets = info.tickets.filter((t) => getIsoWeekInfo(new Date(t.createdAt)).key === wh.key);
        const resolvedInSla = cellTickets.filter(
          (t) => isTicketClosedStatus(t.status) && !t.slaBreached
        ).length;
        const resolvedBreached = cellTickets.filter(
          (t) => isTicketClosedStatus(t.status) && t.slaBreached
        ).length;
        const stillOpen = cellTickets.filter((t) => isTicketActiveStatus(t.status)).length;
        const weightedEffort = Number(
          cellTickets.reduce((acc, t) => acc + EFFORT_WEIGHT[t.priority], 0).toFixed(1)
        );
        const resHrs = cellTickets.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
        const frMin = cellTickets
          .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
          .filter((m): m is number => m !== null);

        weeks[wh.key] = {
          weekKey: wh.key,
          weekLabel: wh.label,
          totalAssigned: cellTickets.length,
          resolvedInSla,
          resolvedBreached,
          stillOpen,
          weightedEffort,
          medianResolutionHours: Number(percentile(resHrs, 0.5).toFixed(1)),
          medianFirstResponseMinutes: Math.round(percentile(frMin, 0.5)),
          utilizationPct: Math.round((cellTickets.length / autoTarget) * 100),
          tickets: cellTickets,
        };
      }

      const allRes = info.tickets.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
      const compliant = info.tickets.filter((t) => !t.slaBreached).length;

      return {
        agent,
        group: info.group,
        weeklyCapacityTarget: autoTarget,
        totalTickets: info.tickets.length,
        avgWeeklyTickets: Number((info.tickets.length / numWeeks).toFixed(1)),
        overallSlaPct:
          info.tickets.length > 0 ? Number(((compliant / info.tickets.length) * 100).toFixed(1)) : 100,
        medianResolutionHours: Number(percentile(allRes, 0.5).toFixed(1)),
        weeks,
      };
    })
    .sort((a, b) => b.totalTickets - a.totalTickets);

  // Calculate latest complete week balance score (100 - CV%)
  const latestWeekKey = weekHeaders[weekHeaders.length - 1]?.key;
  let balanceScorePct = 100;
  let rebalanceNote = 'Agent distribution is balanced across the active roster.';

  if (latestWeekKey && agents.length > 1) {
    const latestCounts = agents.map((a) => a.weeks[latestWeekKey]?.totalAssigned ?? 0);
    const avg = mean(latestCounts);
    if (avg > 0) {
      const variance = mean(latestCounts.map((c) => (c - avg) ** 2));
      const cv = Math.sqrt(variance) / avg;
      balanceScorePct = Math.max(0, Math.min(100, Math.round((1 - cv) * 100)));
    }
    const sortedLatest = [...agents].sort(
      (a, b) => (b.weeks[latestWeekKey]?.totalAssigned ?? 0) - (a.weeks[latestWeekKey]?.totalAssigned ?? 0)
    );
    const topAgent = sortedLatest[0];
    const lowAgent = sortedLatest[sortedLatest.length - 1];
    const topCount = topAgent.weeks[latestWeekKey]?.totalAssigned ?? 0;
    const lowCount = lowAgent.weeks[latestWeekKey]?.totalAssigned ?? 0;
    const shiftCount = Math.floor((topCount - lowCount) / 2);

    if (shiftCount >= 2) {
      rebalanceNote = `In ${weekHeaders[weekHeaders.length - 1].label}, ${topAgent.agent} handled ${topCount} tickets (${topAgent.weeks[latestWeekKey]?.utilizationPct ?? 0}% capacity) vs ${lowAgent.agent} at ${lowCount}. Reassigning ${shiftCount} Medium tickets evens weekly load.`;
    }
  }

  return {weekHeaders, agents, balanceScorePct, rebalanceNote};
}

export interface ResolutionBucket {
  label: string;
  minHrs: number;
  maxHrs: number;
  count: number;
  pct: number;
  tickets: TicketRecord[];
}

export function buildResolutionHistogram(tickets: TicketRecord[]): ResolutionBucket[] {
  const resolved = tickets.filter((t) => t.resolutionHours !== null);
  const defs = [
    {label: '< 1h', minHrs: 0, maxHrs: 1},
    {label: '1–4h', minHrs: 1, maxHrs: 4},
    {label: '4–8h', minHrs: 4, maxHrs: 8},
    {label: '8–24h', minHrs: 8, maxHrs: 24},
    {label: '1–3d', minHrs: 24, maxHrs: 72},
    {label: '3–7d', minHrs: 72, maxHrs: 168},
    {label: '> 7d', minHrs: 168, maxHrs: Infinity},
  ];
  const total = resolved.length || 1;

  return defs.map((d) => {
    const matched = resolved.filter(
      (t) => (t.resolutionHours as number) >= d.minHrs && (t.resolutionHours as number) < d.maxHrs
    );
    return {
      ...d,
      count: matched.length,
      pct: Number(((matched.length / total) * 100).toFixed(1)),
      tickets: matched,
    };
  });
}

export function buildDayOfWeekProfile(
  tickets: TicketRecord[]
): Array<{day: string; created: number; resolved: number; medianResHours: number}> {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const createdCounts = Array(7).fill(0) as number[];
  const resolvedCounts = Array(7).fill(0) as number[];
  const resBuckets: number[][] = Array.from({length: 7}, () => []);

  for (const t of tickets) {
    const cd = new Date(t.createdAt);
    if (!Number.isNaN(cd.getTime())) {
      const idx = (cd.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
      createdCounts[idx]++;
      if (t.resolutionHours !== null) {
        resBuckets[idx].push(t.resolutionHours);
      }
    }
    if (t.resolvedAt) {
      const rd = new Date(t.resolvedAt);
      if (!Number.isNaN(rd.getTime())) {
        const idx = (rd.getDay() + 6) % 7;
        resolvedCounts[idx]++;
      }
    }
  }

  return days.map((day, idx) => ({
    day,
    created: createdCounts[idx],
    resolved: resolvedCounts[idx],
    medianResHours: Number(percentile(resBuckets[idx], 0.5).toFixed(1)),
  }));
}

export function buildForecastSeries(
  weeklyBuckets: PeriodBucket[],
  config: ResourcePlanConfig,
  historyWeeks = 16
): {
  series: ForecastPoint[];
  avgWeeklyGrowthRatePct: number;
  peakDeficitWeeks: number;
  maxRecommendedAgents: number;
  avgRecommendedAgents: number;
} {
  // Exclude potentially partial final week if it has < 40% of average volume
  const avgVolAll = mean(weeklyBuckets.map((b) => b.createdCount));
  const cleanHistory =
    weeklyBuckets.length > 4 && weeklyBuckets[weeklyBuckets.length - 1].createdCount < avgVolAll * 0.45
      ? weeklyBuckets.slice(0, -1)
      : weeklyBuckets;

  const history = historyWeeks <= 0 ? cleanHistory : cleanHistory.slice(-historyWeeks);
  const n = history.length;

  const teamCapacityHours = Math.max(
    1,
    Number((config.activeAgents * config.productiveHoursPerAgent).toFixed(1))
  );

  if (n === 0) {
    return {
      series: [],
      avgWeeklyGrowthRatePct: 0,
      peakDeficitWeeks: 0,
      maxRecommendedAgents: config.activeAgents,
      avgRecommendedAgents: config.activeAgents,
    };
  }

  // Fit ordinary least-squares linear trend over weekly ticket counts
  const xs = history.map((_, idx) => idx);
  const ys = history.map((b) => b.createdCount);
  const meanX = mean(xs);
  const meanY = mean(ys);

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - meanX) * (ys[i] - meanY);
    den += (xs[i] - meanX) ** 2;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanX;

  // Residual standard error for confidence intervals
  const residuals = ys.map((y, i) => y - (intercept + slope * i));
  const sse = residuals.reduce((acc, r) => acc + r * r, 0);
  const stdErr = Math.max(2.0, Math.sqrt(sse / Math.max(1, n - 2)));

  // Historical mean resolution hours trend
  const resSeries = history.map((b) => b.meanResolutionHours || 6);
  const avgResHours = mean(resSeries);

  const series: ForecastPoint[] = history.map((b, i) => {
    const fitted = Math.max(1, intercept + slope * i);
    const actualHoursDemand = Number((b.createdCount * config.avgHandleHoursPerTicket).toFixed(1));
    return {
      weekKey: b.key,
      weekLabel: b.label,
      isForecast: false,
      actualVolume: b.createdCount,
      forecastVolume: Math.round(fitted),
      lower80Volume: Math.round(fitted),
      upper80Volume: Math.round(fitted),
      lower90Volume: Math.round(fitted),
      upper90Volume: Math.round(fitted),
      projectedMeanResHours: b.meanResolutionHours,
      projectedAgentHoursDemand: actualHoursDemand,
      upper90AgentHoursDemand: actualHoursDemand,
      teamCapacityHours,
      deficitHours: Number(Math.max(0, actualHoursDemand - teamCapacityHours).toFixed(1)),
      recommendedAgents: Math.ceil(actualHoursDemand / Math.max(1, config.productiveHoursPerAgent)),
    };
  });

  // Forecast future weeks
  const lastEnd = new Date(history[history.length - 1].endDate + 'T12:00:00Z');
  const growthMultiplier = 1 + config.expectedGrowthPct / 100;
  const deflectionMultiplier = 1 - config.automationDeflectionPct / 100;

  let peakDeficitWeeks = 0;
  let maxRecommendedAgents = 0;
  let sumRecommendedAgents = 0;

  for (let h = 1; h <= config.horizonWeeks; h++) {
    const futureDate = new Date(lastEnd.getTime() + h * 7 * 86400_000);
    const wInfo = getIsoWeekInfo(futureDate);
    // Damped trend + cyclical 4-week wave
    const dampedStep = n - 1 + h * 0.85;
    const rawTrend = Math.max(4, intercept + slope * dampedStep);
    const seasonal = Math.sin(((n + h) / 4) * Math.PI * 2) * (stdErr * 0.35);
    const scenarioVolume = (rawTrend + seasonal) * growthMultiplier * deflectionMultiplier;

    const horizonSpread = Math.sqrt(1 + h * 0.18);
    const forecastVolume = Math.max(1, Math.round(scenarioVolume));
    const lower80Volume = Math.max(1, Math.round(scenarioVolume - 1.28 * stdErr * horizonSpread));
    const upper80Volume = Math.max(forecastVolume, Math.round(scenarioVolume + 1.28 * stdErr * horizonSpread));
    const lower90Volume = Math.max(1, Math.round(scenarioVolume - 1.645 * stdErr * horizonSpread));
    const upper90Volume = Math.max(upper80Volume, Math.round(scenarioVolume + 1.645 * stdErr * horizonSpread));

    const projectedAgentHoursDemand = Number((forecastVolume * config.avgHandleHoursPerTicket).toFixed(1));
    const upper90AgentHoursDemand = Number((upper90Volume * config.avgHandleHoursPerTicket).toFixed(1));
    const deficitHours = Number(Math.max(0, projectedAgentHoursDemand - teamCapacityHours).toFixed(1));
    const recommendedAgents = Math.ceil(
      projectedAgentHoursDemand / Math.max(1, config.productiveHoursPerAgent)
    );

    if (deficitHours > 0) peakDeficitWeeks++;
    if (recommendedAgents > maxRecommendedAgents) maxRecommendedAgents = recommendedAgents;
    sumRecommendedAgents += recommendedAgents;

    series.push({
      weekKey: wInfo.key,
      weekLabel: wInfo.label,
      isForecast: true,
      actualVolume: null,
      forecastVolume,
      lower80Volume,
      upper80Volume,
      lower90Volume,
      upper90Volume,
      projectedMeanResHours: Number((avgResHours * (1 + (h * 0.005 * (deficitHours > 0 ? 1.5 : 0)))).toFixed(1)),
      projectedAgentHoursDemand,
      upper90AgentHoursDemand,
      teamCapacityHours,
      deficitHours,
      recommendedAgents,
    });
  }

  const avgWeeklyGrowthRatePct = meanY > 0 ? Number(((slope / meanY) * 100).toFixed(1)) : 0;

  return {
    series,
    avgWeeklyGrowthRatePct,
    peakDeficitWeeks,
    maxRecommendedAgents,
    avgRecommendedAgents: Number((sumRecommendedAgents / Math.max(1, config.horizonWeeks)).toFixed(1)),
  };
}

export function generateActionableInsights(
  tickets: TicketRecord[],
  periods: PeriodBucket[]
): ActionableInsight[] {
  const insights: ActionableInsight[] = [];
  if (tickets.length === 0) return insights;

  // 1. Identify highest SLA-breaching category
  const cats = buildCategoryBreakdowns(tickets).filter((c) => c.count >= 5);
  const worstCat = [...cats].sort((a, b) => a.slaCompliancePct - b.slaCompliancePct)[0];
  if (worstCat && worstCat.slaCompliancePct < 92) {
    insights.push({
      id: 'cat-sla-risk',
      severity: worstCat.slaCompliancePct < 82 ? 'critical' : 'warning',
      title: `${worstCat.category} SLA compliance dipped to ${worstCat.slaCompliancePct}%`,
      detail: `${worstCat.slaBreachedCount} of ${worstCat.count} tickets missed target SLA with a ${formatHours(worstCat.medianResolutionHours)} median resolution time.`,
      metricLabel: `${worstCat.slaBreachedCount} breaches`,
      filterPatch: {category: worstCat.category, slaOnly: 'breached'},
    });
  }

  // 2. Compare latest full period vs previous period for volume spike
  if (periods.length >= 2) {
    const prev = periods[periods.length - 2];
    const curr = periods[periods.length - 1];
    const deltaPct = prev.createdCount > 0 ? ((curr.createdCount - prev.createdCount) / prev.createdCount) * 100 : 0;
    if (Math.abs(deltaPct) >= 8) {
      insights.push({
        id: 'period-volume-shift',
        severity: deltaPct > 15 ? 'warning' : 'positive',
        title: `${curr.label} intake ${deltaPct > 0 ? 'surged' : 'eased'} ${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)}% vs ${prev.label}`,
        detail: `${curr.createdCount} tickets created (${curr.resolvedCount} resolved, ${curr.openBacklogCount} open backlog remaining).`,
        metricLabel: `${curr.createdCount} tickets`,
        filterPatch: {periodKey: curr.key},
      });
    }
  }

  // 3. Urgent / High priority tail check
  const highUrgent = tickets.filter((t) => t.priority === 'Urgent' || t.priority === 'High');
  const breachedUrgent = highUrgent.filter((t) => t.slaBreached);
  if (breachedUrgent.length > 0) {
    const rate = Number(((breachedUrgent.length / Math.max(1, highUrgent.length)) * 100).toFixed(1));
    insights.push({
      id: 'priority-sla-gap',
      severity: rate > 15 ? 'critical' : 'warning',
      title: `${breachedUrgent.length} Urgent & High tickets breached SLA (${rate}%)`,
      detail: `Inspect high-severity tickets exceeding the 4h Urgent / 8h High response window to prevent escalations.`,
      metricLabel: `${rate}% breach rate`,
      filterPatch: {priority: 'High', slaOnly: 'breached'},
    });
  }

  return insights.slice(0, 3);
}

const CHANGE_PATTERN =
  /\b(change|rollout|upgrade|migrat\w*|deploy\w*|maintenance|onboarding|offboarding|provisioning|deprovision\w*|bundle|license|patch|release|cert\w*|renew\w*|replacement|revocation|approval|transfer|workspace|new\s+hire|new\s+(?:field\s+)?employee|account\s+creation|access\s+request|permission\w*|setup|install\w*|configur\w*|delegation|freeze)\b/i;
const INCIDENT_PATTERN =
  /\b(outage|down|drop\w*|fail\w*|error|timeout|lag|latency|alert|crash|unresponsive|static|lock\w*|offline|breach|incident)\b/i;

const ANOMALY_THRESHOLDS: Record<
  AnomalySensitivity,
  {zMin: number; spikeRatio: number; dipRatio: number; jumpPct: number; jumpZMin: number}
> = {
  sensitive: {zMin: 0.85, spikeRatio: 1.1, dipRatio: 0.88, jumpPct: 20, jumpZMin: 0.55},
  standard: {zMin: 1.1, spikeRatio: 1.15, dipRatio: 0.84, jumpPct: 28, jumpZMin: 0.75},
  strict: {zMin: 1.45, spikeRatio: 1.25, dipRatio: 0.75, jumpPct: 35, jumpZMin: 1.0},
};

export function detectPeriodAnomalies(
  buckets: PeriodBucket[],
  sensitivity: AnomalySensitivity = 'standard'
): VolumeAnomaly[] {
  if (buckets.length < 4) return [];

  const counts = buckets.map((b) => b.createdCount);
  const rawAvg = mean(counts);
  if (rawAvg <= 0) return [];

  const thresholds = ANOMALY_THRESHOLDS[sensitivity];

  // Exclude an incomplete trailing period (< 45% of baseline) from baseline & dip false-positives
  const hasPartialTail =
    buckets.length >= 5 && buckets[buckets.length - 1].createdCount < rawAvg * 0.45;
  const fullBuckets = hasPartialTail ? buckets.slice(0, -1) : buckets;
  const fullCounts = fullBuckets.map((b) => b.createdCount);

  const baselineAvg = mean(fullCounts);
  const variance = mean(fullCounts.map((c) => (c - baselineAvg) ** 2));
  const stdDev = Math.max(1.5, Math.sqrt(variance));

  // Dataset-wide baselines for symmetric rate-lift attribution
  const allTickets = fullBuckets.flatMap((b) => b.tickets);
  const totalAll = Math.max(1, allTickets.length);
  const baseUrgentHighRate =
    allTickets.filter((t) => t.priority === 'Urgent' || t.priority === 'High').length / totalAll;
  const baseChangeRate =
    allTickets.filter((t) => t.type === 'Change' || t.type === 'Service Request').length / totalAll;
  const baseIncidentRate =
    allTickets.filter((t) => t.type === 'Incident' || t.type === 'Problem').length / totalAll;
  const baseSlaCompliancePct = mean(fullBuckets.map((b) => b.slaCompliancePct));

  const candidates: VolumeAnomaly[] = [];

  fullBuckets.forEach((b, idx) => {
    const zScore = (b.createdCount - baselineAvg) / stdDev;
    const deviationPct = Number((((b.createdCount - baselineAvg) / baselineAvg) * 100).toFixed(0));
    const prev = idx > 0 ? fullBuckets[idx - 1] : null;
    const prevJumpPct =
      prev && prev.createdCount > 0
        ? ((b.createdCount - prev.createdCount) / prev.createdCount) * 100
        : 0;

    const isSpike =
      (zScore >= thresholds.zMin && b.createdCount >= baselineAvg * thresholds.spikeRatio) ||
      (prevJumpPct >= thresholds.jumpPct && zScore >= thresholds.jumpZMin);
    const isDip = zScore <= -thresholds.zMin && b.createdCount <= baselineAvg * thresholds.dipRatio;

    if (!isSpike && !isDip) return;

    const direction = isSpike ? 'spike' : 'dip';
    const bTotal = Math.max(1, b.tickets.length);

    const highUrgentCount = b.tickets.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    ).length;
    const explicitChangeCount = b.tickets.filter((t) => t.type === 'Change').length;
    const changeAndRequestCount = b.tickets.filter(
      (t) => t.type === 'Change' || t.type === 'Service Request'
    ).length;
    const incidentTickets = b.tickets.filter(
      (t) => t.type === 'Incident' || t.type === 'Problem'
    );
    const problemCount = b.tickets.filter((t) => t.type === 'Problem').length;

    let changeKeywordHits = 0;
    let incidentKeywordHits = 0;
    for (const t of b.tickets) {
      const text = `${t.subject} ${t.category}`;
      if (CHANGE_PATTERN.test(text)) changeKeywordHits++;
      if (INCIDENT_PATTERN.test(text)) incidentKeywordHits++;
    }

    const urgentHighLiftPct = (highUrgentCount / bTotal - baseUrgentHighRate) * 100;
    const incidentShareLiftPct = (incidentTickets.length / bTotal - baseIncidentRate) * 100;
    const changeShareLiftPct = (changeAndRequestCount / bTotal - baseChangeRate) * 100;
    const slaDropPct = Math.max(0, baseSlaCompliancePct - b.slaCompliancePct);
    const incidentKeywordPct = (incidentKeywordHits / bTotal) * 100;
    const changeKeywordPct = (changeKeywordHits / bTotal) * 100;
    const explicitChangePct = (explicitChangeCount / bTotal) * 100;

    const topCats = buildCategoryBreakdowns(b.tickets);
    const topCategory = topCats[0]?.category || 'General IT';

    // Scale-invariant scoring comparing percentage lifts & keyword densities against dataset baselines
    const incidentScore =
      Math.max(0, urgentHighLiftPct) * 1.8 +
      Math.max(0, incidentShareLiftPct) * 1.3 +
      slaDropPct * 1.25 +
      (b.slaCompliancePct < 75 ? (75 - b.slaCompliancePct) * 0.45 : 0) +
      incidentKeywordPct * 0.8 +
      (problemCount / bTotal) * 45;

    const changeScore =
      explicitChangePct * 2.5 +
      Math.max(0, changeShareLiftPct) * 1.9 +
      changeKeywordPct * 1.05 +
      (changeAndRequestCount / bTotal >= 0.6 ? 12 : 0) +
      (direction === 'dip' && b.slaCompliancePct >= baseSlaCompliancePct - 2 && urgentHighLiftPct <= 2
        ? 14
        : 0);

    const cause =
      (explicitChangeCount >= 2 && explicitChangeCount / bTotal >= 0.12) || changeScore > incidentScore
        ? 'planned_change'
        : 'high_impact_incident';

    const causeLabel =
      cause === 'planned_change' ? 'Planned Change' : 'High-Impact Incident';
    const signPrefix = deviationPct >= 0 ? `+${deviationPct}%` : `${deviationPct}%`;
    const shortTag = `${signPrefix} · ${cause === 'planned_change' ? 'Change' : 'Incident'}`;

    let contextSummary = '';
    if (direction === 'spike') {
      if (cause === 'planned_change') {
        contextSummary = `${b.createdCount} tickets (${signPrefix} vs avg ${Math.round(
          baselineAvg
        )}): driven by ${changeAndRequestCount} Change/Service Requests led by ${topCategory}.`;
      } else {
        contextSummary = `${b.createdCount} tickets (${signPrefix} vs avg ${Math.round(
          baselineAvg
        )}): ${highUrgentCount} Urgent/High tickets & ${b.slaBreachedCount} SLA breaches (${b.slaCompliancePct}% SLA) in ${topCategory}.`;
      }
    } else {
      if (cause === 'planned_change') {
        contextSummary = `${b.createdCount} tickets (${signPrefix} vs avg ${Math.round(
          baselineAvg
        )}): change-freeze / post-rollout dip (${changeAndRequestCount} Change/Service Requests, ${b.slaCompliancePct}% SLA).`;
      } else {
        contextSummary = `${b.createdCount} tickets (${signPrefix} vs avg ${Math.round(
          baselineAvg
        )}): quiet incident window (${highUrgentCount} Urgent/High tickets, ${b.slaCompliancePct}% SLA).`;
      }
    }

    candidates.push({
      periodKey: b.key,
      periodLabel: b.label,
      direction,
      cause,
      causeLabel,
      count: b.createdCount,
      baselineAvg: Number(baselineAvg.toFixed(1)),
      deviationPct,
      zScore: Number(zScore.toFixed(2)),
      shortTag,
      contextSummary,
      topCategory,
      highUrgentCount,
      changeAndRequestCount,
      slaCompliancePct: b.slaCompliancePct,
    });
  });

  // Keep up to 4 most statistically prominent anomalies, preserving chronological order
  return candidates
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore))
    .slice(0, 4)
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey));
}

export function buildTopInsights(
  tickets: TicketRecord[],
  buckets: PeriodBucket[],
  granularity: Granularity,
  sensitivity: AnomalySensitivity = 'standard',
  visibleBucketsOverride?: PeriodBucket[]
): TopInsightAnnotation[] {
  if (tickets.length === 0 || buckets.length === 0) return [];

  const insights: TopInsightAnnotation[] = [];
  const counts = buckets.map((b) => b.createdCount);
  const rawAvg = mean(counts);
  const hasPartialTail =
    buckets.length >= 5 && buckets[buckets.length - 1].createdCount < rawAvg * 0.45;
  const fullBuckets = hasPartialTail ? buckets.slice(0, -1) : buckets;
  const visibleBuckets =
    visibleBucketsOverride ?? (granularity === 'week' ? buckets.slice(-16) : buckets);
  const visibleKeys = new Set(visibleBuckets.map((b) => b.key));

  // 1. Department-level sudden volume spike detection across full periods (highlighted within visible chart window)
  if (fullBuckets.length >= 3) {
    const deptSet = Array.from(new Set(tickets.map((t) => t.group)));
    let bestDeptSpike: {
      dept: string;
      period: PeriodBucket;
      count: number;
      baselineAvg: number;
      pctLift: number;
      zScore: number;
      topCategory: string;
      urgentHighCount: number;
      breachedCount: number;
    } | null = null;

    for (const dept of deptSet) {
      const deptTicketsAll = tickets.filter((t) => t.group === dept);
      if (deptTicketsAll.length < 6) continue;

      const series = fullBuckets.map((b) => ({
        bucket: b,
        deptTickets: b.tickets.filter((t) => t.group === dept),
      }));
      const deptCounts = series.map((s) => s.deptTickets.length);
      const deptAvg = mean(deptCounts);
      if (deptAvg <= 0) continue;

      const variance = mean(deptCounts.map((c) => (c - deptAvg) ** 2));
      const deptStd = Math.max(1, Math.sqrt(variance));

      for (let idx = 0; idx < series.length; idx++) {
        const s = series[idx];
        if (!visibleKeys.has(s.bucket.key)) continue;
        const count = s.deptTickets.length;
        const zScore = (count - deptAvg) / deptStd;
        const pctLift = ((count - deptAvg) / deptAvg) * 100;
        const prevCount = idx > 0 ? series[idx - 1].deptTickets.length : count;
        const prevJumpPct = prevCount > 0 ? ((count - prevCount) / prevCount) * 100 : 0;

        const qualifies =
          count - deptAvg >= 2 &&
          ((zScore >= 1.05 && pctLift >= 25) || (prevJumpPct >= 40 && zScore >= 0.8));

        if (!qualifies) continue;

        // Score favors sharper statistical spikes and more recent periods
        const recencyBonus = ((idx + 1) / series.length) * 0.35;
        const score = zScore + recencyBonus;
        const bestScore = bestDeptSpike
          ? bestDeptSpike.zScore +
            ((fullBuckets.findIndex((fb) => fb.key === bestDeptSpike!.period.key) + 1) /
              series.length) *
              0.35
          : -1;

        if (score > bestScore) {
          const topCats = buildCategoryBreakdowns(s.deptTickets);
          bestDeptSpike = {
            dept,
            period: s.bucket,
            count,
            baselineAvg: deptAvg,
            pctLift,
            zScore,
            topCategory: topCats[0]?.category || 'General Support',
            urgentHighCount: s.deptTickets.filter(
              (t) => t.priority === 'Urgent' || t.priority === 'High'
            ).length,
            breachedCount: s.deptTickets.filter((t) => t.slaBreached).length,
          };
        }
      }
    }

    if (bestDeptSpike) {
      const sp = bestDeptSpike;
      const pctRounded = Math.round(sp.pctLift);
      insights.push({
        id: `dept-spike-${sp.dept}-${sp.period.key}`,
        kind: 'department_spike',
        categoryLabel: 'Group Spike',
        severity: sp.zScore >= 1.6 || pctRounded >= 50 ? 'critical' : 'warning',
        title: `${sp.dept} volume spiked +${pctRounded}% in ${sp.period.label}`,
        annotation: `${sp.count} tickets vs. ${sp.baselineAvg.toFixed(1)}/${granularity} average — concentrated in ${sp.topCategory} (${sp.urgentHighCount} Urgent/High, ${sp.breachedCount} SLA breaches).`,
        metricLabel: `+${pctRounded}% (${sp.count})`,
        periodKey: sp.period.key,
        periodLabel: sp.period.label,
        filterPatch: {
          group: sp.dept,
          periodKey: sp.period.key,
        },
      });
    }
  }

  // 2. Overall period anomaly / inflection point annotation
  const anomalies = detectPeriodAnomalies(visibleBuckets, sensitivity);
  if (anomalies.length > 0) {
    const primaryAnomaly = [...anomalies].sort(
      (a, b) => Math.abs(b.zScore) - Math.abs(a.zScore)
    )[0];
    insights.push({
      id: `volume-anomaly-${primaryAnomaly.periodKey}`,
      kind: 'volume_anomaly',
      categoryLabel:
        primaryAnomaly.cause === 'planned_change' ? 'Change Trend' : 'Volume Anomaly',
      severity:
        primaryAnomaly.direction === 'spike' && primaryAnomaly.cause === 'high_impact_incident'
          ? 'critical'
          : primaryAnomaly.direction === 'spike'
            ? 'warning'
            : 'info',
      title: `${primaryAnomaly.periodLabel}: ${
        primaryAnomaly.direction === 'spike' ? 'Volume spike' : 'Volume dip'
      } (${primaryAnomaly.causeLabel})`,
      annotation: primaryAnomaly.contextSummary,
      metricLabel: `${primaryAnomaly.deviationPct >= 0 ? '+' : ''}${primaryAnomaly.deviationPct}% vs avg`,
      periodKey: primaryAnomaly.periodKey,
      periodLabel: primaryAnomaly.periodLabel,
      filterPatch: {
        periodKey: primaryAnomaly.periodKey,
      },
    });
  } else if (fullBuckets.length >= 2) {
    const curr = fullBuckets[fullBuckets.length - 1];
    const prev = fullBuckets[fullBuckets.length - 2];
    const shiftPct =
      prev.createdCount > 0
        ? Math.round(((curr.createdCount - prev.createdCount) / prev.createdCount) * 100)
        : 0;
    insights.push({
      id: `volume-shift-${curr.key}`,
      kind: 'volume_anomaly',
      categoryLabel: 'Intake Trend',
      severity: shiftPct >= 15 ? 'warning' : shiftPct <= -10 ? 'positive' : 'info',
      title: `${curr.label} ticket volume ${
        shiftPct >= 0 ? `rose +${shiftPct}%` : `eased ${shiftPct}%`
      } vs. ${prev.label}`,
      annotation: `${curr.createdCount} tickets created and ${curr.resolvedCount} resolved (${curr.slaCompliancePct}% SLA compliance).`,
      metricLabel: `${curr.createdCount} tickets`,
      periodKey: curr.key,
      periodLabel: curr.label,
      filterPatch: {
        periodKey: curr.key,
      },
    });
  }

  // 3. Department SLA pressure or leading SLA benchmark
  const deptSlaRows = Array.from(new Set(tickets.map((t) => t.group)))
    .map((dept) => {
      const list = tickets.filter((t) => t.group === dept);
      const breached = list.filter((t) => t.slaBreached).length;
      const slaPct = list.length > 0 ? Number((((list.length - breached) / list.length) * 100).toFixed(1)) : 100;
      return {dept, count: list.length, breached, slaPct};
    })
    .filter((r) => r.count >= 5);

  const strainedDept = [...deptSlaRows].sort((a, b) => a.slaPct - b.slaPct)[0];
  if (strainedDept && (strainedDept.slaPct < 92 || strainedDept.breached >= 3)) {
    insights.push({
      id: `dept-sla-${strainedDept.dept}`,
      kind: 'department_sla',
      categoryLabel: 'Group SLA',
      severity: strainedDept.slaPct < 84 ? 'critical' : 'warning',
      title: `${strainedDept.dept} SLA compliance at ${strainedDept.slaPct}%`,
      annotation: `${strainedDept.breached} of ${strainedDept.count} tickets missed target SLA — highest breach exposure across teams.`,
      metricLabel: `${strainedDept.breached} breaches`,
      filterPatch: {
        group: strainedDept.dept,
        slaOnly: 'breached',
      },
    });
  } else if (deptSlaRows.length > 0) {
    const topDept = [...deptSlaRows].sort((a, b) => b.slaPct - a.slaPct || b.count - a.count)[0];
    insights.push({
      id: `dept-top-${topDept.dept}`,
      kind: 'department_sla',
      categoryLabel: 'SLA Benchmark',
      severity: 'positive',
      title: `${topDept.dept} leading SLA performance at ${topDept.slaPct}%`,
      annotation: `${topDept.count} tickets handled with only ${topDept.breached} SLA misses across the selected scope.`,
      metricLabel: `${topDept.slaPct}% SLA`,
      filterPatch: {
        group: topDept.dept,
      },
    });
  }

  // 4. Category acceleration trend (recent window vs earlier periods)
  if (fullBuckets.length >= 4) {
    const splitIdx = Math.max(1, fullBuckets.length - Math.min(3, Math.floor(fullBuckets.length / 3)));
    const earlierTickets = fullBuckets.slice(0, splitIdx).flatMap((b) => b.tickets);
    const recentTickets = fullBuckets.slice(splitIdx).flatMap((b) => b.tickets);
    const earlierPeriods = Math.max(1, splitIdx);
    const recentPeriods = Math.max(1, fullBuckets.length - splitIdx);

    const allCats = Array.from(new Set(tickets.map((t) => t.category)));
    let topCatShift: {category: string; pctChange: number; recentRate: number; total: number} | null =
      null;

    for (const cat of allCats) {
      const eCount = earlierTickets.filter((t) => t.category === cat).length;
      const rCount = recentTickets.filter((t) => t.category === cat).length;
      if (eCount + rCount < 6 || eCount === 0) continue;

      const eRate = eCount / earlierPeriods;
      const rRate = rCount / recentPeriods;
      const pctChange = ((rRate - eRate) / eRate) * 100;
      if (pctChange >= 20 && (!topCatShift || pctChange > topCatShift.pctChange)) {
        topCatShift = {category: cat, pctChange, recentRate: rRate, total: eCount + rCount};
      }
    }

    if (topCatShift) {
      const pctRounded = Math.round(topCatShift.pctChange);
      insights.push({
        id: `cat-trend-${topCatShift.category}`,
        kind: 'category_trend',
        categoryLabel: 'Category Trend',
        severity: pctRounded >= 40 ? 'warning' : 'info',
        title: `${topCatShift.category} demand up +${pctRounded}% recently`,
        annotation: `Averaging ${topCatShift.recentRate.toFixed(1)} tickets/${granularity} in recent intervals (${topCatShift.total} total in scope).`,
        metricLabel: `+${pctRounded}% pace`,
        filterPatch: {
          category: topCatShift.category,
        },
      });
    }
  }

  return insights.slice(0, 4);
}

export type TicketAgingBucketKey = '0_24h' | '24_48h' | '48h_7d' | 'over_7d';

export interface TicketAgingHeatmapCell {
  count: number;
  breachedCount: number;
  urgentHighCount: number;
}

export interface TicketAgingHeatmapRow {
  group: string;
  totalOpen: number;
  breachedOpen: number;
  over48hCount: number;
  avgAgeHours: number;
  oldestAgeHours: number;
  buckets: Record<TicketAgingBucketKey, TicketAgingHeatmapCell>;
}

export interface TicketAgingHeatmapResult {
  rows: TicketAgingHeatmapRow[];
  columnTotals: Record<TicketAgingBucketKey, number>;
  totalOpen: number;
  totalOver48h: number;
  maxCellCount: number;
}

export function buildTicketAgingHeatmap(
  tickets: TicketRecord[],
  referenceNowMs = Date.now()
): TicketAgingHeatmapResult {
  const emptyCell = (): TicketAgingHeatmapCell => ({
    count: 0,
    breachedCount: 0,
    urgentHighCount: 0,
  });

  const deptMap = new Map<
    string,
    {
      totalOpen: number;
      breachedOpen: number;
      over48hCount: number;
      ageHoursSum: number;
      oldestAgeHours: number;
      buckets: Record<TicketAgingBucketKey, TicketAgingHeatmapCell>;
    }
  >();

  const columnTotals: Record<TicketAgingBucketKey, number> = {
    '0_24h': 0,
    '24_48h': 0,
    '48h_7d': 0,
    over_7d: 0,
  };

  let totalOpen = 0;
  let totalOver48h = 0;

  for (const t of tickets) {
    if (!isTicketActiveStatus(t.status)) continue;

    const dept = t.group || 'Unassigned';
    const createdMs = new Date(t.createdAt).getTime();
    const ageHours = Number.isNaN(createdMs)
      ? 0
      : Math.max(0, (referenceNowMs - createdMs) / 3600_000);

    let bucketKey: TicketAgingBucketKey;
    if (ageHours <= 24) bucketKey = '0_24h';
    else if (ageHours <= 48) bucketKey = '24_48h';
    else if (ageHours <= 7 * 24) bucketKey = '48h_7d';
    else bucketKey = 'over_7d';

    let entry = deptMap.get(dept);
    if (!entry) {
      entry = {
        totalOpen: 0,
        breachedOpen: 0,
        over48hCount: 0,
        ageHoursSum: 0,
        oldestAgeHours: 0,
        buckets: {
          '0_24h': emptyCell(),
          '24_48h': emptyCell(),
          '48h_7d': emptyCell(),
          over_7d: emptyCell(),
        },
      };
      deptMap.set(dept, entry);
    }

    entry.totalOpen += 1;
    entry.ageHoursSum += ageHours;
    if (ageHours > entry.oldestAgeHours) entry.oldestAgeHours = ageHours;
    if (t.slaBreached) entry.breachedOpen += 1;
    if (ageHours > 48) {
      entry.over48hCount += 1;
      totalOver48h += 1;
    }

    const cell = entry.buckets[bucketKey];
    cell.count += 1;
    if (t.slaBreached) cell.breachedCount += 1;
    if (t.priority === 'Urgent' || t.priority === 'High') cell.urgentHighCount += 1;

    columnTotals[bucketKey] += 1;
    totalOpen += 1;
  }

  let maxCellCount = 1;
  const rows: TicketAgingHeatmapRow[] = Array.from(deptMap.entries())
    .map(([group, entry]) => {
      for (const k of ['0_24h', '24_48h', '48h_7d', 'over_7d'] as TicketAgingBucketKey[]) {
        if (entry.buckets[k].count > maxCellCount) {
          maxCellCount = entry.buckets[k].count;
        }
      }
      return {
        group,
        totalOpen: entry.totalOpen,
        breachedOpen: entry.breachedOpen,
        over48hCount: entry.over48hCount,
        avgAgeHours: entry.totalOpen > 0 ? Number((entry.ageHoursSum / entry.totalOpen).toFixed(1)) : 0,
        oldestAgeHours: Number(entry.oldestAgeHours.toFixed(1)),
        buckets: entry.buckets,
      };
    })
    .sort((a, b) => b.over48hCount - a.over48hCount || b.totalOpen - a.totalOpen);

  return {
    rows,
    columnTotals,
    totalOpen,
    totalOver48h,
    maxCellCount,
  };
}

export interface SlaBreachPoint {
  key: string;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  totalTickets: number;
  breachedCount: number;
  urgentHighBreaches: number;
  mediumLowBreaches: number;
  breachRatePct: number;
  slaCompliancePct: number;
  medianFirstResponseMinutes: number;
  periodKey: string;
}

function toLocalDateKey(isoStr: string): string | null {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function summarizeSlaTickets(tickets: TicketRecord[]): {
  totalTickets: number;
  breachedCount: number;
  urgentHighBreaches: number;
  mediumLowBreaches: number;
  breachRatePct: number;
  slaCompliancePct: number;
  medianFirstResponseMinutes: number;
} {
  const totalTickets = tickets.length;
  let breachedCount = 0;
  let urgentHighBreaches = 0;
  let mediumLowBreaches = 0;
  const frMinutes: number[] = [];

  for (const t of tickets) {
    if (t.firstResponseHours !== null && Number.isFinite(t.firstResponseHours)) {
      frMinutes.push(t.firstResponseHours * 60);
    }
    if (t.slaBreached) {
      breachedCount += 1;
      if (t.priority === 'Urgent' || t.priority === 'High') {
        urgentHighBreaches += 1;
      } else {
        mediumLowBreaches += 1;
      }
    }
  }

  const breachRatePct =
    totalTickets > 0 ? Number(((breachedCount / totalTickets) * 100).toFixed(1)) : 0;
  const slaCompliancePct =
    totalTickets > 0
      ? Number((((totalTickets - breachedCount) / totalTickets) * 100).toFixed(1))
      : 100;

  return {
    totalTickets,
    breachedCount,
    urgentHighBreaches,
    mediumLowBreaches,
    breachRatePct,
    slaCompliancePct,
    medianFirstResponseMinutes: Math.round(percentile(frMinutes, 0.5)),
  };
}

export function buildSlaBreachPointsForPeriod(
  bucket: PeriodBucket | null,
  granularity: Granularity
): SlaBreachPoint[] {
  if (!bucket) return [];

  if (granularity === 'quarter') {
    const weekMap = new Map<
      string,
      {key: string; label: string; startDate: string; endDate: string; tickets: TicketRecord[]}
    >();

    const startMs = Date.parse(`${bucket.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${bucket.endDate}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
      for (let ts = startMs; ts <= endMs; ts += 86400_000) {
        const dt = new Date(ts);
        const info = getIsoWeekInfo(
          new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())
        );
        if (!weekMap.has(info.key)) {
          weekMap.set(info.key, {...info, tickets: []});
        }
      }
    }

    for (const t of bucket.tickets) {
      const d = new Date(t.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const info = getIsoWeekInfo(d);
      const existing = weekMap.get(info.key);
      if (existing) {
        existing.tickets.push(t);
      } else {
        weekMap.set(info.key, {...info, tickets: [t]});
      }
    }

    return Array.from(weekMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((entry) => ({
        key: entry.key,
        label: entry.label,
        shortLabel: entry.key.slice(5),
        rangeLabel: `${entry.startDate} to ${entry.endDate}`,
        periodKey: bucket.key,
        ...summarizeSlaTickets(entry.tickets),
      }));
  }

  // Daily intervals for 'week' (7 days) or 'month' (28-31 days)
  const startMs = Date.parse(`${bucket.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${bucket.endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [];
  }

  const byDay = new Map<string, TicketRecord[]>();
  for (const t of bucket.tickets) {
    const dk = toLocalDateKey(t.createdAt);
    if (!dk) continue;
    const list = byDay.get(dk);
    if (list) list.push(t);
    else byDay.set(dk, [t]);
  }

  const points: SlaBreachPoint[] = [];
  for (let ts = startMs; ts <= endMs; ts += 86400_000) {
    const dt = new Date(ts);
    const dk = dt.toISOString().slice(0, 10);
    const dayTickets = byDay.get(dk) ?? [];
    const weekday = dt.toLocaleString('en-US', {weekday: 'short', timeZone: 'UTC'});
    const monthDay = dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    points.push({
      key: dk,
      label: `${weekday}, ${monthDay}`,
      shortLabel: granularity === 'week' ? weekday : String(dt.getUTCDate()),
      rangeLabel: dk,
      periodKey: bucket.key,
      ...summarizeSlaTickets(dayTickets),
    });
  }

  return points;
}

export function buildSlaBreachSeriesFromBuckets(buckets: PeriodBucket[]): SlaBreachPoint[] {
  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    shortLabel: b.key.includes('-W') ? b.key.slice(5) : b.label,
    rangeLabel: `${b.startDate} to ${b.endDate}`,
    periodKey: b.key,
    ...summarizeSlaTickets(b.tickets),
  }));
}

export interface MetricTrendDriver {
  text: string;
  direction: 'upward' | 'downward' | 'steady';
  tone: 'alert' | 'positive' | 'neutral';
}

export interface SummaryTrendDrivers {
  intake: MetricTrendDriver;
  resolved: MetricTrendDriver;
  activeOpen: MetricTrendDriver;
  avgResolutionHours: MetricTrendDriver;
  medianResolutionHours: MetricTrendDriver;
  slaCompliancePct: MetricTrendDriver;
  slaBreached: MetricTrendDriver;
  firstResponseMin: MetricTrendDriver;
  urgentHigh: MetricTrendDriver;
  reopenedRatePct: MetricTrendDriver;
  topSourceCount: MetricTrendDriver;
  agingOver48h: MetricTrendDriver;
}

function detectSparklineDirection(
  points: DailySparklinePoint[],
  options?: {minDelta?: number; pctThreshold?: number}
): 'upward' | 'downward' | 'steady' {
  if (points.length < 4) return 'steady';
  const minDelta = options?.minDelta ?? 0.4;
  const pctThreshold = options?.pctThreshold ?? 14;
  const split = Math.floor(points.length / 2);
  const early = mean(points.slice(0, split).map((p) => p.value));
  const recent = mean(points.slice(split).map((p) => p.value));
  const diff = recent - early;

  if (Math.abs(diff) < minDelta) return 'steady';
  if (early === 0) {
    return diff >= minDelta ? 'upward' : 'steady';
  }
  const pct = (diff / Math.abs(early)) * 100;
  if (pct >= pctThreshold) return 'upward';
  if (pct <= -pctThreshold) return 'downward';
  return 'steady';
}

function topFacetByLiftOrCount(
  recentTickets: TicketRecord[],
  baselineTickets: TicketRecord[],
  accessor: (t: TicketRecord) => string
): {label: string; count: number; sharePct: number; lift: number} | null {
  if (recentTickets.length === 0) return null;
  const recentMap = new Map<string, number>();
  for (const t of recentTickets) {
    const k = accessor(t) || 'General';
    recentMap.set(k, (recentMap.get(k) || 0) + 1);
  }

  const baseMap = new Map<string, number>();
  for (const t of baselineTickets) {
    const k = accessor(t) || 'General';
    baseMap.set(k, (baseMap.get(k) || 0) + 1);
  }

  const recentTotal = recentTickets.length;
  const baseTotal = baselineTickets.length;

  const entries = Array.from(recentMap.entries()).map(([label, count]) => {
    const sharePct = Math.round((count / recentTotal) * 100);
    const recentShare = count / recentTotal;
    const baseCount = baseMap.get(label) || 0;
    const baseShare = baseTotal > 0 ? baseCount / baseTotal : 0;
    const lift = baseTotal > 0 ? (recentShare - baseShare) * 100 + count * 0.5 : count;
    return {label, count, sharePct, lift};
  });

  entries.sort((a, b) => b.lift - a.lift || b.count - a.count);
  return entries[0] ?? null;
}

function topDroppedFacet(
  recentTickets: TicketRecord[],
  baselineTickets: TicketRecord[],
  accessor: (t: TicketRecord) => string
): string | null {
  if (baselineTickets.length === 0) return null;
  const recentMap = new Map<string, number>();
  for (const t of recentTickets) {
    const k = accessor(t) || 'General';
    recentMap.set(k, (recentMap.get(k) || 0) + 1);
  }
  const baseMap = new Map<string, number>();
  for (const t of baselineTickets) {
    const k = accessor(t) || 'General';
    baseMap.set(k, (baseMap.get(k) || 0) + 1);
  }

  let best: {label: string; drop: number} | null = null;
  for (const [label, baseCount] of baseMap.entries()) {
    const drop = baseCount - (recentMap.get(label) || 0);
    if (drop > 0 && (!best || drop > best.drop)) {
      best = {label, drop};
    }
  }
  return best?.label ?? null;
}

export function buildSummaryTrendDrivers(
  scopeTickets: TicketRecord[],
  trends: Daily7DayTrends,
  previousTickets: TicketRecord[] | null = null,
  primarySourceName?: string
): SummaryTrendDrivers {
  const neutral = (text: string): MetricTrendDriver => ({
    text,
    direction: 'steady',
    tone: 'neutral',
  });

  if (scopeTickets.length === 0) {
    const emptyMsg = neutral('No ticket activity in scope');
    return {
      intake: emptyMsg,
      resolved: emptyMsg,
      activeOpen: emptyMsg,
      avgResolutionHours: emptyMsg,
      medianResolutionHours: emptyMsg,
      slaCompliancePct: emptyMsg,
      slaBreached: emptyMsg,
      firstResponseMin: emptyMsg,
      urgentHigh: emptyMsg,
      reopenedRatePct: emptyMsg,
      topSourceCount: emptyMsg,
      agingOver48h: emptyMsg,
    };
  }

  // Partition 7-day window tickets into recent half (last 3 days) and earlier half (first 4 days)
  const dayKeys = trends.intake.map((p) => p.key);
  const recentDaySet = new Set(dayKeys.slice(-3));
  const earlyDaySet = new Set(dayKeys.slice(0, Math.max(1, dayKeys.length - 3)));

  const recent7dTickets: TicketRecord[] = [];
  const early7dTickets: TicketRecord[] = [];
  for (const t of scopeTickets) {
    const d = new Date(t.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const dk = toDayKeyFromDate(d);
    if (recentDaySet.has(dk)) recent7dTickets.push(t);
    else if (earlyDaySet.has(dk)) early7dTickets.push(t);
  }

  const activeSample = recent7dTickets.length >= 2 ? recent7dTickets : scopeTickets;
  const baselineSample =
    early7dTickets.length >= 2 ? early7dTickets : (previousTickets ?? []);

  // 1. Intake / Volume driver
  let intakeDir = detectSparklineDirection(trends.intake, {minDelta: 0.7, pctThreshold: 14});
  if (
    intakeDir === 'steady' &&
    previousTickets &&
    previousTickets.length > 0 &&
    ((scopeTickets.length - previousTickets.length) / previousTickets.length) * 100 >= 15
  ) {
    intakeDir = 'upward';
  }
  const topIntakeCat = topFacetByLiftOrCount(activeSample, baselineSample, (t) => t.category);
  const topIntakeGroup = topFacetByLiftOrCount(activeSample, baselineSample, (t) => t.group);
  const intake: MetricTrendDriver =
    intakeDir === 'upward'
      ? {
          text: topIntakeCat
            ? `High volume of ${topIntakeCat.label} Category tickets`
            : `Elevated intake across ${topIntakeGroup?.label ?? 'Service Desk'}`,
          direction: 'upward',
          tone: 'alert',
        }
      : intakeDir === 'downward'
        ? {
            text: `Lower ${topDroppedFacet(activeSample, baselineSample, (t) => t.category) ?? topIntakeCat?.label ?? 'ticket'} Category volume`,
            direction: 'downward',
            tone: 'positive',
          }
        : neutral(
            topIntakeCat
              ? `Led by ${topIntakeCat.label} Category (${topIntakeCat.sharePct}%)`
              : 'Balanced intake across categories'
          );

  // 2. Resolved driver
  const resolvedTickets = scopeTickets.filter((t) => isTicketClosedStatus(t.status));
  const resolvedDir = detectSparklineDirection(trends.resolved, {minDelta: 0.6, pctThreshold: 15});
  const topResolvedCat = topFacetByLiftOrCount(resolvedTickets, [], (t) => t.category);
  const resolved: MetricTrendDriver =
    resolvedDir === 'upward'
      ? {
          text: topResolvedCat
            ? `High closures in ${topResolvedCat.label} Category`
            : 'Closing pace accelerating across queues',
          direction: 'upward',
          tone: 'positive',
        }
      : resolvedDir === 'downward'
        ? {
            text: topResolvedCat
              ? `Fewer ${topResolvedCat.label} Category closures`
              : 'Resolution throughput tapering',
            direction: 'downward',
            tone: 'alert',
          }
        : neutral(
            topResolvedCat
              ? `Top closures: ${topResolvedCat.label} (${topResolvedCat.sharePct}%)`
              : 'No resolved tickets in scope'
          );

  // 3. Active Open / Backlog driver
  const openTickets = scopeTickets.filter((t) => isTicketActiveStatus(t.status));
  const openDir = detectSparklineDirection(trends.activeOpen, {minDelta: 0.8, pctThreshold: 12});
  const topOpenCat = topFacetByLiftOrCount(openTickets, [], (t) => t.category);
  const topOpenGroup = topFacetByLiftOrCount(openTickets, [], (t) => t.group);
  const activeOpen: MetricTrendDriver =
    openTickets.length === 0
      ? {text: 'No open backlog in scope', direction: 'steady', tone: 'positive'}
      : openDir === 'upward'
        ? {
            text: topOpenCat
              ? `Open ${topOpenCat.label} Category queue building`
              : `Backlog rising in ${topOpenGroup?.label ?? 'active'} Group`,
            direction: 'upward',
            tone: 'alert',
          }
        : openDir === 'downward'
          ? {
              text: topOpenGroup
                ? `${topOpenGroup.label} backlog clearing down`
                : 'Open backlog steadily clearing',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topOpenCat
                ? `Mostly ${topOpenCat.label} Category (${topOpenCat.sharePct}% open)`
                : 'Steady active queue distribution'
            );

  // 4. Resolution Time driver (Avg & Median)
  const resolvedWithHrs = resolvedTickets.filter(
    (t) => t.resolutionHours !== null && Number.isFinite(t.resolutionHours)
  );
  const avgResDir = detectSparklineDirection(trends.avgResolutionHours, {
    minDelta: 0.8,
    pctThreshold: 14,
  });
  const medResDir = detectSparklineDirection(trends.medianResolutionHours, {
    minDelta: 0.6,
    pctThreshold: 14,
  });
  const overallMedRes = percentile(
    resolvedWithHrs.map((t) => t.resolutionHours as number),
    0.5
  );
  const slowResolved = resolvedWithHrs.filter((t) => (t.resolutionHours as number) > overallMedRes);
  const fastResolved = resolvedWithHrs.filter(
    (t) => (t.resolutionHours as number) <= overallMedRes
  );
  const slowCat = topFacetByLiftOrCount(slowResolved, fastResolved, (t) => t.category);
  const fastCat = topFacetByLiftOrCount(fastResolved, [], (t) => t.category);

  const makeResDriver = (dir: 'upward' | 'downward' | 'steady'): MetricTrendDriver => {
    if (resolvedWithHrs.length === 0) return neutral('Awaiting resolved ticket durations');
    if (dir === 'upward') {
      return {
        text: slowCat
          ? `Longer ${slowCat.label} Category resolutions`
          : 'Higher-complexity ticket handle times',
        direction: 'upward',
        tone: 'alert',
      };
    }
    if (dir === 'downward') {
      return {
        text: fastCat
          ? `Faster ${fastCat.label} Category turnaround`
          : 'Faster turnaround across resolved queue',
        direction: 'downward',
        tone: 'positive',
      };
    }
    return neutral(
      slowCat
        ? `Slowest tail: ${slowCat.label} Category`
        : 'Consistent resolution pacing'
    );
  };

  // 5. SLA Compliance % & Breach Count drivers
  const breachedTickets = scopeTickets.filter((t) => t.slaBreached);
  const slaPctDir = detectSparklineDirection(trends.slaCompliancePct, {
    minDelta: 1.5,
    pctThreshold: 2,
  });
  const breachDir = detectSparklineDirection(trends.slaBreached, {
    minDelta: 0.4,
    pctThreshold: 18,
  });
  const topBreachCat = topFacetByLiftOrCount(breachedTickets, [], (t) => t.category);
  const topBreachGroup = topFacetByLiftOrCount(breachedTickets, [], (t) => t.group);
  const uhBreaches = breachedTickets.filter(
    (t) => t.priority === 'Urgent' || t.priority === 'High'
  ).length;

  const slaCompliancePct: MetricTrendDriver =
    breachedTickets.length === 0
      ? {text: '100% SLA adherence across all Groups', direction: 'steady', tone: 'positive'}
      : slaPctDir === 'downward' || breachDir === 'upward'
        ? {
            text: topBreachCat
              ? `Driven by ${topBreachCat.label} Category misses`
              : `SLA pressure in ${topBreachGroup?.label ?? 'Service Desk'}`,
            direction: 'downward',
            tone: 'alert',
          }
        : slaPctDir === 'upward'
          ? {
              text: topBreachGroup
                ? `Improving in ${topBreachGroup.label} Group`
                : 'Fewer SLA misses in recent days',
              direction: 'upward',
              tone: 'positive',
            }
          : neutral(
              topBreachCat
                ? `Primary misses: ${topBreachCat.label} (${topBreachCat.sharePct}%)`
                : 'Stable SLA performance'
            );

  const slaBreached: MetricTrendDriver =
    breachedTickets.length === 0
      ? {text: 'Zero SLA violations in scope', direction: 'steady', tone: 'positive'}
      : breachDir === 'upward'
        ? {
            text:
              uhBreaches >= Math.ceil(breachedTickets.length * 0.5)
                ? `Spike in Urgent/High ${topBreachCat?.label ?? ''} misses`.trim()
                : `High ${topBreachCat?.label ?? topBreachGroup?.label ?? 'SLA'} breach volume`,
            direction: 'upward',
            tone: 'alert',
          }
        : breachDir === 'downward'
          ? {
              text: topBreachGroup
                ? `Breaches easing in ${topBreachGroup.label}`
                : 'SLA violation rate declining',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topBreachCat
                ? `Led by ${topBreachCat.label} (${topBreachCat.count} misses)`
                : `${breachedTickets.length} total misses in scope`
            );

  // 6. First Response Speed driver
  const frTickets = scopeTickets.filter(
    (t) => t.firstResponseHours !== null && Number.isFinite(t.firstResponseHours)
  );
  const frDir = detectSparklineDirection(trends.firstResponseMin, {
    minDelta: 4,
    pctThreshold: 14,
  });
  const medFrHrs = percentile(
    frTickets.map((t) => t.firstResponseHours as number),
    0.5
  );
  const slowFrTickets = frTickets.filter((t) => (t.firstResponseHours as number) > medFrHrs);
  const slowFrSource = topFacetByLiftOrCount(slowFrTickets, [], (t) => t.source);
  const slowFrCat = topFacetByLiftOrCount(slowFrTickets, [], (t) => t.category);
  const topFrSource = topFacetByLiftOrCount(frTickets, [], (t) => t.source);

  const firstResponseMin: MetricTrendDriver =
    frTickets.length === 0
      ? neutral('Awaiting initial agent responses')
      : frDir === 'upward'
        ? {
            text: slowFrCat
              ? `Slower intake triage on ${slowFrCat.label} tickets`
              : `Delayed response on ${slowFrSource?.label ?? 'Portal'} channel`,
            direction: 'upward',
            tone: 'alert',
          }
        : frDir === 'downward'
          ? {
              text: topFrSource
                ? `Faster triage on ${topFrSource.label} requests`
                : 'Initial agent response accelerating',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topFrSource
                ? `Mostly ${topFrSource.label} intake (${topFrSource.sharePct}%)`
                : 'Consistent initial response pace'
            );

  // 7. Urgent & High Severity driver
  const uhTickets = scopeTickets.filter((t) => t.priority === 'Urgent' || t.priority === 'High');
  const uhDir = detectSparklineDirection(trends.urgentHigh, {minDelta: 0.4, pctThreshold: 15});
  const topUhCat = topFacetByLiftOrCount(uhTickets, [], (t) => t.category);
  const urgentHigh: MetricTrendDriver =
    uhTickets.length === 0
      ? {text: 'No Urgent or High priority tickets', direction: 'steady', tone: 'positive'}
      : uhDir === 'upward'
        ? {
            text: topUhCat
              ? `High volume of Urgent/High ${topUhCat.label} tickets`
              : 'Rising high-severity Incident volume',
            direction: 'upward',
            tone: 'alert',
          }
        : uhDir === 'downward'
          ? {
              text: topUhCat
                ? `${topUhCat.label} high-priority volume easing`
                : 'High-severity escalations declining',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topUhCat
                ? `Mostly ${topUhCat.label} Category (${topUhCat.sharePct}%)`
                : 'Steady high-priority share'
            );

  // 8. Reopened Ticket Rate driver
  const reopenedTickets = scopeTickets.filter((t) => t.reopenedCount > 0);
  const reopenDir = detectSparklineDirection(trends.reopenedRatePct, {
    minDelta: 1,
    pctThreshold: 15,
  });
  const topReopenCat = topFacetByLiftOrCount(reopenedTickets, [], (t) => t.category);
  const reopenedRatePct: MetricTrendDriver =
    reopenedTickets.length === 0
      ? {text: 'Zero reopened tickets in scope', direction: 'steady', tone: 'positive'}
      : reopenDir === 'upward'
        ? {
            text: topReopenCat
              ? `Reopens concentrated in ${topReopenCat.label}`
              : 'Follow-up reopens trending upward',
            direction: 'upward',
            tone: 'alert',
          }
        : reopenDir === 'downward'
          ? {
              text: 'First-contact resolution improving',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topReopenCat
                ? `Top reopens: ${topReopenCat.label} (${topReopenCat.sharePct}%)`
                : 'Low post-closure reopen activity'
            );

  // 9. Primary Intake Channel driver
  const srcName = primarySourceName ?? topFacetByLiftOrCount(scopeTickets, [], (t) => t.source)?.label ?? 'Portal';
  const srcTickets = scopeTickets.filter((t) => t.source === srcName);
  const srcDir = detectSparklineDirection(trends.topSourceCount, {minDelta: 0.5, pctThreshold: 14});
  const topSrcCat = topFacetByLiftOrCount(srcTickets, [], (t) => t.category);
  const topSourceCount: MetricTrendDriver =
    srcDir === 'upward'
      ? {
          text: topSrcCat
            ? `High ${srcName} surge in ${topSrcCat.label} tickets`
            : `Rising ${srcName} submission volume`,
          direction: 'upward',
          tone: 'alert',
        }
      : srcDir === 'downward'
        ? {
            text: topSrcCat
              ? `Fewer ${srcName} ${topSrcCat.label} submissions`
              : `${srcName} intake tapering down`,
            direction: 'downward',
            tone: 'positive',
          }
        : neutral(
            topSrcCat
              ? `${srcName} led by ${topSrcCat.label} (${topSrcCat.sharePct}%)`
              : `Consistent ${srcName} submissions`
          );

  // 10. Aging >48h Risk driver
  const nowMs = Date.now();
  const agingTickets = openTickets.filter(
    (t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000
  );
  const agingDir = detectSparklineDirection(trends.agingOver48h, {minDelta: 0.5, pctThreshold: 12});
  const topAgingGroup = topFacetByLiftOrCount(agingTickets, [], (t) => t.group);
  const topAgingCat = topFacetByLiftOrCount(agingTickets, [], (t) => t.category);
  const agingOver48h: MetricTrendDriver =
    agingTickets.length === 0
      ? {text: 'No open tickets exceeding 48h age', direction: 'steady', tone: 'positive'}
      : agingDir === 'upward'
        ? {
            text: topAgingCat
              ? `Aged ${topAgingCat.label} queue accumulating >48h`
              : `Backlog aging in ${topAgingGroup?.label ?? 'active'} Group`,
            direction: 'upward',
            tone: 'alert',
          }
        : agingDir === 'downward'
          ? {
              text: topAgingGroup
                ? `${topAgingGroup.label} aged queue clearing`
                : 'Stale backlog items being resolved',
              direction: 'downward',
              tone: 'positive',
            }
          : neutral(
              topAgingGroup
                ? `Centered in ${topAgingGroup.label} (${topAgingGroup.sharePct}%)`
                : 'Stable aged ticket count'
            );

  return {
    intake,
    resolved,
    activeOpen,
    avgResolutionHours: makeResDriver(avgResDir),
    medianResolutionHours: makeResDriver(medResDir),
    slaCompliancePct,
    slaBreached,
    firstResponseMin,
    urgentHigh,
    reopenedRatePct,
    topSourceCount,
    agingOver48h,
  };
}

export type SparklinePolarity = 'higher_worse' | 'higher_better' | 'neutral';

export interface SparklineDriverAttribution {
  name: string;
  count: number;
  baselineAvg: number;
  sharePct: number;
  deltaFromBaseline: number;
}

export interface SparklineAnomalyInfo {
  index: number;
  zScore: number;
  baselineMean: number;
  expectedLow: number;
  expectedHigh: number;
  pctDiff: number | null;
  direction: 'above' | 'below';
  severity: 'critical' | 'warning' | 'positive' | 'info';
  reasonTitle: string;
  reasonDetail: string;
  causingCategory: SparklineDriverAttribution | null;
  causingAgent: SparklineDriverAttribution | null;
  topGroup: string | null;
  sampleSubjects: string[];
}

export interface SparklineAnomalyAnalysis {
  anomaliesByIndex: Map<number, SparklineAnomalyInfo>;
  bandLow: number;
  bandHigh: number;
  anomalyCount: number;
}

function findTopLiftContributor(
  dayCounts: Record<string, number> | undefined,
  otherPoints: DailySparklinePoint[],
  field: 'categoryCounts' | 'agentCounts',
  dayTotal: number,
  direction: 'above' | 'below'
): SparklineDriverAttribution | null {
  if (direction === 'above') {
    if (!dayCounts) return null;
    const entries = Object.entries(dayCounts);
    if (entries.length === 0) return null;

    const scored = entries.map(([name, count]) => {
      const baselineAvg =
        otherPoints.length > 0
          ? Number(
              mean(otherPoints.map((op) => op[field]?.[name] ?? 0)).toFixed(1)
            )
          : 0;
      const deltaFromBaseline = Number((count - baselineAvg).toFixed(1));
      const sharePct = dayTotal > 0 ? Math.round((count / dayTotal) * 100) : 0;
      return {name, count, baselineAvg, sharePct, deltaFromBaseline};
    });

    scored.sort((a, b) => {
      if (b.deltaFromBaseline !== a.deltaFromBaseline) {
        return b.deltaFromBaseline - a.deltaFromBaseline;
      }
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });

    return scored[0] ?? null;
  }

  // For 'below' anomalies, identify the facet that dropped sharpest vs baseline
  const baselineKeys = new Set<string>();
  for (const op of otherPoints) {
    const map = op[field];
    if (map) {
      for (const k of Object.keys(map)) baselineKeys.add(k);
    }
  }
  if (baselineKeys.size === 0) return null;

  const scored = Array.from(baselineKeys).map((name) => {
    const count = dayCounts?.[name] ?? 0;
    const baselineAvg = Number(
      mean(otherPoints.map((op) => op[field]?.[name] ?? 0)).toFixed(1)
    );
    const deltaFromBaseline = Number((count - baselineAvg).toFixed(1));
    const sharePct = dayTotal > 0 ? Math.round((count / dayTotal) * 100) : 0;
    return {name, count, baselineAvg, sharePct, deltaFromBaseline};
  });

  scored.sort((a, b) => {
    if (a.deltaFromBaseline !== b.deltaFromBaseline) {
      return a.deltaFromBaseline - b.deltaFromBaseline;
    }
    return b.baselineAvg - a.baselineAvg;
  });

  return scored[0] ?? null;
}

export function detectSparklineAnomalies(
  points: DailySparklinePoint[],
  polarity: SparklinePolarity = 'neutral'
): SparklineAnomalyAnalysis {
  const anomaliesByIndex = new Map<number, SparklineAnomalyInfo>();
  const validIndices: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const dv = points[i].displayValue;
    if (dv !== 'No resolved' && dv !== 'No intake') {
      validIndices.push(i);
    }
  }

  if (validIndices.length < 4) {
    const vals = points.map((p) => p.value);
    return {
      anomaliesByIndex,
      bandLow: vals.length > 0 ? Math.min(...vals) : 0,
      bandHigh: vals.length > 0 ? Math.max(...vals) : 0,
      anomalyCount: 0,
    };
  }

  const validValues = validIndices.map((idx) => points[idx].value);
  const globalMean = mean(validValues);
  const globalStd = Math.sqrt(mean(validValues.map((v) => (v - globalMean) ** 2)));
  const bandPad = Math.max(globalStd * 1.35, Math.max(0.75, Math.abs(globalMean) * 0.08));
  const bandLow = Math.max(0, globalMean - bandPad);
  const bandHigh = globalMean + bandPad;

  for (const idx of validIndices) {
    const pt = points[idx];
    const otherPoints = validIndices.filter((j) => j !== idx).map((j) => points[j]);
    const others = otherPoints.map((op) => op.value);
    const baseMean = mean(others);
    const baseVar = mean(others.map((v) => (v - baseMean) ** 2));
    const baseStd = Math.sqrt(baseVar);
    const effStd = Math.max(baseStd, Math.max(0.75, Math.abs(baseMean) * 0.08));

    const diff = pt.value - baseMean;
    const zScore = Number((diff / effStd).toFixed(1));
    const pctDiff =
      baseMean !== 0
        ? Number(((diff / Math.abs(baseMean)) * 100).toFixed(0))
        : pt.value !== 0
          ? 100
          : 0;

    const absZ = Math.abs(zScore);
    const meetsMagnitude =
      Math.abs(diff) >= 1.5 || (pctDiff !== null && Math.abs(pctDiff) >= 20);

    if (absZ >= 1.85 && meetsMagnitude) {
      const direction: 'above' | 'below' = diff >= 0 ? 'above' : 'below';
      let severity: SparklineAnomalyInfo['severity'] = 'warning';

      if (polarity === 'higher_worse') {
        severity = direction === 'above' ? (absZ >= 2.8 ? 'critical' : 'warning') : 'positive';
      } else if (polarity === 'higher_better') {
        severity = direction === 'below' ? (absZ >= 2.8 ? 'critical' : 'warning') : 'positive';
      } else {
        severity =
          direction === 'above' ? (absZ >= 2.8 ? 'critical' : 'warning') : 'info';
      }

      const expectedLow = Math.max(0, Number((baseMean - 1.85 * effStd).toFixed(1)));
      const expectedHigh = Number((baseMean + 1.85 * effStd).toFixed(1));
      const baseMeanStr = Number.isInteger(baseMean) ? String(baseMean) : baseMean.toFixed(1);
      const signedPct =
        pctDiff !== null ? (pctDiff >= 0 ? `+${pctDiff}%` : `${pctDiff}%`) : '';

      const dayTotal = pt.dayTicketCount ?? pt.value;
      const causingCategory = findTopLiftContributor(
        pt.categoryCounts,
        otherPoints,
        'categoryCounts',
        dayTotal,
        direction
      );
      const causingAgent = findTopLiftContributor(
        pt.agentCounts,
        otherPoints,
        'agentCounts',
        dayTotal,
        direction
      );

      const reasonTitle =
        direction === 'above'
          ? `Above expected range (${signedPct || `+${zScore}σ`})`
          : `Below expected range (${signedPct || `${zScore}σ`})`;

      const driverBits: string[] = [];
      if (causingCategory) {
        driverBits.push(`${causingCategory.name} (${causingCategory.count})`);
      }
      if (causingAgent) {
        driverBits.push(`${causingAgent.name} (${causingAgent.count})`);
      }

      const reasonDetail = `Observed ${pt.displayValue} vs expected ${expectedLow}–${expectedHigh} (7d baseline ${baseMeanStr}, ${zScore >= 0 ? `+${zScore}` : zScore}σ)${driverBits.length > 0 ? ` · Driven by ${driverBits.join(' & ')}` : pt.contextHint ? ` · ${pt.contextHint}` : ''}`;

      anomaliesByIndex.set(idx, {
        index: idx,
        zScore,
        baselineMean: Number(baseMean.toFixed(1)),
        expectedLow,
        expectedHigh,
        pctDiff,
        direction,
        severity,
        reasonTitle,
        reasonDetail,
        causingCategory,
        causingAgent,
        topGroup: pt.topGroup ?? null,
        sampleSubjects: pt.sampleSubjects ?? [],
      });
    }
  }

  return {
    anomaliesByIndex,
    bandLow,
    bandHigh,
    anomalyCount: anomaliesByIndex.size,
  };
}

export type AgentCapacityStatus =
  | 'over_capacity'
  | 'above_typical'
  | 'within_capacity'
  | 'underutilized';

export interface AgentCapacityItem {
  agent: string;
  group: string;
  currentLoad: number;
  historicalAvg: number;
  deltaFromAvg: number;
  utilizationVsAvgPct: number | null;
  utilizationVsTargetPct: number;
  weeklyCapacityTarget: number;
  isAboveTypical: boolean;
  status: AgentCapacityStatus;
  priorWeeksCount: number;
  activePriorWeeks: number;
  priorPeakLoad: number;
  inSlaCount: number;
  breachedCount: number;
  weekOpenCount: number;
  totalActiveOpenTickets: number;
  overallSlaPct: number;
}

export interface AgentCapacityUtilizationResult {
  targetWeekKey: string;
  targetWeekLabel: string;
  targetWeekStartDate: string;
  priorWeeksCount: number;
  items: AgentCapacityItem[];
  totalCurrentLoad: number;
  totalHistoricalAvg: number;
  teamUtilizationVsAvgPct: number | null;
  aboveTypicalCount: number;
  overCapacityCount: number;
  withinCapacityCount: number;
  maxScaleValue: number;
}

export function buildAgentCapacityUtilization(
  weekHeaders: Array<{key: string; label: string; startDate: string; endDate: string}>,
  agents: AgentProfile[],
  targetWeekKey: string
): AgentCapacityUtilizationResult {
  if (weekHeaders.length === 0 || agents.length === 0) {
    return {
      targetWeekKey,
      targetWeekLabel: targetWeekKey || 'No week',
      targetWeekStartDate: '',
      priorWeeksCount: 0,
      items: [],
      totalCurrentLoad: 0,
      totalHistoricalAvg: 0,
      teamUtilizationVsAvgPct: null,
      aboveTypicalCount: 0,
      overCapacityCount: 0,
      withinCapacityCount: 0,
      maxScaleValue: 4,
    };
  }

  let targetIdx = weekHeaders.findIndex((w) => w.key === targetWeekKey);
  if (targetIdx < 0) {
    targetIdx = weekHeaders.length - 1;
  }
  const targetWeek = weekHeaders[targetIdx];
  const priorWeeks = targetIdx > 0 ? weekHeaders.slice(0, targetIdx) : [];

  let totalCurrentLoad = 0;
  let totalRawHistoricalAvg = 0;
  let maxVal = 4;

  const items: AgentCapacityItem[] = agents.map((agent) => {
    const currentCell = agent.weeks[targetWeek.key];
    const currentLoad = currentCell?.totalAssigned ?? 0;

    let rawHistoricalAvg = agent.avgWeeklyTickets;
    let activePriorWeeks = currentLoad > 0 ? 1 : 0;
    let priorPeakLoad = currentLoad;

    if (priorWeeks.length > 0) {
      const priorCounts = priorWeeks.map((w) => agent.weeks[w.key]?.totalAssigned ?? 0);
      rawHistoricalAvg = mean(priorCounts);
      activePriorWeeks = priorCounts.filter((c) => c > 0).length;
      priorPeakLoad = Math.max(0, ...priorCounts);
    }

    const historicalAvg = Number(rawHistoricalAvg.toFixed(1));
    const deltaFromAvg = Number((currentLoad - rawHistoricalAvg).toFixed(1));
    const isAboveTypical = currentLoad > rawHistoricalAvg && currentLoad > 0;

    let utilizationVsAvgPct: number | null = null;
    if (rawHistoricalAvg > 0) {
      const computed = Math.round((currentLoad / rawHistoricalAvg) * 100);
      utilizationVsAvgPct = isAboveTypical ? Math.max(101, computed) : computed;
    } else if (currentLoad === 0) {
      utilizationVsAvgPct = 0;
    }

    let status: AgentCapacityStatus = 'within_capacity';
    if (isAboveTypical) {
      if (utilizationVsAvgPct !== null) {
        status = utilizationVsAvgPct >= 125 ? 'over_capacity' : 'above_typical';
      } else {
        status = currentLoad >= agent.weeklyCapacityTarget ? 'over_capacity' : 'above_typical';
      }
    } else if (currentLoad === 0 || (utilizationVsAvgPct !== null && utilizationVsAvgPct < 65)) {
      status = 'underutilized';
    }

    const totalActiveOpenTickets = Object.values(agent.weeks).reduce(
      (sum, cell) => sum + cell.stillOpen,
      0
    );

    totalCurrentLoad += currentLoad;
    totalRawHistoricalAvg += rawHistoricalAvg;
    maxVal = Math.max(maxVal, currentLoad, historicalAvg, agent.weeklyCapacityTarget);

    return {
      agent: agent.agent,
      group: agent.group,
      currentLoad,
      historicalAvg,
      deltaFromAvg,
      utilizationVsAvgPct,
      utilizationVsTargetPct: currentCell?.utilizationPct ?? 0,
      weeklyCapacityTarget: agent.weeklyCapacityTarget,
      isAboveTypical,
      status,
      priorWeeksCount: priorWeeks.length,
      activePriorWeeks,
      priorPeakLoad,
      inSlaCount: currentCell?.resolvedInSla ?? 0,
      breachedCount: currentCell?.resolvedBreached ?? 0,
      weekOpenCount: currentCell?.stillOpen ?? 0,
      totalActiveOpenTickets,
      overallSlaPct: agent.overallSlaPct,
    };
  });

  const totalHistoricalAvg = Number(totalRawHistoricalAvg.toFixed(1));
  const teamUtilizationVsAvgPct =
    totalRawHistoricalAvg > 0 ? Math.round((totalCurrentLoad / totalRawHistoricalAvg) * 100) : null;
  const aboveTypicalCount = items.filter((item) => item.isAboveTypical).length;
  const overCapacityCount = items.filter((item) => item.status === 'over_capacity').length;
  const withinCapacityCount = items.length - aboveTypicalCount;

  return {
    targetWeekKey: targetWeek.key,
    targetWeekLabel: targetWeek.label,
    targetWeekStartDate: targetWeek.startDate,
    priorWeeksCount: priorWeeks.length,
    items,
    totalCurrentLoad,
    totalHistoricalAvg,
    teamUtilizationVsAvgPct,
    aboveTypicalCount,
    overCapacityCount,
    withinCapacityCount,
    maxScaleValue: maxVal,
  };
}

export interface AgentPriorityBreakdownRow {
  agent: string;
  group: string;
  total: number;
  openCount: number;
  closedCount: number;
  urgent: number;
  high: number;
  medium: number;
  low: number;
}

export function buildTicketsByAgentPriority(
  tickets: TicketRecord[],
  scope: 'all' | 'open' = 'all'
): AgentPriorityBreakdownRow[] {
  const map = new Map<string, AgentPriorityBreakdownRow>();

  for (const t of tickets) {
    const isOpen = isTicketActiveStatus(t.status);
    if (scope === 'open' && !isOpen) continue;

    const agentName = t.agent || 'Unassigned';
    let row = map.get(agentName);
    if (!row) {
      row = {
        agent: agentName,
        group: t.group || 'Service Desk',
        total: 0,
        openCount: 0,
        closedCount: 0,
        urgent: 0,
        high: 0,
        medium: 0,
        low: 0,
      };
      map.set(agentName, row);
    }

    row.total += 1;
    if (isOpen) row.openCount += 1;
    else row.closedCount += 1;

    if (t.priority === 'Urgent') row.urgent += 1;
    else if (t.priority === 'High') row.high += 1;
    else if (t.priority === 'Medium') row.medium += 1;
    else row.low += 1;
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.total - a.total ||
      b.urgent + b.high - (a.urgent + a.high) ||
      a.agent.localeCompare(b.agent)
  );
}

export interface PriorityAgingRow {
  priority: TicketPriority;
  totalOpen: number;
  avgAgeHours: number;
  oldestAgeHours: number;
  breachedOpen: number;
  over48hCount: number;
  buckets: Record<TicketAgingBucketKey, number>;
}

export interface PriorityAgingResult {
  rows: PriorityAgingRow[];
  columnTotals: Record<TicketAgingBucketKey, number>;
  totalOpen: number;
  totalOver48h: number;
  maxPriorityOpen: number;
}

export function buildTicketAgingByPriority(
  tickets: TicketRecord[],
  referenceNowMs = Date.now()
): PriorityAgingResult {
  const PRIORITY_ORDER: TicketPriority[] = ['Urgent', 'High', 'Medium', 'Low'];
  const state = new Map<
    TicketPriority,
    {
      totalOpen: number;
      ageHoursSum: number;
      oldestAgeHours: number;
      breachedOpen: number;
      over48hCount: number;
      buckets: Record<TicketAgingBucketKey, number>;
    }
  >();

  for (const pri of PRIORITY_ORDER) {
    state.set(pri, {
      totalOpen: 0,
      ageHoursSum: 0,
      oldestAgeHours: 0,
      breachedOpen: 0,
      over48hCount: 0,
      buckets: {
        '0_24h': 0,
        '24_48h': 0,
        '48h_7d': 0,
        over_7d: 0,
      },
    });
  }

  const columnTotals: Record<TicketAgingBucketKey, number> = {
    '0_24h': 0,
    '24_48h': 0,
    '48h_7d': 0,
    over_7d: 0,
  };

  let totalOpen = 0;
  let totalOver48h = 0;

  for (const t of tickets) {
    if (!isTicketActiveStatus(t.status)) continue;

    const entry = state.get(t.priority) ?? state.get('Medium')!;
    const createdMs = new Date(t.createdAt).getTime();
    const ageHours = Number.isNaN(createdMs)
      ? 0
      : Math.max(0, (referenceNowMs - createdMs) / 3600_000);

    let bucketKey: TicketAgingBucketKey;
    if (ageHours <= 24) bucketKey = '0_24h';
    else if (ageHours <= 48) bucketKey = '24_48h';
    else if (ageHours <= 7 * 24) bucketKey = '48h_7d';
    else bucketKey = 'over_7d';

    entry.totalOpen += 1;
    entry.ageHoursSum += ageHours;
    if (ageHours > entry.oldestAgeHours) entry.oldestAgeHours = ageHours;
    if (t.slaBreached) entry.breachedOpen += 1;
    if (ageHours > 48) {
      entry.over48hCount += 1;
      totalOver48h += 1;
    }

    entry.buckets[bucketKey] += 1;
    columnTotals[bucketKey] += 1;
    totalOpen += 1;
  }

  let maxPriorityOpen = 1;
  const rows: PriorityAgingRow[] = PRIORITY_ORDER.map((priority) => {
    const entry = state.get(priority)!;
    if (entry.totalOpen > maxPriorityOpen) {
      maxPriorityOpen = entry.totalOpen;
    }
    return {
      priority,
      totalOpen: entry.totalOpen,
      avgAgeHours:
        entry.totalOpen > 0 ? Number((entry.ageHoursSum / entry.totalOpen).toFixed(1)) : 0,
      oldestAgeHours: Number(entry.oldestAgeHours.toFixed(1)),
      breachedOpen: entry.breachedOpen,
      over48hCount: entry.over48hCount,
      buckets: entry.buckets,
    };
  });

  return {
    rows,
    columnTotals,
    totalOpen,
    totalOver48h,
    maxPriorityOpen,
  };
}

