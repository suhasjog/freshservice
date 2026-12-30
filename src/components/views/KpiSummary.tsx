import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  ShieldAlert,
  TrendingUp,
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
import {isTicketActiveStatus, isTicketClosedStatus} from '../../utils/ticketStatus';
import {DailySparkline} from '../charts/DailySparkline';
import {PercentChangeIndicator} from '../ui/PercentChangeIndicator';
import {TrendDriverLine} from '../ui/TrendDriverLine';
import {KpiTrendModal, type KpiTrendRequest} from './KpiTrendModal';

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
    periodGranularity?: Granularity;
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
  const [trendRequest, setTrendRequest] = useState<KpiTrendRequest | null>(null);

  const stats = useMemo(() => {
    const scopeTickets = isPeriodScoped && focusedBucket ? focusedBucket.tickets : tickets;
    const total = scopeTickets.length;
    const active = scopeTickets.filter((t) => isTicketActiveStatus(t.status));
    const closed = scopeTickets.filter((t) => isTicketClosedStatus(t.status));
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
        .filter((t) => isTicketClosedStatus(t.status))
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
      const priorActive = priorTickets.filter((t) => isTicketActiveStatus(t.status)).length;
      const recentActive = recentTickets.filter((t) => isTicketActiveStatus(t.status)).length;
      const priorRes = priorTickets
        .filter((t) => isTicketClosedStatus(t.status))
        .map((t) => t.resolutionHours)
        .filter((h): h is number => h !== null && Number.isFinite(h));
      const recentRes = recentTickets
        .filter((t) => isTicketClosedStatus(t.status))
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
        <div className="flex items-center gap-2 text-xs sm:text-sm text-md-on-surface-variant">
          <h2 className="text-sm sm:text-base lg:text-lg font-display font-semibold text-md-on-surface">
            KPI Summary
          </h2>
          <span aria-hidden="true">·</span>
          <span>
            {isPeriodScoped && focusedBucket
              ? `${focusedBucket.label} (${focusedBucket.startDate} to ${focusedBucket.endDate})`
              : `All History across ${buckets.length} ${granularity}s`}
          </span>
        </div>
        <span className="text-xs sm:text-sm font-mono tabular-nums text-md-on-surface-variant">
          {stats.total} {isPeriodScoped ? `in ${granularity}` : 'filtered tickets'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Total Active Tickets */}
        <button
          type="button"
          onClick={() =>
            setTrendRequest({
              metric: 'activeCount',
              title: isPeriodScoped ? 'Active / Open' : 'Total Active Tickets',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? granularity,
                  statusGroup: 'active',
                }),
            })
          }
          className={`text-left rounded-2xl p-5 border transition-colors cursor-pointer group ${
            criticalVolumeExceeded
              ? 'bg-md-error-container/50 border-md-error/40 hover:border-md-error'
              : 'bg-md-surface-lowest border-md-outline-variant/70 hover:bg-md-surface-low/40 hover:border-md-outline'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>{isPeriodScoped ? 'Active / Open' : 'Total Active Tickets'}</span>
            {criticalVolumeExceeded ? (
              <AlertTriangle className="w-4 h-4 text-md-error" />
            ) : (
              <Layers className="w-4 h-4 text-md-primary" />
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-xl sm:text-2xl xl:text-3xl font-display font-bold font-mono tabular-nums ${
                criticalVolumeExceeded ? 'text-md-error' : 'text-md-on-surface'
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
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-md-on-surface-variant">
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
            <span className="inline-flex items-center gap-1 text-md-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <TrendingUp className="w-3 h-3" /> Trends
            </span>
          </div>
        </button>

        {/* 2. Avg Resolution Time (Hours) */}
        <button
          type="button"
          onClick={() =>
            setTrendRequest({
              metric: 'avgResolutionHours',
              title: 'Avg Resolution Time (Hours)',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? granularity,
                  statusGroup: 'closed',
                }),
            })
          }
          className="text-left bg-md-surface-lowest rounded-2xl p-5 border border-md-outline-variant/70 hover:bg-md-surface-low/40 hover:border-md-outline transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>Avg Resolution Time (Hours)</span>
            <Clock className="w-4 h-4 text-md-primary" />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-xl sm:text-2xl xl:text-3xl font-display font-bold font-mono tabular-nums text-md-on-surface">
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
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-md-on-surface-variant">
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
            <span className="inline-flex items-center gap-1 text-md-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <TrendingUp className="w-3 h-3" /> Trends
            </span>
          </div>
        </button>

        {/* 3. SLA Compliance Rate */}
        <button
          type="button"
          onClick={() =>
            setTrendRequest({
              metric: 'slaCompliancePct',
              title: 'SLA Compliance Rate',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? granularity,
                  slaOnly: 'breached',
                }),
            })
          }
          className="text-left bg-md-surface-lowest rounded-2xl p-5 border border-md-outline-variant/70 hover:bg-md-surface-low/40 hover:border-md-outline transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>SLA Compliance Rate</span>
            {stats.slaCompliancePct >= 90 ? (
              <CheckCircle2 className="w-4 h-4 text-md-tertiary" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-md-error" />
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-xl sm:text-2xl xl:text-3xl font-display font-bold font-mono tabular-nums ${
                stats.slaCompliancePct >= 90
                  ? 'text-md-tertiary'
                  : stats.slaCompliancePct >= 75
                    ? 'text-md-warning'
                    : 'text-md-error'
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
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-md-on-surface-variant">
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
            <span className="inline-flex items-center gap-1 text-md-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <TrendingUp className="w-3 h-3" /> Trends
            </span>
          </div>
        </button>

        {/* 4. Period Intake & Clearance */}
        <button
          type="button"
          onClick={() =>
            setTrendRequest({
              metric: 'intake',
              title: isPeriodScoped ? 'Ticket Intake' : 'Filtered Ticket Volume',
              onOpenExplorer: (periodKey, gran) =>
                onDrillToExplorer({
                  periodKey: periodKey ?? drillPeriodKey,
                  periodGranularity: gran ?? granularity,
                  statusGroup: 'all',
                }),
            })
          }
          className="text-left bg-md-surface-lowest rounded-2xl p-5 border border-md-outline-variant/70 hover:bg-md-surface-low/40 hover:border-md-outline transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-md-on-surface-variant">
            <span>{isPeriodScoped ? `Ticket Intake` : 'Filtered Ticket Volume'}</span>
            <Inbox className="w-4 h-4 text-md-primary" />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span
              className={`text-xl sm:text-2xl xl:text-3xl font-display font-bold font-mono tabular-nums ${
                criticalVolumeExceeded ? 'text-md-error' : 'text-md-on-surface'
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
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-md-on-surface-variant">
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
            <span className="inline-flex items-center gap-1 text-md-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <TrendingUp className="w-3 h-3" /> Trends
            </span>
          </div>
        </button>
      </div>

      <KpiTrendModal
        request={trendRequest}
        tickets={tickets}
        initialGranularity={granularity}
        focusedPeriodKey={focusedBucket?.key ?? null}
        scopeLabel={
          isPeriodScoped && focusedBucket
            ? focusedBucket.label
            : `All ${buckets.length} ${granularity}s`
        }
        onClose={() => setTrendRequest(null)}
      />
    </section>
  );
};

