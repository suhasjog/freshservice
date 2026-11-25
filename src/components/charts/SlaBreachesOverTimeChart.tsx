import React, {useMemo, useState} from 'react';
import {Filter} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildSlaBreachPointsForPeriod,
  buildSlaBreachSeriesFromBuckets,
  computePercentChange,
  percentile,
  slicePeriodWindow,
  type SlaBreachPoint,
} from '../../utils/analytics';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {getDefaultWindowSize} from '../ui/PeriodWindowControl';

interface SlaBreachesOverTimeChartProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  activeBucket: PeriodBucket | null;
  previousBucket: PeriodBucket | null;
  selectedPeriodKey: string | null;
  scopeMode: 'period' | 'all';
  comparePreviousPeriod: boolean;
  windowSize: number;
  windowOffset: number;
  onSelectPeriod: (periodKey: string) => void;
  onDrillToExplorer: (filters: {
    periodKey?: string;
    slaOnly?: 'all' | 'breached';
  }) => void;
}

type SlaChartViewMode = 'selected' | 'multi';

export const SlaBreachesOverTimeChart: React.FC<SlaBreachesOverTimeChartProps> = ({
  tickets,
  buckets,
  granularity,
  activeBucket,
  previousBucket,
  selectedPeriodKey,
  scopeMode,
  comparePreviousPeriod,
  windowSize,
  windowOffset,
  onSelectPeriod,
  onDrillToExplorer,
}) => {
  const [viewMode, setViewMode] = useState<SlaChartViewMode>('selected');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const effectiveMode: SlaChartViewMode =
    scopeMode === 'all' || !activeBucket ? 'multi' : viewMode;

  const effectiveWindowSize = windowSize || getDefaultWindowSize(granularity);
  const windowSlice = useMemo(
    () => slicePeriodWindow(buckets, effectiveWindowSize, windowOffset),
    [buckets, effectiveWindowSize, windowOffset]
  );

  const primaryPoints = useMemo<SlaBreachPoint[]>(() => {
    if (effectiveMode === 'selected' && activeBucket) {
      return buildSlaBreachPointsForPeriod(activeBucket, granularity);
    }
    return buildSlaBreachSeriesFromBuckets(windowSlice.visible);
  }, [effectiveMode, activeBucket, granularity, windowSlice.visible]);

  const comparisonPoints = useMemo<Array<SlaBreachPoint | null>>(() => {
    if (!comparePreviousPeriod) return [];
    if (effectiveMode === 'selected') {
      if (!previousBucket) return [];
      const prevSub = buildSlaBreachPointsForPeriod(previousBucket, granularity);
      return primaryPoints.map((_, i) => prevSub[i] ?? null);
    }
    return windowSlice.visible.map((_, i) => {
      const globalIdx = windowSlice.startIdx + i;
      if (globalIdx <= 0) return null;
      return buildSlaBreachSeriesFromBuckets([buckets[globalIdx - 1]])[0] ?? null;
    });
  }, [
    comparePreviousPeriod,
    effectiveMode,
    previousBucket,
    granularity,
    primaryPoints,
    windowSlice.visible,
    windowSlice.startIdx,
    buckets,
  ]);

  // Scope responsiveness summary metrics
  const summaryStats = useMemo(() => {
    const scopeTickets =
      effectiveMode === 'selected' && activeBucket
        ? activeBucket.tickets
        : windowSlice.visible.flatMap((b) => b.tickets);

    const prevTickets =
      comparePreviousPeriod && effectiveMode === 'selected' && previousBucket
        ? previousBucket.tickets
        : comparePreviousPeriod && effectiveMode === 'multi' && windowSlice.visible.length >= 2
          ? buckets
              .slice(
                Math.max(0, windowSlice.startIdx - windowSlice.visible.length),
                windowSlice.startIdx
              )
              .flatMap((b) => b.tickets)
          : null;

    const calcMetrics = (list: TicketRecord[]) => {
      const total = list.length;
      const breached = list.filter((t) => t.slaBreached);
      const urgentHighBreached = breached.filter(
        (t) => t.priority === 'Urgent' || t.priority === 'High'
      ).length;
      const breachRatePct =
        total > 0 ? Number(((breached.length / total) * 100).toFixed(1)) : 0;
      const allFr = list
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const breachedFr = breached
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((v): v is number => v !== null && Number.isFinite(v));
      return {
        total,
        breachedCount: breached.length,
        urgentHighBreached,
        breachRatePct,
        medianFrMin: Math.round(percentile(allFr, 0.5)),
        breachedFrMin: Math.round(percentile(breachedFr, 0.5)),
      };
    };

    const current = calcMetrics(scopeTickets);
    const prev = prevTickets && prevTickets.length > 0 ? calcMetrics(prevTickets) : null;
    const peakPoint =
      [...primaryPoints].sort(
        (a, b) => b.breachedCount - a.breachedCount || b.breachRatePct - a.breachRatePct
      )[0] ?? null;

    return {
      current,
      prev,
      breachDelta: prev ? computePercentChange(current.breachedCount, prev.breachedCount) : null,
      rateDelta: prev ? computePercentChange(current.breachRatePct, prev.breachRatePct) : null,
      peakPoint: peakPoint && peakPoint.breachedCount > 0 ? peakPoint : null,
    };
  }, [
    effectiveMode,
    activeBucket,
    previousBucket,
    windowSlice.visible,
    windowSlice.startIdx,
    buckets,
    comparePreviousPeriod,
    primaryPoints,
  ]);

  if (tickets.length === 0 || primaryPoints.length === 0) {
    return (
      <section
        aria-label="SLA Breaches Over Time"
        className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6"
      >
        <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
          SLA Breaches Over Time
        </h2>
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No ticket records available in the active scope to plot SLA violation trends.
        </div>
      </section>
    );
  }

  const width = 920;
  const height = 278;
  const padLeft = 42;
  const padRight = 46;
  const padTop = 22;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxBreaches = Math.max(
    4,
    ...primaryPoints.map((p, i) =>
      Math.max(p.breachedCount, comparisonPoints[i]?.breachedCount ?? 0)
    )
  );
  const yMaxCount = maxBreaches <= 8 ? Math.ceil(maxBreaches / 2) * 2 : Math.ceil(maxBreaches / 4) * 4;

  const maxRate = Math.max(
    15,
    ...primaryPoints.map((p) => p.breachRatePct),
    ...comparisonPoints.map((p) => p?.breachRatePct ?? 0)
  );
  const yMaxRate = Math.min(100, Math.ceil(maxRate / 10) * 10);

  const stepX = plotW / primaryPoints.length;
  const barWidth = Math.min(26, Math.max(5, stepX * 0.56));

  const yForCount = (val: number) => padTop + plotH - (val / yMaxCount) * plotH;
  const yForRate = (pct: number) =>
    padTop + plotH - (Math.min(yMaxRate, Math.max(0, pct)) / yMaxRate) * plotH;

  const ratePolyline = primaryPoints
    .map((p, i) => `${padLeft + stepX * i + stepX / 2},${yForRate(p.breachRatePct)}`)
    .join(' ');

  const prevOverlayNodes = comparePreviousPeriod
    ? primaryPoints
        .map((p, i) => {
          const prev = comparisonPoints[i];
          if (!prev) return null;
          return {
            key: p.key,
            idx: i,
            cx: padLeft + stepX * i + stepX / 2,
            yCount: yForCount(prev.breachedCount),
            prev,
          };
        })
        .filter((n): n is NonNullable<typeof n> => n !== null)
    : [];

  const prevCountPolyline = prevOverlayNodes.map((n) => `${n.cx},${n.yCount}`).join(' ');

  const labelStride = Math.max(1, Math.ceil(primaryPoints.length / 12));
  const hovered = hoveredIdx !== null ? primaryPoints[hoveredIdx] : null;
  const hoveredPrev =
    hoveredIdx !== null && comparePreviousPeriod ? comparisonPoints[hoveredIdx] ?? null : null;

  const subIntervalNoun = granularity === 'quarter' ? 'Weekly' : 'Daily';
  const windowSummaryLabel =
    effectiveMode === 'selected' && activeBucket
      ? `${subIntervalNoun} SLA violations & breach rate within ${activeBucket.label}`
      : `SLA violations & breach rate across ${primaryPoints.length} ${granularity}s`;

  const drillTargetPeriodKey =
    effectiveMode === 'selected' && activeBucket ? activeBucket.key : undefined;

  return (
    <section
      aria-label="SLA Breaches Over Time"
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            SLA Breaches Over Time
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {windowSummaryLabel}
            {comparePreviousPeriod && prevOverlayNodes.length > 0
              ? ' · Dashed line overlays previous period breaches'
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {scopeMode === 'period' && activeBucket && (
            <div
              role="group"
              aria-label="SLA breaches time scale"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
            >
              <button
                type="button"
                onClick={() => {
                  setViewMode('selected');
                  setHoveredIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveMode === 'selected'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {activeBucket.label} ({subIntervalNoun})
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('multi');
                  setHoveredIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveMode === 'multi'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Multi-{granularity.charAt(0).toUpperCase() + granularity.slice(1)} Trend
              </button>
            </div>
          )}

          {summaryStats.current.breachedCount > 0 && (
            <button
              type="button"
              onClick={() =>
                onDrillToExplorer({
                  periodKey: drillTargetPeriodKey,
                  slaOnly: 'breached',
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B91C1C] dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 hover:bg-red-100/80 dark:hover:bg-red-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5" />
              Inspect {summaryStats.current.breachedCount} Breached
            </button>
          )}
        </div>
      </div>

      {/* Unboxed Responsiveness & Violation Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">SLA Violations</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span
              className={`text-lg font-bold font-mono tabular-nums ${
                summaryStats.current.breachedCount > 0
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summaryStats.current.breachedCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summaryStats.current.urgentHighBreached} Urgent/High
            </span>
          </div>
          {summaryStats.prev && (
            <div className="mt-0.5 text-[11px]">
              <PercentChangeIndicator
                pct={summaryStats.breachDelta}
                sentiment="lower_better"
                suffix="from previous"
                fallbackText={`Prev: ${summaryStats.prev.breachedCount}`}
              />
            </div>
          )}
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">SLA Breach Rate</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span
              className={`text-lg font-bold font-mono tabular-nums ${
                summaryStats.current.breachRatePct > 10
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : summaryStats.current.breachRatePct > 5
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summaryStats.current.breachRatePct}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              of {summaryStats.current.total} tickets
            </span>
          </div>
          {summaryStats.prev && (
            <div className="mt-0.5 text-[11px]">
              <PercentChangeIndicator
                pct={summaryStats.rateDelta}
                sentiment="lower_better"
                suffix="from previous"
                fallbackText={`Prev: ${summaryStats.prev.breachRatePct}%`}
              />
            </div>
          )}
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Median First Response</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.current.medianFrMin}m
            </span>
            {summaryStats.current.breachedCount > 0 && (
              <span className="text-xs font-mono tabular-nums text-[#B91C1C] dark:text-red-400">
                {summaryStats.current.breachedFrMin}m on breached
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Responsiveness baseline
          </div>
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Peak Violation Window</div>
          {summaryStats.peakPoint ? (
            <button
              type="button"
              onClick={() => {
                if (effectiveMode === 'multi') {
                  onSelectPeriod(summaryStats.peakPoint!.periodKey);
                } else {
                  onDrillToExplorer({
                    periodKey: summaryStats.peakPoint!.periodKey,
                    slaOnly: 'breached',
                  });
                }
              }}
              className="mt-0.5 text-sm font-semibold text-[#0B2545] dark:text-sky-300 hover:text-[#B91C1C] dark:hover:text-red-400 truncate block max-w-full text-left cursor-pointer"
            >
              {summaryStats.peakPoint.label}{' '}
              <span className="font-mono tabular-nums text-xs text-[#B91C1C] dark:text-red-400">
                ({summaryStats.peakPoint.breachedCount} · {summaryStats.peakPoint.breachRatePct}%)
              </span>
            </button>
          ) : (
            <div className="mt-0.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              Zero violations
            </div>
          )}
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Target ceiling ≤ 10% breach rate
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 dark:bg-red-500 inline-block" />
            Urgent / High Breaches
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 dark:bg-amber-500 inline-block" />
            Medium / Low Breaches
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#0B2545] dark:bg-sky-400 inline-block" />
            Breach Rate % (right axis)
          </span>
          {comparePreviousPeriod && prevOverlayNodes.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true">
                <line
                  x1="0"
                  y1="3"
                  x2="18"
                  y2="3"
                  className="stroke-slate-500 dark:stroke-slate-300"
                  strokeWidth="1.75"
                  strokeDasharray="4 3"
                />
              </svg>
              Prev Period Breaches
            </span>
          )}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {effectiveMode === 'multi'
            ? `Click any ${granularity} bar to focus period`
            : 'Click any interval bar to inspect breached tickets'}
        </span>
      </div>

      {/* SVG Dual-Axis Breach Count + Breach Rate Chart */}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible select-none">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
          const countLabel = Math.round(yMaxCount * t);
          const rateLabel = Math.round(yMaxRate * t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {countLabel}
              </text>
              <text
                x={width - padRight + 8}
                y={y + 4}
                textAnchor="start"
                className="fill-sky-800/75 dark:fill-sky-400/80 text-[10px] font-mono tabular-nums"
              >
                {rateLabel}%
              </text>
            </g>
          );
        })}

        {/* 10% SLA Breach Rate Ceiling Reference Line */}
        {10 <= yMaxRate && (
          <g>
            <line
              x1={padLeft}
              y1={yForRate(10)}
              x2={width - padRight}
              y2={yForRate(10)}
              stroke="#DC2626"
              strokeWidth="1"
              strokeDasharray="4 4"
              strokeOpacity="0.45"
            />
            <text
              x={width - padRight - 4}
              y={yForRate(10) - 4}
              textAnchor="end"
              className="fill-red-600/80 dark:fill-red-400/80 text-[9px] font-mono tabular-nums"
            >
              10% breach threshold
            </text>
          </g>
        )}

        {/* Bars per interval */}
        {primaryPoints.map((p, i) => {
          const centerX = padLeft + stepX * i + stepX / 2;
          const isSelected = effectiveMode === 'multi' && p.periodKey === selectedPeriodKey;
          const isHovered = i === hoveredIdx;
          const showLabel =
            primaryPoints.length <= 14 ||
            i % labelStride === 0 ||
            i === primaryPoints.length - 1 ||
            isSelected ||
            isHovered;

          const uhHeight = (p.urgentHighBreaches / yMaxCount) * plotH;
          const mlHeight = (p.mediumLowBreaches / yMaxCount) * plotH;
          const totalBarHeight = uhHeight + mlHeight;
          const uhY = padTop + plotH - uhHeight;
          const mlY = uhY - mlHeight;

          return (
            <g
              key={p.key}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => {
                if (effectiveMode === 'multi') {
                  onSelectPeriod(p.periodKey);
                } else {
                  onDrillToExplorer({
                    periodKey: p.periodKey,
                    slaOnly: p.breachedCount > 0 ? 'breached' : 'all',
                  });
                }
              }}
            >
              <rect
                x={padLeft + stepX * i + 1.5}
                y={padTop}
                width={Math.max(8, stepX - 3)}
                height={plotH}
                rx={4}
                className={
                  isSelected
                    ? 'fill-sky-100 dark:fill-sky-900/45'
                    : isHovered
                      ? 'fill-slate-100 dark:fill-slate-800/70'
                      : 'fill-transparent'
                }
                opacity={isSelected ? 0.65 : isHovered ? 0.85 : 0}
              />

              {p.breachedCount === 0 ? (
                <rect
                  x={centerX - barWidth / 2}
                  y={padTop + plotH - 2}
                  width={barWidth}
                  height={2}
                  rx={1}
                  className="fill-slate-200 dark:fill-slate-700"
                />
              ) : (
                <>
                  {p.urgentHighBreaches > 0 && (
                    <rect
                      x={centerX - barWidth / 2}
                      y={uhY}
                      width={barWidth}
                      height={Math.max(2, uhHeight)}
                      rx={p.mediumLowBreaches === 0 ? 2 : 0}
                      className="fill-red-600 dark:fill-red-500"
                      opacity={isSelected || isHovered || !selectedPeriodKey ? 0.96 : 0.82}
                    />
                  )}
                  {p.mediumLowBreaches > 0 && (
                    <rect
                      x={centerX - barWidth / 2}
                      y={mlY}
                      width={barWidth}
                      height={Math.max(2, mlHeight)}
                      rx={2}
                      className="fill-amber-500 dark:fill-amber-400"
                      opacity={isSelected || isHovered || !selectedPeriodKey ? 0.94 : 0.8}
                    />
                  )}
                  {totalBarHeight >= 10 && stepX >= 22 && (
                    <text
                      x={centerX}
                      y={Math.max(padTop + 9, padTop + plotH - totalBarHeight - 4)}
                      textAnchor="middle"
                      className="fill-slate-600 dark:fill-slate-300 text-[9px] font-mono tabular-nums pointer-events-none"
                    >
                      {p.breachedCount}
                    </text>
                  )}
                </>
              )}

              {showLabel && (
                <text
                  x={centerX}
                  y={height - 14}
                  textAnchor="middle"
                  className={`text-[10px] font-mono tabular-nums ${
                    isSelected
                      ? 'fill-sky-800 dark:fill-sky-300 font-semibold'
                      : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {p.shortLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Breach Rate % Polyline */}
        {primaryPoints.length > 1 && (
          <polyline
            fill="none"
            className="stroke-[#0B2545] dark:stroke-sky-400 pointer-events-none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={ratePolyline}
          />
        )}

        {/* Breach Rate Points */}
        {primaryPoints.map((p, i) => {
          const cx = padLeft + stepX * i + stepX / 2;
          const cy = yForRate(p.breachRatePct);
          const isSelected = effectiveMode === 'multi' && p.periodKey === selectedPeriodKey;
          return (
            <circle
              key={`rate-${p.key}`}
              cx={cx}
              cy={cy}
              r={isSelected || i === hoveredIdx ? 4.2 : 2.6}
              className={`stroke-white dark:stroke-[#0F1B2E] pointer-events-none ${
                p.breachRatePct > 10
                  ? 'fill-red-600 dark:fill-red-400'
                  : 'fill-[#0B2545] dark:fill-sky-400'
              }`}
              strokeWidth="1.5"
            />
          );
        })}

        {/* Previous Period Dashed Comparison Overlay */}
        {comparePreviousPeriod && prevOverlayNodes.length > 0 && (
          <g className="pointer-events-none">
            {prevOverlayNodes.length > 1 && (
              <polyline
                fill="none"
                className="stroke-slate-500 dark:stroke-slate-300"
                strokeWidth="1.75"
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={prevCountPolyline}
              />
            )}
            {prevOverlayNodes.map((n) => (
              <circle
                key={`prev-pt-${n.key}`}
                cx={n.cx}
                cy={n.yCount}
                r={n.idx === hoveredIdx ? 3.8 : 2.4}
                className="fill-white dark:fill-[#0F1B2E] stroke-slate-500 dark:stroke-slate-300"
                strokeWidth="1.4"
              />
            ))}
          </g>
        )}
      </svg>

      {/* Interactive Interval Detail Bar */}
      {hovered && (
        <div className="px-3 py-2 bg-slate-900 dark:bg-slate-950 dark:border dark:border-slate-700 text-slate-100 rounded-lg text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="font-medium">
              {hovered.label}{' '}
              <span className="text-slate-400 font-normal">({hovered.rangeLabel})</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              <span>Tickets: {hovered.totalTickets}</span>
              <span className={hovered.breachedCount > 0 ? 'text-red-300 font-semibold' : ''}>
                Breaches: {hovered.breachedCount} ({hovered.urgentHighBreaches} U/H,{' '}
                {hovered.mediumLowBreaches} M/L)
              </span>
              <span>Breach Rate: {hovered.breachRatePct}%</span>
              <span>Median First Resp: {hovered.medianFirstResponseMinutes}m</span>
            </div>
          </div>
          {hoveredPrev && (
            <div className="text-[11px] pt-1 border-t border-slate-700/80 flex flex-wrap items-center justify-between gap-3 text-slate-300">
              <span className="font-medium text-sky-300">
                vs Previous ({hoveredPrev.label})
              </span>
              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                {(() => {
                  const diff = hovered.breachedCount - hoveredPrev.breachedCount;
                  const rateDiff = Number(
                    (hovered.breachRatePct - hoveredPrev.breachRatePct).toFixed(1)
                  );
                  return (
                    <>
                      <span>
                        Prev Breaches: {hoveredPrev.breachedCount} (
                        <span className={diff <= 0 ? 'text-emerald-300' : 'text-red-300'}>
                          {diff >= 0 ? `+${diff}` : diff}
                        </span>
                        )
                      </span>
                      <span>
                        Prev Rate: {hoveredPrev.breachRatePct}% (
                        <span className={rateDiff <= 0 ? 'text-emerald-300' : 'text-red-300'}>
                          {rateDiff >= 0 ? `+${rateDiff}` : rateDiff} pts
                        </span>
                        )
                      </span>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
