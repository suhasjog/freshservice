import React, {useId, useState} from 'react';
import type {WeeklySparklinePoint} from '../../utils/analytics';

export type SparklineTone = 'navy' | 'danger' | 'positive' | 'amber';

interface WeeklySparklineProps {
  points: WeeklySparklinePoint[];
  tone?: SparklineTone;
  caption?: string;
  className?: string;
}

const TONE_CLASS: Record<SparklineTone, string> = {
  navy: 'text-[#0B2545] dark:text-sky-400',
  danger: 'text-[#B91C1C] dark:text-red-400',
  positive: 'text-emerald-700 dark:text-emerald-400',
  amber: 'text-amber-700 dark:text-amber-400',
};

export const WeeklySparkline: React.FC<WeeklySparklineProps> = ({
  points,
  tone = 'navy',
  caption = '4w trend',
  className = '',
}) => {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return null;
  }

  const width = 88;
  const height = 26;
  const padX = 4;
  const padTop = 4;
  const padBottom = 3;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const baselineY = padTop + plotH;

  const counts = points.map((p) => p.count);
  const minVal = Math.min(...counts);
  const maxVal = Math.max(...counts);
  const spread = maxVal - minVal;
  const floorVal = spread > 0 ? Math.max(0, minVal - Math.max(1, spread * 0.25)) : 0;
  const ceilVal = spread > 0 ? maxVal : Math.max(1, maxVal * 2);
  const effectiveRange = Math.max(1, ceilVal - floorVal);

  const coords = points.map((pt, i) => {
    const x =
      points.length <= 1 ? padX + plotW / 2 : padX + (i / (points.length - 1)) * plotW;
    const y =
      spread === 0 && maxVal > 0
        ? padTop + plotH / 2
        : padTop + plotH - ((pt.count - floorVal) / effectiveRange) * plotH;
    return {x, y, pt};
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x.toFixed(1)},${baselineY} L ${coords
          .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
          .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${baselineY} Z`
      : '';

  const firstCount = points[0].count;
  const lastCount = points[points.length - 1].count;
  const deltaPct =
    firstCount > 0 ? Math.round(((lastCount - firstCount) / firstCount) * 100) : null;

  const summaryTitle = `Incoming tickets (last ${points.length} weeks): ${points
    .map((p) => `${p.key.slice(5)} ${p.count}`)
    .join(' · ')}`;

  const hoveredPoint = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const sliceW = width / Math.max(1, coords.length);

  return (
    <span
      className={`inline-flex flex-col items-end gap-0.5 shrink-0 ${className}`}
      title={summaryTitle}
      onMouseLeave={() => setHoveredIdx(null)}
    >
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
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.22} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0.02} />
          </linearGradient>
        </defs>

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

        {coords.length > 1 && (
          <polyline
            points={polylinePoints}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => {
          const isLast = idx === coords.length - 1;
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={c.pt.key}
              onMouseEnter={() => setHoveredIdx(idx)}
            >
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
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={isHovered ? 3 : isLast ? 2.4 : 1.4}
                fill="currentColor"
                className={
                  isLast || isHovered
                    ? 'stroke-white dark:stroke-[#0F1B2E]'
                    : 'opacity-75'
                }
                strokeWidth={isLast || isHovered ? 1.2 : 0}
              />
            </g>
          );
        })}
      </svg>

      <span className="text-[10px] leading-none font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {hoveredPoint ? (
          <>
            {hoveredPoint.pt.key.slice(5)}: <strong className="text-slate-700 dark:text-slate-200">{hoveredPoint.pt.count}</strong>
          </>
        ) : (
          <>
            {caption}
            {deltaPct !== null && (
              <span className="ml-1 text-slate-400 dark:text-slate-500">
                ({deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`})
              </span>
            )}
          </>
        )}
      </span>
    </span>
  );
};
