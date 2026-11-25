import React, {useEffect, useId, useMemo, useState} from 'react';
import {
  detectSparklineAnomalies,
  type DailySparklinePoint,
  type SparklineAnomalyInfo,
  type SparklineDriverAttribution,
  type SparklinePolarity,
} from '../../utils/analytics';

export type DailySparklineTone = 'slate' | 'navy' | 'positive' | 'amber' | 'danger';

interface DailySparklineProps {
  points: DailySparklinePoint[];
  metricLabel: string;
  tone?: DailySparklineTone;
  polarity?: SparklinePolarity;
  size?: 'sm' | 'md';
  extraTitle?: string;
  className?: string;
}

interface DynamicAnomalyDetail {
  headline: string;
  summary: string;
  primaryDriverType: 'category' | 'agent' | 'general';
  causingCategory: SparklineDriverAttribution | null;
  causingAgent: SparklineDriverAttribution | null;
  topGroup: string | null;
  sampleSubjects: string[];
}

const anomalyDetailCache = new Map<string, DynamicAnomalyDetail>();

function buildLocalFallbackDetail(
  metricLabel: string,
  pt: DailySparklinePoint,
  anomaly: SparklineAnomalyInfo
): DynamicAnomalyDetail {
  const cat = anomaly.causingCategory;
  const ag = anomaly.causingAgent;
  const isDrop = anomaly.direction === 'below';
  const catMag = cat ? Math.abs(cat.deltaFromBaseline) : 0;
  const agMag = ag ? Math.abs(ag.deltaFromBaseline) : 0;
  const primaryDriverType: 'category' | 'agent' | 'general' =
    cat && catMag >= agMag ? 'category' : ag ? 'agent' : cat ? 'category' : 'general';

  let headline = `${metricLabel} deviated on ${pt.label}`;
  if (primaryDriverType === 'category' && cat) {
    headline = isDrop
      ? `Drop linked to ${cat.name} category`
      : `Deviation driven by ${cat.name} category`;
  } else if (primaryDriverType === 'agent' && ag) {
    const label = ag.name === 'Unassigned' ? 'Unassigned queue' : ag.name;
    headline = isDrop ? `Drop linked to ${label}` : `Deviation concentrated in ${label}`;
  }

  return {
    headline,
    summary: anomaly.reasonDetail,
    primaryDriverType,
    causingCategory: cat,
    causingAgent: ag,
    topGroup: anomaly.topGroup,
    sampleSubjects: anomaly.sampleSubjects,
  };
}

const TONE_CLASS: Record<DailySparklineTone, string> = {
  slate: 'text-slate-500 dark:text-slate-400',
  navy: 'text-sky-700/85 dark:text-sky-400/85',
  positive: 'text-emerald-700/85 dark:text-emerald-400/85',
  amber: 'text-amber-700/85 dark:text-amber-400/85',
  danger: 'text-red-700/85 dark:text-red-400/85',
};

const ANOMALY_DOT_CLASS: Record<SparklineAnomalyInfo['severity'], string> = {
  critical: 'fill-red-600 dark:fill-red-400',
  warning: 'fill-amber-500 dark:fill-amber-400',
  positive: 'fill-emerald-600 dark:fill-emerald-400',
  info: 'fill-sky-600 dark:fill-sky-400',
};

const ANOMALY_HALO_CLASS: Record<SparklineAnomalyInfo['severity'], string> = {
  critical: 'fill-red-500/20 dark:fill-red-400/25',
  warning: 'fill-amber-500/20 dark:fill-amber-400/25',
  positive: 'fill-emerald-500/20 dark:fill-emerald-400/25',
  info: 'fill-sky-500/20 dark:fill-sky-400/25',
};

const ANOMALY_TOOLTIP_TITLE_CLASS: Record<SparklineAnomalyInfo['severity'], string> = {
  critical: 'text-red-300',
  warning: 'text-amber-300',
  positive: 'text-emerald-300',
  info: 'text-sky-300',
};

