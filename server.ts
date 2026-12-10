import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface FreshserviceTicketRaw {
  id: number;
  subject?: string;
  status?: number | string;
  status_name?: string | null;
  priority?: number;
  type?: string;
  category?: string | null;
  sub_category?: string | null;
  responder_id?: number | null;
  group_id?: number | null;
  group_name?: string | null;
  groups?: string | {name?: string} | Array<string | {name?: string}> | null;
  source?: number;
  requester_id?: number | null;
  requester?: {
    id?: number;
    name?: string;
    first_name?: string;
    last_name?: string;
    email?: string | null;
    primary_email?: string | null;
  } | null;
  created_at?: string;
  updated_at?: string;
  due_by?: string;
  fr_due_by?: string;
  is_escalated?: boolean;
  stats?: {
    resolved_at?: string | null;
    closed_at?: string | null;
    first_responded_at?: string | null;
    reopened_at?: string | null;
  };
}

interface FreshserviceAgentRaw {
  id: number;
  first_name?: string;
  last_name?: string;
  email?: string;
}

interface FreshserviceRequesterRaw {
  id: number;
  first_name?: string;
  last_name?: string;
  primary_email?: string;
  secondary_emails?: string[];
}

interface FreshserviceGroupRaw {
  id: number;
  name?: string;
}

function normalizeFreshserviceHost(rawDomain: string | undefined): string | null {
  if (!rawDomain) return null;
  const trimmed = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!trimmed) return null;
  const host = trimmed.endsWith('.freshservice.com') ? trimmed : `${trimmed}.freshservice.com`;
  // Strict allowlist pattern preventing SSRF or arbitrary host injection
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.freshservice\.com$/.test(host)) {
    return null;
  }
  return host;
}

const DEFAULT_FRESHSERVICE_STATUS_MAP: Record<number, string> = {
  2: 'Open',
  3: 'Pending',
  4: 'Resolved',
  5: 'Closed',
};

function extractChoiceLabel(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string' && item.trim()) {
        return item.trim();
      }
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidate = obj.label ?? obj.value ?? obj.name;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return null;
}

function parseStatusChoicesIntoMap(choices: unknown, statusMap: Map<number, string>) {
  if (!choices) return;

  if (Array.isArray(choices)) {
    for (const entry of choices) {
      if (Array.isArray(entry) && entry.length >= 2) {
        const first = entry[0];
        const second = entry[1];
        if (typeof first === 'number' && typeof second === 'string' && second.trim()) {
          statusMap.set(first, second.trim());
        } else if (typeof second === 'number' && typeof first === 'string' && first.trim()) {
          statusMap.set(second, first.trim());
        } else if (typeof first === 'string' && /^\d+$/.test(first.trim()) && typeof second === 'string' && second.trim()) {
          statusMap.set(Number(first.trim()), second.trim());
        } else if (typeof second === 'string' && /^\d+$/.test(second.trim()) && typeof first === 'string' && first.trim()) {
          statusMap.set(Number(second.trim()), first.trim());
        }
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const rawId = obj.id ?? obj.key ?? obj.code;
        const idNum =
          typeof rawId === 'number'
            ? rawId
            : typeof rawId === 'string' && /^\d+$/.test(rawId.trim())
              ? Number(rawId.trim())
              : typeof obj.value === 'number'
                ? obj.value
                : typeof obj.value === 'string' && /^\d+$/.test(obj.value.trim())
                  ? Number(obj.value.trim())
                  : NaN;
        const label = extractChoiceLabel(obj.label ?? obj.name ?? (typeof obj.value === 'string' && !/^\d+$/.test(obj.value.trim()) ? obj.value : null));
        if (Number.isFinite(idNum) && label) {
          statusMap.set(idNum, label);
        }
        if (obj.nested_options) {
          parseStatusChoicesIntoMap(obj.nested_options, statusMap);
        }
      }
    }
    return;
  }

  if (typeof choices === 'object') {
    for (const [key, val] of Object.entries(choices as Record<string, unknown>)) {
      if (/^\d+$/.test(key.trim())) {
        const label = extractChoiceLabel(val);
        if (label) {
          statusMap.set(Number(key.trim()), label);
        }
      } else if (typeof val === 'number' && key.trim()) {
        statusMap.set(val, key.trim());
      } else if (typeof val === 'string' && /^\d+$/.test(val.trim()) && key.trim()) {
        statusMap.set(Number(val.trim()), key.trim());
      } else if (val && typeof val === 'object') {
        const nested = val as Record<string, unknown>;
        const rawId = nested.id ?? nested.code ?? nested.value;
        if (typeof rawId === 'number' && key.trim()) {
          statusMap.set(rawId, extractChoiceLabel(nested.label ?? nested.name) || key.trim());
        }
      }
    }
  }
}

