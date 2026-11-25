export const DEFAULT_FRESHSERVICE_DOMAIN = 'cccfpd.freshservice.com';

export function normalizeFreshserviceHost(rawDomain?: string | null): string | null {
  if (!rawDomain) return null;
  let cleaned = rawDomain.trim().toLowerCase();
  if (!cleaned) return null;

  cleaned = cleaned.replace(/^https?:\/\//, '');
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx >= 0) {
    cleaned = cleaned.slice(0, slashIdx);
  }
  const queryIdx = cleaned.indexOf('?');
  if (queryIdx >= 0) {
    cleaned = cleaned.slice(0, queryIdx);
  }
  const hashIdx = cleaned.indexOf('#');
  if (hashIdx >= 0) {
    cleaned = cleaned.slice(0, hashIdx);
  }
  cleaned = cleaned.trim();
  if (!cleaned) return null;

  // Bare subdomain like "cccfpd" -> "cccfpd.freshservice.com"
  if (!cleaned.includes('.')) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cleaned)) {
      return null;
    }
    return `${cleaned}.freshservice.com`;
  }

  // Full hostname (e.g., "cccfpd.freshservice.com" or custom support domain)
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      cleaned
    )
  ) {
    return null;
  }
  return cleaned;
}

export function buildFreshserviceTicketUrl(
  ticketId: number,
  domain?: string | null
): string | null {
  if (!Number.isFinite(ticketId)) return null;
  const cleanId = Math.trunc(ticketId);
  if (cleanId <= 0) return null;

  const host = normalizeFreshserviceHost(domain) ?? DEFAULT_FRESHSERVICE_DOMAIN;
  return `https://${host}/a/tickets/${cleanId}`;
}
