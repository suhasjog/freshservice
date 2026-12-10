import React from 'react';
import type {AgentProfile} from '../../types/ticket';

interface AgentWorkloadHeatmapProps {
  agents: AgentProfile[];
  weekHeaders: Array<{key: string; label: string; startDate: string; endDate: string}>;
  visibleWeeks?: Array<{key: string; label: string; startDate: string; endDate: string}>;
  selectedWeekKey: string;
  selectedAgent: string | null;
  onSelectCell: (agent: string, weekKey: string) => void;
}

export const AgentWorkloadHeatmap: React.FC<AgentWorkloadHeatmapProps> = ({
  agents,
  weekHeaders,
  visibleWeeks: visibleWeeksProp,
  selectedWeekKey,
  selectedAgent,
  onSelectCell,
}) => {
  const visibleWeeks = visibleWeeksProp ?? weekHeaders.slice(-12);

  const cellStyle = (utilizationPct: number, count: number) => {
    if (count === 0)
      return 'bg-md-surface-low text-md-on-surface-variant/60 border-md-outline-variant/50';
    if (utilizationPct >= 120)
      return 'bg-md-error-container text-md-on-error-container border-md-error/50 font-semibold';
    if (utilizationPct >= 95)
      return 'bg-md-warning-container text-md-on-warning-container border-md-warning/50 font-semibold';
    if (utilizationPct >= 65)
      return 'bg-md-secondary-container text-md-on-secondary-container border-md-primary/40';
    return 'bg-md-surface-container text-md-on-surface border-md-outline-variant';
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-md-outline-variant/70 text-xs text-md-on-surface-variant font-medium">
            <th className="py-2.5 pr-4 whitespace-nowrap">Agent & Group</th>
            {visibleWeeks.map((w) => {
              const isSelectedWeek = w.key === selectedWeekKey;
              return (
                <th
                  key={w.key}
                  className={`py-2.5 px-1.5 text-center font-mono tabular-nums whitespace-nowrap ${
                    isSelectedWeek
                      ? 'text-md-primary font-semibold bg-md-secondary-container/40'
                      : ''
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
        <tbody className="divide-y divide-md-outline-variant/40 text-sm">
          {agents.map((agent) => (
            <tr key={agent.agent} className="hover:bg-md-surface-low transition-colors">
              <td className="py-2.5 pr-4 whitespace-nowrap">
                <div className="font-medium text-md-on-surface">{agent.agent}</div>
                <div className="text-xs text-md-on-surface-variant">{agent.group}</div>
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
                    className={`p-1 text-center ${isWeekCol ? 'bg-md-secondary-container/25' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCell(agent.agent, w.key)}
                      title={`${agent.agent} · ${w.label}: ${count} tickets (${util}% capacity)`}
                      className={`w-full min-w-[44px] h-9 rounded-xl border text-xs font-mono tabular-nums transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-md-primary ${cellStyle(
                        util,
                        count
                      )} ${
                        isSelected
                          ? 'ring-2 ring-md-primary ring-offset-1 ring-offset-md-surface-lowest'
                          : 'hover:brightness-95 dark:hover:brightness-110'
                      }`}
                    >
                      {count}
                    </button>
                  </td>
                );
              })}
              <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-md-on-surface-variant whitespace-nowrap">
                {agent.avgWeeklyTickets.toFixed(1)}
              </td>
              <td
                className={`py-2.5 pl-4 text-right font-mono tabular-nums whitespace-nowrap ${
                  agent.overallSlaPct < 88 ? 'text-md-error font-semibold' : 'text-md-on-surface'
                }`}
              >
                {agent.overallSlaPct.toFixed(1)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-md-on-surface-variant">
        <div className="flex flex-wrap items-center gap-4">
          <span>Weekly Load vs Target:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-surface-container border border-md-outline-variant inline-block" />
            &lt;65% Underutilized
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-secondary-container border border-md-primary/40 inline-block" />
            65–94% Optimal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-warning-container border border-md-warning/40 inline-block" />
            95–119% High
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-error-container border border-md-error/40 inline-block" />
            120%+ Overloaded
          </span>
        </div>
        <span>Click any agent-week cell to inspect assigned tickets</span>
      </div>
    </div>
  );
};
