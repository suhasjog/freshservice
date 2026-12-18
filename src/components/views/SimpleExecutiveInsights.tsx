import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AlertCircle, ChevronDown, ChevronRight, RefreshCw} from 'lucide-react';
import {authorizedFetch} from '../../firebase';
import type {TicketRecord} from '../../types/ticket';
import {normalizeBattalionLabel} from '../../utils/ticketLocation';

interface FacilitiesAiSummaryResponse {
  generatedAt: string;
  model: string;
  summaryBullets: string[];
  recommendations: string[];
}

interface SimpleExecutiveInsightsProps {
  departmentName?: string;
  periodLabel: string;
  previousPeriodLabel: string | null;
  openedCount: number;
  priorOpenedCount: number | null;
  resolvedCount: number;
  priorResolvedCount: number | null;
  openNowCount: number;
  agingBuckets: {
    d0_30: number;
    d31_60: number;
    d61_90: number;
    d90_plus: number;
  };
  periodTickets: TicketRecord[];
  openTickets: TicketRecord[];
  referenceNowMs: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scrubNamesFromText(text: string, personalNames: string[]): string {
  let clean = text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[phone]');

  for (const name of personalNames) {
    if (name.length < 3) continue;
    clean = clean.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'gi'), '[person]');
  }
  return clean.replace(/\s+/g, ' ').trim();
}

