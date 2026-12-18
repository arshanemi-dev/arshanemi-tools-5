'use client';

import { ArrowLeft } from 'lucide-react';

// Shown in place of the tab strip while a Title Card's tab is open
// (DashboardWorkspace `drill`, titleCardLinks.js): Back (to the tab the card
// was clicked on), the card's name and value, and the tab it opened.
// `value` = { main, sub } as resolveTemplate gives a card ({ raw, display }).
export default function TitleCardDrillBar({ name, tabName, value = {}, format = 'money', signed = false, onBack }) {
  const main = value.main?.display;
  const sub = value.sub?.display;
  const neg = signed && Number(value.main?.raw) < 0;
  const prefix = format === 'money' ? '₹' : '';
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-divider bg-background py-2">
      <button
        type="button"
        onClick={onBack}
        className="ui-3d inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-divider px-3 py-1.5 text-[13.5px] font-medium text-foreground hover:bg-foreground/5"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="text-[13px] text-muted">{name}</span>
        {value.main && ( // no value at all (the NEFT Wise Deductions button with no card to read) → just the name
          <span className={`text-[1.35rem] font-bold leading-tight tracking-tight ${neg ? 'text-neg' : 'text-foreground'}`}>
            {prefix}{main === '' || main == null ? '0' : main}
          </span>
        )}
        {sub != null && sub !== '' && sub != 0 && <span className="text-[13px] font-medium text-subtle">{sub}</span>}
      </div>
      {tabName && <span className="ml-auto truncate text-[12.5px] text-subtle">{tabName}</span>}
    </div>
  );
}
