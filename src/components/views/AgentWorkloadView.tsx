import React, {useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, ArrowRight} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {buildAgentWorkloadMatrix, formatHours} from '../../utils/analytics';
import {AgentWorkloadHeatmap} from '../charts/AgentWorkloadHeatmap';

interface AgentWorkloadViewProps {
  tickets: TicketRecord[];
  onInspectTicket: (ticket: TicketRecord) => void;
  onJumpToExplorerAgent: (agent: string) => void;
}

export const AgentWorkloadView: React.FC<AgentWorkloadViewProps> = ({
  tickets,
  onInspectTicket,
  onJumpToExplorerAgent,
}) => {
  const [weeklyTarget, setWeeklyTarget] = useState<number>(6);
  const workload = useMemo(
    () => buildAgentWorkloadMatrix(tickets, weeklyTarget),
    [tickets, weeklyTarget]
  );

  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(() => {
    const headers = workload.weekHeaders;
    return headers[headers.length - 1]?.key || '';
  });

  // Keep selectedWeekKey valid if dataset changes
  const activeWeekKey = useMemo(() => {
    if (workload.weekHeaders.some((w) => w.key === selectedWeekKey)) {
      return selectedWeekKey;
    }
    return workload.weekHeaders[workload.weekHeaders.length - 1]?.key || '';
  }, [workload.weekHeaders, selectedWeekKey]);

  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const activeAgent = useMemo(() => {
    if (selectedAgent && workload.agents.some((a) => a.agent === selectedAgent)) {
      return selectedAgent;
    }
    return workload.agents[0]?.agent || null;
  }, [workload.agents, selectedAgent]);

  const activeWeekIdx = workload.weekHeaders.findIndex((w) => w.key === activeWeekKey);
  const activeWeekObj = activeWeekIdx >= 0 ? workload.weekHeaders[activeWeekIdx] : null;

  const weekRows = useMemo(() => {
    return workload.agents
      .map((a) => ({
        profile: a,
        cell: a.weeks[activeWeekKey],
      }))
      .sort((a, b) => (b.cell?.totalAssigned ?? 0) - (a.cell?.totalAssigned ?? 0));
  }, [workload.agents, activeWeekKey]);

  const totalWeekTickets = weekRows.reduce((sum, r) => sum + (r.cell?.totalAssigned ?? 0), 0);
  const selectedAgentProfile = workload.agents.find((a) => a.agent === activeAgent);
  const selectedAgentCell = selectedAgentProfile?.weeks[activeWeekKey];

  const handleSelectCell = (agentName: string, weekKey: string) => {
    setSelectedAgent(agentName);
    setSelectedWeekKey(weekKey);
  };

  return (
    <div className="space-y-6">
      {/* Top Workload Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Active Roster</div>
          <div className="mt-2 text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
            {workload.agents.length} agents
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Target baseline: {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget} tickets / wk
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Selected Week Volume</div>
          <div className="mt-2 text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
            {totalWeekTickets} tickets
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {activeWeekObj ? `${activeWeekObj.label} (${activeWeekObj.startDate})` : 'No week selected'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Workload Balance Score</div>
          <div
            className={`mt-2 text-2xl font-display font-semibold font-mono tabular-nums ${
              workload.balanceScorePct >= 75
                ? 'text-emerald-700'
                : workload.balanceScorePct >= 55
                  ? 'text-amber-700'
                  : 'text-red-700'
            }`}
          >
            {workload.balanceScorePct}%
          </div>
          <div className="mt-2 text-xs text-slate-500">100% = equal distribution across agents</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Weekly Capacity Baseline</div>
          <div className="mt-2 flex items-center gap-3">
            <input
              type="range"
              min={4}
              max={35}
              value={weeklyTarget}
              onChange={(e) => setWeeklyTarget(Number(e.target.value))}
              aria-label="Weekly ticket capacity target per agent"
              className="w-full accent-sky-700 cursor-pointer"
            />
            <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
              {workload.agents[0]?.weeklyCapacityTarget ?? weeklyTarget}/wk
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">Adjust minimum per-agent weekly capacity</div>
        </div>
      </div>

      {/* Rebalancing Advisory */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-sky-800 mr-2">Allocation Insight:</span>
          <span className="text-sm text-slate-700">{workload.rebalanceNote}</span>
        </div>
        {activeAgent && (
          <button
            type="button"
            onClick={() => onJumpToExplorerAgent(activeAgent)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            View all {activeAgent} tickets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Weekly Agent Heatmap Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              Weekly Work Distribution Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ticket assignments across agents over the last 10 ISO weeks
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activeWeekIdx <= 0}
              onClick={() =>
                activeWeekIdx > 0 && setSelectedWeekKey(workload.weekHeaders[activeWeekIdx - 1].key)
              }
              aria-label="Previous week"
              className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              value={activeWeekKey}
              onChange={(e) => setSelectedWeekKey(e.target.value)}
              aria-label="Select week"
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-slate-800"
            >
              {workload.weekHeaders.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label} · {w.startDate}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={activeWeekIdx < 0 || activeWeekIdx >= workload.weekHeaders.length - 1}
              onClick={() =>
                activeWeekIdx < workload.weekHeaders.length - 1 &&
                setSelectedWeekKey(workload.weekHeaders[activeWeekIdx + 1].key)
              }
              aria-label="Next week"
              className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <AgentWorkloadHeatmap
          agents={workload.agents}
          weekHeaders={workload.weekHeaders}
          selectedWeekKey={activeWeekKey}
          selectedAgent={activeAgent}
          onSelectCell={handleSelectCell}
        />
      </div>

      {/* Selected Week Stacked Distribution + Agent-Week Ticket Drilldown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900">
                {activeWeekObj?.label || activeWeekKey} Agent Breakdown
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Resolved within SLA vs Breached vs Active Backlog (click row to inspect tickets)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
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
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Agent</th>
                  <th className="py-2 font-medium w-44">Weekly Mix</th>
                  <th className="py-2 text-right font-medium">Assigned</th>
                  <th className="py-2 text-right font-medium">Effort Pts</th>
                  <th className="py-2 text-right font-medium">Med Res</th>
                  <th className="py-2 text-right font-medium">Capacity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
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
                        isSelected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">{profile.agent}</div>
                        <div className="text-[11px] text-slate-500">{profile.group}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="w-full h-3 bg-slate-100 rounded-sm overflow-hidden flex">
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
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {total}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {cell?.weightedEffort.toFixed(1) ?? '0.0'}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {total > 0 ? formatHours(cell?.medianResolutionHours ?? 0) : '—'}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-medium ${
                          (cell?.utilizationPct ?? 0) >= 120
                            ? 'text-red-700'
                            : (cell?.utilizationPct ?? 0) >= 95
                              ? 'text-amber-700'
                              : 'text-slate-700'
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
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="pb-3 border-b border-slate-200">
            <div className="text-xs text-slate-500">
              {activeWeekObj?.label} · {selectedAgentProfile?.group}
            </div>
            <h3 className="text-sm font-display font-semibold text-slate-900 mt-0.5">
              {activeAgent} — {selectedAgentCell?.totalAssigned ?? 0} Assigned Tickets
            </h3>
            {selectedAgentCell && selectedAgentCell.totalAssigned > 0 && (
              <div className="mt-1.5 text-xs text-slate-600 font-mono tabular-nums">
                {selectedAgentCell.resolvedInSla} in SLA · {selectedAgentCell.resolvedBreached} breached ·{' '}
                {selectedAgentCell.stillOpen} open
              </div>
            )}
          </div>

          <div className="mt-3 divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {selectedAgentCell && selectedAgentCell.tickets.length > 0 ? (
              selectedAgentCell.tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onInspectTicket(t)}
                  className="w-full text-left py-2.5 px-2 -mx-2 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-500">#{t.id}</span>
                    <span
                      className={`font-medium ${
                        t.slaBreached
                          ? 'text-red-700'
                          : t.status === 'Open' || t.status === 'Pending'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {t.slaBreached ? 'SLA Breached' : t.status}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 truncate mt-0.5">
                    {t.subject}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 flex items-center gap-2 font-mono tabular-nums">
                    <span className="font-sans">{t.priority}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{t.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.resolutionHours !== null ? formatHours(t.resolutionHours) : 'In progress'}
                    </span>
                  </div>
                </button>
              ))
            ) : (
              <div className="py-10 text-center text-xs text-slate-500">
                No tickets assigned to {activeAgent} during {activeWeekObj?.label || activeWeekKey}.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