async function fetchFreshserviceStatusMap(host: string, apiKey: string): Promise<Map<number, string>> {
  const statusMap = new Map<number, string>(
    Object.entries(DEFAULT_FRESHSERVICE_STATUS_MAP).map(([code, label]) => [Number(code), label])
  );
  const authHeader = `Basic ${Buffer.from(`${apiKey}:X`).toString('base64')}`;

  const endpoints = [
    {path: '/api/v2/ticket_fields', key: 'ticket_fields'},
    {path: '/api/v2/ticket_form_fields', key: 'ticket_fields'},
  ];

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(`https://${host}${endpoint.path}`, {
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) continue;
      const payload = (await response.json()) as Record<string, unknown>;
      const rawFields = Array.isArray(payload[endpoint.key])
        ? (payload[endpoint.key] as Array<Record<string, unknown>>)
        : Array.isArray(payload.ticket_form_fields)
          ? (payload.ticket_form_fields as Array<Record<string, unknown>>)
          : [];

      const statusField = rawFields.find((f) => {
        const name = typeof f.name === 'string' ? f.name.trim().toLowerCase() : '';
        const label = typeof f.label === 'string' ? f.label.trim().toLowerCase() : '';
        return name === 'status' || label === 'status';
      });

      if (statusField?.choices) {
        const beforeSize = statusMap.size;
        parseStatusChoicesIntoMap(statusField.choices, statusMap);
        if (statusMap.size > beforeSize || statusField.choices) {
          break;
        }
      }
    } catch {
      // Ignore optional status field lookup error and fall back cleanly
    }
  }

  return statusMap;
}

function mapStatus(
  rawStatus: number | string | undefined,
  statusName: string | null | undefined,
  statusMap: Map<number, string>
): string {
  if (typeof statusName === 'string' && statusName.trim()) {
    return statusName.trim();
  }
  if (typeof rawStatus === 'string') {
    const trimmed = rawStatus.trim();
    if (trimmed && !/^\d+$/.test(trimmed)) {
      return trimmed;
    }
    if (/^\d+$/.test(trimmed)) {
      const parsedCode = Number(trimmed);
      return statusMap.get(parsedCode) || DEFAULT_FRESHSERVICE_STATUS_MAP[parsedCode] || `Status #${parsedCode}`;
    }
  }
  if (typeof rawStatus === 'number' && Number.isFinite(rawStatus)) {
    return statusMap.get(rawStatus) || DEFAULT_FRESHSERVICE_STATUS_MAP[rawStatus] || `Status #${rawStatus}`;
  }
  return 'Open';
}

function isClosedTicketStatus(status: string): boolean {
  const lower = status.trim().toLowerCase();
  return (
    lower.includes('resolved') ||
    lower.includes('closed') ||
    lower.includes('cancelled') ||
    lower.includes('canceled') ||
    lower.includes('completed')
  );
}

function mapPriority(code: number | undefined): 'Urgent' | 'High' | 'Medium' | 'Low' {
  switch (code) {
    case 4:
      return 'Urgent';
    case 3:
      return 'High';
    case 2:
      return 'Medium';
    default:
      return 'Low';
  }
}

function slaHoursForPriority(priority: 'Urgent' | 'High' | 'Medium' | 'Low'): number {
  switch (priority) {
    case 'Urgent':
      return 4;
    case 'High':
      return 8;
    case 'Medium':
      return 24;
    case 'Low':
      return 72;
  }
}

