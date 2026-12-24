import type {
  Granularity,
  TicketRecord,
  WorkspaceViewId,
} from '../types/ticket';
import type {ExecutiveDrilldownPatch} from '../components/views/ExecutiveDashboardView';
import type {ExplorerFilterState} from '../components/views/TicketExplorerView';
import {buildFreshserviceTicketUrl} from './freshserviceUrl';

export type SharedChartKind = 'bar' | 'stacked' | 'line' | 'donut';
export type SharedDimensionKey =
  | 'category'
  | 'agent'
  | 'group'
  | 'priority'
  | 'status'
  | 'type'
  | 'source'
  | 'sla'
  | 'week'
  | 'month';
export type SharedMeasureKey =
  | 'count'
  | 'breached'
  | 'slaPct'
  | 'medianRes'
  | 'avgRes'
  | 'medianFrMin';

export type DashboardFocusChartId =
  | 'weekly'
  | 'aging'
  | 'agent'
  | 'hygiene_unassigned'
  | 'hygiene_open_8h'
  | 'hygiene_no_resolution'
  | 'hygiene_location';

export interface SharedCustomChartConfig {
  chartKind: SharedChartKind;
  groupBy: SharedDimensionKey;
  stackBy: SharedDimensionKey;
  measure: SharedMeasureKey;
  customTitle?: string;
}

export interface ParsedShareUrlState {
  view: WorkspaceViewId | null;
  dept: string | null;
  granularity: Granularity | null;
  periodKey: string | null;
  focusChart: DashboardFocusChartId | null;
  customChart: SharedCustomChartConfig | null;
  drill: ExecutiveDrilldownPatch | null;
  explorer: Partial<ExplorerFilterState> | null;
}

export function encodeSharePayload(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSharePayload<T>(encoded: string): T | null {
  try {
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

export function buildChartShareUrl(options: {
  view: WorkspaceViewId;
  dept?: string | null;
  granularity?: Granularity;
  periodKey?: string | null;
  focusChart?: DashboardFocusChartId | null;
  customChart?: SharedCustomChartConfig | null;
  drill?: ExecutiveDrilldownPatch | null;
  explorer?: Partial<ExplorerFilterState> | null;
}): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('view', options.view);
  if (options.dept && options.dept.trim()) {
    url.searchParams.set('dept', options.dept.trim());
  }
  if (options.granularity) {
    url.searchParams.set('gran', options.granularity);
  }
  if (options.periodKey) {
    url.searchParams.set('period', options.periodKey);
  }
  if (options.focusChart) {
    url.searchParams.set('focusChart', options.focusChart);
  }
  if (options.customChart) {
    url.searchParams.set('chart', encodeSharePayload(options.customChart));
  }
  if (options.drill) {
    url.searchParams.set('drill', encodeSharePayload(options.drill));
  }
  if (options.explorer) {
    url.searchParams.set('explorer', encodeSharePayload(options.explorer));
  }
  return url.toString();
}

const VALID_VIEWS: readonly WorkspaceViewId[] = [
  'simple',
  'queue',
  'overview',
  'executive',
  'workload',
  'forecast',
  'hygiene',
  'explorer',
];

const VALID_GRANS: readonly Granularity[] = ['week', 'month', 'quarter'];
const VALID_FOCUS_CHARTS: readonly DashboardFocusChartId[] = [
  'weekly',
  'aging',
  'agent',
  'hygiene_unassigned',
  'hygiene_open_8h',
  'hygiene_no_resolution',
  'hygiene_location',
];

export function parseChartShareUrl(): ParsedShareUrlState {
  const empty: ParsedShareUrlState = {
    view: null,
    dept: null,
    granularity: null,
    periodKey: null,
    focusChart: null,
    customChart: null,
    drill: null,
    explorer: null,
  };
  if (typeof window === 'undefined') return empty;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawView = params.get('view');
    const rawDept = params.get('dept');
    const rawGran = params.get('gran');
    const rawPeriod = params.get('period');
    const rawFocus = params.get('focusChart');
    const rawChart = params.get('chart');
    const rawDrill = params.get('drill');
    const rawExplorer = params.get('explorer');

    return {
      view:
        rawView && (VALID_VIEWS as readonly string[]).includes(rawView)
          ? (rawView as WorkspaceViewId)
          : null,
      dept: rawDept && rawDept.trim() ? rawDept.trim() : null,
      granularity:
        rawGran && (VALID_GRANS as readonly string[]).includes(rawGran)
          ? (rawGran as Granularity)
          : null,
      periodKey: rawPeriod && rawPeriod.trim() ? rawPeriod.trim() : null,
      focusChart:
        rawFocus && (VALID_FOCUS_CHARTS as readonly string[]).includes(rawFocus)
          ? (rawFocus as DashboardFocusChartId)
          : null,
      customChart: rawChart ? decodeSharePayload<SharedCustomChartConfig>(rawChart) : null,
      drill: rawDrill ? decodeSharePayload<ExecutiveDrilldownPatch>(rawDrill) : null,
      explorer: rawExplorer ? decodeSharePayload<Partial<ExplorerFilterState>>(rawExplorer) : null,
    };
  } catch {
    return empty;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when Clipboard API is restricted in sandboxed frames
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', 'true');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, 'https://localhost');
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return rawUrl;
    }
  } catch {
    // Ignore invalid URLs
  }
  return null;
}

