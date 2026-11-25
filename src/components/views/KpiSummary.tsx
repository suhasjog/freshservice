import React, {useMemo} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildDaily7DayTrends,
  buildSummaryTrendDrivers,
  computePercentChange,
  formatHours,
  mean,
  percentile,
} from '../../utils/analytics';
import {DailySparkline} from '../charts/DailySparkline';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {TrendDriverLine} from '../ui/TrendDriverLine';

interface KpiSummaryProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  focusedBucket?: PeriodBucket | null;
  previousBucket?: PeriodBucket | null;
  scopeMode?: 'period' | 'all';
  compareTrends?: boolean;
  criticalVolumeExceeded?: boolean;
  criticalVolumeThreshold?: number;
  onDrillToExplorer: (filters: {
    periodKey?: string;
    statusGroup?: 'all' | 'active' | 'closed';
    slaOnly?: 'all' | 'breached';
    agingBucket?: 'all' | 'over_48h' | 'over_7d' | 'breached_open';
  }) => void;
}

export const KpiSummary: React.FC<KpiSummaryProps> = ({
  tickets,
  buckets,
  granularity,
  focusedBucket = null,
  previousBucket = null,
  scopeMode = 'period',
  compareTrends = true,
  criticalVolumeExceeded = false,
  criticalVolumeThreshold,
  onDrillToExplorer,
}) => {
  const isPeriodScoped = scopeMode === 'period' && focusedBucket !== null;

  const stats = useMemo(() => {
    const scopeTickets = isPeriodScoped && focusedBucket ? focusedBucket.tickets : tickets;
    const total = scopeTickets.length;
    const active = scopeTickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const closed = scopeTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
    const resolvedHours = closed
      .map((t) => t.resolutionHours)
      .filter((h): h is number => h !== null && Number.isFinite(h));

    const avgResolutionHours = mean(resolvedHours);
    const medianResolutionHours = percentile(resolvedHours, 0.5);

    const breachedCount = scopeTickets.filter((t) => t.slaBreached).length;
    const metCount = total - breachedCount;
    const slaCompliancePct = total > 0 ? (metCount / total) * 100 : 100;

    const nowMs = Date.now();
    const agingOver48h = active.filter(
      (t) => nowMs - new Date(t.createdAt).getTime() > 48 * 3600_000
    ).length;

    const activeSharePct = total > 0 ? (active.length / total) * 100 : 0;
    const clearancePct = total > 0 ? (closed.length / total) * 100 : 0;
    const avgPerPeriod =
      buckets.length > 0 ? Math.round(mean(buckets.map((b) => b.createdCount))) : 0;

    // Anchor 7-day daily sparklines to focused period end date (capped at latest ticket activity)
    const dailyTrends = buildDaily7DayTrends(
      tickets,
      isPeriodScoped && focusedBucket ? focusedBucket.endDate : undefined
    );
    const trendDrivers = buildSummaryTrendDrivers(
      scopeTickets,
      dailyTrends,
      isPeriodScoped && previousBucket ? previousBucket.tickets : null
    );

    // Percentage-based trend comparisons (period-over-period when focused, recent vs prior half in All History)
    let prevComparison: {
      label: string;
      suffix: string;
      volDiffPct: number | null;
      volDiffCount: number;
      activeDiff: number;
      activeDiffPct: number | null;
      avgResDiffHours: number | null;
      avgResDiffPct: number | null;
      slaDiffPts: number;
      slaDiffPct: number | null;
    } | null = null;

    if (isPeriodScoped && compareTrends && previousBucket) {
      const prevTickets = previousBucket.tickets;
      const prevResolvedHours = prevTickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const prevAvgRes = prevResolvedHours.length > 0 ? mean(prevResolvedHours) : null;

      prevComparison = {
        label: previousBucket.label,
        suffix: 'from previous',
        volDiffCount: total - previousBucket.createdCount,
        volDiffPct: computePercentChange(total, previousBucket.createdCount),
        activeDiff: active.length - previousBucket.openBacklogCount,
        activeDiffPct: computePercentChange(active.length, previousBucket.openBacklogCount),
        avgResDiffHours:
          resolvedHours.length > 0 && prevAvgRes !== null
            ? Number((avgResolutionHours - prevAvgRes).toFixed(1))
            : null,
        avgResDiffPct:
          resolvedHours.length > 0 && prevAvgRes !== null
            ? computePercentChange(avgResolutionHours, prevAvgRes)
            : null,
        slaDiffPts: Number((slaCompliancePct - previousBucket.slaCompliancePct).toFixed(1)),
        slaDiffPct: computePercentChange(slaCompliancePct, previousBucket.slaCompliancePct),
      };
    } else if (!isPeriodScoped && compareTrends && buckets.length >= 2) {
      const mid = Math.floor(buckets.length / 2);
      const priorBuckets = buckets.slice(0, mid);
      const recentBuckets = buckets.slice(buckets.length - mid);
      const priorTickets = priorBuckets.flatMap((b) => b.tickets);
      const recentTickets = recentBuckets.flatMap((b) => b.tickets);
      const priorActive = priorTickets.filter((t) => t.status === 'Open' || t.status === 'Pending').length;
      const recentActive = recentTickets.filter((t) => t.status === 'Open' || t.status === 'Pending').length;
      const priorRes = priorTickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const recentRes = recentTickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const priorAvgRes = priorRes.length > 0 ? mean(priorRes) : null;
      const recentAvgRes = recentRes.length > 0 ? mean(recentRes) : null;
      const priorSla =
        priorTickets.length > 0
          ? ((priorTickets.length - priorTickets.filter((t) => t.slaBreached).length) /
              priorTickets.length) *
            100
          : 100;
      const recentSla =
        recentTickets.length > 0
          ? ((recentTickets.length - recentTickets.filter((t) => t.slaBreached).length) /
              recentTickets.length) *
            100
          : 100;
      const unitChar = granularity === 'week' ? 'w' : granularity === 'month' ? 'm' : 'q';
      const priorLabel = `prior ${mid}${unitChar}`;

      prevComparison = {
        label: priorLabel,
        suffix: `vs ${priorLabel}`,
        volDiffCount: recentTickets.length - priorTickets.length,
        volDiffPct: computePercentChange(recentTickets.length, priorTickets.length),
        activeDiff: recentActive - priorActive,
        activeDiffPct: computePercentChange(recentActive, priorActive),
        avgResDiffHours:
          recentAvgRes !== null && priorAvgRes !== null
            ? Number((recentAvgRes - priorAvgRes).toFixed(1))
            : null,
        avgResDiffPct:
          recentAvgRes !== null && priorAvgRes !== null
            ? computePercentChange(recentAvgRes, priorAvgRes)
            : null,
        slaDiffPts: Number((recentSla - priorSla).toFixed(1)),
        slaDiffPct: computePercentChange(recentSla, priorSla),
      };
    }

    return {
      total,
      activeCount: active.length,
      closedCount: closed.length,
      resolvedSampleCount: resolvedHours.length,
      avgResolutionHours,
      medianResolutionHours,
      breachedCount,
      metCount,
      slaCompliancePct,
      agingOver48h,
      activeSharePct,
      clearancePct,
      avgPerPeriod,
      dailyTrends,
      trendDrivers,
      prevComparison,
    };
  }, [tickets, buckets, granularity, isPeriodScoped, focusedBucket, previousBucket, compareTrends]);

  const drillPeriodKey = isPeriodScoped && focusedBucket ? focusedBucket.key : undefined;

  return (
    <section aria-label="KPI Summary" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            KPI Summary
          </h2>
          <span aria-hidden="true">·</span>
          <span>
            {isPeriodScoped && focusedBucket
              ? `${focusedBucket.label} (${focusedBucket.startDate} to ${focusedBucket.endDate})`
              : `All History across ${buckets.length} ${granularity}s`}
          </span>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {stats.total} {isPeriodScoped ? `in ${granularity}` : 'filtered tickets'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Total Active Tickets */}
        <button
          type="button"
          onClick={() => onDrillToExplorer({periodKey: drillPeriodKey, statusGroup: 'active'})}
          className={`text-left rounded-xl p-5 border transition-colors cursor-pointer group ${
            criticalVolumeExceeded
              ? 'bg-red-50/45 dark:bg-red-950/35 border-red-300 dark:border-red-800 hover:border-red-400 dark:hover:border-red-700'
              : 'bg-white dark:bg-[#0F1B2E] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{isPeriodScoped ? 'Open / Pending' : 'Total Active Tickets'}</span>
            {criticalVolumeExceeded ? (
              <AlertTriangle className="w-4 h-4 text-[#B91C1C] dark:text-red-400" />
            ) : (
              <Layers className="w-4 h-4 text-[#0B2545] dark:text-sky-400" />
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-2xl font-display font-bold font-mono tabular-nums ${
                criticalVolumeExceeded
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {stats.activeCount}
            </span>
            <DailySparkline
              points={stats.dailyTrends.activeOpen}
              metricLabel="Open backlog"
              tone={criticalVolumeExceeded ? 'danger' : 'slate'}
              polarity="higher_worse"
              extraTitle={`${stats.activeSharePct.toFixed(1)}% of ${isPeriodScoped ? granularity : 'total'}`}
            />
          </div>
          <TrendDriverLine driver={stats.trendDrivers.activeOpen} className="mt-1.5" />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {stats.prevComparison ? (
                <PercentChangeIndicator
                  pct={stats.prevComparison.activeDiffPct}
                  sentiment="lower_better"
                  suffix={stats.prevComparison.suffix}
                  fallbackText={`${stats.prevComparison.activeDiff >= 0 ? `+${stats.prevComparison.activeDiff}` : stats.prevComparison.activeDiff} vs ${stats.prevComparison.label}`}
                  title={`${stats.prevComparison.activeDiff >= 0 ? `+${stats.prevComparison.activeDiff}` : stats.prevComparison.activeDiff} tickets vs ${stats.prevComparison.label}`}
                />
              ) : criticalVolumeExceeded && criticalVolumeThreshold ? (
                <span className="font-mono tabular-nums">
                  Total {tickets.length} &gt; {criticalVolumeThreshold} limit
                </span>
              ) : (
                <span className="font-mono tabular-nums">{stats.agingOver48h} open &gt; 48h</span>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-[#0B2545] dark:text-sky-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              Inspect <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 2. Avg Resolution Time (Hours) */}
        <button
          type="button"
          onClick={() => onDrillToExplorer({periodKey: drillPeriodKey, statusGroup: 'closed'})}
          className="text-left bg-white dark:bg-[#0F1B2E] rounded-xl p-5 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Avg Resolution Time (Hours)</span>
            <Clock className="w-4 h-4 text-[#0B2545] dark:text-sky-400" />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {stats.resolvedSampleCount > 0 ? `${stats.avgResolutionHours.toFixed(1)}h` : '—'}
            </span>
            <DailySparkline
              points={stats.dailyTrends.avgResolutionHours}
              metricLabel="Avg resolution"
              tone="slate"
              polarity="higher_worse"
              extraTitle={
                stats.resolvedSampleCount > 0
                  ? `P50: ${formatHours(stats.medianResolutionHours)}`
                  : undefined
              }
            />
          </div>
          <TrendDriverLine driver={stats.trendDrivers.avgResolutionHours} className="mt-1.5" />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {stats.prevComparison && stats.prevComparison.avgResDiffHours !== null ? (
                <PercentChangeIndicator
                  pct={stats.prevComparison.avgResDiffPct}
                  sentiment="lower_better"
                  suffix={stats.prevComparison.suffix}
                  fallbackText={`${stats.prevComparison.avgResDiffHours >= 0 ? `+${stats.prevComparison.avgResDiffHours}h` : `${stats.prevComparison.avgResDiffHours}h`} vs ${stats.prevComparison.label}`}
                  title={`${stats.prevComparison.avgResDiffHours >= 0 ? `+${stats.prevComparison.avgResDiffHours}h` : `${stats.prevComparison.avgResDiffHours}h`} vs ${stats.prevComparison.label}`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {stats.resolvedSampleCount} resolved tickets
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-[#0B2545] dark:text-sky-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              Inspect <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 3. SLA Compliance Rate */}
        <button
          type="button"
          onClick={() => onDrillToExplorer({periodKey: drillPeriodKey, slaOnly: 'breached'})}
          className="text-left bg-white dark:bg-[#0F1B2E] rounded-xl p-5 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>SLA Compliance Rate</span>
            {stats.slaCompliancePct >= 90 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-[#B91C1C] dark:text-red-400" />
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-2xl font-display font-bold font-mono tabular-nums ${
                stats.slaCompliancePct >= 90
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : stats.slaCompliancePct >= 75
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-[#B91C1C] dark:text-red-400'
              }`}
            >
              {stats.slaCompliancePct.toFixed(1)}%
            </span>
            <DailySparkline
              points={stats.dailyTrends.slaCompliancePct}
              metricLabel="SLA compliance"
              tone={
                stats.slaCompliancePct >= 90
                  ? 'positive'
                  : stats.slaCompliancePct >= 75
                    ? 'amber'
                    : 'danger'
              }
              polarity="higher_better"
              extraTitle={`${stats.breachedCount} breached`}
            />
          </div>
          <TrendDriverLine driver={stats.trendDrivers.slaCompliancePct} className="mt-1.5" />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {stats.prevComparison ? (
                <PercentChangeIndicator
                  pct={stats.prevComparison.slaDiffPct}
                  sentiment="higher_better"
                  suffix={stats.prevComparison.suffix}
                  fallbackText={`${stats.prevComparison.slaDiffPts >= 0 ? `+${stats.prevComparison.slaDiffPts}` : stats.prevComparison.slaDiffPts} pts vs ${stats.prevComparison.label}`}
                  title={`${stats.prevComparison.slaDiffPts >= 0 ? `+${stats.prevComparison.slaDiffPts}` : stats.prevComparison.slaDiffPts} pts vs ${stats.prevComparison.label}`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {stats.metCount} within target (≥90%)
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-[#0B2545] dark:text-sky-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              Breaches <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </button>

        {/* 4. Period Intake & Clearance */}
        <button
          type="button"
          onClick={() => onDrillToExplorer({periodKey: drillPeriodKey, statusGroup: 'all'})}
          className="text-left bg-white dark:bg-[#0F1B2E] rounded-xl p-5 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{isPeriodScoped ? `Ticket Intake` : 'Filtered Ticket Volume'}</span>
            <Inbox className="w-4 h-4 text-[#0B2545] dark:text-sky-400" />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-2xl font-display font-bold font-mono tabular-nums ${
                criticalVolumeExceeded
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {stats.total}
            </span>
            <DailySparkline
              points={stats.dailyTrends.intake}
              metricLabel="Ticket intake"
              tone={criticalVolumeExceeded ? 'danger' : 'navy'}
              polarity="neutral"
              extraTitle={`${stats.clearancePct.toFixed(0)}% closed · avg ${stats.avgPerPeriod}/${granularity}`}
            />
          </div>
          <TrendDriverLine driver={stats.trendDrivers.intake} className="mt-1.5" />
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {stats.prevComparison ? (
                <PercentChangeIndicator
                  pct={stats.prevComparison.volDiffPct}
                  sentiment="neutral"
                  suffix={stats.prevComparison.suffix}
                  fallbackText={`${stats.prevComparison.volDiffCount >= 0 ? `+${stats.prevComparison.volDiffCount}` : stats.prevComparison.volDiffCount} vs ${stats.prevComparison.label}`}
                  title={`${stats.prevComparison.volDiffCount >= 0 ? `+${stats.prevComparison.volDiffCount}` : stats.prevComparison.volDiffCount} tickets vs ${stats.prevComparison.label}`}
                />
              ) : (
                <span className="font-mono tabular-nums">
                  {stats.closedCount} resolved / {stats.activeCount} active
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-[#0B2545] dark:text-sky-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              Tracker <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </button>
      </div>
    </section>
  );
};

