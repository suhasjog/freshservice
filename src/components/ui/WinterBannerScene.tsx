import React, {useEffect, useState} from 'react';
import {
  getDailySeasonalTheme,
  getLocalDateKey,
  type SeasonalEdgeVariant,
} from '../../utils/seasonalTheme';
import {SeasonalBannerScene} from './seasonalScenes/BannerScenes';
import {SeasonalSidebarScene} from './seasonalScenes/SidebarScenes';

interface WinterBannerSceneProps {
  variant?: 'banner' | 'sidebar';
}

const EDGE_CLASS_MAP: Record<SeasonalEdgeVariant, string> = {
  festive: 'winter-festive-edge',
  'new-year': 'seasonal-edge-new-year',
  'fire-safety': 'seasonal-edge-fire-safety',
  winter: 'seasonal-edge-winter',
  spring: 'seasonal-edge-spring',
  summer: 'seasonal-edge-summer',
  autumn: 'seasonal-edge-autumn',
  memorial: 'seasonal-edge-memorial',
};

function useLocalDateKey(): string {
  const [dateKey, setDateKey] = useState<string>(() => getLocalDateKey(new Date()));

  useEffect(() => {
    const syncDate = () => {
      const next = getLocalDateKey(new Date());
      setDateKey((prev) => (prev === next ? prev : next));
    };

    // Schedule a refresh right after local midnight so open tabs rotate automatically.
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      5,
      0
    );
    const delayMs = Math.max(1000, nextMidnight.getTime() - now.getTime());
    const timeoutId = window.setTimeout(syncDate, delayMs);

    // Also re-check if the browser tab regains focus on a new day.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncDate();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [dateKey]);

  return dateKey;
}

export const WinterBannerScene: React.FC<WinterBannerSceneProps> = ({variant = 'banner'}) => {
  const dateKey = useLocalDateKey();
  const [y, m, d] = dateKey.split('-').map(Number);
  const theme = getDailySeasonalTheme(new Date(y, m - 1, d));
  const edgeClass = EDGE_CLASS_MAP[theme.edge] ?? 'winter-festive-edge';

  if (variant === 'sidebar') {
    return (
      <SeasonalSidebarScene
        scene={theme.sidebar}
        edgeClass={edgeClass}
        isHolidayWreath={theme.isHolidayWreath}
      />
    );
  }

  return (
    <SeasonalBannerScene
      scene={theme.banner}
      edgeClass={edgeClass}
      isHolidayWreath={theme.isHolidayWreath}
    />
  );
};
