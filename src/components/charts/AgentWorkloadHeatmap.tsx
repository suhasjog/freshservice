import React from 'react';
import type {AgentProfile} from '../../types/ticket';

interface AgentWorkloadHeatmapProps {
  agents: AgentProfile[];
  weekHeaders: Array<{key: string; label: string; startDate: string; endDate: string}>;
  selectedWeekKey: string;
  selectedAgent: string | null;
  onSelectCell: (agent: string, weekKey: string) => void;
}

export const AgentWorkloadHeatmap: React.FC<AgentWorkloadHeatmapProps> = ({
  agents,
  weekHeaders,
  selectedWeekKey,
  selectedAgent,
  onSelectCell,
}) => {
  // Display up to last 10 weeks horizontally for clean 1440px fit
  const visibleWeeks = weekHeaders.slice(-10);

  const cellStyle = (utilizationPct: number, count: number) => {
    if (count === 0) return 'bg-slate-50 text-slate-400 border-slate-200';
    if (utilizationPct >= 120) return 'bg-red-100 text-red-900 border-red-200 font-semibold';
    if (utilizationPct >= 95) return 'bg-amber-100 text-amber-900 border-amber-200 font-semibold';
    if (utilizationPct >= 65) return 'bg-sky-100 text-sky-900 border-sky-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
            <th className="py-2.5 pr-4 whitespace-nowrap">Agent & Support Group</th>
            {visibleWeeks.map((w) => {
              const isSelectedWeek = w.key === selectedWeekKey;
              return (
                <th
                  key={w.key}
                  className={`py-2.5 px-1.5 text-center font-mono tabular-nums whitespace-nowrap ${
                    isSelectedWeek ? 'text-sky-800 font-semibold bg-sky-50/70' : ''
                  }`}
                >
                  {w.key.slice(5)}
                </th>
              );
            })}
            <th className="py-2.5 pl-4 text-right whitespace-nowrap">Avg / Wk</th>
            <th className="py-2.5 pl-4 text-right whitespace-nowrap">SLA %</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm">
          {agents.map((agent) => (
            <tr key={agent.agent} className="hover:bg-slate-50/70 transition-colors">
              <td className="py-2.5 pr-4 whitespace-nowrap">
                <div className="font-medium text-slate-900">{agent.agent}</div>
                <div className="text-xs text-slate-500">{agent.group}</div>
              </td>
              {visibleWeeks.map((w) => {
                const cell = agent.weeks[w.key];
                const count = cell?.totalAssigned ?? 0;
                const util = cell?.utilizationPct ?? 0;
                const isSelected = w.key === selectedWeekKey && agent.agent === selectedAgent;
                const isWeekCol = w.key === selectedWeekKey;

                return (
                  <td
                    key={w.key}
                    className={`p-1 text-center ${isWeekCol ? 'bg-sky-50/50' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCell(agent.agent, w.key)}
                      title={`${agent.agent} · ${w.label}: ${count} tickets (${util}% capacity)`}
                      className={`w-full min-w-[44px] h-9 rounded-md border text-xs font-mono tabular-nums transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-600 ${cellStyle(
                        util,
                        count
                      )} ${isSelected ? 'ring-2 ring-sky-700 ring-offset-1' : 'hover:brightness-95'}`}
                    >
                      {count}
                    </button>
                  </td>
                );
              })}
              <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                {agent.avgWeeklyTickets.toFixed(1)}
              </td>
              <td
                className={`py-2.5 pl-4 text-right font-mono tabular-nums whitespace-nowrap ${
                  agent.overallSlaPct < 88 ? 'text-red-700 font-semibold' : 'text-slate-800'
                }`}
              >
                {agent.overallSlaPct.toFixed(1)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-4">
          <span>Weekly Load vs Target:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-slate-100 border border-slate-200 inline-block" />
            &lt;65% Underutilized
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-sky-100 border border-sky-200 inline-block" />
            65–94% Optimal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-amber-100 border border-amber-200 inline-block" />
            95–119% High
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-red-100 border border-red-200 inline-block" />
            120%+ Overloaded
          </span>
        </div>
        <span>Click any agent-week cell to inspect assigned tickets</span>
      </div>
    </div>
  );
};
