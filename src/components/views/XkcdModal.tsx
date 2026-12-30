import {useEffect} from 'react';
import {AlertTriangle, ExternalLink, Loader2, Shuffle, X} from 'lucide-react';

export interface XkcdComic {
  num: number;
  title: string;
  alt: string;
  img: string;
  dateLabel: string;
  url: string;
}

interface XkcdModalProps {
  isOpen: boolean;
  comic: XkcdComic | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
  onRemix: () => void;
}

export function XkcdModal({
  isOpen,
  comic,
  isLoading,
  error,
  onClose,
  onRemix,
}: XkcdModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="xkcd-modal-title"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-md-surface-lowest text-md-on-surface border border-md-outline-variant rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-md-outline-variant/60 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="xkcd-modal-title"
              className="text-base sm:text-lg font-display font-bold tracking-tight text-md-on-surface truncate"
            >
              {comic ? comic.title : 'Random xkcd'}
            </h2>
            <p className="text-xs text-md-on-surface-variant mt-0.5 tabular-nums">
              {comic ? `xkcd #${comic.num}${comic.dateLabel ? ` · ${comic.dateLabel}` : ''}` : 'Loading cartoon…'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cartoon"
            className="p-1.5 rounded-full text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-on-surface transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {error ? (
            <div className="rounded-2xl bg-md-error-container/65 border border-md-error/35 text-md-on-error-container px-4 py-6 flex flex-col items-center text-center gap-3">
              <AlertTriangle className="w-6 h-6 text-md-error" />
              <p className="text-sm">{error}</p>
              <button
                type="button"
                onClick={onRemix}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Try again</span>
              </button>
            </div>
          ) : isLoading && !comic ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-md-on-surface-variant">
              <Loader2 className="w-6 h-6 text-md-primary animate-spin" />
              <span className="text-xs font-medium">Fetching a random xkcd…</span>
            </div>
          ) : comic ? (
            <>
              <div className="relative rounded-2xl bg-white border border-md-outline-variant/60 p-4 flex items-center justify-center min-h-[180px]">
                <img
                  src={comic.img}
                  alt={comic.alt || comic.title}
                  title={comic.alt}
                  referrerPolicy="no-referrer"
                  className={`max-w-full max-h-[52vh] h-auto object-contain transition-opacity ${
                    isLoading ? 'opacity-40' : 'opacity-100'
                  }`}
                />
                {isLoading && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="w-6 h-6 text-md-primary animate-spin" />
                  </div>
                )}
              </div>

              {comic.alt && (
                <p className="text-xs sm:text-sm text-md-on-surface-variant bg-md-surface-container/60 border border-md-outline-variant/40 rounded-2xl px-4 py-3 leading-relaxed">
                  {comic.alt}
                </p>
              )}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-md-outline-variant/60 bg-md-surface-low/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {comic ? (
            <a
              href={comic.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-md-primary hover:underline"
            >
              <span>View on xkcd.com</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <span className="text-xs text-md-on-surface-variant">xkcd.com</span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRemix}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Shuffle className="w-3.5 h-3.5" />
              )}
              <span>Remix</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-full border border-md-outline-variant bg-md-surface-lowest text-md-on-surface hover:bg-md-surface-container transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
