import React, {useMemo, useState} from 'react';
import type {PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildTicketAgingHeatmap,
  formatHours,
  type TicketAgingBucketKey,
} from '../../utils/analytics';

interface TicketAgingHeatmapProps {
  tickets: TicketRecord[];
  focusedBucket?: PeriodBucket | null;
  activeScopeLabel: string;
  onDrillToExplorer: (filters: {
    group?: string;
    periodKey?: string;
    statusGroup?: 'all' | 'active' | 'closed';
    agingBucket?:
      | 'all'
      | '0_24h'
      | '24_48h'
      | '48h_7d'
      | 'over_48h'
      | 'over_7d'
      | 'breached_open';
  }) => void;
}

const AGE_COLUMNS: Array<{
  key: TicketAgingBucketKey;
  label: string;
  sublabel: string;
}> = [
  {key: '0_24h', label: '0–24h', sublabel: 'Fresh'},
  {key: '24_48h', label: '24–48h', sublabel: 'Watch'},
  {key: '48h_7d', label: '48h–7d', sublabel: 'Aging'},
  {key: 'over_7d', label: '>7d', sublabel: 'Critical'},
];

function getHeatCellClass(
  bucketKey: TicketAgingBucketKey,
  count: number,
  maxCellCount: number
): string {
  if (count === 0) {
    return 'bg-md-surface-low text-md-on-surface-variant/60 border-md-outline-variant/50';
  }
  const ratio = count / Math.max(1, maxCellCount);

  if (bucketKey === 'over_7d') {
    if (ratio >= 0.65) {
      return 'bg-md-error-container text-md-on-error-container border-md-error/60 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-md-error-container/80 text-md-on-error-container border-md-error/40 font-semibold';
    }
    return 'bg-md-error-container/50 text-md-error border-md-error/25';
  }

  if (bucketKey === '48h_7d') {
    if (ratio >= 0.65) {
      return 'bg-md-warning-container text-md-on-warning-container border-md-warning/60 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-md-warning-container/80 text-md-on-warning-container border-md-warning/40 font-semibold';
    }
    return 'bg-md-warning-container/50 text-md-warning border-md-warning/25';
  }

  if (bucketKey === '24_48h') {
    if (ratio >= 0.65) {
      return 'bg-md-accent-container text-md-on-accent-container border-md-accent/60 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-md-accent-container/80 text-md-on-accent-container border-md-accent/40';
    }
    return 'bg-md-accent-container/50 text-md-accent border-md-accent/25';
  }

  // 0_24h
  if (ratio >= 0.65) {
    return 'bg-md-secondary-container text-md-on-secondary-container border-md-primary/50 font-semibold';
  }
  if (ratio >= 0.3) {
    return 'bg-md-secondary-container/80 text-md-on-secondary-container border-md-primary/35';
  }
  return 'bg-md-primary-container/55 text-md-primary border-md-primary/25';
}

