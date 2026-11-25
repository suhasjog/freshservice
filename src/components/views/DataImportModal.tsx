import React, {useEffect, useRef, useState} from 'react';
import {Download, RefreshCw, Upload, X} from 'lucide-react';
import type {DataSourceMeta, TicketRecord} from '../../types/ticket';
import {exportTicketsToCsv, parseFreshserviceImport} from '../../utils/csvParser';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSource: DataSourceMeta;
  sampleTickets: TicketRecord[];
  onLoadTickets: (tickets: TicketRecord[], meta: DataSourceMeta) => void;
}

export const DataImportModal: React.FC<DataImportModalProps> = ({
  isOpen,
  onClose,
  currentSource,
  sampleTickets,
  onLoadTickets,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [apiStatus, setApiStatus] = useState<{configured: boolean; domain: string | null}>({
    configured: false,
    domain: null,
  });
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    fetch('/api/freshservice/status')
      .then(async (r) => {
        const txt = await r.text();
        return JSON.parse(txt) as {configured?: boolean; domain?: string | null};
      })
      .then((data) => {
        setApiStatus({
          configured: Boolean(data.configured),
          domain: data.domain || null,
        });
      })
      .catch(() => {
        setApiStatus({configured: false, domain: null});
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFile = async (file: File) => {
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = parseFreshserviceImport(text, file.name);
      onLoadTickets(parsed, {
        kind: 'csv',
        label: `Imported: ${file.name}`,
        syncedAt: new Date().toISOString(),
        ticketCount: parsed.length,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to parse the uploaded file.');
    }
  };

  const handleApiSync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/freshservice/tickets');
      const rawText = await res.text();
      let data: {error?: string; domain?: string; syncedAt?: string; tickets?: TicketRecord[]} | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
      if (!data) {
        throw new Error(`Freshservice proxy returned an unexpected response (HTTP ${res.status}).`);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Freshservice API sync failed.');
      }
      if (!Array.isArray(data.tickets) || data.tickets.length === 0) {
        throw new Error('Connected to Freshservice, but no tickets were returned.');
      }
      onLoadTickets(data.tickets, {
        kind: 'freshservice_api',
        label: `Live Sync (${data.domain})`,
        syncedAt: data.syncedAt || new Date().toISOString(),
        ticketCount: data.tickets.length,
        domain: data.domain,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync with Freshservice.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = exportTicketsToCsv(sampleTickets.slice(0, 15));
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'freshservice-export-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetSample = () => {
    onLoadTickets(sampleTickets, {
      kind: 'sample',
      label: 'Sample 52-Week IT Service Desk',
      syncedAt: new Date().toISOString(),
      ticketCount: sampleTickets.length,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-slate-950/75 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Import Freshservice Ticket Data"
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-xl p-6 space-y-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
              Freshservice Data Source
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Active: {currentSource.label} · {currentSource.ticketCount} tickets
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 text-xs text-red-800 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Option 1: Upload Freshservice CSV / JSON Export */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              1. Upload Freshservice CSV or JSON Export
            </h3>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1 text-xs text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download CSV Template
            </button>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            className={`border border-dashed rounded-xl p-6 text-center transition-colors ${
              isDragging
                ? 'border-sky-600 dark:border-sky-400 bg-sky-50 dark:bg-sky-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
            }`}
          >
            <Upload className="w-5 h-5 text-slate-500 dark:text-slate-400 mx-auto mb-2" />
            <p className="text-xs text-slate-700 dark:text-slate-200 font-medium">
              Drop a Freshservice ticket export (.csv or .json) here
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Supports standard Freshservice columns: Ticket ID, Subject, Status, Priority, Agent, Groups, Created time, Resolved time, SLA breached
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 px-4 py-1.5 text-xs font-medium bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Choose File
            </button>
          </div>
        </div>

        {/* Option 2: Server-Side Freshservice API Sync */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                2. Direct Freshservice API Sync (Server-Side)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {apiStatus.configured
                  ? `Server configured for ${apiStatus.domain}`
                  : 'Set FRESHSERVICE_DOMAIN and FRESHSERVICE_API_KEY in AI Studio Secrets to enable live API sync.'}
              </p>
            </div>
            <button
              type="button"
              disabled={!apiStatus.configured || syncing}
              onClick={handleApiSync}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-700 dark:bg-sky-600 text-white rounded-lg hover:bg-sky-800 dark:hover:bg-sky-500 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Live Tickets'}
            </button>
          </div>
        </div>

        {/* Option 3: Reset to Sample Dataset */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Restore the built-in 52-week IT Service Desk sample dataset
          </div>
          <button
            type="button"
            onClick={handleResetSample}
            className="px-3.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load Sample Dataset
          </button>
        </div>
      </div>
    </div>
  );
};