export interface ShareHtmlSegment {
  key: string;
  label: string;
  metricSummary: string;
  portalUrl?: string | null;
  tickets: TicketRecord[];
}

export interface InteractiveShareHtmlOptions {
  title: string;
  subtitle: string;
  svgMarkup: string;
  liveShareUrl: string;
  freshserviceDomain?: string | null;
  segments: ShareHtmlSegment[];
}

export function buildInteractiveShareHtml(options: InteractiveShareHtmlOptions): string {
  const {title, subtitle, svgMarkup, liveShareUrl, freshserviceDomain, segments} = options;
  const generatedLabel = new Date().toLocaleString();
  const safeLiveUrl = safeHref(liveShareUrl);

  const sanitizedSegments = segments.map((seg) => ({
    key: seg.key,
    label: seg.label,
    metricSummary: seg.metricSummary,
    portalUrl: safeHref(seg.portalUrl),
    tickets: seg.tickets.slice(0, 250).map((t) => ({
      id: t.id,
      subject: t.subject,
      status: t.status,
      state: t.state || t.status,
      priority: t.priority,
      agent: t.agent,
      created: t.createdAt.slice(0, 10),
      dueBy: t.dueBy ? t.dueBy.slice(0, 10) : '—',
      url: safeHref(buildFreshserviceTicketUrl(t.id, freshserviceDomain)),
    })),
  }));

  // Prevent closing </script> inside serialized JSON
  const serializedSegments = JSON.stringify(sanitizedSegments).replace(/</g, '\\u003c');

  // Ensure SVG renders crisply inside standalone HTML without Tailwind CSS classes
  const styledSvg = svgMarkup.includes('xmlns=')
    ? svgMarkup
    : svgMarkup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --primary: #1d4ed8;
      --primary-soft: #eff6ff;
      --error-bg: #fee2e2;
      --error-fg: #991b1b;
      --md-surface-lowest: #ffffff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .container { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px 24px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em; }
    .subtitle { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
    .meta { margin-top: 6px; font-size: 11px; color: var(--muted); }
    .btn {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 8px 14px; border-radius: 9999px; font-size: 12px; font-weight: 600;
      text-decoration: none; border: 1px solid var(--border); background: var(--card); color: var(--text);
      cursor: pointer;
    }
    .btn-primary { background: var(--primary); color: #ffffff; border-color: var(--primary); }
    .btn-primary:hover { filter: brightness(1.08); }
    .chart-wrap { width: 100%; overflow-x: auto; padding: 8px 0; }
    .chart-wrap svg { width: 100%; max-width: 900px; height: auto; display: block; margin: 0 auto; }
    .chart-wrap svg text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; fill: #334155; }
    .chart-wrap svg .fill-md-on-surface { fill: #0f172a; }
    .chart-wrap svg .fill-md-on-surface-variant, .chart-wrap svg .fill-md-outline { fill: #64748b; }
    .chart-wrap svg .fill-md-primary { fill: #1d4ed8; }
    .chart-wrap svg .fill-md-secondary { fill: #0284c7; }
    .chart-wrap svg .stroke-md-primary { stroke: #1d4ed8; }
    .chart-wrap svg .stroke-md-surface-lowest { stroke: #ffffff; }
    .chart-wrap svg .stroke-md-outline-variant\\/50, .chart-wrap svg .text-md-outline-variant\\/40 { stroke: #e2e8f0; color: #e2e8f0; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .chip {
      padding: 6px 12px; border-radius: 9999px; border: 1px solid var(--border);
      background: #f8fafc; font-size: 12px; font-weight: 500; cursor: pointer; color: var(--text);
    }
    .chip.active { background: var(--primary-soft); border-color: var(--primary); color: var(--primary); font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
    th { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); color: var(--muted); font-weight: 600; }
    td { padding: 8px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    tr:hover td { background: #f8fafc; }
    a.ticket-link { color: var(--primary); font-weight: 600; text-decoration: none; font-family: ui-monospace, SFMono-Regular, monospace; }
    a.ticket-link:hover { text-decoration: underline; }
    .badge-overdue { display: inline-block; padding: 2px 8px; border-radius: 9999px; background: var(--error-bg); color: var(--error-fg); font-weight: 600; font-size: 11px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card header">
      <div>
        <h1>${escapeHtml(title)}</h1>
        <p class="subtitle">${escapeHtml(subtitle)}</p>
        <p class="meta">Generated ${escapeHtml(generatedLabel)} · Click any segment below to view tickets &amp; open Freshservice links</p>
      </div>
      <div>
        ${safeLiveUrl ? `<a class="btn btn-primary" href="${escapeHtml(safeLiveUrl)}" target="_blank" rel="noopener noreferrer">Open Live Chart in App &#8599;</a>` : ''}
      </div>
    </div>

    <div class="card">
      <div class="chart-wrap" id="chart-container">
        ${styledSvg}
      </div>
      <div class="chips" id="segment-chips"></div>
    </div>

    <div class="card" id="tickets-card">
      <div class="header" style="align-items: center;">
        <div>
          <h2 id="tickets-heading" style="margin:0; font-size:15px;">Tickets</h2>
          <p id="tickets-sub" class="subtitle" style="margin-top:2px;"></p>
        </div>
        <a id="segment-portal-link" class="btn" style="display:none;" target="_blank" rel="noopener noreferrer">Open Filtered Segment in App &#8599;</a>
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Subject</th>
              <th>Agent</th>
              <th>Status</th>
              <th>State</th>
              <th>Priority</th>
              <th>Created</th>
              <th>Due By</th>
            </tr>
          </thead>
          <tbody id="tickets-body"></tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    (function() {
      var segments = ${serializedSegments};
      var chipsEl = document.getElementById('segment-chips');
      var headingEl = document.getElementById('tickets-heading');
      var subEl = document.getElementById('tickets-sub');
      var bodyEl = document.getElementById('tickets-body');
      var portalLinkEl = document.getElementById('segment-portal-link');
      var activeIdx = 0;

      function esc(s) {
        return String(s == null ? '' : s)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      }

      function render(idx) {
        activeIdx = idx;
        var chips = chipsEl.querySelectorAll('.chip');
        for (var i = 0; i < chips.length; i++) {
          chips[i].classList.toggle('active', i === idx);
        }
        var seg = segments[idx];
        if (!seg) {
          headingEl.textContent = 'No tickets';
          bodyEl.innerHTML = '';
          return;
        }
        headingEl.textContent = seg.label + ' (' + seg.tickets.length + (seg.tickets.length === 1 ? ' ticket)' : ' tickets)');
        subEl.textContent = seg.metricSummary || '';
        if (seg.portalUrl) {
          portalLinkEl.href = seg.portalUrl;
          portalLinkEl.style.display = 'inline-flex';
        } else {
          portalLinkEl.style.display = 'none';
        }
        var rows = '';
        for (var j = 0; j < seg.tickets.length; j++) {
          var t = seg.tickets[j];
          var idHtml = t.url
            ? '<a class="ticket-link" href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer">#' + esc(t.id) + ' &#8599;</a>'
            : '#' + esc(t.id);
          var isOverdue = String(t.state || '').toLowerCase().indexOf('overdue') !== -1;
          var stateHtml = isOverdue ? '<span class="badge-overdue">' + esc(t.state) + '</span>' : esc(t.state);
          rows += '<tr>'
            + '<td>' + idHtml + '</td>'
            + '<td>' + esc(t.subject) + '</td>'
            + '<td>' + esc(t.agent) + '</td>'
            + '<td>' + esc(t.status) + '</td>'
            + '<td>' + stateHtml + '</td>'
            + '<td>' + esc(t.priority) + '</td>'
            + '<td>' + esc(t.created) + '</td>'
            + '<td>' + esc(t.dueBy) + '</td>'
            + '</tr>';
        }
        if (!rows) {
          rows = '<tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">No tickets in this segment.</td></tr>';
        }
        bodyEl.innerHTML = rows;
      }

      for (var i = 0; i < segments.length; i++) {
        (function(idx, seg) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip' + (idx === 0 ? ' active' : '');
          btn.textContent = seg.label + ' · ' + seg.metricSummary;
          btn.onclick = function() { render(idx); };
          chipsEl.appendChild(btn);
        })(i, segments[i]);
      }

      var svgNodes = document.querySelectorAll('#chart-container [data-seg-idx]');
      for (var k = 0; k < svgNodes.length; k++) {
        (function(node) {
          node.style.cursor = 'pointer';
          node.addEventListener('click', function(e) {
            e.preventDefault();
            var idx = Number(node.getAttribute('data-seg-idx'));
            if (!Number.isNaN(idx) && segments[idx]) {
              render(idx);
              document.getElementById('tickets-card').scrollIntoView({behavior: 'smooth', block: 'nearest'});
            }
          });
        })(svgNodes[k]);
      }

      if (segments.length > 0) render(0);
    })();
  </script>
</body>
</html>`;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
