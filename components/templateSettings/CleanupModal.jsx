'use client';

import { useMemo, useState } from 'react';
import { Check, Loader2, Trash2 } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { cleanupPlan, withCleanup } from '@/lib/profitLoss/headerCleanup';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { versionName } from './useGlobalTemplateDraft';

// Header › Clean Up — the Our Headers with a _ or - in their name that no
// formula works out with and nothing shows (lib/profitLoss/headerCleanup.js),
// to delete with their sub headers: each with a tick, all ticked to start,
// in groups by the first word of their name ("AMA", "ORDERS", "Seller"…) —
// untick any to keep. The ones it keeps by itself are listed with why.
// "Delete & Save New Version" saves it as a draft version (never Live).

const firstWord = (name) => String(name).match(/^[^_\-\s]+/)?.[0] || name;
const groupBy = (list, f) => list.reduce((m, x) => m.set(f(x), [...(m.get(f(x)) || []), x]), new Map());

export default function CleanupModal({ draft, onClose }) {
  const { addToast } = useToast();
  const plan = useMemo(() => cleanupPlan(draft.config), [draft.config]);
  const [kept, setKept] = useState(() => new Set()); // unticked = kept
  const [busy, setBusy] = useState(false);
  const chosen = useMemo(() => plan.remove.filter((x) => !kept.has(x.header.id)), [plan, kept]);
  const subCount = chosen.reduce((n, x) => n + x.subs.length, 0);
  const result = useMemo(
    () => withMarketplaceHeaderLinks(withCleanup(draft.config, chosen.map((x) => x.header.id))),
    [draft.config, chosen],
  );
  const check = useMemo(() => validateGlobalConfig(result), [result]);
  const groups = [...groupBy(plan.remove, (x) => firstWord(x.header.name))];
  const summary = `${chosen.length} header${chosen.length === 1 ? '' : 's'} with _ or - deleted${subCount ? ` with ${subCount} sub header${subCount === 1 ? '' : 's'}` : ''}`;

  const toggle = (ids, on) => setKept((prev) => {
    const next = new Set(prev);
    for (const id of ids) { if (on) next.delete(id); else next.add(id); }
    return next;
  });

  const apply = async (save) => {
    setBusy(true);
    try {
      draft.setConfig(result);
      if (!save) { addToast(`Clean Up: ${summary} — Save New Version to keep it`); onClose(); return; }
      if (!check.ok) { addToast(`Clean Up done but not saved — ${check.errors[0]}`, 'error'); onClose(); return; }
      const res = await draft.saveNewVersion({ note: `Clean Up — ${summary}`, config: result });
      if (!res.ok) { addToast(`Clean Up done but the save failed — ${res.error || 'try Save New Version'}`, 'error'); onClose(); return; }
      addToast(`Clean Up: ${summary} — saved as ${versionName(res.version)} (a draft: switch it Live on the Version Page)`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <Modal
        open
        onClose={busy ? () => {} : onClose}
        title="Clean Up — delete the headers with _ or - that nothing uses"
        maxWidth="max-w-3xl"
        footer={(
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {!check.ok && <span className="mr-auto text-[11.5px] text-neg">Can’t be saved as it is: {check.errors[0]}</span>}
            <button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-divider px-4 py-1.5 text-[13px] font-medium text-muted hover:bg-card-hover disabled:opacity-40">Cancel</button>
            <button type="button" onClick={() => apply(false)} disabled={busy || !chosen.length} className="rounded-full border border-divider-light px-4 py-1.5 text-[13px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40">Delete only</button>
            <button type="button" onClick={() => apply(true)} disabled={busy || !chosen.length || !check.ok} className="inline-flex items-center gap-1.5 rounded-full bg-neg px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-40">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete {chosen.length} &amp; Save New Version
            </button>
          </div>
        )}
      >
        <p className="text-[12.5px] leading-relaxed text-muted">
          Our Headers with a <code>_</code> or <code>-</code> in their name — mostly a sheet column&rsquo;s copy (&ldquo;ORDERS_NEFT ID&rdquo;,
          &ldquo;AMA_GST_B2C_Invoice Date&rdquo;) — that have no formula, aren&rsquo;t used in any formula (headers, Title Cards, Total rows)
          and aren&rsquo;t shown in any Tab, Overview Tab or Graph. Each goes with its sub headers and their column mappings. Untick any to
          keep. It saves as a new <span className="font-medium text-foreground">draft</span> version — older versions keep everything.
        </p>

        {!plan.remove.length ? (
          <p className="rounded-lg border border-divider bg-card px-3 py-4 text-center text-[13px] text-subtle">Nothing to delete — every header with _ or - is used.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="rounded-full bg-neg/10 px-3 py-1 font-semibold text-neg">{chosen.length} of {plan.remove.length} to delete{subCount ? ` · +${subCount} sub headers` : ''}</span>
            <span className="rounded-full bg-action-soft px-3 py-1 font-semibold text-action">{plan.keep.length} kept — used</span>
            <span className="ml-auto inline-flex gap-2">
              <button type="button" onClick={() => setKept(new Set())} className="text-[12px] font-semibold text-link hover:underline">Tick all</button>
              <button type="button" onClick={() => setKept(new Set(plan.remove.map((x) => x.header.id)))} className="text-[12px] font-semibold text-link hover:underline">Untick all</button>
            </span>
          </div>
        )}

        {groups.length > 0 && (
          <div className="space-y-1.5">
            {groups.map(([word, list]) => {
              const on = list.filter((x) => !kept.has(x.header.id)).length;
              return (
                <details key={word} className="rounded-lg border border-divider bg-background">
                  <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-1.5 text-[12.5px]">
                    <input
                      type="checkbox"
                      checked={on === list.length}
                      ref={(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }}
                      onChange={(e) => toggle(list.map((x) => x.header.id), e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Delete every “${word}…” header`}
                      className="accent-[var(--color-neg)]"
                    />
                    <span className="font-semibold text-foreground">{word}…</span>
                    <span className="text-subtle">{on} of {list.length}</span>
                  </summary>
                  <ul className="max-h-60 space-y-0.5 overflow-y-auto border-t border-divider px-3 py-1.5">
                    {list.map((x) => (
                      <li key={x.header.id}>
                        <label className="flex cursor-pointer items-center gap-2 text-[11.5px]">
                          <input type="checkbox" checked={!kept.has(x.header.id)} onChange={(e) => toggle([x.header.id], e.target.checked)} className="accent-[var(--color-neg)]" />
                          <span className="min-w-0 truncate text-foreground" title={x.header.name}>{x.header.name}</span>
                          {x.subs.length > 0 && <span className="shrink-0 text-subtle" title={x.subs.map((s) => s.name).join('\n')}>+{x.subs.length} sub</span>}
                          {x.mapped > 0 && <span className="shrink-0 text-subtle">· {x.mapped} column{x.mapped === 1 ? '' : 's'}</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        )}

        {plan.keep.length > 0 && (
          <details className="rounded-lg border border-action/30 bg-action-soft/30">
            <summary className="cursor-pointer select-none px-3 py-1.5 text-[12.5px] font-semibold text-foreground">
              <Check size={13} className="mr-1 inline text-action" /> Kept by itself · {plan.keep.length}
            </summary>
            <ul className="space-y-0.5 border-t border-divider px-3 py-1.5 text-[11.5px] text-muted">
              {plan.keep.map((x) => <li key={x.header.id}><span className="font-medium text-foreground">{x.header.name}</span> — {x.why.join(' · ')}</li>)}
            </ul>
          </details>
        )}
      </Modal>
    </div>
  );
}
