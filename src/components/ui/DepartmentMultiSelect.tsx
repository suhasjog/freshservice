import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, Filter, Lock, Search, X} from 'lucide-react';

interface DepartmentMultiSelectProps {
  departments: string[];
  selectedDepartments: string[]; // [] means all allowed departments
  allLabel: string;
  onApply: (nextDepartments: string[]) => void; // [] means all allowed departments
  disabled?: boolean;
  lockedLabel?: string;
  alignRight?: boolean;
  showLabelPrefix?: boolean;
}

export const DepartmentMultiSelect: React.FC<DepartmentMultiSelectProps> = ({
  departments,
  selectedDepartments,
  allLabel,
  onApply,
  disabled = false,
  lockedLabel,
  alignRight = false,
  showLabelPrefix = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draftNorms, setDraftNorms] = useState<Set<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const deptByNorm = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of departments) {
      const clean = d.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return map;
  }, [departments]);

  const orderedDepts = useMemo(
    () => Array.from(deptByNorm.values()).sort((a, b) => a.localeCompare(b)),
    [deptByNorm]
  );

  // Initialize draft selection each time popover opens
  useEffect(() => {
    if (!isOpen) return;
    if (selectedDepartments.length === 0) {
      setDraftNorms(new Set(orderedDepts.map((d) => d.toLowerCase())));
    } else {
      const next = new Set<string>();
      for (const d of selectedDepartments) {
        next.add(d.trim().toLowerCase());
      }
      setDraftNorms(next);
    }
    setSearch('');
  }, [isOpen, selectedDepartments, orderedDepts]);

  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [isOpen]);

  const visibleDepts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orderedDepts;
    return orderedDepts.filter((d) => d.toLowerCase().includes(q));
  }, [orderedDepts, search]);

  const visibleCheckedCount = useMemo(
    () => visibleDepts.filter((d) => draftNorms.has(d.toLowerCase())).length,
    [visibleDepts, draftNorms]
  );
  const allVisibleChecked =
    visibleDepts.length > 0 && visibleCheckedCount === visibleDepts.length;
  const someVisibleChecked =
    visibleCheckedCount > 0 && visibleCheckedCount < visibleDepts.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleChecked;
    }
  }, [someVisibleChecked, isOpen]);

  const isFiltered = selectedDepartments.length > 0;

  const buttonText = useMemo(() => {
    if (selectedDepartments.length === 0) return allLabel;
    if (selectedDepartments.length === 1) return selectedDepartments[0];
    return `${selectedDepartments.length} Departments`;
  }, [selectedDepartments, allLabel]);

  const tooltipText =
    selectedDepartments.length > 1
      ? `Selected departments: ${selectedDepartments.join(', ')}`
      : selectedDepartments.length === 1
        ? `Selected department: ${selectedDepartments[0]}`
        : `Showing ${allLabel.toLowerCase()}`;

  if (disabled) {
    return (
      <div className="inline-flex items-center gap-1.5 text-xs text-md-on-surface-variant">
        {showLabelPrefix && <span className="font-medium hidden sm:inline">Department</span>}
        <span
          title="Scoped to your assigned department"
          className="inline-flex items-center gap-1.5 text-xs font-medium bg-md-surface-container/75 border border-md-outline-variant/80 rounded-full px-3 py-1.5 text-md-on-surface-variant whitespace-nowrap"
        >
          <Lock className="w-3 h-3 shrink-0" />
          <span className="max-w-[180px] truncate">{lockedLabel ?? allLabel}</span>
        </span>
      </div>
    );
  }

  const handleToggleAllVisible = () => {
    setDraftNorms((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) {
        for (const dept of visibleDepts) next.delete(dept.toLowerCase());
      } else {
        for (const dept of visibleDepts) next.add(dept.toLowerCase());
      }
      return next;
    });
  };

  const handleToggleDept = (dept: string) => {
    const key = dept.toLowerCase();
    setDraftNorms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleOnly = (dept: string) => {
    onApply([dept]);
    setIsOpen(false);
  };

  const handleSelectAllAndApply = () => {
    onApply([]);
    setIsOpen(false);
  };

  const handleApply = () => {
    if (draftNorms.size === 0) return;
    const allKnownSelected =
      orderedDepts.length > 0 && orderedDepts.every((d) => draftNorms.has(d.toLowerCase()));
    if (allKnownSelected) {
      onApply([]);
    } else {
      const resolved: string[] = [];
      const seen = new Set<string>();
      for (const norm of draftNorms) {
        const display = deptByNorm.get(norm);
        if (display && !seen.has(norm)) {
          seen.add(norm);
          resolved.push(display);
        }
      }
      resolved.sort((a, b) => a.localeCompare(b));
      onApply(resolved);
    }
    setIsOpen(false);
  };

  const draftSelectedCount = draftNorms.size;
  const canApply = draftSelectedCount > 0;

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
      {showLabelPrefix && (
        <span className="text-xs font-medium text-md-on-surface-variant hidden sm:inline">
          Department
        </span>
      )}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        title={tooltipText}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={`Select departments to load (${buttonText})`}
        className={`inline-flex items-center gap-1.5 text-xs font-medium border rounded-full px-3 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-md-primary ${
          isFiltered
            ? 'bg-md-secondary-container border-transparent text-md-on-secondary-container hover:brightness-95 dark:hover:brightness-110'
            : 'bg-md-surface-lowest border-md-outline-variant text-md-on-surface hover:bg-md-surface-container'
        }`}
      >
        {isFiltered && <Filter className="w-3 h-3 text-md-primary shrink-0" />}
        <span className="max-w-[180px] truncate">{buttonText}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          } ${isFiltered ? 'text-md-on-secondary-container' : 'text-md-on-surface-variant'}`}
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Select departments to load"
          className={`absolute top-full mt-2 z-40 w-72 bg-md-surface-lowest dark:bg-md-surface-high border border-md-outline-variant rounded-2xl shadow-lg p-3.5 text-left ${
            alignRight ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-md-outline-variant/60">
            <span className="text-xs font-semibold text-md-on-surface">
              Departments to load
            </span>
            <div className="flex items-center gap-2">
              {isFiltered && (
                <button
                  type="button"
                  onClick={handleSelectAllAndApply}
                  className="text-[11px] font-medium text-md-primary hover:underline cursor-pointer"
                >
                  Select all
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close department picker"
                className="p-1 text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-full cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-2.5 space-y-2">
            {orderedDepts.length > 6 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-md-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search departments..."
                  aria-label="Search departments"
                  className="w-full pl-8 pr-8 py-1.5 text-xs bg-md-surface-low border border-md-outline-variant rounded-xl text-md-on-surface placeholder:text-md-on-surface-variant/70 focus-visible:outline-2 focus-visible:outline-md-primary"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <label className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs font-medium text-md-on-surface cursor-pointer hover:bg-md-surface-container rounded-lg">
              <span className="flex items-center gap-2">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allVisibleChecked}
                  onChange={handleToggleAllVisible}
                  className="accent-md-primary rounded cursor-pointer"
                />
                <span>{search ? 'Select search results' : allLabel}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-md-on-surface-variant">
                {draftSelectedCount}/{orderedDepts.length}
              </span>
            </label>

            <div className="max-h-56 overflow-y-auto divide-y divide-md-outline-variant/40 border border-md-outline-variant/60 rounded-xl p-1 bg-md-surface-low/50">
              {visibleDepts.length > 0 ? (
                visibleDepts.map((dept) => {
                  const isChecked = draftNorms.has(dept.toLowerCase());
                  return (
                    <div
                      key={dept}
                      className="group flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-md-on-surface hover:bg-md-surface-container rounded-lg"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleDept(dept)}
                          className="accent-md-primary rounded shrink-0 cursor-pointer"
                        />
                        <span className="truncate" title={dept}>
                          {dept}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleOnly(dept)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] font-medium text-md-primary hover:underline px-1 cursor-pointer transition-opacity shrink-0"
                      >
                        Only
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="py-4 text-center text-xs text-md-on-surface-variant">
                  No matching departments
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-md-outline-variant/60 flex items-center justify-between gap-2">
            <span
              className={`text-[11px] ${
                canApply ? 'text-md-on-surface-variant' : 'text-md-error font-medium'
              }`}
            >
              {canApply ? 'Saved for next time' : 'Select at least 1'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container rounded-full cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canApply}
                onClick={handleApply}
                className="px-3.5 py-1.5 text-xs font-semibold bg-md-primary text-md-on-primary hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed rounded-full cursor-pointer transition-all"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
