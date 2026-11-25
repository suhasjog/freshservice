import React, {useMemo, useState} from 'react';
import {ExternalLink} from 'lucide-react';
import type {PeriodBucket, ResourcePlanConfig, TicketRecord} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  buildDayOfWeekProfile,
  buildForecastSeries,
  buildPriorityBreakdowns,
  buildResolutionHistogram,
  detectPeriodAnomalies,
  formatHours,
} from '../../utils/analytics';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {ForecastPlannerChart} from '../charts/ForecastPlannerChart';
import {DayOfWeekChart, ResolutionHistogramChart} from '../charts/ResolutionAnalysisCharts';

interface ResolutionForecastViewProps {
  tickets: TicketRecord[];
  weeklyBuckets: PeriodBucket[];
  freshserviceDomain?: string | null;
  onInspectTicket: (ticket: TicketRecord) => void;
}

export const ResolutionForecastView: React.FC<ResolutionForecastViewProps> = ({
  tickets,
  weeklyBuckets,
  freshserviceDomain,
  onInspectTicket,
}) => {
  const [selectedBucketLabel, setSelectedBucketLabel] = useState<string | null>(null);
  const [forecastChartMode, setForecastChartMode] = useState<'volume' | 'capacity'>('capacity');
  const [historyWeeks, setHistoryWeeks] = useState<number>(16);

  const uniqueAgentsCount = useMemo(
    () => Math.max(1, new Set(tickets.map((t) => t.agent).filter((a) => a !== 'Unassigned')).size),
    [tickets]
  );

  const [planConfig, setPlanConfig] = useState<ResourcePlanConfig>({
    horizonWeeks: 8,
    expectedGrowthPct: 5,
    activeAgents: uniqueAgentsCount,
    productiveHoursPerAgent: 26,
    automationDeflectionPct: 0,
    avgHandleHoursPerTicket: 3.6,
  });

  const priorityStats = useMemo(() => buildPriorityBreakdowns(tickets), [tickets]);
  const categoryStats = useMemo(() => buildCategoryBreakdowns(tickets), [tickets]);
  const histogram = useMemo(() => buildResolutionHistogram(tickets), [tickets]);
  const weekdayData = useMemo(() => buildDayOfWeekProfile(tickets), [tickets]);

  const forecast = useMemo(
    () => buildForecastSeries(weeklyBuckets, planConfig, historyWeeks),
    [weeklyBuckets, planConfig, historyWeeks]
  );

  const historicalAnomalies = useMemo(() => {
    const historySlice = historyWeeks <= 0 ? weeklyBuckets : weeklyBuckets.slice(-historyWeeks);
    return detectPeriodAnomalies(historySlice);
  }, [weeklyBuckets, historyWeeks]);

  const futurePoints = useMemo(
    () => forecast.series.filter((p) => p.isForecast),
    [forecast.series]
  );

  const selectedHistogramBucket = useMemo(
    () => histogram.find((b) => b.label === selectedBucketLabel) || null,
    [histogram, selectedBucketLabel]
  );

  return (
    <div className="space-y-6">
      {/* Section 1: Trend Forecasting & Resource Planning Simulator */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Volume Trend Forecasting & Staffing Capacity Planner
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Linear trend & cyclical projection with 80%/90% confidence intervals for resource planning
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
              <span>History Baseline:</span>
              <select
                aria-label="Historical baseline lookback weeks"
                value={historyWeeks}
                onChange={(e) => setHistoryWeeks(Number(e.target.value))}
                className="text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
              >
                <option value={8}>Last 8 Weeks</option>
                <option value={12}>Last 12 Weeks</option>
                <option value={16}>Last 16 Weeks</option>
                <option value={26}>Last 26 Weeks</option>
                <option value={0}>All Weeks ({weeklyBuckets.length}w)</option>
              </select>
            </label>

            <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
              <button
                type="button"
                onClick={() => setForecastChartMode('capacity')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  forecastChartMode === 'capacity'
                    ? 'bg-white dark:bg-[#0F1B2E] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Capacity vs Hours Demand
              </button>
              <button
                type="button"
                onClick={() => setForecastChartMode('volume')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  forecastChartMode === 'volume'
                    ? 'bg-white dark:bg-[#0F1B2E] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Ticket Volume Fan
              </button>
            </div>
          </div>
        </div>

        {/* Scenario Parameters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 py-5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <label htmlFor="horizon-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Forecast Horizon
            </label>
            <select
              id="horizon-select"
              value={planConfig.horizonWeeks}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, horizonWeeks: Number(e.target.value)}))
              }
              className="w-full text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
            >
              <option value={4}>Next 4 Weeks (1 Month)</option>
              <option value={8}>Next 8 Weeks (2 Months)</option>
              <option value={12}>Next 12 Weeks (1 Quarter)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="agents-input" className="font-medium text-slate-600 dark:text-slate-300">
                Active Agents
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {planConfig.activeAgents} FTEs
              </span>
            </div>
            <input
              id="agents-input"
              type="range"
              min={2}
              max={20}
              value={planConfig.activeAgents}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, activeAgents: Number(e.target.value)}))
              }
              className="w-full accent-sky-700 dark:accent-sky-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="hours-input" className="font-medium text-slate-600 dark:text-slate-300">
                Ticket Hrs / Agent / Wk
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {planConfig.productiveHoursPerAgent}h
              </span>
            </div>
            <input
              id="hours-input"
              type="range"
              min={15}
              max={38}
              value={planConfig.productiveHoursPerAgent}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, productiveHoursPerAgent: Number(e.target.value)}))
              }
              className="w-full accent-sky-700 dark:accent-sky-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="growth-input" className="font-medium text-slate-600 dark:text-slate-300">
                Demand Shift Scenario
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {planConfig.expectedGrowthPct > 0
                  ? `+${planConfig.expectedGrowthPct}%`
                  : `${planConfig.expectedGrowthPct}%`}
              </span>
            </div>
            <input
              id="growth-input"
              type="range"
              min={-20}
              max={40}
              step={5}
              value={planConfig.expectedGrowthPct}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, expectedGrowthPct: Number(e.target.value)}))
              }
              className="w-full accent-sky-700 dark:accent-sky-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="handle-input" className="font-medium text-slate-600 dark:text-slate-300">
                Avg Effort / Ticket
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {planConfig.avgHandleHoursPerTicket.toFixed(1)}h
              </span>
            </div>
            <input
              id="handle-input"
              type="range"
              min={1.5}
              max={8.0}
              step={0.2}
              value={planConfig.avgHandleHoursPerTicket}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, avgHandleHoursPerTicket: Number(e.target.value)}))
              }
              className="w-full accent-sky-700 dark:accent-sky-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Staffing Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Observed Weekly Trend</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {forecast.avgWeeklyGrowthRatePct > 0
                ? `+${forecast.avgWeeklyGrowthRatePct}% / wk`
                : `${forecast.avgWeeklyGrowthRatePct}% / wk`}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Team Weekly Capacity</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {planConfig.activeAgents * planConfig.productiveHoursPerAgent} hrs/wk
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Recommended Headcount</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-sky-800 dark:text-sky-400">
              {forecast.avgRecommendedAgents} avg · {forecast.maxRecommendedAgents} peak FTEs
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Capacity Deficit Weeks</div>
            <div
              className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                forecast.peakDeficitWeeks > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {forecast.peakDeficitWeeks} of {planConfig.horizonWeeks} weeks
            </div>
          </div>
        </div>

        <ForecastPlannerChart
          series={forecast.series}
          mode={forecastChartMode}
          anomalies={historicalAnomalies}
        />

        {/* Weekly Forecast Table */}
        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
            Projected Resource Schedule ({planConfig.horizonWeeks}-Week Horizon)
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 font-medium">Forecast Week</th>
                <th className="py-2 text-right font-medium">Projected Tickets</th>
                <th className="py-2 text-right font-medium">90% Interval</th>
                <th className="py-2 text-right font-medium">Demand (hrs)</th>
                <th className="py-2 text-right font-medium">Team Cap (hrs)</th>
                <th className="py-2 text-right font-medium">Balance</th>
                <th className="py-2 text-right font-medium">Needed FTEs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {futurePoints.map((fp) => {
                const surplus = fp.teamCapacityHours - fp.projectedAgentHoursDemand;
                return (
                  <tr key={fp.weekKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200">{fp.weekLabel}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {fp.forecastVolume}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {fp.lower90Volume}–{fp.upper90Volume}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {fp.projectedAgentHoursDemand.toFixed(1)}h
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {fp.teamCapacityHours.toFixed(1)}h
                    </td>
                    <td
                      className={`py-2 text-right font-mono tabular-nums font-medium ${
                        surplus < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {surplus < 0 ? `${surplus.toFixed(1)}h` : `+${surplus.toFixed(1)}h`}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {fp.recommendedAgents}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Resolution Time Distribution & Weekday Cadence */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Resolution Time Distribution
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
            Volume of resolved tickets grouped by elapsed time to resolution
          </p>
          <ResolutionHistogramChart
            buckets={histogram}
            selectedBucketLabel={selectedBucketLabel}
            onSelectBucket={setSelectedBucketLabel}
          />

          {selectedHistogramBucket && (
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Tickets resolved in {selectedHistogramBucket.label} ({selectedHistogramBucket.count})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedBucketLabel(null)}
                  className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Clear selection
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {selectedHistogramBucket.tickets.slice(0, 12).map((t) => {
                  const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                  return (
                  <div
                    key={t.id}
                    className="py-2 px-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded flex items-center justify-between gap-3 text-xs"
                  >
                    {ticketUrl ? (
                      <a
                        href={ticketUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ticket #${t.id} in Freshservice`}
                        aria-label={`Open Freshservice ticket #${t.id} in new tab`}
                        className="inline-flex items-center gap-1 font-mono tabular-nums font-medium text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 hover:underline shrink-0"
                      >
                        <span>#{t.id}</span>
                        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        #{t.id}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onInspectTicket(t)}
                      className="min-w-0 flex-1 text-left flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-300">
                        {t.subject}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                        {formatHours(t.resolutionHours ?? 0)} · {t.agent}
                      </span>
                    </button>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            Weekday Intake vs Resolution
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-3">
            Identify Monday/Tuesday surge bottlenecks for shift scheduling
          </p>
          <DayOfWeekChart data={weekdayData} />
        </div>
      </div>

      {/* Section 3: Priority & Category Resolution Percentiles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 mb-3">
            SLA & Resolution Percentiles by Priority
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 font-medium">Priority</th>
                <th className="py-2 text-right font-medium">SLA Target</th>
                <th className="py-2 text-right font-medium">P50 Median</th>
                <th className="py-2 text-right font-medium">P90 Tail</th>
                <th className="py-2 text-right font-medium">Breaches</th>
                <th className="py-2 text-right font-medium">SLA %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {priorityStats.map((p) => (
                <tr key={p.priority} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{p.priority}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {p.slaTargetHours}h
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatHours(p.medianResolutionHours)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatHours(p.p90ResolutionHours)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                    {p.breachedCount}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                      p.slaCompliancePct >= 90 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {p.slaCompliancePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Resolution Performance by Category
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 font-medium">Category</th>
                <th className="py-2 text-right font-medium">Tickets</th>
                <th className="py-2 text-right font-medium">Share</th>
                <th className="py-2 text-right font-medium">Med Res</th>
                <th className="py-2 text-right font-medium">SLA %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {categoryStats.map((c) => (
                <tr key={c.category} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{c.category}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {c.count}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {c.sharePct}%
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatHours(c.medianResolutionHours)}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                      c.slaCompliancePct >= 90 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {c.slaCompliancePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
