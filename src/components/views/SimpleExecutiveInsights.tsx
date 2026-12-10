import React, {useMemo} from 'react';
import {ArrowRight} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {
  buildCategoryBreakdowns,
  computePercentChange,
  formatHours,
  percentile,
  type AgentPriorityBreakdownRow,
  type PriorityAgingResult,
} from '../../utils/analytics';
import {isTicketActiveStatus, isTicketClosedStatus} from '../../utils/ticketStatus';
import type {ExecutiveDrilldownPatch} from './ExecutiveDashboardView';

interface SimpleExecutiveInsightsProps {
  tickets: TicketRecord[];
  previousTickets: TicketRecord[] | null;
  previousLabel: string | null;
  kpis: {
    total: number;
    openCount: number;
    closedCount: number;
    openPct: number;
    closedPct: number;
    openUrgentHigh: number;
    breachedCount: number;
    slaPct: number;
  };
  prevKpis: {
    total: number;
    openCount: number;
    closedCount: number;
    openPct: number;
    closedPct: number;
    openUrgentHigh: number;
    breachedCount: number;
    slaPct: number;
  } | null;
  agentRows: AgentPriorityBreakdownRow[];
  priorityAging: PriorityAgingResult;
  onDrillToExplorer: (patch: ExecutiveDrilldownPatch) => void;
  drillWithTime: (patch: ExecutiveDrilldownPatch) => ExecutiveDrilldownPatch;
}

type SignalTone = 'positive' | 'primary' | 'warning' | 'critical';

interface ExecutiveSignal {
  id: string;
  pillar: string;
  statusLabel: string;
  tone: SignalTone;
  headline: string;
  detail: string;
  actionLabel: string;
  patch: ExecutiveDrilldownPatch;
}

function toneTextClass(tone: SignalTone): string {
  switch (tone) {
    case 'positive':
      return 'text-md-tertiary';
    case 'warning':
      return 'text-md-warning';
    case 'critical':
      return 'text-md-error';
    case 'primary':
    default:
      return 'text-md-primary';
  }
}

function formatAgeSpan(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0h';
  if (hours >= 48) return `${(hours / 24).toFixed(1)}d`;
  return formatHours(hours);
}

