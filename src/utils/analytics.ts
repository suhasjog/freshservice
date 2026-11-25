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
      const resolved = entry.tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
      const openBacklogCount = entry.tickets.filter((t) => t.status === 'Open' || t.status === 'Pending').length;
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
          (t) => (t.status === 'Resolved' || t.status === 'Closed') && !t.slaBreached
        ).length;
        const resolvedBreached = cellTickets.filter(
          (t) => (t.status === 'Resolved' || t.status === 'Closed') && t.slaBreached
        ).length;
        const stillOpen = cellTickets.filter((t) => t.status === 'Open' || t.status === 'Pending').length;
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
        categoryLabel: 'Department Spike',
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
      categoryLabel: 'Department SLA',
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

