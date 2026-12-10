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
      <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-md-outline-variant/60">
          <div>
            <h2 className="text-base font-display font-semibold text-md-on-surface">
              Volume Trend Forecasting & Staffing Capacity Planner
            </h2>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              Linear trend & cyclical projection with 80%/90% confidence intervals for resource planning
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-md-on-surface-variant whitespace-nowrap shrink-0">
              <span>History Baseline:</span>
              <select
                aria-label="Historical baseline lookback weeks"
                value={historyWeeks}
                onChange={(e) => setHistoryWeeks(Number(e.target.value))}
                className="text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-2.5 py-1.5 text-md-on-surface"
              >
                <option value={8}>Last 8 Weeks</option>
                <option value={12}>Last 12 Weeks</option>
                <option value={16}>Last 16 Weeks</option>
                <option value={26}>Last 26 Weeks</option>
                <option value={0}>All Weeks ({weeklyBuckets.length}w)</option>
              </select>
            </label>

            <div className="flex items-center gap-1 p-1 bg-md-surface-container rounded-full">
              <button
                type="button"
                onClick={() => setForecastChartMode('capacity')}
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  forecastChartMode === 'capacity'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Capacity vs Hours Demand
              </button>
              <button
                type="button"
                onClick={() => setForecastChartMode('volume')}
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  forecastChartMode === 'volume'
                    ? 'bg-md-secondary-container text-md-on-secondary-container shadow-xs'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                Ticket Volume Fan
              </button>
            </div>
          </div>
        </div>

        {/* Scenario Parameters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 py-5 border-b border-md-outline-variant/50">
          <div>
            <label htmlFor="horizon-select" className="block text-xs font-medium text-md-on-surface-variant mb-1.5">
              Forecast Horizon
            </label>
            <select
              id="horizon-select"
              value={planConfig.horizonWeeks}
              onChange={(e) =>
                setPlanConfig((c) => ({...c, horizonWeeks: Number(e.target.value)}))
              }
              className="w-full text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-3 py-2 text-md-on-surface"
            >
              <option value={4}>Next 4 Weeks (1 Month)</option>
              <option value={8}>Next 8 Weeks (2 Months)</option>
              <option value={12}>Next 12 Weeks (1 Quarter)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="agents-input" className="font-medium text-md-on-surface-variant">
                Active Agents
              </label>
              <span className="font-mono tabular-nums font-semibold text-md-on-surface">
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
              className="w-full accent-md-primary cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="hours-input" className="font-medium text-md-on-surface-variant">
                Ticket Hrs / Agent / Wk
              </label>
              <span className="font-mono tabular-nums font-semibold text-md-on-surface">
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
              className="w-full accent-md-primary cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="growth-input" className="font-medium text-md-on-surface-variant">
                Demand Shift Scenario
              </label>
              <span className="font-mono tabular-nums font-semibold text-md-on-surface">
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
              className="w-full accent-md-primary cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="handle-input" className="font-medium text-md-on-surface-variant">
                Avg Effort / Ticket
              </label>
              <span className="font-mono tabular-nums font-semibold text-md-on-surface">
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
              className="w-full accent-md-primary cursor-pointer"
            />
          </div>
        </div>

        {/* Staffing Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5">
          <div>
            <div className="text-xs text-md-on-surface-variant">Observed Weekly Trend</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-md-on-surface">
              {forecast.avgWeeklyGrowthRatePct > 0
                ? `+${forecast.avgWeeklyGrowthRatePct}% / wk`
                : `${forecast.avgWeeklyGrowthRatePct}% / wk`}
            </div>
          </div>
          <div>
            <div className="text-xs text-md-on-surface-variant">Team Weekly Capacity</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-md-on-surface">
              {planConfig.activeAgents * planConfig.productiveHoursPerAgent} hrs/wk
            </div>
          </div>
          <div>
            <div className="text-xs text-md-on-surface-variant">Recommended Headcount</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-md-primary">
              {forecast.avgRecommendedAgents} avg · {forecast.maxRecommendedAgents} peak FTEs
            </div>
          </div>
          <div>
            <div className="text-xs text-md-on-surface-variant">Capacity Deficit Weeks</div>
            <div
              className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                forecast.peakDeficitWeeks > 0 ? 'text-md-error' : 'text-md-tertiary'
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
        <div className="mt-6 pt-5 border-t border-md-outline-variant/60 overflow-x-auto">
          <h3 className="text-xs font-semibold text-md-on-surface mb-3">
            Projected Resource Schedule ({planConfig.horizonWeeks}-Week Horizon)
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-md-outline-variant/60 text-md-on-surface-variant">
                <th className="py-2 font-medium">Forecast Week</th>
                <th className="py-2 text-right font-medium">Projected Tickets</th>
                <th className="py-2 text-right font-medium">90% Interval</th>
                <th className="py-2 text-right font-medium">Demand (hrs)</th>
                <th className="py-2 text-right font-medium">Team Cap (hrs)</th>
                <th className="py-2 text-right font-medium">Balance</th>
                <th className="py-2 text-right font-medium">Needed FTEs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-outline-variant/40">
              {futurePoints.map((fp) => {
                const surplus = fp.teamCapacityHours - fp.projectedAgentHoursDemand;
                return (
                  <tr key={fp.weekKey} className="hover:bg-md-surface-low transition-colors">
                    <td className="py-2 font-medium text-md-on-surface">{fp.weekLabel}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-semibold text-md-on-surface">
                      {fp.forecastVolume}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-md-on-surface-variant">
                      {fp.lower90Volume}–{fp.upper90Volume}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-md-on-surface">
                      {fp.projectedAgentHoursDemand.toFixed(1)}h
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-md-on-surface-variant">
                      {fp.teamCapacityHours.toFixed(1)}h
                    </td>
                    <td
                      className={`py-2 text-right font-mono tabular-nums font-medium ${
                        surplus < 0 ? 'text-md-error' : 'text-md-tertiary'
                      }`}
                    >
                      {surplus < 0 ? `${surplus.toFixed(1)}h` : `+${surplus.toFixed(1)}h`}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-md-on-surface">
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
        <div className="lg:col-span-7 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
          <h3 className="text-sm font-display font-semibold text-md-on-surface">
            Resolution Time Distribution
          </h3>
          <p className="text-xs text-md-on-surface-variant mt-0.5 mb-3">
            Volume of resolved tickets grouped by elapsed time to resolution
          </p>
          <ResolutionHistogramChart
            buckets={histogram}
            selectedBucketLabel={selectedBucketLabel}
            onSelectBucket={setSelectedBucketLabel}
          />

          {selectedHistogramBucket && (
            <div className="mt-4 pt-4 border-t border-md-outline-variant/60">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-md-on-surface">
                  Tickets resolved in {selectedHistogramBucket.label} ({selectedHistogramBucket.count})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedBucketLabel(null)}
                  className="text-md-primary hover:underline cursor-pointer"
                >
                  Clear selection
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-md-outline-variant/40">
                {selectedHistogramBucket.tickets.slice(0, 12).map((t) => {
                  const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                  return (
                  <div
                    key={t.id}
                    className="py-2 px-1.5 hover:bg-md-surface-low rounded-xl flex items-center justify-between gap-3 text-xs"
                  >
                    {ticketUrl ? (
                      <a
                        href={ticketUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ticket #${t.id} in Freshservice`}
                        aria-label={`Open Freshservice ticket #${t.id} in new tab`}
                        className="inline-flex items-center gap-1 font-mono tabular-nums font-medium text-md-primary hover:underline shrink-0"
                      >
                        <span>#{t.id}</span>
                        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-mono text-md-on-surface-variant shrink-0">
                        #{t.id}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onInspectTicket(t)}
                      className="min-w-0 flex-1 text-left flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <span className="truncate text-md-on-surface hover:text-md-primary">
                        {t.subject}
                      </span>
                      <span className="font-mono tabular-nums text-md-on-surface-variant shrink-0">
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

        <div className="lg:col-span-5 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
          <h3 className="text-sm font-display font-semibold text-md-on-surface">
            Weekday Intake vs Resolution
          </h3>
          <p className="text-xs text-md-on-surface-variant mt-0.5 mb-3">
            Identify Monday/Tuesday surge bottlenecks for shift scheduling
          </p>
          <DayOfWeekChart data={weekdayData} />
        </div>
      </div>

      {/* Section 3: Priority & Category Resolution Percentiles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
          <h3 className="text-sm font-display font-semibold text-md-on-surface mb-3">
            SLA & Resolution Percentiles by Priority
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-md-outline-variant/60 text-md-on-surface-variant">
                <th className="py-2 font-medium">Priority</th>
                <th className="py-2 text-right font-medium">SLA Target</th>
                <th className="py-2 text-right font-medium">P50 Median</th>
                <th className="py-2 text-right font-medium">P90 Tail</th>
                <th className="py-2 text-right font-medium">Breaches</th>
                <th className="py-2 text-right font-medium">SLA %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-outline-variant/40">
              {priorityStats.map((p) => (
                <tr key={p.priority} className="hover:bg-md-surface-low">
                  <td className="py-2.5 font-medium text-md-on-surface">{p.priority}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface-variant">
                    {p.slaTargetHours}h
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface">
                    {formatHours(p.medianResolutionHours)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface">
                    {formatHours(p.p90ResolutionHours)}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-error">
                    {p.breachedCount}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                      p.slaCompliancePct >= 90 ? 'text-md-tertiary' : 'text-md-error'
                    }`}
                  >
                    {p.slaCompliancePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
          <h3 className="text-sm font-display font-semibold text-md-on-surface mb-3">
            Resolution Performance by Category
          </h3>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-md-outline-variant/60 text-md-on-surface-variant">
                <th className="py-2 font-medium">Category</th>
                <th className="py-2 text-right font-medium">Tickets</th>
                <th className="py-2 text-right font-medium">Share</th>
                <th className="py-2 text-right font-medium">Med Res</th>
                <th className="py-2 text-right font-medium">SLA %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-outline-variant/40">
              {categoryStats.map((c) => (
                <tr key={c.category} className="hover:bg-md-surface-low">
                  <td className="py-2.5 font-medium text-md-on-surface">{c.category}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface">
                    {c.count}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface-variant">
                    {c.sharePct}%
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface">
                    {formatHours(c.medianResolutionHours)}
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono tabular-nums font-semibold ${
                      c.slaCompliancePct >= 90 ? 'text-md-tertiary' : 'text-md-warning'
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
