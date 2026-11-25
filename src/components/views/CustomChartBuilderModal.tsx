import React, {useMemo, useRef, useState} from 'react';
import {Download, X} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {getPeriodInfo, mean, percentile} from '../../utils/analytics';

type ChartKind = 'bar' | 'stacked' | 'line' | 'donut';
type DimensionKey =
  | 'category'
  | 'agent'
  | 'group'
  | 'priority'
  | 'status'
  | 'type'
  | 'source'
  | 'sla'
  | 'week'
  | 'month';
type MeasureKey = 'count' | 'breached' | 'slaPct' | 'medianRes' | 'avgRes' | 'medianFrMin';

interface CustomChartBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  tickets: TicketRecord[];
  viewLabel: string;
}

const DIMENSION_LABELS: Record<DimensionKey, string> = {
  category: 'Category',
  agent: 'Agent',
  group: 'Support Group',
  priority: 'Priority',
  status: 'Status',
  type: 'Ticket Type',
  source: 'Source Channel',
  sla: 'SLA Status',
  week: 'Week (Created)',
  month: 'Month (Created)',
};

const MEASURE_LABELS: Record<MeasureKey, string> = {
  count: 'Ticket Count',
  breached: 'SLA Breached Count',
  slaPct: 'SLA Compliance %',
  medianRes: 'Median Resolution (hrs)',
  avgRes: 'Avg Resolution (hrs)',
  medianFrMin: 'Median First Response (min)',
};

const PALETTE = [
  '#0F4C81',
  '#0284C7',
  '#16A34A',
  '#D97706',
  '#DC2626',
  '#475569',
  '#0D9488',
  '#7C3AED',
];

function extractDimensionValue(t: TicketRecord, dim: DimensionKey): {key: string; label: string} {
  switch (dim) {
    case 'category':
      return {key: t.category, label: t.category};
    case 'agent':
      return {key: t.agent, label: t.agent};
    case 'group':
      return {key: t.group, label: t.group};
    case 'priority':
      return {key: t.priority, label: t.priority};
    case 'status':
      return {key: t.status, label: t.status};
    case 'type':
      return {key: t.type, label: t.type};
    case 'source':
      return {key: t.source, label: t.source};
    case 'sla':
      return {key: t.slaBreached ? 'Breached' : 'Within SLA', label: t.slaBreached ? 'Breached' : 'Within SLA'};
    case 'week': {
      const info = getPeriodInfo(new Date(t.createdAt), 'week');
      return {key: info.key, label: info.key.slice(5)};
    }
    case 'month': {
      const info = getPeriodInfo(new Date(t.createdAt), 'month');
      return {key: info.key, label: info.label};
    }
  }
}

function computeMeasure(items: TicketRecord[], measure: MeasureKey): number {
  if (items.length === 0) return 0;
  switch (measure) {
    case 'count':
      return items.length;
    case 'breached':
      return items.filter((t) => t.slaBreached).length;
    case 'slaPct': {
      const met = items.filter((t) => !t.slaBreached).length;
      return Number(((met / items.length) * 100).toFixed(1));
    }
    case 'medianRes': {
      const vals = items.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
      return Number(percentile(vals, 0.5).toFixed(1));
    }
    case 'avgRes': {
      const vals = items.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
      return Number(mean(vals).toFixed(1));
    }
    case 'medianFrMin': {
      const vals = items
        .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
        .filter((m): m is number => m !== null);
      return Math.round(percentile(vals, 0.5));
    }
  }
}

function formatMeasureValue(val: number, measure: MeasureKey): string {
  switch (measure) {
    case 'slaPct':
      return `${val}%`;
    case 'medianRes':
    case 'avgRes':
      return `${val}h`;
    case 'medianFrMin':
      return `${val}m`;
    default:
      return String(val);
  }
}

