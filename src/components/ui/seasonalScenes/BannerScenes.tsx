import React, {useId} from 'react';
import type {BannerSceneId} from '../../../utils/seasonalTheme';

interface BannerSceneProps {
  scene: BannerSceneId;
  edgeClass: string;
  isHolidayWreath?: boolean;
}

const SNOWFLAKES = [
  {id: 1, left: '3%', size: 2.5, duration: '7.5s', delay: '-1.2s', opacity: 0.75, driftClass: 'winter-snow-fall-a'},
  {id: 2, left: '8%', size: 1.8, duration: '9.2s', delay: '-4.0s', opacity: 0.55, driftClass: 'winter-snow-fall-b'},
  {id: 3, left: '14%', size: 3.0, duration: '8.4s', delay: '-2.6s', opacity: 0.65, driftClass: 'winter-snow-fall-a'},
  {id: 4, left: '21%', size: 2.0, duration: '10.1s', delay: '-6.3s', opacity: 0.5, driftClass: 'winter-snow-fall-b'},
  {id: 5, left: '27%', size: 2.6, duration: '7.9s', delay: '-0.8s', opacity: 0.7, driftClass: 'winter-snow-fall-a'},
  {id: 6, left: '34%', size: 1.9, duration: '11.0s', delay: '-3.5s', opacity: 0.45, driftClass: 'winter-snow-fall-b'},
  {id: 7, left: '41%', size: 2.8, duration: '8.8s', delay: '-5.1s', opacity: 0.65, driftClass: 'winter-snow-fall-a'},
  {id: 8, left: '47%', size: 1.7, duration: '9.6s', delay: '-2.1s', opacity: 0.5, driftClass: 'winter-snow-fall-b'},
  {id: 9, left: '53%', size: 3.1, duration: '7.2s', delay: '-4.7s', opacity: 0.8, driftClass: 'winter-snow-fall-a'},
  {id: 10, left: '59%', size: 2.1, duration: '10.4s', delay: '-1.5s', opacity: 0.55, driftClass: 'winter-snow-fall-b'},
  {id: 11, left: '65%', size: 2.6, duration: '8.1s', delay: '-6.0s', opacity: 0.72, driftClass: 'winter-snow-fall-a'},
  {id: 12, left: '71%', size: 1.8, duration: '9.9s', delay: '-3.2s', opacity: 0.5, driftClass: 'winter-snow-fall-b'},
  {id: 13, left: '76%', size: 3.2, duration: '7.6s', delay: '-0.4s', opacity: 0.8, driftClass: 'winter-snow-fall-a'},
  {id: 14, left: '82%', size: 2.2, duration: '9.0s', delay: '-4.9s', opacity: 0.65, driftClass: 'winter-snow-fall-b'},
  {id: 15, left: '88%', size: 2.7, duration: '8.3s', delay: '-2.8s', opacity: 0.75, driftClass: 'winter-snow-fall-a'},
  {id: 16, left: '94%', size: 1.9, duration: '10.6s', delay: '-5.7s', opacity: 0.58, driftClass: 'winter-snow-fall-b'},
  {id: 17, left: '50%', size: 2.4, duration: '8.6s', delay: '-3.8s', opacity: 0.62, driftClass: 'winter-snow-fall-a'},
  {id: 18, left: '97%', size: 2.5, duration: '7.8s', delay: '-1.9s', opacity: 0.7, driftClass: 'winter-snow-fall-b'},
];

const STARS = [
  {cx: 85, cy: 10, r: 1.2, delay: '0s'},
  {cx: 210, cy: 14, r: 1.0, delay: '-1.1s'},
  {cx: 340, cy: 8, r: 1.3, delay: '-2.4s'},
  {cx: 485, cy: 15, r: 1.0, delay: '-0.7s'},
  {cx: 620, cy: 11, r: 1.4, delay: '-1.9s'},
  {cx: 760, cy: 9, r: 1.1, delay: '-3.0s'},
  {cx: 890, cy: 16, r: 1.2, delay: '-0.4s'},
  {cx: 1020, cy: 10, r: 1.5, delay: '-1.6s'},
  {cx: 1140, cy: 14, r: 1.1, delay: '-2.8s'},
  {cx: 1270, cy: 9, r: 1.3, delay: '-0.9s'},
  {cx: 1380, cy: 13, r: 1.0, delay: '-2.1s'},
];