export const SimpleExecutiveInsights: React.FC<SimpleExecutiveInsightsProps> = ({
  tickets,
  previousTickets,
  previousLabel,
  kpis,
  prevKpis,
  agentRows,
  priorityAging,
  onDrillToExplorer,
  drillWithTime,
}) => {
  const analysis = useMemo(() => {
    const total = tickets.length;
    const closedTickets = tickets.filter((t) => isTicketClosedStatus(t.status));
    const activeTickets = tickets.filter((t) => isTicketActiveStatus(t.status));

    const resHours = closedTickets
      .map((t) => t.resolutionHours)
      .filter((h): h is number => h !== null && Number.isFinite(h));
    const medianResHours = resHours.length > 0 ? percentile(resHours, 0.5) : null;

    const frMinutes = tickets
      .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
      .filter((m): m is number => m !== null && Number.isFinite(m));
    const medianFrMinutes = frMinutes.length > 0 ? Math.round(percentile(frMinutes, 0.5)) : null;

    const prevTotal = prevKpis ? prevKpis.total : previousTickets ? previousTickets.length : null;
    const volDeltaPct =
      prevTotal !== null ? computePercentChange(kpis.total, prevTotal) : null;
    const slaDeltaPts = prevKpis ? Number((kpis.slaPct - prevKpis.slaPct).toFixed(1)) : null;

    // Categories & priority share
    const categories = buildCategoryBreakdowns(tickets);
    const topCat = categories[0] ?? null;
    const secondCat = categories[1] ?? null;
    const urgentHighTotal = tickets.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    ).length;
    const urgentHighPct = total > 0 ? Math.round((urgentHighTotal / total) * 100) : 0;

    // Active custom/waiting status breakdown (e.g. Waiting for Third Party, Pending)
    const waitingCounts = new Map<string, number>();
    for (const t of activeTickets) {
      const normalized = t.status.trim();
      if (normalized && normalized.toLowerCase() !== 'open') {
        waitingCounts.set(normalized, (waitingCounts.get(normalized) || 0) + 1);
      }
    }
    const topWaiting = Array.from(waitingCounts.entries())
      .map(([status, count]) => ({status, count}))
      .sort((a, b) => b.count - a.count)[0] ?? null;

    // Aging risk breakdown
    const over48hCount = priorityAging.totalOver48h;
    const over7dCount = priorityAging.columnTotals.over_7d;
    const urgentHighOver48h = priorityAging.rows
      .filter((r) => r.priority === 'Urgent' || r.priority === 'High')
      .reduce((acc, r) => acc + r.over48hCount, 0);
    const oldestOpenHours = Math.max(0, ...priorityAging.rows.map((r) => r.oldestAgeHours));

    // Agent concentration / unassigned check
    const unassignedTotal = tickets.filter(
      (t) => !t.agent || t.agent.trim().toLowerCase() === 'unassigned'
    ).length;
    const unassignedOpen = activeTickets.filter(
      (t) => !t.agent || t.agent.trim().toLowerCase() === 'unassigned'
    ).length;
    const namedAgents = agentRows.filter(
      (r) => r.agent.trim().toLowerCase() !== 'unassigned'
    );
    const topAgent = namedAgents[0] ?? null;
    const topAgentPct =
      topAgent && total > 0 ? Math.round((topAgent.total / total) * 100) : 0;
    const topTwoTotal = namedAgents.slice(0, 2).reduce((acc, r) => acc + r.total, 0);
    const topTwoPct = total > 0 ? Math.round((topTwoTotal / total) * 100) : 0;

    // Breached priority focus
    const breachedTickets = tickets.filter((t) => t.slaBreached);
    const breachedHighUrgent = breachedTickets.filter(
      (t) => t.priority === 'Urgent' || t.priority === 'High'
    ).length;

    // Overall executive posture verdict
    let postureLabel: string;
    let postureTone: SignalTone;
    if (kpis.slaPct >= 90 && over7dCount === 0 && urgentHighOver48h === 0) {
      postureLabel = 'On Target';
      postureTone = 'positive';
    } else if (kpis.slaPct >= 80 && over7dCount <= 2) {
      postureLabel = 'Watch';
      postureTone = 'warning';
    } else {
      postureLabel = 'Attention Needed';
      postureTone = 'critical';
    }


    // Build 4 concise executive signals
    const signals: ExecutiveSignal[] = [];

    // 1. Timeliness & Response Speed
    const slaTone: SignalTone =
      kpis.slaPct >= 90 ? 'positive' : kpis.slaPct >= 80 ? 'warning' : 'critical';
    const slaStatus =
      kpis.slaPct >= 90 ? 'On Target' : kpis.slaPct >= 80 ? 'Watch' : 'Needs Attention';
    const slaDeltaText =
      slaDeltaPts !== null && Math.abs(slaDeltaPts) >= 0.2
        ? ` (${slaDeltaPts > 0 ? '+' : ''}${slaDeltaPts.toFixed(1)} pts)`
        : '';
    const slaDetailParts: string[] = [
      kpis.breachedCount > 0
        ? `${kpis.breachedCount} overdue${breachedHighUrgent > 0 ? ` (${breachedHighUrgent} Urgent/High)` : ''}${slaDeltaText}`
        : `0 overdue${slaDeltaText}`,
    ];
    if (medianFrMinutes !== null) {
      slaDetailParts.push(`${medianFrMinutes}m first reply`);
    }

    signals.push({
      id: 'sla-posture',
      pillar: 'Timeliness',
      statusLabel: slaStatus,
      tone: slaTone,
      headline:
        medianResHours !== null
          ? `${kpis.slaPct.toFixed(1)}% on time · ${formatHours(medianResHours)} close`
          : `${kpis.slaPct.toFixed(1)}% on time`,
      detail: slaDetailParts.join(' · '),
      actionLabel: kpis.breachedCount > 0 ? 'View overdue' : 'View closed',
      patch:
        kpis.breachedCount > 0
          ? drillWithTime({slaOnly: 'breached'})
          : drillWithTime({statusGroup: 'closed'}),
    });

    // 2. Volume & Closure Balance
    const closureTone: SignalTone =
      kpis.closedPct >= 80 ? 'positive' : kpis.closedPct >= 50 ? 'primary' : 'warning';
    const closureStatus =
      kpis.closedPct >= 80
        ? 'High Clearance'
        : kpis.closedPct >= 50
          ? 'In Progress'
          : 'Open Backlog';
    const volDetailParts: string[] = [`${kpis.openCount} open`];
    if (volDeltaPct !== null && Math.abs(volDeltaPct) >= 5) {
      volDetailParts.push(
        `${volDeltaPct > 0 ? '+' : ''}${Math.round(volDeltaPct)}% vs ${previousLabel ?? 'prior'}`
      );
    }
    if (topWaiting) {
      volDetailParts.push(`${topWaiting.count} ${topWaiting.status}`);
    }

    signals.push({
      id: 'volume-closure',
      pillar: 'Completion',
      statusLabel: closureStatus,
      tone: closureTone,
      headline: `${kpis.closedPct.toFixed(0)}% closed (${kpis.closedCount}/${total})`,
      detail: volDetailParts.join(' · '),
      actionLabel: kpis.openCount > 0 ? 'View open' : 'View all',
      patch:
        kpis.openCount > 0
          ? drillWithTime({statusGroup: 'active'})
          : drillWithTime({statusGroup: 'all'}),
    });

    // 3. Primary Demand Driver
    if (topCat) {
      const catTone: SignalTone = topCat.slaCompliancePct < 85 ? 'warning' : 'primary';
      const catParts = [`${topCat.slaCompliancePct.toFixed(0)}% on time`, `${urgentHighPct}% Urgent/High`];
      if (secondCat) {
        catParts.push(`#2 ${secondCat.category} (${secondCat.sharePct.toFixed(0)}%)`);
      }

      signals.push({
        id: 'demand-driver',
        pillar: 'Top Category',
        statusLabel: `${topCat.sharePct.toFixed(0)}% Share`,
        tone: catTone,
        headline: `${topCat.category} (${topCat.count})`,
        detail: catParts.join(' · '),
        actionLabel: 'View category',
        patch: drillWithTime({category: topCat.category}),
      });
    }

    // 4. Queue Risk or Workload Balance
    if (over48hCount > 0 || kpis.openUrgentHigh > 0) {
      const riskTone: SignalTone =
        over7dCount > 0 || urgentHighOver48h > 0 ? 'critical' : 'warning';
      const riskStatus =
        over7dCount > 0 ? 'Critical' : over48hCount > 0 ? 'Aging Watch' : 'Priority Watch';
      const riskHeadline =
        over48hCount > 0
          ? `${over48hCount} aging >48h`
          : `${kpis.openUrgentHigh} Urgent/High open`;

      const riskParts: string[] = [];
      if (over48hCount > 0) {
        if (over7dCount > 0) riskParts.push(`${over7dCount} >7d`);
        if (urgentHighOver48h > 0) riskParts.push(`${urgentHighOver48h} Urgent/High`);
        riskParts.push(`oldest ${formatAgeSpan(oldestOpenHours)}`);
      } else {
        riskParts.push('All within 48h');
      }
      if (unassignedOpen > 0) {
        riskParts.push(`${unassignedOpen} unassigned`);
      }

      signals.push({
        id: 'queue-risk',
        pillar: 'Backlog Risk',
        statusLabel: riskStatus,
        tone: riskTone,
        headline: riskHeadline,
        detail: riskParts.join(' · '),
        actionLabel: over48hCount > 0 ? 'View >48h' : 'View Urgent/High',
        patch:
          over48hCount > 0
            ? drillWithTime({agingBucket: 'over_48h', statusGroup: 'active'})
            : drillWithTime({priorityGroup: 'urgent_high', statusGroup: 'active'}),
      });
    } else {
      const hasUnassigned = unassignedTotal > 0;
      const capTone: SignalTone = hasUnassigned
        ? 'warning'
        : topAgentPct >= 45 && namedAgents.length >= 3
          ? 'primary'
          : 'positive';
      const capStatus = hasUnassigned
        ? 'Unassigned'
        : topAgentPct >= 45 && namedAgents.length >= 3
          ? 'Concentrated'
          : 'Balanced';

      const capHeadline = hasUnassigned
        ? `${unassignedTotal} unassigned`
        : topAgent
          ? `${topAgent.agent} (${topAgentPct}%)`
          : 'Queue clear';

      const capDetail = hasUnassigned
        ? `${namedAgents.length} responders · 0 aging >48h`
        : namedAgents.length >= 2 && topAgent
          ? `Top 2: ${topTwoPct}% across ${namedAgents.length} agents`
          : `0 aging >48h across ${namedAgents.length || 1} agents`;

      signals.push({
        id: 'workload-capacity',
        pillar: 'Workload',
        statusLabel: capStatus,
        tone: capTone,
        headline: capHeadline,
        detail: capDetail,
        actionLabel: hasUnassigned
          ? 'View unassigned'
          : topAgent
            ? 'View agent'
            : 'View tickets',
        patch: hasUnassigned
          ? drillWithTime({agent: 'Unassigned'})
          : topAgent
            ? drillWithTime({agent: topAgent.agent})
            : drillWithTime({statusGroup: 'all'}),
      });
    }

    return {
      postureLabel,
      postureTone,
      medianResHours,
      medianFrMinutes,
      signals,
    };
  }, [
    tickets,
    previousTickets,
    previousLabel,
    kpis,
    prevKpis,
    agentRows,
    priorityAging,
    drillWithTime,
  ]);

  return (
    <section
      aria-label="Executive Insights"
      className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-5 sm:p-6 space-y-4"
    >
      {/* Compact Header + Posture Verdict */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-md-outline-variant/50">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
          <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
            Executive Insights
          </h2>
          <span aria-hidden="true" className="text-md-outline">
            ·
          </span>
          <span className={`font-semibold ${toneTextClass(analysis.postureTone)}`}>
            {analysis.postureLabel}
          </span>
        </div>
      </div>

      {/* 4-Column High-Level Signal Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 xl:gap-0 xl:divide-x xl:divide-md-outline-variant/40">
        {analysis.signals.map((sig) => (
          <div
            key={sig.id}
            className="flex flex-col justify-between space-y-2 xl:px-5 xl:first:pl-0 xl:last:pr-0"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span className="font-medium text-md-on-surface-variant">{sig.pillar}</span>
                <span className={`font-semibold tabular-nums ${toneTextClass(sig.tone)}`}>
                  {sig.statusLabel}
                </span>
              </div>
              <div className="text-sm sm:text-base font-display font-semibold text-md-on-surface leading-snug">
                {sig.headline}
              </div>
              <p className="text-xs sm:text-sm font-sans tabular-nums text-md-on-surface-variant leading-relaxed">
                {sig.detail}
              </p>
            </div>

            <div>
              <button
                type="button"
                onClick={() => onDrillToExplorer(sig.patch)}
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-md-primary hover:underline cursor-pointer"
              >
                {sig.actionLabel}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
