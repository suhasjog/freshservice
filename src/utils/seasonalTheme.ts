export type BannerSceneId =
  | 'winter-ski'
  | 'holiday-engine'
  | 'new-year-skyline'
  | 'fire-station-day'
  | 'autumn-hills'
  | 'spring-poppies'
  | 'summer-wildfire-watch'
  | 'memorial-calm';

export type SidebarSceneId =
  | 'cozy-cabin'
  | 'station-bay'
  | 'new-year-lanterns'
  | 'fire-helmet-glow'
  | 'autumn-lantern'
  | 'spring-blossom'
  | 'summer-lookout'
  | 'memorial-candle';

export type SeasonalEdgeVariant =
  | 'festive'
  | 'new-year'
  | 'fire-safety'
  | 'winter'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'memorial';

export interface DailyScenePair {
  id: string;
  label: string;
  banner: BannerSceneId;
  sidebar: SidebarSceneId;
  edge: SeasonalEdgeVariant;
  /** Subtle optional date badge or holiday flag */
  isHolidayWreath?: boolean;
}

export function getLocalDayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff =
    date.getTime() -
    start.getTime() +
    (start.getTimezoneOffset() - date.getTimezoneOffset()) * 60 * 1000;
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

export function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Selects an office-appropriate, seasonal, firefighter-aware daily pairing for
 * the top banner and LHS sidebar panel. The two panels always display distinct,
 * complementary scenes and rotate deterministically by local calendar date.
 */
