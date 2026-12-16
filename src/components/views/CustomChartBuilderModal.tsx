import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowRight, Download, ExternalLink, X} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {getPeriodInfo, mean, percentile} from '../../utils/analytics';
import {
  buildInteractiveShareHtml,
  type SharedChartKind,
  type SharedCustomChartConfig,
  type SharedDimensionKey,
  type SharedMeasureKey,
  triggerFileDownload,
} from '../../utils/chartShare';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {ShareChartPopover} from '../ui/ShareChartPopover';

type ChartKind = SharedChartKind;
type DimensionKey = SharedDimensionKey;
type MeasureKey = SharedMeasureKey;

interface CustomChartBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  tickets: TicketRecord[];
  viewLabel: string;
  freshserviceDomain?: string | null;
  initialConfig?: Partial<SharedCustomChartConfig> | null;
  buildShareUrl: (config: SharedCustomChartConfig) => string;
  buildSegmentDrillUrl?: (groupBy: DimensionKey, key: string, label: string) => string;
  onDrillToSegment?: (groupBy: DimensionKey, key: string, label: string) => void;
}

const DIMENSION_LABELS: Record<DimensionKey, string> = {
  category: 'Category',
  agent: 'Agent',
  group: 'Group',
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
  '#2563EB',
  '#0284C7',
  '#15803D',
  '#D97706',
  '#DC2626',
  '#6D28D9',
  '#0D9488',
  '#475569',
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
      return {
        key: t.slaBreached ? 'Breached' : 'Within SLA',
        label: t.slaBreached ? 'Breached' : 'Within SLA',
      };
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
  freshserviceDomain,
  initialConfig,
  buildShareUrl,
  buildSegmentDrillUrl,
  onDrillToSegment,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartKind, setChartKind] = useState<ChartKind>(initialConfig?.chartKind ?? 'bar');
  const [groupBy, setGroupBy] = useState<DimensionKey>(initialConfig?.groupBy ?? 'category');
  const [stackBy, setStackBy] = useState<DimensionKey>(initialConfig?.stackBy ?? 'priority');
  const [measure, setMeasure] = useState<MeasureKey>(initialConfig?.measure ?? 'count');
  const [customTitle, setCustomTitle] = useState<string>(initialConfig?.customTitle ?? '');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedSegmentKey, setSelectedSegmentKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialConfig) {
      if (initialConfig.chartKind) setChartKind(initialConfig.chartKind);
      if (initialConfig.groupBy) setGroupBy(initialConfig.groupBy);
      if (initialConfig.stackBy) setStackBy(initialConfig.stackBy);
      if (initialConfig.measure) setMeasure(initialConfig.measure);
      if (typeof initialConfig.customTitle === 'string') setCustomTitle(initialConfig.customTitle);
    }
    setSelectedSegmentKey(null);
  }, [isOpen, initialConfig]);

  useEffect(() => {
    setSelectedSegmentKey(null);
  }, [groupBy, chartKind, measure]);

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

  const selectedSegment = useMemo(() => {
    if (!selectedSegmentKey) return null;
    return aggregated.find((d) => d.key === selectedSegmentKey) ?? null;
  }, [aggregated, selectedSegmentKey]);

  if (!isOpen) return null;

  const getCurrentConfig = (): SharedCustomChartConfig => ({
    chartKind,
    groupBy,
    stackBy,
    measure,
    ...(customTitle.trim() ? {customTitle: customTitle.trim()} : {}),
  });

  const getCurrentShareUrl = () => buildShareUrl(getCurrentConfig());

  const getSerializedSvg = (): string => {
    if (!svgRef.current) return '';
    const serializer = new XMLSerializer();
    return serializer.serializeToString(svgRef.current);
  };

  const handleDownloadSvg = () => {
    const rawSvg = getSerializedSvg();
    if (!rawSvg) return;
    triggerFileDownload(rawSvg, `freshops-chart-${groupBy}-${measure}.svg`, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadInteractiveHtml = () => {
    const rawSvg = getSerializedSvg();
    if (!rawSvg) return;
    const html = buildInteractiveShareHtml({
      title: effectiveTitle,
      subtitle: `Source: ${viewLabel} · ${tickets.length} tickets`,
      svgMarkup: rawSvg,
      liveShareUrl: getCurrentShareUrl(),
      freshserviceDomain,
      segments: aggregated.map((d) => ({
        key: d.key,
        label: d.label,
        metricSummary:
          chartKind === 'stacked'
            ? `${d.count} tickets`
            : `${formatMeasureValue(d.value, measure)} (${d.count} tickets)`,
        portalUrl: buildSegmentDrillUrl ? buildSegmentDrillUrl(groupBy, d.key, d.label) : null,
        tickets: d.items,
      })),
    });
    triggerFileDownload(html, `freshops-shared-chart-${groupBy}-${measure}.html`, 'text/html;charset=utf-8');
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
      className="fixed inset-0 z-50 bg-md-scrim/45 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create Chart from Filtered View"
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] bg-md-surface-lowest border border-md-outline-variant/70 rounded-3xl p-6 overflow-y-auto space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-md-outline-variant/60">
          <div>
            <h2 className="text-base font-display font-semibold text-md-on-surface">
              Create Chart from Filtered View
            </h2>
            <p className="text-xs text-md-on-surface-variant mt-0.5 font-mono tabular-nums">
              Source: {viewLabel} · {tickets.length} tickets
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {aggregated.length > 0 && (
              <ShareChartPopover
                getShareUrl={getCurrentShareUrl}
                onDownloadInteractiveHtml={handleDownloadInteractiveHtml}
                onDownloadSvg={handleDownloadSvg}
                alignRight
              />
            )}
            <button
              type="button"
              disabled={aggregated.length === 0}
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-md-on-surface border border-md-outline-variant hover:bg-md-surface-container rounded-full disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download SVG
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chart builder"
              className="p-1.5 rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Builder Configuration Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-md-outline-variant/50">
          <div>
            <label htmlFor="chart-kind" className="block text-xs font-medium text-md-on-surface-variant mb-1">
              Chart Type
            </label>
            <select
              id="chart-kind"
              value={chartKind}
              onChange={(e) => setChartKind(e.target.value as ChartKind)}
              className="w-full text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-2 text-md-on-surface"
            >
              <option value="bar">Bar Chart</option>
              <option value="stacked">Stacked Bar (by Count)</option>
              <option value="line">Trend Line</option>
              <option value="donut">Donut Share</option>
            </select>
          </div>

          <div>
            <label htmlFor="chart-groupby" className="block text-xs font-medium text-md-on-surface-variant mb-1">
              Group By (Dimension)
            </label>
            <select
              id="chart-groupby"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as DimensionKey)}
              className="w-full text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-2 text-md-on-surface"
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
              <label htmlFor="chart-stackby" className="block text-xs font-medium text-md-on-surface-variant mb-1">
                Stack / Split By
              </label>
              <select
                id="chart-stackby"
                value={stackBy}
                onChange={(e) => setStackBy(e.target.value as DimensionKey)}
                className="w-full text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-2 text-md-on-surface"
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
              <label htmlFor="chart-measure" className="block text-xs font-medium text-md-on-surface-variant mb-1">
                Measure (Metric)
              </label>
              <select
                id="chart-measure"
                value={measure}
                onChange={(e) => setMeasure(e.target.value as MeasureKey)}
                className="w-full text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-2 text-md-on-surface"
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
            <label htmlFor="chart-title-input" className="block text-xs font-medium text-md-on-surface-variant mb-1">
              Chart Title
            </label>
            <input
              id="chart-title-input"
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Auto-generated title"
              className="w-full text-xs bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-2 text-md-on-surface placeholder:text-md-outline"
            />
          </div>
        </div>

        {/* Rendered Visualization */}
        {aggregated.length === 0 ? (
          <div className="py-16 text-center text-sm text-md-on-surface-variant">
            No tickets available in this filtered view to plot.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-display font-semibold text-md-on-surface">
                  {effectiveTitle}
                </h3>
                <p className="text-[11px] text-md-on-surface-variant mt-0.5">
                  Click any bar, slice, or point to inspect tickets and open clickable Freshservice links
                </p>
              </div>
              {chartKind === 'stacked' && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-md-on-surface-variant">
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
                        const drillUrl = buildSegmentDrillUrl
                          ? buildSegmentDrillUrl(groupBy, item.key, item.label)
                          : '#';
                        const isSelected = selectedSegmentKey === item.key;
                        return (
                          <a
                            key={item.key}
                            href={drillUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-seg-idx={idx}
                            onClick={(e) => {
                              e.preventDefault();
                              setSelectedSegmentKey((prev) => (prev === item.key ? null : item.key));
                            }}
                          >
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill="none"
                              stroke={PALETTE[idx % PALETTE.length]}
                              strokeWidth={hoveredIdx === idx || isSelected ? 40 : 34}
                              strokeDasharray={`${segLen} ${circ - segLen}`}
                              strokeDashoffset={dashOffset}
                              transform={`rotate(-90 ${cx} ${cy})`}
                              onMouseEnter={() => setHoveredIdx(idx)}
                              onMouseLeave={() => setHoveredIdx(null)}
                              className="cursor-pointer transition-all"
                            />
                          </a>
                        );
                      });
                    })()}
                    <text
                      x="140"
                      y="136"
                      textAnchor="middle"
                      className="fill-md-on-surface text-xl font-bold font-mono tabular-nums"
                    >
                      {hoveredIdx !== null && aggregated[hoveredIdx]
                        ? formatMeasureValue(aggregated[hoveredIdx].value, measure)
                        : selectedSegment
                          ? formatMeasureValue(selectedSegment.value, measure)
                          : tickets.length}
                    </text>
                    <text
                      x="140"
                      y="156"
                      textAnchor="middle"
                      className="fill-md-on-surface-variant text-[11px]"
                    >
                      {hoveredIdx !== null && aggregated[hoveredIdx]
                        ? aggregated[hoveredIdx].label.slice(0, 20)
                        : selectedSegment
                          ? selectedSegment.label.slice(0, 20)
                          : 'Filtered tickets'}
                    </text>
                  </svg>
                </div>

                <div className="md:col-span-6 space-y-2">
                  {aggregated.map((item, idx) => {
                    const isSelected = selectedSegmentKey === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={() =>
                          setSelectedSegmentKey((prev) => (prev === item.key ? null : item.key))
                        }
                        className={`w-full flex items-center justify-between text-xs px-3 py-1.5 rounded-xl transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-md-primary-container text-md-on-primary-container'
                            : hoveredIdx === idx
                              ? 'bg-md-surface-container'
                              : 'hover:bg-md-surface-low'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{backgroundColor: PALETTE[idx % PALETTE.length]}}
                          />
                          <span className="font-medium truncate">{item.label}</span>
                        </span>
                        <span className="font-mono tabular-nums text-md-on-surface-variant shrink-0">
                          {formatMeasureValue(item.value, measure)} (
                          {((item.value / totalSum) * 100).toFixed(1)}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <svg
                ref={svgRef}
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto overflow-visible bg-md-surface-lowest rounded-2xl"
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
                        stroke="#e2e8f0"
                        className="stroke-md-outline-variant/50"
                        strokeWidth="1"
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#64748b"
                        className="fill-md-outline text-[10px] font-mono tabular-nums"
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
                      stroke="#1d4ed8"
                      className="stroke-md-primary"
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
                      const drillUrl = buildSegmentDrillUrl
                        ? buildSegmentDrillUrl(groupBy, d.key, d.label)
                        : '#';
                      const isSelected = selectedSegmentKey === d.key;
                      return (
                        <a
                          key={d.key}
                          href={drillUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-seg-idx={idx}
                          onClick={(e) => {
                            e.preventDefault();
                            setSelectedSegmentKey((prev) => (prev === d.key ? null : d.key));
                          }}
                          className="cursor-pointer"
                        >
                          <g
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                          >
                            <circle cx={x} cy={y} r={14} fill="transparent" />
                            <circle
                              cx={x}
                              cy={y}
                              r={hoveredIdx === idx || isSelected ? 6 : 4}
                              fill={isSelected ? '#0284c7' : '#1d4ed8'}
                              stroke="#ffffff"
                              className={`${
                                isSelected ? 'fill-md-secondary' : 'fill-md-primary'
                              } stroke-md-surface-lowest`}
                              strokeWidth="1.5"
                            />
                            <text
                              x={x}
                              y={y - 10}
                              textAnchor="middle"
                              fill="#0f172a"
                              className="fill-md-on-surface text-[10px] font-mono tabular-nums"
                            >
                              {formatMeasureValue(d.value, measure)}
                            </text>
                            <text
                              x={x}
                              y={height - 20}
                              textAnchor="middle"
                              fill="#64748b"
                              className={`text-[10px] ${
                                isSelected
                                  ? 'fill-md-primary font-semibold'
                                  : 'fill-md-on-surface-variant'
                              }`}
                            >
                              {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                            </text>
                          </g>
                        </a>
                      );
                    })}
                  </>
                ) : (
                  aggregated.map((d, idx) => {
                    const stepX = plotW / aggregated.length;
                    const barW = Math.min(44, Math.max(14, stepX * 0.6));
                    const x = padLeft + stepX * idx + (stepX - barW) / 2;
                    const drillUrl = buildSegmentDrillUrl
                      ? buildSegmentDrillUrl(groupBy, d.key, d.label)
                      : '#';
                    const isSelected = selectedSegmentKey === d.key;

                    if (chartKind === 'stacked') {
                      let currentY = padTop + plotH;
                      return (
                        <a
                          key={d.key}
                          href={drillUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-seg-idx={idx}
                          onClick={(e) => {
                            e.preventDefault();
                            setSelectedSegmentKey((prev) => (prev === d.key ? null : d.key));
                          }}
                          className="cursor-pointer"
                        >
                          <g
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
                                  opacity={isSelected || hoveredIdx === idx ? 0.9 : 1}
                                />
                              );
                            })}
                            <text
                              x={x + barW / 2}
                              y={padTop + plotH - (d.count / yMax) * plotH - 6}
                              textAnchor="middle"
                              fill="#0f172a"
                              className="fill-md-on-surface text-[10px] font-mono tabular-nums"
                            >
                              {d.count}
                            </text>
                            <text
                              x={x + barW / 2}
                              y={height - 20}
                              textAnchor="middle"
                              fill="#64748b"
                              className={`text-[10px] ${
                                isSelected
                                  ? 'fill-md-primary font-semibold'
                                  : 'fill-md-on-surface-variant'
                              }`}
                            >
                              {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                            </text>
                          </g>
                        </a>
                      );
                    }

                    const barH = (d.value / yMax) * plotH;
                    const y = padTop + plotH - barH;
                    return (
                      <a
                        key={d.key}
                        href={drillUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-seg-idx={idx}
                        onClick={(e) => {
                          e.preventDefault();
                          setSelectedSegmentKey((prev) => (prev === d.key ? null : d.key));
                        }}
                        className="cursor-pointer"
                      >
                        <g
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        >
                          <rect
                            x={x}
                            y={y}
                            width={barW}
                            height={Math.max(2, barH)}
                            rx={4}
                            fill={isSelected || hoveredIdx === idx ? '#0284c7' : '#1d4ed8'}
                            className={
                              isSelected || hoveredIdx === idx
                                ? 'fill-md-secondary'
                                : 'fill-md-primary'
                            }
                          />
                          <text
                            x={x + barW / 2}
                            y={y - 6}
                            textAnchor="middle"
                            fill="#0f172a"
                            className="fill-md-on-surface text-[10px] font-mono tabular-nums"
                          >
                            {formatMeasureValue(d.value, measure)}
                          </text>
                          <text
                            x={x + barW / 2}
                            y={height - 20}
                            textAnchor="middle"
                            fill="#64748b"
                            className={`text-[10px] ${
                              isSelected
                                ? 'fill-md-primary font-semibold'
                                : 'fill-md-on-surface-variant'
                            }`}
                          >
                            {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
                          </text>
                        </g>
                      </a>
                    );
                  })
                )}
              </svg>
            )}

            {/* Interactive Drill-Down Ticket List with Clickable Freshservice Links */}
            {selectedSegment && (
              <div className="mt-3 pt-4 border-t border-md-outline-variant/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-display font-semibold text-md-on-surface">
                      {selectedSegment.label} · {selectedSegment.items.length}{' '}
                      {selectedSegment.items.length === 1 ? 'ticket' : 'tickets'}
                    </h4>
                    <p className="text-[11px] text-md-on-surface-variant">
                      Click any ticket ID to open directly in Freshservice
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {onDrillToSegment && (
                      <button
                        type="button"
                        onClick={() => {
                          onDrillToSegment(groupBy, selectedSegment.key, selectedSegment.label);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-full cursor-pointer"
                      >
                        <span>Open in Ticket Explorer</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedSegmentKey(null)}
                      className="px-3 py-1.5 text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-full cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto border border-md-outline-variant/60 rounded-2xl">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-md-surface-low text-md-on-surface-variant border-b border-md-outline-variant/60">
                      <tr>
                        <th className="py-2 px-3 font-medium">Ticket</th>
                        <th className="py-2 px-3 font-medium">Subject</th>
                        <th className="py-2 px-3 font-medium">Agent</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">State</th>
                        <th className="py-2 px-3 font-medium text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-md-outline-variant/40">
                      {selectedSegment.items.slice(0, 100).map((t) => {
                        const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                        const stateVal = t.state || t.status;
                        const isOverdueState = stateVal.toLowerCase().includes('overdue');
                        return (
                          <tr key={t.id} className="hover:bg-md-surface-low/70">
                            <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                              {ticketUrl ? (
                                <a
                                  href={ticketUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-md-primary hover:underline"
                                >
                                  <span>#{t.id}</span>
                                  <ExternalLink className="w-3 h-3 opacity-75" />
                                </a>
                              ) : (
                                <span>#{t.id}</span>
                              )}
                            </td>
                            <td className="py-2 px-3 max-w-[300px] truncate text-md-on-surface" title={t.subject}>
                              {t.subject}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap text-md-on-surface">
                              {t.agent}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap text-md-on-surface-variant">
                              {t.status}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={
                                  isOverdueState
                                    ? 'inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full bg-md-error-container text-md-on-error-container'
                                    : 'text-md-on-surface-variant'
                                }
                              >
                                {stateVal}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-md-on-surface-variant whitespace-nowrap">
                              {t.createdAt.slice(0, 10)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