const ANOMALY_CAPTION_CLASS: Record<SparklineAnomalyInfo['severity'], string> = {
  critical: 'text-red-600 dark:text-red-400',
  warning: 'text-amber-600 dark:text-amber-400',
  positive: 'text-emerald-600 dark:text-emerald-400',
  info: 'text-sky-600 dark:text-sky-400',
};

const SEVERITY_RANK: Record<SparklineAnomalyInfo['severity'], number> = {
  critical: 4,
  warning: 3,
  info: 2,
  positive: 1,
};

function inferPolarity(tone: DailySparklineTone, metricLabel: string): SparklinePolarity {
  const lower = metricLabel.toLowerCase();
  if (lower.includes('compliance') || lower.includes('sla rate') || lower.includes('resolved')) {
    return 'higher_better';
  }
  if (
    lower.includes('breach') ||
    lower.includes('resolution') ||
    lower.includes('response') ||
    lower.includes('backlog') ||
    lower.includes('open') ||
    lower.includes('aging') ||
    lower.includes('reopen') ||
    lower.includes('urgent')
  ) {
    return 'higher_worse';
  }
  if (tone === 'positive') return 'higher_better';
  if (tone === 'danger' || tone === 'amber') return 'higher_worse';
  return 'neutral';
}

function formatBandBound(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function formatSignedDelta(val: number): string {
  return val >= 0 ? `+${val.toFixed(1)}` : val.toFixed(1);
}

function buildSmoothLinePath(coords: Array<{x: number; y: number}>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)} L ${coords[1].x.toFixed(1)},${coords[1].y.toFixed(1)}`;
  }

  let d = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length - 1; i++) {
    const midX = (coords[i].x + coords[i + 1].x) / 2;
    const midY = (coords[i].y + coords[i + 1].y) / 2;
    d += ` Q ${coords[i].x.toFixed(1)},${coords[i].y.toFixed(1)} ${midX.toFixed(1)},${midY.toFixed(1)}`;
  }
  const last = coords[coords.length - 1];
  d += ` L ${last.x.toFixed(1)},${last.y.toFixed(1)}`;
  return d;
}

export const DailySparkline: React.FC<DailySparklineProps> = ({
  points,
  metricLabel,
  tone = 'slate',
  polarity,
  size = 'md',
  extraTitle,
  className = '',
}) => {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [fetchedDetail, setFetchedDetail] = useState<{
    cacheKey: string;
    detail: DynamicAnomalyDetail;
  } | null>(null);
  const [isFetchingDetail, setIsFetchingDetail] = useState<boolean>(false);

  const effectivePolarity = polarity ?? inferPolarity(tone, metricLabel);
  const analysis = useMemo(
    () => detectSparklineAnomalies(points, effectivePolarity),
    [points, effectivePolarity]
  );

  const hoveredPointRaw =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < points.length
      ? points[hoveredIdx]
      : null;
  const hoveredAnomalyRaw =
    hoveredIdx !== null ? (analysis.anomaliesByIndex.get(hoveredIdx) ?? null) : null;

  const anomalyCacheKey =
    hoveredPointRaw && hoveredAnomalyRaw
      ? `${metricLabel}|${hoveredPointRaw.key}|${hoveredPointRaw.value}|${hoveredAnomalyRaw.causingCategory?.name ?? ''}|${hoveredAnomalyRaw.causingAgent?.name ?? ''}`
      : null;

  useEffect(() => {
    if (!anomalyCacheKey || !hoveredPointRaw || !hoveredAnomalyRaw) {
      setIsFetchingDetail(false);
      return;
    }

    const cached = anomalyDetailCache.get(anomalyCacheKey);
    if (cached) {
      setFetchedDetail({cacheKey: anomalyCacheKey, detail: cached});
      setIsFetchingDetail(false);
      return;
    }

    const controller = new AbortController();
    setIsFetchingDetail(true);

    fetch('/api/sparkline-anomaly-detail', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      signal: controller.signal,
      body: JSON.stringify({
        metricLabel,
        pointKey: hoveredPointRaw.key,
        pointLabel: hoveredPointRaw.label,
        displayValue: hoveredPointRaw.displayValue,
        direction: hoveredAnomalyRaw.direction,
        zScore: hoveredAnomalyRaw.zScore,
        baselineMean: hoveredAnomalyRaw.baselineMean,
        expectedLow: hoveredAnomalyRaw.expectedLow,
        expectedHigh: hoveredAnomalyRaw.expectedHigh,
        pctDiff: hoveredAnomalyRaw.pctDiff,
        causingCategory: hoveredAnomalyRaw.causingCategory,
        causingAgent: hoveredAnomalyRaw.causingAgent,
        topGroup: hoveredAnomalyRaw.topGroup,
        sampleSubjects: hoveredAnomalyRaw.sampleSubjects,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: DynamicAnomalyDetail | null) => {
        if (controller.signal.aborted) return;
        const resolved =
          data && typeof data.headline === 'string' && typeof data.summary === 'string'
            ? data
            : buildLocalFallbackDetail(metricLabel, hoveredPointRaw, hoveredAnomalyRaw);
        anomalyDetailCache.set(anomalyCacheKey, resolved);
        setFetchedDetail({cacheKey: anomalyCacheKey, detail: resolved});
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const fallback = buildLocalFallbackDetail(
          metricLabel,
          hoveredPointRaw,
          hoveredAnomalyRaw
        );
        anomalyDetailCache.set(anomalyCacheKey, fallback);
        setFetchedDetail({cacheKey: anomalyCacheKey, detail: fallback});
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsFetchingDetail(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [anomalyCacheKey, metricLabel, hoveredPointRaw, hoveredAnomalyRaw]);

  if (points.length === 0) {
    return null;
  }

  const width = size === 'sm' ? 62 : 78;
  const height = size === 'sm' ? 20 : 24;
  const padX = 3;
  const padTop = 4;
  const padBottom = 3;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const baselineY = padTop + plotH;

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const spread = maxVal - minVal;
  const padRange = spread > 0 ? spread * 0.18 : Math.max(1, Math.abs(maxVal) * 0.2);
  const floorVal = spread > 0 ? Math.max(0, minVal - padRange) : 0;
  const ceilVal = spread > 0 ? maxVal + padRange * 0.15 : Math.max(1, maxVal * 2);
  const effectiveRange = Math.max(0.001, ceilVal - floorVal);

  const valueToY = (val: number) =>
    spread === 0 && maxVal === 0
      ? baselineY
      : spread === 0
        ? padTop + plotH / 2
        : padTop + plotH - ((val - floorVal) / effectiveRange) * plotH;

  const coords = points.map((pt, i) => {
    const x =
      points.length <= 1 ? padX + plotW / 2 : padX + (i / (points.length - 1)) * plotW;
    const y = valueToY(pt.value);
    return {x, y, pt};
  });

  const clampedBandLow = Math.max(floorVal, Math.min(ceilVal, analysis.bandLow));
  const clampedBandHigh = Math.max(floorVal, Math.min(ceilVal, analysis.bandHigh));
  const yBandTop = valueToY(clampedBandHigh);
  const yBandBottom = valueToY(clampedBandLow);
  const bandHeight = Math.max(0, yBandBottom - yBandTop);
  const showStatisticalBand = spread > 0 && points.length >= 4 && bandHeight > 0.5;

  const linePath = buildSmoothLinePath(coords);
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`
      : '';

  const summaryParts = points.map((p) => `${p.label}: ${p.displayValue}`).join(' · ');
  const summaryTitle = `${metricLabel} (7-day trend): ${summaryParts}${extraTitle ? ` · ${extraTitle}` : ''}`;

  const hoveredPoint = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const hoveredAnomaly =
    hoveredIdx !== null ? (analysis.anomaliesByIndex.get(hoveredIdx) ?? null) : null;
  const activeDetail =
    hoveredPoint && hoveredAnomaly
      ? fetchedDetail && fetchedDetail.cacheKey === anomalyCacheKey
        ? fetchedDetail.detail
        : buildLocalFallbackDetail(metricLabel, hoveredPoint.pt, hoveredAnomaly)
      : null;

  const sliceW = width / Math.max(1, coords.length);

  let topSeverity: SparklineAnomalyInfo['severity'] | null = null;
  for (const info of analysis.anomaliesByIndex.values()) {
    if (!topSeverity || SEVERITY_RANK[info.severity] > SEVERITY_RANK[topSeverity]) {
      topSeverity = info.severity;
    }
  }

  return (
    <span
      className={`relative inline-flex flex-col items-end gap-0.5 shrink-0 select-none ${className}`}
      onMouseLeave={() => setHoveredIdx(null)}
    >
      {hoveredPoint && (
        <span
          role="status"
          className={`pointer-events-none absolute right-0 bottom-full mb-2 bg-slate-900 dark:bg-slate-950 text-slate-100 border border-slate-700 rounded-xl px-3 py-2.5 shadow-xl z-50 text-left block whitespace-normal ${
            hoveredAnomaly ? 'w-72' : 'w-56'
          }`}
        >
          <span className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-white truncate">
              {hoveredPoint.pt.label} · {metricLabel}
            </span>
            <span className="font-mono tabular-nums font-semibold text-white shrink-0">
              {hoveredPoint.pt.displayValue}
            </span>
          </span>

          {hoveredAnomaly && activeDetail ? (
            <>
              <span
                className={`mt-1 flex items-center justify-between gap-2 text-[11px] font-medium leading-snug ${ANOMALY_TOOLTIP_TITLE_CLASS[hoveredAnomaly.severity]}`}
              >
                <span>{hoveredAnomaly.reasonTitle}</span>
                <span className="font-mono tabular-nums text-[10px] text-slate-400">
                  {hoveredAnomaly.zScore >= 0
                    ? `+${hoveredAnomaly.zScore}`
                    : hoveredAnomaly.zScore}
                  σ
                </span>
              </span>

              <span className="mt-1.5 pt-1.5 border-t border-slate-800 block space-y-1">
                <span className="block text-[11px] font-semibold text-white leading-snug">
                  {activeDetail.headline}
                </span>
                <span className="block text-[10px] leading-relaxed text-slate-300">
                  {isFetchingDetail && (!fetchedDetail || fetchedDetail.cacheKey !== anomalyCacheKey)
                    ? 'Inspecting day drivers…'
                    : activeDetail.summary}
                </span>

                {(activeDetail.causingCategory || activeDetail.causingAgent || activeDetail.topGroup) && (
                  <span className="pt-1 block space-y-0.5 text-[10px] font-mono tabular-nums text-slate-300">
                    {activeDetail.causingCategory && (
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-400">Category</span>
                        <span className="text-slate-100 truncate">
                          {activeDetail.causingCategory.name} ({activeDetail.causingCategory.count},{' '}
                          {formatSignedDelta(activeDetail.causingCategory.deltaFromBaseline)})
                        </span>
                      </span>
                    )}
                    {activeDetail.causingAgent && (
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-400">Agent</span>
                        <span className="text-slate-100 truncate">
                          {activeDetail.causingAgent.name} ({activeDetail.causingAgent.count},{' '}
                          {formatSignedDelta(activeDetail.causingAgent.deltaFromBaseline)})
                        </span>
                      </span>
                    )}
                    {activeDetail.topGroup && (
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-400">Group</span>
                        <span className="text-slate-200 truncate">{activeDetail.topGroup}</span>
                      </span>
                    )}
                  </span>
                )}

                {activeDetail.sampleSubjects.length > 0 && (
                  <span className="pt-1 border-t border-slate-800/80 block text-[10px] text-slate-400 truncate">
                    {activeDetail.sampleSubjects[0]}
                  </span>
                )}

                <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                  Expected {formatBandBound(hoveredAnomaly.expectedLow)}–
                  {formatBandBound(hoveredAnomaly.expectedHigh)} · 7d avg{' '}
                  {hoveredAnomaly.baselineMean}
                </span>
              </span>
            </>
          ) : (
            <>
              <span className="mt-1 block text-[10px] leading-snug text-slate-300">
                Within expected range ({formatBandBound(analysis.bandLow)}–
                {formatBandBound(analysis.bandHigh)})
              </span>
              {hoveredPoint.pt.topCategory && (
                <span className="mt-0.5 block text-[10px] leading-snug text-slate-400 truncate">
                  Top: {hoveredPoint.pt.topCategory.name} ({hoveredPoint.pt.topCategory.count})
                  {hoveredPoint.pt.topAgent ? ` · ${hoveredPoint.pt.topAgent.name}` : ''}
                </span>
              )}
            </>
          )}
        </span>
      )}

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={summaryTitle}
        className={`block overflow-visible ${TONE_CLASS[tone]}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.14} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0.01} />
          </linearGradient>
        </defs>

        {showStatisticalBand && (
          <rect
            x={padX}
            y={yBandTop}
            width={plotW}
            height={bandHeight}
            rx={1}
            className="fill-slate-400/12 dark:fill-slate-400/10"
          />
        )}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.35}
            strokeOpacity={hoveredIdx !== null ? 0.95 : 0.72}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => {
          const isLast = idx === coords.length - 1;
          const isHovered = hoveredIdx === idx;
          const anomaly = analysis.anomaliesByIndex.get(idx) ?? null;

          return (
            <g key={c.pt.key} onMouseEnter={() => setHoveredIdx(idx)}>
              <rect
                x={idx * sliceW}
                y={0}
                width={sliceW}
                height={height}
                fill="transparent"
              />
              {isHovered && (
                <line
                  x1={c.x}
                  y1={padTop}
                  x2={c.x}
                  y2={baselineY}
                  stroke="currentColor"
                  strokeOpacity={0.3}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              )}
              {anomaly ? (
                <>
                  {isHovered && (
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r={4.2}
                      className={ANOMALY_HALO_CLASS[anomaly.severity]}
                    />
                  )}
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isHovered ? 3.2 : 2.5}
                    className={`${ANOMALY_DOT_CLASS[anomaly.severity]} stroke-white dark:stroke-[#0F1B2E]`}
                    strokeWidth={1}
                  />
                </>
              ) : (
                (isHovered || (isLast && hoveredIdx === null)) && (
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isHovered ? 2.4 : 1.7}
                    fill="currentColor"
                    className={isHovered ? 'stroke-white dark:stroke-[#0F1B2E]' : 'opacity-80'}
                    strokeWidth={isHovered ? 1 : 0}
                  />
                )
              )}
            </g>
          );
        })}
      </svg>

      <span className="text-[10px] leading-none font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
        {hoveredPoint ? (
          <>
            {hoveredPoint.pt.label}:{' '}
            <strong className="font-medium text-slate-600 dark:text-slate-300">
              {hoveredPoint.pt.displayValue}
            </strong>
            {hoveredAnomaly && (
              <span className={`ml-1 font-sans ${ANOMALY_CAPTION_CLASS[hoveredAnomaly.severity]}`}>
                · outlier
              </span>
            )}
          </>
        ) : analysis.anomalyCount > 0 && topSeverity ? (
          <>
            7d ·{' '}
            <span className={ANOMALY_CAPTION_CLASS[topSeverity]}>
              {analysis.anomalyCount} {analysis.anomalyCount === 1 ? 'outlier' : 'outliers'}
            </span>
          </>
        ) : (
          '7d'
        )}
      </span>
    </span>
  );
};