function mapSource(code: number | undefined): 'Portal' | 'Email' | 'Phone' | 'Slack' | 'Teams' {
  switch (code) {
    case 1:
      return 'Email';
    case 2:
      return 'Portal';
    case 3:
      return 'Phone';
    case 10:
      return 'Slack';
    case 11:
      return 'Teams';
    default:
      return 'Portal';
  }
}

function mapType(rawType: string | undefined): 'Incident' | 'Service Request' | 'Problem' | 'Change' {
  const lower = (rawType || '').toLowerCase();
  if (lower.includes('service')) return 'Service Request';
  if (lower.includes('problem')) return 'Problem';
  if (lower.includes('change')) return 'Change';
  return 'Incident';
}

async function fetchFreshservicePaginated<T>(
  host: string,
  apiKey: string,
  endpointPath: string,
  rootKey: string,
  maxPages = 5
): Promise<T[]> {
  const results: T[] = [];
  const authHeader = `Basic ${Buffer.from(`${apiKey}:X`).toString('base64')}`;

  for (let page = 1; page <= maxPages; page++) {
    const separator = endpointPath.includes('?') ? '&' : '?';
    const url = `https://${host}${endpointPath}${separator}per_page=100&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Freshservice API ${response.status}: ${errorText.slice(0, 180) || response.statusText}`);
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const items = Array.isArray(payload[rootKey]) ? (payload[rootKey] as T[]) : [];
    results.push(...items);
    if (items.length < 100) break;
  }

  return results;
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '2mb'}));

  const aiInsightsCache = new Map<string, {createdAtMs: number; payload: unknown}>();

  const geminiClient = process.env.GEMINI_API_KEY
    ? new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : null;

  app.post('/api/ai-insights', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || !geminiClient) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please check your API key in the Settings > Secrets panel.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || typeof body.digest !== 'object' || body.digest === null) {
      res.status(400).json({error: 'Invalid request payload: ticket analytics digest is required.'});
      return;
    }

    const forceRefresh = Boolean(body.forceRefresh);
    const serializedDigest = JSON.stringify(body.digest).slice(0, 12000);

    // Return cached briefing for identical digest within 15 minutes unless forced
    const cached = aiInsightsCache.get(serializedDigest);
    if (!forceRefresh && cached && Date.now() - cached.createdAtMs < 15 * 60_000) {
      res.json(cached.payload);
      return;
    }

    const requestPrompt = `Analyze this Freshservice IT Service Desk metrics digest for the currently filtered dataset and generate an executive operational briefing.\n\nMETRICS DIGEST (JSON):\n${serializedDigest}`;
    const requestConfig = {
      systemInstruction:
        'You are a senior IT Service Management operations analyst. Analyze the provided Freshservice ticket digest accurately. Cite exact numbers, percentages, categories, priorities, and agents present in the digest without inventing metrics. Keep executiveSummary to 2-3 concise sentences. Provide 3 specific trends, 2-3 concrete bottlenecks with severity ("critical", "warning", or "info"), and 3 actionable recommendations.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: {
            type: Type.STRING,
            description: '2-3 sentence executive summary of overall performance trends and key bottlenecks.',
          },
          trends: {
            type: Type.ARRAY,
            items: {type: Type.STRING},
            description: '2-3 concise observed performance trend statements citing metrics from the digest.',
          },
          bottlenecks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {type: Type.STRING},
                detail: {type: Type.STRING},
                severity: {type: Type.STRING, description: 'critical, warning, or info'},
              },
            },
            description: '2-3 specific operational bottlenecks or SLA risks.',
          },
          recommendedActions: {
            type: Type.ARRAY,
            items: {type: Type.STRING},
            description: '2-3 concrete, prioritized next steps for service desk leadership.',
          },
        },
      },
    };

    const isQuotaError = (msg: string) =>
      msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
    const isTransientOverload = (msg: string) =>
      msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
    const isRetryableAcrossModels = (msg: string) => isQuotaError(msg) || isTransientOverload(msg);

    const extractFriendlyError = (err: unknown): string => {
      const raw = err instanceof Error ? err.message : 'Unable to generate AI insights.';
      try {
        const parsed = JSON.parse(raw) as {error?: {message?: string}};
        if (parsed?.error?.message) return parsed.error.message;
      } catch {
        // Not JSON
      }
      return raw;
    };

    const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let lastError: unknown = null;
    let sawQuotaError = false;
    let sawHighDemandError = false;
    let responseText = '';
    let usedModel = '';

    for (const modelName of modelsToTry) {
      const maxAttempts = 1;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const modelConfig =
            modelName === 'gemini-4-hydrogen'
              ? {
                  ...requestConfig,
                  thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
                }
              : requestConfig;
          const generateWithTimeout = () =>
            Promise.race([
              geminiClient.models.generateContent({
                model: modelName,
                contents: requestPrompt,
                config: modelConfig,
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('503 UNAVAILABLE: Upstream AI request timed out.')), 10000)
              ),
            ]);

          const response = await generateWithTimeout();
          const text = (response.text ?? '').trim();
          if (text) {
            responseText = text;
            usedModel = modelName;
            break;
          }
          lastError = new Error('The AI model returned an empty response.');
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`[ai-insights] ${modelName} attempt ${attempt + 1} failed:`, msg);
          if (isQuotaError(msg)) {
            sawQuotaError = true;
            break; // Daily/minute quota errors won't clear in milliseconds; move to fallback model
          }
          if (isTransientOverload(msg)) {
            sawHighDemandError = true;
            if (attempt + 1 < maxAttempts) {
              await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
              continue;
            }
          }
          if (!isRetryableAcrossModels(msg)) {
            break;
          }
        }
      }
      if (responseText) break;
      const lastMsg = lastError instanceof Error ? lastError.message : '';
      if (lastMsg && !isRetryableAcrossModels(lastMsg)) {
        break;
      }
    }

    if (!responseText) {
      const rawMsg = lastError instanceof Error ? lastError.message : '';
      let friendlyMessage = extractFriendlyError(lastError);
      let status =
        rawMsg.includes('403') || rawMsg.includes('PERMISSION_DENIED')
          ? 403
          : isQuotaError(rawMsg)
            ? 429
            : isTransientOverload(rawMsg)
              ? 503
              : 502;

      if (sawQuotaError && sawHighDemandError) {
        status = 429;
        friendlyMessage =
          'Free-tier daily quota for Gemini 4 Hydrogen has been reached and the fallback model is experiencing temporary high demand. You can select a billing-enabled API key in Settings > Secrets to increase quota, or retry shortly.';
      } else if (sawQuotaError) {
        status = 429;
        friendlyMessage =
          'Free-tier Gemini API quota has been exceeded. Select a billing-enabled API key in Settings > Secrets to increase your quota, or retry after quota resets.';
      }

      res.status(status).json({error: friendlyMessage});
      return;
    }

    try {
      const parsed = JSON.parse(responseText) as {
        executiveSummary?: string;
        trends?: string[];
        bottlenecks?: Array<{title?: string; detail?: string; severity?: string}>;
        recommendedActions?: string[];
      };

      const payload = {
        generatedAt: new Date().toISOString(),
        model: usedModel,
        executiveSummary: parsed.executiveSummary || '',
        trends: Array.isArray(parsed.trends) ? parsed.trends.slice(0, 4) : [],
        bottlenecks: Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks.slice(0, 4) : [],
        recommendedActions: Array.isArray(parsed.recommendedActions)
          ? parsed.recommendedActions.slice(0, 4)
          : [],
      };

      aiInsightsCache.set(serializedDigest, {createdAtMs: Date.now(), payload});
      if (aiInsightsCache.size > 50) {
        const oldestKey = aiInsightsCache.keys().next().value;
        if (oldestKey) aiInsightsCache.delete(oldestKey);
      }

      res.json(payload);
    } catch {
      res.status(502).json({error: 'Unable to parse structured insights from the AI response. Please retry.'});
    }
  });

  app.get('/api/freshservice/status', (_req, res) => {
    const host = normalizeFreshserviceHost(process.env.FRESHSERVICE_DOMAIN);
    const hasKey = Boolean(process.env.FRESHSERVICE_API_KEY && process.env.FRESHSERVICE_API_KEY.trim().length > 0);
    res.json({
      configured: Boolean(host && hasKey),
      domain: host,
    });
  });

  app.get('/api/freshservice/tickets', async (_req, res) => {
    const host = normalizeFreshserviceHost(process.env.FRESHSERVICE_DOMAIN);
    const apiKey = process.env.FRESHSERVICE_API_KEY?.trim();

    if (!host || !apiKey) {
      res.status(400).json({
        error:
          'Freshservice credentials are not configured on the server. Set FRESHSERVICE_DOMAIN and FRESHSERVICE_API_KEY in AI Studio Secrets, or upload a Freshservice CSV/JSON export.',
      });
      return;
    }

    try {
      const lookbackSince = new Date(Date.now() - 400 * 86400_000).toISOString();
      const [rawTickets, rawAgents, rawGroups, statusMap] = await Promise.all([
        fetchFreshservicePaginated<FreshserviceTicketRaw>(
          host,
          apiKey,
          `/api/v2/tickets?include=stats,requester&updated_since=${encodeURIComponent(lookbackSince)}`,
          'tickets',
          15
        ),
        fetchFreshservicePaginated<FreshserviceAgentRaw>(host, apiKey, '/api/v2/agents', 'agents', 3).catch(
          () => [] as FreshserviceAgentRaw[]
        ),
        fetchFreshservicePaginated<FreshserviceGroupRaw>(host, apiKey, '/api/v2/groups', 'groups', 5).catch(
          () => [] as FreshserviceGroupRaw[]
        ),
        fetchFreshserviceStatusMap(host, apiKey),
      ]);

      const agentMap = new Map<number, string>();
      const personDirectory = new Map<number, {name: string; email: string | null}>();
      for (const a of rawAgents) {
        const name = [a.first_name, a.last_name].filter(Boolean).join(' ').trim() || a.email || `Agent #${a.id}`;
        agentMap.set(a.id, name);
        personDirectory.set(a.id, {name, email: a.email?.trim() || null});
      }

      // If any tickets still lack inline requester details, fetch requesters directory as fallback
      const missingRequesterIds = new Set<number>();
      for (const t of rawTickets) {
        if (t.requester_id && !t.requester?.name && !t.requester?.first_name && !personDirectory.has(t.requester_id)) {
          missingRequesterIds.add(t.requester_id);
        }
      }
      if (missingRequesterIds.size > 0) {
        const rawRequesters = await fetchFreshservicePaginated<FreshserviceRequesterRaw>(
          host,
          apiKey,
          '/api/v2/requesters',
          'requesters',
          5
        ).catch(() => [] as FreshserviceRequesterRaw[]);
        for (const r of rawRequesters) {
          const fullName = [r.first_name, r.last_name].filter(Boolean).join(' ').trim();
          const email = r.primary_email?.trim() || r.secondary_emails?.[0]?.trim() || null;
          if (fullName || email) {
            personDirectory.set(r.id, {name: fullName || email || `Requester #${r.id}`, email});
          }
        }
      }

      const groupMap = new Map<number, string>();
      for (const g of rawGroups) {
        if (g.name) groupMap.set(g.id, g.name);
      }

      const tickets = rawTickets.map((t) => {
        const priority = mapPriority(t.priority);
        const status = mapStatus(t.status, t.status_name, statusMap);
        const isClosed = isClosedTicketStatus(status);
        const createdAt = t.created_at || new Date().toISOString();
        const createdMs = new Date(createdAt).getTime();
        const firstResponseAt = t.stats?.first_responded_at || null;
        const resolvedAt = t.stats?.resolved_at || t.stats?.closed_at || (isClosed ? t.updated_at || null : null);
        const slaTargetHours = slaHoursForPriority(priority);
        const dueBy = t.due_by || new Date(createdMs + slaTargetHours * 3600_000).toISOString();

        const firstResponseHours =
          firstResponseAt && Number.isFinite(createdMs)
            ? Math.max(0.05, Number(((new Date(firstResponseAt).getTime() - createdMs) / 3600_000).toFixed(2)))
            : null;

        const resolutionHours =
          resolvedAt && Number.isFinite(createdMs)
            ? Math.max(0.1, Number(((new Date(resolvedAt).getTime() - createdMs) / 3600_000).toFixed(2)))
            : null;

        const dueMs = new Date(dueBy).getTime();
        const slaBreached = resolvedAt
          ? new Date(resolvedAt).getTime() > dueMs
          : !isClosed && (Boolean(t.is_escalated) || Date.now() > dueMs);

        const inlineFullName =
          [t.requester?.first_name, t.requester?.last_name].filter(Boolean).join(' ').trim() ||
          t.requester?.name?.trim() ||
          '';
        const inlineEmail = t.requester?.email?.trim() || t.requester?.primary_email?.trim() || null;
        const dirEntry = t.requester_id ? personDirectory.get(t.requester_id) : undefined;
        const requesterName =
          inlineFullName ||
          dirEntry?.name ||
          inlineEmail ||
          (t.requester_id ? `Requester #${t.requester_id}` : 'Employee');
        const requesterEmail = inlineEmail || dirEntry?.email || null;

        return {
          id: t.id,
          subject: t.subject || `Ticket #${t.id}`,
          status,
          priority,
          type: mapType(t.type),
          category: t.category || t.sub_category || 'General IT',
          agent: t.responder_id ? agentMap.get(t.responder_id) || `Agent #${t.responder_id}` : 'Unassigned',
          group: (() => {
            if (typeof t.groups === 'string' && t.groups.trim()) return t.groups.trim();
            if (Array.isArray(t.groups) && t.groups.length > 0) {
              const names = t.groups
                .map((g) => (typeof g === 'string' ? g.trim() : g?.name?.trim() || ''))
                .filter(Boolean);
              if (names.length > 0) return names.join(', ');
            } else if (t.groups && typeof t.groups === 'object' && !Array.isArray(t.groups) && t.groups.name?.trim()) {
              return t.groups.name.trim();
            }
            if (typeof t.group_name === 'string' && t.group_name.trim()) return t.group_name.trim();
            return t.group_id ? groupMap.get(t.group_id) || `Group #${t.group_id}` : 'Service Desk';
          })(),
          source: mapSource(t.source),
          requester: requesterName,
          requesterEmail,
          createdAt,
          firstResponseAt,
          resolvedAt,
          dueBy,
          firstResponseHours,
          resolutionHours,
          slaTargetHours,
          slaBreached,
          reopenedCount: t.stats?.reopened_at ? 1 : 0,
        };
      });

      res.json({
        domain: host,
        syncedAt: new Date().toISOString(),
        tickets,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch tickets from Freshservice.';
      res.status(502).json({error: message});
    }
  });

  app.post('/api/sparkline-anomaly-detail', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({error: 'Invalid anomaly payload.'});
      return;
    }

    const metricLabel = typeof body.metricLabel === 'string' ? body.metricLabel.trim() : 'Metric';
    const pointLabel = typeof body.pointLabel === 'string' ? body.pointLabel.trim() : 'Selected day';
    const displayValue = typeof body.displayValue === 'string' ? body.displayValue.trim() : '—';
    const direction = body.direction === 'below' ? 'below' : 'above';
    const zScore = typeof body.zScore === 'number' && Number.isFinite(body.zScore) ? body.zScore : 0;
    const expectedLow =
      typeof body.expectedLow === 'number' && Number.isFinite(body.expectedLow) ? body.expectedLow : 0;
    const expectedHigh =
      typeof body.expectedHigh === 'number' && Number.isFinite(body.expectedHigh) ? body.expectedHigh : 0;
    const baselineMean =
      typeof body.baselineMean === 'number' && Number.isFinite(body.baselineMean)
        ? body.baselineMean
        : 0;
    const pctDiff =
      typeof body.pctDiff === 'number' && Number.isFinite(body.pctDiff) ? body.pctDiff : null;
    const topGroup = typeof body.topGroup === 'string' && body.topGroup.trim() ? body.topGroup.trim() : null;
    const sampleSubjects = Array.isArray(body.sampleSubjects)
      ? body.sampleSubjects.filter((s): s is string => typeof s === 'string').slice(0, 2)
      : [];

    interface ContributorPayload {
      name: string;
      count: number;
      baselineAvg: number;
      sharePct: number;
      deltaFromBaseline: number;
    }

    const parseContributor = (raw: unknown): ContributorPayload | null => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
      return {
        name: obj.name.trim(),
        count: typeof obj.count === 'number' && Number.isFinite(obj.count) ? obj.count : 0,
        baselineAvg:
          typeof obj.baselineAvg === 'number' && Number.isFinite(obj.baselineAvg)
            ? obj.baselineAvg
            : 0,
        sharePct: typeof obj.sharePct === 'number' && Number.isFinite(obj.sharePct) ? obj.sharePct : 0,
        deltaFromBaseline:
          typeof obj.deltaFromBaseline === 'number' && Number.isFinite(obj.deltaFromBaseline)
            ? obj.deltaFromBaseline
            : 0,
      };
    };

    const causingCategory = parseContributor(body.causingCategory);
    const causingAgent = parseContributor(body.causingAgent);

    const signedPct =
      pctDiff !== null ? (pctDiff >= 0 ? `+${pctDiff}%` : `${pctDiff}%`) : `${zScore >= 0 ? `+${zScore}` : zScore}σ`;
    const isDrop = direction === 'below';

    const catMag = causingCategory ? Math.abs(causingCategory.deltaFromBaseline) : 0;
    const agMag = causingAgent ? Math.abs(causingAgent.deltaFromBaseline) : 0;
    const primaryDriverType: 'category' | 'agent' | 'general' =
      causingCategory && catMag >= agMag
        ? 'category'
        : causingAgent
          ? 'agent'
          : causingCategory
            ? 'category'
            : 'general';

    let headline = `${metricLabel} deviated ${signedPct} on ${pointLabel}`;
    if (primaryDriverType === 'category' && causingCategory) {
      headline = isDrop
        ? `Drop linked to ${causingCategory.name} category`
        : `Deviation driven by ${causingCategory.name} category`;
    } else if (primaryDriverType === 'agent' && causingAgent) {
      const agentLabel = causingAgent.name === 'Unassigned' ? 'Unassigned queue' : causingAgent.name;
      headline = isDrop
        ? `Drop linked to ${agentLabel}`
        : `Deviation concentrated in ${agentLabel}`;
    }

    const formatSignedDelta = (d: number) => (d >= 0 ? `+${d.toFixed(1)}` : d.toFixed(1));
    const parts: string[] = [];

    if (causingCategory) {
      parts.push(
        isDrop
          ? `${causingCategory.name} fell to ${causingCategory.count} tickets (${formatSignedDelta(causingCategory.deltaFromBaseline)} vs 7d avg ${causingCategory.baselineAvg})`
          : `${causingCategory.name} accounted for ${causingCategory.count} tickets (${causingCategory.sharePct}% share, ${formatSignedDelta(causingCategory.deltaFromBaseline)} vs 7d avg)`
      );
    }

    if (causingAgent) {
      const agentLabel =
        causingAgent.name === 'Unassigned' ? 'Unassigned tickets' : `agent ${causingAgent.name}`;
      parts.push(
        isDrop
          ? `${agentLabel} dipped to ${causingAgent.count} (${formatSignedDelta(causingAgent.deltaFromBaseline)} vs avg)`
          : `${agentLabel} handled ${causingAgent.count} contributing tickets (${causingAgent.sharePct}% share, ${formatSignedDelta(causingAgent.deltaFromBaseline)} vs avg)`
      );
    }

    if (parts.length === 0) {
      parts.push(
        `${metricLabel} recorded ${displayValue} vs expected ${expectedLow}–${expectedHigh} (7d baseline ${baselineMean}).`
      );
    }

    res.json({
      headline,
      summary: `${parts.join('; ')}.`,
      primaryDriverType,
      causingCategory,
      causingAgent,
      topGroup,
      sampleSubjects,
      analyzedAt: new Date().toISOString(),
    });
  });

  // Ensure unknown /api/* routes always return JSON instead of falling through to HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({error: 'API endpoint not found.'});
  });

  // Global JSON error handler for API requests
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(500).json({error: message});
      return;
    }
    next(err);
  });

  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FreshOps Analytics server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
