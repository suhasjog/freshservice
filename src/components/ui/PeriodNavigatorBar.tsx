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
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
    >
      {/* Left: Cadence Switcher + Active Period Context */}
      <div className="flex flex-wrap items-center gap-3.5">
        <div
          role="group"
          aria-label="Dashboard time cadence"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg border border-slate-200/70 dark:border-slate-700/70"
        >
          {(['week', 'month', 'quarter'] as Granularity[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => onChangeGranularity(g)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                granularity === g
                  ? 'bg-[#0B2545] dark:bg-sky-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {g === 'week' ? 'Weekly' : g === 'month' ? 'Monthly' : 'Quarterly'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <Calendar className="w-3.5 h-3.5 text-[#0B2545] dark:text-sky-400 shrink-0" />
          {scopeMode === 'all' ? (
            <span className="font-medium text-slate-900 dark:text-slate-100">
              All History ({buckets.length}{' '}
              {granularity === 'week' ? 'weeks' : granularity === 'month' ? 'months' : 'quarters'})
            </span>
          ) : activeBucket ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeBucket.key === defaultCurrentKey
                  ? `Current ${granularityNoun}: ${activeBucket.label}`
                  : activeBucket.label}
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ({activeBucket.startDate} – {activeBucket.endDate})
              </span>
              {compareTrends && previousBucket && (
                <span className="text-sky-800 dark:text-sky-300 font-medium">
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
          <div className="inline-flex items-center gap-1">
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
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
              className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/60 whitespace-nowrap shrink-0 cursor-pointer"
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
          className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/90 rounded-lg border border-slate-200/70 dark:border-slate-700/70"
        >
          <button
            type="button"
            onClick={() => onChangeScopeMode('period')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'period'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            This {granularityNoun}
          </button>
          <button
            type="button"
            onClick={() => onChangeScopeMode('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              scopeMode === 'all'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compareTrends
              ? 'bg-[#0B2545] dark:bg-sky-600 text-white border-[#0B2545] dark:border-sky-500 hover:bg-[#13315C] dark:hover:bg-sky-500'
              : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <GitCompareArrows
            className={`w-3.5 h-3.5 ${compareTrends ? 'text-amber-300' : 'text-slate-400'}`}
          />
          <span>Period-over-Period</span>
        </button>
      </div>
    </section>
  );
};
