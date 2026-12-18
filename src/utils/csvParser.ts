import type {
  TicketPriority,
  TicketRecord,
  TicketSource,
  TicketStatus,
  TicketType,
} from '../types/ticket';
import {normalizeBattalionLabel} from './ticketLocation';
import {isTicketClosedStatus} from './ticketStatus';

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && next === '\n') i++;
        row.push(field.trim());
        if (row.some((cell) => cell.length > 0)) {
          rows.push(row);
        }
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizePriority(raw: string | undefined): TicketPriority {
  const v = (raw || '').toLowerCase();
  if (v.includes('urgent') || v === '4') return 'Urgent';
  if (v.includes('high') || v === '3') return 'High';
  if (v.includes('low') || v === '1') return 'Low';
  return 'Medium';
}

function normalizeStatus(raw: string | undefined): TicketStatus {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Open';

  const v = trimmed.toLowerCase();
  if (v === '2' || v === 'open') return 'Open';
  if (v === '3' || v === 'pending') return 'Pending';
  if (v === '4' || v === 'resolved') return 'Resolved';
  if (v === '5' || v === 'closed') return 'Closed';
  if (/^\d+$/.test(trimmed)) return `Status #${trimmed}`;

  return trimmed;
}

function normalizeType(raw: string | undefined): TicketType {
  const v = (raw || '').toLowerCase();
  if (v.includes('service') || v.includes('request')) return 'Service Request';
  if (v.includes('problem')) return 'Problem';
  if (v.includes('change')) return 'Change';
  return 'Incident';
}

function normalizeSource(raw: string | undefined): TicketSource {
  const v = (raw || '').toLowerCase();
  if (v.includes('email')) return 'Email';
  if (v.includes('phone') || v.includes('call')) return 'Phone';
  if (v.includes('slack')) return 'Slack';
  if (v.includes('team')) return 'Teams';
  return 'Portal';
}

function slaTargetForPriority(priority: TicketPriority): number {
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

function parseDateSafe(raw: string | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseDurationHours(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support "HH:MM:SS" or numeric hours
  if (/^\d+:\d{2}(:\d{2})?$/.test(trimmed)) {
    const parts = trimmed.split(':').map(Number);
    return Number((parts[0] + parts[1] / 60 + (parts[2] || 0) / 3600).toFixed(2));
  }
  const num = Number.parseFloat(trimmed.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) && num >= 0 ? Number(num.toFixed(2)) : null;
}

export function parseFreshserviceImport(content: string, fileName: string): TicketRecord[] {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error('The uploaded file is empty.');
  }

  // Try JSON import if .json or starts with [ or {
  if (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as {tickets?: unknown[]}).tickets)
        ? (parsed as {tickets: unknown[]}).tickets
        : null;

    if (!rawList) {
      throw new Error('JSON file must be an array of tickets or an object containing a "tickets" array.');
    }

    return mapRawObjectList(rawList as Record<string, unknown>[]);
  }

  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) {
    throw new Error('CSV file must contain a header row and at least one ticket row.');
  }

  const headers = rows[0].map(normalizeHeader);
  const objects: Record<string, unknown>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const record: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      record[headers[c]] = rows[i][c] ?? '';
    }
    objects.push(record);
  }

  return mapRawObjectList(objects);
}

