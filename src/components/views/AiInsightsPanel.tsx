import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {RefreshCw} from 'lucide-react';
import type {Granularity, PeriodBucket, TicketRecord} from '../../types/ticket';
import {
  buildAgentWorkloadMatrix,
  buildCategoryBreakdowns,
  buildPriorityBreakdowns,
  percentile,
} from '../../utils/analytics';

interface AiBottleneck {
  title: string;
  detail: string;
  severity: 'critical' | 'warning' | 'info' | string;
}

interface AiInsightsResponse {
  generatedAt: string;
  executiveSummary: string;
  trends: string[];
  bottlenecks: AiBottleneck[];
  recommendedActions: string[];
}

interface AiInsightsPanelProps {
  tickets: TicketRecord[];
  buckets: PeriodBucket[];
  granularity: Granularity;
  activeScopeLabel: string;
  isInitialSyncing?: boolean;
}

export const AiInsightsPanel: React.FC<AiInsightsPanelProps> = ({
  tickets,
  buckets,
  granularity,
  activeScopeLabel,
  isInitialSyncing = false,
}) => {
  const [insights, setInsights] = useState<AiInsightsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analyzedSignature, setAnalyzedSignature] = useState<string | null>(null);
  const hasAutoRunRef = useRef(false);

  const digest = useMemo(() => {
    const total = tickets.length;
    const resolved = tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed');
    const open = tickets.filter((t) => t.status === 'Open' || t.status === 'Pending');
    const breached = tickets.filter((t) => t.slaBreached);
    const resHrs = resolved.map((t) => t.resolutionHours).filter((h): h is number => h !== null);
    const frMins = tickets
      .map((t) => (t.firstResponseHours !== null ? t.firstResponseHours * 60 : null))
      .filter((m): m is number => m !== null);

    const categories = buildCategoryBreakdowns(tickets).slice(0, 6).map((c) => ({
      category: c.category,
      count: c.count,
      sharePct: c.sharePct,
      medianResolutionHours: c.medianResolutionHours,
      slaCompliancePct: c.slaCompliancePct,
      slaBreachedCount: c.slaBreachedCount,
    }));

    const priorities = buildPriorityBreakdowns(tickets).map((p) => ({
      priority: p.priority,
      count: p.count,
      slaTargetHours: p.slaTargetHours,
      medianResolutionHours: p.medianResolutionHours,
      p90ResolutionHours: p.p90ResolutionHours,
      slaCompliancePct: p.slaCompliancePct,
      breachedCount: p.breachedCount,
    }));

    const recentPeriods = buckets.slice(-6).map((b) => ({
      period: b.label,
      created: b.createdCount,
      resolved: b.resolvedCount,
      openBacklog: b.openBacklogCount,
      medianResolutionHours: b.medianResolutionHours,
      slaCompliancePct: b.slaCompliancePct,
    }));

    const agentWorkload = buildAgentWorkloadMatrix(tickets);
    const topAgents = agentWorkload.agents.slice(0, 6).map((a) => ({
      agent: a.agent,
      group: a.group,
      totalTickets: a.totalTickets,
      avgWeeklyTickets: a.avgWeeklyTickets,
      overallSlaPct: a.overallSlaPct,
      medianResolutionHours: a.medianResolutionHours,
    }));

    const sampleBreachedSubjects = breached.slice(0, 5).map((t) => ({
      id: t.id,
      subject: t.subject.slice(0, 80),
      category: t.category,
      priority: t.priority,
      status: t.status,
      resolutionHours: t.resolutionHours,
    }));

    return {
      scope: activeScopeLabel,
      granularity,
      summary: {
        totalTickets: total,
        resolvedCount: resolved.length,
        openBacklogCount: open.length,
        slaBreachedCount: breached.length,
        slaCompliancePct: total > 0 ? Number((((total - breached.length) / total) * 100).toFixed(1)) : 100,
        medianResolutionHours: Number(percentile(resHrs, 0.5).toFixed(2)),
        p90ResolutionHours: Number(percentile(resHrs, 0.9).toFixed(2)),
        medianFirstResponseMinutes: Math.round(percentile(frMins, 0.5)),
        reopenedCount: tickets.filter((t) => t.reopenedCount > 0).length,
      },
      categories,
      priorities,
      recentPeriods,
      agentBalanceScorePct: agentWorkload.balanceScorePct,
      topAgents,
      sampleBreachedTickets: sampleBreachedSubjects,
    };
  }, [tickets, buckets, granularity, activeScopeLabel]);

  const currentSignature = `${activeScopeLabel}|${granularity}|${tickets.length}|${tickets[0]?.id ?? 0}|${digest.summary.slaBreachedCount}`;
  const isStale = Boolean(analyzedSignature && analyzedSignature !== currentSignature);
  const cacheStorageKey = `freshops_ai_insights_${currentSignature}`;

  // Restore cached insights if available for this exact scope & dataset
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(cacheStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as AiInsightsResponse;
        if (parsed && parsed.executiveSummary) {
          setInsights(parsed);
          setAnalyzedSignature(currentSignature);
          setErrorMsg(null);
          hasAutoRunRef.current = true;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }, [cacheStorageKey, currentSignature]);

  const runAnalysis = useCallback(
    async (options?: {signal?: AbortSignal; forceRefresh?: boolean}) => {
      if (tickets.length === 0) {
        setInsights(null);
        setErrorMsg(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const response = await fetch('/api/ai-insights', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({digest, forceRefresh: Boolean(options?.forceRefresh)}),
          signal: options?.signal,
        });
        const rawText = await response.text();
        let data: (AiInsightsResponse & {error?: string}) | null = null;
        try {
          data = JSON.parse(rawText) as AiInsightsResponse & {error?: string};
        } catch {
          data = null;
        }

        if (!data) {
          throw new Error(
            `AI Insights endpoint returned an unexpected response (HTTP ${response.status}). Please retry in a moment.`
          );
        }

        if (!response.ok) {
          throw new Error(data.error || `Unable to generate AI insights (HTTP ${response.status}).`);
        }
        setInsights(data);
        setAnalyzedSignature(currentSignature);
        try {
          sessionStorage.setItem(cacheStorageKey, JSON.stringify(data));
        } catch {
          // Ignore storage quota errors
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to generate AI insights.');
      } finally {
        setLoading(false);
      }
    },
    [digest, tickets.length, currentSignature, cacheStorageKey]
  );

  // Auto-generate once when initial Freshservice sync finishes and no cached briefing exists
  useEffect(() => {
    if (isInitialSyncing || hasAutoRunRef.current || tickets.length === 0) return;
    try {
      if (sessionStorage.getItem(cacheStorageKey)) {
        hasAutoRunRef.current = true;
        return;
      }
    } catch {
      // Ignore storage read errors
    }
    hasAutoRunRef.current = true;
    const controller = new AbortController();
    runAnalysis({signal: controller.signal});
    return () => controller.abort();
  }, [isInitialSyncing, runAnalysis, tickets.length, cacheStorageKey]);

  const severityLabel = (sev: string) => {
    const s = sev.toLowerCase();
    if (s === 'critical') return 'Critical';
    if (s === 'warning') return 'Watchlist';
    return 'Observation';
  };

  const severityColor = (sev: string) => {
    const s = sev.toLowerCase();
    if (s === 'critical') return 'text-red-700 dark:text-red-400';
    if (s === 'warning') return 'text-amber-700 dark:text-amber-400';
    return 'text-sky-700 dark:text-sky-400';
  };

  return (
    <section
      aria-label="AI Insights executive summary"
      className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            AI Insights
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            Scope: {activeScopeLabel} · {tickets.length} tickets · {granularity} cadence
            {insights?.generatedAt
              ? ` · Updated ${new Date(insights.generatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isStale && !loading && (
            <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              Filters updated — refresh to re-analyze
            </span>
          )}
          <button
            type="button"
            disabled={loading || tickets.length === 0}
            onClick={() => runAnalysis({forceRefresh: true})}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white rounded-lg hover:bg-sky-800 dark:hover:bg-sky-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Analyzing...' : insights ? 'Refresh Analysis' : 'Generate AI Summary'}
          </button>
        </div>
      </div>

      {tickets.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          No tickets match the current filter selection. Adjust or reset filters to generate AI Insights.
        </div>
      ) : (loading || isInitialSyncing) && !insights ? (
        <div className="space-y-4 animate-pulse" aria-busy="true">
          <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-5/6" />
          <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-3/4" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
            <div className="h-24 bg-slate-100 dark:bg-slate-800 rounded-lg" />
            <div className="h-24 bg-slate-100 dark:bg-slate-800 rounded-lg" />
            <div className="h-24 bg-slate-100 dark:bg-slate-800 rounded-lg" />
          </div>
        </div>
      ) : errorMsg ? (
        <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-red-800 dark:text-red-200">
            <span className="font-semibold">Analysis unavailable:</span> {errorMsg}
          </div>
          <button
            type="button"
            onClick={() => runAnalysis({forceRefresh: true})}
            className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-md hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : insights ? (
        <div className="space-y-5">
          {/* Executive Summary */}
          <div className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed max-w-4xl">
            {insights.executiveSummary}
          </div>

          {/* 3-Column Structured Synthesis: Trends / Bottlenecks / Recommended Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2.5">
                Performance Trends
              </h3>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {insights.trends.map((trend, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="font-mono text-slate-400 dark:text-slate-500 shrink-0">0{idx + 1}.</span>
                    <span>{trend}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2.5">
                Identified Bottlenecks
              </h3>
              <div className="space-y-2.5">
                {insights.bottlenecks.map((b, idx) => (
                  <div key={idx} className="text-xs leading-relaxed">
                    <div className="flex items-center gap-2">
                      <span className={`font-semibold ${severityColor(b.severity)}`}>
                        {severityLabel(b.severity)}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">{b.title}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">{b.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2.5">
                Recommended Actions
              </h3>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {insights.recommendedActions.map((action, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="font-mono text-sky-700 dark:text-sky-400 shrink-0">0{idx + 1}.</span>
                    <span>{action}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
