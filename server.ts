import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import {getApp, getApps, initializeApp} from 'firebase-admin/app';
import {getAuth, type Auth} from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const PRIMARY_OWNER_EMAIL = 'sujog@cccfpd.org';
const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const MIN_EMAIL_LENGTH = 5;
const MAX_EMAIL_LENGTH = 128;

function isValidEmailAddress(email: string): boolean {
  if (email.length < MIN_EMAIL_LENGTH || email.length > MAX_EMAIL_LENGTH) return false;
  if (email.includes('..')) return false;
  return EMAIL_REGEX.test(email);
}

function normalizeBattalionLabel(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  return trimmed.replace(
    /^(?:(?:battalion|batt|bn)(?=\s|#|\d|$)|(?:batt|bn)\.)\s*#?\s*/i,
    (match, offset: number, full: string) => {
      const rest = full.slice(offset + match.length);
      return rest ? 'Battalion ' : 'Battalion';
    }
  );
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseRuntimeConfig(): {projectId: string; firestoreDatabaseId: string} | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    const firestoreDatabaseId =
      typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
        ? parsed.firestoreDatabaseId.trim()
        : '(default)';
    if (!projectId || projectId.startsWith('TODO_')) return null;
    return {projectId, firestoreDatabaseId};
  } catch {
    return null;
  }
}

const firebaseRuntimeConfig = loadFirebaseRuntimeConfig();
let adminAuthInstance: Auth | null = null;
if (firebaseRuntimeConfig) {
  const existingApps = getApps();
  // Starter Tier: initialize with projectId only (no IAM required for local verifyIdToken signature checks)
  const adminApp =
    existingApps.length > 0
      ? getApp()
      : initializeApp({projectId: firebaseRuntimeConfig.projectId});
  adminAuthInstance = getAuth(adminApp);
}

interface AuthorizedCaller {
  uid: string;
  email: string;
  role: 'admin' | 'user';
  allDepartments: boolean;
  departments: string[];
  impersonatedBy?: string;
}

interface AuthenticatedRequest extends express.Request {
  authz?: AuthorizedCaller;
}

interface FirestoreRestDoc {
  fields?: {
    role?: {stringValue?: string};
    allDepartments?: {booleanValue?: boolean};
    departments?: {
      arrayValue?: {
        values?: Array<{stringValue?: string}>;
      };
    };
  };
}

function isCallerDepartmentAllowed(
  groupName: string | null | undefined,
  caller: AuthorizedCaller
): boolean {
  if (caller.allDepartments) return true;
  const normalized = (groupName || '').trim().toLowerCase();
  if (!normalized) return false;
  return caller.departments.some((d) => d.trim().toLowerCase() === normalized);
}

async function lookupAuthorizedCallerFromFirestore(
  email: string,
  idToken: string,
  options?: {forImpersonation?: boolean}
): Promise<
  | {ok: true; role: 'admin' | 'user'; allDepartments: boolean; departments: string[]}
  | {ok: false; status: 403 | 404 | 503; error: string}
> {
  const forImpersonation = Boolean(options?.forImpersonation);
  if (!firebaseRuntimeConfig) {
    return {ok: false, status: 503, error: 'Authentication service is not configured.'};
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseRuntimeConfig.projectId)}/databases/${encodeURIComponent(firebaseRuntimeConfig.firestoreDatabaseId)}/documents/authorizedUsers/${encodeURIComponent(email)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (resp.status === 404) {
      return forImpersonation
        ? {ok: false, status: 404, error: 'The requested user is not in the approved users list.'}
        : {
            ok: false,
            status: 403,
            error: 'Access denied. Your account is not authorized for this workspace.',
          };
    }
    if (resp.status === 403) {
      return {
        ok: false,
        status: 403,
        error: forImpersonation
          ? 'Access denied. Unable to inspect the requested user account.'
          : 'Access denied. Your account is not authorized for this workspace.',
      };
    }
    if (!resp.ok) {
      return {ok: false, status: 503, error: 'Unable to verify account authorization right now.'};
    }
    const doc = (await resp.json()) as FirestoreRestDoc;
    const fields = doc.fields ?? {};
    const role: 'admin' | 'user' = fields.role?.stringValue === 'admin' ? 'admin' : 'user';
    const allDepartments = Boolean(fields.allDepartments?.booleanValue);
    const rawValues = fields.departments?.arrayValue?.values ?? [];
    const departments = allDepartments
      ? []
      : Array.from(
          new Set(
            rawValues
              .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
              .filter(Boolean)
          )
        ).slice(0, 50);
    if (!allDepartments && departments.length === 0) {
      return {
        ok: false,
        status: 403,
        error: forImpersonation
          ? 'Cannot view as this user because they have no assigned departments.'
          : 'Access denied. No departments are assigned to your account.',
      };
    }
    return {ok: true, role, allDepartments, departments};
  } catch {
    return {ok: false, status: 503, error: 'Unable to verify account authorization right now.'};
  } finally {
    clearTimeout(timeoutId);
  }
}

async function requireAuthorizedUser(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  if (!adminAuthInstance || !firebaseRuntimeConfig) {
    res.status(503).json({error: 'Authentication service is not configured.'});
    return;
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({error: 'Authentication required.'});
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({error: 'Authentication required.'});
    return;
  }

  let decoded: {uid: string; email?: string; email_verified?: boolean};
  try {
    decoded = await adminAuthInstance.verifyIdToken(token);
  } catch {
    res.status(401).json({error: 'Invalid or expired authentication token.'});
    return;
  }

  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!email || decoded.email_verified !== true) {
    res.status(403).json({error: 'A verified email address is required.'});
    return;
  }

  let realCaller: AuthorizedCaller;
  if (email === PRIMARY_OWNER_EMAIL) {
    realCaller = {
      uid: decoded.uid,
      email,
      role: 'admin',
      allDepartments: true,
      departments: [],
    };
  } else {
    const lookup = await lookupAuthorizedCallerFromFirestore(email, token);
    if (!lookup.ok) {
      res.status(lookup.status).json({error: lookup.error});
      return;
    }
    realCaller = {
      uid: decoded.uid,
      email,
      role: lookup.role,
      allDepartments: lookup.allDepartments,
      departments: lookup.departments,
    };
  }

  const rawImpersonate = req.headers['x-impersonate-user'];
  if (rawImpersonate === undefined || rawImpersonate === '') {
    (req as AuthenticatedRequest).authz = realCaller;
    next();
    return;
  }

  if (typeof rawImpersonate !== 'string') {
    res.status(400).json({error: 'Invalid impersonation header.'});
    return;
  }

  const targetEmail = rawImpersonate.trim().toLowerCase();
  if (!targetEmail) {
    (req as AuthenticatedRequest).authz = realCaller;
    next();
    return;
  }

  // Verify admin role BEFORE validating/looking up target user to prevent user enumeration
  if (realCaller.role !== 'admin') {
    res.status(403).json({error: 'Only administrators can assume another user identity.'});
    return;
  }

  if (!isValidEmailAddress(targetEmail)) {
    res.status(400).json({error: 'Invalid target user email address.'});
    return;
  }

  if (targetEmail === PRIMARY_OWNER_EMAIL) {
    res.status(403).json({error: 'Cannot assume the identity of the primary owner account.'});
    return;
  }

  if (targetEmail === realCaller.email) {
    res.status(400).json({error: 'Cannot assume your own identity.'});
    return;
  }

  const targetLookup = await lookupAuthorizedCallerFromFirestore(targetEmail, token, {
    forImpersonation: true,
  });
  if (!targetLookup.ok) {
    res.status(targetLookup.status).json({error: targetLookup.error});
    return;
  }

  // Prevent a department-scoped admin from widening access beyond their own departments
  if (!realCaller.allDepartments) {
    const widensScope =
      targetLookup.allDepartments ||
      !targetLookup.departments.every((d) => isCallerDepartmentAllowed(d, realCaller));
    if (widensScope) {
      res.status(403).json({
        error: 'You cannot assume the identity of a user with broader department access than your own.',
      });
      return;
    }
  }

  (req as AuthenticatedRequest).authz = {
    uid: realCaller.uid,
    email: targetEmail,
    role: targetLookup.role,
    allDepartments: targetLookup.allDepartments,
    departments: targetLookup.departments,
    impersonatedBy: realCaller.email,
  };
  next();
}

