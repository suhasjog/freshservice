import React, {useMemo, useState} from 'react';
import {AlertTriangle, ArrowRight} from 'lucide-react';
import type {AgentProfile} from '../../types/ticket';
import {
  buildAgentCapacityUtilization,
  type AgentCapacityItem,
  type AgentCapacityStatus,
} from '../../utils/analytics';

interface ResourceCapacityUtilizationChartProps {
  weekHeaders: Array<{key: string; label: string; startDate: string; endDate: string}>;
  agents: AgentProfile[];
  currentWeekKey: string;
  selectedWeekKey: string;
  selectedAgent: string | null;
  onSelectAgent: (agentName: string) => void;
  onSelectWeekAndAgent?: (agentName: string, weekKey: string) => void;
  onJumpToExplorerAgent: (agentName: string) => void;
}

type SortMode = 'utilization' | 'load' | 'delta';
type FilterMode = 'all' | 'above_typical';
type WeekScopeMode = 'current' | 'selected';

function statusMeta(status: AgentCapacityStatus): {
  label: string;
  shortLabel: string;
  barClass: string;
  textClass: string;
  rowBgClass: string;
} {
  switch (status) {
    case 'over_capacity':
      return {
        label: 'Over Capacity',
        shortLabel: 'Over',
        barClass: 'fill-red-600 dark:fill-red-500',
        textClass: 'text-[#B91C1C] dark:text-red-400 fill-[#B91C1C] dark:fill-red-400',
        rowBgClass: 'fill-red-50/70 dark:fill-red-950/25',
      };
    case 'above_typical':
      return {
        label: 'Above Typical',
        shortLabel: 'Above',
        barClass: 'fill-amber-500 dark:fill-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400 fill-amber-700 dark:fill-amber-400',
        rowBgClass: 'fill-amber-50/60 dark:fill-amber-950/20',
      };
    case 'within_capacity':
      return {
        label: 'Within Typical',
        shortLabel: 'Nominal',
        barClass: 'fill-sky-600 dark:fill-sky-400',
        textClass: 'text-slate-700 dark:text-slate-300 fill-slate-700 dark:fill-slate-300',
        rowBgClass: 'fill-transparent',
      };
    case 'underutilized':
      return {
        label: 'Light Load',
        shortLabel: 'Light',
        barClass: 'fill-slate-400 dark:fill-slate-500',
        textClass: 'text-slate-500 dark:text-slate-400 fill-slate-500 dark:fill-slate-400',
        rowBgClass: 'fill-transparent',
      };
  }
}