export const CustomChartBuilderModal: React.FC<CustomChartBuilderModalProps> = ({
  isOpen,
  onClose,
  tickets,
  viewLabel,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [groupBy, setGroupBy] = useState<DimensionKey>('category');
  const [stackBy, setStackBy] = useState<DimensionKey>('priority');
  const [measure, setMeasure] = useState<MeasureKey>('count');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const effectiveTitle =
    customTitle.trim() ||
    `${MEASURE_LABELS[measure]} by ${DIMENSION_LABELS[groupBy]}${
      chartKind === 'stacked' ? ` (Stacked by ${DIMENSION_LABELS[stackBy]})` : ''
    }`;

  const aggregated = useMemo(() => {
    const groups = new Map<string, {key: string; label: string; items: TicketRecord[]}>();
    for (const t of tickets) {
      const dim = extractDimensionValue(t, groupBy);
      const existing = groups.get(dim.key);
      if (existing) {
        existing.items.push(t);
      } else {
        groups.set(dim.key, {key: dim.key, label: dim.label, items: [t]});
      }
    }

    const isTimeAxis = groupBy === 'week' || groupBy === 'month';
    const entries = Array.from(groups.values()).map((g) => ({
      ...g,
      value: computeMeasure(g.items, measure),
      count: g.items.length,
    }));

    entries.sort((a, b) => {
      if (isTimeAxis) return a.key.localeCompare(b.key);
      return b.value - a.value;
    });

    // Limit non-time dimensions to top 12 for crisp readability
    return isTimeAxis ? entries.slice(-16) : entries.slice(0, 12);
  }, [tickets, groupBy, measure]);

  const stackSeriesKeys = useMemo(() => {
    if (chartKind !== 'stacked') return [];
    const counts = new Map<string, number>();
    for (const t of tickets) {
      const s = extractDimensionValue(t, stackBy).label;
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => k);
  }, [tickets, stackBy, chartKind]);

  if (!isOpen) return null;

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const rawSvg = serializer.serializeToString(svgRef.current);
    const blob = new Blob([rawSvg], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freshops-chart-${groupBy}-${measure}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const width = 820;
  const height = 300;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...aggregated.map((d) => (chartKind === 'stacked' ? d.count : d.value))
  );
  const yMax = measure === 'slaPct' ? 100 : Math.ceil(maxVal * 1.12);
  const totalSum = aggregated.reduce((acc, d) => acc + d.value, 0) || 1;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-slate-950/75 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create Chart from Filtered View"
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-xl p-6 overflow-y-auto space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Create Chart from Filtered View
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              Source: {viewLabel} · {tickets.length} tickets
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aggregated.length === 0}
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download SVG
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chart builder"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Builder Configuration Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <label htmlFor="chart-kind" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Chart Type
            </label>
            <select
              id="chart-kind"
              value={chartKind}
              onChange={(e) => setChartKind(e.target.value as ChartKind)}
              className="w-full text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
            >
              <option value="bar">Bar Chart</option>
              <option value="stacked">Stacked Bar (by Count)</option>
              <option value="line">Trend Line</option>
              <option value="donut">Donut Share</option>
            </select>
          </div>

          <div>
            <label htmlFor="chart-groupby" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Group By (Dimension)
            </label>
            <select
              id="chart-groupby"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as DimensionKey)}
              className="w-full text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
            >
              {Object.entries(DIMENSION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {chartKind === 'stacked' ? (
            <div>
              <label htmlFor="chart-stackby" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Stack / Split By
              </label>
              <select
                id="chart-stackby"
                value={stackBy}
                onChange={(e) => setStackBy(e.target.value as DimensionKey)}
                className="w-full text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
              >
                {(Object.entries(DIMENSION_LABELS) as Array<[DimensionKey, string]>)
                  .filter(([k]) => k !== 'week' && k !== 'month' && k !== groupBy)
                  .map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="chart-measure" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Measure (Metric)
              </label>
              <select
                id="chart-measure"
                value={measure}
                onChange={(e) => setMeasure(e.target.value as MeasureKey)}
                className="w-full text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(MEASURE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="chart-title-input" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Chart Title
            </label>
            <input
              id="chart-title-input"
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Auto-generated title"
              className="w-full text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Rendered Visualization */}
        {aggregated.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
            No tickets available in this filtered view to plot.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                {effectiveTitle}
              </h3>
              {chartKind === 'stacked' && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  {stackSeriesKeys.map((sk, idx) => (
                    <span key={sk} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-xs inline-block"
                        style={{backgroundColor: PALETTE[idx % PALETTE.length]}}
                      />
                      {sk}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {chartKind === 'donut' ? (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center py-2">
                <div className="md:col-span-6 flex justify-center">
                  <svg
                    ref={svgRef}
                    viewBox="0 0 280 280"
                    className="w-64 h-64 overflow-visible"
                  >
                    {(() => {
                      const cx = 140;
                      const cy = 140;
                      const r = 98;
                      const circ = 2 * Math.PI * r;
                      let offset = 0;

                      return aggregated.map((item, idx) => {
                        const frac = item.value / totalSum;
                        const segLen = frac * circ;
                        const dashOffset = -offset;
                        offset += segLen;
                        return (
                          <circle
                            key={item.key}
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill="none"
                            stroke={PALETTE[idx % PALETTE.length]}
                            strokeWidth={hoveredIdx === idx ? 40 : 34}
                            strokeDasharray={`${segLen} ${circ - segLen}`}
                            strokeDashoffset={dashOffset}
                            transform={`rotate(-90 ${cx} ${cy})`}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            className="cursor-pointer transition-all"
                          />
                        );
                      });
                    })()}
                    <text
                      x="140"
                      y="136"
                      textAnchor="middle"
                      className="fill-slate-900 dark:fill-slate-100 text-xl font-bold font-mono tabular-nums"
                    >
                      {hoveredIdx !== null && aggregated[hoveredIdx]
                        ? formatMeasureValue(aggregated[hoveredIdx].value, measure)
                        : tickets.length}
                    </text>
                    <text
                      x="140"
                      y="156"
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[11px]"
                    >
                      {hoveredIdx !== null && aggregated[hoveredIdx]
                        ? aggregated[hoveredIdx].label.slice(0, 20)
                        : 'Filtered tickets'}
                    </text>
                  </svg>
                </div>

                <div className="md:col-span-6 space-y-2">
                  {aggregated.map((item, idx) => (
                    <div
                      key={item.key}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-md ${
                        hoveredIdx === idx ? 'bg-slate-100 dark:bg-slate-800/80' : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{backgroundColor: PALETTE[idx % PALETTE.length]}}
                        />
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{item.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                        {formatMeasureValue(item.value, measure)} (
                        {((item.value / totalSum) * 100).toFixed(1)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <svg
                ref={svgRef}
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto overflow-visible bg-white dark:bg-[#0F1B2E] rounded-lg"
              >
                {/* Gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padTop + plotH * (1 - t);
                  const tickVal = Math.round(yMax * t);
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
                        {formatMeasureValue(tickVal, chartKind === 'stacked' ? 'count' : measure)}
                      </text>
                    </g>
                  );
                })}

                {chartKind === 'line' ? (
                  <>
                    <polyline
                      fill="none"
                      className="stroke-[#0F4C81] dark:stroke-sky-400"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={aggregated
                        .map((d, idx) => {
                          const x =
                            aggregated.length === 1
                              ? padLeft + plotW / 2
                              : padLeft + (idx / (aggregated.length - 1)) * plotW;
                          const y = padTop + plotH - (d.value / yMax) * plotH;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                    {aggregated.map((d, idx) => {
                      const x =
                        aggregated.length === 1
                          ? padLeft + plotW / 2
                          : padLeft + (idx / (aggregated.length - 1)) * plotW;
                      const y = padTop + plotH - (d.value / yMax) * plotH;
                      return (
                        <g
                          key={d.key}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        >
                          <circle
                            cx={x}
                            cy={y}
                            r={hoveredIdx === idx ? 5.5 : 3.8}
                            className="fill-[#0F4C81] dark:fill-sky-400 stroke-white dark:stroke-[#0F1B2E]"
                            strokeWidth="1.5"
                          />
                          <text
                            x={x}
                            y={y - 10}
                            textAnchor="middle"
                            className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono tabular-nums"
                          >
                            {formatMeasureValue(d.value, measure)}
                          </text>
                          <text
                            x={x}
                            y={height - 20}
                            textAnchor="middle"
                            className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                          >
                            {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                          </text>
                        </g>
                      );
                    })}
                  </>
                ) : (
                  aggregated.map((d, idx) => {
                    const stepX = plotW / aggregated.length;
                    const barW = Math.min(44, Math.max(14, stepX * 0.6));
                    const x = padLeft + stepX * idx + (stepX - barW) / 2;

                    if (chartKind === 'stacked') {
                      let currentY = padTop + plotH;
                      return (
                        <g
                          key={d.key}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        >
                          {stackSeriesKeys.map((sk, sIdx) => {
                            const segCount = d.items.filter(
                              (item) => extractDimensionValue(item, stackBy).label === sk
                            ).length;
                            const segH = (segCount / yMax) * plotH;
                            currentY -= segH;
                            return (
                              <rect
                                key={sk}
                                x={x}
                                y={currentY}
                                width={barW}
                                height={Math.max(0, segH)}
                                fill={PALETTE[sIdx % PALETTE.length]}
                              />
                            );
                          })}
                          <text
                            x={x + barW / 2}
                            y={padTop + plotH - (d.count / yMax) * plotH - 6}
                            textAnchor="middle"
                            className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono tabular-nums"
                          >
                            {d.count}
                          </text>
                          <text
                            x={x + barW / 2}
                            y={height - 20}
                            textAnchor="middle"
                            className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                          >
                            {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                          </text>
                        </g>
                      );
                    }

                    const barH = (d.value / yMax) * plotH;
                    const y = padTop + plotH - barH;
                    return (
                      <g
                        key={d.key}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={Math.max(2, barH)}
                          rx={3}
                          className={
                            hoveredIdx === idx
                              ? 'fill-[#0369A1] dark:fill-sky-400'
                              : 'fill-[#0F4C81] dark:fill-sky-500'
                          }
                        />
                        <text
                          x={x + barW / 2}
                          y={y - 6}
                          textAnchor="middle"
                          className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono tabular-nums"
                        >
                          {formatMeasureValue(d.value, measure)}
                        </text>
                        <text
                          x={x + barW / 2}
                          y={height - 20}
                          textAnchor="middle"
                          className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                        >
                          {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                        </text>
                      </g>
                    );
                  })
                )}
              </svg>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
