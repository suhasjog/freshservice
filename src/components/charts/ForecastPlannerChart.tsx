import React, {useState} from 'react';
import type {ForecastPoint} from '../../types/ticket';

interface ForecastPlannerChartProps {
  series: ForecastPoint[];
  mode: 'volume' | 'capacity';
}

export const ForecastPlannerChart: React.FC<ForecastPlannerChartProps> = ({series, mode}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="h-72 flex items-center justify-center text-sm text-slate-500">
        Insufficient weekly history to compute forecast.
      </div>
    );
  }

  const width = 920;
  const height = 290;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 24;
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
  const buildBandPath = (upperKey: 'upper90Volume' | 'upper80Volume' | 'upper90AgentHoursDemand', lowerKey: 'lower90Volume' | 'lower80Volume' | 'projectedAgentHoursDemand') => {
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
    .map((p, i) =>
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
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="relative select-none">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3 text-xs text-slate-600">
        {mode === 'volume' ? (
          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-slate-900 inline-block" />
              Historical Weekly Volume
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-sky-700 border-b border-dashed border-sky-700 inline-block" />
              Projected Volume
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-sky-200/75 rounded-xs inline-block" />
              80% / 90% Confidence Band
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-sky-700 inline-block" />
              Projected Effort Demand (hrs/wk)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-emerald-600 inline-block" />
              Current Team Capacity ({series[0].teamCapacityHours} hrs/wk)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-amber-200/70 rounded-xs inline-block" />
              Peak P90 Surge Risk
            </span>
          </div>
        )}
        <span className="text-slate-500">Hover any week for point estimates & staffing FTEs</span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {/* Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#E2E8F0" strokeWidth="1" />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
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
              fill="#F8FAFC"
            />
            <line
              x1={xForIdx(splitIdx)}
              y1={padTop}
              x2={xForIdx(splitIdx)}
              y2={padTop + plotH}
              stroke="#94A3B8"
              strokeDasharray="4 4"
            />
            <text
              x={xForIdx(splitIdx) + 6}
              y={padTop + 12}
              className="fill-slate-500 text-[10px] font-medium"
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
          <path d={buildBandPath('upper90AgentHoursDemand', 'projectedAgentHoursDemand')} fill="#FDE68A" opacity="0.45" />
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
          stroke="#0F172A"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={actualLine}
        />

        {/* Forecast Line */}
        <polyline
          fill="none"
          stroke="#0369A1"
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
            mode === 'volume'
              ? p.actualVolume ?? p.forecastVolume
              : p.projectedAgentHoursDemand;
          const cy = yForVal(val);
          const isOverCap = mode === 'capacity' && p.isForecast && p.deficitHours > 0;
          const showLabel = i === 0 || i === splitIdx || i === series.length - 1 || i % 4 === 0;

          return (
            <g
              key={p.weekKey}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-crosshair"
            >
              <rect
                x={cx - 10}
                y={padTop}
                width={20}
                height={plotH}
                fill="transparent"
              />
              {hoverIdx === i && (
                <line
                  x1={cx}
                  y1={padTop}
                  x2={cx}
                  y2={padTop + plotH}
                  stroke="#CBD5E1"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={hoverIdx === i ? 5 : p.isForecast ? 3.5 : 3}
                fill={isOverCap ? '#DC2626' : p.isForecast ? '#0369A1' : '#0F172A'}
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={height - 14}
                  textAnchor="middle"
                  className={`text-[10px] font-mono tabular-nums ${
                    p.isForecast ? 'fill-sky-700 font-medium' : 'fill-slate-500'
                  }`}
                >
                  {p.weekKey.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="mt-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-lg text-xs flex flex-wrap items-center justify-between gap-4">
          <div className="font-medium">
            {hovered.weekLabel} {hovered.isForecast ? '· Forecast' : '· Historical'}
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            {hovered.isForecast ? (
              <>
                <span>Projected: {hovered.forecastVolume} tickets</span>
                <span>90% Range: {hovered.lower90Volume}–{hovered.upper90Volume}</span>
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
      )}
    </div>
  );
};
