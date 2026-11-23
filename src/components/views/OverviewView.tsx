import React, {useMemo} from 'react';
import {Activity, ArrowRight, ArrowUpRight, ArrowDownRight, Calendar, Filter} from 'lucide-react';
import type {
  AnomalySensitivity,
  Granularity,
  PeriodBucket,
  TicketRecord,
} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  buildPriorityBreakdowns,
  detectPeriodAnomalies,
  formatHours,
  generateActionableInsights,
} from '../../utils/analytics';
import {PeriodVolumeChart} from '../charts/PeriodVolumeChart';
import {AiInsightsPanel} from './AiInsightsPanel';
import {PinnedMetricsGrid} from './PinnedMetricsGrid';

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
    periodKey?: string;
    category?: string;
    priority?: string;
    slaOnly?: 'all' | 'breached';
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
  const activeBucket = useMemo(() => {
    if (buckets.length === 0) return null;
    return buckets.find((b) => b.key === selectedPeriodKey) || buckets[buckets.length - 1];
  }, [buckets, selectedPeriodKey]);

  const previousBucket = useMemo(() => {
    if (!activeBucket) return null;
    const idx = buckets.findIndex((b) => b.key === activeBucket.key);
    return idx > 0 ? buckets[idx - 1] : null;
  }, [buckets, activeBucket]);

  const insights = useMemo(() => generateActionableInsights(tickets, buckets), [tickets, buckets]);

  const activeAnomaly = useMemo(() => {
    if (!anomalyDetectionEnabled || !activeBucket) return null;
    const visibleBuckets = granularity === 'week' ? buckets.slice(-16) : buckets;
    return (
      detectPeriodAnomalies(visibleBuckets, anomalySensitivity).find(
        (a) => a.periodKey === activeBucket.key
      ) ?? null
    );
  }, [anomalyDetectionEnabled, anomalySensitivity, activeBucket, buckets, granularity]);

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

  const volumeDelta =
    activeBucket && previousBucket && previousBucket.createdCount > 0
      ? Number(
          (((activeBucket.createdCount - previousBucket.createdCount) / previousBucket.createdCount) * 100).toFixed(1)
        )
      : null;

  const resDelta =
    activeBucket && previousBucket && previousBucket.medianResolutionHours > 0
      ? Number(
          (
            ((activeBucket.medianResolutionHours - previousBucket.medianResolutionHours) /
              previousBucket.medianResolutionHours) *
            100
          ).toFixed(1)
        )
      : null;

  return (
    <div className="space-y-6">
      {/* Customizable Pinned Metrics Board */}
      <PinnedMetricsGrid
        tickets={tickets}
        buckets={buckets}
        granularity={granularity}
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
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-display font-semibold text-slate-900">
              Actionable Service Desk Findings
            </h2>
            <span className="text-xs text-slate-500">
              Derived automatically from active Freshservice ticket data
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="flex flex-col justify-between p-4 rounded-lg bg-slate-50 border border-slate-200"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span
                      className={`font-medium ${
                        ins.severity === 'critical'
                          ? 'text-red-700'
                          : ins.severity === 'warning'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {ins.severity === 'critical'
                        ? 'Action Required'
                        : ins.severity === 'warning'
                          ? 'Watchlist'
                          : 'Positive Shift'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600">{ins.metricLabel}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 leading-snug">{ins.title}</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{ins.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDrillToExplorer(ins.filterPatch)}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:text-sky-900 transition-colors cursor-pointer self-start"
                >
                  Inspect matching tickets
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Granularity Volume & SLA Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              Ticket Volume & SLA Trend
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare intake vs resolution throughput across {granularity} intervals
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenSettings}
              title="Configure Anomaly Detection in Settings"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                anomalyDetectionEnabled
                  ? 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100/70'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Activity className={`w-3.5 h-3.5 ${anomalyDetectionEnabled ? 'text-sky-700' : 'text-slate-400'}`} />
              <span>
                Anomaly Detection:{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {anomalyDetectionEnabled ? 'On' : 'Off'}
                </span>
              </span>
            </button>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChangeGranularity(g)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    granularity === g
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
          onOpenSettings={onOpenSettings}
        />
      </div>

      {/* Period Drill-Down Breakdown */}
      {activeBucket && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          {activeAnomaly && (
            <div
              className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                activeAnomaly.cause === 'high_impact_incident'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-900'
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
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                <span>Selected {granularity} drill-down</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {activeBucket.startDate} to {activeBucket.endDate}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-display font-semibold text-slate-900">
                {activeBucket.label} Performance Breakdown
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label htmlFor="period-select" className="text-xs text-slate-500 whitespace-nowrap">
                  Jump to {granularity}:
                </label>
                <select
                  id="period-select"
                  value={activeBucket.key}
                  onChange={(e) => onSelectPeriodKey(e.target.value)}
                  className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  {buckets.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label} ({b.createdCount})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => onDrillToExplorer({periodKey: activeBucket.key})}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-700 text-white rounded-lg hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5" />
                Open {activeBucket.createdCount} tickets in Explorer
              </button>
            </div>
          </div>

          {/* Drill-down Metric Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 py-5 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Created</div>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {activeBucket.createdCount}
                </span>
                {volumeDelta !== null && (
                  <span
                    className={`inline-flex items-center text-xs font-mono tabular-nums ${
                      volumeDelta > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {volumeDelta > 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    )}
                    {Math.abs(volumeDelta)}%
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Resolved</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700">
                {activeBucket.resolvedCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Still Open</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {activeBucket.openBacklogCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Median Resolution</div>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatHours(activeBucket.medianResolutionHours)}
                </span>
                {resDelta !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      resDelta > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {resDelta > 0 ? `+${resDelta}%` : `${resDelta}%`}
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Period SLA Rate</div>
              <div
                className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                  activeBucket.slaCompliancePct >= 90 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {activeBucket.slaCompliancePct}%
              </div>
            </div>
          </div>

          {/* Category + Priority + Channel Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
            {/* Categories */}
            <div className="lg:col-span-6">
              <h3 className="text-xs font-semibold text-slate-700 mb-3">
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
                    className="w-full text-left group cursor-pointer rounded-md p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-800 group-hover:text-sky-800">
                        {cat.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {cat.count} ({cat.sharePct}%) · {formatHours(cat.medianResolutionHours)} med ·{' '}
                        <span className={cat.slaCompliancePct < 90 ? 'text-red-700 font-medium' : 'text-emerald-700'}>
                          {cat.slaCompliancePct}% SLA
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        style={{width: `${cat.sharePct}%`}}
                        className="h-full bg-sky-700 rounded-full"
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Priority & Channel */}
            <div className="lg:col-span-6 space-y-6">
              <div>
                <h3 className="text-xs font-semibold text-slate-700 mb-3">
                  Priority SLA Breakdown
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 font-medium">Priority</th>
                        <th className="py-1.5 text-right font-medium">Count</th>
                        <th className="py-1.5 text-right font-medium">Target</th>
                        <th className="py-1.5 text-right font-medium">Median</th>
                        <th className="py-1.5 text-right font-medium">SLA %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drillPriorities.map((pr) => (
                        <tr
                          key={pr.priority}
                          onClick={() =>
                            onDrillToExplorer({periodKey: activeBucket.key, priority: pr.priority})
                          }
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 font-medium text-slate-800">{pr.priority}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                            {pr.count}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                            {pr.slaTargetHours}h
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-800">
                            {formatHours(pr.medianResolutionHours)}
                          </td>
                          <td
                            className={`py-2 text-right font-mono tabular-nums font-medium ${
                              pr.slaCompliancePct < 88 ? 'text-red-700' : 'text-emerald-700'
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
                <h3 className="text-xs font-semibold text-slate-700 mb-2">Intake Channels</h3>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                  {sourceCounts.map((s) => (
                    <div key={s.source} className="font-mono tabular-nums">
                      <span className="font-sans font-medium text-slate-800">{s.source}:</span>{' '}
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
