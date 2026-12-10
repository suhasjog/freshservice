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
      return <AlertTriangle className="w-4 h-4 text-md-error shrink-0 mt-0.5" />;
    }
    if (ins.kind === 'department_sla') {
      return <ShieldAlert className="w-4 h-4 text-md-warning shrink-0 mt-0.5" />;
    }
    return <TrendingUp className="w-4 h-4 text-md-primary shrink-0 mt-0.5" />;
  };

  const getSeverityTone = (severity: TopInsightAnnotation['severity']) => {
    if (severity === 'critical') return 'text-md-error';
    if (severity === 'warning') return 'text-md-warning';
    if (severity === 'positive') return 'text-md-tertiary';
    return 'text-md-primary';
  };

  return (
    <section
      aria-label="Top Insights and Trend Annotations"
      className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-md-outline-variant/50">
        <div>
          <h2 className="text-base font-display font-semibold text-md-on-surface">
            Top Insights &amp; Trend Annotations
          </h2>
          <p className="text-xs text-md-on-surface-variant mt-0.5">
            Automated group anomaly alerts, volume shifts, and SLA trend callouts across {granularity} intervals
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-md-on-surface-variant">
          {insights.length} key {insights.length === 1 ? 'annotation' : 'annotations'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {insights.map((ins) => {
          const isPeriodFocused = ins.periodKey !== undefined && ins.periodKey === selectedPeriodKey;
          const surfaceTint =
            ins.severity === 'critical'
              ? 'bg-md-error-container/40 border-md-error/30'
              : ins.severity === 'warning'
                ? 'bg-md-warning-container/40 border-md-warning/30'
                : 'bg-md-surface-low border-md-outline-variant/50';

          return (
            <div
              key={ins.id}
              className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${surfaceTint}`}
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
                        <span aria-hidden="true" className="text-md-outline">
                          ·
                        </span>
                        <span className="text-md-on-surface-variant">{ins.periodLabel}</span>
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

                <h3 className="text-sm font-semibold text-md-on-surface leading-snug">
                  {ins.title}
                </h3>
                <p className="text-xs text-md-on-surface-variant leading-relaxed">
                  {ins.annotation}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-md-outline-variant/50 text-xs">
                {ins.periodKey ? (
                  <button
                    type="button"
                    onClick={() => onSelectPeriodKey(ins.periodKey!)}
                    className={`inline-flex items-center gap-1 font-medium cursor-pointer transition-colors ${
                      isPeriodFocused
                        ? 'text-md-error'
                        : 'text-md-on-surface-variant hover:text-md-primary'
                    }`}
                  >
                    <LineChart className="w-3.5 h-3.5" />
                    <span>{isPeriodFocused ? 'Focused on chart' : 'Highlight on chart'}</span>
                  </button>
                ) : (
                  <span className="text-md-outline">Cross-period pattern</span>
                )}

                <button
                  type="button"
                  onClick={() => onInspectTickets(ins.filterPatch)}
                  className="inline-flex items-center gap-1 font-medium text-md-primary hover:underline transition-colors cursor-pointer"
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