interface FreshserviceTicketRaw {
  id: number;
  subject?: string;
  description?: string | null;
  description_text?: string | null;
  resolution_notes?: string | null;
  resolution_notes_html?: string | null;
  status?: number | string;
  status_name?: string | null;
  state?: string | null;
  sla_state?: string | null;
  priority?: number;
  type?: string;
  category?: string | null;
  sub_category?: string | null;
  responder_id?: number | null;
  group_id?: number | null;
  group_name?: string | null;
  groups?: string | {name?: string} | Array<string | {name?: string}> | null;
  department_id?: number | null;
  department_name?: string | null;
  custom_fields?: Record<string, unknown> | null;
  source?: number;
  requester_id?: number | null;
  requester?: {
    id?: number;
    name?: string;
    first_name?: string;
    last_name?: string;
    email?: string | null;
    primary_email?: string | null;
    location_name?: string | null;
    department_names?: string[] | null;
    department_ids?: number[] | null;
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

interface FreshserviceDepartmentRaw {
  id: number;
  name?: string;
}

function scrubPersonalNames(text: string, namesToScrub: string[]): string {
  let clean = text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[phone]');

  const sortedNames = Array.from(
    new Set(
      namesToScrub
        .map((n) => n.trim())
        .filter((n) => n.length >= 3 && n.toLowerCase() !== 'unassigned' && n.toLowerCase() !== 'employee')
    )
  ).sort((a, b) => b.length - a.length);

  for (const name of sortedNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '[redacted]');
  }
  return clean.replace(/\s+/g, ' ').trim();
}

function stripHtmlText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCustomResolutionNote(cf: Record<string, unknown> | null): string | undefined {
  if (!cf) return undefined;
  const candidateKeys = [
    'resolution_note',
    'resolution_notes',
    'resolution',
    'closure_note',
    'closure_notes',
    'resolution_text',
  ];
  for (const key of candidateKeys) {
    if (Object.prototype.hasOwnProperty.call(cf, key)) {
      const val = cf[key];
      if (typeof val === 'string') {
        return stripHtmlText(val).slice(0, 600);
      }
      if (val === null) return '';
    }
  }
  return undefined;
}

const RES_NOTES_CACHE_FILE = '/tmp/freshops_res_notes_cache.json';
const resolutionNotesCache = new Map<string, string | null>();
const ticketUpdatedAtMap = new Map<string, string>();
const ticketGroupMap = new Map<string, string>();
const hostGroupNameMap = new Map<string, Map<number, string>>();
let resNotesCacheLoaded = false;

function resolveRawTicketGroup(
  t: Pick<FreshserviceTicketRaw, 'groups' | 'group_name' | 'group_id'>,
  groupMap: Map<number, string>
): string {
  if (typeof t.groups === 'string' && t.groups.trim()) return t.groups.trim();
  if (Array.isArray(t.groups) && t.groups.length > 0) {
    const names = t.groups
      .map((g) => (typeof g === 'string' ? g.trim() : g?.name?.trim() || ''))
      .filter(Boolean);
    if (names.length > 0) return names.join(', ');
  } else if (
    t.groups &&
    typeof t.groups === 'object' &&
    !Array.isArray(t.groups) &&
    t.groups.name?.trim()
  ) {
    return t.groups.name.trim();
  }
  if (typeof t.group_name === 'string' && t.group_name.trim()) return t.group_name.trim();
  return t.group_id ? groupMap.get(t.group_id) || `Group #${t.group_id}` : 'Service Desk';
}

function loadResolutionNotesCache() {
  if (resNotesCacheLoaded) return;
  resNotesCacheLoaded = true;
  try {
    if (fs.existsSync(RES_NOTES_CACHE_FILE)) {
      const raw = fs.readFileSync(RES_NOTES_CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, string | null>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v === null || typeof v === 'string') {
            resolutionNotesCache.set(k, v);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt or inaccessible cache file
  }
}

function persistResolutionNotesCache() {
  try {
    while (resolutionNotesCache.size > 6000) {
      const oldest = resolutionNotesCache.keys().next().value;
      if (!oldest) break;
      resolutionNotesCache.delete(oldest);
    }
    const obj: Record<string, string | null> = {};
    for (const [k, v] of resolutionNotesCache.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(RES_NOTES_CACHE_FILE, JSON.stringify(obj), 'utf8');
  } catch {
    // Ignore cache write errors
  }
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

type FreshserviceCredentialSource = 'integration_user' | null;

interface FreshserviceIntegrationConfig {
  host: string | null;
  apiKey: string | null;
  credentialSource: FreshserviceCredentialSource;
  configured: boolean;
}

function resolveFreshserviceIntegrationConfig(): FreshserviceIntegrationConfig {
  const host = normalizeFreshserviceHost(process.env.FRESHSERVICE_DOMAIN);
  const apiKey = process.env.FRESHSERVICE_INTEGRATION_USER_API_KEY?.trim() || null;
  const credentialSource: FreshserviceCredentialSource = apiKey ? 'integration_user' : null;

  return {
    host,
    apiKey,
    credentialSource,
    configured: Boolean(host && apiKey),
  };
}

function buildFreshserviceAuthHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:X`).toString('base64')}`;
}

async function fetchFreshserviceStatusMap(host: string, apiKey: string): Promise<Map<number, string>> {
  const statusMap = new Map<number, string>(
    Object.entries(DEFAULT_FRESHSERVICE_STATUS_MAP).map(([code, label]) => [Number(code), label])
  );
  const authHeader = buildFreshserviceAuthHeader(apiKey);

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
  const authHeader = buildFreshserviceAuthHeader(apiKey);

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
      await response.text().catch(() => '');
      if (response.status === 401) {
        throw new Error(
          'Freshservice rejected the integration user API key (HTTP 401). Verify FRESHSERVICE_INTEGRATION_USER_API_KEY in AI Studio Secrets.'
        );
      }
      if (response.status === 403) {
        throw new Error(
          'The Freshservice integration user account lacks permission to read this resource (HTTP 403). Check its agent role scopes in Freshservice.'
        );
      }
      if (response.status === 429) {
        throw new Error('Freshservice API rate limit reached (HTTP 429). Wait a moment and retry.');
      }
      throw new Error(`Freshservice API request failed (HTTP ${response.status}).`);
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const items = Array.isArray(payload[rootKey]) ? (payload[rootKey] as T[]) : [];
    results.push(...items);
    if (items.length < 100) break;
  }

  return results;
}

const FRESHSERVICE_METADATA_TTL_MS = 30 * 60_000;
const FRESHSERVICE_TICKETS_TTL_MS = 5 * 60_000;
const FRESHSERVICE_REFRESH_COOLDOWN_MS = 15_000;
const MAX_TICKETS_CACHE_ENTRIES = 25;

interface FreshserviceMetadataCacheEntry {
  fetchedAtMs: number;
  agentMap: Map<number, string>;
  personDirectory: Map<number, {name: string; email: string | null}>;
  groupMap: Map<number, string>;
  groupIdByNormName: Map<string, number>;
  departmentMap: Map<number, string>;
  statusMap: Map<number, string>;
  requestersFetched: boolean;
}

interface FreshserviceTicketsCacheEntry {
  fetchedAtMs: number;
  syncedAt: string;
  tickets: Array<Record<string, unknown> & {id: number; group: string}>;
  ticketScope: 'all' | 'department';
}

const freshserviceMetadataCache = new Map<string, FreshserviceMetadataCacheEntry>();
const freshserviceMetadataInFlight = new Map<string, Promise<FreshserviceMetadataCacheEntry>>();
const freshserviceTicketsCache = new Map<string, FreshserviceTicketsCacheEntry>();
const freshserviceTicketsInFlight = new Map<string, Promise<FreshserviceTicketsCacheEntry>>();

function pruneTicketsCache(): void {
  while (freshserviceTicketsCache.size > MAX_TICKETS_CACHE_ENTRIES) {
    const oldestKey = freshserviceTicketsCache.keys().next().value;
    if (!oldestKey) break;
    freshserviceTicketsCache.delete(oldestKey);
  }
}

async function fetchFreshserviceMetadata(
  host: string,
  apiKey: string,
  forceRefresh: boolean
): Promise<FreshserviceMetadataCacheEntry> {
  const existing = freshserviceMetadataCache.get(host);
  const nowMs = Date.now();
  if (existing) {
    const ageMs = nowMs - existing.fetchedAtMs;
    if (ageMs < FRESHSERVICE_METADATA_TTL_MS && (!forceRefresh || ageMs < FRESHSERVICE_REFRESH_COOLDOWN_MS)) {
      return existing;
    }
  }

  const pending = freshserviceMetadataInFlight.get(host);
  if (pending) return pending;

  const task = (async (): Promise<FreshserviceMetadataCacheEntry> => {
    try {
      const [rawAgents, rawGroups, rawDepartments, statusMap] = await Promise.all([
        fetchFreshservicePaginated<FreshserviceAgentRaw>(host, apiKey, '/api/v2/agents', 'agents', 3).catch(
          () => [] as FreshserviceAgentRaw[]
        ),
        fetchFreshservicePaginated<FreshserviceGroupRaw>(host, apiKey, '/api/v2/groups', 'groups', 5).catch(
          () => [] as FreshserviceGroupRaw[]
        ),
        fetchFreshservicePaginated<FreshserviceDepartmentRaw>(
          host,
          apiKey,
          '/api/v2/departments',
          'departments',
          5
        ).catch(() => [] as FreshserviceDepartmentRaw[]),
        fetchFreshserviceStatusMap(host, apiKey),
      ]);

      const agentMap = new Map<number, string>();
      const personDirectory = new Map<number, {name: string; email: string | null}>();
      for (const a of rawAgents) {
        const name =
          [a.first_name, a.last_name].filter(Boolean).join(' ').trim() || a.email || `Agent #${a.id}`;
        agentMap.set(a.id, name);
        personDirectory.set(a.id, {name, email: a.email?.trim() || null});
      }

      const groupMap = new Map<number, string>();
      const groupIdByNormName = new Map<string, number>();
      for (const g of rawGroups) {
        if (g.name) {
          const cleanName = g.name.trim();
          groupMap.set(g.id, cleanName);
          groupIdByNormName.set(cleanName.toLowerCase(), g.id);
        }
      }
      hostGroupNameMap.set(host, groupMap);

      const departmentMap = new Map<number, string>();
      for (const d of rawDepartments) {
        if (d.name) departmentMap.set(d.id, d.name);
      }

      const entry: FreshserviceMetadataCacheEntry = {
        fetchedAtMs: Date.now(),
        agentMap,
        personDirectory,
        groupMap,
        groupIdByNormName,
        departmentMap,
        statusMap,
        requestersFetched: false,
      };
      freshserviceMetadataCache.set(host, entry);
      return entry;
    } catch (err) {
      if (existing) return existing;
      throw err;
    } finally {
      freshserviceMetadataInFlight.delete(host);
    }
  })();

  freshserviceMetadataInFlight.set(host, task);
  return task;
}

async function fetchFreshserviceFilteredTicketsByGroup(
  host: string,
  apiKey: string,
  groupId: number,
  maxPages = 10
): Promise<FreshserviceTicketRaw[]> {
  if (!Number.isInteger(groupId) || groupId <= 0) {
    throw new Error('Invalid Freshservice group identifier.');
  }
  const results: FreshserviceTicketRaw[] = [];
  const authHeader = buildFreshserviceAuthHeader(apiKey);
  const encodedQuery = encodeURIComponent(`"group_id:${groupId}"`);

  for (let page = 1; page <= maxPages; page++) {
    const url = `https://${host}/api/v2/tickets/filter?query=${encodedQuery}&include=stats,requester&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      await response.text().catch(() => '');
      if (response.status === 401) {
        throw new Error(
          'Freshservice rejected the integration user API key (HTTP 401). Verify FRESHSERVICE_INTEGRATION_USER_API_KEY in AI Studio Secrets.'
        );
      }
      if (response.status === 403) {
        throw new Error(
          'The Freshservice integration user account lacks permission to read this resource (HTTP 403). Check its agent role scopes in Freshservice.'
        );
      }
      if (response.status === 429) {
        throw new Error('Freshservice API rate limit reached (HTTP 429). Wait a moment and retry.');
      }
      const err = new Error(`Freshservice filter API request failed (HTTP ${response.status}).`);
      (err as Error & {statusCode?: number}).statusCode = response.status;
      throw err;
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const items = Array.isArray(payload.tickets) ? (payload.tickets as FreshserviceTicketRaw[]) : [];
    results.push(...items);
    if (items.length < 30) break;
  }

  return results;
}

function attachLatestResolutionNotes(
  host: string,
  tickets: ReadonlyArray<Record<string, unknown> & {id: number; group: string}>
): Array<Record<string, unknown> & {id: number; group: string}> {
  loadResolutionNotesCache();
  return tickets.map((tk) => {
    if (Object.prototype.hasOwnProperty.call(tk, 'resolutionNotes')) return tk;
    const updatedKey = ticketUpdatedAtMap.get(`${host}:${tk.id}`) || '';
    const cacheKey = `${host}:${tk.id}:${updatedKey}`;
    if (resolutionNotesCache.has(cacheKey)) {
      return {...tk, resolutionNotes: resolutionNotesCache.get(cacheKey) ?? null};
    }
    return tk;
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '2mb'}));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization, X-Impersonate-User');
    next();
  });
  app.use('/api', requireAuthorizedUser);

  const callerScopeKey = (caller: AuthorizedCaller): string =>
    caller.allDepartments
      ? '__ALL__'
      : caller.departments
          .map((d) => d.trim().toLowerCase())
          .sort()
          .join('|');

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

    const caller = (req as AuthenticatedRequest).authz!;
    const forceRefresh = Boolean(body.forceRefresh);
    const serializedDigest = JSON.stringify(body.digest).slice(0, 12000);
    const cacheKey = `${callerScopeKey(caller)}|ai:${serializedDigest}`;

    // Return cached briefing for identical scope & digest within 15 minutes unless forced
    const cached = aiInsightsCache.get(cacheKey);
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

      aiInsightsCache.set(cacheKey, {createdAtMs: Date.now(), payload});
      if (aiInsightsCache.size > 50) {
        const oldestKey = aiInsightsCache.keys().next().value;
        if (oldestKey) aiInsightsCache.delete(oldestKey);
      }

      res.json(payload);
    } catch {
      res.status(502).json({error: 'Unable to parse structured insights from the AI response. Please retry.'});
    }
  });

  app.post('/api/facilities-ai-summary', async (req, res) => {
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
      res.status(400).json({error: 'Invalid request payload: Facilities digest is required.'});
      return;
    }

    const forceRefresh = Boolean(body.forceRefresh);
    const rawDigest = body.digest as Record<string, unknown>;

    // Server-side defense-in-depth scrubbing to guarantee zero staff or requester names reach the model
    const scrubValue = (val: unknown): unknown => {
      if (typeof val === 'string') {
        return scrubPersonalNames(val, []).slice(0, 600);
      }
      if (Array.isArray(val)) {
        return val.slice(0, 40).map(scrubValue);
      }
      if (val && typeof val === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const lowerKey = k.toLowerCase();
          if (
            lowerKey.includes('requester') ||
            lowerKey.includes('agent') ||
            lowerKey.includes('staff') ||
            lowerKey.includes('email')
          ) {
            continue;
          }
          out[k] = scrubValue(v);
        }
        return out;
      }
      return val;
    };

    const caller = (req as AuthenticatedRequest).authz!;
    const sanitizedDigest = scrubValue(rawDigest) as Record<string, unknown>;
    const requestedDeptName =
      typeof sanitizedDigest?.departmentName === 'string'
        ? sanitizedDigest.departmentName.trim()
        : '';
    const deptName = caller.allDepartments
      ? requestedDeptName || 'Facilities'
      : caller.departments.find((d) => d.toLowerCase() === requestedDeptName.toLowerCase()) ||
        (caller.departments.length === 1 ? caller.departments[0] : 'Assigned Departments');
    const scopedDigest = caller.allDepartments
      ? sanitizedDigest
      : {...sanitizedDigest, departmentName: deptName};
    const serializedDigest = JSON.stringify(scopedDigest).slice(0, 14000);
    const cacheKey = `${callerScopeKey(caller)}|facilities_v3:${serializedDigest}`;

    const cached = aiInsightsCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.createdAtMs < 15 * 60_000) {
      res.json(cached.payload);
      return;
    }

    const requestPrompt = `Write crisp bullet items for ${deptName} summary and recommendations from this anonymized ticket digest.\n\nANONYMIZED DIGEST (JSON):\n${serializedDigest}`;
    const requestConfig = {
      systemInstruction:
        `You write ultra-crisp, executive-ready ${deptName} bullet summaries for fire district leadership. Never invent numbers, never use SLA terms, and never include personal names. Keep every bullet under 16 words, plain language, zero filler. Return summaryBullets (3 concise bullets covering: 1. opened vs. resolved vs. prior period & backlog change, 2. top/repeat station or battalion + top problem types, 3. tickets open >60 days and main reason if visible) and recommendations (1 to 2 concise actionable bullets).`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summaryBullets: {
            type: Type.ARRAY,
            items: {type: Type.STRING},
            description:
              '3 short, direct summary bullet items (<=16 words each) covering volume/backlog trend, top/repeat stations & issues, and >60-day aging tickets.',
          },
          recommendations: {
            type: Type.ARRAY,
            items: {type: Type.STRING},
            description:
              '1 to 2 short, concrete action bullet items (<=16 words each).',
          },
        },
        required: ['summaryBullets', 'recommendations'],
      },
    };

    const isQuotaError = (msg: string) =>
      msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
    const isTransientOverload = (msg: string) =>
      msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
    const isRetryableAcrossModels = (msg: string) => isQuotaError(msg) || isTransientOverload(msg);

    const extractFriendlyError = (err: unknown): string => {
      const raw = err instanceof Error ? err.message : 'Unable to generate Facilities AI summary.';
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
      try {
        const modelConfig =
          modelName === 'gemini-4-hydrogen'
            ? {
                ...requestConfig,
                thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
              }
            : requestConfig;

        const response = await Promise.race([
          geminiClient.models.generateContent({
            model: modelName,
            contents: requestPrompt,
            config: modelConfig,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('503 UNAVAILABLE: Upstream AI request timed out.')), 10000)
          ),
        ]);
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
        console.error(`[facilities-ai-summary] ${modelName} failed:`, msg);
        if (isQuotaError(msg)) sawQuotaError = true;
        if (isTransientOverload(msg)) sawHighDemandError = true;
        if (!isRetryableAcrossModels(msg)) break;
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
          'Free-tier daily quota for Gemini 4 Hydrogen has been reached and the fallback model is experiencing temporary high demand. Please retry shortly.';
      } else if (sawQuotaError) {
        status = 429;
        friendlyMessage =
          'Free-tier Gemini API quota has been exceeded. Select a billing-enabled API key in Settings > Secrets or retry after quota resets.';
      }

      res.status(status).json({error: friendlyMessage});
      return;
    }

    try {
      const parsed = JSON.parse(responseText) as {
        summaryBullets?: string[];
        recommendations?: string[];
      };
      const summaryBullets = Array.isArray(parsed.summaryBullets)
        ? parsed.summaryBullets
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim())
            .slice(0, 4)
        : [];
      const recommendations = Array.isArray(parsed.recommendations)
        ? parsed.recommendations
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim())
            .slice(0, 3)
        : [];

      if (summaryBullets.length === 0 && recommendations.length === 0) {
        res.status(502).json({error: 'The AI response did not include summary items. Please retry.'});
        return;
      }

      const payload = {
        generatedAt: new Date().toISOString(),
        model: usedModel,
        summaryBullets,
        recommendations,
      };
      aiInsightsCache.set(cacheKey, {createdAtMs: Date.now(), payload});
      if (aiInsightsCache.size > 50) {
        const oldestKey = aiInsightsCache.keys().next().value;
        if (oldestKey) aiInsightsCache.delete(oldestKey);
      }
      res.json(payload);
    } catch {
      res.status(502).json({error: 'Unable to parse structured summary from the AI response. Please retry.'});
    }
  });

  app.get('/api/freshservice/status', (_req, res) => {
    const fsConfig = resolveFreshserviceIntegrationConfig();
    res.json({
      configured: fsConfig.configured,
      domain: fsConfig.host,
      credentialSource: fsConfig.credentialSource,
      integrationUserConfigured: fsConfig.credentialSource === 'integration_user',
    });
  });

  app.get('/api/freshservice/tickets', async (req, res) => {
    const caller = (req as AuthenticatedRequest).authz!;
    const {host, apiKey} = resolveFreshserviceIntegrationConfig();

    if (!host || !apiKey) {
      res.status(400).json({
        error:
          'Freshservice integration user credentials are not configured on the server. Set FRESHSERVICE_DOMAIN and FRESHSERVICE_INTEGRATION_USER_API_KEY in AI Studio Secrets, or upload a Freshservice CSV/JSON export.',
      });
      return;
    }

    const requestedDeptList: string[] = [];
    const seenRequestedDept = new Set<string>();
    const addRequestedDept = (raw: string) => {
      const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
      if (!cleaned || cleaned.toLowerCase() === 'all') return;
      const key = cleaned.toLowerCase();
      if (!seenRequestedDept.has(key) && requestedDeptList.length < 50) {
        seenRequestedDept.add(key);
        requestedDeptList.push(cleaned);
      }
    };

    if (typeof req.query.departments === 'string') {
      for (const part of req.query.departments.split(',')) {
        addRequestedDept(part);
      }
    } else if (Array.isArray(req.query.departments)) {
      for (const item of req.query.departments) {
        if (typeof item === 'string') {
          for (const part of item.split(',')) addRequestedDept(part);
        }
      }
    } else if (typeof req.query.department === 'string') {
      for (const part of req.query.department.split(',')) {
        addRequestedDept(part);
      }
    } else if (Array.isArray(req.query.department)) {
      for (const item of req.query.department) {
        if (typeof item === 'string') {
          for (const part of item.split(',')) addRequestedDept(part);
        }
      }
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    let effectiveDepartments: string[] = [];
    if (requestedDeptList.length > 0) {
      if (!caller.allDepartments) {
        for (const dept of requestedDeptList) {
          if (!isCallerDepartmentAllowed(dept, caller)) {
            res.status(403).json({
              error: 'You do not have permission to view tickets for one or more requested departments.',
            });
            return;
          }
        }
      }
      effectiveDepartments = requestedDeptList;
    } else if (!caller.allDepartments && caller.departments.length === 1) {
      effectiveDepartments = [caller.departments[0]];
    }

    const effectiveDeptNormSet = new Set(effectiveDepartments.map((d) => d.toLowerCase()));
    const isAllDeptRequest = effectiveDepartments.length === 0;
    const isSingleDeptRequest = effectiveDepartments.length === 1;
    const allCacheKey = `${host}:__ALL__`;

    try {
      const metadata = await fetchFreshserviceMetadata(host, apiKey, forceRefresh);
      const {agentMap, personDirectory, groupMap, groupIdByNormName, departmentMap, statusMap} =
        metadata;

      const buildDepartmentList = (
        ticketList: ReadonlyArray<{group: string}>
      ): string[] => {
        if (caller.allDepartments) {
          return Array.from(
            new Set([
              ...Array.from(groupMap.values()).map((n) => n.trim()).filter(Boolean),
              ...ticketList.map((tk) => tk.group.trim()).filter(Boolean),
            ])
          ).sort((a, b) => a.localeCompare(b));
        }
        return Array.from(
          new Set(
            [
              ...caller.departments,
              ...ticketList
                .map((tk) => tk.group.trim())
                .filter((g) => g && isCallerDepartmentAllowed(g, caller)),
            ]
              .map((n) => n.trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));
      };

      const respondWithTickets = (
        sourceTickets: Array<Record<string, unknown> & {id: number; group: string}>,
        allKnownGroupTickets: ReadonlyArray<{group: string}>,
        syncedAt: string,
        fetchedAtMs: number,
        cached: boolean
      ): void => {
        const scopedToRequested = isAllDeptRequest
          ? sourceTickets
          : sourceTickets.filter((tk) => effectiveDeptNormSet.has(tk.group.trim().toLowerCase()));
        const authorizedTickets = caller.allDepartments
          ? scopedToRequested
          : scopedToRequested.filter((tk) => isCallerDepartmentAllowed(tk.group, caller));
        const seenIds = new Set<number>();
        const dedupedTickets: Array<Record<string, unknown> & {id: number; group: string}> = [];
        for (const tk of authorizedTickets) {
          if (!seenIds.has(tk.id)) {
            seenIds.add(tk.id);
            dedupedTickets.push(tk);
          }
        }
        const withNotes = attachLatestResolutionNotes(host, dedupedTickets);

        res.json({
          domain: host,
          syncedAt,
          fetchedAt: new Date(fetchedAtMs).toISOString(),
          cacheExpiresAt: new Date(fetchedAtMs + FRESHSERVICE_TICKETS_TTL_MS).toISOString(),
          cached,
          selectedDepartment: isSingleDeptRequest ? effectiveDepartments[0] : 'All',
          selectedDepartments: effectiveDepartments,
          ticketScope: isAllDeptRequest ? 'all' : isSingleDeptRequest ? 'department' : 'departments',
          tickets: withNotes,
          departments: buildDepartmentList(allKnownGroupTickets),
        });
      };

      const respondWithEntry = (
        entry: FreshserviceTicketsCacheEntry,
        cached: boolean
      ): void => {
        respondWithTickets(entry.tickets, entry.tickets, entry.syncedAt, entry.fetchedAtMs, cached);
      };

      const nowMs = Date.now();
      const canUseCacheEntry = (entry: FreshserviceTicketsCacheEntry | undefined): entry is FreshserviceTicketsCacheEntry => {
        if (!entry) return false;
        const ageMs = nowMs - entry.fetchedAtMs;
        return ageMs < FRESHSERVICE_TICKETS_TTL_MS && (!forceRefresh || ageMs < FRESHSERVICE_REFRESH_COOLDOWN_MS);
      };

      // Serve from warm __ALL__ cache whenever available (0 Freshservice API calls)
      const warmAllEntry = freshserviceTicketsCache.get(allCacheKey);
      if (canUseCacheEntry(warmAllEntry)) {
        respondWithEntry(warmAllEntry, true);
        return;
      }

      // Serve single or multiple departments from individual per-department caches if all are warm
      if (!isAllDeptRequest) {
        const cachedEntries: FreshserviceTicketsCacheEntry[] = [];
        let allWarm = true;
        for (const dept of effectiveDepartments) {
          const entry = freshserviceTicketsCache.get(`${host}:dept:${dept.toLowerCase()}`);
          if (canUseCacheEntry(entry)) {
            cachedEntries.push(entry);
          } else {
            allWarm = false;
            break;
          }
        }
        if (allWarm && cachedEntries.length === effectiveDepartments.length) {
          const merged = cachedEntries.flatMap((e) => e.tickets);
          const oldestFetched = Math.min(...cachedEntries.map((e) => e.fetchedAtMs));
          const latestSyncedAt = cachedEntries
            .map((e) => e.syncedAt)
            .sort()
            .at(-1) || new Date(oldestFetched).toISOString();
          respondWithTickets(merged, merged, latestSyncedAt, oldestFetched, true);
          return;
        }
      }

      const mapTicketsAndCache = async (
        cacheKey: string,
        rawTickets: FreshserviceTicketRaw[],
        ticketScope: 'all' | 'department'
      ): Promise<FreshserviceTicketsCacheEntry> => {
        // Lazily fetch requesters directory once per metadata TTL when inline requester data is missing
        if (!metadata.requestersFetched) {
          const hasMissingRequester = rawTickets.some(
            (t) =>
              t.requester_id &&
              !t.requester?.name &&
              !t.requester?.first_name &&
              !personDirectory.has(t.requester_id)
          );
          if (hasMissingRequester) {
            metadata.requestersFetched = true;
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
        }

        loadResolutionNotesCache();

        const mapped = rawTickets.map((t) => {
          const priority = mapPriority(t.priority);
          const status = mapStatus(t.status, t.status_name, statusMap);
          const isClosed = isClosedTicketStatus(status);
          const createdAt = t.created_at || new Date().toISOString();
          const createdMs = new Date(createdAt).getTime();
          const firstResponseAt = t.stats?.first_responded_at || null;
          const resolvedAt = t.stats?.resolved_at || t.stats?.closed_at || (isClosed ? t.updated_at || null : null);
          const slaTargetHours = slaHoursForPriority(priority);
          const explicitDueMs = t.due_by ? new Date(t.due_by).getTime() : NaN;
          const hasExplicitDueBy = Boolean(t.due_by && Number.isFinite(explicitDueMs));
          const dueBy = hasExplicitDueBy ? t.due_by! : '';

          const firstResponseHours =
            firstResponseAt && Number.isFinite(createdMs)
              ? Math.max(0.05, Number(((new Date(firstResponseAt).getTime() - createdMs) / 3600_000).toFixed(2)))
              : null;

          const resolutionHours =
            resolvedAt && Number.isFinite(createdMs)
              ? Math.max(0.1, Number(((new Date(resolvedAt).getTime() - createdMs) / 3600_000).toFixed(2)))
              : null;

          const slaBreached = resolvedAt
            ? hasExplicitDueBy
              ? new Date(resolvedAt).getTime() > explicitDueMs
              : Boolean(t.is_escalated)
            : !isClosed &&
              (typeof t.is_escalated === 'boolean'
                ? t.is_escalated
                : hasExplicitDueBy && Date.now() > explicitDueMs);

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

          const rawDescText =
            (typeof t.description_text === 'string' && t.description_text.trim()) ||
            (typeof t.description === 'string' ? stripHtmlText(t.description) : '');
          const cleanDescription = rawDescText.slice(0, 600);

          const updatedKey = t.updated_at || '';
          ticketUpdatedAtMap.set(`${host}:${t.id}`, updatedKey);
          const noteCacheKey = `${host}:${t.id}:${updatedKey}`;

          const cf = t.custom_fields && typeof t.custom_fields === 'object' ? t.custom_fields : null;
          const hasInlineResField =
            Object.prototype.hasOwnProperty.call(t, 'resolution_notes') ||
            Object.prototype.hasOwnProperty.call(t, 'resolution_notes_html');
          const cfResolutionNote = extractCustomResolutionNote(cf);

          let resolvedNoteProp: {resolutionNotes: string | null} | Record<string, never> = {};
          if (hasInlineResField) {
            const rawRes =
              (typeof t.resolution_notes === 'string' && stripHtmlText(t.resolution_notes)) ||
              (typeof t.resolution_notes_html === 'string' ? stripHtmlText(t.resolution_notes_html) : '');
            const cleanNote = rawRes.slice(0, 600) || null;
            resolutionNotesCache.set(noteCacheKey, cleanNote);
            resolvedNoteProp = {resolutionNotes: cleanNote};
          } else if (cfResolutionNote !== undefined) {
            const cleanNote = cfResolutionNote || null;
            resolutionNotesCache.set(noteCacheKey, cleanNote);
            resolvedNoteProp = {resolutionNotes: cleanNote};
          } else if (resolutionNotesCache.has(noteCacheKey)) {
            resolvedNoteProp = {resolutionNotes: resolutionNotesCache.get(noteCacheKey) ?? null};
          }

          const deptFromId = t.department_id ? departmentMap.get(t.department_id) : undefined;
          const reqDeptId = t.requester?.department_ids?.[0];
          const reqDeptName =
            t.requester?.department_names?.[0]?.trim() ||
            (reqDeptId ? departmentMap.get(reqDeptId) : undefined);
          const cfStation = cf
            ? String(cf.station || cf.fire_station || cf.location || cf.site || cf.facility || '').trim()
            : '';
          const cfBattalion = cf
            ? [cf.battalion, cf.battalion_name, cf.division, cf.district]
                .map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''))
                .find((v) => v.length > 0) || ''
            : '';
          const combinedText = `${t.subject || ''} ${cleanDescription} ${t.department_name || ''} ${deptFromId || ''} ${reqDeptName || ''} ${t.requester?.location_name || ''}`;
          const stationMatch =
            cfStation ||
            t.requester?.location_name?.trim() ||
            deptFromId ||
            reqDeptName ||
            t.department_name?.trim() ||
            combinedText.match(/\b(?:Station|Stn\.?)\s*#?\s*(\d{1,3}|[A-Z]\d?)\b/i)?.[0] ||
            '';
          const battalionMatch =
            cfBattalion ||
            combinedText.match(/\b(?:Battalion|Batt\.?|Bn\.?)\s*#?\s*(\d{1,2})\b/i)?.[0] ||
            '';

          const rawTicketState =
            (typeof t.state === 'string' && t.state.trim()) ||
            (typeof t.sla_state === 'string' && t.sla_state.trim()) ||
            (cf && typeof cf.ticket_state === 'string' && cf.ticket_state.trim()) ||
            '';
          const isTicketEscalatedOverdue =
            !isClosed &&
            (typeof t.is_escalated === 'boolean'
              ? t.is_escalated
              : hasExplicitDueBy && Date.now() > explicitDueMs);
          const state = rawTicketState || (isTicketEscalatedOverdue ? 'Overdue' : status);
          const groupName = resolveRawTicketGroup(t, groupMap);

          ticketGroupMap.set(`${host}:${t.id}`, groupName);

          return {
            id: t.id,
            subject: t.subject || `Ticket #${t.id}`,
            status,
            state,
            priority,
            type: mapType(t.type),
            category: t.category || t.sub_category || 'General IT',
            agent: t.responder_id ? agentMap.get(t.responder_id) || `Agent #${t.responder_id}` : 'Unassigned',
            agentEmail: t.responder_id ? personDirectory.get(t.responder_id)?.email || null : null,
            group: groupName,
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
            ...resolvedNoteProp,
            ...(cleanDescription ? {description: cleanDescription} : {}),
            ...(stationMatch ? {station: stationMatch.replace(/^Stn\.?\s*/i, 'Station ')} : {}),
            ...(battalionMatch ? {battalion: normalizeBattalionLabel(battalionMatch)} : {}),
          };
        });

        const entry: FreshserviceTicketsCacheEntry = {
          fetchedAtMs: Date.now(),
          syncedAt: new Date().toISOString(),
          tickets: mapped,
          ticketScope,
        };
        freshserviceTicketsCache.set(cacheKey, entry);
        pruneTicketsCache();
        return entry;
      };

