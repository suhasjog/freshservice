import React from 'react';
import {Calendar, ChevronLeft, ChevronRight, GitCompareArrows, RotateCcw} from 'lucide-react';
import type {Granularity, PeriodBucket} from '../../types/ticket';

interface PeriodNavigatorBarProps {
  granularity: Granularity;
  onChangeGranularity: (g: Granularity) => void;
  buckets: PeriodBucket[];
  activeBucket: PeriodBucket | null;
  previousBucket: PeriodBucket | null;
  defaultCurrentKey: string | null;
  onSelectPeriodKey: (key: string) => void;
  scopeMode: 'period' | 'all';
  onChangeScopeMode: (mode: 'period' | 'all') => void;
  compareTrends: boolean;
  onToggleCompareTrends: () => void;
}

export const PeriodNavigatorBar: React.FC<PeriodNavigatorBarProps> = ({
  granularity,
  onChangeGranularity,
  buckets,
  activeBucket,
  previousBucket,
  defaultCurrentKey,
  onSelectPeriodKey,
  scopeMode,
  onChangeScopeMode,
  compareTrends,
  onToggleCompareTrends,
}) => {
  const activeIdx = activeBucket ? buckets.findIndex((b) => b.key === activeBucket.key) : -1;
  const canGoPrev = activeIdx > 0;
  const canGoNext = activeIdx >= 0 && activeIdx < buckets.length - 1;
  const isAtCurrent =
    scopeMode === 'period' && activeBucket !== null && activeBucket.key === defaultCurrentKey;

  const granularityNoun =
    granularity === 'week' ? 'Week' : granularity === 'month' ? 'Month' : 'Quarter';
  const comparisonName = `${granularityNoun}-over-${granularityNoun}`;

  return (
    <section
      aria-label="Period Navigation and Trend Comparison"
      className="bg-md-surface-lowest border border-md-outline-variant/70 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
    >
      {/* Left: Cadence Switcher + Active Period Context */}
      <div className="flex flex-wrap items-center gap-3.5">
        <div
          role="group"
          aria-label="Dashboard time cadence"
          className="inline-flex items-center gap-1 p-1 bg-md-surface-container rounded-full border border-md-outline-variant/50"
        >
          {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => onChangeGranularity(g)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                granularity === g
                  ? 'bg-md-primary text-md-on-primary shadow-xs'
                  : 'text-md-on-surface-variant hover:text-md-on-surface'
              }`}
            >
              {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-md-on-surface-variant">
          <Calendar className="w-3.5 h-3.5 text-md-primary shrink-0" />
          {scopeMode === 'all' ? (
            <span className="font-medium text-md-on-surface">
              All History ({buckets.length}{' '}
              {granularity === 'week' ? 'weeks' : granularity === 'month' ? 'months' : 'quarters'})
            </span>
          ) : activeBucket ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-md-on-surface">
                {activeBucket.key === defaultCurrentKey
                  ? `Current ${granularityNoun}: ${activeBucket.label}`
                  : activeBucket.label}
              </span>
              <span className="font-mono tabular-nums text-md-on-surface-variant">
                ({activeBucket.startDate} – {activeBucket.endDate})
              </span>
              {compareTrends && previousBucket && (
                <span className="text-md-primary font-medium">
                  · {comparisonName} vs {previousBucket.label}
                </span>
              )}
            </div>
          ) : (
            <span>No {granularity} data</span>
          )}
        </div>
      </div>

      {/* Right: Prev / Jump / Next / Current / Scope / Compare Trends */}
      <div className="flex flex-wrap items-center gap-2.5">
        {buckets.length > 0 && (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={() => {
                if (canGoPrev) {
                  if (scopeMode === 'all') onChangeScopeMode('period');
                  onSelectPeriodKey(buckets[activeIdx - 1].key);
                }
              }}
              aria-label={`Previous ${granularity}`}
              title={`Previous ${granularity}`}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <select
              aria-label={`Select ${granularity}`}
              value={activeBucket?.key ?? ''}
              onChange={(e) => {
                if (scopeMode === 'all') onChangeScopeMode('period');
                onSelectPeriodKey(e.target.value);
              }}
              className="text-xs font-medium bg-md-surface-low border border-md-outline-variant rounded-full px-3 py-1.5 text-md-on-surface focus-visible:outline-2 focus-visible:outline-md-primary"
            >
              {buckets.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                  {b.key === defaultCurrentKey ? ' (Current)' : ''} · {b.createdCount}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => {
                if (canGoNext) {
                  if (scopeMode === 'all') onChangeScopeMode('period');
                  onSelectPeriodKey(buckets[activeIdx + 1].key);
                }
              }}
              aria-label={`Next ${granularity}`}
              title={`Next ${granularity}`}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {!isAtCurrent && defaultCurrentKey && (
              <button
                type="button"
                onClick={() => {
                  onChangeScopeMode('period');
                  onSelectPeriodKey(defaultCurrentKey);
                }}
                title={`Jump to Current ${granularityNoun}`}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full bg-md-primary-container text-md-on-primary-container hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Current</span>
              </button>
            )}
          </div>
        )}

        <div
          role="group"
          aria-label="KPI aggregation scope"
          className="inline-flex items-center gap-0.5 p-0.5 bg-md-surface-container rounded-full border border-md-outline-variant/50"
        >
          <button
            type="button"
            onClick={() => onChangeScopeMode('period')}
            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'period'
                ? 'bg-md-surface-lowest text-md-on-surface shadow-xs'
                : 'text-md-on-surface-variant hover:text-md-on-surface'
            }`}
          >
            This {granularityNoun}
          </button>
          <button
            type="button"
            onClick={() => onChangeScopeMode('all')}
            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'all'
                ? 'bg-md-surface-lowest text-md-on-surface shadow-xs'
                : 'text-md-on-surface-variant hover:text-md-on-surface'
            }`}
          >
            All History
          </button>
        </div>

        <button
          type="button"
          aria-pressed={compareTrends}
          onClick={onToggleCompareTrends}
          title={`Toggle ${comparisonName} comparison against the previous ${granularity}`}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compareTrends
              ? 'bg-md-secondary-container text-md-on-secondary-container border-transparent hover:brightness-95 dark:hover:brightness-110'
              : 'bg-md-surface-lowest text-md-on-surface-variant border-md-outline-variant hover:bg-md-surface-container'
          }`}
        >
          <GitCompareArrows
            className={`w-3.5 h-3.5 ${compareTrends ? 'text-md-primary' : 'text-md-on-surface-variant'}`}
          />
          <span>Period-over-Period</span>
        </button>
      </div>
    </section>
  );
};
