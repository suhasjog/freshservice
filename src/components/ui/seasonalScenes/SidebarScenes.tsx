import React, {useId} from 'react';
import type {SidebarSceneId} from '../../../utils/seasonalTheme';

interface SidebarSceneProps {
  scene: SidebarSceneId;
  edgeClass: string;
  isHolidayWreath?: boolean;
}

const SIDEBAR_SNOWFLAKES = [
  {id: 1, left: '8%', size: 2.3, duration: '7.8s', delay: '-1.4s', opacity: 0.72, driftClass: 'winter-snow-fall-a'},
  {id: 2, left: '22%', size: 1.8, duration: '9.5s', delay: '-4.8s', opacity: 0.55, driftClass: 'winter-snow-fall-b'},
  {id: 3, left: '36%', size: 2.6, duration: '8.2s', delay: '-2.5s', opacity: 0.68, driftClass: 'winter-snow-fall-a'},
  {id: 4, left: '52%', size: 1.9, duration: '10.3s', delay: '-6.0s', opacity: 0.52, driftClass: 'winter-snow-fall-b'},
  {id: 5, left: '66%', size: 2.5, duration: '7.6s', delay: '-0.9s', opacity: 0.75, driftClass: 'winter-snow-fall-a'},
  {id: 6, left: '79%', size: 2.0, duration: '9.1s', delay: '-3.7s', opacity: 0.6, driftClass: 'winter-snow-fall-b'},
  {id: 7, left: '91%', size: 2.4, duration: '8.6s', delay: '-5.2s', opacity: 0.72, driftClass: 'winter-snow-fall-a'},
];

const SIDEBAR_STARS = [
  {cx: 28, cy: 10, r: 1.1, delay: '-0.5s'},
  {cx: 84, cy: 14, r: 1.2, delay: '-1.8s'},
  {cx: 148, cy: 9, r: 1.0, delay: '-2.7s'},
  {cx: 204, cy: 12, r: 1.3, delay: '-1.1s'},
  {cx: 244, cy: 8, r: 1.0, delay: '-0.2s'},
];

