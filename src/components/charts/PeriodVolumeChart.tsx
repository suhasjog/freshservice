import React, {useMemo, useState} from 'react';
import type {
  AnomalySensitivity,
  Granularity,
  PeriodBucket,
  VolumeAnomaly,
} from '../../types/ticket';
import {detectPeriodAnomalies, formatHours, slicePeriodWindow} from '../../utils/analytics';
import {getDefaultWindowSize} from '../ui/PeriodWindowControl';

interface PeriodVolumeChartProps {
  buckets: PeriodBucket[];
  granularity: Granularity;
  selectedPeriodKey: string | null;
  onSelectPeriod: (periodKey: string) => void;
  anomalyDetectionEnabled?: boolean;
  anomalySensitivity?: AnomalySensitivity;
  comparePreviousPeriod?: boolean;
  windowSize?: number;
  windowOffset?: number;
  onOpenSettings?: () => void;
}

export const PeriodVolumeChart: React.FC<PeriodVolumeChartProps> = ({
  buckets,
  granularity,
  selectedPeriodKey,
  onSelectPeriod,
  anomalyDetectionEnabled = true,
  anomalySensitivity = 'standard',
  comparePreviousPeriod = false,
  windowSize,
  windowOffset = 0,
  onOpenSettings,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showAnnotations, setShowAnnotations] = useState<boolean>(true);

  const effectiveWindowSize = windowSize ?? getDefaultWindowSize(granularity);
  const {visible, startIdx: visibleOffset} = useMemo(
    () => slicePeriodWindow(buckets, effectiveWindowSize, windowOffset),
    [buckets, effectiveWindowSize, windowOffset]
  );

  const prevBucketsForVisible = useMemo(
    () =>
      visible.map((_, i) => {
        const globalIdx = visibleOffset + i;
        return globalIdx > 0 ? buckets[globalIdx - 1] : null;
      }),
    [buckets, visible, visibleOffset]
  );

  const anomalies = useMemo(
    () => (anomalyDetectionEnabled ? detectPeriodAnomalies(visible, anomalySensitivity) : []),
    [visible, anomalyDetectionEnabled, anomalySensitivity]
  );
  const anomalyByKey = useMemo(() => {
    const map = new Map<string, VolumeAnomaly>();
    for (const a of anomalies) map.set(a.periodKey, a);
    return map;
  }, [anomalies]);

  if (buckets.length === 0) {
    return (
      <div className="h-72 flex items-center justify-center text-sm text-md-on-surface-variant">
        No ticket records match the active filter.
      </div>
    );
  }

  const hasVisibleAnnotations = anomalyDetectionEnabled && showAnnotations && anomalies.length > 0;
  const width = 920;
  const height = hasVisibleAnnotations ? 320 : 290;
  const padLeft = 44;
  const padRight = 46;
  const padTop = hasVisibleAnnotations ? 52 : 22;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxCount = Math.max(
    10,
    ...visible.map((b, i) => {
      const prev = comparePreviousPeriod ? prevBucketsForVisible[i] : null;
      return Math.max(b.createdCount, b.resolvedCount, prev ? prev.createdCount : 0);
    })
  );
  const yMax = Math.ceil(maxCount / 5) * 5;
  const stepX = plotW / visible.length;
  const barWidth = Math.min(20, Math.max(3.5, stepX * 0.34));

  const yForCount = (val: number) => padTop + plotH - (val / yMax) * plotH;
  const yForSla = (pct: number) =>
    padTop + plotH - ((Math.max(50, Math.min(100, pct)) - 50) / 50) * plotH;

  const slaPoints = visible
    .map((b, i) => {
      const cx = padLeft + stepX * i + stepX / 2;
      const cy = yForSla(b.slaCompliancePct);
      return `${cx},${cy}`;
    })
    .join(' ');

  const prevPointNodes = comparePreviousPeriod
    ? visible
        .map((b, i) => {
          const prev = prevBucketsForVisible[i];
          if (!prev) return null;
          const cx = padLeft + stepX * i + stepX / 2;
          return {
            key: b.key,
            idx: i,
            cx,
            createdY: yForCount(prev.createdCount),
            slaY: yForSla(prev.slaCompliancePct),
            prev,
          };
        })
        .filter((node): node is NonNullable<typeof node> => node !== null)
    : [];

  const prevCreatedPoints = prevPointNodes.map((n) => `${n.cx},${n.createdY}`).join(' ');
  const prevSlaPoints = prevPointNodes.map((n) => `${n.cx},${n.slaY}`).join(' ');

  const baselineAvg = anomalies[0]?.baselineAvg ?? null;

  // Compute staggered callout positions so adjacent anomaly labels never overlap
  const placedAnnotations: Array<{
    anomaly: VolumeAnomaly;
    idx: number;
    anchorX: number;
    anchorY: number;
    labelX: number;
    labelY: number;
    boxWidth: number;
  }> = [];

  if (hasVisibleAnnotations) {
    visible.forEach((b, i) => {
      const anomaly = anomalyByKey.get(b.key);
      if (!anomaly) return;
      const centerX = padLeft + stepX * i + stepX / 2;
      const anchorX = centerX - barWidth / 2 - 1.5;
      const anchorY = yForCount(b.createdCount);
      const boxWidth = Math.max(88, anomaly.shortTag.length * 6.2 + 16);
      const labelX = Math.max(
        padLeft + boxWidth / 2 + 2,
        Math.min(width - padRight - boxWidth / 2 - 2, anchorX)
      );

      // Default label row near top of chart, stagger down if overlapping horizontally with previous callout
      let labelY = 14;
      for (const prev of placedAnnotations) {
        if (Math.abs(prev.labelX - labelX) < (prev.boxWidth + boxWidth) / 2 + 6 && prev.labelY === labelY) {
          labelY = 33;
          break;
        }
      }
      placedAnnotations.push({anomaly, idx: i, anchorX, anchorY, labelX, labelY, boxWidth});
    });
  }

  const hovered = hoveredIdx !== null ? visible[hoveredIdx] : null;
  const hoveredPrev =
    hoveredIdx !== null && comparePreviousPeriod ? prevBucketsForVisible[hoveredIdx] : null;
  const hoveredAnomaly = hovered ? anomalyByKey.get(hovered.key) || null : null;

  return (
    <div className="relative select-none space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-md-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-md-primary inline-block" />
            Created
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-md-tertiary inline-block" />
            Resolved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-md-warning inline-block" />
            SLA % (right axis)
          </span>
          {comparePreviousPeriod && prevPointNodes.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 text-md-primary font-medium">
                <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true">
                  <line
                    x1="0"
                    y1="3"
                    x2="18"
                    y2="3"
                    className="stroke-md-primary"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                  />
                </svg>
                Prev Period Created
              </span>
              <span className="inline-flex items-center gap-1.5 text-md-warning">
                <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true">
                  <line
                    x1="0"
                    y1="3"
                    x2="18"
                    y2="3"
                    stroke="var(--md-warning)"
                    strokeWidth="1.75"
                    strokeDasharray="3 2.5"
                  />
                </svg>
                Prev Period SLA %
              </span>
            </>
          )}
          {anomalyDetectionEnabled && anomalies.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 text-md-error">
                <span className="w-2.5 h-2.5 rounded-xs bg-md-error inline-block" />
                High-Impact Incident
              </span>
              <span className="inline-flex items-center gap-1.5 text-md-accent">
                <span className="w-2.5 h-2.5 rounded-xs bg-md-accent inline-block" />
                Planned Change
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          {anomalyDetectionEnabled && anomalies.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAnnotations((prev) => !prev)}
              className={`px-3 py-1 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                showAnnotations
                  ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent'
                  : 'bg-md-surface-lowest text-md-on-surface-variant border-md-outline-variant hover:bg-md-surface-container'
              }`}
            >
              {showAnnotations ? `Hide Annotations (${anomalies.length})` : `Show Annotations (${anomalies.length})`}
            </button>
          )}
          {!anomalyDetectionEnabled && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs text-md-on-surface-variant hover:text-md-primary underline underline-offset-2 cursor-pointer"
            >
              Anomaly Detection Off · Enable in Settings
            </button>
          )}
          <span className="text-xs text-md-on-surface-variant">
            Click any {granularity} column to drill down
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {/* Horizontal Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
          const countLabel = Math.round(yMax * t);
          const slaLabel = Math.round(50 + 50 * t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className="stroke-md-outline-variant/50"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-md-on-surface-variant text-[10px] font-mono tabular-nums"
              >
                {countLabel}
              </text>
              <text
                x={width - padRight + 8}
                y={y + 4}
                textAnchor="start"
                className="fill-md-warning text-[10px] font-mono tabular-nums"
              >
                {slaLabel}%
              </text>
            </g>
          );
        })}

        {/* Baseline Mean Reference Line when Annotations Shown */}
        {hasVisibleAnnotations && baselineAvg !== null && (
          <g>
            <line
              x1={padLeft}
              y1={yForCount(baselineAvg)}
              x2={width - padRight}
              y2={yForCount(baselineAvg)}
              className="stroke-md-outline"
              strokeWidth="1"
              strokeDasharray="3 3"
              strokeOpacity="0.55"
            />
            <text
              x={padLeft + 4}
              y={yForCount(baselineAvg) - 4}
              className="fill-md-on-surface-variant text-[9px] font-mono tabular-nums"
            >
              Avg {Math.round(baselineAvg)}
            </text>
          </g>
        )}

        {/* 90% SLA Reference Dashed Line */}
        <line
          x1={padLeft}
          y1={yForSla(90)}
          x2={width - padRight}
          y2={yForSla(90)}
          stroke="var(--md-warning)"
          strokeDasharray="4 4"
          strokeOpacity={comparePreviousPeriod ? '0.28' : '0.45'}
        />

        {/* Period Bars */}
        {visible.map((b, i) => {
          const centerX = padLeft + stepX * i + stepX / 2;
          const isSelected = b.key === selectedPeriodKey;
          const isHovered = i === hoveredIdx;
          const anomaly =
            anomalyDetectionEnabled && showAnnotations ? anomalyByKey.get(b.key) : undefined;
          const createdH = (b.createdCount / yMax) * plotH;
          const resolvedH = (b.resolvedCount / yMax) * plotH;
          const labelStride = Math.max(1, Math.ceil(visible.length / 12));
          const showLabel =
            visible.length <= 12 ||
            i % labelStride === 0 ||
            i === visible.length - 1 ||
            isSelected ||
            Boolean(anomaly);

          const createdBarColor = anomaly
            ? anomaly.cause === 'high_impact_incident'
              ? 'var(--md-error)'
              : 'var(--md-accent)'
            : 'var(--md-primary)';

          return (
            <g
              key={b.key}
              className="cursor-pointer"
              onClick={() => onSelectPeriod(b.key)}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Hit area + active background highlight */}
              <rect
                x={padLeft + stepX * i + 2}
                y={padTop}
                width={Math.max(10, stepX - 4)}
                height={plotH}
                rx={6}
                className={
                  isSelected
                    ? 'fill-md-secondary-container'
                    : isHovered
                      ? 'fill-md-surface-container'
                      : anomaly
                        ? anomaly.cause === 'high_impact_incident'
                          ? 'fill-md-error-container'
                          : 'fill-md-accent-container'
                        : 'fill-transparent'
                }
                opacity={isSelected ? 0.55 : isHovered ? 0.8 : anomaly ? 0.45 : 0}
              />

              {/* Created Bar */}
              <rect
                x={centerX - barWidth - 1.5}
                y={yForCount(b.createdCount)}
                width={barWidth}
                height={Math.max(1, createdH)}
                rx={3}
                fill={createdBarColor}
                opacity={isSelected || isHovered || !selectedPeriodKey || anomaly ? 0.95 : 0.78}
              />

              {/* Resolved Bar */}
              <rect
                x={centerX + 1.5}
                y={yForCount(b.resolvedCount)}
                width={barWidth}
                height={Math.max(1, resolvedH)}
                rx={3}
                fill="var(--md-tertiary)"
                opacity={isSelected || isHovered || !selectedPeriodKey ? 0.92 : 0.72}
              />

              {/* X-axis Label */}
              {showLabel && (
                <text
                  x={centerX}
                  y={height - 16}
                  textAnchor="middle"
                  className={`text-[10px] font-mono tabular-nums ${
                    isSelected
                      ? 'fill-md-primary font-semibold'
                      : anomaly
                        ? anomaly.cause === 'high_impact_incident'
                          ? 'fill-md-error font-semibold'
                          : 'fill-md-accent font-semibold'
                        : 'fill-md-on-surface-variant'
                  }`}
                >
                  {granularity === 'week' ? b.key.slice(5) : b.label}
                </text>
              )}
            </g>
          );
        })}

        {/* SLA Compliance Polyline */}
        {visible.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--md-warning)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={slaPoints}
            className="pointer-events-none"
          />
        )}

        {/* SLA Points */}
        {visible.map((b, i) => {
          const cx = padLeft + stepX * i + stepX / 2;
          const cy = yForSla(b.slaCompliancePct);
          const isSelected = b.key === selectedPeriodKey;
          return (
            <circle
              key={`pt-${b.key}`}
              cx={cx}
              cy={cy}
              r={isSelected || i === hoveredIdx ? 4.5 : 3}
              fill={b.slaCompliancePct < 90 ? 'var(--md-error)' : 'var(--md-warning)'}
              className="stroke-md-surface-lowest pointer-events-none"
              strokeWidth="1.5"
            />
          );
        })}

        {/* Compare to Previous Period Dashed Overlays */}
        {comparePreviousPeriod && prevPointNodes.length > 0 && (
          <g className="pointer-events-none">
            {prevPointNodes.length > 1 && (
              <>
                <polyline
                  fill="none"
                  className="stroke-md-primary"
                  strokeWidth="2.2"
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={prevCreatedPoints}
                />
                <polyline
                  fill="none"
                  stroke="var(--md-warning)"
                  strokeWidth="1.75"
                  strokeDasharray="3 3"
                  strokeOpacity="0.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={prevSlaPoints}
                />
              </>
            )}
            {prevPointNodes.map((n) => {
              const isSelected = n.key === selectedPeriodKey;
              const isHovered = n.idx === hoveredIdx;
              return (
                <g key={`prev-${n.key}`}>
                  <circle
                    cx={n.cx}
                    cy={n.createdY}
                    r={isSelected || isHovered ? 4.2 : 2.8}
                    className="fill-md-surface-lowest stroke-md-primary"
                    strokeWidth="1.75"
                  />
                  <circle
                    cx={n.cx}
                    cy={n.slaY}
                    r={isSelected || isHovered ? 3.8 : 2.3}
                    className="fill-md-surface-lowest"
                    stroke="var(--md-warning)"
                    strokeWidth="1.4"
                    strokeOpacity="0.85"
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Visual Anomaly Callout Annotations */}
        {placedAnnotations.map(({anomaly, idx, anchorX, anchorY, labelX, labelY, boxWidth}) => {
          const isIncident = anomaly.cause === 'high_impact_incident';
          const strokeColor = isIncident ? 'var(--md-error)' : 'var(--md-accent)';
          const boxHeight = 16;
          const stemStartY = Math.max(labelY + boxHeight / 2 + 1, labelY + 8);
          const markerY = Math.max(padTop + 4, anchorY - 5);

          return (
            <g
              key={`anno-${anomaly.periodKey}`}
              className="cursor-pointer"
              onClick={() => onSelectPeriod(anomaly.periodKey)}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <line
                x1={anchorX}
                y1={stemStartY}
                x2={anchorX}
                y2={markerY}
                stroke={strokeColor}
                strokeWidth="1.2"
                strokeDasharray="2.5 2"
                strokeOpacity="0.85"
              />
              {anomaly.direction === 'spike' ? (
                <polygon
                  points={`${anchorX},${markerY - 4} ${anchorX - 4},${markerY + 3} ${anchorX + 4},${markerY + 3}`}
                  fill={strokeColor}
                />
              ) : (
                <polygon
                  points={`${anchorX},${markerY + 4} ${anchorX - 4},${markerY - 3} ${anchorX + 4},${markerY - 3}`}
                  fill={strokeColor}
                />
              )}
              <rect
                x={labelX - boxWidth / 2}
                y={labelY - boxHeight / 2}
                width={boxWidth}
                height={boxHeight}
                rx={6}
                className={
                  isIncident
                    ? 'fill-md-error-container'
                    : 'fill-md-accent-container'
                }
                stroke={strokeColor}
                strokeWidth="1"
              />
              <text
                x={labelX}
                y={labelY + 3.5}
                textAnchor="middle"
                className={`text-[9.5px] font-semibold font-mono tabular-nums ${
                  isIncident
                    ? 'fill-md-on-error-container'
                    : 'fill-md-on-accent-container'
                }`}
              >
                {anomaly.shortTag}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Hover Detail Bar */}
      {hovered && (
        <div className="px-4 py-2.5 bg-md-tooltip-bg border border-md-tooltip-border text-md-tooltip-fg rounded-2xl text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="font-medium">
              {hovered.label}{' '}
              <span className="text-md-tooltip-fg/70 font-normal">
                ({hovered.startDate} to {hovered.endDate})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              <span>Created: {hovered.createdCount}</span>
              <span>Resolved: {hovered.resolvedCount}</span>
              <span>Backlog: {hovered.openBacklogCount}</span>
              <span>Median Res: {formatHours(hovered.medianResolutionHours)}</span>
              <span>SLA: {hovered.slaCompliancePct}%</span>
            </div>
          </div>
          {hoveredPrev && (
            <div className="text-xs pt-1.5 border-t border-md-tooltip-border flex flex-wrap items-center justify-between gap-3 text-md-tooltip-fg/85">
              <span className="font-medium text-md-tooltip-info">
                vs Previous {granularity} ({hoveredPrev.label})
              </span>
              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                {(() => {
                  const volDiff = hovered.createdCount - hoveredPrev.createdCount;
                  const volPct =
                    hoveredPrev.createdCount > 0
                      ? Number(((volDiff / hoveredPrev.createdCount) * 100).toFixed(1))
                      : null;
                  const resDiff = hovered.resolvedCount - hoveredPrev.resolvedCount;
                  const slaDiff = Number((hovered.slaCompliancePct - hoveredPrev.slaCompliancePct).toFixed(1));
                  return (
                    <>
                      <span>
                        Prev Created: {hoveredPrev.createdCount} (
                        <span className={volDiff > 0 ? 'text-md-tooltip-warning' : 'text-md-tooltip-positive'}>
                          {volDiff >= 0 ? `+${volDiff}` : volDiff}
                          {volPct !== null ? ` / ${volPct >= 0 ? `+${volPct}%` : `${volPct}%`}` : ''}
                        </span>
                        )
                      </span>
                      <span>
                        Prev Resolved: {hoveredPrev.resolvedCount} (
                        <span className={resDiff >= 0 ? 'text-md-tooltip-positive' : 'text-md-tooltip-warning'}>
                          {resDiff >= 0 ? `+${resDiff}` : resDiff}
                        </span>
                        )
                      </span>
                      <span>
                        Prev SLA: {hoveredPrev.slaCompliancePct}% (
                        <span className={slaDiff >= 0 ? 'text-md-tooltip-positive' : 'text-md-tooltip-danger'}>
                          {slaDiff >= 0 ? `+${slaDiff}` : slaDiff} pts
                        </span>
                        )
                      </span>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
          {hoveredAnomaly && (
            <div
              className={`text-xs pt-1.5 border-t border-md-tooltip-border ${
                hoveredAnomaly.cause === 'high_impact_incident' ? 'text-md-tooltip-danger' : 'text-md-tooltip-accent'
              }`}
            >
              <span className="font-semibold">
                Volume {hoveredAnomaly.direction === 'spike' ? 'Spike' : 'Dip'} ({hoveredAnomaly.causeLabel}):
              </span>{' '}
              <span className="text-md-tooltip-fg/85">{hoveredAnomaly.contextSummary}</span>
            </div>
          )}
        </div>
      )}

      {/* Annotated Context Callout Strip */}
      {hasVisibleAnnotations && (
        <div className="pt-3 border-t border-md-outline-variant/60 grid grid-cols-1 md:grid-cols-2 gap-3">
          {anomalies.map((a) => {
            const isIncident = a.cause === 'high_impact_incident';
            const isSelected = a.periodKey === selectedPeriodKey;
            return (
              <button
                key={a.periodKey}
                type="button"
                onClick={() => onSelectPeriod(a.periodKey)}
                className={`text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                  isSelected
                    ? isIncident
                      ? 'bg-md-error-container border-md-error/50 text-md-on-error-container'
                      : 'bg-md-accent-container border-md-accent/50 text-md-on-accent-container'
                    : 'bg-md-surface-low border-md-outline-variant/60 hover:bg-md-surface-container'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-md-on-surface">
                    {a.periodLabel} · Volume {a.direction === 'spike' ? 'Spike' : 'Dip'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      isIncident ? 'text-md-error' : 'text-md-accent'
                    }`}
                  >
                    {a.causeLabel} ({a.deviationPct >= 0 ? `+${a.deviationPct}%` : `${a.deviationPct}%`})
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-md-on-surface-variant leading-relaxed">
                  {a.contextSummary}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