function extractStationLabel(t: TicketRecord): string | null {
  if (t.station && t.station.trim()) return t.station.trim();
  const hay = `${t.subject} ${t.description || ''}`;
  const m = hay.match(/\b(?:Station|Stn\.?)\s*#?\s*(\d{1,3}|[A-Z]\d?)\b/i);
  if (m) return `Station ${m[1]}`;
  if (/\bHQ\b|headquarters/i.test(hay)) return 'HQ / Admin';
  return null;
}

function extractBattalionLabel(t: TicketRecord): string | null {
  if (t.battalion && t.battalion.trim()) {
    const normalized = normalizeBattalionLabel(t.battalion);
    if (normalized) return normalized;
  }
  const hay = `${t.station || ''} ${t.subject} ${t.description || ''}`;
  const m = hay.match(/\b(?:Battalion|Batt\.?|Bn\.?)\s*#?\s*(\d{1,2})\b/i);
  if (m) return `Battalion ${m[1]}`;
  return null;
}

export const SimpleExecutiveInsights: React.FC<SimpleExecutiveInsightsProps> = ({
  departmentName = 'Facilities',
  periodLabel,
  previousPeriodLabel,
  openedCount,
  priorOpenedCount,
  resolvedCount,
  priorResolvedCount,
  openNowCount,
  agingBuckets,
  periodTickets,
  openTickets,
  referenceNowMs,
}) => {
  const [summaryData, setSummaryData] = useState<FacilitiesAiSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const requestIdRef = useRef<number>(0);

  const anonymizedDigest = useMemo(() => {
    // Collect staff & requester personal names so every snippet is scrubbed client-side first
    const nameTokens = new Set<string>();
    const collectName = (raw: string | undefined | null) => {
      if (!raw) return;
      const trimmed = raw.trim();
      if (
        !trimmed ||
        trimmed.toLowerCase() === 'unassigned' ||
        trimmed.toLowerCase() === 'employee' ||
        /^facilities\s/i.test(trimmed) ||
        /^agent\s*#/i.test(trimmed) ||
        /^requester\s*#/i.test(trimmed)
      ) {
        return;
      }
      nameTokens.add(trimmed);
      for (const part of trimmed.split(/\s+/)) {
        if (part.length >= 3 && !/^(station|battalion|tech|coordinator|facilities)$/i.test(part)) {
          nameTokens.add(part);
        }
      }
    };

    for (const t of periodTickets) {
      collectName(t.agent);
      collectName(t.requester);
    }
    for (const t of openTickets) {
      collectName(t.agent);
      collectName(t.requester);
    }

    const sortedNames = Array.from(nameTokens).sort((a, b) => b.length - a.length);

    // Station & Battalion counts across current period + open queue
    const stationStats = new Map<
      string,
      {station: string; battalion: string | null; periodCount: number; recent60dCount: number; themes: Record<string, number>}
    >();
    const battalionCounts = new Map<string, number>();

    const classifyIssueTheme = (text: string): string => {
      const lower = text.toLowerCase();
      if (/\b(hvac|a\/c|air\s*cond|thermostat|heating|cooling|condenser|compressor|furnace|ventilation)\b/.test(lower)) {
        return 'HVAC';
      }
      if (/\b(bay\s*door|apparatus\s*door|roll-?up|overhead\s*door|gate|photo-eye|torsion|opener)\b/.test(lower)) {
        return 'Apparatus bay doors & gates';
      }
      if (/\b(plumb|drain|sink|toilet|shower|water\s*heater|leak|pipe|faucet|sewer|grease\s*trap)\b/.test(lower)) {
        return 'Plumbing & water systems';
      }
      if (/\b(electric|generator|breaker|outlet|receptacle|lighting|led|ballast|power|shoreline)\b/.test(lower)) {
        return 'Electrical & generators';
      }
      if (/\b(roof|flashing|ceiling|lock|door\s*closer|floor|paint|window)\b/.test(lower)) {
        return 'Building & structural';
      }
      return 'General maintenance';
    };

    const recordStationHit = (t: TicketRecord, inPeriod: boolean) => {
      const station = extractStationLabel(t);
      const battalion = extractBattalionLabel(t);
      if (battalion && inPeriod) {
        battalionCounts.set(battalion, (battalionCounts.get(battalion) || 0) + 1);
      }
      if (!station) return;
      const existing = stationStats.get(station) || {
        station,
        battalion,
        periodCount: 0,
        recent60dCount: 0,
        themes: {},
      };
      if (!existing.battalion && battalion) existing.battalion = battalion;
      if (inPeriod) existing.periodCount += 1;
      existing.recent60dCount += 1;
      const theme = classifyIssueTheme(`${t.subject} ${t.description || ''}`);
      existing.themes[theme] = (existing.themes[theme] || 0) + 1;
      stationStats.set(station, existing);
    };

    for (const t of periodTickets) {
      recordStationHit(t, true);
    }
    const seenIds = new Set(periodTickets.map((t) => t.id));
    for (const t of openTickets) {
      if (seenIds.has(t.id)) continue;
      const ageDays = (referenceNowMs - new Date(t.createdAt).getTime()) / (24 * 3600_000);
      if (ageDays <= 62) {
        recordStationHit(t, false);
      }
    }

    const topStations = Array.from(stationStats.values())
      .sort((a, b) => b.periodCount - a.periodCount || b.recent60dCount - a.recent60dCount)
      .slice(0, 6)
      .map((s) => {
        const repeatIssues = Object.entries(s.themes)
          .filter(([, count]) => count >= 2)
          .sort((a, b) => b[1] - a[1])
          .map(([theme, count]) => `${theme} (${count})`);
        return {
          station: s.station,
          battalion: s.battalion,
          ticketsThisPeriod: s.periodCount,
          ticketsLast60Days: s.recent60dCount,
          repeatIssues,
        };
      });

    const topBattalions = Array.from(battalionCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([battalion, count]) => ({battalion, count}));

    const agingOver60Tickets = openTickets
      .filter((t) => (referenceNowMs - new Date(t.createdAt).getTime()) / (24 * 3600_000) > 60)
      .slice(0, 12)
      .map((t) => ({
        ageDays: Math.round((referenceNowMs - new Date(t.createdAt).getTime()) / (24 * 3600_000)),
        station: extractStationLabel(t),
        status: t.status,
        summary: scrubNamesFromText(`${t.subject}${t.description ? ` — ${t.description}` : ''}`, sortedNames).slice(
          0,
          180
        ),
      }));

    const samplePeriodDescriptions = periodTickets.slice(0, 28).map((t) => ({
      station: extractStationLabel(t),
      battalion: extractBattalionLabel(t),
      text: scrubNamesFromText(`${t.subject}${t.description ? ` — ${t.description}` : ''}`, sortedNames).slice(
        0,
        180
      ),
    }));

    const backlogNetChange = openedCount - resolvedCount;

    return {
      departmentName,
      periodLabel,
      previousPeriodLabel,
      openedThisPeriod: openedCount,
      openedPriorPeriod: priorOpenedCount,
      resolvedThisPeriod: resolvedCount,
      resolvedPriorPeriod: priorResolvedCount,
      backlogNetChange,
      backlogDirection:
        backlogNetChange > 0
          ? `grew by ${backlogNetChange}`
          : backlogNetChange < 0
            ? `shrank by ${Math.abs(backlogNetChange)}`
            : 'held steady (0 net change)',
      openNowTotal: openNowCount,
      openOver60DaysCount: agingBuckets.d61_90 + agingBuckets.d90_plus,
      open61To90DaysCount: agingBuckets.d61_90,
      open90PlusDaysCount: agingBuckets.d90_plus,
      topStations,
      topBattalions,
      agingOver60Tickets,
      samplePeriodDescriptions,
    };
  }, [
    departmentName,
    periodLabel,
    previousPeriodLabel,
    openedCount,
    priorOpenedCount,
    resolvedCount,
    priorResolvedCount,
    openNowCount,
    agingBuckets,
    periodTickets,
    openTickets,
    referenceNowMs,
  ]);

  const digestKey = useMemo(() => JSON.stringify(anonymizedDigest), [anonymizedDigest]);

  const fetchSummary = useCallback(
    async (forceRefresh: boolean) => {
      const reqId = ++requestIdRef.current;
      if (!forceRefresh) {
        setSummaryData(null);
      }
      setLoading(true);
      setError(null);

      try {
        const res = await authorizedFetch('/api/facilities-ai-summary', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            forceRefresh,
            digest: anonymizedDigest,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as Partial<FacilitiesAiSummaryResponse> & {
          summary?: string;
          error?: string;
        };
        if (reqId !== requestIdRef.current) return;

        const bullets = Array.isArray(data.summaryBullets) ? data.summaryBullets : [];
        const recos = Array.isArray(data.recommendations) ? data.recommendations : [];
        const hasContent =
          bullets.length > 0 || recos.length > 0 || (typeof data.summary === 'string' && data.summary.trim().length > 0);

        if (!res.ok || !hasContent) {
          throw new Error(data.error || `Unable to generate AI summary (${res.status}).`);
        }

        setSummaryData({
          generatedAt: data.generatedAt || new Date().toISOString(),
          model: data.model || 'gemini',
          summaryBullets:
            bullets.length > 0
              ? bullets
              : data.summary
                ? [data.summary.trim()]
                : [],
          recommendations: recos,
        });
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(
          err instanceof Error ? err.message : `Unable to generate ${departmentName} AI summary.`
        );
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [anonymizedDigest, departmentName]
  );

  useEffect(() => {
    void fetchSummary(false);
  }, [digestKey, fetchSummary]);

  return (
    <section
      aria-label="Summary and recommendations"
      className="bg-md-surface-lowest border border-md-outline-variant/75 rounded-2xl px-5 py-3.5 sm:px-6 sm:py-4"
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          aria-controls="facilities-ai-summary-body"
          className="flex items-center justify-between gap-2 text-left min-w-0 flex-1 py-0.5 rounded-lg hover:text-md-primary transition-colors cursor-pointer group"
        >
          <span className="flex items-center gap-2 min-w-0">
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-primary shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-primary shrink-0" />
            )}
            <h2 className="text-sm sm:text-base font-display font-semibold text-md-on-surface group-hover:text-md-primary transition-colors truncate">
              Summary and recommendations
            </h2>
          </span>
          {!isExpanded && (
            <span className="text-xs font-medium text-md-on-surface-variant group-hover:text-md-primary shrink-0">
              {loading && !summaryData ? 'Preparing…' : 'Show'}
            </span>
          )}
        </button>

        {isExpanded && (
          <button
            type="button"
            onClick={() => void fetchSummary(true)}
            disabled={loading}
            aria-label="Refresh AI summary"
            title="Regenerate summary"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-lg transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Updating…' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {isExpanded && (
        <div id="facilities-ai-summary-body" className="mt-3 space-y-3">
          {loading && !summaryData ? (
            <div className="space-y-2 py-1 animate-pulse" aria-busy="true">
              <div className="h-3.5 bg-md-surface-container rounded w-11/12" />
              <div className="h-3.5 bg-md-surface-container rounded w-4/5" />
              <div className="h-3.5 bg-md-surface-container rounded w-3/4" />
            </div>
          ) : error ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-md-error-container/50 border border-md-error/30 px-4 py-3 text-xs sm:text-sm text-md-on-error-container">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-md-error shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchSummary(true)}
                className="px-3 py-1 text-xs font-semibold bg-md-surface-lowest text-md-on-surface border border-md-outline-variant rounded-lg hover:bg-md-surface-container cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {summaryData && summaryData.summaryBullets.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
                    Summary
                  </h3>
                  <ul className="list-disc pl-4 space-y-1 text-sm text-md-on-surface leading-snug">
                    {summaryData.summaryBullets.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {summaryData && summaryData.recommendations.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant">
                    Recommendations
                  </h3>
                  <ul className="list-disc pl-4 space-y-1 text-sm text-md-on-surface leading-snug">
                    {summaryData.recommendations.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <p className="text-xs text-md-on-surface-variant">
            Written by AI from ticket descriptions, requester station and battalion, and opened vs.
            resolved trends. Staff and requester names are removed first.
          </p>
        </div>
      )}
    </section>
  );
};
