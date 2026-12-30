import React, {useEffect, useRef, useState} from 'react';
import {Download, RefreshCw, Upload, X} from 'lucide-react';
import {authorizedFetch} from '../../firebase';
import type {DataSourceMeta, TicketRecord} from '../../types/ticket';
import {exportTicketsToCsv, parseFreshserviceImport} from '../../utils/csvParser';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSource: DataSourceMeta;
  selectedDepartment?: string;
  selectedDepartments?: string[];
  sampleTickets: TicketRecord[];
  onLoadTickets: (tickets: TicketRecord[], meta: DataSourceMeta, departments?: string[]) => void;
}

export const DataImportModal: React.FC<DataImportModalProps> = ({
  isOpen,
  onClose,
  currentSource,
  selectedDepartment,
  selectedDepartments,
  sampleTickets,
  onLoadTickets,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [apiStatus, setApiStatus] = useState<{
    configured: boolean;
    domain: string | null;
    integrationUserConfigured: boolean;
  }>({
    configured: false,
    domain: null,
    integrationUserConfigured: false,
  });
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    authorizedFetch('/api/freshservice/status')
      .then(async (r) => {
        const txt = await r.text();
        return JSON.parse(txt) as {
          configured?: boolean;
          domain?: string | null;
          integrationUserConfigured?: boolean;
        };
      })
      .then((data) => {
        setApiStatus({
          configured: Boolean(data.configured),
          domain: data.domain || null,
          integrationUserConfigured: Boolean(data.integrationUserConfigured),
        });
      })
      .catch(() => {
        setApiStatus({configured: false, domain: null, integrationUserConfigured: false});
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
      const params = new URLSearchParams();
      if (selectedDepartments && selectedDepartments.length > 0) {
        params.set('departments', selectedDepartments.join(','));
      } else if (selectedDepartment && selectedDepartment !== 'All') {
        params.set('department', selectedDepartment);
      }
      params.set('refresh', '1');
      const res = await authorizedFetch(`/api/freshservice/tickets?${params.toString()}`);
      const rawText = await res.text();
      let data: {
        error?: string;
        domain?: string;
        syncedAt?: string;
        cached?: boolean;
        selectedDepartment?: string;
        selectedDepartments?: string[];
        tickets?: TicketRecord[];
        departments?: string[];
      } | null = null;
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
      const returnedDepts = Array.isArray(data.selectedDepartments)
        ? data.selectedDepartments
        : [];
      const scopeLabel =
        returnedDepts.length === 1
          ? returnedDepts[0]
          : returnedDepts.length > 1
            ? `${returnedDepts.length} depts`
            : data.selectedDepartment && data.selectedDepartment !== 'All'
              ? data.selectedDepartment
              : 'All depts';
      onLoadTickets(
        data.tickets,
        {
          kind: 'freshservice_api',
          label: `Live Sync (${data.domain} · ${scopeLabel}${data.cached ? ' · cached' : ''})`,
          syncedAt: data.syncedAt || new Date().toISOString(),
          ticketCount: data.tickets.length,
          domain: data.domain,
        },
        Array.isArray(data.departments) ? data.departments : undefined
      );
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
      className="fixed inset-0 z-50 bg-md-scrim/45 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Import Freshservice Ticket Data"
    >
      <div
        className="w-full max-w-xl bg-md-surface-lowest border border-md-outline-variant/70 rounded-3xl p-6 space-y-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-md-outline-variant/60">
          <div>
            <h2 className="text-base font-display font-semibold text-md-on-surface">
              Freshservice Data Source
            </h2>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              Active: {currentSource.label} · {currentSource.ticketCount} tickets
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-full text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-md-error-container/55 border border-md-error/40 text-xs text-md-on-error-container">
            {errorMsg}
          </div>
        )}

        {/* Option 1: Upload Freshservice CSV / JSON Export */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-md-on-surface">
              1. Upload Freshservice CSV or JSON Export
            </h3>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1 text-xs text-md-primary hover:underline cursor-pointer"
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
            className={`border border-dashed rounded-2xl p-6 text-center transition-colors ${
              isDragging
                ? 'border-md-primary bg-md-primary-container/35'
                : 'border-md-outline-variant bg-md-surface-low'
            }`}
          >
            <Upload className="w-5 h-5 text-md-on-surface-variant mx-auto mb-2" />
            <p className="text-xs text-md-on-surface font-medium">
              Drop a Freshservice ticket export (.csv or .json) here
            </p>
            <p className="text-[11px] text-md-on-surface-variant mt-1">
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
              className="mt-3 px-4 py-1.5 text-xs font-medium bg-md-surface-lowest border border-md-outline-variant rounded-full text-md-on-surface hover:bg-md-surface-container cursor-pointer"
            >
              Choose File
            </button>
          </div>
        </div>

        {/* Option 2: Server-Side Freshservice API Sync */}
        <div className="pt-4 border-t border-md-outline-variant/60 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-semibold text-md-on-surface">
                2. Direct Freshservice API Sync (Server-Side)
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                {apiStatus.configured && apiStatus.integrationUserConfigured
                  ? `Server configured with Freshservice integration user account for ${apiStatus.domain}`
                  : 'Set FRESHSERVICE_DOMAIN and FRESHSERVICE_INTEGRATION_USER_API_KEY in AI Studio Secrets to enable live API sync.'}
              </p>
            </div>
            <button
              type="button"
              disabled={!apiStatus.configured || syncing}
              onClick={handleApiSync}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-md-primary text-md-on-primary rounded-full hover:brightness-110 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Live Tickets'}
            </button>
          </div>
        </div>

        {/* Option 3: Reset to Sample Dataset */}
        <div className="pt-4 border-t border-md-outline-variant/60 flex items-center justify-between gap-4">
          <div className="text-xs text-md-on-surface-variant">
            Restore the built-in 52-week IT Service Desk sample dataset
          </div>
          <button
            type="button"
            onClick={handleResetSample}
            className="px-4 py-1.5 text-xs font-medium border border-md-outline-variant rounded-full text-md-on-surface hover:bg-md-surface-container whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load Sample Dataset
          </button>
        </div>
      </div>
    </div>
  );
};
