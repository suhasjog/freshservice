import React from 'react';
import {X} from 'lucide-react';
import type {TicketRecord} from '../../types/ticket';
import {formatHours} from '../../utils/analytics';

interface TicketDetailDrawerProps {
  ticket: TicketRecord | null;
  onClose: () => void;
}

export const TicketDetailDrawer: React.FC<TicketDetailDrawerProps> = ({ticket, onClose}) => {
  if (!ticket) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Ticket #${ticket.id} details`}
    >
      <div
        className="w-full max-w-md bg-white h-full border-l border-slate-200 p-6 overflow-y-auto flex flex-col justify-between"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="text-xs font-mono tabular-nums text-slate-500">
                Freshservice Ticket #{ticket.id} · {ticket.type}
              </div>
              <h2 className="mt-1 text-base font-display font-semibold text-slate-900 leading-snug">
                {ticket.subject}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ticket drawer"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Status</div>
              <div className="mt-1 font-semibold text-slate-900">{ticket.status}</div>
            </div>
            <div>
              <div className="text-slate-500">Priority</div>
              <div
                className={`mt-1 font-semibold ${
                  ticket.priority === 'Urgent'
                    ? 'text-red-700'
                    : ticket.priority === 'High'
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }`}
              >
                {ticket.priority}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Assigned Agent</div>
              <div className="mt-1 font-medium text-slate-900">{ticket.agent}</div>
            </div>
            <div>
              <div className="text-slate-500">Support Group</div>
              <div className="mt-1 font-medium text-slate-900">{ticket.group}</div>
            </div>
            <div>
              <div className="text-slate-500">Category</div>
              <div className="mt-1 font-medium text-slate-900">{ticket.category}</div>
            </div>
            <div>
              <div className="text-slate-500">Channel</div>
              <div className="mt-1 font-medium text-slate-900">{ticket.source}</div>
            </div>
            <div className="col-span-2 pt-2 border-t border-slate-100">
              <div className="text-slate-500">Requester</div>
              <div className="mt-1 font-semibold text-slate-900">{ticket.requester}</div>
              {ticket.requesterEmail && (
                <div className="mt-0.5 text-slate-600">{ticket.requesterEmail}</div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <h3 className="font-semibold text-slate-800">SLA & Timing Breakdown</h3>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">SLA Status</span>
              <span
                className={`font-semibold ${
                  ticket.slaBreached ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {ticket.slaBreached ? 'Breached Target' : 'Within SLA Target'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Target Resolution Window</span>
              <span className="font-mono tabular-nums text-slate-900">
                {ticket.slaTargetHours}h
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Actual Resolution Time</span>
              <span className="font-mono tabular-nums text-slate-900">
                {ticket.resolutionHours !== null ? formatHours(ticket.resolutionHours) : 'Open / Unresolved'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">First Response Time</span>
              <span className="font-mono tabular-nums text-slate-900">
                {ticket.firstResponseHours !== null ? formatHours(ticket.firstResponseHours) : 'Pending'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Created At</span>
              <span className="font-mono tabular-nums text-slate-700">
                {new Date(ticket.createdAt).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Due By</span>
              <span className="font-mono tabular-nums text-slate-700">
                {new Date(ticket.dueBy).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500">Resolved At</span>
              <span className="font-mono tabular-nums text-slate-700">
                {ticket.resolvedAt ? new Date(ticket.resolvedAt).toLocaleString() : '—'}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full py-2 px-4 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          Close Inspector
        </button>
      </div>
    </div>
  );
};
