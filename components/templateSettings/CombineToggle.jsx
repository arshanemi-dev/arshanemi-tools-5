'use client';

import { COMBINE_MODES, combineOf } from '@/lib/profitLoss/combineMode';

// The two Sum / Avg buttons beside a main (Our) Header — how it adds up its
// marketplaces' sub headers, and how its Total row and Title Cards add the
// table's rows up (lib/profitLoss/combineMode.js). A header saved without a
// choice shows its default (Avg for a %, Sum for the rest) — marked
// "default" in the hover text until one is clicked.
export default function CombineToggle({ header, onChange, size = 'sm', disabled = false }) {
  const value = combineOf(header);
  const big = size === 'md';
  return (
    <div
      role="radiogroup"
      aria-label={`How ${header?.name || 'this header'} adds up its marketplaces`}
      className="inline-flex shrink-0 overflow-hidden rounded-full border border-divider-light"
    >
      {COMBINE_MODES.map((m) => {
        const on = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            title={`${m.label}: ${m.hint}${on && !header?.combine ? ' (default — click to keep it)' : ''}`}
            onClick={() => { if (!on || !header?.combine) onChange(m.id); }}
            className={`${big ? 'px-3 py-1 text-[12.5px]' : 'px-1.5 py-px text-[9.5px] uppercase tracking-wide'} font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              on ? 'bg-action text-white' : 'bg-background text-subtle hover:bg-card-hover hover:text-foreground'
            }`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
