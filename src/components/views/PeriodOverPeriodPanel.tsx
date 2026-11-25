import React from 'react';
import {ArrowLeftRight} from 'lucide-react';
import type {Granularity, PeriodBucket} from '../../types/ticket';
import {computePercentChange, formatHours} from '../../utils/analytics';
import {type ChangeSentiment, PercentChangeIndicator} from '../ui/PercentChangeIndicator';

interface PeriodOverPeriodPanelProps {
  granularity: Granularity;
  activeBucket: PeriodBucket | null;
  previousBucket: PeriodBucket | null;
  defaultCurrentKey: string | null;
  onSelectPeriodKey: (key: string) => void;
  onDrillToExplorer: (filters: {
    periodKey?: string;
    statusGroup?: 'all' | 'active' | 'closed';
    slaOnly?: 'all' | 'breached';
  }) => void;
}

interface ComparisonRow {
  id: string;
  label: string;
  prevDisplay: string;
  currDisplay: string;
  rawDiffDisplay: string;
  pct: number | null;
  sentiment: ChangeSentiment;
  onClick?: () => void;
}

function formatSignedCount(diff: number): string {
  if (diff > 0) return `+${diff}`;
  return String(diff);
}

function formatSignedHoursDiff(diffHours: number): string {
  const rounded = Number(diffHours.toFixed(1));
  if (Object.is(rounded, -0) || rounded === 0) return '0.0h';
  const sign = rounded > 0 ? '+' : '-';
  const abs = Math.abs(rounded);
  if (abs < 1) return `${sign}${Math.round(abs * 60)}m`;
  return `${sign}${abs.toFixed(1)}h`;
}

function formatSignedMinutes(diffMinutes: number): string {
  const rounded = Math.round(diffMinutes);
  if (rounded > 0) return `+${rounded}m`;
  return `${rounded}m`;
}

