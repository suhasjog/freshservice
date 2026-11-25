import React from 'react';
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
  if (!ticket) return null;
  const freshserviceUrl = buildFreshserviceTicketUrl(ticket.id, freshserviceDomain);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 dark:bg-slate-950/75 flex justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Ticket #${ticket.id} details`}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#0F1B2E] h-full border-l border-slate-200 dark:border-slate-800 p-6 overflow-y-auto flex flex-col justify-between shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                <span>Freshservice Ticket</span>
                {freshserviceUrl ? (
                  <a
                    href={freshserviceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ticket #${ticket.id} in Freshservice`}
                    className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 hover:underline"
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
              <h2 className="mt-1 text-base font-display font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                {ticket.subject}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ticket drawer"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Status</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{ticket.status}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Priority</div>
              <div
                className={`mt-1 font-semibold ${
                  ticket.priority === 'Urgent'
                    ? 'text-red-700 dark:text-red-400'
                    : ticket.priority === 'High'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {ticket.priority}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Assigned Agent</div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">{ticket.agent}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Group</div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">{ticket.group}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Category</div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">{ticket.category}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Channel</div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">{ticket.source}</div>
            </div>
            <div className="col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Requester</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{ticket.requester}</div>
              {ticket.requesterEmail && (
                <div className="mt-0.5 text-slate-600 dark:text-slate-400">{ticket.requesterEmail}</div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <h3 className="font-semibold text-slate-800 dark:text-slate-200">SLA & Timing Breakdown</h3>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">SLA Status</span>
              <span
                className={`font-semibold ${
                  ticket.slaBreached ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {ticket.slaBreached ? 'Breached Target' : 'Within SLA Target'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">Target Resolution Window</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {ticket.slaTargetHours}h
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">Actual Resolution Time</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {ticket.resolutionHours !== null ? formatHours(ticket.resolutionHours) : 'Open / Unresolved'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">First Response Time</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {ticket.firstResponseHours !== null ? formatHours(ticket.firstResponseHours) : 'Pending'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">Created At</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {new Date(ticket.createdAt).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80">
              <span className="text-slate-500 dark:text-slate-400">Due By</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {new Date(ticket.dueBy).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500 dark:text-slate-400">Resolved At</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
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
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white rounded-lg hover:bg-sky-800 dark:hover:bg-sky-500 transition-colors whitespace-nowrap"
            >
              Open in Freshservice
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${
              freshserviceUrl ? 'px-4' : 'w-full px-4'
            } py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer`}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
