import React, {useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, ArrowRight, ExternalLink} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {
  buildAgentWorkloadMatrix,
  findDefaultCurrentPeriodKey,
  formatHours,
  slicePeriodWindow,
} from '../../utils/analytics';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';
import {isTicketActiveStatus} from '../../utils/ticketStatus';
import {AgentWorkloadHeatmap} from '../charts/AgentWorkloadHeatmap';
import {ResourceCapacityUtilizationChart} from '../charts/ResourceCapacityUtilizationChart';
import {PeriodWindowControl} from '../ui/PeriodWindowControl';

interface AgentWorkloadViewProps {
  tickets: TicketRecord[];
  freshserviceDomain?: string | null;
  onInspectTicket: (ticket: TicketRecord) => void;
  onJumpToExplorerAgent: (agent: string) => void;
}

export const AgentWorkloadView: React.FC<AgentWorkloadViewProps> = ({
  tickets,
  freshserviceDomain,
  onInspectTicket,
  onJumpToExplorerAgent,
}) => {
  const [weeklyTarget, setWeeklyTarget] = useState<number>(6);
  const [windowSize, setWindowSize] = useState<number>(12);
  const [windowOffset, setWindowOffset] = useState<number>(0);

  const workload = useMemo(
    () => buildAgentWorkloadMatrix(tickets, weeklyTarget),
    [tickets, weeklyTarget]
  );

  const weekWindow = useMemo(
    () => slicePeriodWindow(workload.weekHeaders, windowSize, windowOffset),
    [workload.weekHeaders, windowSize, windowOffset]
  );

  const defaultCurrentWeekKey = useMemo(
    () => findDefaultCurrentPeriodKey(workload.weekHeaders, 'week') || '',
    [workload.weekHeaders]
  );

  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(defaultCurrentWeekKey);

  // Keep selectedWeekKey valid if dataset changes
  const activeWeekKey = useMemo(() => {
    if (workload.weekHeaders.some((w) => w.key === selectedWeekKey)) {
      return selectedWeekKey;
    }
    return defaultCurrentWeekKey || workload.weekHeaders[workload.weekHeaders.length - 1]?.key || '';
  }, [workload.weekHeaders, selectedWeekKey, defaultCurrentWeekKey]);

  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const activeAgent = useMemo(() => {
    if (selectedAgent && workload.agents.some((a) => a.agent === selectedAgent)) {
      return selectedAgent;
    }
    return workload.agents[0]?.agent || null;
  }, [workload.agents, selectedAgent]);

  const activeWeekIdx = workload.weekHeaders.findIndex((w) => w.key === activeWeekKey);
  const activeWeekObj = activeWeekIdx >= 0 ? workload.weekHeaders[activeWeekIdx] : null;
  const prevWeekObj = activeWeekIdx > 0 ? workload.weekHeaders[activeWeekIdx - 1] : null;

  const weekRows = useMemo(() => {
    return workload.agents
      .map((a) => ({
        profile: a,
        cell: a.weeks[activeWeekKey],
      }))
      .sort((a, b) => (b.cell?.totalAssigned ?? 0) - (a.cell?.totalAssigned ?? 0));
  }, [workload.agents, activeWeekKey]);

  const totalWeekTickets = weekRows.reduce((sum, r) => sum + (r.cell?.totalAssigned ?? 0), 0);
  const prevWeekTickets = prevWeekObj
    ? workload.agents.reduce((sum, a) => sum + (a.weeks[prevWeekObj.key]?.totalAssigned ?? 0), 0)
    : null;
  const weekTicketsDiff = prevWeekTickets !== null ? totalWeekTickets - prevWeekTickets : null;
  const selectedAgentProfile = workload.agents.find((a) => a.agent === activeAgent);
  const selectedAgentCell = selectedAgentProfile?.weeks[activeWeekKey];

  const selectWeekAndEnsureVisible = (weekKey: string) => {
    setSelectedWeekKey(weekKey);
    if (windowSize <= 0 || workload.weekHeaders.length <= windowSize) return;
    const idx = workload.weekHeaders.findIndex((w) => w.key === weekKey);
    if (idx < 0) return;
    if (idx < weekWindow.startIdx) {
      const targetEnd = Math.min(workload.weekHeaders.length, idx + windowSize);
      setWindowOffset(Math.max(0, workload.weekHeaders.length - targetEnd));
    } else if (idx >= weekWindow.endIdx) {
      const targetEnd = Math.min(workload.weekHeaders.length, idx + 1);
      setWindowOffset(Math.max(0, workload.weekHeaders.length - targetEnd));
    }
  };

  const handleSelectCell = (agentName: string, weekKey: string) => {
    setSelectedAgent(agentName);
    setSelectedWeekKey(weekKey);
  };

  return (
    <div className="space-y-6">
      {/* Top Workload Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-5">
          <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">Active Roster</div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-display font-semibold text-md-on-surface font-mono tabular-nums">
            {workload.agents.length} agents
          </div>
          <div className="mt-2 text-xs text-md-on-surface-variant">
            Target baseline: {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget} tickets / wk
          </div>
        </div>

        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-md-on-surface-variant">
            <span>Selected Week Volume</span>
            {weekTicketsDiff !== null && prevWeekObj && (
              <span
                className={`font-mono tabular-nums text-xs ${
                  weekTicketsDiff > 0 ? 'text-md-warning' : 'text-md-tertiary'
                }`}
              >
                {weekTicketsDiff >= 0 ? `+${weekTicketsDiff}` : weekTicketsDiff} vs {prevWeekObj.key.slice(5)}
              </span>
            )}
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-display font-semibold text-md-on-surface font-mono tabular-nums">
            {totalWeekTickets} tickets
          </div>
          <div className="mt-2 text-xs text-md-on-surface-variant">
            {activeWeekObj
              ? `${activeWeekObj.key === defaultCurrentWeekKey ? 'Current · ' : ''}${activeWeekObj.label} (${activeWeekObj.startDate})`
              : 'No week selected'}
          </div>
        </div>

        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-5">
          <div className="text-xs sm:text-sm font-medium text-md-on-surface-variant">Workload Balance Score</div>
          <div
            className={`mt-2 text-xl sm:text-2xl xl:text-3xl font-display font-semibold font-mono tabular-nums ${
              workload.balanceScorePct >= 75
                ? 'text-md-tertiary'
                : workload.balanceScorePct >= 55
                  ? 'text-md-warning'
                  : 'text-md-error'
            }`}
          >
            {workload.balanceScorePct}%
          </div>
          <div className="mt-2 text-xs text-md-on-surface-variant">100% = equal distribution across agents</div>
        </div>

        <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-5">
          <div className="text-xs font-medium text-md-on-surface-variant">Weekly Capacity Baseline</div>
          <div className="mt-2 flex items-center gap-3">
            <input
              type="range"
              min={4}
              max={35}
              value={weeklyTarget}
              onChange={(e) => setWeeklyTarget(Number(e.target.value))}
              aria-label="Weekly ticket capacity target per agent"
              className="w-full accent-md-primary cursor-pointer"
            />
            <span className="text-sm font-mono tabular-nums font-semibold text-md-on-surface whitespace-nowrap">
              {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget}/wk
            </span>
          </div>
          <div className="mt-2 text-xs text-md-on-surface-variant">Adjust minimum per-agent weekly capacity</div>
        </div>
      </div>

      {/* Rebalancing Advisory */}
      <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-md-primary mr-2">Allocation Insight:</span>
          <span className="text-sm text-md-on-surface">{workload.rebalanceNote}</span>
        </div>
        {activeAgent && (
          <button
            type="button"
            onClick={() => onJumpToExplorerAgent(activeAgent)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-md-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            View all {activeAgent} tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Resource Capacity Utilization Chart */}
      <ResourceCapacityUtilizationChart
        weekHeaders={workload.weekHeaders}
        agents={workload.agents}
        currentWeekKey={defaultCurrentWeekKey}
        selectedWeekKey={activeWeekKey}
        selectedAgent={activeAgent}
        onSelectAgent={(agentName) => setSelectedAgent(agentName)}
        onSelectWeekAndAgent={(agentName, weekKey) => {
          setSelectedAgent(agentName);
          selectWeekAndEnsureVisible(weekKey);
        }}
        onJumpToExplorerAgent={onJumpToExplorerAgent}
      />

      {/* Weekly Agent Heatmap Matrix */}
      <div className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base sm:text-lg font-display font-semibold text-md-on-surface">
              Weekly Work Distribution Matrix
            </h2>
            <p className="text-xs sm:text-sm text-md-on-surface-variant mt-0.5">
              Showing {weekWindow.visible.length} of {workload.weekHeaders.length} ISO weeks
              {weekWindow.visible.length > 0
                ? ` (${weekWindow.visible[0].key} – ${weekWindow.visible[weekWindow.visible.length - 1].key})`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <PeriodWindowControl
              compact
              granularity="week"
              weekOptions={[8, 12, 16, 0]}
              totalPeriods={workload.weekHeaders.length}
              windowSize={windowSize}
              windowOffset={windowOffset}
              onChangeWindowSize={setWindowSize}
              onChangeWindowOffset={setWindowOffset}
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activeWeekIdx <= 0}
                onClick={() =>
                  activeWeekIdx > 0 &&
                  selectWeekAndEnsureVisible(workload.weekHeaders[activeWeekIdx - 1].key)
                }
                aria-label="Previous week"
                className="p-1.5 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-low disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={activeWeekKey}
                onChange={(e) => selectWeekAndEnsureVisible(e.target.value)}
                aria-label="Select week"
                className="text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-xl px-3 py-1.5 text-md-on-surface"
              >
                {workload.weekHeaders.map((w) => (
                  <option key={w.key} value={w.key}>
                    {w.label}
                    {w.key === defaultCurrentWeekKey ? ' (Current)' : ''} · {w.startDate}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={activeWeekIdx < 0 || activeWeekIdx >= workload.weekHeaders.length - 1}
                onClick={() =>
                  activeWeekIdx < workload.weekHeaders.length - 1 &&
                  selectWeekAndEnsureVisible(workload.weekHeaders[activeWeekIdx + 1].key)
                }
                aria-label="Next week"
                className="p-1.5 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-low disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {activeWeekKey !== defaultCurrentWeekKey && defaultCurrentWeekKey && (
                <button
                  type="button"
                  onClick={() => selectWeekAndEnsureVisible(defaultCurrentWeekKey)}
                  className="px-3 py-1.5 text-xs font-medium rounded-full bg-md-primary-container text-md-on-primary-container hover:brightness-95 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Current
                </button>
              )}
            </div>
          </div>
        </div>

        <AgentWorkloadHeatmap
          agents={workload.agents}
          weekHeaders={workload.weekHeaders}
          visibleWeeks={weekWindow.visible}
          selectedWeekKey={activeWeekKey}
          selectedAgent={activeAgent}
          onSelectCell={handleSelectCell}
        />
      </div>

      {/* Selected Week Stacked Distribution + Agent-Week Ticket Drilldown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-md-on-surface">
                {activeWeekObj?.label || activeWeekKey} Agent Breakdown
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Resolved within SLA vs Breached vs Active Backlog (click row to inspect tickets)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-md-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-md-tertiary rounded-full inline-block" />
                In SLA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-md-error rounded-full inline-block" />
                Breached
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-md-warning rounded-full inline-block" />
                Open
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-md-outline-variant/60 text-md-on-surface-variant">
                  <th className="py-2 font-medium">Agent</th>
                  <th className="py-2 font-medium w-44">Weekly Mix</th>
                  <th className="py-2 text-right font-medium">Assigned</th>
                  <th className="py-2 text-right font-medium">Effort Pts</th>
                  <th className="py-2 text-right font-medium">Med Res</th>
                  <th className="py-2 text-right font-medium">Capacity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-outline-variant/40">
                {weekRows.map(({profile, cell}) => {
                  const total = cell?.totalAssigned ?? 0;
                  const inSla = cell?.resolvedInSla ?? 0;
                  const breached = cell?.resolvedBreached ?? 0;
                  const open = cell?.stillOpen ?? 0;
                  const maxScale = Math.max(
                    1,
                    ...weekRows.map((r) => r.cell?.totalAssigned ?? 0)
                  );
                  const isSelected = profile.agent === activeAgent;

                  return (
                    <tr
                      key={profile.agent}
                      onClick={() => setSelectedAgent(profile.agent)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-md-primary-container/35'
                          : 'hover:bg-md-surface-low'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-md-on-surface">{profile.agent}</div>
                        <div className="text-[11px] text-md-on-surface-variant">{profile.group}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="w-full h-3 bg-md-surface-container rounded-full overflow-hidden flex">
                          {total > 0 && (
                            <>
                              <div
                                style={{width: `${(inSla / maxScale) * 100}%`}}
                                className="h-full bg-md-tertiary"
                                title={`In SLA: ${inSla}`}
                              />
                              <div
                                style={{width: `${(breached / maxScale) * 100}%`}}
                                className="h-full bg-md-error"
                                title={`Breached: ${breached}`}
                              />
                              <div
                                style={{width: `${(open / maxScale) * 100}%`}}
                                className="h-full bg-md-warning"
                                title={`Open: ${open}`}
                              />
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-md-on-surface">
                        {total}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface-variant">
                        {cell?.weightedEffort.toFixed(1) ?? '0.0'}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-md-on-surface">
                        {total > 0 ? formatHours(cell?.medianResolutionHours ?? 0) : '—'}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-medium ${
                          (cell?.utilizationPct ?? 0) >= 120
                            ? 'text-md-error'
                            : (cell?.utilizationPct ?? 0) >= 95
                              ? 'text-md-warning'
                              : 'text-md-on-surface'
                        }`}
                      >
                        {cell?.utilizationPct ?? 0}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Agent-Week Ticket Drilldown */}
        <div className="xl:col-span-5 bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 flex flex-col">
          <div className="pb-3 border-b border-md-outline-variant/60">
            <div className="text-xs text-md-on-surface-variant">
              {activeWeekObj?.label} · {selectedAgentProfile?.group}
            </div>
            <h3 className="text-sm font-display font-semibold text-md-on-surface mt-0.5">
              {activeAgent} — {selectedAgentCell?.totalAssigned ?? 0} Assigned Tickets
            </h3>
            {selectedAgentCell && selectedAgentCell.totalAssigned > 0 && (
              <div className="mt-1.5 text-xs text-md-on-surface-variant font-mono tabular-nums">
                {selectedAgentCell.resolvedInSla} in SLA · {selectedAgentCell.resolvedBreached} breached ·{' '}
                {selectedAgentCell.stillOpen} open
              </div>
            )}
          </div>

          <div className="mt-3 divide-y divide-md-outline-variant/40 max-h-80 overflow-y-auto">
            {selectedAgentCell && selectedAgentCell.tickets.length > 0 ? (
              selectedAgentCell.tickets.map((t) => {
                const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                return (
                <div
                  key={t.id}
                  onClick={() => onInspectTicket(t)}
                  className="py-2.5 px-2 -mx-2 rounded-xl hover:bg-md-surface-low transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    {ticketUrl ? (
                      <a
                        href={ticketUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={`Open ticket #${t.id} in Freshservice`}
                        aria-label={`Open Freshservice ticket #${t.id} in new tab`}
                        className="inline-flex items-center gap-1 font-mono tabular-nums font-medium text-md-primary hover:underline"
                      >
                        <span>#{t.id}</span>
                        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-mono tabular-nums text-md-on-surface-variant">
                        #{t.id}
                      </span>
                    )}
                    <span
                      className={`font-medium ${
                        t.slaBreached
                          ? 'text-md-error'
                          : isTicketActiveStatus(t.status)
                            ? 'text-md-warning'
                            : 'text-md-tertiary'
                      }`}
                    >
                      {t.slaBreached ? 'SLA Breached' : t.status}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectTicket(t);
                    }}
                    className="w-full text-left text-sm font-medium text-md-on-surface truncate mt-0.5 cursor-pointer hover:text-md-primary"
                  >
                    {t.subject}
                  </button>
                  <div className="mt-1 text-xs text-md-on-surface-variant flex items-center gap-2 font-mono tabular-nums">
                    <span className="font-sans">{t.priority}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{t.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.resolutionHours !== null ? formatHours(t.resolutionHours) : 'In progress'}
                    </span>
                  </div>
                </div>
                );
              })
            ) : (
              <div className="py-10 text-center text-xs text-md-on-surface-variant">
                No tickets assigned to {activeAgent} during {activeWeekObj?.label || activeWeekKey}.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