function formatSignedPoints(diffPts: number): string {
  const rounded = Number(diffPts.toFixed(1));
  if (Object.is(rounded, -0) || rounded === 0) return '0.0 pts';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} pts`;
}

export const PeriodOverPeriodPanel: React.FC<PeriodOverPeriodPanelProps> = ({
  granularity,
  activeBucket,
  previousBucket,
  defaultCurrentKey,
  onSelectPeriodKey,
  onDrillToExplorer,
}) => {
  if (!activeBucket) return null;

  const comparisonName =
    granularity === 'week'
      ? 'Week-over-Week'
      : granularity === 'month'
        ? 'Month-over-Month'
        : 'Quarter-over-Quarter';

  const isSelectedCurrent = activeBucket.key === defaultCurrentKey;

  if (!previousBucket) {
    return (
      <section
        aria-label="Period-over-Period Comparison"
        className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"
      >
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="w-3.5 h-3.5 text-[#0B2545] dark:text-sky-400 shrink-0" />
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {comparisonName} Comparison
          </span>
          <span aria-hidden="true">·</span>
          <span>
            No earlier {granularity} exists before{' '}
            <strong className="text-slate-700 dark:text-slate-200">{activeBucket.label}</strong> to
            compare against.
          </span>
        </div>
      </section>
    );
  }

  const volumeRows: ComparisonRow[] = [
    {
      id: 'intake',
      label: 'Ticket Intake',
      prevDisplay: String(previousBucket.createdCount),
      currDisplay: String(activeBucket.createdCount),
      rawDiffDisplay: formatSignedCount(activeBucket.createdCount - previousBucket.createdCount),
      pct: computePercentChange(activeBucket.createdCount, previousBucket.createdCount),
      sentiment: 'neutral',
      onClick: () => onDrillToExplorer({periodKey: activeBucket.key, statusGroup: 'all'}),
    },
    {
      id: 'resolved',
      label: 'Resolved Tickets',
      prevDisplay: String(previousBucket.resolvedCount),
      currDisplay: String(activeBucket.resolvedCount),
      rawDiffDisplay: formatSignedCount(activeBucket.resolvedCount - previousBucket.resolvedCount),
      pct: computePercentChange(activeBucket.resolvedCount, previousBucket.resolvedCount),
      sentiment: 'higher_better',
      onClick: () => onDrillToExplorer({periodKey: activeBucket.key, statusGroup: 'closed'}),
    },
    {
      id: 'open',
      label: 'Open / Pending',
      prevDisplay: String(previousBucket.openBacklogCount),
      currDisplay: String(activeBucket.openBacklogCount),
      rawDiffDisplay: formatSignedCount(
        activeBucket.openBacklogCount - previousBucket.openBacklogCount
      ),
      pct: computePercentChange(activeBucket.openBacklogCount, previousBucket.openBacklogCount),
      sentiment: 'lower_better',
      onClick: () => onDrillToExplorer({periodKey: activeBucket.key, statusGroup: 'active'}),
    },
    {
      id: 'breaches',
      label: 'SLA Breaches',
      prevDisplay: String(previousBucket.slaBreachedCount),
      currDisplay: String(activeBucket.slaBreachedCount),
      rawDiffDisplay: formatSignedCount(
        activeBucket.slaBreachedCount - previousBucket.slaBreachedCount
      ),
      pct: computePercentChange(activeBucket.slaBreachedCount, previousBucket.slaBreachedCount),
      sentiment: 'lower_better',
      onClick: () => onDrillToExplorer({periodKey: activeBucket.key, slaOnly: 'breached'}),
    },
  ];

  const performanceRows: ComparisonRow[] = [
    {
      id: 'avg_res',
      label: 'Avg Resolution',
      prevDisplay:
        previousBucket.resolvedCount > 0 ? formatHours(previousBucket.meanResolutionHours) : '—',
      currDisplay:
        activeBucket.resolvedCount > 0 ? formatHours(activeBucket.meanResolutionHours) : '—',
      rawDiffDisplay:
        activeBucket.resolvedCount > 0 && previousBucket.resolvedCount > 0
          ? formatSignedHoursDiff(
              activeBucket.meanResolutionHours - previousBucket.meanResolutionHours
            )
          : '—',
      pct:
        activeBucket.resolvedCount > 0 && previousBucket.resolvedCount > 0
          ? computePercentChange(
              activeBucket.meanResolutionHours,
              previousBucket.meanResolutionHours
            )
          : null,
      sentiment: 'lower_better',
    },
    {
      id: 'med_res',
      label: 'Median Resolution (P50)',
      prevDisplay:
        previousBucket.resolvedCount > 0 ? formatHours(previousBucket.medianResolutionHours) : '—',
      currDisplay:
        activeBucket.resolvedCount > 0 ? formatHours(activeBucket.medianResolutionHours) : '—',
      rawDiffDisplay:
        activeBucket.resolvedCount > 0 && previousBucket.resolvedCount > 0
          ? formatSignedHoursDiff(
              activeBucket.medianResolutionHours - previousBucket.medianResolutionHours
            )
          : '—',
      pct:
        activeBucket.resolvedCount > 0 && previousBucket.resolvedCount > 0
          ? computePercentChange(
              activeBucket.medianResolutionHours,
              previousBucket.medianResolutionHours
            )
          : null,
      sentiment: 'lower_better',
    },
    {
      id: 'first_response',
      label: 'First Response (P50)',
      prevDisplay: `${previousBucket.medianFirstResponseMinutes}m`,
      currDisplay: `${activeBucket.medianFirstResponseMinutes}m`,
      rawDiffDisplay: formatSignedMinutes(
        activeBucket.medianFirstResponseMinutes - previousBucket.medianFirstResponseMinutes
      ),
      pct: computePercentChange(
        activeBucket.medianFirstResponseMinutes,
        previousBucket.medianFirstResponseMinutes
      ),
      sentiment: 'lower_better',
    },
    {
      id: 'sla_rate',
      label: 'SLA Compliance Rate',
      prevDisplay: `${previousBucket.slaCompliancePct.toFixed(1)}%`,
      currDisplay: `${activeBucket.slaCompliancePct.toFixed(1)}%`,
      rawDiffDisplay: formatSignedPoints(
        activeBucket.slaCompliancePct - previousBucket.slaCompliancePct
      ),
      pct: computePercentChange(activeBucket.slaCompliancePct, previousBucket.slaCompliancePct),
      sentiment: 'higher_better',
    },
  ];

  const cadenceAbbr =
    granularity === 'week' ? 'WoW' : granularity === 'month' ? 'MoM' : 'QoQ';

  const renderGroupTable = (rows: ComparisonRow[], groupLabel: string) => (
    <div className="overflow-x-auto">
      <table className="w-full text-xs text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <th className="py-2 pr-3 font-medium">{groupLabel}</th>
            <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
              {previousBucket.label}
            </th>
            <th className="py-2 px-2.5 text-right font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
              {activeBucket.label}
            </th>
            <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
              {cadenceAbbr} Delta
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {rows.map((row) => (
            <tr
              key={row.id}
              onClick={row.onClick}
              className={
                row.onClick
                  ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer'
                  : ''
              }
            >
              <td className="py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                {row.label}
              </td>
              <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {row.prevDisplay}
              </td>
              <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {row.currDisplay}
              </td>
              <td className="py-2.5 pl-2.5 text-right whitespace-nowrap">
                <span className="inline-flex items-center justify-end gap-2">
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {row.rawDiffDisplay}
                  </span>
                  <PercentChangeIndicator
                    pct={row.pct}
                    sentiment={row.sentiment}
                    suffix=""
                    fallbackText="—"
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section
      aria-label="Period-over-Period Comparison"
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <ArrowLeftRight className="w-4 h-4 text-[#0B2545] dark:text-sky-400 shrink-0" />
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
            {comparisonName} Comparison
          </h2>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {activeBucket.label}
              {isSelectedCurrent ? ' (Current)' : ''}
            </strong>{' '}
            vs{' '}
            <strong className="font-medium text-slate-700 dark:text-slate-300">
              {previousBucket.label}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {previousBucket.startDate}–{previousBucket.endDate} → {activeBucket.startDate}–
            {activeBucket.endDate}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onSelectPeriodKey(previousBucket.key)}
          className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Inspect {previousBucket.label}
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
        {renderGroupTable(volumeRows, 'Volume & Queue')}
        {renderGroupTable(performanceRows, 'Speed & SLA')}
      </div>
    </section>
  );
};
