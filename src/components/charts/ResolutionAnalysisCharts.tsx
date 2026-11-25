import React from 'react';
import type {ResolutionBucket} from '../../utils/analytics';

interface ResolutionHistogramProps {
  buckets: ResolutionBucket[];
  selectedBucketLabel: string | null;
  onSelectBucket: (label: string | null) => void;
}

export const ResolutionHistogramChart: React.FC<ResolutionHistogramProps> = ({
  buckets,
  selectedBucketLabel,
  onSelectBucket,
}) => {
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2.5 h-44 pt-4">
        {buckets.map((b) => {
          const heightPct = Math.max(4, Math.round((b.count / maxCount) * 100));
          const isSelected = b.label === selectedBucketLabel;
          const isTail = b.minHrs >= 72;

          return (
            <button
              key={b.label}
              type="button"
              onClick={() => onSelectBucket(isSelected ? null : b.label)}
              className={`flex-1 flex flex-col items-center justify-end h-full group cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-600 rounded-md p-1 ${
                isSelected ? 'bg-sky-50 dark:bg-sky-950/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mb-1">
                {b.count}
              </span>
              <div className="w-full flex items-end justify-center flex-1">
                <div
                  style={{height: `${heightPct}%`}}
                  className={`w-full max-w-[44px] rounded-t-sm transition-colors ${
                    isSelected
                      ? 'bg-sky-700 dark:bg-sky-400'
                      : isTail
                        ? 'bg-amber-600/85 dark:bg-amber-500/85 group-hover:bg-amber-700 dark:group-hover:bg-amber-400'
                        : 'bg-sky-600/80 dark:bg-sky-500/85 group-hover:bg-sky-700 dark:group-hover:bg-sky-400'
                  }`}
                />
              </div>
              <span className="mt-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                {b.label}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {b.pct}%
              </span>
            </button>
          );
        })}
      </div>
      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
        <span>Tail tickets (&gt;3d) highlighted in amber</span>
        <span>Click any bar to inspect tickets in that resolution window</span>
      </div>
    </div>
  );
};

interface DayOfWeekChartProps {
  data: Array<{day: string; created: number; resolved: number; medianResHours: number}>;
}

export const DayOfWeekChart: React.FC<DayOfWeekChartProps> = ({data}) => {
  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.created, d.resolved)));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-7 gap-2 h-44 pt-4 items-end">
        {data.map((d) => {
          const createdH = Math.max(4, Math.round((d.created / maxVal) * 100));
          const resolvedH = Math.max(4, Math.round((d.resolved / maxVal) * 100));
          return (
            <div key={d.day} className="flex flex-col items-center justify-end h-full">
              <div className="flex items-end gap-1 w-full justify-center flex-1">
                <div
                  title={`${d.day} Created: ${d.created}`}
                  style={{height: `${createdH}%`}}
                  className="w-3.5 bg-sky-700 dark:bg-sky-500 rounded-t-xs"
                />
                <div
                  title={`${d.day} Resolved: ${d.resolved}`}
                  style={{height: `${resolvedH}%`}}
                  className="w-3.5 bg-emerald-600 dark:bg-emerald-500 rounded-t-xs"
                />
              </div>
              <span className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-200">{d.day}</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">{d.created}/{d.resolved}</span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-5 text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-sky-700 dark:bg-sky-500 rounded-xs inline-block" />
          Created
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-emerald-600 dark:bg-emerald-500 rounded-xs inline-block" />
          Resolved
        </span>
        <span className="ml-auto">Intake vs resolution cadence by weekday</span>
      </div>
    </div>
  );
};
