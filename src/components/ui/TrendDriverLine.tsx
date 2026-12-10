import React from 'react';
import type {MetricTrendDriver} from '../../utils/analytics';

interface TrendDriverLineProps {
  driver: MetricTrendDriver;
  className?: string;
}

export const TrendDriverLine: React.FC<TrendDriverLineProps> = ({driver, className = ''}) => {
  const toneClass =
    driver.tone === 'alert'
      ? 'text-md-warning'
      : driver.tone === 'positive'
        ? 'text-md-tertiary'
        : 'text-md-on-surface-variant';

  return (
    <p
      title={driver.text}
      className={`text-[11px] leading-snug truncate ${toneClass} ${className}`}
    >
      {driver.text}
    </p>
  );
};