const AUTUMN_LEAVES = [
  {left: '16%', size: 5, color: '#D97706', duration: '9.5s', delay: '-1.2s'},
  {left: '34%', size: 4.5, color: '#DC2626', duration: '11.2s', delay: '-4.8s'},
  {left: '52%', size: 5.5, color: '#EA580C', duration: '8.8s', delay: '-2.7s'},
  {left: '66%', size: 4.5, color: '#B45309', duration: '10.6s', delay: '-6.1s'},
  {left: '79%', size: 5, color: '#DC2626', duration: '9.2s', delay: '-3.3s'},
  {left: '91%', size: 4.8, color: '#F59E0B', duration: '10.1s', delay: '-0.9s'},
];

function FireEngineSvg({withWreath}: {withWreath?: boolean}) {
  return (
    <svg viewBox="0 0 88 30" className="w-[74px] h-[25px] overflow-visible">
      {/* Subtle lightbar glow halos */}
      <circle cx="62" cy="5.5" r="4" fill="#EF4444" opacity="0.28" className="seasonal-lightbar-red" />
      <circle cx="66" cy="5.5" r="4" fill="#3B82F6" opacity="0.28" className="seasonal-lightbar-blue" />
      {/* Lightbar */}
      <rect x="60" y="4.5" width="4" height="2.4" rx="0.8" fill="#EF4444" className="seasonal-lightbar-red" />
      <rect x="64" y="4.5" width="4" height="2.4" rx="0.8" fill="#3B82F6" className="seasonal-lightbar-blue" />

      {/* Ladder on top */}
      <rect x="8" y="8" width="44" height="3" rx="0.8" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.6" />
      {[12, 18, 24, 30, 36, 42, 48].map((x) => (
        <line key={x} x1={x} y1="8" x2={x} y2="11" stroke="#64748B" strokeWidth="0.7" />
      ))}

      {/* Main red body */}
      <rect x="6" y="11.5" width="48" height="12.5" rx="1.6" fill="#DC2626" />
      {/* Roll-up equipment compartments */}
      <rect x="11" y="14" width="12" height="8" rx="0.8" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.6" />
      <rect x="27" y="14" width="10" height="8" rx="0.8" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.6" />
      <rect x="41" y="14" width="10" height="8" rx="0.8" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.6" />

      {/* White/Gold reflective safety stripe */}
      <rect x="6" y="19.5" width="72" height="2.1" fill="#F8FAFC" opacity="0.92" />
      <rect x="6" y="21.6" width="72" height="1" fill="#FACC15" opacity="0.92" />

      {/* Cab */}
      <path d="M54 7 L73 7 Q77 7 79 13 L79 24 L54 24 Z" fill="#DC2626" />
      <path d="M58 9.2 L71.5 9.2 Q74.5 9.2 76 14 L58 14 Z" fill="#BAE6FD" opacity="0.9" />
      <line x1="65" y1="9.2" x2="65" y2="14" stroke="#B91C1C" strokeWidth="1" />

      {/* Chrome bumper & headlight */}
      <rect x="78" y="20" width="4" height="4" rx="1" fill="#E2E8F0" />
      <circle cx="79.5" cy="18" r="1.4" fill="#FEF08A" />
      {/* Warm soft headlight beam */}
      <polygon points="81,16.5 98,12 98,24 81,19.5" fill="#FEF08A" opacity="0.16" />

      {/* Optional festive holiday wreath on grille */}
      {withWreath && (
        <g transform="translate(78.5, 16.5)">
          <circle cx="0" cy="0" r="3" fill="none" stroke="#15803D" strokeWidth="1.7" />
          <circle cx="0" cy="-2.7" r="0.9" fill="#EF4444" />
        </g>
      )}

      {/* Wheels */}
      <circle cx="20" cy="24.5" r="4.2" fill="#0F172A" />
      <circle cx="20" cy="24.5" r="1.9" fill="#CBD5E1" />
      <circle cx="67" cy="24.5" r="4.2" fill="#0F172A" />
      <circle cx="67" cy="24.5" r="1.9" fill="#CBD5E1" />
    </svg>
  );
}