      const fetchAllTicketsEntry = async (): Promise<FreshserviceTicketsCacheEntry> => {
        const inflight = freshserviceTicketsInFlight.get(allCacheKey);
        if (inflight) return inflight;
        const promise = (async () => {
          try {
            const lookbackSince = new Date(Date.now() - 400 * 86400_000).toISOString();
            const rawTickets = await fetchFreshservicePaginated<FreshserviceTicketRaw>(
              host,
              apiKey,
              `/api/v2/tickets?include=stats,requester&updated_since=${encodeURIComponent(lookbackSince)}`,
              'tickets',
              15
            );
            return await mapTicketsAndCache(allCacheKey, rawTickets, 'all');
          } finally {
            freshserviceTicketsInFlight.delete(allCacheKey);
          }
        })();
        freshserviceTicketsInFlight.set(allCacheKey, promise);
        return promise;
      };

      if (!isAllDeptRequest) {
        const deptPlans = effectiveDepartments.map((dept) => {
          const norm = dept.toLowerCase();
          return {
            dept,
            norm,
            cacheKey: `${host}:dept:${norm}`,
            groupId: groupIdByNormName.get(norm),
          };
        });
        const uncachedCount = deptPlans.filter(
          (p) => !canUseCacheEntry(freshserviceTicketsCache.get(p.cacheKey))
        ).length;
        const allHaveGroupIds = deptPlans.every((p) => typeof p.groupId === 'number');

        // Only use per-group /tickets/filter when every requested department resolves cleanly
        // and fetching individually is fewer calls than loading the full ticket set once
        if (allHaveGroupIds && uncachedCount <= 4) {
          const loadSingleDeptEntry = async (
            cacheKey: string,
            groupId: number
          ): Promise<{entry: FreshserviceTicketsCacheEntry; fromCache: boolean}> => {
            const warm = freshserviceTicketsCache.get(cacheKey);
            if (canUseCacheEntry(warm)) {
              return {entry: warm, fromCache: true};
            }
            const inflight = freshserviceTicketsInFlight.get(cacheKey);
            if (inflight) {
              return {entry: await inflight, fromCache: true};
            }
            const task = (async () => {
              try {
                const rawFiltered = await fetchFreshserviceFilteredTicketsByGroup(
                  host,
                  apiKey,
                  groupId,
                  10
                );
                return await mapTicketsAndCache(cacheKey, rawFiltered, 'department');
              } finally {
                freshserviceTicketsInFlight.delete(cacheKey);
              }
            })();
            freshserviceTicketsInFlight.set(cacheKey, task);
            return {entry: await task, fromCache: false};
          };

          try {
            const results = await Promise.all(
              deptPlans.map((p) => loadSingleDeptEntry(p.cacheKey, p.groupId!))
            );
            const merged = results.flatMap((r) => r.entry.tickets);
            const oldestFetched = Math.min(...results.map((r) => r.entry.fetchedAtMs));
            const latestSyncedAt =
              results
                .map((r) => r.entry.syncedAt)
                .sort()
                .at(-1) || new Date(oldestFetched).toISOString();
            const allCached = results.every((r) => r.fromCache);
            respondWithTickets(merged, merged, latestSyncedAt, oldestFetched, allCached);
            return;
          } catch (filterErr) {
            const statusCode = (filterErr as Error & {statusCode?: number}).statusCode;
            if (statusCode === 400 || statusCode === 404 || statusCode === 422) {
              const fallbackEntry = await fetchAllTicketsEntry();
              respondWithEntry(fallbackEntry, false);
              return;
            }
            // Serve stale per-department caches when every requested dept has one during transient outage
            const staleEntries = deptPlans
              .map((p) => freshserviceTicketsCache.get(p.cacheKey))
              .filter((e): e is FreshserviceTicketsCacheEntry => Boolean(e));
            if (staleEntries.length === deptPlans.length) {
              const merged = staleEntries.flatMap((e) => e.tickets);
              const oldestFetched = Math.min(...staleEntries.map((e) => e.fetchedAtMs));
              const latestSyncedAt =
                staleEntries
                  .map((e) => e.syncedAt)
                  .sort()
                  .at(-1) || new Date(oldestFetched).toISOString();
              respondWithTickets(merged, merged, latestSyncedAt, oldestFetched, true);
              return;
            }
            throw filterErr;
          }
        }
      }

