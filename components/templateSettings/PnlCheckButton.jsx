'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import PnlReviewModal from './PnlReviewModal';

// The P&L Check button (lib/profitLoss/pnlReview.js) with its window — for
// the sections that don't keep their own: Tab and Overview Tab. Nothing
// changes until something is ticked and applied in the window.
export default function PnlCheckButton({ draft, title = 'What the profit & loss needs in every tab: its headers, Title Cards and Total row. Nothing changes until you tick and Apply (or Apply all).' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={title}
        className="inline-flex items-center gap-1.5 rounded-full border border-accent/50 px-3 py-1 text-[12px] font-semibold text-foreground hover:bg-accent/10"
      >
        <Sparkles size={13} /> P&amp;L Check
      </button>
      {open && <PnlReviewModal draft={draft} onClose={() => setOpen(false)} />}
    </>
  );
}
