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

export function extractTicketBattalion(t: TicketRecord): string {
  if (t.battalion && t.battalion.trim()) {
    return t.battalion.trim().replace(/^(?:Batt\.?|Bn\.?)\s*/i, 'Battalion ');
  }
  const hay = `${t.station || ''} ${t.subject} ${t.description || ''}`;
  const m = hay.match(/\b(?:Battalion|Batt\.?|Bn\.?)\s*#?\s*(\d{1,2})\b/i);
  if (m) return `Battalion ${m[1]}`;
  if (/\bHQ\b|headquarters|training\s+center/i.test(hay)) return 'Headquarters';
  return 'Unspecified';
}