export const ResourceCapacityUtilizationChart: React.FC<ResourceCapacityUtilizationChartProps> = ({
  weekHeaders,
  agents,
  currentWeekKey,
  selectedWeekKey,
  selectedAgent,
  onSelectAgent,
  onSelectWeekAndAgent,
  onJumpToExplorerAgent,
}) => {
  const [sortMode, setSortMode] = useState<SortMode>('utilization');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [weekScope, setWeekScope] = useState<WeekScopeMode>('current');
  const [hoveredAgent, setHoveredAgent] = useState<string | null>(null);

  const hasDistinctSelectedWeek =
    Boolean(currentWeekKey) && Boolean(selectedWeekKey) && currentWeekKey !== selectedWeekKey;

  const effectiveWeekKey =
    weekScope === 'selected' && hasDistinctSelectedWeek
      ? selectedWeekKey
      : currentWeekKey || selectedWeekKey;

  const utilization = useMemo(
    () => buildAgentCapacityUtilization(weekHeaders, agents, effectiveWeekKey),
    [weekHeaders, agents, effectiveWeekKey]
  );

  const currentWeekObj = useMemo(
    () => weekHeaders.find((w) => w.key === currentWeekKey) ?? null,
    [weekHeaders, currentWeekKey]
  );
  const selectedWeekObj = useMemo(
    () => weekHeaders.find((w) => w.key === selectedWeekKey) ?? null,
    [weekHeaders, selectedWeekKey]
  );

  const sortedAndFilteredItems = useMemo(() => {
    const base =
      filterMode === 'above_typical'
        ? utilization.items.filter((i) => i.isAboveTypical)
        : [...utilization.items];

    return base.sort((a, b) => {
      if (sortMode === 'load') {
        return b.currentLoad - a.currentLoad || b.deltaFromAvg - a.deltaFromAvg;
      }
      if (sortMode === 'delta') {
        return b.deltaFromAvg - a.deltaFromAvg || b.currentLoad - a.currentLoad;
      }
      const aPct = a.utilizationVsAvgPct ?? (a.currentLoad > 0 ? 999 : 0);
      const bPct = b.utilizationVsAvgPct ?? (b.currentLoad > 0 ? 999 : 0);
      return bPct - aPct || b.deltaFromAvg - a.deltaFromAvg || b.currentLoad - a.currentLoad;
    });
  }, [utilization.items, filterMode, sortMode]);

  const peakAgent = useMemo(() => {
    if (utilization.items.length === 0) return null;
    return [...utilization.items].sort((a, b) => {
      const aPct = a.utilizationVsAvgPct ?? (a.currentLoad > 0 ? 999 : 0);
      const bPct = b.utilizationVsAvgPct ?? (b.currentLoad > 0 ? 999 : 0);
      return bPct - aPct || b.deltaFromAvg - a.deltaFromAvg;
    })[0];
  }, [utilization.items]);

  const focusedItem: AgentCapacityItem | null = useMemo(() => {
    if (hoveredAgent) {
      return utilization.items.find((i) => i.agent === hoveredAgent) ?? null;
    }
    if (selectedAgent) {
      return utilization.items.find((i) => i.agent === selectedAgent) ?? null;
    }
    return peakAgent;
  }, [hoveredAgent, selectedAgent, utilization.items, peakAgent]);

  if (agents.length === 0 || weekHeaders.length === 0) {
    return (
      <section
        aria-label="Resource Capacity Utilization"
        className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6"
      >
        <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
          Resource Capacity Utilization
        </h2>
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No agent workload records match the current filters.
        </div>
      </section>
    );
  }

  // SVG Layout geometry
  const width = 920;
  const padLeft = 178;
  const padRight = 188;
  const padTop = 30;
  const padBottom = 16;
  const rowHeight = 44;
  const plotW = width - padLeft - padRight;
  const chartHeight =
    padTop + Math.max(1, sortedAndFilteredItems.length) * rowHeight + padBottom;

  const rawMax = utilization.maxScaleValue;
  const tickStep = rawMax <= 10 ? 2 : rawMax <= 25 ? 5 : rawMax <= 50 ? 10 : 20;
  const xMax = Math.max(tickStep, Math.ceil((rawMax * 1.1) / tickStep) * tickStep);
  const ticks: number[] = [];
  for (let v = 0; v <= xMax; v += tickStep) {
    ticks.push(v);
  }

  const xFor = (val: number) => padLeft + (Math.min(xMax, Math.max(0, val)) / xMax) * plotW;
  const weeklyTarget = agents[0]?.weeklyCapacityTarget ?? 6;
  const showTargetLine = weeklyTarget > 0 && weeklyTarget <= xMax;

  const handleRowClick = (agentName: string) => {
    if (onSelectWeekAndAgent) {
      onSelectWeekAndAgent(agentName, utilization.targetWeekKey);
    } else {
      onSelectAgent(agentName);
    }
  };

  return (
    <section
      aria-label="Resource Capacity Utilization"
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
    >
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Resource Capacity Utilization
            </h2>
            {utilization.aboveTypicalCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-red-400 font-mono tabular-nums">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {utilization.aboveTypicalCount} of {utilization.items.length} above typical
              </span>
            ) : (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                All agents within historical baseline
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {utilization.targetWeekKey === currentWeekKey ? 'Current week' : 'Selected week'} (
            {utilization.targetWeekLabel}) ticket load vs each agent&apos;s{' '}
            {utilization.priorWeeksCount > 0
              ? `${utilization.priorWeeksCount}-week historical weekly average`
              : 'historical weekly average'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasDistinctSelectedWeek && currentWeekObj && selectedWeekObj && (
            <div
              role="group"
              aria-label="Capacity comparison week"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setWeekScope('current')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  weekScope === 'current'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Current ({currentWeekObj.key.slice(5)})
              </button>
              <button
                type="button"
                onClick={() => setWeekScope('selected')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  weekScope === 'selected'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Selected ({selectedWeekObj.key.slice(5)})
              </button>
            </div>
          )}

          {/* Filter: All vs Above Typical */}
          <div
            role="group"
            aria-label="Filter agents by capacity status"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({utilization.items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('above_typical')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'above_typical'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Above Typical ({utilization.aboveTypicalCount})
            </button>
          </div>

          {/* Sort Order */}
          <div
            role="group"
            aria-label="Sort agent capacity chart"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
          >
            {(
              [
                {key: 'utilization', label: '% vs Avg'},
                {key: 'load', label: 'Load'},
                {key: 'delta', label: 'Overrun'},
              ] as Array<{key: SortMode; label: string}>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortMode(opt.key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sortMode === opt.key
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unboxed Capacity Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Agents Above Typical</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span
              className={`text-lg font-bold font-mono tabular-nums ${
                utilization.overCapacityCount > 0
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : utilization.aboveTypicalCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {utilization.aboveTypicalCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              of {utilization.items.length} active
            </span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {utilization.overCapacityCount} at 125%+ of historical avg
          </div>
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Team Load vs Baseline</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {utilization.totalCurrentLoad}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              vs {utilization.totalHistoricalAvg.toFixed(1)} avg
            </span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {utilization.teamUtilizationVsAvgPct !== null
              ? `${utilization.teamUtilizationVsAvgPct}% of team weekly baseline`
              : 'Initial week baseline'}
          </div>
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Within Typical Range</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {utilization.withinCapacityCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">agents</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            At or below historical avg
          </div>
        </div>

        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Highest Utilization</div>
          {peakAgent ? (
            <button
              type="button"
              onClick={() => handleRowClick(peakAgent.agent)}
              className="mt-0.5 text-sm font-semibold text-[#0B2545] dark:text-sky-300 hover:text-sky-700 dark:hover:text-sky-200 truncate block max-w-full text-left cursor-pointer"
            >
              {peakAgent.agent}{' '}
              <span
                className={`font-mono tabular-nums text-xs ${
                  peakAgent.isAboveTypical
                    ? statusMeta(peakAgent.status).textClass
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                (
                {peakAgent.utilizationVsAvgPct !== null
                  ? `${peakAgent.utilizationVsAvgPct}%`
                  : `+${peakAgent.currentLoad}`}
                )
              </span>
            </button>
          ) : (
            <div className="mt-0.5 text-sm text-slate-500">—</div>
          )}
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {peakAgent
              ? `${peakAgent.currentLoad} tickets vs ${peakAgent.historicalAvg.toFixed(1)} avg`
              : 'No data'}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs bg-red-600 dark:bg-red-500 inline-block" />
            Over Capacity (125%+ of avg)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs bg-amber-500 dark:bg-amber-400 inline-block" />
            Above Typical (101–124%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-xs bg-sky-600 dark:bg-sky-400 inline-block" />
            Within Typical (65–100%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-slate-300/80 dark:bg-slate-600/70 border-r-2 border-slate-900 dark:border-white inline-block" />
            Historical Weekly Avg
          </span>
          {showTargetLine && (
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span className="w-3 border-t border-dashed border-sky-700 dark:border-sky-400 inline-block" />
              Team Target ({weeklyTarget}/wk)
            </span>
          )}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Click any agent row to inspect weekly tickets
        </span>
      </div>

      {/* Bullet Benchmark SVG Chart */}
      {sortedAndFilteredItems.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            No agents are currently above their historical weekly average in {utilization.targetWeekLabel}.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every active agent is operating at or below their typical weekly load.
          </p>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="mt-1 inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Show all {utilization.items.length} agents
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${chartHeight}`}
            className="w-full min-w-[680px] h-auto select-none"
            role="img"
            aria-label="Resource Capacity Utilization horizontal bullet chart comparing current weekly ticket load against historical weekly average per agent"
          >
            {/* X-axis column headers */}
            <text
              x={12}
              y={18}
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
            >
              Agent &amp; Group
            </text>
            <text
              x={padLeft + plotW + 14}
              y={18}
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
            >
              Load / Avg · Status
            </text>

            {/* Vertical gridlines & X ticks */}
            {ticks.map((tick) => {
              const tx = xFor(tick);
              return (
                <g key={`tick-${tick}`}>
                  <line
                    x1={tx}
                    y1={padTop - 4}
                    x2={tx}
                    y2={chartHeight - padBottom}
                    className="stroke-slate-200 dark:stroke-slate-800"
                    strokeWidth="1"
                  />
                  <text
                    x={tx}
                    y={18}
                    textAnchor="middle"
                    className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Team weekly target dashed guide */}
            {showTargetLine && (
              <g className="pointer-events-none">
                <line
                  x1={xFor(weeklyTarget)}
                  y1={padTop - 4}
                  x2={xFor(weeklyTarget)}
                  y2={chartHeight - padBottom}
                  className="stroke-sky-700/50 dark:stroke-sky-400/50"
                  strokeWidth="1.25"
                  strokeDasharray="4 3"
                />
              </g>
            )}

            {/* Agent Rows */}
            {sortedAndFilteredItems.map((item, idx) => {
              const y0 = padTop + idx * rowHeight;
              const cy = y0 + rowHeight / 2;
              const meta = statusMeta(item.status);
              const isSelected = item.agent === selectedAgent;
              const isHovered = item.agent === hoveredAgent;

              const avgX = xFor(item.historicalAvg);
              const curX = xFor(item.currentLoad);
              const avgWidth = Math.max(item.historicalAvg > 0 ? 3 : 0, avgX - padLeft);
              const curWidth = Math.max(item.currentLoad > 0 ? 4 : 0, curX - padLeft);

              const displayAgent =
                item.agent.length > 22 ? `${item.agent.slice(0, 21)}…` : item.agent;
              const displayGroup =
                item.group.length > 25 ? `${item.group.slice(0, 24)}…` : item.group;

              const pctText =
                item.utilizationVsAvgPct !== null
                  ? `${item.utilizationVsAvgPct}%`
                  : `+${item.currentLoad}`;

              return (
                <g
                  key={item.agent}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.agent} (${item.group}): ${item.currentLoad} current tickets vs ${item.historicalAvg.toFixed(1)} historical weekly average, ${meta.label}`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() => setHoveredAgent(item.agent)}
                  onMouseLeave={() => setHoveredAgent(null)}
                  onClick={() => handleRowClick(item.agent)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleRowClick(item.agent);
                    }
                  }}
                >
                  {/* Row Backdrop (highlights above-typical & active selection) */}
                  <rect
                    x={2}
                    y={y0 + 2}
                    width={width - 4}
                    height={rowHeight - 4}
                    rx={6}
                    className={
                      isSelected
                        ? 'fill-sky-50/90 dark:fill-sky-950/55 stroke-sky-300 dark:stroke-sky-700'
                        : isHovered
                          ? 'fill-slate-100/80 dark:fill-slate-800/70 stroke-slate-200 dark:stroke-slate-700'
                          : item.isAboveTypical
                            ? meta.rowBgClass
                            : 'fill-transparent'
                    }
                    strokeWidth={isSelected || isHovered ? 1 : 0}
                  />

                  {/* Left hairline row divider */}
                  {idx > 0 && (
                    <line
                      x1={8}
                      y1={y0}
                      x2={width - 8}
                      y2={y0}
                      className="stroke-slate-100 dark:stroke-slate-800/80 pointer-events-none"
                      strokeWidth="1"
                    />
                  )}

                  {/* Agent Name & Group */}
                  <text
                    x={12}
                    y={cy - 3}
                    className={`text-[12px] ${
                      item.isAboveTypical
                        ? 'font-semibold fill-slate-900 dark:fill-slate-100'
                        : 'font-medium fill-slate-800 dark:fill-slate-200'
                    }`}
                  >
                    {displayAgent}
                  </text>
                  <text
                    x={12}
                    y={cy + 11}
                    className="text-[10px] fill-slate-500 dark:fill-slate-400"
                  >
                    {displayGroup}
                  </text>

                  {/* Plot Track */}
                  <rect
                    x={padLeft}
                    y={cy - 10}
                    width={plotW}
                    height={20}
                    rx={4}
                    className="fill-slate-100/90 dark:fill-slate-800/75"
                  />

                  {/* Historical Weekly Average Baseline Band */}
                  {avgWidth > 0 && (
                    <rect
                      x={padLeft}
                      y={cy - 10}
                      width={avgWidth}
                      height={20}
                      rx={3}
                      className="fill-slate-300/75 dark:fill-slate-600/60"
                    />
                  )}

                  {/* Current Ticket Load Bar */}
                  {curWidth > 0 ? (
                    <rect
                      x={padLeft}
                      y={cy - 5}
                      width={curWidth}
                      height={10}
                      rx={3}
                      className={meta.barClass}
                    />
                  ) : (
                    <rect
                      x={padLeft}
                      y={cy - 5}
                      width={2}
                      height={10}
                      rx={1}
                      className="fill-slate-300 dark:fill-slate-600"
                    />
                  )}

                  {/* Historical Average Benchmark Tick Marker */}
                  <line
                    x1={avgX}
                    y1={cy - 12}
                    x2={avgX}
                    y2={cy + 12}
                    className="stroke-slate-900 dark:stroke-white pointer-events-none"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />

                  {/* Right Tabular Readout: Load / Avg + Utilization & Status */}
                  <text
                    x={padLeft + plotW + 14}
                    y={cy - 2}
                    className="text-[11px] font-mono tabular-nums fill-slate-900 dark:fill-slate-100 font-semibold"
                  >
                    {item.currentLoad}{' '}
                    <tspan className="font-normal fill-slate-500 dark:fill-slate-400">
                      / {item.historicalAvg.toFixed(1)} avg
                    </tspan>
                  </text>
                  <text
                    x={padLeft + plotW + 14}
                    y={cy + 11}
                    className={`text-[10px] font-mono tabular-nums font-medium ${meta.textClass}`}
                  >
                    {pctText} · {meta.shortLabel}
                    {item.deltaFromAvg > 0 ? ` (+${item.deltaFromAvg.toFixed(1)})` : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Focused Agent Detail Strip */}
      {focusedItem && (
        <div className="px-3.5 py-2.5 bg-slate-900 dark:bg-slate-950 dark:border dark:border-slate-700 text-slate-100 rounded-lg text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div>
              <span className="font-semibold text-white">{focusedItem.agent}</span>{' '}
              <span className="text-slate-400">({focusedItem.group})</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-200">
              <span>
                {utilization.targetWeekLabel}:{' '}
                <strong className="text-white">{focusedItem.currentLoad}</strong> tickets
              </span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span>
                Hist. Avg: <strong className="text-white">{focusedItem.historicalAvg.toFixed(1)}</strong>/wk
                {focusedItem.priorWeeksCount > 0 ? ` (peak ${focusedItem.priorPeakLoad})` : ''}
              </span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span
                className={
                  focusedItem.status === 'over_capacity'
                    ? 'text-red-300 font-semibold'
                    : focusedItem.status === 'above_typical'
                      ? 'text-amber-300 font-semibold'
                      : 'text-sky-300'
                }
              >
                {statusMeta(focusedItem.status).label} (
                {focusedItem.deltaFromAvg >= 0
                  ? `+${focusedItem.deltaFromAvg.toFixed(1)}`
                  : focusedItem.deltaFromAvg.toFixed(1)}{' '}
                vs avg)
              </span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span>
                Open backlog: {focusedItem.totalActiveOpenTickets} · SLA:{' '}
                {focusedItem.overallSlaPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onJumpToExplorerAgent(focusedItem.agent)}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Inspect tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </section>
  );
};