export const SeasonalBannerScene: React.FC<BannerSceneProps> = ({
  scene,
  edgeClass,
  isHolidayWreath = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const backLightId = `sb-bl-${uid}`;
  const frontLightId = `sb-fl-${uid}`;
  const backDarkId = `sb-bd-${uid}`;
  const frontDarkId = `sb-fd-${uid}`;

  if (scene === 'holiday-engine') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none winter-banner-sky"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <linearGradient id={backLightId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#DCEAF8" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#EEF5FC" stopOpacity="0.96" />
            </linearGradient>
            <linearGradient id={frontLightId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
              <stop offset="100%" stopColor="#E6F0FA" stopOpacity="0.98" />
            </linearGradient>
            <linearGradient id={backDarkId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1E2E4A" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#17243B" stopOpacity="0.96" />
            </linearGradient>
            <linearGradient id={frontDarkId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#334B6E" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#1B2A44" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          <g className="winter-stars">
            {STARS.map((s) => (
              <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fill="#FEF9C3" className="winter-twinkle" style={{animationDelay: s.delay}} />
            ))}
          </g>

          <path d="M0 44 Q220 18 460 36 T920 26 Q1180 14 1440 30 L1440 64 L0 64 Z" fill={`url(#${backLightId})`} className="dark:hidden" />
          <path d="M0 44 Q220 18 460 36 T920 26 Q1180 14 1440 30 L1440 64 L0 64 Z" fill={`url(#${backDarkId})`} className="hidden dark:inline" />

          {/* Snow-dusted evergreens lining the mountain highway */}
          <g opacity="0.92">
            {[940, 995, 1185, 1240, 1365, 1412].map((x, idx) => (
              <g key={x} transform={`translate(${x}, ${idx % 2 === 0 ? 18 : 26})`}>
                <polygon points="9,0 18,16 0,16" fill="#166534" />
                <polygon points="9,8 21,28 -3,28" fill="#14532D" />
                <polygon points="9,0 13,7 5,7" fill="#F8FAFC" opacity="0.9" />
                {isHolidayWreath && idx % 2 === 0 && (
                  <>
                    <circle cx="9" cy="0" r="1.8" fill="#FDE047" className="winter-twinkle" />
                    <circle cx="5" cy="18" r="1.4" fill="#EF4444" className="winter-twinkle" style={{animationDelay: '-0.8s'}} />
                    <circle cx="13" cy="22" r="1.4" fill="#38BDF8" className="winter-twinkle" style={{animationDelay: '-1.6s'}} />
                  </>
                )}
              </g>
            ))}
          </g>

          {/* Snowbank road */}
          <path d="M0 49 L1440 49 L1440 64 L0 64 Z" fill={`url(#${frontLightId})`} className="dark:hidden" />
          <path d="M0 49 L1440 49 L1440 64 L0 64 Z" fill={`url(#${frontDarkId})`} className="hidden dark:inline" />
          <rect x="0" y="51" width="1440" height="10" fill="#475569" opacity="0.22" />
          <line x1="0" y1="56" x2="1440" y2="56" stroke="#F8FAFC" strokeWidth="1" strokeDasharray="16 14" opacity="0.55" />
        </svg>

        {/* Cruising Red Fire Engine (with festive holiday wreath in December) */}
        <div className="seasonal-engine-track absolute bottom-[4px] left-0">
          <FireEngineSvg withWreath={isHolidayWreath} />
        </div>

        {/* Gentle falling snow */}
        {SNOWFLAKES.map((flake) => (
          <span
            key={flake.id}
            className={`absolute -top-2 rounded-full winter-snowflake ${flake.driftClass}`}
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
            }}
          />
        ))}

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] winter-text-scrim" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'new-year-skyline') {
    const bursts = [
      {cx: 760, cy: 20, color: '#FDE047', delay: '0s'},
      {cx: 980, cy: 16, color: '#93C5FD', delay: '-1.5s'},
      {cx: 1180, cy: 22, color: '#FCD34D', delay: '-2.8s'},
      {cx: 1340, cy: 15, color: '#C4B5FD', delay: '-0.8s'},
    ];
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-new-year"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          {/* Stars */}
          {STARS.map((s) => (
            <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fill="#FEF9C3" className="winter-twinkle" style={{animationDelay: s.delay}} />
          ))}

          {/* Tasteful, calm firework blossoms on the right */}
          {bursts.map((b) => (
            <g key={b.cx} className="seasonal-firework" style={{animationDelay: b.delay}}>
              <circle cx={b.cx} cy={b.cy} r="2.2" fill={b.color} />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => {
                const rad = (angle * Math.PI) / 180;
                const x1 = b.cx + Math.cos(rad) * 4;
                const y1 = b.cy + Math.sin(rad) * 4;
                const x2 = b.cx + Math.cos(rad) * 12;
                const y2 = b.cy + Math.sin(rad) * 12;
                return (
                  <line
                    key={angle}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={b.color}
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
          ))}

          {/* Calm silhouette ridge + evergreens */}
          <path d="M0 50 Q260 36 520 46 T1040 42 Q1280 34 1440 48 L1440 64 L0 64 Z" fill="#0F172A" opacity="0.45" />
          <path d="M0 55 Q340 46 680 54 T1440 52 L1440 64 L0 64 Z" fill="#0F172A" opacity="0.68" />
        </svg>

        {/* Soft rising champagne-gold sparkles */}
        {[58, 66, 74, 81, 88, 94].map((pct, i) => (
          <span
            key={pct}
            className="absolute bottom-1 w-1 h-1 rounded-full bg-amber-200 seasonal-sparkle"
            style={{left: `${pct}%`, animationDelay: `${-i * 0.9}s`}}
          />
        ))}

        <div className="absolute inset-y-0 left-0 w-[64%] sm:w-[50%] seasonal-scrim-light-on-dark" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'fire-station-day') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-day"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          {/* Drifting clouds */}
          <g className="seasonal-cloud-1" opacity="0.72">
            <ellipse cx="40" cy="18" rx="22" ry="7" fill="#FFFFFF" />
            <ellipse cx="56" cy="15" rx="16" ry="7" fill="#FFFFFF" />
          </g>
          <g className="seasonal-cloud-2" opacity="0.62">
            <ellipse cx="32" cy="13" rx="18" ry="6" fill="#FFFFFF" />
            <ellipse cx="48" cy="11" rx="12" ry="5" fill="#FFFFFF" />
          </g>

          {/* Warm sun disk right side */}
          <circle cx="1360" cy="16" r="16" fill="#FDE68A" opacity="0.28" />
          <circle cx="1360" cy="16" r="8" fill="#FEF08A" opacity="0.55" />

          {/* Rolling Contra Costa hills */}
          <path d="M0 46 Q280 24 580 40 T1160 28 Q1320 20 1440 34 L1440 64 L0 64 Z" fill="#93C5A3" opacity="0.45" className="dark:opacity-25" />
          <path d="M0 50 L1440 50 L1440 64 L0 64 Z" fill="#CBD5E1" opacity="0.45" className="dark:opacity-25" />
          <line x1="0" y1="56" x2="1440" y2="56" stroke="#F8FAFC" strokeWidth="1" strokeDasharray="16 14" opacity="0.55" />
        </svg>

        <div className="seasonal-engine-track absolute bottom-[4px] left-0">
          <FireEngineSvg withWreath={false} />
        </div>

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] winter-text-scrim" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'autumn-hills') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-autumn"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <circle cx="1310" cy="20" r="18" fill="#F59E0B" opacity="0.22" />
          <path d="M0 44 Q240 20 520 38 T1060 26 Q1260 18 1440 36 L1440 64 L0 64 Z" fill="#D97706" opacity="0.22" />
          {/* Autumn oak trees */}
          {[980, 1020, 1210, 1255, 1385].map((x, idx) => (
            <g key={x} transform={`translate(${x}, ${idx % 2 === 0 ? 22 : 28})`}>
              <rect x="7" y="16" width="3" height="14" fill="#78350F" />
              <circle cx="8.5" cy="12" r="9.5" fill={idx % 2 === 0 ? '#D97706' : '#B45309'} opacity="0.88" />
              <circle cx="13" cy="14" r="6" fill="#DC2626" opacity="0.72" />
            </g>
          ))}
          <path d="M0 50 Q300 40 600 49 T1220 45 Q1340 42 1440 48 L1440 64 L0 64 Z" fill="#92400E" opacity="0.24" />
        </svg>

        {/* Gently drifting autumn leaves */}
        {AUTUMN_LEAVES.map((leaf, i) => (
          <span
            key={leaf.left}
            className="absolute -top-2 rounded-tl-full rounded-br-full seasonal-leaf"
            style={{
              left: leaf.left,
              width: `${leaf.size}px`,
              height: `${leaf.size}px`,
              backgroundColor: leaf.color,
              animationDuration: leaf.duration,
              animationDelay: leaf.delay || `${-i}s`,
            }}
          />
        ))}

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] seasonal-scrim-warm" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'spring-poppies') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-spring"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <g className="seasonal-cloud-1" opacity="0.75">
            <ellipse cx="44" cy="16" rx="24" ry="7" fill="#FFFFFF" />
            <ellipse cx="62" cy="13" rx="15" ry="6" fill="#FFFFFF" />
          </g>
          <path d="M0 44 Q280 22 580 38 T1180 26 Q1320 20 1440 34 L1440 64 L0 64 Z" fill="#4ADE80" opacity="0.28" />
          <path d="M0 50 Q320 38 640 48 T1280 42 Q1380 40 1440 46 L1440 64 L0 64 Z" fill="#22C55E" opacity="0.32" />
          {/* Golden California poppies dotted across the right meadow */}
          {[880, 912, 948, 990, 1040, 1110, 1152, 1198, 1254, 1300, 1358, 1396].map((x, i) => (
            <circle
              key={x}
              cx={x}
              cy={51 + (i % 3) * 3}
              r={2.2 + (i % 2) * 0.7}
              fill="#F59E0B"
              opacity="0.88"
            />
          ))}
        </svg>

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] winter-text-scrim" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'summer-wildfire-watch') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-summer"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <circle cx="1290" cy="24" r="22" fill="#F59E0B" opacity="0.24" />
          <circle cx="1290" cy="24" r="10" fill="#FDE68A" opacity="0.62" />
          {/* Calm Diablo-style golden ridge */}
          <path d="M0 44 Q220 22 460 36 T980 24 Q1220 14 1440 32 L1440 64 L0 64 Z" fill="#D97706" opacity="0.22" />
          <path d="M0 52 Q320 42 640 50 T1300 44 L1440 48 L1440 64 L0 64 Z" fill="#78350F" opacity="0.24" />
        </svg>

        {/* Subtle forestry aviation spotter plane gliding calmly */}
        <div className="seasonal-plane-track absolute top-[12px] left-0">
          <svg viewBox="0 0 40 14" className="w-9 h-3.5 overflow-visible">
            <path d="M4 8 L32 7 Q37 7 38 9 L10 10 Z" fill="#DC2626" />
            <path d="M16 7 L24 2 L28 7 Z" fill="#F8FAFC" />
            <path d="M4 8 L2 3 L7 7 Z" fill="#DC2626" />
            <circle cx="38" cy="8.5" r="1.2" fill="#FEF08A" className="winter-twinkle" />
          </svg>
        </div>

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] seasonal-scrim-warm" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'memorial-calm') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-memorial"
      >
        <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          {/* Two soft, dignified tribute beams rising softly on the right */}
          <rect x="1196" y="0" width="12" height="64" fill="#DBEAFE" opacity="0.32" />
          <rect x="1220" y="0" width="12" height="64" fill="#DBEAFE" opacity="0.32" />
          <path d="M0 54 L1440 54 L1440 64 L0 64 Z" fill="#1E3A8A" opacity="0.22" />
        </svg>

        <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] winter-text-scrim" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  // Default: beloved Christmas / Winter Ski Slopes scene
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none winter-banner-sky"
    >
      <svg viewBox="0 0 1440 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
        <defs>
          <linearGradient id={backLightId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#DCEAF8" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#EEF5FC" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id={frontLightId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#E6F0FA" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id={backDarkId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1E2E4A" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#17243B" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id={frontDarkId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#334B6E" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#1B2A44" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        <g className="winter-stars">
          {STARS.map((s) => (
            <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fill="#FEF9C3" className="winter-twinkle" style={{animationDelay: s.delay}} />
          ))}
        </g>

        <path d="M0 44 Q180 18 390 36 T780 32 T1160 20 Q1310 10 1440 28 L1440 64 L0 64 Z" fill={`url(#${backLightId})`} className="dark:hidden" />
        <path d="M0 44 Q180 18 390 36 T780 32 T1160 20 Q1310 10 1440 28 L1440 64 L0 64 Z" fill={`url(#${backDarkId})`} className="hidden dark:inline" />

        <g className="winter-pines" opacity="0.9">
          <g transform="translate(22, 30)">
            <polygon points="8,0 16,14 0,14" fill="#166534" />
            <polygon points="8,7 18,22 -2,22" fill="#14532D" />
            <polygon points="8,0 12,7 4,7" fill="#F1F5F9" opacity="0.85" />
          </g>
          <g transform="translate(46, 36)">
            <polygon points="6,0 12,11 0,11" fill="#15803D" />
            <polygon points="6,5 14,17 -2,17" fill="#166534" />
            <polygon points="6,0 9,5 3,5" fill="#F8FAFC" opacity="0.85" />
          </g>

          <g transform="translate(960, 14)">
            <rect x="11" y="34" width="4" height="7" fill="#78350F" />
            <polygon points="13,2 25,20 1,20" fill="#15803D" />
            <polygon points="13,10 27,29 -1,29" fill="#166534" />
            <polygon points="13,19 29,37 -3,37" fill="#14532D" />
            <polygon points="13,2 18,9 8,9" fill="#F8FAFC" opacity="0.9" />
            {isHolidayWreath && (
              <>
                <circle cx="13" cy="2" r="2.2" fill="#FACC15" className="winter-twinkle" />
                <circle cx="9" cy="18" r="1.6" fill="#EF4444" className="winter-twinkle" style={{animationDelay: '-0.6s'}} />
                <circle cx="18" cy="22" r="1.5" fill="#FACC15" className="winter-twinkle" style={{animationDelay: '-1.4s'}} />
                <circle cx="11" cy="29" r="1.7" fill="#38BDF8" className="winter-twinkle" style={{animationDelay: '-2.1s'}} />
                <circle cx="20" cy="31" r="1.5" fill="#EF4444" className="winter-twinkle" style={{animationDelay: '-0.9s'}} />
                <circle cx="6" cy="33" r="1.4" fill="#FACC15" className="winter-twinkle" style={{animationDelay: '-1.8s'}} />
              </>
            )}
          </g>

          <g transform="translate(1002, 24)">
            <polygon points="8,0 16,14 0,14" fill="#166534" />
            <polygon points="8,8 19,25 -3,25" fill="#14532D" />
            <polygon points="8,0 12,7 4,7" fill="#F1F5F9" opacity="0.85" />
          </g>

          <g transform="translate(1195, 19)">
            <rect x="9" y="29" width="3.5" height="6" fill="#78350F" />
            <polygon points="10.5,2 21,17 0,17" fill="#15803D" />
            <polygon points="10.5,9 23,26 -2,26" fill="#166534" />
            <polygon points="10.5,16 25,33 -4,33" fill="#14532D" />
            {isHolidayWreath && (
              <>
                <circle cx="10.5" cy="2" r="1.9" fill="#FDE047" className="winter-twinkle" style={{animationDelay: '-1.2s'}} />
                <circle cx="7" cy="19" r="1.5" fill="#EF4444" className="winter-twinkle" style={{animationDelay: '-0.3s'}} />
                <circle cx="15" cy="24" r="1.5" fill="#38BDF8" className="winter-twinkle" style={{animationDelay: '-1.7s'}} />
                <circle cx="10" cy="29" r="1.4" fill="#FACC15" className="winter-twinkle" style={{animationDelay: '-2.5s'}} />
              </>
            )}
          </g>
          <g transform="translate(1232, 28)">
            <polygon points="7,0 14,13 0,13" fill="#15803D" />
            <polygon points="7,7 16,22 -2,22" fill="#14532D" />
            <polygon points="7,0 10.5,6 3.5,6" fill="#F8FAFC" opacity="0.85" />
          </g>
          <g transform="translate(1395, 22)">
            <polygon points="9,0 18,16 0,16" fill="#166534" />
            <polygon points="9,8 21,28 -3,28" fill="#14532D" />
            <polygon points="9,0 13,7 5,7" fill="#F8FAFC" opacity="0.9" />
          </g>
        </g>

        <path d="M0 50 Q260 36 520 47 T1040 42 Q1260 34 1440 48 L1440 64 L0 64 Z" fill={`url(#${frontLightId})`} className="dark:hidden" />
        <path d="M0 50 Q260 36 520 47 T1040 42 Q1260 34 1440 48 L1440 64 L0 64 Z" fill={`url(#${frontDarkId})`} className="hidden dark:inline" />
        <path d="M0 50 Q260 36 520 47 T1040 42 Q1260 34 1440 48" fill="none" className="winter-slope-rim" strokeWidth="1.5" />
      </svg>

      <div className="winter-skier-track winter-skier-1 absolute bottom-[6px] left-0">
        <svg viewBox="0 0 36 28" className="w-8 h-6 overflow-visible">
          <line x1="2" y1="24" x2="31" y2="26" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" className="winter-ski-blade" />
          <path d="M31 26 Q34 25.5 34.5 23.5" fill="none" stroke="#1E293B" strokeWidth="2" strokeLinecap="round" className="winter-ski-blade" />
          <circle cx="5" cy="24" r="1.4" fill="#FFFFFF" opacity="0.85" />
          <circle cx="2" cy="22" r="1" fill="#FFFFFF" opacity="0.7" />
          <line x1="17" y1="16" x2="14" y2="24" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="19" y1="16" x2="21" y2="24.5" stroke="#1E293B" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="16" y1="9" x2="19" y2="17" stroke="#DC2626" strokeWidth="5.2" strokeLinecap="round" />
          <path d="M14 9 Q8 8 4 10" fill="none" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="21" y1="12" x2="8" y2="19" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="15.5" cy="5.5" r="3" fill="#FDE68A" />
          <path d="M12.5 5.2 Q15.5 1 18.8 5 Z" fill="#DC2626" />
          <circle cx="12.2" cy="2.8" r="1.3" fill="#FFFFFF" />
        </svg>
      </div>

      <div className="winter-skier-track winter-skier-2 absolute bottom-[10px] left-0">
        <svg viewBox="0 0 36 28" className="w-7 h-5 overflow-visible">
          <line x1="2" y1="24" x2="31" y2="26" stroke="#0C4A6E" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M31 26 Q34 25.5 34.5 23.5" fill="none" stroke="#0C4A6E" strokeWidth="2" strokeLinecap="round" />
          <circle cx="4" cy="23.5" r="1.3" fill="#FFFFFF" opacity="0.8" />
          <line x1="17" y1="16" x2="14" y2="24" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="19" y1="16" x2="21" y2="24.5" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="16" y1="9" x2="19" y2="17" stroke="#0284C7" strokeWidth="5" strokeLinecap="round" />
          <path d="M14 9 Q9 7.5 4.5 9.5" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
          <line x1="21" y1="12" x2="9" y2="19.5" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="15.5" cy="5.5" r="3" fill="#FDE68A" />
          <path d="M12.5 5.2 Q15.5 1 18.8 5 Z" fill="#15803D" />
          <circle cx="12.2" cy="2.8" r="1.2" fill="#FFFFFF" />
        </svg>
      </div>

      {SNOWFLAKES.map((flake) => (
        <span
          key={flake.id}
          className={`absolute -top-2 rounded-full winter-snowflake ${flake.driftClass}`}
          style={{
            left: flake.left,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        />
      ))}

      <div className="absolute inset-y-0 left-0 w-[62%] sm:w-[48%] winter-text-scrim" />
      <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
    </div>
  );
};
