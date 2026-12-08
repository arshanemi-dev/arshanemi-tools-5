'use client';

import { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

// The controls at the right of the Header / Title Card / Graph section
// heads: the Current | New tabs (which view of the section is open), then
// Full Page.

const viewKey = (section) => `pl-template-section-view:${section}`;
const VIEWS = [
  ['current', 'Current', 'The editor as it was'],
  ['new', 'New', 'Everything in one table — edit any row in place'],
];

// The old Current views are hidden (asked for on 2026-12-08): the Header,
// Title Card and Graph sections always show New, with no Current | New tabs.
// Their code stays — true brings the tabs and the Current views back.
export const SHOW_CURRENT_VIEW = false;

// Which view a section shows — 'current' | 'new', remembered per section in
// this browser ('new' always while SHOW_CURRENT_VIEW is off). Read after
// mount, so the server's and the browser's first render match.
export function useSectionView(section) {
  const [view, setView] = useState('current');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(viewKey(section));
      if (saved === 'current' || saved === 'new') setView(saved); // eslint-disable-line react-hooks/set-state-in-effect
    } catch { /* no storage — keep the default */ }
  }, [section]);
  const choose = useCallback((next) => {
    setView(next);
    try { window.localStorage.setItem(viewKey(section), next); } catch { /* ignore */ }
  }, [section]);
  return [SHOW_CURRENT_VIEW ? view : 'new', choose];
}

export function SectionViewTabs({ value, onChange }) {
  if (!SHOW_CURRENT_VIEW) return null;
  return (
    <div role="tablist" aria-label="View" className="inline-flex items-center gap-0.5 rounded-full border border-divider-light p-0.5">
      {VIEWS.map(([key, label, hint]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          title={hint}
          onClick={() => onChange(key)}
          className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors ${
            value === key ? 'bg-action text-white shadow-sm' : 'text-muted hover:bg-card-hover hover:text-foreground'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Full Page — the section covers the whole screen (over the sidebar and the
// Save Version bar) for room to work; Minimize or Esc goes back. Esc first
// closes an open dropdown or popup — any inside the section (a Modal /
// ConfirmDialog overlay is `fixed inset-0`), or `blocked` — and an edited
// table row (InlineTable — it cancels the edit), only then the full page.
// Checked on the way down (capture), before any of them handles the Esc and
// is gone. → [full, setFull]
export function useFullPage(sectionId, blocked = false) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key !== 'Escape' || blocked) return;
      const busy = ['.dropdown-panel-in', '.fixed.inset-0', '[data-row-editing]'].map((s) => `#${sectionId} ${s}`).join(', ');
      if (document.querySelector(busy)) return;
      setFull(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey, true);
    };
  }, [full, blocked, sectionId]);
  return [full, setFull];
}

// The section's outer box, normal or full page.
export const sectionBoxClass = (full) => (full ? 'fixed inset-0 z-[60] flex flex-col bg-background p-3 sm:p-4' : 'scroll-mt-24');

export function FullPageButton({ full, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={full ? 'Back to the normal page (Esc)' : 'Cover the whole screen — hides the sidebar and the Save Version bar'}
      className="inline-flex items-center gap-1.5 rounded-full border border-divider-light px-3 py-1.5 text-[13px] font-medium text-foreground hover:bg-card-hover"
    >
      {full ? <><Minimize2 size={14} /> Minimize</> : <><Maximize2 size={14} /> Full Page</>}
    </button>
  );
}
