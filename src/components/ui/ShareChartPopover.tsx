import React, {useEffect, useRef, useState} from 'react';
import {Check, Copy, Download, ExternalLink, FileCode2, Link2, Share2} from 'lucide-react';
import {copyTextToClipboard} from '../../utils/chartShare';

interface ShareChartPopoverProps {
  getShareUrl: () => string;
  onDownloadInteractiveHtml: () => void;
  onDownloadSvg?: () => void;
  alignRight?: boolean;
  compact?: boolean;
  label?: string;
}

export const ShareChartPopover: React.FC<ShareChartPopoverProps> = ({
  getShareUrl,
  onDownloadInteractiveHtml,
  onDownloadSvg,
  alignRight = true,
  compact = false,
  label = 'Share',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const handleToggle = async () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    const nextUrl = getShareUrl();
    setShareUrl(nextUrl);
    setIsOpen(true);
    const ok = await copyTextToClipboard(nextUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleCopyClick = async () => {
    const nextUrl = shareUrl || getShareUrl();
    setShareUrl(nextUrl);
    const ok = await copyTextToClipboard(nextUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } else if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  };

  return (
    <div className="relative inline-block" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        title="Share chart with clickable links"
        className={`inline-flex items-center gap-1.5 font-medium text-md-on-surface border border-md-outline-variant hover:bg-md-surface-container rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-xs'
        }`}
      >
        <Share2 className="w-3.5 h-3.5 text-md-primary shrink-0" />
        <span>{label}</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Share chart options"
          className={`absolute top-full mt-2 z-40 w-[320px] sm:w-[356px] rounded-2xl bg-md-surface-lowest border border-md-outline-variant shadow-xl p-4 space-y-3.5 ${
            alignRight ? 'right-0' : 'left-0'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-md-on-surface">
                <Link2 className="w-3.5 h-3.5 text-md-primary" />
                Shareable Chart Link
              </span>
              {copied && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <Check className="w-3 h-3" />
                  Link copied
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Shareable chart URL"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface select-all"
              />
              <button
                type="button"
                onClick={handleCopyClick}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-[11px] text-md-on-surface-variant">
              Opens this exact chart view with interactive clickable bars and ticket links.
            </p>
          </div>

          <div className="pt-2.5 border-t border-md-outline-variant/60 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                onDownloadInteractiveHtml();
                setIsOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left bg-md-surface-low hover:bg-md-surface-container border border-md-outline-variant/60 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <FileCode2 className="w-4 h-4 text-md-primary shrink-0" />
                <span>
                  <span className="block text-xs font-semibold text-md-on-surface">
                    Download Interactive HTML
                  </span>
                  <span className="block text-[11px] text-md-on-surface-variant">
                    Shareable chart with clickable Freshservice ticket links
                  </span>
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
            </button>

            {onDownloadSvg && (
              <button
                type="button"
                onClick={() => {
                  onDownloadSvg();
                  setIsOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left bg-md-surface-low hover:bg-md-surface-container border border-md-outline-variant/60 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                  <span>
                    <span className="block text-xs font-semibold text-md-on-surface">
                      Download Clickable SVG
                    </span>
                    <span className="block text-[11px] text-md-on-surface-variant">
                      Vector chart with embedded drill-down links
                    </span>
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