export function getDailySeasonalTheme(date: Date = new Date()): DailyScenePair {
  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate(); // 1..31
  const doy = getLocalDayOfYear(date);

  // Special civic & firefighter observance dates (highest priority)
  if (month === 5 && day === 4) {
    return {
      id: 'international-firefighters-day',
      label: "International Firefighters' Day",
      banner: 'fire-station-day',
      sidebar: 'fire-helmet-glow',
      edge: 'fire-safety',
    };
  }

  if (month === 9 && day === 11) {
    return {
      id: 'patriot-day-remembrance',
      label: 'Day of Remembrance',
      banner: 'memorial-calm',
      sidebar: 'memorial-candle',
      edge: 'memorial',
    };
  }

  // New Year's Eve & New Year's Day (Dec 31 – Jan 2)
  if ((month === 12 && day === 31) || (month === 1 && day <= 2)) {
    const newYearPool: DailyScenePair[] = [
      {
        id: 'new-year-eve',
        label: 'New Year Celebration',
        banner: 'new-year-skyline',
        sidebar: 'new-year-lanterns',
        edge: 'new-year',
      },
      {
        id: 'new-year-service',
        label: 'New Year · Station Readiness',
        banner: 'new-year-skyline',
        sidebar: 'station-bay',
        edge: 'new-year',
      },
    ];
    return newYearPool[doy % newYearPool.length];
  }

  // December Holiday Season (Dec 1 – Dec 30)
  if (month === 12) {
    const holidayPool: DailyScenePair[] = [
      {
        id: 'holiday-fire-engine-cabin',
        label: 'Holiday Fire Engine & Cozy Cabin',
        banner: 'holiday-engine',
        sidebar: 'cozy-cabin',
        edge: 'festive',
        isHolidayWreath: true,
      },
      {
        id: 'holiday-ski-station',
        label: 'Winter Slopes & Festive Firehouse',
        banner: 'winter-ski',
        sidebar: 'station-bay',
        edge: 'festive',
        isHolidayWreath: true,
      },
      {
        id: 'holiday-ski-cabin',
        label: 'Winter Slopes & Cozy Cabin',
        banner: 'winter-ski',
        sidebar: 'cozy-cabin',
        edge: 'festive',
        isHolidayWreath: true,
      },
      {
        id: 'holiday-engine-helmet',
        label: 'Holiday Engine & Firefighter Pride',
        banner: 'holiday-engine',
        sidebar: 'fire-helmet-glow',
        edge: 'festive',
        isHolidayWreath: true,
      },
    ];
    return holidayPool[doy % holidayPool.length];
  }

  // Fire Prevention Month (October)
  if (month === 10) {
    const octoberPool: DailyScenePair[] = [
      {
        id: 'oct-fire-prevention',
        label: 'Fire Prevention Month',
        banner: 'fire-station-day',
        sidebar: 'fire-helmet-glow',
        edge: 'fire-safety',
      },
      {
        id: 'oct-autumn-station',
        label: 'Autumn Station Readiness',
        banner: 'autumn-hills',
        sidebar: 'station-bay',
        edge: 'autumn',
      },
      {
        id: 'oct-autumn-lantern',
        label: 'Autumn Firehouse Watch',
        banner: 'autumn-hills',
        sidebar: 'autumn-lantern',
        edge: 'autumn',
      },
    ];
    return octoberPool[doy % octoberPool.length];
  }

  // Winter (Jan 3 – Feb 28/29)
  if (month === 1 || month === 2) {
    const winterPool: DailyScenePair[] = [
      {
        id: 'winter-engine-helmet',
        label: 'Winter Readiness',
        banner: 'holiday-engine',
        sidebar: 'fire-helmet-glow',
        edge: 'winter',
        isHolidayWreath: false,
      },
      {
        id: 'winter-ski-bay',
        label: 'Winter Slopes & Station Bay',
        banner: 'winter-ski',
        sidebar: 'station-bay',
        edge: 'winter',
      },
      {
        id: 'winter-engine-lookout',
        label: 'Winter Patrol & Lookout',
        banner: 'holiday-engine',
        sidebar: 'summer-lookout',
        edge: 'winter',
        isHolidayWreath: false,
      },
    ];
    return winterPool[doy % winterPool.length];
  }

  // Spring (Mar – May)
  if (month >= 3 && month <= 5) {
    const springPool: DailyScenePair[] = [
      {
        id: 'spring-poppies-station',
        label: 'Spring Hills & Station Bay',
        banner: 'spring-poppies',
        sidebar: 'station-bay',
        edge: 'spring',
      },
      {
        id: 'spring-engine-blossom',
        label: 'Spring Service & Hills',
        banner: 'fire-station-day',
        sidebar: 'spring-blossom',
        edge: 'spring',
      },
      {
        id: 'spring-poppies-helmet',
        label: 'Spring Readiness & Pride',
        banner: 'spring-poppies',
        sidebar: 'fire-helmet-glow',
        edge: 'fire-safety',
      },
    ];
    return springPool[doy % springPool.length];
  }

  // Summer / Peak Wildfire Season (Jun – Aug)
  if (month >= 6 && month <= 8) {
    const summerPool: DailyScenePair[] = [
      {
        id: 'summer-watch-lookout',
        label: 'Wildfire Watch & Lookout',
        banner: 'summer-wildfire-watch',
        sidebar: 'summer-lookout',
        edge: 'summer',
      },
      {
        id: 'summer-station-helmet',
        label: 'Station Readiness & Pride',
        banner: 'fire-station-day',
        sidebar: 'fire-helmet-glow',
        edge: 'fire-safety',
      },
      {
        id: 'summer-watch-bay',
        label: 'Aerial Watch & Firehouse Bay',
        banner: 'summer-wildfire-watch',
        sidebar: 'station-bay',
        edge: 'summer',
      },
    ];
    return summerPool[doy % summerPool.length];
  }

  // Autumn (Sep, Nov)
  const autumnPool: DailyScenePair[] = [
    {
      id: 'autumn-hills-lantern',
      label: 'Autumn Hills & Porch Lantern',
      banner: 'autumn-hills',
      sidebar: 'autumn-lantern',
      edge: 'autumn',
    },
    {
      id: 'autumn-station-helmet',
      label: 'Firehouse Readiness',
      banner: 'fire-station-day',
      sidebar: 'fire-helmet-glow',
      edge: 'fire-safety',
    },
    {
      id: 'autumn-hills-lookout',
      label: 'Autumn Ridge & Lookout',
      banner: 'autumn-hills',
      sidebar: 'summer-lookout',
      edge: 'autumn',
    },
  ];
  return autumnPool[doy % autumnPool.length];
}