export const TicketAgingHeatmap: React.FC<TicketAgingHeatmapProps> = ({
  tickets,
  focusedBucket = null,
  activeScopeLabel,
  onDrillToExplorer,
}) => {
  const [queueScope, setQueueScope] = useState<'all_open' | 'focused_period'>('all_open');

  const sourceTickets =
    queueScope === 'focused_period' && focusedBucket ? focusedBucket.tickets : tickets;
  const drillPeriodKey =
    queueScope === 'focused_period' && focusedBucket ? focusedBucket.key : undefined;

  const heatmap = useMemo(() => buildTicketAgingHeatmap(sourceTickets), [sourceTickets]);

  const topBottleneck = useMemo(
    () => heatmap.rows.find((r) => r.over48hCount > 0) ?? heatmap.rows[0] ?? null,
    [heatmap.rows]
  );

  return (
    <section
      aria-label="Ticket Aging Heatmap"
      className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-semibold text-md-on-surface">
            Ticket Aging Heatmap
          </h2>
          <p className="text-xs text-md-on-surface-variant mt-0.5">
            Open &amp; pending queue categorized by age across{' '}
            {activeScopeLabel === 'All Tickets' ? 'all groups' : activeScopeLabel} · Click any cell
            to inspect bottlenecks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {focusedBucket && (
            <div
              role="group"
              aria-label="Aging heatmap ticket scope"
              className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full"
            >
              <button
                type="button"
                onClick={() => setQueueScope('all_open')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queueScope === 'all_open'
                    ? 'bg-md-secondary-container text-md-on-secondary-container'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                All Open Backlog
              </button>
              <button
                type="button"
                onClick={() => setQueueScope('focused_period')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queueScope === 'focused_period'
                    ? 'bg-md-secondary-container text-md-on-secondary-container'
                    : 'text-md-on-surface-variant hover:text-md-on-surface'
                }`}
              >
                {focusedBucket.label} Only
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact Bottleneck Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-3 border-y border-md-outline-variant/60">
        <div>
          <div className="text-xs text-md-on-surface-variant">Open Backlog</div>
          <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-md-on-surface">
            {heatmap.totalOpen}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-md-outline-variant/60">
          <div className="text-xs text-md-on-surface-variant">Aging &gt; 48h</div>
          <div
            className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
              heatmap.totalOver48h > 0 ? 'text-md-warning' : 'text-md-tertiary'
            }`}
          >
            {heatmap.totalOver48h}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-md-outline-variant/60">
          <div className="text-xs text-md-on-surface-variant">Critical &gt; 7 Days</div>
          <div
            className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
              heatmap.columnTotals.over_7d > 0 ? 'text-md-error' : 'text-md-tertiary'
            }`}
          >
            {heatmap.columnTotals.over_7d}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-md-outline-variant/60">
          <div className="text-xs text-md-on-surface-variant">Primary Bottleneck</div>
          {topBottleneck ? (
            <button
              type="button"
              onClick={() =>
                onDrillToExplorer({
                  group: topBottleneck.group,
                  periodKey: drillPeriodKey,
                  agingBucket: topBottleneck.over48hCount > 0 ? 'over_48h' : 'all',
                  statusGroup: 'active',
                })
              }
              className="mt-0.5 text-sm font-semibold text-md-primary hover:underline truncate block max-w-full text-left cursor-pointer"
            >
              {topBottleneck.group}{' '}
              <span className="font-mono tabular-nums text-xs text-md-on-surface-variant">
                ({topBottleneck.over48hCount} &gt;48h)
              </span>
            </button>
          ) : (
            <div className="mt-0.5 text-sm font-medium text-md-tertiary">
              No open backlog
            </div>
          )}
        </div>
      </div>

      {heatmap.rows.length === 0 ? (
        <div className="py-10 text-center text-xs text-md-on-surface-variant border border-dashed border-md-outline-variant rounded-2xl">
          No open or pending tickets exist in this filter scope.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-md-outline-variant/70 text-xs text-md-on-surface-variant">
                <th className="py-2.5 pr-4 font-medium whitespace-nowrap">Group</th>
                {AGE_COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    className="py-2.5 px-1.5 text-center font-medium whitespace-nowrap"
                  >
                    <div className="font-mono tabular-nums text-md-on-surface">
                      {col.label}
                    </div>
                    <div className="text-[11px] font-normal text-md-on-surface-variant">
                      {col.sublabel}
                    </div>
                  </th>
                ))}
                <th className="py-2.5 pl-4 text-right font-medium whitespace-nowrap">Open Total</th>
                <th className="py-2.5 pl-4 text-right font-medium whitespace-nowrap">Avg Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-outline-variant/40 text-sm">
              {heatmap.rows.map((row) => (
                <tr
                  key={row.group}
                  className="hover:bg-md-surface-low transition-colors"
                >
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onDrillToExplorer({
                          group: row.group,
                          periodKey: drillPeriodKey,
                          statusGroup: 'active',
                        })
                      }
                      className="text-left group cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-md-on-surface group-hover:text-md-primary">
                        {row.group}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-md-on-surface-variant">
                        {row.breachedOpen > 0
                          ? `${row.breachedOpen} SLA breached`
                          : 'No SLA breaches'}
                      </div>
                    </button>
                  </td>
                  {AGE_COLUMNS.map((col) => {
                    const cell = row.buckets[col.key];
                    return (
                      <td key={col.key} className="p-1.5 text-center">
                        <button
                          type="button"
                          disabled={cell.count === 0}
                          onClick={() =>
                            onDrillToExplorer({
                              group: row.group,
                              periodKey: drillPeriodKey,
                              agingBucket: col.key,
                              statusGroup: 'active',
                            })
                          }
                          title={`${row.group} · ${col.label}: ${cell.count} open (${cell.breachedCount} breached, ${cell.urgentHighCount} Urgent/High)`}
                          className={`w-full min-w-[68px] h-10 rounded-xl border text-xs font-mono tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-md-primary ${
                            cell.count > 0
                              ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110'
                              : 'cursor-default'
                          } ${getHeatCellClass(col.key, cell.count, heatmap.maxCellCount)}`}
                        >
                          <span>{cell.count}</span>
                          {cell.breachedCount > 0 && (
                            <span className="ml-1 text-[10px] opacity-80">
                              ({cell.breachedCount}!)
                            </span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td className="py-2.5 pl-4 text-right text-xs font-mono tabular-nums font-semibold text-md-on-surface whitespace-nowrap">
                    {row.totalOpen}
                  </td>
                  <td className="py-2.5 pl-4 text-right text-xs font-mono tabular-nums text-md-on-surface-variant whitespace-nowrap">
                    {row.avgAgeHours >= 48
                      ? `${(row.avgAgeHours / 24).toFixed(1)}d`
                      : formatHours(row.avgAgeHours)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-md-outline-variant text-xs font-semibold text-md-on-surface">
                <td className="py-2.5 pr-4">All Selected Groups</td>
                {AGE_COLUMNS.map((col) => (
                  <td
                    key={col.key}
                    className="py-2.5 px-1.5 text-center font-mono tabular-nums"
                  >
                    {heatmap.columnTotals[col.key]}
                  </td>
                ))}
                <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                  {heatmap.totalOpen}
                </td>
                <td className="py-2.5 pl-4 text-right text-md-on-surface-variant font-mono">
                  —
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="pt-2.5 border-t border-md-outline-variant/60 flex flex-wrap items-center justify-between gap-3 text-xs text-md-on-surface-variant">
        <div className="flex flex-wrap items-center gap-4">
          <span>Queue Age Intensity:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-secondary-container border border-md-primary/40 inline-block" />
            0–24h Fresh
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-accent-container border border-md-accent/40 inline-block" />
            24–48h Watch
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-warning-container border border-md-warning/40 inline-block" />
            48h–7d Aging
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-md-error-container border border-md-error/40 inline-block" />
            &gt;7d Bottleneck
          </span>
        </div>
        <span>(!) = SLA breached count · Click any cell to inspect tickets</span>
      </div>
    </section>
  );
};
