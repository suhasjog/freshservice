import React, {useMemo, useRef, useState} from 'react';
import {
  Activity,
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Filter,
  GitCompareArrows,
} from 'lucide-react';
import type {
  AnomalySensitivity,
  Granularity,
  PeriodBucket,
  TicketRecord,
} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  buildDaily7DayTrends,
  buildPriorityBreakdowns,
  buildSummaryTrendDrivers,
  buildTopInsights,
  computePercentChange,
  detectPeriodAnomalies,
  findDefaultCurrentPeriodKey,
  formatHours,
  generateActionableInsights,
  slicePeriodWindow,
} from '../../utils/analytics';
import {DailySparkline} from '../charts/DailySparkline';
import {PeriodVolumeChart} from '../charts/PeriodVolumeChart';
import {SlaBreachesOverTimeChart} from '../charts/SlaBreachesOverTimeChart';
import {TicketAgingHeatmap} from '../charts/TicketAgingHeatmap';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {PeriodNavigatorBar} from '../ui/PeriodNavigatorBar';
import {getDefaultWindowSize, PeriodWindowControl} from '../ui/PeriodWindowControl';
import {TrendDriverLine} from '../ui/TrendDriverLine';
import {AiInsightsPanel} from './AiInsightsPanel';
import {KpiSummary} from './KpiSummary';
import {PeriodOverPeriodPanel} from './PeriodOverPeriodPanel';
import {PinnedMetricsGrid} from './PinnedMetricsGrid';
import {TopInsightsCard} from './TopInsightsCard';

