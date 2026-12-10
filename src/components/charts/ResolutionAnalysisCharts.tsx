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
              className={`flex-1 flex flex-col items-center justify-end h-full group cursor-pointer focus-visible:outline-2 focus-visible:outline-md-primary rounded-xl p-1 transition-colors ${
                isSelected ? 'bg-md-secondary-container/60' : 'hover:bg-md-surface-low'
              }`}
            >
              <span className="text-[11px] font-mono tabular-nums text-md-on-surface-variant mb-1">
                {b.count}
              </span>
              <div className="w-full flex items-end justify-center flex-1">
                <div
                  style={{height: `${heightPct}%`}}
                  className={`w-full max-w-[44px] rounded-t-md transition-all ${
                    isSelected
                      ? 'bg-md-primary'
                      : isTail
                        ? 'bg-md-warning/85 group-hover:bg-md-warning'
                        : 'bg-md-primary/80 group-hover:bg-md-primary'
                  }`}
                />
              </div>
              <span className="mt-2 text-xs font-mono tabular-nums text-md-on-surface whitespace-nowrap">
                {b.label}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-md-on-surface-variant">
                {b.pct}%
              </span>
            </button>
          );
        })}
      </div>
      <div className="text-xs text-md-on-surface-variant flex items-center justify-between pt-2 border-t border-md-outline-variant/60">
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
                  className="w-3.5 bg-md-primary rounded-t-sm"
                />
                <div
                  title={`${d.day} Resolved: ${d.resolved}`}
                  style={{height: `${resolvedH}%`}}
                  className="w-3.5 bg-md-tertiary rounded-t-sm"
                />
              </div>
              <span className="mt-2 text-xs font-medium text-md-on-surface">{d.day}</span>
              <span className="text-[11px] font-mono tabular-nums text-md-on-surface-variant">
                {d.created}/{d.resolved}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-5 text-xs text-md-on-surface-variant pt-2 border-t border-md-outline-variant/60">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-md-primary rounded-xs inline-block" />
          Created
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-md-tertiary rounded-xs inline-block" />
          Resolved
        </span>
        <span className="ml-auto">Intake vs resolution cadence by weekday</span>
      </div>
    </div>
  );
};
