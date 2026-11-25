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
    return 'bg-slate-50/80 dark:bg-slate-800/35 text-slate-400 dark:text-slate-500 border-slate-200/80 dark:border-slate-800';
  }
  const ratio = count / Math.max(1, maxCellCount);

  if (bucketKey === 'over_7d') {
    if (ratio >= 0.65) {
      return 'bg-red-200/90 dark:bg-red-900/80 text-red-950 dark:text-red-100 border-red-300 dark:border-red-700 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-red-100 dark:bg-red-950/75 text-red-900 dark:text-red-200 border-red-200 dark:border-red-800 font-semibold';
    }
    return 'bg-red-50 dark:bg-red-950/45 text-red-800 dark:text-red-300 border-red-200/80 dark:border-red-900/70';
  }

  if (bucketKey === '48h_7d') {
    if (ratio >= 0.65) {
      return 'bg-amber-200/90 dark:bg-amber-900/75 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800 font-semibold';
    }
    return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/70';
  }

  if (bucketKey === '24_48h') {
    if (ratio >= 0.65) {
      return 'bg-indigo-200/85 dark:bg-indigo-900/75 text-indigo-950 dark:text-indigo-100 border-indigo-300 dark:border-indigo-700 font-semibold';
    }
    if (ratio >= 0.3) {
      return 'bg-indigo-100 dark:bg-indigo-950/65 text-indigo-900 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800';
    }
    return 'bg-indigo-50/90 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border-indigo-200/70 dark:border-indigo-900/60';
  }

  // 0_24h
  if (ratio >= 0.65) {
    return 'bg-sky-200/85 dark:bg-sky-900/75 text-sky-950 dark:text-sky-100 border-sky-300 dark:border-sky-700 font-semibold';
  }
  if (ratio >= 0.3) {
    return 'bg-sky-100 dark:bg-sky-950/65 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800';
  }
  return 'bg-sky-50/90 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200/70 dark:border-sky-900/60';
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
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Ticket Aging Heatmap
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setQueueScope('all_open')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queueScope === 'all_open'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Open Backlog
              </button>
              <button
                type="button"
                onClick={() => setQueueScope('focused_period')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queueScope === 'focused_period'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {focusedBucket.label} Only
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact Bottleneck Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Open Backlog</div>
          <div className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {heatmap.totalOpen}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Aging &gt; 48h</div>
          <div
            className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
              heatmap.totalOver48h > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {heatmap.totalOver48h}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Critical &gt; 7 Days</div>
          <div
            className={`mt-0.5 text-lg font-bold font-mono tabular-nums ${
              heatmap.columnTotals.over_7d > 0
                ? 'text-[#B91C1C] dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {heatmap.columnTotals.over_7d}
          </div>
        </div>
        <div className="lg:pl-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Primary Bottleneck</div>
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
              className="mt-0.5 text-sm font-semibold text-[#0B2545] dark:text-sky-300 hover:text-[#B91C1C] dark:hover:text-red-400 truncate block max-w-full text-left cursor-pointer"
            >
              {topBottleneck.group}{' '}
              <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                ({topBottleneck.over48hCount} &gt;48h)
              </span>
            </button>
          ) : (
            <div className="mt-0.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              No open backlog
            </div>
          )}
        </div>
      </div>

      {heatmap.rows.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          No open or pending tickets exist in this filter scope.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium whitespace-nowrap">Group</th>
                {AGE_COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    className="py-2.5 px-1.5 text-center font-medium whitespace-nowrap"
                  >
                    <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {col.label}
                    </div>
                    <div className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                      {col.sublabel}
                    </div>
                  </th>
                ))}
                <th className="py-2.5 pl-4 text-right font-medium whitespace-nowrap">Open Total</th>
                <th className="py-2.5 pl-4 text-right font-medium whitespace-nowrap">Avg Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {heatmap.rows.map((row) => (
                <tr
                  key={row.group}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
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
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-300">
                        {row.group}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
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
                          className={`w-full min-w-[68px] h-10 rounded-md border text-xs font-mono tabular-nums transition-all focus-visible:outline-2 focus-visible:outline-sky-600 ${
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
                  <td className="py-2.5 pl-4 text-right text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.totalOpen}
                  </td>
                  <td className="py-2.5 pl-4 text-right text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {row.avgAgeHours >= 48
                      ? `${(row.avgAgeHours / 24).toFixed(1)}d`
                      : formatHours(row.avgAgeHours)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200">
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
                <td className="py-2.5 pl-4 text-right text-slate-400 dark:text-slate-500 font-mono">
                  —
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span>Queue Age Intensity:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-sky-100 dark:bg-sky-950 border border-sky-200 dark:border-sky-800 inline-block" />
            0–24h Fresh
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-indigo-100 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 inline-block" />
            24–48h Watch
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-amber-100 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 inline-block" />
            48h–7d Aging
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-red-100 dark:bg-red-950 border border-red-200 dark:border-red-800 inline-block" />
            &gt;7d Bottleneck
          </span>
        </div>
        <span>(!) = SLA breached count · Click any cell to inspect tickets</span>
      </div>
    </section>
  );
};
