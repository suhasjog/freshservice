import React, {useMemo, useState} from 'react';
import type {ForecastPoint, VolumeAnomaly} from '../../types/ticket';

interface ForecastPlannerChartProps {
  series: ForecastPoint[];
  mode: 'volume' | 'capacity';
  anomalies?: VolumeAnomaly[];
}

export const ForecastPlannerChart: React.FC<ForecastPlannerChartProps> = ({
  series,
  mode,
  anomalies = [],
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showAnnotations, setShowAnnotations] = useState<boolean>(true);

  const visibleAnomalies = useMemo(() => {
    const keys = new Set(series.filter((p) => !p.isForecast).map((p) => p.weekKey));
    return anomalies.filter((a) => keys.has(a.periodKey));
  }, [series, anomalies]);

  const anomalyByWeekKey = useMemo(() => {
    const map = new Map<string, VolumeAnomaly>();
    for (const a of visibleAnomalies) map.set(a.periodKey, a);
    return map;
  }, [visibleAnomalies]);

  if (series.length === 0) {
    return (
      <div className="h-72 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Insufficient weekly history to compute forecast.
      </div>
    );
  }

  const hasAnnotations = showAnnotations && visibleAnomalies.length > 0;
  const width = 920;
  const height = hasAnnotations ? 320 : 290;
  const padLeft = 48;
  const padRight = 24;
  const padTop = hasAnnotations ? 52 : 24;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxY =
    mode === 'volume'
      ? Math.max(20, ...series.map((p) => Math.max(p.actualVolume ?? 0, p.upper90Volume)))
      : Math.max(
          40,
          ...series.map((p) => Math.max(p.upper90AgentHoursDemand, p.teamCapacityHours))
        );
  const yMax = Math.ceil(maxY / 10) * 10;

  const xForIdx = (i: number) =>
    series.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (series.length - 1)) * plotW;
  const yForVal = (v: number) => padTop + plotH - (v / yMax) * plotH;

  const firstForecastIdx = series.findIndex((p) => p.isForecast);
  const splitIdx = firstForecastIdx > 0 ? firstForecastIdx - 1 : series.length - 1;

  // Build confidence polygons for forecast region (from splitIdx onwards)
  const forecastSlice = series.slice(splitIdx);
  const buildBandPath = (
    upperKey: 'upper90Volume' | 'upper80Volume' | 'upper90AgentHoursDemand',
    lowerKey: 'lower90Volume' | 'lower80Volume' | 'projectedAgentHoursDemand'
  ) => {
    if (forecastSlice.length < 2) return '';
    const topPts = forecastSlice.map((p, idx) => `${xForIdx(splitIdx + idx)},${yForVal(p[upperKey])}`);
    const botPts = [...forecastSlice]
      .reverse()
      .map((p, idx) => {
        const origIdx = series.length - 1 - idx;
        return `${xForIdx(origIdx)},${yForVal(p[lowerKey])}`;
      });
    return `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z`;
  };

  const actualLine = series
    .filter((p) => p.actualVolume !== null)
    .map(
      (p, i) =>
        `${xForIdx(i)},${yForVal(mode === 'volume' ? (p.actualVolume as number) : p.projectedAgentHoursDemand)}`
    )
    .join(' ');

  const forecastLine = forecastSlice
    .map((p, idx) => {
      const i = splitIdx + idx;
      const val =
        mode === 'volume'
          ? i === splitIdx && p.actualVolume !== null
            ? p.actualVolume
            : p.forecastVolume
          : p.projectedAgentHoursDemand;
      return `${xForIdx(i)},${yForVal(val)}`;
    })
    .join(' ');

  const capacityY = yForVal(series[0].teamCapacityHours);

  // Place SVG anomaly callouts cleanly above historical anomaly points without overlap
  const placedAnnotations: Array<{
    anomaly: VolumeAnomaly;
    idx: number;
    cx: number;
    cy: number;
    labelX: number;
    labelY: number;
    boxWidth: number;
  }> = [];

  if (hasAnnotations) {
    series.forEach((p, i) => {
      if (p.isForecast) return;
      const anomaly = anomalyByWeekKey.get(p.weekKey);
      if (!anomaly) return;
      const cx = xForIdx(i);
      const val = mode === 'volume' ? (p.actualVolume ?? p.forecastVolume) : p.projectedAgentHoursDemand;
      const cy = yForVal(val);
      const boxWidth = Math.max(88, anomaly.shortTag.length * 6.2 + 16);
      const labelX = Math.max(
        padLeft + boxWidth / 2 + 2,
        Math.min(width - padRight - boxWidth / 2 - 2, cx)
      );

      let labelY = 14;
      for (const prev of placedAnnotations) {
        if (Math.abs(prev.labelX - labelX) < (prev.boxWidth + boxWidth) / 2 + 6 && prev.labelY === labelY) {
          labelY = 33;
          break;
        }
      }
      placedAnnotations.push({anomaly, idx: i, cx, cy, labelX, labelY, boxWidth});
    });
  }

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const hoveredAnomaly = hovered && !hovered.isForecast ? anomalyByWeekKey.get(hovered.weekKey) || null : null;

  return (
    <div className="relative select-none space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-300">
        {mode === 'volume' ? (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-slate-900 dark:bg-slate-200 inline-block" />
              Historical Weekly Volume
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-sky-700 dark:bg-sky-400 border-b border-dashed border-sky-700 dark:border-sky-400 inline-block" />
              Projected Volume
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-sky-200/75 dark:bg-sky-500/40 rounded-xs inline-block" />
              80% / 90% Confidence Band
            </span>
            {visibleAnomalies.length > 0 && (
              <>
                <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                  High-Impact Incident
                </span>
                <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
                  Planned Change
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-sky-700 dark:bg-sky-400 inline-block" />
              Projected Effort Demand (hrs/wk)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-emerald-600 inline-block" />
              Current Team Capacity ({series[0].teamCapacityHours} hrs/wk)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-amber-200/70 dark:bg-amber-400/35 rounded-xs inline-block" />
              Peak P90 Surge Risk
            </span>
            {visibleAnomalies.length > 0 && (
              <>
                <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                  High-Impact Incident
                </span>
                <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-400">
                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
                  Planned Change
                </span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center gap-3">
          {visibleAnomalies.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAnnotations((prev) => !prev)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                showAnnotations
                  ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                  : 'bg-white dark:bg-[#0F1B2E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {showAnnotations
                ? `Hide Annotations (${visibleAnomalies.length})`
                : `Show Annotations (${visibleAnomalies.length})`}
            </button>
          )}
          <span className="text-slate-500 dark:text-slate-400">Hover any week for point estimates & staffing FTEs</span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {/* Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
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
                {Math.round(yMax * t)}
                {mode === 'capacity' ? 'h' : ''}
              </text>
            </g>
          );
        })}

        {/* Forecast Divider Line */}
        {firstForecastIdx > 0 && (
          <g>
            <rect
              x={xForIdx(splitIdx)}
              y={padTop}
              width={xForIdx(series.length - 1) - xForIdx(splitIdx)}
              height={plotH}
              className="fill-slate-50 dark:fill-slate-800/45"
            />
            <line
              x1={xForIdx(splitIdx)}
              y1={padTop}
              x2={xForIdx(splitIdx)}
              y2={padTop + plotH}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeDasharray="4 4"
            />
            <text
              x={xForIdx(splitIdx) + 6}
              y={padTop + 12}
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
            >
              Forecast Horizon
            </text>
          </g>
        )}

        {/* Confidence Bands */}
        {mode === 'volume' ? (
          <>
            <path d={buildBandPath('upper90Volume', 'lower90Volume')} fill="#BAE6FD" opacity="0.4" />
            <path d={buildBandPath('upper80Volume', 'lower80Volume')} fill="#7DD3FC" opacity="0.4" />
          </>
        ) : (
          <path
            d={buildBandPath('upper90AgentHoursDemand', 'projectedAgentHoursDemand')}
            fill="#FDE68A"
            opacity="0.45"
          />
        )}

        {/* Team Capacity Threshold Line in Capacity Mode */}
        {mode === 'capacity' && (
          <line
            x1={padLeft}
            y1={capacityY}
            x2={width - padRight}
            y2={capacityY}
            stroke="#16A34A"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
        )}

        {/* Historical Line */}
        <polyline
          fill="none"
          className="stroke-slate-900 dark:stroke-slate-200"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={actualLine}
        />

        {/* Forecast Line */}
        <polyline
          fill="none"
          className="stroke-[#0369A1] dark:stroke-sky-400"
          strokeWidth="2.4"
          strokeDasharray="6 3"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={forecastLine}
        />

        {/* Interactive Nodes & X Labels */}
        {series.map((p, i) => {
          const cx = xForIdx(i);
          const val =
            mode === 'volume' ? p.actualVolume ?? p.forecastVolume : p.projectedAgentHoursDemand;
          const cy = yForVal(val);
          const isOverCap = mode === 'capacity' && p.isForecast && p.deficitHours > 0;
          const anomaly = showAnnotations && !p.isForecast ? anomalyByWeekKey.get(p.weekKey) : undefined;
          const xStride = Math.max(2, Math.ceil(series.length / 10));
          const showLabel =
            i === 0 || i === splitIdx || i === series.length - 1 || i % xStride === 0 || Boolean(anomaly);

          const dotFillClass = anomaly
            ? anomaly.cause === 'high_impact_incident'
              ? 'fill-red-600 dark:fill-red-500'
              : 'fill-indigo-600 dark:fill-indigo-400'
            : isOverCap
              ? 'fill-red-600 dark:fill-red-500'
              : p.isForecast
                ? 'fill-[#0369A1] dark:fill-sky-400'
                : 'fill-slate-900 dark:fill-slate-200';

          return (
            <g
              key={p.weekKey}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-crosshair"
            >
              <rect x={cx - 10} y={padTop} width={20} height={plotH} fill="transparent" />
              {hoverIdx === i && (
                <line
                  x1={cx}
                  y1={padTop}
                  x2={cx}
                  y2={padTop + plotH}
                  className="stroke-slate-300 dark:stroke-slate-600"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={hoverIdx === i || anomaly ? 5 : p.isForecast ? 3.5 : 3}
                className={`${dotFillClass} stroke-white dark:stroke-[#0F1B2E]`}
                strokeWidth="1.5"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={height - 14}
                  textAnchor="middle"
                  className={`text-[10px] font-mono tabular-nums ${
                    anomaly
                      ? anomaly.cause === 'high_impact_incident'
                        ? 'fill-red-700 dark:fill-red-400 font-semibold'
                        : 'fill-indigo-700 dark:fill-indigo-400 font-semibold'
                      : p.isForecast
                        ? 'fill-sky-700 dark:fill-sky-400 font-medium'
                        : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {p.weekKey.slice(5)}
                </text>
              )}
            </g>
          );
        })}

        {/* Historical Anomaly Callout Annotations */}
        {placedAnnotations.map(({anomaly, idx, cx, cy, labelX, labelY, boxWidth}) => {
          const isIncident = anomaly.cause === 'high_impact_incident';
          const strokeColor = isIncident ? '#DC2626' : '#4F46E5';
          const boxHeight = 16;
          const stemStartY = Math.max(labelY + boxHeight / 2 + 1, labelY + 8);
          const markerY = Math.max(padTop + 4, cy - 8);

          return (
            <g
              key={`fc-anno-${anomaly.periodKey}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <line
                x1={cx}
                y1={stemStartY}
                x2={cx}
                y2={markerY}
                stroke={strokeColor}
                strokeWidth="1.2"
                strokeDasharray="2.5 2"
                strokeOpacity="0.8"
              />
              {anomaly.direction === 'spike' ? (
                <polygon
                  points={`${cx},${markerY - 3.5} ${cx - 3.5},${markerY + 2.5} ${cx + 3.5},${markerY + 2.5}`}
                  fill={strokeColor}
                />
              ) : (
                <polygon
                  points={`${cx},${markerY + 3.5} ${cx - 3.5},${markerY - 2.5} ${cx + 3.5},${markerY - 2.5}`}
                  fill={strokeColor}
                />
              )}
              <rect
                x={labelX - boxWidth / 2}
                y={labelY - boxHeight / 2}
                width={boxWidth}
                height={boxHeight}
                rx={4}
                className={
                  isIncident
                    ? 'fill-red-50 dark:fill-red-950 stroke-red-600 dark:stroke-red-500'
                    : 'fill-indigo-50 dark:fill-indigo-950 stroke-indigo-600 dark:stroke-indigo-400'
                }
                strokeWidth="1"
              />
              <text
                x={labelX}
                y={labelY + 3.5}
                textAnchor="middle"
                className={`text-[9.5px] font-semibold font-mono tabular-nums ${
                  isIncident
                    ? 'fill-red-800 dark:fill-red-200'
                    : 'fill-indigo-800 dark:fill-indigo-200'
                }`}
              >
                {anomaly.shortTag}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="px-3 py-2 bg-slate-900 dark:bg-slate-950 border border-slate-800 text-slate-100 rounded-lg text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="font-medium">
              {hovered.weekLabel} {hovered.isForecast ? '· Forecast' : '· Historical'}
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              {hovered.isForecast ? (
                <>
                  <span>Projected: {hovered.forecastVolume} tickets</span>
                  <span>
                    90% Range: {hovered.lower90Volume}–{hovered.upper90Volume}
                  </span>
                  <span>Demand: {hovered.projectedAgentHoursDemand}h</span>
                  <span>Capacity: {hovered.teamCapacityHours}h</span>
                  <span className={hovered.deficitHours > 0 ? 'text-red-300' : 'text-emerald-300'}>
                    {hovered.deficitHours > 0 ? `Deficit: -${hovered.deficitHours}h` : 'Covered'}
                  </span>
                  <span>Rec. FTEs: {hovered.recommendedAgents}</span>
                </>
              ) : (
                <>
                  <span>Actual: {hovered.actualVolume} tickets</span>
                  <span>Effort Est: {hovered.projectedAgentHoursDemand}h</span>
                  <span>Mean Res: {hovered.projectedMeanResHours}h</span>
                </>
              )}
            </div>
          </div>
          {hoveredAnomaly && (
            <div
              className={`text-[11px] pt-1 border-t border-slate-700/80 ${
                hoveredAnomaly.cause === 'high_impact_incident' ? 'text-red-300' : 'text-indigo-300'
              }`}
            >
              <span className="font-semibold">
                Historical {hoveredAnomaly.direction === 'spike' ? 'Spike' : 'Dip'} ({hoveredAnomaly.causeLabel}):
              </span>{' '}
              <span className="text-slate-200">{hoveredAnomaly.contextSummary}</span>
            </div>
          )}
        </div>
      )}

      {hasAnnotations && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {visibleAnomalies.map((a) => {
            const isIncident = a.cause === 'high_impact_incident';
            return (
              <div
                key={a.periodKey}
                className="p-2.5 rounded-lg bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 text-left"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {a.periodLabel} · Historical {a.direction === 'spike' ? 'Spike' : 'Dip'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      isIncident ? 'text-red-700 dark:text-red-400' : 'text-indigo-700 dark:text-indigo-400'
                    }`}
                  >
                    {a.causeLabel} ({a.deviationPct >= 0 ? `+${a.deviationPct}%` : `${a.deviationPct}%`})
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{a.contextSummary}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