function pickField(obj: Record<string, unknown>, candidates: string[]): string | undefined {
  for (const key of Object.keys(obj)) {
    const norm = normalizeHeader(key);
    if (candidates.includes(norm)) {
      const val = obj[key];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return undefined;
}

function mapRawObjectList(items: Record<string, unknown>[]): TicketRecord[] {
  const mapped: TicketRecord[] = [];

  items.forEach((item, idx) => {
    const idRaw = pickField(item, ['ticketid', 'id', 'displayid']);
    const idNum = idRaw ? Number.parseInt(idRaw.replace(/\D/g, ''), 10) : NaN;
    const id = Number.isFinite(idNum) && idNum > 0 ? idNum : 10000 + idx;

    const subject = pickField(item, ['subject', 'title', 'summary']) || `Ticket #${id}`;
    const priority = normalizePriority(pickField(item, ['priority']));
    const rawStateField = pickField(item, ['state', 'ticketstate', 'slastate']);
    const status = normalizeStatus(pickField(item, ['statusname', 'statuslabel', 'status', 'state']));
    const type = normalizeType(pickField(item, ['type', 'tickettype']));
    const category = pickField(item, ['category', 'subcategory', 'itemcategory']) || 'General IT';
    const agent = pickField(item, ['agent', 'responder', 'assignee', 'assignedto', 'agentname']) || 'Unassigned';
    const rawGroupsField = item.groups ?? item.Groups ?? item.group;
    let structuredGroup: string | undefined;
    if (Array.isArray(rawGroupsField) && rawGroupsField.length > 0) {
      const joined = rawGroupsField
        .map((g) =>
          typeof g === 'string'
            ? g.trim()
            : g && typeof g === 'object' && 'name' in g
              ? String((g as {name?: unknown}).name || '').trim()
              : ''
        )
        .filter(Boolean)
        .join(', ');
      if (joined) structuredGroup = joined;
    } else if (rawGroupsField && typeof rawGroupsField === 'object' && 'name' in rawGroupsField) {
      const name = String((rawGroupsField as {name?: unknown}).name || '').trim();
      if (name) structuredGroup = name;
    }
    const group =
      structuredGroup ||
      pickField(item, ['groups', 'group', 'groupname', 'agentgroup', 'agentgroups', 'department']) ||
      'Service Desk';
    const source = normalizeSource(pickField(item, ['source', 'channel']));
    const rawRequesterObj =
      item.requester && typeof item.requester === 'object'
        ? (item.requester as Record<string, unknown>)
        : null;
    const requester =
      (rawRequesterObj
        ? [rawRequesterObj.first_name, rawRequesterObj.last_name].filter(Boolean).join(' ').trim() ||
          String(rawRequesterObj.name || '').trim()
        : '') ||
      pickField(item, ['requester', 'requestername', 'createdby']) ||
      'Employee';
    const requesterEmail =
      (rawRequesterObj
        ? String(rawRequesterObj.email || rawRequesterObj.primary_email || '').trim() || null
        : null) ||
      pickField(item, ['requesteremail', 'requestoremail', 'email']) ||
      null;

    const createdDate =
      parseDateSafe(pickField(item, ['createdtime', 'createdat', 'createddate', 'created'])) || new Date();
    const firstRespDate = parseDateSafe(
      pickField(item, ['firstresponsetime', 'firstrespondedat', 'initialresponsetime'])
    );
    const resolvedDate = parseDateSafe(
      pickField(item, ['resolvedtime', 'resolvedat', 'closedtime', 'closedat'])
    );
    const slaTargetHours = slaTargetForPriority(priority);
    const dueByDate = parseDateSafe(pickField(item, ['duebytime', 'dueby', 'duedate']));

    const parsedResHrs = parseDurationHours(
      pickField(item, ['resolutiontimeinhrs', 'resolutionhours', 'resolutiontime'])
    );
    const computedResHrs =
      resolvedDate !== null
        ? Math.max(0.1, Number(((resolvedDate.getTime() - createdDate.getTime()) / 3600_000).toFixed(2)))
        : null;
    const resolutionHours = parsedResHrs ?? computedResHrs;

    const parsedFrHrs = parseDurationHours(
      pickField(item, ['firstresponsetimeinhrs', 'firstresponsehours'])
    );
    const computedFrHrs =
      firstRespDate !== null
        ? Math.max(0.05, Number(((firstRespDate.getTime() - createdDate.getTime()) / 3600_000).toFixed(2)))
        : null;
    const firstResponseHours = parsedFrHrs ?? computedFrHrs;

    const statusClosed = isTicketClosedStatus(status);
    const hasEscalatedFlag = typeof item.is_escalated === 'boolean';
    const slaRaw = (pickField(item, ['slabreached', 'resolutionslastatus', 'slastatus']) || '').toLowerCase();
    const slaBreached = slaRaw
      ? slaRaw.includes('true') || slaRaw.includes('breach') || slaRaw.includes('violat') || slaRaw === 'yes'
      : resolvedDate
        ? dueByDate !== null
          ? resolvedDate.getTime() > dueByDate.getTime()
          : Boolean(item.is_escalated)
        : !statusClosed &&
          (hasEscalatedFlag
            ? Boolean(item.is_escalated)
            : dueByDate !== null && Date.now() > dueByDate.getTime());

    const reopenedRaw = pickField(item, ['reopenedcount', 'reopened']);
    const reopenedCount = reopenedRaw ? Number.parseInt(reopenedRaw, 10) || 0 : 0;

    const rawDescription =
      pickField(item, ['descriptiontext', 'description', 'ticketdescription', 'details']) || '';
    const cleanDescription = rawDescription
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);

    const RESOLUTION_NOTE_KEYS = [
      'resolutionnotes',
      'resolutionnoteshtml',
      'resolutionnote',
      'resolutiontext',
      'resolutiondescription',
      'resolution',
      'resolutioncode',
      'closurenote',
      'closureremarks',
    ];
    const hasResolutionField = Object.keys(item).some((k) =>
      RESOLUTION_NOTE_KEYS.includes(normalizeHeader(k))
    );
    const rawResNotes = pickField(item, RESOLUTION_NOTE_KEYS) || '';
    const cleanResolutionNotes = rawResNotes
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);

    const combinedText = `${subject} ${cleanDescription}`;
    const rawStation =
      pickField(item, ['station', 'firestation', 'location', 'site', 'facility', 'department', 'requesterdepartment']) ||
      (rawRequesterObj ? String(rawRequesterObj.location_name || rawRequesterObj.department_name || '').trim() : '');
    const stationMatch =
      rawStation ||
      combinedText.match(/\b(?:Station|Stn\.?)\s*#?\s*(\d{1,3}|[A-Z]\d?)\b/i)?.[0] ||
      (/\bHQ\b|headquarters|training\s+center/i.test(combinedText) ? 'HQ / Admin' : '');
    const rawBattalion =
      pickField(item, ['battalion', 'battalionname', 'division', 'district']) || '';
    const battalionMatch =
      rawBattalion ||
      `${rawStation} ${combinedText}`.match(/\b(?:Battalion|Batt\.?|Bn\.?)\s*#?\s*(\d{1,2})\b/i)?.[0] ||
      '';

    const isOverdueFallback =
      !statusClosed &&
      (hasEscalatedFlag
        ? Boolean(item.is_escalated)
        : slaBreached || (dueByDate !== null && Date.now() > dueByDate.getTime()));
    const state = rawStateField || (isOverdueFallback ? 'Overdue' : status);

    mapped.push({
      id,
      subject,
      status,
      state,
      priority,
      type,
      category,
      agent,
      group,
      source,
      requester,
      requesterEmail,
      createdAt: createdDate.toISOString(),
      firstResponseAt: firstRespDate ? firstRespDate.toISOString() : null,
      resolvedAt:
        resolvedDate?.toISOString() ??
        (statusClosed
          ? new Date(createdDate.getTime() + (resolutionHours ?? 4) * 3600_000).toISOString()
          : null),
      dueBy: dueByDate ? dueByDate.toISOString() : '',
      firstResponseHours,
      resolutionHours,
      slaTargetHours,
      slaBreached,
      reopenedCount,
      ...(hasResolutionField ? {resolutionNotes: cleanResolutionNotes || null} : {}),
      ...(cleanDescription ? {description: cleanDescription} : {}),
      ...(stationMatch ? {station: stationMatch.replace(/^Stn\.?\s*/i, 'Station ')} : {}),
      ...(battalionMatch ? {battalion: normalizeBattalionLabel(battalionMatch)} : {}),
    });
  });

  if (mapped.length === 0) {
    throw new Error('No valid ticket records could be parsed from the file.');
  }

  return mapped.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function exportTicketsToCsv(tickets: TicketRecord[]): string {
  const headers = [
    'Ticket ID',
    'Subject',
    'Status',
    'State',
    'Priority',
    'Type',
    'Category',
    'Agent',
    'Group',
    'Source',
    'Requester',
    'Requester Email',
    'Created time',
    'First response time',
    'Resolved time',
    'Due by time',
    'Resolution time (in hrs)',
    'SLA breached',
    'Resolution Notes',
  ];

  const escapeCell = (val: string | number | boolean | null) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(',')];
  for (const t of tickets) {
    lines.push(
      [
        t.id,
        t.subject,
        t.status,
        t.state ?? t.status,
        t.priority,
        t.type,
        t.category,
        t.agent,
        t.group,
        t.source,
        t.requester,
        t.requesterEmail ?? '',
        t.createdAt,
        t.firstResponseAt ?? '',
        t.resolvedAt ?? '',
        t.dueBy,
        t.resolutionHours ?? '',
        t.slaBreached ? 'Yes' : 'No',
        t.resolutionNotes ?? '',
      ]
        .map(escapeCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
