import type {TicketRecord} from '../types/ticket';
import {isTicketActiveStatus, isTicketClosedStatus} from './ticketStatus';

export type HygieneFilterKind =
  | 'all'
  | 'unassigned'
  | 'open_gt_8h'
  | 'closed_no_resolution'
  | 'any_hygiene';

export type HygieneOpenAgeBucket =
  | 'all'
  | '8_24h'
  | '1_3d'
  | '3_7d'
  | 'over_7d';

const EIGHT_HOURS_MS = 8 * 3600_000;

/**
 * Active ticket with no assigned agent ("Unassigned" or blank).
 */
export function isTicketUnassigned(t: TicketRecord): boolean {
  if (!isTicketActiveStatus(t.status)) return false;
  const agent = (t.agent || '').trim().toLowerCase();
  return !agent || agent === 'unassigned';
}

/**
 * Ticket currently in "Open" status for strictly more than 8 hours.
 */
export function isTicketOpenOver8Hours(t: TicketRecord, nowMs = Date.now()): boolean {
  if (t.status.trim().toLowerCase() !== 'open') return false;
  const createdMs = new Date(t.createdAt).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs > EIGHT_HOURS_MS;
}

export function getOpenAgeHours(t: TicketRecord, nowMs = Date.now()): number {
  const createdMs = new Date(t.createdAt).getTime();
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, (nowMs - createdMs) / 3600_000);
}

export function matchesHygieneOpenAgeBucket(
  t: TicketRecord,
  bucket: HygieneOpenAgeBucket | undefined,
  nowMs = Date.now()
): boolean {
  if (!isTicketOpenOver8Hours(t, nowMs)) return false;
  if (!bucket || bucket === 'all') return true;
  const ageHours = getOpenAgeHours(t, nowMs);
  if (bucket === '8_24h') return ageHours > 8 && ageHours <= 24;
  if (bucket === '1_3d') return ageHours > 24 && ageHours <= 72;
  if (bucket === '3_7d') return ageHours > 72 && ageHours <= 168;
  return ageHours > 168;
}

/**
 * Closed/resolved ticket (excluding Canceled/Cancelled) that is confirmed missing a resolution note.
 */
export function isTicketClosedWithoutResolution(t: TicketRecord): boolean {
  if (!isTicketClosedStatus(t.status)) return false;
  if (/\bcancell?ed\b/i.test(t.status)) return false;
  if (t.resolutionNotes === undefined) return false;
  return !t.resolutionNotes || t.resolutionNotes.trim().length === 0;
}

/**
 * Closed/resolved (non-canceled) ticket whose resolution note has not yet been fetched from Freshservice.
 */
export function needsResolutionNoteVerification(t: TicketRecord): boolean {
  if (!isTicketClosedStatus(t.status)) return false;
  if (/\bcancell?ed\b/i.test(t.status)) return false;
  return t.resolutionNotes === undefined;
}

export function isTicketAnyHygieneIssue(t: TicketRecord, nowMs = Date.now()): boolean {
  return (
    isTicketUnassigned(t) ||
    isTicketOpenOver8Hours(t, nowMs) ||
    isTicketClosedWithoutResolution(t)
  );
}

export function matchesHygieneFilter(
  t: TicketRecord,
  kind: HygieneFilterKind | undefined,
  ageBucket?: HygieneOpenAgeBucket,
  nowMs = Date.now()
): boolean {
  if (!kind || kind === 'all') return true;
  if (kind === 'unassigned') return isTicketUnassigned(t);
  if (kind === 'open_gt_8h') return matchesHygieneOpenAgeBucket(t, ageBucket, nowMs);
  if (kind === 'closed_no_resolution') return isTicketClosedWithoutResolution(t);
  if (kind === 'any_hygiene') return isTicketAnyHygieneIssue(t, nowMs);
  return true;
}
