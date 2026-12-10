import React, {useMemo, useState} from 'react';

export interface DonutSegment {
  key: string;
  label: string;
  sublabel?: string;
  value: number;
  strokeClass: string;
  swatchClass: string;
  valueClass?: string;
  clickable?: boolean;
}

interface DonutChartProps {
  segments: DonutSegment[];
  centerValue: string | number;
  centerLabel: string;
  ariaLabel: string;
  size?: number;
  strokeWidth?: number;
  showZeroInLegend?: boolean;
  onSelectSegment?: (segment: DonutSegment) => void;
  layout?: 'horizontal' | 'compact';
  legendMode?: 'detailed' | 'compact';
}

export const DonutChart: React.FC<DonutChartProps> = ({
  segments,
  centerValue,
  centerLabel,
  ariaLabel,
  size = 152,
  strokeWidth = 22,
  showZeroInLegend = false,
  onSelectSegment,
  layout = 'horizontal',
  legendMode = 'detailed',
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const total = useMemo(
    () => segments.reduce((sum, seg) => sum + Math.max(0, seg.value), 0),
    [segments]
  );

  const viewBoxSize = 160;
  const center = viewBoxSize / 2;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const arcSegments = useMemo(() => {
    const active = segments.filter((s) => s.value > 0);
    if (total <= 0 || active.length === 0) return [];

    const gap = active.length > 1 ? 2.4 : 0;
    let offset = 0;

    return active.map((seg) => {
      const rawLen = (seg.value / total) * circumference;
      const drawnLen = active.length === 1 ? circumference : Math.max(2, rawLen - gap);
      const currentOffset = offset;
      offset += rawLen;

      return {
        ...seg,
        pct: Math.round((seg.value / total) * 100),
        drawnLen,
        strokeDashoffset: -currentOffset,
      };
    });
  }, [segments, total, circumference]);

  const legendSegments = useMemo(
    () => (showZeroInLegend ? segments : segments.filter((s) => s.value > 0)),
    [segments, showZeroInLegend]
  );

  const hoveredSeg = hoveredKey
    ? arcSegments.find((s) => s.key === hoveredKey) ?? null
    : null;

  const displayCenterValue = hoveredSeg ? hoveredSeg.value : centerValue;
  const displayCenterLabel = hoveredSeg
    ? `${hoveredSeg.pct}% · ${hoveredSeg.label}`
    : centerLabel;

  return (
    <div
      className={
        layout === 'compact'
          ? 'flex flex-col sm:flex-row items-center gap-4'
          : 'flex flex-col sm:flex-row items-center gap-5'
      }
    >
      {/* Donut Ring SVG */}
      <div
        className="relative shrink-0"
        style={{width: size, height: size}}
      >
        <svg
          viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
          className="w-full h-full overflow-visible"
          role="img"
          aria-label={ariaLabel}
        >
          {/* Base Track */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            className="stroke-md-surface-container"
          />

          {arcSegments.length > 0 && (
            <g transform={`rotate(-90 ${center} ${center})`}>
              {arcSegments.map((seg) => {
                const isHovered = hoveredKey === seg.key;
                const isDimmed = hoveredKey !== null && !isHovered;
                const isClickable = Boolean(onSelectSegment && seg.clickable !== false);

                return (
                  <circle
                    key={seg.key}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={`${seg.drawnLen} ${circumference}`}
                    strokeDashoffset={seg.strokeDashoffset}
                    strokeLinecap="butt"
                    className={`${seg.strokeClass} transition-all duration-200 ${
                      isDimmed ? 'opacity-40' : 'opacity-100'
                    } ${isClickable ? 'cursor-pointer' : ''}`}
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => {
                      if (isClickable && onSelectSegment) {
                        onSelectSegment(seg);
                      }
                    }}
                  >
                    <title>{`${seg.label}: ${seg.value} (${seg.pct}%)`}</title>
                  </circle>
                );
              })}
            </g>
          )}
        </svg>

        {/* Center Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
          <span className="text-lg sm:text-xl lg:text-2xl font-display font-bold tabular-nums text-md-on-surface leading-tight">
            {displayCenterValue}
          </span>
          <span className="text-xs sm:text-sm font-medium text-md-on-surface-variant leading-tight mt-0.5 max-w-full truncate">
            {displayCenterLabel}
          </span>
        </div>
      </div>

      {/* Interactive Breakdown Legend */}
      <div
        className={
          legendMode === 'compact'
            ? 'w-full min-w-0 flex-1 grid grid-cols-2 gap-1.5'
            : 'w-full min-w-0 flex-1 space-y-1'
        }
      >
        {legendSegments.length === 0 ? (
          <div className="text-xs sm:text-sm text-md-on-surface-variant">No data available</div>
        ) : (
          legendSegments.map((seg) => {
            const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
            const isHovered = hoveredKey === seg.key;
            const isClickable = Boolean(
              onSelectSegment && seg.clickable !== false && seg.value > 0
            );

            return (
              <button
                key={seg.key}
                type="button"
                disabled={!isClickable}
                title={`${seg.label}: ${seg.value} (${pct}%)`}
                onMouseEnter={() => seg.value > 0 && setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => {
                  if (isClickable && onSelectSegment) {
                    onSelectSegment(seg);
                  }
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                  isHovered ? 'bg-md-surface-low' : 'hover:bg-md-surface-low/60'
                } ${isClickable ? 'cursor-pointer' : 'cursor-default'} ${
                  seg.value === 0 ? 'opacity-45' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${seg.swatchClass}`} />
                  <span className="text-xs sm:text-sm font-medium text-md-on-surface truncate">
                    {seg.label}
                  </span>
                  {legendMode === 'detailed' && seg.sublabel && (
                    <span className="text-xs text-md-outline shrink-0">
                      {seg.sublabel}
                    </span>
                  )}
                </div>
                {legendMode === 'detailed' && (
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-xs sm:text-sm">
                    <span className={`font-semibold ${seg.valueClass ?? 'text-md-on-surface'}`}>
                      {seg.value}
                    </span>
                    <span className="text-md-on-surface-variant w-10 text-right">
                      {pct}%
                    </span>
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
