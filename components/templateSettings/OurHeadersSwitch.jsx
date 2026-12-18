'use client';

// The small "Marketplace headers" switch on a header list (asked for on
// 2026-12-18): off (the default) the list offers Our Headers only; on, it
// adds every marketplace's own headers (Meesho_…, Flipkart_…, Amazon_…,
// Myntra_…) and sheet columns too (headerUsage.js shownHeaderOptions).
export default function OurHeadersSwitch({ on, onChange, count = 0 }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={on ? 'Showing every header — switch off for Our Headers only' : 'Showing Our Headers only — switch on to also list Meesho_, Flipkart_, Amazon_, Myntra_ headers and sheet columns'}
      className="inline-flex items-center gap-1.5 text-[11.5px] text-muted hover:text-foreground"
    >
      <span className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-action' : 'bg-divider'}`}>
        <span className={`absolute h-3 w-3 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
      </span>
      Marketplace headers{count ? ` (${count})` : ''}
    </button>
  );
}
