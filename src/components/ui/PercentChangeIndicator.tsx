import React from 'react';
import {ArrowDownRight, ArrowUpRight, Minus} from 'lucide-react';
import {formatSignedPercent} from '../../utils/analytics';

export type ChangeSentiment = 'higher_better' | 'lower_better' | 'neutral';

interface PercentChangeIndicatorProps {
  pct: number | null;
  sentiment?: ChangeSentiment;
  suffix?: string;
  fallbackText?: string;
  title?: string;
  className?: string;
}

export const PercentChangeIndicator: React.FC<PercentChangeIndicatorProps> = ({
  pct,
  sentiment = 'neutral',
  suffix = 'from previous',
  fallbackText,
  title,
  className = '',
}) => {
  if (pct === null) {
    if (!fallbackText) return null;
    return (
      <span
        title={title}
        className={`inline-flex items-center gap-1 font-mono tabular-nums text-slate-500 dark:text-slate-400 ${className}`}
      >
        {fallbackText}
      </span>
    );
  }

  const clean = Object.is(pct, -0) || Math.abs(pct) < 0.05 ? 0 : pct;

  let toneClass = 'text-slate-500 dark:text-slate-400';
  if (clean > 0) {
    toneClass =
      sentiment === 'higher_better'
        ? 'text-emerald-700 dark:text-emerald-400'
        : sentiment === 'lower_better'
          ? 'text-[#B91C1C] dark:text-red-400'
          : 'text-amber-700 dark:text-amber-400';
  } else if (clean < 0) {
    toneClass =
      sentiment === 'higher_better'
        ? 'text-[#B91C1C] dark:text-red-400'
        : 'text-emerald-700 dark:text-emerald-400';
  }

  const Icon = clean > 0 ? ArrowUpRight : clean < 0 ? ArrowDownRight : Minus;

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium ${toneClass} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        {formatSignedPercent(clean)}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  );
};
