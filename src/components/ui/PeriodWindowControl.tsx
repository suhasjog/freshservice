import React from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {Granularity} from '../../types/ticket';

export function getDefaultWindowSize(granularity: Granularity): number {
  if (granularity === 'week') return 12;
  if (granularity === 'month') return 12;
  return 4;
}

interface PeriodWindowControlProps {
  granularity: Granularity;
  totalPeriods: number;
  windowSize: number;
  windowOffset: number;
  onChangeWindowSize: (size: number) => void;
  onChangeWindowOffset: (offset: number) => void;
  weekOptions?: number[];
  compact?: boolean;
}

export const PeriodWindowControl: React.FC<PeriodWindowControlProps> = ({
  granularity,
  totalPeriods,
  windowSize,
  windowOffset,
  onChangeWindowSize,
  onChangeWindowOffset,
  weekOptions,
  compact = false,
}) => {
  const options =
    granularity === 'week'
      ? weekOptions ?? [8, 12, 26, 0]
      : granularity === 'month'
        ? [6, 12, 0]
        : [4, 0];

  const effectiveSize = windowSize <= 0 || windowSize >= totalPeriods ? totalPeriods : windowSize;
  const maxOffset = Math.max(0, totalPeriods - effectiveSize);
  const clampedOffset = Math.max(0, Math.min(maxOffset, windowOffset));
  const canStepOlder = windowSize > 0 && clampedOffset < maxOffset;
  const canStepNewer = windowSize > 0 && clampedOffset > 0;

  const formatOptionLabel = (size: number) => {
    if (size === 0) return 'All';
    if (granularity === 'week') return `${size}w`;
    if (granularity === 'month') return `${size}m`;
    return `${size}Q`;
  };

  const formatOptionTitle = (size: number) => {
    if (size === 0) {
      return `Show all ${totalPeriods} ${granularity}s`;
    }
    const unit = granularity === 'week' ? 'weeks' : granularity === 'month' ? 'months' : 'quarters';
    return `Show ${size} ${unit}`;
  };

  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
      <div
        role="group"
        aria-label={`${granularity} lookback window`}
        className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full border border-md-outline-variant/50"
      >
        {options.map((opt) => {
          const isActive = windowSize === opt;
          return (
            <button
              key={opt}
              type="button"
              title={formatOptionTitle(opt)}
              onClick={() => {
                onChangeWindowSize(opt);
                onChangeWindowOffset(0);
              }}
              className={`${
                compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1 text-xs'
              } font-mono tabular-nums font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-md-secondary-container text-md-on-secondary-container'
                  : 'text-md-on-surface-variant hover:text-md-on-surface'
              }`}
            >
              {formatOptionLabel(opt)}
            </button>
          );
        })}
      </div>

      {totalPeriods > 0 && windowSize > 0 && maxOffset > 0 && (
        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canStepOlder}
            onClick={() =>
              onChangeWindowOffset(Math.min(maxOffset, clampedOffset + Math.max(1, Math.floor(effectiveSize / 2))))
            }
            title={`Step back to earlier ${granularity}s`}
            aria-label={`Earlier ${granularity}s`}
            className="p-1 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canStepNewer}
            onClick={() =>
              onChangeWindowOffset(Math.max(0, clampedOffset - Math.max(1, Math.floor(effectiveSize / 2))))
            }
            title={`Step forward to newer ${granularity}s`}
            aria-label={`Newer ${granularity}s`}
            className="p-1 rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface-variant hover:bg-md-surface-container disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
