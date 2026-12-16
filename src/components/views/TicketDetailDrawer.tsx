import React, {useEffect} from 'react';
import {ExternalLink, X} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {formatHours} from '../../utils/analytics';
import {buildFreshserviceTicketUrl} from '../../utils/freshserviceUrl';

interface TicketDetailDrawerProps {
  ticket: TicketRecord | null;
  freshserviceDomain?: string | null;
  onClose: () => void;
}

export const TicketDetailDrawer: React.FC<TicketDetailDrawerProps> = ({
  ticket,
  freshserviceDomain,
  onClose,
}) => {
  useEffect(() => {
    if (!ticket) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ticket, onClose]);

  if (!ticket) return null;
  const freshserviceUrl = buildFreshserviceTicketUrl(ticket.id, freshserviceDomain);

  return (
    <div
      className="fixed inset-0 z-50 bg-md-scrim/45 flex justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Ticket #${ticket.id} details`}
    >
      <div
        className="w-full max-w-md bg-md-surface-lowest h-full border-l border-md-outline-variant/70 rounded-l-3xl p-6 overflow-y-auto flex flex-col justify-between shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-md-outline-variant/60">
            <div>
              <div className="text-xs font-mono tabular-nums text-md-on-surface-variant flex items-center gap-1.5 flex-wrap">
                <span>Freshservice Ticket</span>
                {freshserviceUrl ? (
                  <a
                    href={freshserviceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ticket #${ticket.id} in Freshservice`}
                    className="inline-flex items-center gap-1 font-semibold text-md-primary hover:underline"
                  >
                    #{ticket.id}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span>#{ticket.id}</span>
                )}
                <span aria-hidden="true">·</span>
                <span>{ticket.type}</span>
              </div>
              <h2 className="mt-1 text-base font-display font-semibold text-md-on-surface leading-snug">
                {ticket.subject}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ticket drawer"
              className="p-1.5 rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-md-on-surface-variant">Status</div>
              <div className="mt-1 font-semibold text-md-on-surface">{ticket.status}</div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">State</div>
              <div
                className={`mt-1 font-semibold ${
                  (ticket.state || ticket.status).toLowerCase().includes('overdue')
                    ? 'text-md-error'
                    : 'text-md-on-surface'
                }`}
              >
                {ticket.state || ticket.status}
              </div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">Priority</div>
              <div
                className={`mt-1 font-semibold ${
                  ticket.priority === 'Urgent'
                    ? 'text-md-error'
                    : ticket.priority === 'High'
                      ? 'text-md-warning'
                      : 'text-md-on-surface'
                }`}
              >
                {ticket.priority}
              </div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">Assigned Agent</div>
              <div className="mt-1 font-medium text-md-on-surface">{ticket.agent}</div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">Group</div>
              <div className="mt-1 font-medium text-md-on-surface">{ticket.group}</div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">Category</div>
              <div className="mt-1 font-medium text-md-on-surface">{ticket.category}</div>
            </div>
            <div>
              <div className="text-md-on-surface-variant">Channel</div>
              <div className="mt-1 font-medium text-md-on-surface">{ticket.source}</div>
            </div>
            {(ticket.station || ticket.battalion) && (
              <div className="col-span-2 pt-2 border-t border-md-outline-variant/40 grid grid-cols-2 gap-4">
                {ticket.station && (
                  <div>
                    <div className="text-md-on-surface-variant">Station / Location</div>
                    <div className="mt-1 font-medium text-md-on-surface">{ticket.station}</div>
                  </div>
                )}
                {ticket.battalion && (
                  <div>
                    <div className="text-md-on-surface-variant">Battalion</div>
                    <div className="mt-1 font-medium text-md-on-surface">{ticket.battalion}</div>
                  </div>
                )}
              </div>
            )}
            {ticket.description && (
              <div className="col-span-2 pt-2 border-t border-md-outline-variant/40">
                <div className="text-md-on-surface-variant">Description</div>
                <p className="mt-1 text-md-on-surface leading-relaxed">{ticket.description}</p>
              </div>
            )}
            {ticket.resolutionNotes !== undefined && (
              <div className="col-span-2 pt-2 border-t border-md-outline-variant/40">
                <div className="text-md-on-surface-variant">Resolution Notes</div>
                {ticket.resolutionNotes && ticket.resolutionNotes.trim() ? (
                  <p className="mt-1 text-md-on-surface leading-relaxed">
                    {ticket.resolutionNotes}
                  </p>
                ) : (
                  <p className="mt-1 text-md-error font-medium">
                    No resolution notes recorded
                  </p>
                )}
              </div>
            )}
            <div className="col-span-2 pt-2 border-t border-md-outline-variant/40">
              <div className="text-md-on-surface-variant">Requester</div>
              <div className="mt-1 font-semibold text-md-on-surface">{ticket.requester}</div>
              {ticket.requesterEmail && (
                <div className="mt-0.5 text-md-on-surface-variant">{ticket.requesterEmail}</div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-md-outline-variant/60 space-y-3 text-xs">
            <h3 className="font-semibold text-md-on-surface">SLA & Timing Breakdown</h3>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">SLA Status</span>
              <span
                className={`font-semibold ${
                  ticket.slaBreached ? 'text-md-error' : 'text-md-tertiary'
                }`}
              >
                {ticket.slaBreached ? 'Breached Target' : 'Within SLA Target'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">Target Resolution Window</span>
              <span className="font-mono tabular-nums text-md-on-surface">
                {ticket.slaTargetHours}h
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">Actual Resolution Time</span>
              <span className="font-mono tabular-nums text-md-on-surface">
                {ticket.resolutionHours !== null ? formatHours(ticket.resolutionHours) : 'Open / Unresolved'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">First Response Time</span>
              <span className="font-mono tabular-nums text-md-on-surface">
                {ticket.firstResponseHours !== null ? formatHours(ticket.firstResponseHours) : 'Pending'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">Created At</span>
              <span className="font-mono tabular-nums text-md-on-surface-variant">
                {new Date(ticket.createdAt).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-md-outline-variant/40">
              <span className="text-md-on-surface-variant">Due By</span>
              <span className="font-mono tabular-nums text-md-on-surface-variant">
                {ticket.dueBy ? new Date(ticket.dueBy).toLocaleString() : '—'}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-md-on-surface-variant">Resolved At</span>
              <span className="font-mono tabular-nums text-md-on-surface-variant">
                {ticket.resolvedAt ? new Date(ticket.resolvedAt).toLocaleString() : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-2.5">
          {freshserviceUrl && (
            <a
              href={freshserviceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium bg-md-primary text-md-on-primary rounded-full hover:brightness-110 transition-all whitespace-nowrap"
            >
              Open in Freshservice
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${
              freshserviceUrl ? 'px-5' : 'w-full px-5'
            } py-2.5 text-xs font-medium bg-md-surface-container text-md-on-surface rounded-full hover:bg-md-surface-high transition-colors cursor-pointer`}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
