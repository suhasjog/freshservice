import type {TicketRecord} from '../types/ticket';

export function extractTicketLocation(t: TicketRecord): string {
  if (t.station && t.station.trim()) {
    return t.station.trim().replace(/^Stn\.?\s*/i, 'Station ');
  }
  const hay = `${t.subject} ${t.description || ''}`;
  const m = hay.match(/\b(?:Station|Stn\.?)\s*#?\s*(\d{1,3}|[A-Z]\d?)\b/i);
  if (m) return `Station ${m[1]}`;
  if (/\bHQ\b|headquarters|training\s+center/i.test(hay)) return 'HQ / Admin';
  return 'Unspecified';
}

export function normalizeBattalionLabel(raw: string): string {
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

export function extractTicketBattalion(t: TicketRecord): string {
  if (t.battalion && t.battalion.trim()) {
    const normalized = normalizeBattalionLabel(t.battalion);
    if (normalized) return normalized;
  }
  const hay = `${t.station || ''} ${t.subject} ${t.description || ''}`;
  const m = hay.match(/\b(?:Battalion|Batt\.?|Bn\.?)\s*#?\s*(\d{1,2})\b/i);
  if (m) return `Battalion ${m[1]}`;
  if (/\bHQ\b|headquarters|training\s+center/i.test(hay)) return 'Headquarters';
  return 'Unspecified';
}
