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
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Roster</div>
          <div className="mt-2 text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {workload.agents.length} agents
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Target baseline: {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget} tickets / wk
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Selected Week Volume</span>
            {weekTicketsDiff !== null && prevWeekObj && (
              <span
                className={`font-mono tabular-nums ${
                  weekTicketsDiff > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {weekTicketsDiff >= 0 ? `+${weekTicketsDiff}` : weekTicketsDiff} vs {prevWeekObj.key.slice(5)}
              </span>
            )}
          </div>
          <div className="mt-2 text-2xl font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {totalWeekTickets} tickets
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {activeWeekObj
              ? `${activeWeekObj.key === defaultCurrentWeekKey ? 'Current · ' : ''}${activeWeekObj.label} (${activeWeekObj.startDate})`
              : 'No week selected'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Workload Balance Score</div>
          <div
            className={`mt-2 text-2xl font-display font-semibold font-mono tabular-nums ${
              workload.balanceScorePct >= 75
                ? 'text-emerald-700 dark:text-emerald-400'
                : workload.balanceScorePct >= 55
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-red-700 dark:text-red-400'
            }`}
          >
            {workload.balanceScorePct}%
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">100% = equal distribution across agents</div>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Weekly Capacity Baseline</div>
          <div className="mt-2 flex items-center gap-3">
            <input
              type="range"
              min={4}
              max={35}
              value={weeklyTarget}
              onChange={(e) => setWeeklyTarget(Number(e.target.value))}
              aria-label="Weekly ticket capacity target per agent"
              className="w-full accent-sky-700 dark:accent-sky-500 cursor-pointer"
            />
            <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget}/wk
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">Adjust minimum per-agent weekly capacity</div>
        </div>
      </div>

      {/* Rebalancing Advisory */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-sky-800 dark:text-sky-400 mr-2">Allocation Insight:</span>
          <span className="text-sm text-slate-700 dark:text-slate-200">{workload.rebalanceNote}</span>
        </div>
        {activeAgent && (
          <button
            type="button"
            onClick={() => onJumpToExplorerAgent(activeAgent)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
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
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Weekly Work Distribution Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={activeWeekKey}
                onChange={(e) => selectWeekAndEnsureVisible(e.target.value)}
                aria-label="Select week"
                className="text-xs font-medium bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-100"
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
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {activeWeekKey !== defaultCurrentWeekKey && defaultCurrentWeekKey && (
                <button
                  type="button"
                  onClick={() => selectWeekAndEnsureVisible(defaultCurrentWeekKey)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/60 whitespace-nowrap shrink-0 cursor-pointer"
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
        <div className="xl:col-span-7 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                {activeWeekObj?.label || activeWeekKey} Agent Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Resolved within SLA vs Breached vs Active Backlog (click row to inspect tickets)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-emerald-600 rounded-xs inline-block" />
                In SLA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-red-600 rounded-xs inline-block" />
                Breached
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-amber-500 rounded-xs inline-block" />
                Open
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 font-medium">Agent</th>
                  <th className="py-2 font-medium w-44">Weekly Mix</th>
                  <th className="py-2 text-right font-medium">Assigned</th>
                  <th className="py-2 text-right font-medium">Effort Pts</th>
                  <th className="py-2 text-right font-medium">Med Res</th>
                  <th className="py-2 text-right font-medium">Capacity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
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
                          ? 'bg-sky-50/70 dark:bg-sky-950/50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{profile.agent}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{profile.group}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden flex">
                          {total > 0 && (
                            <>
                              <div
                                style={{width: `${(inSla / maxScale) * 100}%`}}
                                className="h-full bg-emerald-600"
                                title={`In SLA: ${inSla}`}
                              />
                              <div
                                style={{width: `${(breached / maxScale) * 100}%`}}
                                className="h-full bg-red-600"
                                title={`Breached: ${breached}`}
                              />
                              <div
                                style={{width: `${(open / maxScale) * 100}%`}}
                                className="h-full bg-amber-500"
                                title={`Open: ${open}`}
                              />
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {total}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {cell?.weightedEffort.toFixed(1) ?? '0.0'}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {total > 0 ? formatHours(cell?.medianResolutionHours ?? 0) : '—'}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-medium ${
                          (cell?.utilizationPct ?? 0) >= 120
                            ? 'text-red-700 dark:text-red-400'
                            : (cell?.utilizationPct ?? 0) >= 95
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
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
        <div className="xl:col-span-5 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {activeWeekObj?.label} · {selectedAgentProfile?.group}
            </div>
            <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {activeAgent} — {selectedAgentCell?.totalAssigned ?? 0} Assigned Tickets
            </h3>
            {selectedAgentCell && selectedAgentCell.totalAssigned > 0 && (
              <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {selectedAgentCell.resolvedInSla} in SLA · {selectedAgentCell.resolvedBreached} breached ·{' '}
                {selectedAgentCell.stillOpen} open
              </div>
            )}
          </div>

          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80 max-h-80 overflow-y-auto">
            {selectedAgentCell && selectedAgentCell.tickets.length > 0 ? (
              selectedAgentCell.tickets.map((t) => {
                const ticketUrl = buildFreshserviceTicketUrl(t.id, freshserviceDomain);
                return (
                <div
                  key={t.id}
                  onClick={() => onInspectTicket(t)}
                  className="py-2.5 px-2 -mx-2 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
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
                        className="inline-flex items-center gap-1 font-mono tabular-nums font-medium text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 hover:underline"
                      >
                        <span>#{t.id}</span>
                        <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        #{t.id}
                      </span>
                    )}
                    <span
                      className={`font-medium ${
                        t.slaBreached
                          ? 'text-red-700 dark:text-red-400'
                          : t.status === 'Open' || t.status === 'Pending'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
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
                    className="w-full text-left text-sm font-medium text-slate-900 dark:text-slate-100 truncate mt-0.5 cursor-pointer hover:text-sky-700 dark:hover:text-sky-300"
                  >
                    {t.subject}
                  </button>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 font-mono tabular-nums">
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
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No tickets assigned to {activeAgent} during {activeWeekObj?.label || activeWeekKey}.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
