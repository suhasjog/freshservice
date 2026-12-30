import React, {useEffect, useMemo, useState} from 'react';
import {ArrowRight, TrendingDown, TrendingUp, Minus, X} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildPeriodBuckets,
  computePercentChange,
  findDefaultCurrentPeriodKey,
  mean,
} from '../../utils/analytics';
import {isTicketClosedStatus} from '../../utils/ticketStatus';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';

export type KpiMetricKey =
  | 'activeCount'
  | 'avgResolutionHours'
  | 'avgResolutionDays'
  | 'avgFirstResponseHours'
  | 'resolvedCount'
  | 'slaCompliancePct'
  | 'intake'
  | 'clearancePct'
  | 'firstTimeFixPct';

export interface KpiTrendRequest {
  metric: KpiMetricKey;
  title: string;
  /** Initial Explorer drill-down action when clicking "Open in Explorer" */
  onOpenExplorer: (periodKey?: string, granularityOverride?: Granularity, bucket?: PeriodBucket) => void;
}

interface KpiTrendModalProps {
  request: KpiTrendRequest | null;
  tickets: TicketRecord[];
  initialGranularity: Granularity;
  focusedPeriodKey?: string | null;
  scopeLabel?: string;
  onClose: () => void;
}

interface MetricConfig {
  unit: 'count' | 'hours' | 'days' | 'percent';
  sentiment: 'lower_better' | 'higher_better' | 'neutral';
  targetValue?: number;
  targetLabel?: string;
  description: string;
  shortLabel: string;
}

const METRIC_CONFIG: Record<KpiMetricKey, MetricConfig> = {
  activeCount: {
    unit: 'count',
    sentiment: 'lower_better',
    description: 'Tickets currently open/active created in each period',
    shortLabel: 'Open',
  },
  resolvedCount: {
    unit: 'count',
    sentiment: 'higher_better',
    description: 'Tickets resolved/closed per period',
    shortLabel: 'Resolved',
  },
  avgFirstResponseHours: {
    unit: 'hours',
    sentiment: 'lower_better',
    description: 'Mean time to first response (hours) per period',
    shortLabel: 'Avg resp',
  },
  avgResolutionHours: {
    unit: 'hours',
    sentiment: 'lower_better',
    description: 'Mean resolution time (hours) for resolved tickets per period',
    shortLabel: 'Avg hrs',
  },
  avgResolutionDays: {
    unit: 'days',
    sentiment: 'lower_better',
    description: 'Mean resolution duration (days) for resolved tickets per period',
    shortLabel: 'Avg days',
  },
  slaCompliancePct: {
    unit: 'percent',
    sentiment: 'higher_better',
    targetValue: 90,
    targetLabel: '90% Target',
    description: 'Percentage of tickets meeting SLA target per period',
    shortLabel: 'SLA %',
  },
  intake: {
    unit: 'count',
    sentiment: 'neutral',
    description: 'Total incoming tickets created during each period',
    shortLabel: 'Tickets',
  },
  clearancePct: {
    unit: 'percent',
    sentiment: 'higher_better',
    description: 'Percentage of incoming tickets resolved/closed per period',
    shortLabel: 'Cleared %',
  },
  firstTimeFixPct: {
    unit: 'percent',
    sentiment: 'higher_better',
    description: 'Percentage of resolved tickets never reopened after resolution',
    shortLabel: 'FTF %',
  },
};

function formatMetricValue(value: number | null, unit: MetricConfig['unit']): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (unit === 'percent') return `${value.toFixed(1)}%`;
  if (unit === 'hours') return `${value.toFixed(1)}h`;
  if (unit === 'days') return `${value.toFixed(1)}d`;
  return String(Math.round(value));
}

