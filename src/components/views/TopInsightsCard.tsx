import React from 'react';
import {AlertTriangle, ArrowRight, LineChart, ShieldAlert, TrendingUp} from 'lucide-react';
import type {Granularity, TopInsightAnnotation} from '../../types/ticket';

interface TopInsightsCardProps {
  insights: TopInsightAnnotation[];
  granularity: Granularity;
  selectedPeriodKey: string | null;
  onSelectPeriodKey: (key: string) => void;
  onInspectTickets: (filterPatch: TopInsightAnnotation['filterPatch']) => void;
}

export const TopInsightsCard: React.FC<TopInsightsCardProps> = ({
  insights,
  granularity,
  selectedPeriodKey,
  onSelectPeriodKey,
  onInspectTickets,
}) => {
  if (insights.length === 0) return null;

  const getIcon = (ins: TopInsightAnnotation) => {
    if (ins.kind === 'department_spike' || ins.severity === 'critical') {
      return <AlertTriangle className="w-4 h-4 text-[#B91C1C] dark:text-red-400 shrink-0 mt-0.5" />;
    }
    if (ins.kind === 'department_sla') {
      return <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />;
    }
    return <TrendingUp className="w-4 h-4 text-[#0B2545] dark:text-sky-400 shrink-0 mt-0.5" />;
  };

  const getSeverityTone = (severity: TopInsightAnnotation['severity']) => {
    if (severity === 'critical') return 'text-[#B91C1C] dark:text-red-400';
    if (severity === 'warning') return 'text-amber-700 dark:text-amber-400';
    if (severity === 'positive') return 'text-emerald-700 dark:text-emerald-400';
    return 'text-[#0B2545] dark:text-sky-400';
  };

  return (
    <section
      aria-label="Top Insights and Trend Annotations"
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Top Insights &amp; Trend Annotations
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Automated department anomaly alerts, volume shifts, and SLA trend callouts across {granularity} intervals
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {insights.length} key {insights.length === 1 ? 'annotation' : 'annotations'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {insights.map((ins) => {
          const isPeriodFocused = ins.periodKey !== undefined && ins.periodKey === selectedPeriodKey;
          const surfaceTint =
            ins.severity === 'critical'
              ? 'bg-red-50/45 dark:bg-red-950/30 border-red-200/90 dark:border-red-900/60'
              : ins.severity === 'warning'
                ? 'bg-amber-50/35 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-900/55'
                : 'bg-slate-50/75 dark:bg-slate-800/55 border-slate-200 dark:border-slate-700/80';

          return (
            <div
              key={ins.id}
              className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${surfaceTint}`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="inline-flex items-center gap-1.5">
                    {getIcon(ins)}
                    <span className={`font-semibold ${getSeverityTone(ins.severity)}`}>
                      {ins.categoryLabel}
                    </span>
                    {ins.periodLabel && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{ins.periodLabel}</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`font-mono tabular-nums font-semibold ${getSeverityTone(
                      ins.severity
                    )}`}
                  >
                    {ins.metricLabel}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {ins.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {ins.annotation}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-xs">
                {ins.periodKey ? (
                  <button
                    type="button"
                    onClick={() => onSelectPeriodKey(ins.periodKey!)}
                    className={`inline-flex items-center gap-1 font-medium cursor-pointer transition-colors ${
                      isPeriodFocused
                        ? 'text-[#B91C1C] dark:text-red-400'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0B2545] dark:hover:text-sky-400'
                    }`}
                  >
                    <LineChart className="w-3.5 h-3.5" />
                    <span>{isPeriodFocused ? 'Focused on chart' : 'Highlight on chart'}</span>
                  </button>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">Cross-period pattern</span>
                )}

                <button
                  type="button"
                  onClick={() => onInspectTickets(ins.filterPatch)}
                  className="inline-flex items-center gap-1 font-medium text-[#0B2545] dark:text-sky-400 hover:text-[#B91C1C] dark:hover:text-red-400 transition-colors cursor-pointer"
                >
                  Inspect tickets
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
