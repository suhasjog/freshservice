import type {TicketPriority, TicketRecord} from '../types/ticket';
import {normalizeEmail} from './accessControl';
import {isTicketActiveStatus, isTicketClosedStatus} from './ticketStatus';

export type MyQueueSegment = 'all' | 'mine' | 'unassigned';
export type MyQueueStatusScope = 'active' | 'all' | 'closed';
export type MyQueueSortKey = 'newest' | 'oldest' | 'due_soonest' | 'priority';
export type MyQueueMatchMode = 'manual' | 'email' | 'display_name' | 'email_handle' | 'none';

export interface MyQueueAgentIdentity {
  mode: MyQueueMatchMode;
  matchedAgentNames: string[];
  label: string;
}

const PRIORITY_RANK: Record<TicketPriority, number> = {
  Urgent: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

/**
 * Returns true if the ticket has no assigned agent (blank or "Unassigned").
 */
export function isTicketAgentUnassigned(t: Pick<TicketRecord, 'agent'>): boolean {
  const normalized = (t.agent || '').trim().toLowerCase();
  return !normalized || normalized === 'unassigned';
}

/**
 * Returns true if the ticket status matches the requested queue status scope.
 */
export function matchesQueueStatusScope(
  t: Pick<TicketRecord, 'status'>,
  scope: MyQueueStatusScope
): boolean {
  if (scope === 'all') return true;
  if (scope === 'closed') return isTicketClosedStatus(t.status);
  return isTicketActiveStatus(t.status);
}

/**
 * Sorted list of distinct named agents present in the user's scoped ticket dataset.
 */
export function getAvailableQueueAgents(tickets: readonly TicketRecord[]): string[] {
  const seen = new Map<string, string>();
  for (const t of tickets) {
    if (isTicketAgentUnassigned(t)) continue;
    const trimmed = t.agent.trim();
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) seen.set(key, trimmed);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function normalizeTokenString(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Infers which Freshservice agent(s) correspond to the active user account.
 * Priority: manual override -> exact agentEmail -> exact displayName -> exact email local-part.
 */
export function resolveMatchedAgentIdentity(
  tickets: readonly TicketRecord[],
  userEmail: string,
  userDisplayName: string,
  manualAgentOverride?: string | null
): MyQueueAgentIdentity {
  const override = (manualAgentOverride || '').trim();
  if (override && override.toLowerCase() !== 'unassigned') {
    return {
      mode: 'manual',
      matchedAgentNames: [override],
      label: override,
    };
  }

  const normalizedEmail = normalizeEmail(userEmail);
  if (normalizedEmail) {
    const matchedByEmail = new Map<string, string>();
    for (const t of tickets) {
      if (isTicketAgentUnassigned(t)) continue;
      if (t.agentEmail && normalizeEmail(t.agentEmail) === normalizedEmail) {
        const trimmed = t.agent.trim();
        matchedByEmail.set(trimmed.toLowerCase(), trimmed);
      }
    }
    if (matchedByEmail.size > 0) {
      const names = Array.from(matchedByEmail.values()).sort((a, b) => a.localeCompare(b));
      return {
        mode: 'email',
        matchedAgentNames: names,
        label: names.join(', '),
      };
    }
  }

  const cleanDisplayName = (userDisplayName || '').trim().replace(/\s+/g, ' ');
  if (cleanDisplayName && !cleanDisplayName.includes('@')) {
    const target = cleanDisplayName.toLowerCase();
    const matched = new Map<string, string>();
    for (const t of tickets) {
      if (isTicketAgentUnassigned(t)) continue;
      const agentName = t.agent.trim();
      if (agentName.toLowerCase() === target) {
        matched.set(agentName.toLowerCase(), agentName);
      }
    }
    if (matched.size > 0) {
      const names = Array.from(matched.values()).sort((a, b) => a.localeCompare(b));
      return {
        mode: 'display_name',
        matchedAgentNames: names,
        label: names[0],
      };
    }
  }

  const localPart = normalizedEmail.split('@')[0] || '';
  const localCompact = normalizeTokenString(localPart);
  if (localCompact.length >= 4) {
    const localTokens = localPart
      .split(/[._-]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const matched = new Map<string, string>();
    for (const t of tickets) {
      if (isTicketAgentUnassigned(t)) continue;
      const agentName = t.agent.trim();
      const agentCompact = normalizeTokenString(agentName);
      const agentTokens = agentName
        .toLowerCase()
        .split(/\s+/)
        .map((p) => p.replace(/[^a-z0-9]/g, ''))
        .filter(Boolean);
      const matchesCompact = agentCompact === localCompact;
      const matchesAllTokens =
        localTokens.length >= 2 &&
        agentTokens.length === localTokens.length &&
        localTokens.every((tok, idx) => tok === agentTokens[idx]);
      if (matchesCompact || matchesAllTokens) {
        matched.set(agentName.toLowerCase(), agentName);
      }
    }
    if (matched.size > 0) {
      const names = Array.from(matched.values()).sort((a, b) => a.localeCompare(b));
      return {
        mode: 'email_handle',
        matchedAgentNames: names,
        label: names.join(', '),
      };
    }
  }

  return {
    mode: 'none',
    matchedAgentNames: [],
    label: '',
  };
}

/**
 * Returns true if the ticket is assigned to the resolved user identity.
 */
export function isTicketAssignedToMe(
  t: TicketRecord,
  userEmail: string,
  identity: MyQueueAgentIdentity
): boolean {
  if (isTicketAgentUnassigned(t)) return false;
  if (identity.mode === 'none') return false;

  const normalizedAgent = t.agent.trim().toLowerCase();
  if (identity.mode === 'manual') {
    return identity.matchedAgentNames.some(
      (name) => name.trim().toLowerCase() === normalizedAgent
    );
  }

  const normalizedEmail = normalizeEmail(userEmail);
  if (identity.mode === 'email' && normalizedEmail && t.agentEmail) {
    if (normalizeEmail(t.agentEmail) === normalizedEmail) return true;
  }

  return identity.matchedAgentNames.some(
    (name) => name.trim().toLowerCase() === normalizedAgent
  );
}

export function classifyQueueTicket(
  t: TicketRecord,
  userEmail: string,
  identity: MyQueueAgentIdentity,
  statusScope: MyQueueStatusScope
): 'mine' | 'unassigned' | 'other' {
  if (!matchesQueueStatusScope(t, statusScope)) return 'other';
  if (isTicketAgentUnassigned(t)) return 'unassigned';
  if (isTicketAssignedToMe(t, userEmail, identity)) return 'mine';
  return 'other';
}

export interface MyQueueFilterOptions {
  segment: MyQueueSegment;
  department: string;
  priority: string;
  search: string;
  sortBy: MyQueueSortKey;
}

export function filterAndSortMyQueueTickets(
  items: ReadonlyArray<{ticket: TicketRecord; bucket: 'mine' | 'unassigned'}>,
  options: MyQueueFilterOptions
): Array<{ticket: TicketRecord; bucket: 'mine' | 'unassigned'}> {
  const deptNorm = options.department.trim().toLowerCase();
  const priorityNorm = options.priority.trim().toLowerCase();
  const searchNorm = options.search.trim().toLowerCase();

  const filtered = items.filter(({ticket: t, bucket}) => {
    if (options.segment !== 'all' && bucket !== options.segment) return false;
    if (deptNorm && deptNorm !== 'all' && t.group.trim().toLowerCase() !== deptNorm) {
      return false;
    }
    if (priorityNorm && priorityNorm !== 'all' && t.priority.toLowerCase() !== priorityNorm) {
      return false;
    }
    if (searchNorm) {
      const haystack = [
        `#${t.id}`,
        String(t.id),
        t.subject,
        t.category,
        t.group,
        t.requester,
        t.requesterEmail || '',
        t.agent,
        t.status,
        t.state || '',
        t.station || '',
        t.battalion || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchNorm)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    const ta = a.ticket;
    const tb = b.ticket;
    if (options.sortBy === 'oldest') {
      return new Date(ta.createdAt).getTime() - new Date(tb.createdAt).getTime();
    }
    if (options.sortBy === 'due_soonest') {
      const da = ta.dueBy ? new Date(ta.dueBy).getTime() : Number.POSITIVE_INFINITY;
      const db = tb.dueBy ? new Date(tb.dueBy).getTime() : Number.POSITIVE_INFINITY;
      const va = Number.isFinite(da) ? da : Number.POSITIVE_INFINITY;
      const vb = Number.isFinite(db) ? db : Number.POSITIVE_INFINITY;
      if (va !== vb) return va - vb;
      return new Date(ta.createdAt).getTime() - new Date(tb.createdAt).getTime();
    }
    if (options.sortBy === 'priority') {
      const pa = PRIORITY_RANK[ta.priority] ?? 99;
      const pb = PRIORITY_RANK[tb.priority] ?? 99;
      if (pa !== pb) return pa - pb;
      return new Date(tb.createdAt).getTime() - new Date(ta.createdAt).getTime();
    }
    // newest
    return new Date(tb.createdAt).getTime() - new Date(ta.createdAt).getTime();
  });

  return sorted;
}

export function formatRelativeAge(isoDate: string, nowMs = Date.now()): string {
  const ms = new Date(isoDate).getTime();
  if (!Number.isFinite(ms)) return '—';
  const diffMinutes = Math.max(0, Math.round((nowMs - ms) / 60_000));
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}d ago`;
}

export function formatDueSummary(isoDate: string, isClosed: boolean, nowMs = Date.now()): {
  label: string;
  overdue: boolean;
} {
  if (!isoDate) return {label: 'No due date', overdue: false};
  const ms = new Date(isoDate).getTime();
  if (!Number.isFinite(ms)) return {label: '—', overdue: false};
  const diffMs = ms - nowMs;
  if (isClosed) {
    return {
      label: new Date(ms).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}),
      overdue: false,
    };
  }
  const absHours = Math.round(Math.abs(diffMs) / 3_600_000);
  if (diffMs < 0) {
    if (absHours < 24) return {label: `${absHours || 1}h overdue`, overdue: true};
    const days = Math.round(absHours / 24);
    return {label: `${days}d overdue`, overdue: true};
  }
  if (absHours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60_000));
    return {label: `Due in ${mins}m`, overdue: false};
  }
  if (absHours < 48) return {label: `Due in ${absHours}h`, overdue: false};
  const days = Math.round(absHours / 24);
  return {label: `Due in ${days}d`, overdue: false};
}
