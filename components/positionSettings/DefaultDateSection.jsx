'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Save, Undo2, X } from 'lucide-react';
import IconButton from '@/components/dashboard/IconButton';
import { todayISO } from '@/lib/profitLoss/dateRanges';
import { fmtAnyDate } from '@/lib/profitLoss/dates';

// Position Settings › Default Date (asked for on 2026-12-24): this user's own
// "From Date" floor, saved per user (preferences.minFromDate). The dashboard
// never shows a day before it — every tab, card, graph, export and saved
// report starts on it at the earliest, and the Date filter can't pick an
// earlier day (dateRanges.js clampRangeToMin). Uploads still save every row;
// rows before it are only not shown. Save / Reset sit in the page header
// (`actionsSlot`), like the other sections.
export default function DefaultDateSection({ value = '', onSave, actionsSlot }) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const dirty = draft !== value;

  const save = async (day) => {
    setSaving(true);
    try {
      if (await onSave(day)) setDraft(day);
    } finally {
      setSaving(false);
    }
  };

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {dirty && <span className="text-[12px] font-medium text-link">Unsaved</span>}
      <IconButton icon={Undo2} label="Reset" title="Back to the saved Default Date" tone="outline" onClick={() => setDraft(value)} disabled={saving || !dirty} />
      <IconButton icon={Save} label="Save" title="Save the Default Date" tone="action" onClick={() => save(draft)} disabled={saving || !dirty} />
    </div>
  );

  return (
    <section aria-label="Default Date" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-divider bg-background p-4">
      {actionsSlot && createPortal(actions, actionsSlot)}
      <p className="text-[13px] text-muted">
        Pick the first day your dashboard may show. Nothing dated before it is shown on any tab, card, graph, export or saved report,
        and the Date filter can’t go back further. Only you see this setting. Uploads still save every row.
      </p>
      <label className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <CalendarDays size={15} className="text-muted" /> Default From Date
        </span>
        <input
          type="date"
          max={todayISO()}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Default From Date"
          className="rounded-lg border border-divider-light bg-background px-2.5 py-1.5 text-sm text-foreground focus:border-accent focus:outline-none"
        />
        {draft && (
          <button type="button" onClick={() => setDraft('')} title="No Default From Date — every date can be shown" className="inline-flex items-center gap-1 text-[12px] text-subtle hover:text-foreground">
            <X size={13} /> Clear
          </button>
        )}
      </label>
      <p className="text-[13px] font-medium text-foreground">
        {value ? `Saved: nothing before ${fmtAnyDate(value)} is shown.` : 'Saved: none — every date can be shown.'}
      </p>
    </section>
  );
}
