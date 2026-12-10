/**
 * Shared helpers for classifying and ordering real Freshservice ticket statuses
 * (including custom statuses like "Waiting for Third Party", "On Hold", etc.).
 */

const CLOSED_STATUS_KEYWORDS = [
  'resolved',
  'closed',
  'cancelled',
  'canceled',
  'completed',
  'done',
];

const STATUS_PRIORITY_ORDER: Record<string, number> = {
  open: 0,
  'in progress': 1,
  'being processed': 2,
  pending: 3,
  resolved: 100,
  closed: 101,
};

/**
 * Returns true if a ticket status represents a resolved/closed/terminal state.
 * Active or waiting statuses (e.g. "Open", "Pending", "Waiting for Third Party",
 * "On Hold", "In Progress") return false so they remain counted in active queues.
 */
export function isTicketClosedStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  const normalized = status.trim().toLowerCase();
  if (!normalized) return false;
  return CLOSED_STATUS_KEYWORDS.some((kw) => normalized === kw || normalized.includes(kw));
}

/**
 * Returns true if a ticket status represents an active/open/waiting queue state.
 */
export function isTicketActiveStatus(status: string | null | undefined): boolean {
  return !isTicketClosedStatus(status);
}

/**
 * Deterministic ordering for status filter lists and breakdowns:
 * standard active statuses first, custom active statuses alphabetically, then Resolved/Closed.
 */
export function compareTicketStatuses(a: string, b: string): number {
  const aNorm = a.trim().toLowerCase();
  const bNorm = b.trim().toLowerCase();
  const aRank = STATUS_PRIORITY_ORDER[aNorm] ?? (isTicketClosedStatus(a) ? 99 : 50);
  const bRank = STATUS_PRIORITY_ORDER[bNorm] ?? (isTicketClosedStatus(b) ? 99 : 50);
  if (aRank !== bRank) return aRank - bRank;
  return a.localeCompare(b);
}