      const staleAll = freshserviceTicketsCache.get(allCacheKey);
      try {
        const allEntry = await fetchAllTicketsEntry();
        respondWithEntry(allEntry, false);
      } catch (fetchErr) {
        if (staleAll) {
          respondWithEntry(staleAll, true);
          return;
        }
        throw fetchErr;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch tickets from Freshservice.';
      res.status(502).json({error: message});
    }
  });

  app.post('/api/freshservice/hydrate-resolution-notes', async (req, res) => {
    const caller = (req as AuthenticatedRequest).authz!;
    const {host, apiKey} = resolveFreshserviceIntegrationConfig();
    if (!host || !apiKey) {
      res.status(400).json({error: 'Freshservice integration user credentials are not configured.'});
      return;
    }

    const rawIds = Array.isArray(req.body?.ticketIds) ? (req.body.ticketIds as unknown[]) : [];
    const parsedIds = Array.from(
      new Set(
        rawIds
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id > 0)
      )
    ).slice(0, 120);

    // Fail closed for restricted users: only hydrate ticket IDs verified to belong to their assigned departments
    const requestedIds = caller.allDepartments
      ? parsedIds
      : parsedIds.filter((id) => {
          const knownGroup = ticketGroupMap.get(`${host}:${id}`);
          return knownGroup !== undefined && isCallerDepartmentAllowed(knownGroup, caller);
        });

    if (requestedIds.length === 0) {
      res.json({notes: {}, rateLimited: false, remainingUncachedCount: 0});
      return;
    }

    loadResolutionNotesCache();

    const notes: Record<number, string | null> = {};
    const uncachedIds: number[] = [];

    for (const id of requestedIds) {
      const knownUpdatedAt = ticketUpdatedAtMap.get(`${host}:${id}`);
      if (knownUpdatedAt !== undefined) {
        const key = `${host}:${id}:${knownUpdatedAt}`;
        if (resolutionNotesCache.has(key)) {
          notes[id] = resolutionNotesCache.get(key) ?? null;
          continue;
        }
      } else {
        const prefix = `${host}:${id}:`;
        let matchedKey: string | undefined;
        for (const k of resolutionNotesCache.keys()) {
          if (k.startsWith(prefix)) {
            matchedKey = k;
            break;
          }
        }
        if (matchedKey) {
          notes[id] = resolutionNotesCache.get(matchedKey) ?? null;
          continue;
        }
      }
      uncachedIds.push(id);
    }

    const MAX_FETCH_PER_CALL = 20;
    const toFetch = uncachedIds.slice(0, MAX_FETCH_PER_CALL);
    const authHeader = buildFreshserviceAuthHeader(apiKey);

    let rateLimited = false;
    let retryAfterSec = 0;
    let addedCacheEntries = false;

    const CHUNK_SIZE = 4;
    for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
      const chunk = toFetch.slice(i, i + CHUNK_SIZE);
      let minRemaining = Number.POSITIVE_INFINITY;

      await Promise.all(
        chunk.map(async (id) => {
          try {
            const response = await fetch(`https://${host}/api/v2/tickets/${id}`, {
              headers: {
                Authorization: authHeader,
                'Content-Type': 'application/json',
              },
            });
            const remRaw = response.headers.get('x-ratelimit-remaining');
            const remNum = remRaw !== null ? Number(remRaw) : NaN;
            if (Number.isFinite(remNum)) {
              minRemaining = Math.min(minRemaining, remNum);
            }

            if (response.status === 429) {
              rateLimited = true;
              const retryRaw = Number(response.headers.get('retry-after') || 20);
              retryAfterSec = Math.max(retryAfterSec, Number.isFinite(retryRaw) && retryRaw > 0 ? Math.min(60, retryRaw) : 20);
              return;
            }
            if (!response.ok) return;

            const payload = (await response.json()) as {ticket?: FreshserviceTicketRaw};
            const ticket = payload?.ticket;
            if (!ticket) return;

            const rawRes =
              (typeof ticket.resolution_notes === 'string' && stripHtmlText(ticket.resolution_notes)) ||
              (typeof ticket.resolution_notes_html === 'string'
                ? stripHtmlText(ticket.resolution_notes_html)
                : '') ||
              extractCustomResolutionNote(
                ticket.custom_fields && typeof ticket.custom_fields === 'object' ? ticket.custom_fields : null
              ) ||
              '';
            const cleanNote = rawRes.slice(0, 600) || null;
            const updatedAt = ticket.updated_at || ticketUpdatedAtMap.get(`${host}:${id}`) || '';
            const latestGroup = resolveRawTicketGroup(
              ticket,
              hostGroupNameMap.get(host) ?? new Map<number, string>()
            );
            ticketUpdatedAtMap.set(`${host}:${id}`, updatedAt);
            ticketGroupMap.set(`${host}:${id}`, latestGroup);
            resolutionNotesCache.set(`${host}:${id}:${updatedAt}`, cleanNote);
            addedCacheEntries = true;
            if (isCallerDepartmentAllowed(latestGroup, caller)) {
              notes[id] = cleanNote;
            }
          } catch {
            // Skip transient ticket fetch failure
          }
        })
      );

      if (rateLimited) break;
      if (minRemaining <= 12 && i + CHUNK_SIZE < toFetch.length) {
        rateLimited = true;
        retryAfterSec = 15;
        break;
      }
    }

    if (addedCacheEntries) {
      persistResolutionNotesCache();
    }

    const fetchedOrCachedCount = Object.keys(notes).length;
    const remainingUncachedCount = Math.max(0, requestedIds.length - fetchedOrCachedCount);

    res.json({
      notes,
      rateLimited,
      ...(rateLimited ? {retryAfterSec: retryAfterSec || 15} : {}),
      remainingUncachedCount,
    });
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
    const caller = (req as AuthenticatedRequest).authz!;
    const rawTopGroup =
      typeof body.topGroup === 'string' && body.topGroup.trim() ? body.topGroup.trim() : null;
    const topGroup =
      rawTopGroup && isCallerDepartmentAllowed(rawTopGroup, caller) ? rawTopGroup : null;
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

  let xkcdLatestCache: {num: number; fetchedAtMs: number} | null = null;

  app.get('/api/xkcd/random', async (req, res) => {
    const rawExclude = typeof req.query.exclude === 'string' ? Number(req.query.exclude) : NaN;
    const excludeNum = Number.isInteger(rawExclude) && rawExclude > 0 ? rawExclude : null;

    const fetchJsonWithTimeout = async (url: string): Promise<Record<string, unknown> | null> => {
      try {
        const upstream = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          headers: {Accept: 'application/json'},
        });
        if (!upstream.ok) return null;
        const data = (await upstream.json()) as unknown;
        return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    };

    try {
      const nowMs = Date.now();
      let maxNum =
        xkcdLatestCache && nowMs - xkcdLatestCache.fetchedAtMs < 60 * 60_000
          ? xkcdLatestCache.num
          : 0;

      if (!maxNum) {
        const latest = await fetchJsonWithTimeout('https://xkcd.com/info.0.json');
        const parsedMax = typeof latest?.num === 'number' ? latest.num : NaN;
        if (!Number.isInteger(parsedMax) || parsedMax < 1) {
          res.status(502).json({error: 'Unable to reach xkcd right now. Please try again.'});
          return;
        }
        maxNum = parsedMax;
        xkcdLatestCache = {num: maxNum, fetchedAtMs: nowMs};
      }

      const monthNames = [
        'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
      ];

      for (let attempt = 0; attempt < 4; attempt++) {
        let candidate = Math.floor(Math.random() * maxNum) + 1;
        // Comic #404 is intentionally missing on xkcd.com
        if (candidate === 404 || (excludeNum !== null && maxNum > 2 && candidate === excludeNum)) {
          candidate = candidate < maxNum ? candidate + 1 : 1;
          if (candidate === 404) candidate = 405;
        }

        const raw = await fetchJsonWithTimeout(`https://xkcd.com/${candidate}/info.0.json`);
        if (!raw) continue;

        const num = typeof raw.num === 'number' ? raw.num : NaN;
        const title = typeof raw.safe_title === 'string' && raw.safe_title.trim()
          ? raw.safe_title.trim()
          : typeof raw.title === 'string'
            ? raw.title.trim()
            : '';
        const alt = typeof raw.alt === 'string' ? raw.alt.trim() : '';
        const imgRaw = typeof raw.img === 'string' ? raw.img.trim() : '';

        if (!Number.isInteger(num) || num < 1 || !title || !imgRaw) continue;

        // Strictly allow HTTPS images hosted on imgs.xkcd.com
        let validatedImg = '';
        try {
          const parsedImg = new URL(imgRaw);
          if (parsedImg.protocol === 'https:' && parsedImg.hostname === 'imgs.xkcd.com') {
            validatedImg = parsedImg.toString();
          }
        } catch {
          validatedImg = '';
        }
        if (!validatedImg) continue;

        const year = typeof raw.year === 'string' ? raw.year.trim() : '';
        const monthNum = typeof raw.month === 'string' ? Number(raw.month) : NaN;
        const day = typeof raw.day === 'string' ? raw.day.trim() : '';
        const dateLabel =
          year && Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12 && day
            ? `${monthNames[monthNum - 1]} ${Number(day) || day}, ${year}`
            : year;

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          num,
          title,
          alt,
          img: validatedImg,
          dateLabel,
          url: `https://xkcd.com/${num}/`,
        });
        return;
      }

      res.status(502).json({error: 'Unable to load a random xkcd cartoon right now. Please try again.'});
    } catch {
      res.status(502).json({error: 'Unable to load a random xkcd cartoon right now. Please try again.'});
    }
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
