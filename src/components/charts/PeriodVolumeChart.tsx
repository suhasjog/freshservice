import React, {useMemo, useState} from 'react';
import type {
  AnomalySensitivity,
  Granularity,
  PeriodBucket,
  VolumeAnomaly,
} from '../../types/ticket';
import {detectPeriodAnomalies, formatHours} from '../../utils/analytics';

interface PeriodVolumeChartProps {
  buckets: PeriodBucket[];
  granularity: Granularity;
  selectedPeriodKey: string | null;
  onSelectPeriod: (periodKey: string) => void;
  anomalyDetectionEnabled?: boolean;
  anomalySensitivity?: AnomalySensitivity;
  onOpenSettings?: () => void;
}

export const PeriodVolumeChart: React.FC<PeriodVolumeChartProps> = ({
  buckets,
  granularity,
  selectedPeriodKey,
  onSelectPeriod,
  anomalyDetectionEnabled = true,
  anomalySensitivity = 'standard',
  onOpenSettings,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showAnnotations, setShowAnnotations] = useState<boolean>(true);

  // Show up to 16 most recent weeks, or all months/quarters
  const visible = useMemo(
    () => (granularity === 'week' ? buckets.slice(-16) : buckets),
    [buckets, granularity]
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
      <div className="h-72 flex items-center justify-center text-sm text-slate-500">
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

  const maxCount = Math.max(10, ...visible.map((b) => Math.max(b.createdCount, b.resolvedCount)));
  const yMax = Math.ceil(maxCount / 5) * 5;
  const stepX = plotW / visible.length;
  const barWidth = Math.min(20, Math.max(7, stepX * 0.34));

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
  const hoveredAnomaly = hovered ? anomalyByKey.get(hovered.key) || null : null;

  return (
    <div className="relative select-none space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-700 inline-block" />
            Created
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
            Resolved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-amber-600 inline-block" />
            SLA % (right axis)
          </span>
          {anomalyDetectionEnabled && anomalies.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 text-red-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                High-Impact Incident
              </span>
              <span className="inline-flex items-center gap-1.5 text-indigo-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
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
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                showAnnotations
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {showAnnotations ? `Hide Annotations (${anomalies.length})` : `Show Annotations (${anomalies.length})`}
            </button>
          )}
          {!anomalyDetectionEnabled && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs text-slate-500 hover:text-sky-700 underline underline-offset-2 cursor-pointer"
            >
              Anomaly Detection Off · Enable in Settings
            </button>
          )}
          <span className="text-xs text-slate-500">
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
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#E2E8F0" strokeWidth="1" />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                {countLabel}
              </text>
              <text
                x={width - padRight + 8}
                y={y + 4}
                textAnchor="start"
                className="fill-amber-700/75 text-[10px] font-mono tabular-nums"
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
              stroke="#64748B"
              strokeWidth="1"
              strokeDasharray="3 3"
              strokeOpacity="0.5"
            />
            <text
              x={padLeft + 4}
              y={yForCount(baselineAvg) - 4}
              className="fill-slate-500 text-[9px] font-mono tabular-nums"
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
          stroke="#D97706"
          strokeDasharray="4 4"
          strokeOpacity="0.45"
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
          const showLabel =
            visible.length <= 10 || i % 2 === 0 || i === visible.length - 1 || isSelected || Boolean(anomaly);

          const createdBarColor = anomaly
            ? anomaly.cause === 'high_impact_incident'
              ? '#DC2626'
              : '#4F46E5'
            : isSelected
              ? '#0369A1'
              : '#0F4C81';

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
                rx={4}
                fill={
                  isSelected
                    ? '#E0F2FE'
                    : isHovered
                      ? '#F1F5F9'
                      : anomaly
                        ? anomaly.cause === 'high_impact_incident'
                          ? '#FEF2F2'
                          : '#EEF2FF'
                        : 'transparent'
                }
                opacity={isSelected ? 0.65 : isHovered ? 0.85 : anomaly ? 0.65 : 0}
              />

              {/* Created Bar */}
              <rect
                x={centerX - barWidth - 1.5}
                y={yForCount(b.createdCount)}
                width={barWidth}
                height={Math.max(1, createdH)}
                rx={2}
                fill={createdBarColor}
                opacity={isSelected || isHovered || !selectedPeriodKey || anomaly ? 1 : 0.72}
              />

              {/* Resolved Bar */}
              <rect
                x={centerX + 1.5}
                y={yForCount(b.resolvedCount)}
                width={barWidth}
                height={Math.max(1, resolvedH)}
                rx={2}
                fill={isSelected ? '#15803D' : '#16A34A'}
                opacity={isSelected || isHovered || !selectedPeriodKey ? 0.92 : 0.68}
              />

              {/* X-axis Label */}
              {showLabel && (
                <text
                  x={centerX}
                  y={height - 16}
                  textAnchor="middle"
                  className={`text-[10px] font-mono tabular-nums ${
                    isSelected
                      ? 'fill-sky-800 font-semibold'
                      : anomaly
                        ? anomaly.cause === 'high_impact_incident'
                          ? 'fill-red-700 font-semibold'
                          : 'fill-indigo-700 font-semibold'
                        : 'fill-slate-500'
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
            stroke="#D97706"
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
              fill={b.slaCompliancePct < 90 ? '#DC2626' : '#D97706'}
              stroke="#FFFFFF"
              strokeWidth="1.5"
              className="pointer-events-none"
            />
          );
        })}

        {/* Visual Anomaly Callout Annotations */}
        {placedAnnotations.map(({anomaly, idx, anchorX, anchorY, labelX, labelY, boxWidth}) => {
          const isIncident = anomaly.cause === 'high_impact_incident';
          const strokeColor = isIncident ? '#DC2626' : '#4F46E5';
          const fillBg = isIncident ? '#FEF2F2' : '#EEF2FF';
          const textColor = isIncident ? '#991B1B' : '#3730A3';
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
                strokeOpacity="0.8"
              />
              {/* Spike up-triangle or Dip down-triangle */}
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
                rx={4}
                fill={fillBg}
                stroke={strokeColor}
                strokeWidth="1"
              />
              <text
                x={labelX}
                y={labelY + 3.5}
                textAnchor="middle"
                fill={textColor}
                className="text-[9.5px] font-semibold font-mono tabular-nums"
              >
                {anomaly.shortTag}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Hover Detail Bar */}
      {hovered && (
        <div className="px-3 py-2 bg-slate-900 text-slate-100 rounded-lg text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="font-medium">
              {hovered.label}{' '}
              <span className="text-slate-400 font-normal">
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
          {hoveredAnomaly && (
            <div
              className={`text-[11px] pt-1 border-t border-slate-700/80 ${
                hoveredAnomaly.cause === 'high_impact_incident' ? 'text-red-300' : 'text-indigo-300'
              }`}
            >
              <span className="font-semibold">
                Volume {hoveredAnomaly.direction === 'spike' ? 'Spike' : 'Dip'} ({hoveredAnomaly.causeLabel}):
              </span>{' '}
              <span className="text-slate-200">{hoveredAnomaly.contextSummary}</span>
            </div>
          )}
        </div>
      )}

      {/* Annotated Context Callout Strip */}
      {hasVisibleAnnotations && (
        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {anomalies.map((a) => {
            const isIncident = a.cause === 'high_impact_incident';
            const isSelected = a.periodKey === selectedPeriodKey;
            return (
              <button
                key={a.periodKey}
                type="button"
                onClick={() => onSelectPeriod(a.periodKey)}
                className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? isIncident
                      ? 'bg-red-50 border-red-300'
                      : 'bg-indigo-50 border-indigo-300'
                    : 'bg-slate-50/80 border-slate-200 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    {a.periodLabel} · Volume {a.direction === 'spike' ? 'Spike' : 'Dip'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      isIncident ? 'text-red-700' : 'text-indigo-700'
                    }`}
                  >
                    {a.causeLabel} ({a.deviationPct >= 0 ? `+${a.deviationPct}%` : `${a.deviationPct}%`})
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">{a.contextSummary}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