function shortAxisLabel(bucket: PeriodBucket, granularity: Granularity): string {
  if (granularity === 'week') {
    // e.g. "W47 (Nov 16)" -> "W47"
    const match = bucket.label.match(/^(W\d+)/i);
    if (match) return match[1];
    return bucket.key.slice(-3);
  }
  if (granularity === 'month') {
    // e.g. "Nov 2026" -> "Nov '26"
    const parts = bucket.label.split(' ');
    if (parts.length === 2 && parts[1].length === 4) {
      return `${parts[0].slice(0, 3)} '${parts[1].slice(2)}`;
    }
    return bucket.label.slice(0, 6);
  }
  return bucket.label;
}

interface PeriodPoint {
  bucket: PeriodBucket;
  axisLabel: string;
  value: number | null;
  detailLine: string;
  deltaPct: number | null;
  deltaRaw: number | null;
  isFocused: boolean;
  isPrevious: boolean;
}

function extractMetricForBucket(
  bucket: PeriodBucket,
  metric: KpiMetricKey
): {value: number | null; detailLine: string} {
  switch (metric) {
    case 'activeCount': {
      return {
        value: bucket.openBacklogCount,
        detailLine: `${bucket.openBacklogCount} open of ${bucket.createdCount} total`,
      };
    }
    case 'resolvedCount': {
      return {
        value: bucket.resolvedCount,
        detailLine: `${bucket.resolvedCount} resolved of ${bucket.createdCount} intake`,
      };
    }
    case 'avgFirstResponseHours': {
      const respHours = bucket.tickets
        .map((t) => t.firstResponseHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      if (respHours.length === 0) {
        return {value: null, detailLine: 'No first-response data'};
      }
      return {
        value: Number(mean(respHours).toFixed(1)),
        detailLine: `${respHours.length} tickets with first response`,
      };
    }
    case 'avgResolutionHours': {
      const resolvedHours = bucket.tickets
        .filter((t) => isTicketClosedStatus(t.status))
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      if (resolvedHours.length === 0) {
        return {value: null, detailLine: 'No resolved tickets'};
      }
      return {
        value: Number(mean(resolvedHours).toFixed(1)),
        detailLine: `${resolvedHours.length} resolved · median ${bucket.medianResolutionHours.toFixed(1)}h`,
      };
    }
    case 'avgResolutionDays': {
      const resolvedHours = bucket.tickets
        .filter((t) => isTicketClosedStatus(t.status))
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      if (resolvedHours.length === 0) {
        return {value: null, detailLine: 'No resolved tickets'};
      }
      const avgDays = mean(resolvedHours) / 24;
      return {
        value: Number(avgDays.toFixed(1)),
        detailLine: `${resolvedHours.length} resolved · median ${(bucket.medianResolutionHours / 24).toFixed(1)}d`,
      };
    }
    case 'slaCompliancePct': {
      if (bucket.createdCount === 0) {
        return {value: null, detailLine: 'No tickets in period'};
      }
      return {
        value: Number(bucket.slaCompliancePct.toFixed(1)),
        detailLine: `${bucket.slaCompliantCount} met · ${bucket.slaBreachedCount} breached`,
      };
    }
    case 'intake': {
      return {
        value: bucket.createdCount,
        detailLine: `${bucket.resolvedCount} resolved · ${bucket.openBacklogCount} open`,
      };
    }
    case 'clearancePct': {
      if (bucket.createdCount === 0) {
        return {value: null, detailLine: 'No tickets in period'};
      }
      const pct = (bucket.resolvedCount / bucket.createdCount) * 100;
      return {
        value: Number(pct.toFixed(1)),
        detailLine: `${bucket.resolvedCount} of ${bucket.createdCount} closed`,
      };
    }
    case 'firstTimeFixPct': {
      const resolved = bucket.tickets.filter((t) => isTicketClosedStatus(t.status));
      if (resolved.length === 0) {
        return {value: null, detailLine: 'No resolved tickets'};
      }
      const reopened = resolved.filter((t) => t.reopenedCount > 0).length;
      const pct = ((resolved.length - reopened) / resolved.length) * 100;
      return {
        value: Number(pct.toFixed(1)),
        detailLine: `${resolved.length - reopened} of ${resolved.length} fixed first time`,
      };
    }
  }
}

export const KpiTrendModal: React.FC<KpiTrendModalProps> = ({
  request,
  tickets,
  initialGranularity,
  focusedPeriodKey = null,
  scopeLabel,
  onClose,
}) => {
  const [granularity, setGranularity] = useState<Granularity>(initialGranularity);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setGranularity(initialGranularity);
    setHoveredIdx(null);
  }, [initialGranularity, request?.metric]);

  useEffect(() => {
    if (!request) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [request, onClose]);

  const data = useMemo(() => {
    if (!request) return null;
    const cfg = METRIC_CONFIG[request.metric];
    const allBuckets = buildPeriodBuckets(tickets, granularity);
    const windowSize = granularity === 'week' ? 10 : granularity === 'month' ? 12 : 8;

    const effectiveFocusKey =
      granularity === initialGranularity &&
      focusedPeriodKey &&
      allBuckets.some((b) => b.key === focusedPeriodKey)
        ? focusedPeriodKey
        : findDefaultCurrentPeriodKey(allBuckets, granularity) ||
          allBuckets[allBuckets.length - 1]?.key ||
          null;

    const focusGlobalIdx = effectiveFocusKey
      ? allBuckets.findIndex((b) => b.key === effectiveFocusKey)
      : allBuckets.length - 1;

    // Anchor window to include focused period near the right edge
    let endIdx = focusGlobalIdx >= 0 ? focusGlobalIdx + 1 : allBuckets.length;
    endIdx = Math.min(allBuckets.length, Math.max(Math.min(windowSize, allBuckets.length), endIdx));
    const startIdx = Math.max(0, endIdx - windowSize);
    const visibleBuckets = allBuckets.slice(startIdx, endIdx);

    const points: PeriodPoint[] = visibleBuckets.map((bucket, idx) => {
      const globalIdx = startIdx + idx;
      const current = extractMetricForBucket(bucket, request.metric);
      const prevBucket = globalIdx > 0 ? allBuckets[globalIdx - 1] : null;
      const prev = prevBucket ? extractMetricForBucket(prevBucket, request.metric) : null;

      const deltaPct =
        current.value !== null && prev && prev.value !== null
          ? computePercentChange(current.value, prev.value)
          : null;
      const deltaRaw =
        current.value !== null && prev && prev.value !== null
          ? Number((current.value - prev.value).toFixed(1))
          : null;

      return {
        bucket,
        axisLabel: shortAxisLabel(bucket, granularity),
        value: current.value,
        detailLine: current.detailLine,
        deltaPct,
        deltaRaw,
        isFocused: bucket.key === effectiveFocusKey,
        isPrevious: globalIdx === focusGlobalIdx - 1,
      };
    });

    const validValues = points
      .map((p) => p.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgValue = validValues.length > 0 ? mean(validValues) : null;
    const minPoint =
      points
        .filter((p) => p.value !== null)
        .reduce<PeriodPoint | null>(
          (best, p) => (!best || (p.value as number) < (best.value as number) ? p : best),
          null
        );
    const maxPoint =
      points
        .filter((p) => p.value !== null)
        .reduce<PeriodPoint | null>(
          (best, p) => (!best || (p.value as number) > (best.value as number) ? p : best),
          null
        );

    const focusedPoint =
      points.find((p) => p.isFocused) || points[points.length - 1] || null;

    // Simple trend direction across visible window (recent 3 vs prior)
    let trendLabel = 'Not enough history yet to establish a trend.';
    let trendTone: 'good' | 'bad' | 'neutral' = 'neutral';
    if (validValues.length >= 2) {
      const split = Math.max(1, Math.floor(validValues.length / 2));
      const priorMean = mean(validValues.slice(0, split));
      const recentMean = mean(validValues.slice(validValues.length - split));
      const diffPct = computePercentChange(recentMean, priorMean);
      const absDiff = Math.abs(recentMean - priorMean);
      const periodWord = granularity === 'week' ? 'weeks' : granularity === 'month' ? 'months' : 'quarters';

      if (absDiff < 0.05 || (diffPct !== null && Math.abs(diffPct) < 2)) {
        trendLabel = `Steady across the last ${validValues.length} ${periodWord} (${formatMetricValue(avgValue, cfg.unit)} avg).`;
        trendTone = 'neutral';
      } else {
        const up = recentMean > priorMean;
        const pctText = diffPct !== null ? `${Math.abs(diffPct).toFixed(1)}%` : formatMetricValue(absDiff, cfg.unit);
        trendLabel = `Trending ${up ? 'up' : 'down'} ~${pctText} in recent ${periodWord} compared with the earlier half of this window.`;
        if (cfg.sentiment === 'neutral') {
          trendTone = 'neutral';
        } else if (cfg.sentiment === 'higher_better') {
          trendTone = up ? 'good' : 'bad';
        } else {
          trendTone = up ? 'bad' : 'good';
        }
      }
    }

    // Y-axis scaling
    const maxData = maxPoint?.value ?? 0;
    const rawMax = Math.max(
      cfg.unit === 'percent' ? 100 : 1,
      cfg.targetValue ?? 0,
      maxData * 1.18
    );
    const yMax =
      cfg.unit === 'percent'
        ? 100
        : rawMax <= 10
          ? Math.ceil(rawMax)
          : rawMax <= 100
            ? Math.ceil(rawMax / 10) * 10
            : Math.ceil(rawMax / 25) * 25;

    return {
      cfg,
      points,
      avgValue,
      minPoint,
      maxPoint,
      focusedPoint,
      effectiveFocusKey,
      trendLabel,
      trendTone,
      yMax,
    };
  }, [request, tickets, granularity, initialGranularity, focusedPeriodKey]);

  if (!request || !data) return null;

  const {cfg, points, avgValue, minPoint, maxPoint, focusedPoint, yMax} = data;

  // Chart geometry
  const svgW = 680;
  const svgH = 240;
  const padL = 44;
  const padR = 16;
  const padT = 26;
  const padB = 34;
  const chartW = svgW - padL - padR;
  const chartH = svgH - padT - padB;
  const barSlot = points.length > 0 ? chartW / points.length : chartW;
  const barW = Math.min(44, Math.max(14, barSlot * 0.58));

  const yForValue = (val: number) => {
    const clamped = Math.max(0, Math.min(yMax, val));
    return padT + chartH - (clamped / yMax) * chartH;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMax * t);
  const activeHover = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kpi-trend-modal-title"
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-md-surface-lowest text-md-on-surface border border-md-outline-variant rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-md-outline-variant/60 flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="kpi-trend-modal-title"
              className="text-base sm:text-lg font-display font-bold tracking-tight text-md-on-surface"
            >
              {request.title} — Trend Comparison
            </h2>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              {cfg.description}
              {scopeLabel ? ` · ${scopeLabel}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Comparison cadence"
              className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full"
            >
              {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGranularity(g);
                    setHoveredIdx(null);
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                    granularity === g
                      ? 'bg-md-primary text-md-on-primary shadow-xs'
                      : 'text-md-on-surface-variant hover:text-md-on-surface'
                  }`}
                >
                  {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trend comparison"
              className="p-1.5 rounded-full text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-on-surface transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-md-surface-low border border-md-outline-variant/60 px-3.5 py-2.5">
              <div className="text-xs text-md-on-surface-variant truncate">
                {focusedPoint ? focusedPoint.bucket.label : 'Focused'}
              </div>
              <div className="mt-1 text-lg sm:text-xl font-display font-bold font-mono tabular-nums text-md-on-surface">
                {formatMetricValue(focusedPoint?.value ?? null, cfg.unit)}
              </div>
            </div>

            <div className="rounded-2xl bg-md-surface-low border border-md-outline-variant/60 px-3.5 py-2.5">
              <div className="text-xs text-md-on-surface-variant">vs Prior Period</div>
              <div className="mt-1.5 text-sm font-semibold">
                {focusedPoint && focusedPoint.deltaPct !== null ? (
                  <PercentChangeIndicator
                    pct={focusedPoint.deltaPct}
                    sentiment={cfg.sentiment}
                    suffix=""
                  />
                ) : focusedPoint && focusedPoint.deltaRaw !== null ? (
                  <span className="font-mono tabular-nums text-md-on-surface">
                    {focusedPoint.deltaRaw >= 0 ? `+${focusedPoint.deltaRaw}` : focusedPoint.deltaRaw}
                  </span>
                ) : (
                  <span className="text-md-on-surface-variant font-normal">—</span>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-md-surface-low border border-md-outline-variant/60 px-3.5 py-2.5">
              <div className="text-xs text-md-on-surface-variant">Window Average</div>
              <div className="mt-1 text-lg sm:text-xl font-display font-bold font-mono tabular-nums text-md-on-surface">
                {formatMetricValue(avgValue, cfg.unit)}
              </div>
            </div>

            <div className="rounded-2xl bg-md-surface-low border border-md-outline-variant/60 px-3.5 py-2.5">
              <div className="text-xs text-md-on-surface-variant">High / Low</div>
              <div className="mt-1.5 text-xs font-mono tabular-nums text-md-on-surface space-y-0.5">
                <div className="truncate">
                  Hi: <strong>{formatMetricValue(maxPoint?.value ?? null, cfg.unit)}</strong>{' '}
                  <span className="text-md-on-surface-variant">{maxPoint?.axisLabel}</span>
                </div>
                <div className="truncate">
                  Lo: <strong>{formatMetricValue(minPoint?.value ?? null, cfg.unit)}</strong>{' '}
                  <span className="text-md-on-surface-variant">{minPoint?.axisLabel}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Trend takeaway line */}
          <div
            className={`rounded-2xl px-4 py-2.5 border text-xs sm:text-sm flex items-center gap-2.5 ${
              data.trendTone === 'good'
                ? 'bg-md-tertiary-container/55 border-md-tertiary/30 text-md-on-tertiary-container'
                : data.trendTone === 'bad'
                  ? 'bg-md-error-container/55 border-md-error/30 text-md-on-error-container'
                  : 'bg-md-surface-container/60 border-md-outline-variant/60 text-md-on-surface'
            }`}
          >
            {data.trendTone === 'good' ? (
              <TrendingUp className="w-4 h-4 shrink-0 text-md-tertiary" />
            ) : data.trendTone === 'bad' ? (
              <TrendingDown className="w-4 h-4 shrink-0 text-md-error" />
            ) : (
              <Minus className="w-4 h-4 shrink-0 text-md-on-surface-variant" />
            )}
            <span>{data.trendLabel}</span>
          </div>

          {/* Comparative SVG Bar Chart */}
          <div className="relative rounded-2xl border border-md-outline-variant/60 bg-md-surface-low/50 p-3 sm:p-4">
            {points.length === 0 ? (
              <div className="py-14 text-center text-sm text-md-on-surface-variant">
                No ticket history available for this cadence.
              </div>
            ) : (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-auto block select-none"
                  role="img"
                  aria-label={`${request.title} ${granularity}ly comparative bar chart`}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  {/* Gridlines & Y-axis labels */}
                  {yTicks.map((tick) => {
                    const y = yForValue(tick);
                    const tickText =
                      cfg.unit === 'percent'
                        ? `${Math.round(tick)}%`
                        : cfg.unit === 'hours'
                          ? `${Number.isInteger(tick) ? tick : tick.toFixed(0)}h`
                          : cfg.unit === 'days'
                            ? `${Number.isInteger(tick) ? tick : tick.toFixed(1)}d`
                            : String(Math.round(tick));
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          x2={svgW - padR}
                          y1={y}
                          y2={y}
                          stroke="var(--md-outline-variant)"
                          strokeOpacity={tick === 0 ? 0.9 : 0.45}
                          strokeDasharray={tick === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padL - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          className="fill-md-on-surface-variant font-mono"
                        >
                          {tickText}
                        </text>
                      </g>
                    );
                  })}

                  {/* Target reference line (e.g. 90% SLA target) */}
                  {cfg.targetValue !== undefined && cfg.targetValue <= yMax && (
                    <g>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={yForValue(cfg.targetValue)}
                        y2={yForValue(cfg.targetValue)}
                        stroke="var(--md-tertiary)"
                        strokeWidth="1.4"
                        strokeDasharray="5 4"
                        opacity="0.85"
                      />
                      <text
                        x={svgW - padR}
                        y={yForValue(cfg.targetValue) - 4}
                        textAnchor="end"
                        fontSize="9.5"
                        fontWeight="600"
                        className="fill-md-tertiary"
                      >
                        {cfg.targetLabel}
                      </text>
                    </g>
                  )}

                  {/* Average reference line */}
                  {avgValue !== null && (
                    <g>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={yForValue(avgValue)}
                        y2={yForValue(avgValue)}
                        stroke="var(--md-outline)"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                        opacity="0.7"
                      />
                      <text
                        x={padL + 2}
                        y={Math.max(12, yForValue(avgValue) - 4)}
                        textAnchor="start"
                        fontSize="9.5"
                        className="fill-md-on-surface-variant font-mono"
                      >
                        Avg {formatMetricValue(avgValue, cfg.unit)}
                      </text>
                    </g>
                  )}

                  {/* Comparative Bars */}
                  {points.map((pt, idx) => {
                    const cx = padL + idx * barSlot + barSlot / 2;
                    const x = cx - barW / 2;
                    const val = pt.value ?? 0;
                    const y = yForValue(val);
                    const h = Math.max(pt.value !== null && pt.value > 0 ? 2 : 0, padT + chartH - y);
                    const isHovered = hoveredIdx === idx;

                    let fill = 'var(--md-outline-variant)';
                    if (pt.isFocused) {
                      fill =
                        cfg.targetValue !== undefined && pt.value !== null && pt.value < cfg.targetValue
                          ? 'var(--md-warning)'
                          : 'var(--md-primary)';
                    } else if (pt.isPrevious) {
                      fill = 'var(--md-secondary)';
                    } else if (cfg.targetValue !== undefined && pt.value !== null && pt.value < cfg.targetValue) {
                      fill = 'var(--md-error)';
                    } else {
                      fill = 'var(--md-primary)';
                    }

                    const barOpacity = pt.isFocused ? 1 : isHovered ? 0.92 : pt.isPrevious ? 0.72 : 0.42;

                    return (
                      <g
                        key={pt.bucket.key}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onClick={() => {
                          onClose();
                          request.onOpenExplorer(pt.bucket.key, granularity, pt.bucket);
                        }}
                      >
                        {/* Generous invisible hit area */}
                        <rect
                          x={padL + idx * barSlot}
                          y={padT}
                          width={barSlot}
                          height={chartH + padB}
                          fill="transparent"
                        />

                        {/* Bar */}
                        {pt.value !== null && (
                          <rect
                            x={x}
                            y={y}
                            width={barW}
                            height={h}
                            rx={6}
                            fill={fill}
                            fillOpacity={barOpacity}
                            stroke={pt.isFocused || isHovered ? fill : 'none'}
                            strokeWidth={pt.isFocused ? 1.5 : 0}
                            className="transition-opacity"
                          />
                        )}

                        {/* Value label above bar */}
                        <text
                          x={cx}
                          y={Math.max(12, y - 6)}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight={pt.isFocused ? '700' : '500'}
                          className={`font-mono ${
                            pt.isFocused ? 'fill-md-on-surface' : 'fill-md-on-surface-variant'
                          }`}
                        >
                          {pt.value !== null ? formatMetricValue(pt.value, cfg.unit) : '—'}
                        </text>

                        {/* X-axis label */}
                        <text
                          x={cx}
                          y={svgH - 12}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={pt.isFocused ? '700' : '400'}
                          className={
                            pt.isFocused ? 'fill-md-primary font-mono' : 'fill-md-on-surface-variant font-mono'
                          }
                        >
                          {pt.axisLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Hover Tooltip */}
                {activeHover && (
                  <div className="pointer-events-none absolute top-2 right-2 z-10 rounded-xl bg-md-tooltip-bg text-md-tooltip-fg border border-md-tooltip-border shadow-lg px-3.5 py-2.5 text-xs space-y-1 min-w-[180px]">
                    <div className="font-semibold flex items-center justify-between gap-2">
                      <span>{activeHover.bucket.label}</span>
                      {activeHover.isFocused && (
                        <span className="text-[10px] uppercase tracking-wider text-md-tooltip-info">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-sm font-bold">
                      {formatMetricValue(activeHover.value, cfg.unit)}
                      {activeHover.deltaPct !== null && (
                        <span className="ml-2 text-xs font-normal opacity-80">
                          ({activeHover.deltaPct >= 0 ? '+' : ''}
                          {activeHover.deltaPct.toFixed(1)}% vs prior)
                        </span>
                      )}
                    </div>
                    <div className="opacity-80">{activeHover.detailLine}</div>
                    <div className="text-[10px] opacity-65 pt-0.5">
                      Click bar to inspect tickets →
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Compact legend */}
            <div className="mt-2 pt-2 border-t border-md-outline-variant/40 flex flex-wrap items-center gap-4 text-xs text-md-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-md-primary" />
                Selected period
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-md-secondary/75" />
                Prior period
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-md-primary/45" />
                Earlier {granularity}s
              </span>
              <span className="ml-auto text-[11px] opacity-80">
                Click any bar to drill into tickets
              </span>
            </div>
          </div>

          {/* Compact period-by-period breakdown table */}
          {points.length > 0 && (
            <div className="rounded-2xl border border-md-outline-variant/60 overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-md-surface-container/60 text-md-on-surface-variant">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2">Period</th>
                    <th className="text-right font-semibold px-3 py-2">{cfg.shortLabel}</th>
                    <th className="text-right font-semibold px-3 py-2">vs Prior</th>
                    <th className="text-left font-semibold px-4 py-2 hidden sm:table-cell">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-outline-variant/40">
                  {[...points].reverse().map((pt) => (
                    <tr
                      key={pt.bucket.key}
                      onClick={() => {
                        onClose();
                        request.onOpenExplorer(pt.bucket.key, granularity, pt.bucket);
                      }}
                      className={`cursor-pointer hover:bg-md-surface-container/50 transition-colors ${
                        pt.isFocused ? 'bg-md-primary-container/35' : ''
                      }`}
                    >
                      <td className="px-4 py-2 font-medium text-md-on-surface">
                        {pt.bucket.label}
                        {pt.isFocused && (
                          <span className="ml-2 text-[10px] uppercase tracking-wider text-md-primary font-semibold">
                            Selected
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-md-on-surface">
                        {formatMetricValue(pt.value, cfg.unit)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {pt.deltaPct !== null ? (
                          <PercentChangeIndicator
                            pct={pt.deltaPct}
                            sentiment={cfg.sentiment}
                            suffix=""
                          />
                        ) : (
                          <span className="text-md-on-surface-variant">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-md-on-surface-variant hidden sm:table-cell">
                        {pt.detailLine}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-md-outline-variant/60 flex items-center justify-between gap-3 bg-md-surface-low/50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-full transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              request.onOpenExplorer(
                data.effectiveFocusKey ?? undefined,
                granularity,
                data.focusedPoint?.bucket
              );
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-full transition-all cursor-pointer"
          >
            <span>Inspect in Ticket Explorer</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
