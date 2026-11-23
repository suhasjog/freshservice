import React, {useState} from 'react';
import type {Granularity, PeriodBucket} from '../../types/ticket';
import {formatHours} from '../../utils/analytics';

interface PeriodVolumeChartProps {
  buckets: PeriodBucket[];
  granularity: Granularity;
  selectedPeriodKey: string | null;
  onSelectPeriod: (periodKey: string) => void;
}

export const PeriodVolumeChart: React.FC<PeriodVolumeChartProps> = ({
  buckets,
  granularity,
  selectedPeriodKey,
  onSelectPeriod,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (buckets.length === 0) {
    return (
      <div className="h-72 flex items-center justify-center text-sm text-slate-500">
        No ticket records match the active filter.
      </div>
    );
  }

  // Show up to 16 most recent weeks, or all months/quarters
  const visible = granularity === 'week' ? buckets.slice(-16) : buckets;

  const width = 920;
  const height = 290;
  const padLeft = 44;
  const padRight = 46;
  const padTop = 22;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxCount = Math.max(10, ...visible.map((b) => Math.max(b.createdCount, b.resolvedCount)));
  const yMax = Math.ceil(maxCount / 5) * 5;
  const stepX = plotW / visible.length;
  const barWidth = Math.min(20, Math.max(7, stepX * 0.34));

  const yForCount = (val: number) => padTop + plotH - (val / yMax) * plotH;
  const yForSla = (pct: number) => padTop + plotH - (Math.max(50, Math.min(100, pct)) - 50) / 50 * plotH;

  const slaPoints = visible
    .map((b, i) => {
      const cx = padLeft + stepX * i + stepX / 2;
      const cy = yForSla(b.slaCompliancePct);
      return `${cx},${cy}`;
    })
    .join(' ');

  const hovered = hoveredIdx !== null ? visible[hoveredIdx] : null;

  return (
    <div className="relative select-none">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
        <div className="flex items-center gap-5 text-xs text-slate-600">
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
            SLA Compliance % (right axis)
          </span>
        </div>
        <span className="text-xs text-slate-500">
          Click any {granularity} column to drill down
        </span>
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
          const createdH = (b.createdCount / yMax) * plotH;
          const resolvedH = (b.resolvedCount / yMax) * plotH;
          const showLabel =
            visible.length <= 10 || i % 2 === 0 || i === visible.length - 1 || isSelected;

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
                fill={isSelected ? '#E0F2FE' : isHovered ? '#F1F5F9' : 'transparent'}
                opacity={isSelected ? 0.65 : 0.8}
              />

              {/* Created Bar */}
              <rect
                x={centerX - barWidth - 1.5}
                y={yForCount(b.createdCount)}
                width={barWidth}
                height={Math.max(1, createdH)}
                rx={2}
                fill={isSelected ? '#0369A1' : '#0F4C81'}
                opacity={isSelected || isHovered || !selectedPeriodKey ? 1 : 0.72}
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
                    isSelected ? 'fill-sky-800 font-semibold' : 'fill-slate-500'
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
      </svg>

      {/* Hover Detail Bar (fixed position below/overlay without clipping) */}
      {hovered && (
        <div className="mt-2 px-3 py-2 bg-slate-900 text-slate-100 rounded-lg text-xs flex flex-wrap items-center justify-between gap-4">
          <div className="font-medium">
            {hovered.label} <span className="text-slate-400 font-normal">({hovered.startDate} to {hovered.endDate})</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span>Created: {hovered.createdCount}</span>
            <span>Resolved: {hovered.resolvedCount}</span>
            <span>Backlog: {hovered.openBacklogCount}</span>
            <span>Median Res: {formatHours(hovered.medianResolutionHours)}</span>
            <span>SLA: {hovered.slaCompliancePct}%</span>
          </div>
        </div>
      )}
    </div>
  );
};