interface OverviewViewProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  activeScopeLabel: string;
  isInitialSyncing?: boolean;
  anomalyDetectionEnabled: boolean;
  anomalySensitivity: AnomalySensitivity;
  criticalVolumeExceeded?: boolean;
  criticalVolumeThreshold?: number;
  onOpenSettings: () => void;
  onChangeGranularity: (g: Granularity) => void;
  selectedPeriodKey: string | null;
  onSelectPeriodKey: (key: string) => void;
  onDrillToExplorer: (filters: {
    group?: string;
    periodKey?: string;
    category?: string;
    priority?: string;
    slaOnly?: 'all' | 'breached';
    statusGroup?: 'all' | 'active' | 'closed';
    agingBucket?: 'all' | '0_24h' | '24_48h' | '48h_7d' | 'over_48h' | 'over_7d' | 'breached_open';
  }) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  tickets,
  buckets,
  granularity,
  activeScopeLabel,
  isInitialSyncing = false,
  anomalyDetectionEnabled,
  anomalySensitivity,
  criticalVolumeExceeded = false,
  criticalVolumeThreshold,
  onOpenSettings,
  onChangeGranularity,
  selectedPeriodKey,
  onSelectPeriodKey,
  onDrillToExplorer,
}) => {
  const [comparePreviousPeriod, setComparePreviousPeriod] = useState<boolean>(true);
  const [scopeMode, setScopeMode] = useState<'period' | 'all'>('period');
  const [prevGranularity, setPrevGranularity] = useState<Granularity>(granularity);
  const [windowSize, setWindowSize] = useState<number>(() => getDefaultWindowSize(granularity));
  const [windowOffset, setWindowOffset] = useState<number>(0);
  if (granularity !== prevGranularity) {
    setPrevGranularity(granularity);
    setWindowSize(getDefaultWindowSize(granularity));
    setWindowOffset(0);
  }
  const chartSectionRef = useRef<HTMLDivElement | null>(null);

  const windowSlice = useMemo(
    () => slicePeriodWindow(buckets, windowSize, windowOffset),
    [buckets, windowSize, windowOffset]
  );

  const defaultCurrentKey = useMemo(
    () => findDefaultCurrentPeriodKey(buckets, granularity),
    [buckets, granularity]
  );

  const activeBucket = useMemo(() => {
    if (buckets.length === 0) return null;
    if (selectedPeriodKey) {
      const matched = buckets.find((b) => b.key === selectedPeriodKey);
      if (matched) return matched;
    }
    if (defaultCurrentKey) {
      const current = buckets.find((b) => b.key === defaultCurrentKey);
      if (current) return current;
    }
    return buckets[buckets.length - 1];
  }, [buckets, selectedPeriodKey, defaultCurrentKey]);

  const activeBucketIdx = useMemo(
    () => (activeBucket ? buckets.findIndex((b) => b.key === activeBucket.key) : -1),
    [buckets, activeBucket]
  );

  const previousBucket = useMemo(() => {
    if (activeBucketIdx <= 0) return null;
    return buckets[activeBucketIdx - 1];
  }, [buckets, activeBucketIdx]);

  const selectPeriodAndEnsureVisible = (periodKey: string) => {
    onSelectPeriodKey(periodKey);
    if (windowSize <= 0 || buckets.length <= windowSize) return;
    const idx = buckets.findIndex((b) => b.key === periodKey);
    if (idx < 0) return;
    if (idx < windowSlice.startIdx) {
      const targetEnd = Math.min(buckets.length, idx + Math.max(1, Math.floor(windowSize * 0.75)));
      setWindowOffset(Math.max(0, buckets.length - targetEnd));
    } else if (idx >= windowSlice.endIdx) {
      const targetEnd = Math.min(buckets.length, idx + Math.max(1, Math.floor(windowSize * 0.25)));
      setWindowOffset(Math.max(0, buckets.length - targetEnd));
    }
  };

  const insights = useMemo(() => generateActionableInsights(tickets, buckets), [tickets, buckets]);
  const topInsights = useMemo(
    () => buildTopInsights(tickets, buckets, granularity, anomalySensitivity, windowSlice.visible),
    [tickets, buckets, granularity, anomalySensitivity, windowSlice.visible]
  );

  const activeAnomaly = useMemo(() => {
    if (!anomalyDetectionEnabled || !activeBucket) return null;
    return (
      detectPeriodAnomalies(windowSlice.visible, anomalySensitivity).find(
        (a) => a.periodKey === activeBucket.key
      ) ?? null
    );
  }, [anomalyDetectionEnabled, anomalySensitivity, activeBucket, windowSlice.visible]);

  const drillCategories = useMemo(
    () => (activeBucket ? buildCategoryBreakdowns(activeBucket.tickets) : []),
    [activeBucket]
  );

  const drillPriorities = useMemo(
    () => (activeBucket ? buildPriorityBreakdowns(activeBucket.tickets) : []),
    [activeBucket]
  );

  const sourceCounts = useMemo(() => {
    if (!activeBucket) return [];
    const map = new Map<string, number>();
    for (const t of activeBucket.tickets) {
      map.set(t.source, (map.get(t.source) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([source, count]) => ({
        source,
        count,
        pct: ((count / Math.max(1, activeBucket.tickets.length)) * 100).toFixed(0),
      }))
      .sort((a, b) => b.count - a.count);
  }, [activeBucket]);

  const daily7DayTrends = useMemo(
    () => buildDaily7DayTrends(tickets, activeBucket?.endDate),
    [tickets, activeBucket?.endDate]
  );

  const daily7DayDrivers = useMemo(
    () =>
      buildSummaryTrendDrivers(
        activeBucket ? activeBucket.tickets : tickets,
        daily7DayTrends,
        previousBucket ? previousBucket.tickets : null
      ),
    [activeBucket, tickets, daily7DayTrends, previousBucket]
  );

  const volumeDelta =
    activeBucket && previousBucket
      ? computePercentChange(activeBucket.createdCount, previousBucket.createdCount)
      : null;

  const resolvedDelta =
    activeBucket && previousBucket
      ? computePercentChange(activeBucket.resolvedCount, previousBucket.resolvedCount)
      : null;

  const openDelta =
    activeBucket && previousBucket
      ? computePercentChange(activeBucket.openBacklogCount, previousBucket.openBacklogCount)
      : null;

  const resDelta =
    activeBucket && previousBucket
      ? computePercentChange(
          activeBucket.medianResolutionHours,
          previousBucket.medianResolutionHours
        )
      : null;

  const slaDelta =
    activeBucket && previousBucket
      ? computePercentChange(activeBucket.slaCompliancePct, previousBucket.slaCompliancePct)
      : null;

  return (
    <div className="space-y-6">
      {/* Default Current Week / Month / Quarter Focus & Trend Comparison Bar */}
      <PeriodNavigatorBar
        granularity={granularity}
        onChangeGranularity={onChangeGranularity}
        buckets={buckets}
        activeBucket={activeBucket}
        previousBucket={previousBucket}
        defaultCurrentKey={defaultCurrentKey}
        onSelectPeriodKey={selectPeriodAndEnsureVisible}
        scopeMode={scopeMode}
        onChangeScopeMode={setScopeMode}
        compareTrends={comparePreviousPeriod}
        onToggleCompareTrends={() => setComparePreviousPeriod((prev) => !prev)}
      />

      {/* Top KPI Summary Row */}
      <KpiSummary
        tickets={tickets}
        buckets={buckets}
        granularity={granularity}
        focusedBucket={activeBucket}
        previousBucket={previousBucket}
        scopeMode={scopeMode}
        compareTrends={comparePreviousPeriod}
        criticalVolumeExceeded={criticalVolumeExceeded}
        criticalVolumeThreshold={criticalVolumeThreshold}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* Direct Period-over-Period Comparison (WoW / MoM / QoQ) */}
      {comparePreviousPeriod && (
        <PeriodOverPeriodPanel
          granularity={granularity}
          activeBucket={activeBucket}
          previousBucket={previousBucket}
          defaultCurrentKey={defaultCurrentKey}
          onSelectPeriodKey={selectPeriodAndEnsureVisible}
          onDrillToExplorer={onDrillToExplorer}
        />
      )}

      {/* Customizable Pinned Metrics Board */}
      <PinnedMetricsGrid
        tickets={tickets}
        buckets={buckets}
        granularity={granularity}
        focusedBucket={activeBucket}
        previousBucket={previousBucket}
        scopeMode={scopeMode}
        compareTrends={comparePreviousPeriod}
        criticalVolumeExceeded={criticalVolumeExceeded}
        criticalVolumeThreshold={criticalVolumeThreshold}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* LLM-powered AI Insights Panel */}
      <AiInsightsPanel
        tickets={tickets}
        buckets={buckets}
        granularity={granularity}
        activeScopeLabel={activeScopeLabel}
        isInitialSyncing={isInitialSyncing}
      />

      {/* Actionable Operational Insights Strip */}
      {insights.length > 0 && (
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Actionable Service Desk Findings
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Derived automatically from active Freshservice ticket data
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="flex flex-col justify-between p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span
                      className={`font-medium ${
                        ins.severity === 'critical'
                          ? 'text-red-700 dark:text-red-400'
                          : ins.severity === 'warning'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {ins.severity === 'critical'
                        ? 'Action Required'
                        : ins.severity === 'warning'
                          ? 'Watchlist'
                          : 'Positive Shift'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {ins.metricLabel}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {ins.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {ins.detail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDrillToExplorer(ins.filterPatch)}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 transition-colors cursor-pointer self-start"
                >
                  Inspect matching tickets
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Insights & Trend Annotations (Group spikes, volume shifts, SLA outliers) */}
      <TopInsightsCard
        insights={topInsights}
        granularity={granularity}
        selectedPeriodKey={activeBucket?.key ?? null}
        onSelectPeriodKey={(key) => {
          onSelectPeriodKey(key);
          chartSectionRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
        }}
        onInspectTickets={(patch) => onDrillToExplorer(patch)}
      />

      {/* Multi-Granularity Volume & SLA Chart */}
      <div
        ref={chartSectionRef}
        className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Ticket Volume &amp; SLA Trend
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare intake vs resolution throughput across {granularity} intervals
              {comparePreviousPeriod
                ? ` · Dashed lines overlay previous ${granularity} baseline`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-pressed={comparePreviousPeriod}
              onClick={() => setComparePreviousPeriod((prev) => !prev)}
              title="Overlay dashed lines from the previous period to identify performance shifts"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                comparePreviousPeriod
                  ? 'bg-[#0B2545] dark:bg-sky-600 text-white border-[#0B2545] dark:border-sky-500 hover:bg-[#13315C] dark:hover:bg-sky-500'
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <GitCompareArrows
                className={`w-3.5 h-3.5 ${
                  comparePreviousPeriod
                    ? 'text-amber-300'
                    : 'text-slate-400 dark:text-slate-400'
                }`}
              />
              <span>Compare to Previous Period</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title="Configure Anomaly Detection in Settings"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                anomalyDetectionEnabled
                  ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800 hover:bg-sky-100/70 dark:hover:bg-sky-900/60'
                  : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <Activity
                className={`w-3.5 h-3.5 ${
                  anomalyDetectionEnabled
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-slate-400'
                }`}
              />
              <span>
                Anomaly Detection:{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {anomalyDetectionEnabled ? 'On' : 'Off'}
                </span>
              </span>
            </button>

            <PeriodWindowControl
              granularity={granularity}
              totalPeriods={buckets.length}
              windowSize={windowSize}
              windowOffset={windowOffset}
              onChangeWindowSize={setWindowSize}
              onChangeWindowOffset={setWindowOffset}
            />

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
              {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChangeGranularity(g)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    granularity === g
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <PeriodVolumeChart
          buckets={buckets}
          granularity={granularity}
          selectedPeriodKey={activeBucket?.key ?? null}
          onSelectPeriod={onSelectPeriodKey}
          anomalyDetectionEnabled={anomalyDetectionEnabled}
          anomalySensitivity={anomalySensitivity}
          comparePreviousPeriod={comparePreviousPeriod}
          windowSize={windowSize}
          windowOffset={windowOffset}
          onOpenSettings={onOpenSettings}
        />
      </div>

      {/* SLA Breaches Over Time */}
      <SlaBreachesOverTimeChart
        tickets={tickets}
        buckets={buckets}
        granularity={granularity}
        activeBucket={activeBucket}
        previousBucket={previousBucket}
        selectedPeriodKey={activeBucket?.key ?? null}
        scopeMode={scopeMode}
        comparePreviousPeriod={comparePreviousPeriod}
        windowSize={windowSize}
        windowOffset={windowOffset}
        onSelectPeriod={selectPeriodAndEnsureVisible}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* Open Ticket Aging Heatmap across Selected Groups */}
      <TicketAgingHeatmap
        tickets={tickets}
        focusedBucket={scopeMode === 'period' ? activeBucket : null}
        activeScopeLabel={activeScopeLabel}
        onDrillToExplorer={onDrillToExplorer}
      />

      {/* Period Drill-Down Breakdown */}
      {activeBucket && (
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {activeAnomaly && (
            <div
              className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                activeAnomaly.cause === 'high_impact_incident'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/70 text-red-900 dark:text-red-200'
                  : 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900/70 text-indigo-900 dark:text-indigo-200'
              }`}
            >
              <div>
                <span className="font-semibold">
                  Detected Volume {activeAnomaly.direction === 'spike' ? 'Spike' : 'Dip'} ·{' '}
                  {activeAnomaly.causeLabel}:
                </span>{' '}
                <span>{activeAnomaly.contextSummary}</span>
              </div>
              <span className="font-mono tabular-nums font-semibold">
                {activeAnomaly.deviationPct >= 0
                  ? `+${activeAnomaly.deviationPct}%`
                  : `${activeAnomaly.deviationPct}%`}{' '}
                vs avg
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Calendar className="w-3.5 h-3.5" />
                <span>Selected {granularity} drill-down</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {activeBucket.startDate} to {activeBucket.endDate}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
                {activeBucket.label} Performance Breakdown
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={activeBucketIdx <= 0}
                  onClick={() =>
                    activeBucketIdx > 0 &&
                    selectPeriodAndEnsureVisible(buckets[activeBucketIdx - 1].key)
                  }
                  aria-label={`Previous ${granularity}`}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <label
                  htmlFor="period-select"
                  className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap sr-only"
                >
                  Jump to {granularity}:
                </label>
                <select
                  id="period-select"
                  value={activeBucket.key}
                  onChange={(e) => selectPeriodAndEnsureVisible(e.target.value)}
                  className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  {buckets.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                      {b.key === defaultCurrentKey ? ' (Current)' : ''} ({b.createdCount})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={activeBucketIdx < 0 || activeBucketIdx >= buckets.length - 1}
                  onClick={() =>
                    activeBucketIdx < buckets.length - 1 &&
                    selectPeriodAndEnsureVisible(buckets[activeBucketIdx + 1].key)
                  }
                  aria-label={`Next ${granularity}`}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onDrillToExplorer({periodKey: activeBucket.key})}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white rounded-lg hover:bg-sky-800 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5" />
                Open {activeBucket.createdCount} tickets in Explorer
              </button>
            </div>
          </div>

          {/* Drill-down Metric Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 py-5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Created</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {activeBucket.createdCount}
                </span>
                <DailySparkline
                  size="sm"
                  points={daily7DayTrends.intake}
                  metricLabel="Daily created"
                  tone="navy"
                  polarity="neutral"
                />
              </div>
              <TrendDriverLine driver={daily7DayDrivers.intake} className="mt-1" />
              {comparePreviousPeriod && previousBucket && (
                <div className="mt-1 text-[11px]">
                  <PercentChangeIndicator
                    pct={volumeDelta}
                    sentiment="neutral"
                    suffix="from previous"
                    fallbackText={`Prev (${previousBucket.label}): ${previousBucket.createdCount}`}
                    title={`Prev (${previousBucket.label}): ${previousBucket.createdCount}`}
                  />
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Resolved</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {activeBucket.resolvedCount}
                </span>
                <DailySparkline
                  size="sm"
                  points={daily7DayTrends.resolved}
                  metricLabel="Daily resolved"
                  tone="positive"
                  polarity="higher_better"
                />
              </div>
              <TrendDriverLine driver={daily7DayDrivers.resolved} className="mt-1" />
              {comparePreviousPeriod && previousBucket && (
                <div className="mt-1 text-[11px]">
                  <PercentChangeIndicator
                    pct={resolvedDelta}
                    sentiment="higher_better"
                    suffix="from previous"
                    fallbackText={`Prev (${previousBucket.label}): ${previousBucket.resolvedCount}`}
                    title={`Prev (${previousBucket.label}): ${previousBucket.resolvedCount}`}
                  />
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Still Open</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {activeBucket.openBacklogCount}
                </span>
                <DailySparkline
                  size="sm"
                  points={daily7DayTrends.activeOpen}
                  metricLabel="Open backlog"
                  tone="slate"
                  polarity="higher_worse"
                />
              </div>
              <TrendDriverLine driver={daily7DayDrivers.activeOpen} className="mt-1" />
              {comparePreviousPeriod && previousBucket && (
                <div className="mt-1 text-[11px]">
                  <PercentChangeIndicator
                    pct={openDelta}
                    sentiment="lower_better"
                    suffix="from previous"
                    fallbackText={`Prev (${previousBucket.label}): ${previousBucket.openBacklogCount}`}
                    title={`Prev (${previousBucket.label}): ${previousBucket.openBacklogCount}`}
                  />
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Median Resolution</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatHours(activeBucket.medianResolutionHours)}
                </span>
                <DailySparkline
                  size="sm"
                  points={daily7DayTrends.medianResolutionHours}
                  metricLabel="Median resolution"
                  tone="slate"
                  polarity="higher_worse"
                />
              </div>
              <TrendDriverLine driver={daily7DayDrivers.medianResolutionHours} className="mt-1" />
              {comparePreviousPeriod && previousBucket && (
                <div className="mt-1 text-[11px]">
                  <PercentChangeIndicator
                    pct={resDelta}
                    sentiment="lower_better"
                    suffix="from previous"
                    fallbackText={`Prev (${previousBucket.label}): ${formatHours(previousBucket.medianResolutionHours)}`}
                    title={`Prev (${previousBucket.label}): ${formatHours(previousBucket.medianResolutionHours)}`}
                  />
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Period SLA Rate</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span
                  className={`text-xl font-semibold font-mono tabular-nums ${
                    activeBucket.slaCompliancePct >= 90
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {activeBucket.slaCompliancePct}%
                </span>
                <DailySparkline
                  size="sm"
                  points={daily7DayTrends.slaCompliancePct}
                  metricLabel="SLA rate"
                  tone={activeBucket.slaCompliancePct >= 90 ? 'positive' : 'danger'}
                  polarity="higher_better"
                />
              </div>
              <TrendDriverLine driver={daily7DayDrivers.slaCompliancePct} className="mt-1" />
              {comparePreviousPeriod && previousBucket && (
                <div className="mt-1 text-[11px]">
                  <PercentChangeIndicator
                    pct={slaDelta}
                    sentiment="higher_better"
                    suffix="from previous"
                    fallbackText={`Prev (${previousBucket.label}): ${previousBucket.slaCompliancePct}%`}
                    title={`Prev (${previousBucket.label}): ${previousBucket.slaCompliancePct}%`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Category + Priority + Channel Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
            {/* Categories */}
            <div className="lg:col-span-6">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">
                Category Breakdown (Click row to filter tickets)
              </h3>
              <div className="space-y-2.5">
                {drillCategories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() =>
                      onDrillToExplorer({periodKey: activeBucket.key, category: cat.category})
                    }
                    className="w-full text-left group cursor-pointer rounded-md p-1.5 -mx-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-sky-800 dark:group-hover:text-sky-400">
                        {cat.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {cat.count} ({cat.sharePct}%) · {formatHours(cat.medianResolutionHours)} med ·{' '}
                        <span
                          className={
                            cat.slaCompliancePct < 90
                              ? 'text-red-700 dark:text-red-400 font-medium'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {cat.slaCompliancePct}% SLA
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        style={{width: `${cat.sharePct}%`}}
                        className="h-full bg-sky-700 dark:bg-sky-500 rounded-full"
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Priority & Channel */}
            <div className="lg:col-span-6 space-y-6">
              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-3">
                  Priority SLA Breakdown
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 font-medium">Priority</th>
                        <th className="py-1.5 text-right font-medium">Count</th>
                        <th className="py-1.5 text-right font-medium">Target</th>
                        <th className="py-1.5 text-right font-medium">Median</th>
                        <th className="py-1.5 text-right font-medium">SLA %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {drillPriorities.map((pr) => (
                        <tr
                          key={pr.priority}
                          onClick={() =>
                            onDrillToExplorer({periodKey: activeBucket.key, priority: pr.priority})
                          }
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                        >
                          <td className="py-2 font-medium text-slate-800 dark:text-slate-200">
                            {pr.priority}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {pr.count}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {pr.slaTargetHours}h
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatHours(pr.medianResolutionHours)}
                          </td>
                          <td
                            className={`py-2 text-right font-mono tabular-nums font-medium ${
                              pr.slaCompliancePct < 88
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {pr.slaCompliancePct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  Intake Channels
                </h3>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                  {sourceCounts.map((s) => (
                    <div key={s.source} className="font-mono tabular-nums">
                      <span className="font-sans font-medium text-slate-800 dark:text-slate-200">
                        {s.source}:
                      </span>{' '}
                      {s.count} ({s.pct}%)
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