export const SeasonalSidebarScene: React.FC<SidebarSceneProps> = ({
  scene,
  edgeClass,
  isHolidayWreath = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const backLightId = `ss-bl-${uid}`;
  const frontLightId = `ss-fl-${uid}`;
  const backDarkId = `ss-bd-${uid}`;
  const frontDarkId = `ss-fd-${uid}`;
  const glowAId = `ss-ga-${uid}`;
  const glowBId = `ss-gb-${uid}`;

  if (scene === 'station-bay') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-fire-pride"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
          </defs>

          <path d="M0 54 L264 54 L264 64 L0 64 Z" fill="#94A3B8" opacity="0.24" />

          {/* Compact brick-and-cream Firehouse Station Bay */}
          <g transform="translate(184, 18)">
            <ellipse cx="26" cy="28" rx="22" ry="11" fill={`url(#${glowAId})`} />
            <rect x="6" y="12" width="40" height="24" rx="1" fill="#B91C1C" />
            {/* Roof cornice */}
            <rect x="3" y="9" width="46" height="4" rx="1" fill="#F1F5F9" />
            {/* Bay door */}
            <rect x="14" y="18" width="24" height="18" rx="1" fill="#E2E8F0" stroke="#991B1B" strokeWidth="1" />
            <line x1="14" y1="23" x2="38" y2="23" stroke="#94A3B8" strokeWidth="0.7" />
            <line x1="14" y1="28" x2="38" y2="28" stroke="#94A3B8" strokeWidth="0.7" />
            {/* Tiny golden Maltese cross accent above bay */}
            <circle cx="26" cy="14.8" r="2.1" fill="#FACC15" className="winter-twinkle" />
            {/* Side lanterns */}
            <circle cx="10" cy="21" r="1.4" fill="#FDE047" className="winter-twinkle" style={{animationDelay: '-0.8s'}} />
            <circle cx="42" cy="21" r="1.4" fill="#FDE047" className="winter-twinkle" style={{animationDelay: '-1.6s'}} />
            {isHolidayWreath && (
              <g transform="translate(26, 26)">
                <circle cx="0" cy="0" r="3.4" fill="none" stroke="#15803D" strokeWidth="1.9" />
                <circle cx="0" cy="-3.1" r="1" fill="#EF4444" />
              </g>
            )}
          </g>
        </svg>

        <div className="absolute inset-y-0 left-0 w-[74%] winter-text-scrim-sidebar" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'fire-helmet-glow') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-fire-pride"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx="216" cy="36" r="26" fill={`url(#${glowAId})`} className="seasonal-beacon" />

          {/* Clean stylized Firefighter Helmet silhouette */}
          <g transform="translate(192, 16)">
            {/* Back brim slope */}
            <path d="M4 29 Q14 27 24 27 Q36 27 44 23 L46 27 Q34 32 10 33 Z" fill="#991B1B" />
            {/* Main dome */}
            <path d="M10 27 Q11 9 25 9 Q37 9 38 25 Z" fill="#DC2626" />
            {/* Center crest ridge */}
            <path d="M22 9 Q25 4 28 9 L26 26 L22 26 Z" fill="#B91C1C" />
            {/* Golden front shield */}
            <path d="M31 14 L38 14 L39 22 Q35 25 31 22 Z" fill="#FACC15" stroke="#B45309" strokeWidth="0.7" />
            <circle cx="35" cy="18.5" r="1.4" fill="#B91C1C" />
            {/* Subtle highlight shimmer */}
            <path d="M15 21 Q16 14 21 12" fill="none" stroke="#FEE2E2" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
          </g>
        </svg>

        {/* Subtle rising golden dust motes */}
        {[72, 80, 88].map((pct, i) => (
          <span
            key={pct}
            className="absolute bottom-2 w-1 h-1 rounded-full bg-amber-400 seasonal-sparkle"
            style={{left: `${pct}%`, animationDelay: `${-i * 1.4}s`}}
          />
        ))}

        <div className="absolute inset-y-0 left-0 w-[72%] winter-text-scrim-sidebar" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'new-year-lanterns') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-new-year"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          {SIDEBAR_STARS.map((s) => (
            <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fill="#FEF9C3" className="winter-twinkle" style={{animationDelay: s.delay}} />
          ))}
          {/* Hanging warm gold lanterns on the right */}
          {[206, 226, 246].map((x, i) => (
            <g key={x}>
              <line x1={x} y1="0" x2={x} y2={18 + (i % 2) * 8} stroke="#CBD5E1" strokeWidth="0.8" opacity="0.75" />
              <rect x={x - 4} y={18 + (i % 2) * 8} width="8" height="11" rx="2" fill="#FDE047" opacity="0.92" className="winter-twinkle" style={{animationDelay: `${-i * 0.9}s`}} />
              <rect x={x - 3} y={16.5 + (i % 2) * 8} width="6" height="2" rx="0.5" fill="#B45309" />
            </g>
          ))}
          <path d="M0 54 Q90 48 180 54 T264 52 L264 64 L0 64 Z" fill="#0F172A" opacity="0.55" />
        </svg>

        <div className="absolute inset-y-0 left-0 w-[76%] seasonal-scrim-sidebar-dark" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'autumn-lantern') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-autumn"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FDE047" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Hanging autumn branch */}
          <path d="M180 0 Q218 14 264 10" fill="none" stroke="#78350F" strokeWidth="2.2" />
          <circle cx="204" cy="12" r="4.5" fill="#D97706" opacity="0.88" />
          <circle cx="222" cy="10" r="4" fill="#DC2626" opacity="0.8" />
          <circle cx="240" cy="14" r="4.5" fill="#B45309" opacity="0.88" />
          {/* Warm porch lantern */}
          <circle cx="228" cy="36" r="16" fill={`url(#${glowAId})`} className="seasonal-beacon" />
          <line x1="228" y1="12" x2="228" y2="27" stroke="#451A03" strokeWidth="1" />
          <rect x="223" y="27" width="10" height="14" rx="1.5" fill="#FDE68A" stroke="#78350F" strokeWidth="1.2" />
          <rect x="221.5" y="25.5" width="13" height="2" rx="0.6" fill="#451A03" />
          <rect x="221.5" y="41" width="13" height="2" rx="0.6" fill="#451A03" />
        </svg>

        <div className="absolute inset-y-0 left-0 w-[72%] seasonal-scrim-warm" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'spring-blossom') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-spring"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <circle cx="232" cy="16" r="14" fill="#FDE68A" opacity="0.34" />
          <circle cx="232" cy="16" r="6.5" fill="#FEF08A" opacity="0.72" />
          <path d="M0 50 Q88 38 176 48 T264 44 L264 64 L0 64 Z" fill="#22C55E" opacity="0.34" />
          {[190, 206, 224, 240, 254].map((x, i) => (
            <circle key={x} cx={x} cy={50 + (i % 2) * 3} r="2.2" fill="#F59E0B" />
          ))}
        </svg>

        <div className="absolute inset-y-0 left-0 w-[72%] winter-text-scrim-sidebar" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'summer-lookout') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-summer"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
          </defs>

          <path d="M0 48 Q120 34 264 44 L264 64 L0 64 Z" fill="#92400E" opacity="0.28" />
          {/* Hillside Fire Lookout Tower */}
          <g transform="translate(206, 16)">
            <circle cx="15" cy="9" r="14" fill={`url(#${glowAId})`} className="seasonal-beacon" />
            <line x1="9" y1="36" x2="12" y2="14" stroke="#451A03" strokeWidth="1.5" />
            <line x1="21" y1="36" x2="18" y2="14" stroke="#451A03" strokeWidth="1.5" />
            <line x1="10" y1="26" x2="20" y2="26" stroke="#451A03" strokeWidth="1" />
            <rect x="8" y="6" width="14" height="9" rx="0.8" fill="#F8FAFC" stroke="#78350F" strokeWidth="1" />
            <rect x="10" y="8" width="10" height="4" fill="#FDE047" />
            <polygon points="15,1 25,6.5 5,6.5" fill="#991B1B" />
          </g>
        </svg>

        <div className="absolute inset-y-0 left-0 w-[72%] seasonal-scrim-warm" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  if (scene === 'memorial-candle') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none seasonal-sky-memorial"
      >
        <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
          <defs>
            <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="222" cy="28" r="14" fill={`url(#${glowAId})`} className="seasonal-beacon" />
          <rect x="218" y="34" width="8" height="20" rx="1" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="0.6" />
          <ellipse cx="222" cy="30" rx="2" ry="4" fill="#F59E0B" />
          <ellipse cx="222" cy="31" rx="1" ry="2.2" fill="#FEF08A" />
          <path d="M0 54 L264 54 L264 64 L0 64 Z" fill="#1E3A8A" opacity="0.24" />
        </svg>

        <div className="absolute inset-y-0 left-0 w-[72%] winter-text-scrim-sidebar" />
        <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
      </div>
    );
  }

  // Default: beloved Cozy Holiday Cabin & Flying Sleigh scene
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none winter-cabin-sky"
    >
      <svg viewBox="0 0 264 64" preserveAspectRatio="xMidYMax slice" className="w-full h-full absolute inset-0">
        <defs>
          <linearGradient id={backLightId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#DCE6F2" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#F2F6FB" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id={frontLightId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#E9F0F8" stopOpacity="0.99" />
          </linearGradient>
          <linearGradient id={backDarkId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1C2C42" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#152236" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id={frontDarkId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2F4663" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#18273D" stopOpacity="0.97" />
          </linearGradient>
          <radialGradient id={glowAId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.7" />
            <stop offset="60%" stopColor="#F59E0B" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={glowBId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FEF9C3" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="winter-stars">
          {SIDEBAR_STARS.map((s) => (
            <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fill="#FEF9C3" className="winter-twinkle" style={{animationDelay: s.delay}} />
          ))}
        </g>

        <circle cx="242" cy="14" r="14" fill={`url(#${glowBId})`} />
        <path d="M244 7.5 A6.5 6.5 0 1 0 247.5 19.2 A5.3 5.3 0 1 1 244 7.5 Z" fill="#FEF3C7" opacity="0.92" />

        <path d="M0 47 Q80 34 156 44 T264 38 L264 64 L0 64 Z" fill={`url(#${backLightId})`} className="dark:hidden" />
        <path d="M0 47 Q80 34 156 44 T264 38 L264 64 L0 64 Z" fill={`url(#${backDarkId})`} className="hidden dark:inline" />

        <g transform="translate(190, 26)">
          <ellipse cx="22" cy="24" rx="22" ry="12" fill={`url(#${glowAId})`} />
          <rect x="30" y="2" width="5" height="9" rx="0.6" fill="#7C2D12" />
          <rect x="29" y="1" width="7" height="2" rx="0.8" fill="#F8FAFC" />
          <circle cx="32.5" cy="-1" r="2.2" fill="#E2E8F0" className="winter-smoke-1" />
          <circle cx="33.5" cy="-3" r="1.8" fill="#F1F5F9" className="winter-smoke-2" />
          <rect x="8" y="13" width="28" height="17" rx="1" fill="#92400E" />
          <rect x="8" y="13" width="28" height="17" rx="1" fill="#78350F" opacity="0.35" />
          <polygon points="22,1 39,14 5,14" fill="#991B1B" />
          <path d="M4 14 Q13 7 22 1 Q31 7 40 14 Q36 16 32 13.5 Q27 16 22 13.5 Q17 16 12 13.5 Q8 16 4 14 Z" fill="#F8FAFC" />
          <circle cx="9" cy="15.2" r="1.05" fill="#FACC15" className="winter-twinkle" />
          <circle cx="15" cy="15.6" r="1.05" fill="#EF4444" className="winter-twinkle" style={{animationDelay: '-0.6s'}} />
          <circle cx="22" cy="15.2" r="1.05" fill="#34D399" className="winter-twinkle" style={{animationDelay: '-1.3s'}} />
          <circle cx="29" cy="15.6" r="1.05" fill="#38BDF8" className="winter-twinkle" style={{animationDelay: '-2.0s'}} />
          <circle cx="35" cy="15.2" r="1.05" fill="#FACC15" className="winter-twinkle" style={{animationDelay: '-0.9s'}} />
          <rect x="19" y="20" width="6.5" height="10" rx="0.8" fill="#451A03" />
          <circle cx="22.25" cy="23.8" r="1.8" fill="none" stroke="#16A34A" strokeWidth="1.2" />
          <circle cx="22.25" cy="22.2" r="0.6" fill="#EF4444" />
          <rect x="11" y="19" width="5.5" height="5.5" rx="0.6" fill="#FDE047" />
          <line x1="13.75" y1="19" x2="13.75" y2="24.5" stroke="#78350F" strokeWidth="0.7" />
          <line x1="11" y1="21.75" x2="16.5" y2="21.75" stroke="#78350F" strokeWidth="0.7" />
          <rect x="28" y="19" width="5.5" height="5.5" rx="0.6" fill="#FDE047" />
          <line x1="30.75" y1="19" x2="30.75" y2="24.5" stroke="#78350F" strokeWidth="0.7" />
          <line x1="28" y1="21.75" x2="33.5" y2="21.75" stroke="#78350F" strokeWidth="0.7" />
        </g>

        <g transform="translate(174, 48)">
          <rect x="0" y="2" width="9" height="7" rx="0.8" fill="#DC2626" />
          <rect x="3.7" y="2" width="1.6" height="7" fill="#FACC15" />
          <rect x="0" y="4.8" width="9" height="1.5" fill="#FACC15" />
          <path d="M4.5 2 C2.8 -0.2, 1.8 1.5, 4.5 2 C7.2 1.5, 6.2 -0.2, 4.5 2 Z" fill="#FACC15" />
        </g>

        <path d="M0 55 Q86 48 168 54 T264 51 L264 64 L0 64 Z" fill={`url(#${frontLightId})`} className="dark:hidden" />
        <path d="M0 55 Q86 48 168 54 T264 51 L264 64 L0 64 Z" fill={`url(#${frontDarkId})`} className="hidden dark:inline" />
        <path d="M0 55 Q86 48 168 54 T264 51" fill="none" className="winter-slope-rim" strokeWidth="1.3" />
      </svg>

      <div className="winter-sleigh-track absolute top-[5px] left-0">
        <svg viewBox="0 0 64 18" className="w-14 h-4 overflow-visible">
          <circle cx="2" cy="12" r="0.9" fill="#FDE047" opacity="0.65" />
          <circle cx="6" cy="10" r="0.7" fill="#FEF9C3" opacity="0.5" />
          <circle cx="10" cy="13" r="0.8" fill="#FACC15" opacity="0.7" />
          <path d="M13 14 L25 14 Q28 14 28.5 11.5" fill="none" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M14 9 L16 12.5 L25 12.5 L26.5 9.5 Q24 9.5 22 10.5 L14 9 Z" fill="#B91C1C" />
          <circle cx="19" cy="7.5" r="2" fill="#DC2626" />
          <circle cx="17.2" cy="6.2" r="0.8" fill="#FFFFFF" />
          <path d="M26 10 Q32 9 37 10" fill="none" stroke="#78350F" strokeWidth="0.7" opacity="0.8" />
          <g transform="translate(36, 6)">
            <ellipse cx="4.5" cy="5.5" rx="3.5" ry="1.8" fill="#78350F" />
            <line x1="2.5" y1="7" x2="1.5" y2="9.5" stroke="#78350F" strokeWidth="1" strokeLinecap="round" />
            <line x1="6.5" y1="7" x2="7.5" y2="9.5" stroke="#78350F" strokeWidth="1" strokeLinecap="round" />
            <circle cx="8" cy="3.2" r="1.4" fill="#78350F" />
            <path d="M7.5 2 L6.5 0.2 M8.4 2 L9.5 0.5" stroke="#451A03" strokeWidth="0.7" strokeLinecap="round" />
          </g>
          <g transform="translate(49, 5)">
            <ellipse cx="4.5" cy="5.5" rx="3.5" ry="1.8" fill="#92400E" />
            <line x1="2.5" y1="7" x2="1.5" y2="9.5" stroke="#92400E" strokeWidth="1" strokeLinecap="round" />
            <line x1="6.5" y1="7" x2="7.5" y2="9.5" stroke="#92400E" strokeWidth="1" strokeLinecap="round" />
            <circle cx="8" cy="3.2" r="1.4" fill="#92400E" />
            <path d="M7.5 2 L6.5 0.2 M8.4 2 L9.5 0.5" stroke="#451A03" strokeWidth="0.7" strokeLinecap="round" />
            <circle cx="9.6" cy="3.4" r="1.1" fill="#EF4444" className="winter-twinkle" />
          </g>
        </svg>
      </div>

      {SIDEBAR_SNOWFLAKES.map((flake) => (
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

      <div className="absolute inset-y-0 left-0 w-[76%] winter-text-scrim-sidebar" />
      <div className={`${edgeClass} absolute inset-x-0 bottom-0 h-[2px]`} />
    </div>
  );
};
