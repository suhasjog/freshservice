import React from 'react';
import type {MetricTrendDriver} from '../../utils/analytics';

interface TrendDriverLineProps {
  driver: MetricTrendDriver;
  className?: string;
}

export const TrendDriverLine: React.FC<TrendDriverLineProps> = ({driver, className = ''}) => {
  const toneClass =
    driver.tone === 'alert'
      ? 'text-amber-700 dark:text-amber-400'
      : driver.tone === 'positive'
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-slate-500 dark:text-slate-400';

  return (
    <p
      title={driver.text}
      className={`text-[11px] leading-snug truncate ${toneClass} ${className}`}
    >
      {driver.text}
    </p>
  );
};
