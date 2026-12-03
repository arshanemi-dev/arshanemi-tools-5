'use client';

import { useMemo, useState } from 'react';
import { Check, Loader2, Wand2 } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { CONCEPT_LABEL, planAutoSetup } from '@/lib/profitLoss/autoSetup';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { versionName } from './useGlobalTemplateDraft';

// Header › Auto Setup — what lib/profitLoss/autoSetup.js would do to the
// version in the editor, before it does it: the columns it maps (and why),
// the formulas it writes (and where from), what it can't do yet, and the
// status words the copied formulas count — editable, since every
// marketplace's files say "Cancelled" its own way. "Apply & Save New
// Version" puts it all in the editor and saves it as a new draft version
// (never Live — that stays a choice on the Version Page); "Apply only"
// leaves the saving to you.

const WHY_TONE = {
  'same as common': 'border-link/30 bg-link/10 text-link',
  'by name': 'border-divider-light bg-card text-muted',
  'by meaning': 'border-action/40 bg-action-soft text-action',
  'P&L': 'border-accent/40 bg-accent/10 text-accent',
  copied: 'border-link/30 bg-link/10 text-link',
};
const Why = ({ children }) => (
  <span className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${WHY_TONE[children] || WHY_TONE['by name']}`}>{children}</span>
);
const groupBy = (list, f) => list.reduce((m, x) => m.set(f(x), [...(m.get(f(x)) || []), x]), new Map());
const toWords = (text) => String(text || '').split(',').map((w) => w.trim()).filter(Boolean);

function Section({ title, count, open = false, children }) {
  return (
    <details open={open} className="rounded-lg border border-divider bg-background">
      <summary className="cursor-pointer select-none px-3 py-2 text-[13px] font-semibold text-foreground">
        {title} <span className="font-normal text-subtle">· {count}</span>
      </summary>
      <div className="max-h-72 space-y-3 overflow-y-auto border-t border-divider px-3 py-2">{children}</div>
    </details>
  );
}

export default function AutoSetupModal({ draft, onClose }) {
  const { addToast } = useToast();
  const [typed, setTyped] = useState({}); // { [marketplaceId]: { [concept]: 'word, word' } }
  const [busy, setBusy] = useState(false);
  const statusWords = useMemo(() => Object.fromEntries(Object.entries(typed).map(([mid, byConcept]) => [
    mid, Object.fromEntries(Object.entries(byConcept).map(([c, text]) => [c, toWords(text)])),
  ])), [typed]);
  const plan = useMemo(() => planAutoSetup(draft.config, { statusWords }), [draft.config, statusWords]);
  const result = useMemo(() => withMarketplaceHeaderLinks(plan.config), [plan.config]);
  const check = useMemo(() => validateGlobalConfig(result), [result]);
  const nothing = !plan.mappings.length && !plan.formulas.length;
  const summary = `${plan.mappings.length} column${plan.mappings.length === 1 ? '' : 's'} mapped, ${plan.formulas.length} formula${plan.formulas.length === 1 ? '' : 's'} written`;

  const setWord = (mid, concept, text) => setTyped((t) => ({ ...t, [mid]: { ...(t[mid] || {}), [concept]: text } }));

  const apply = async (save) => {
    setBusy(true);
    try {
      draft.setConfig(result);
      if (!save) { addToast(`Auto Setup: ${summary} — Save New Version to keep it`); onClose(); return; }
      if (!check.ok) { addToast(`Auto Setup applied but not saved — ${check.errors[0]}`, 'error'); onClose(); return; }
      const res = await draft.saveNewVersion({ note: `Auto Setup — ${summary}`, config: result });
      if (!res.ok) { addToast(`Auto Setup applied but the save failed — ${res.error || 'try Save New Version'}`, 'error'); onClose(); return; }
      addToast(`Auto Setup: ${summary} — saved as ${versionName(res.version)} (a draft: switch it Live on the Version Page to show it on the dashboard)`);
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
        title="Auto Setup — map every column and write the formulas"
        maxWidth="max-w-4xl"
        footer={(
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {!check.ok && <span className="mr-auto text-[11.5px] text-neg">Can’t be saved as it is: {check.errors[0]}</span>}
            <button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-divider px-4 py-1.5 text-[13px] font-medium text-muted hover:bg-card-hover disabled:opacity-40">Cancel</button>
            <button type="button" onClick={() => apply(false)} disabled={busy || nothing} className="rounded-full border border-divider-light px-4 py-1.5 text-[13px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40">Apply only</button>
            <button type="button" onClick={() => apply(true)} disabled={busy || nothing || !check.ok} className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Apply &amp; Save New Version
            </button>
          </div>
        )}
      >
        <p className="text-[12.5px] leading-relaxed text-muted">
          Looks at every marketplace&rsquo;s files and your headers. Columns go to the header with their name
          ({'<code>_<file or sheet>_<column>'}) or their meaning (order id, status, quantity, settlement…); formulas
          {plan.source ? ` are copied from ${plan.source}'s` : ' are copied from the marketplace that has them'} with each
          marketplace&rsquo;s own headers and status words, and the P&amp;L chain is written wherever every header it
          reads has a value. Nothing already there changes. It saves as a new <span className="font-medium text-foreground">draft</span> version —
          the dashboard keeps showing the Live one until you switch it on the Version Page.
        </p>

        {nothing ? (
          <p className="rounded-lg border border-divider bg-card px-3 py-4 text-center text-[13px] text-subtle">
            <Wand2 size={16} className="mx-auto mb-1" /> Nothing left to do — every column it can tell is mapped and every formula it can write is there.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2 text-[12.5px]">
            <span className="rounded-full bg-action-soft px-3 py-1 font-semibold text-action">{plan.mappings.length} columns to map</span>
            <span className="rounded-full bg-accent/10 px-3 py-1 font-semibold text-accent">{plan.formulas.length} formulas to write</span>
            {plan.skipped.length > 0 && <span className="rounded-full bg-neg/10 px-3 py-1 font-semibold text-neg">{plan.skipped.length} need you</span>}
          </div>
        )}

        {plan.status.length > 0 && (
          <div className="rounded-lg border border-accent/30 bg-accent/5 p-3">
            <p className="mb-2 text-[12.5px] font-semibold text-foreground">Status words — check these</p>
            <p className="mb-2 text-[11.5px] text-muted">
              {plan.source}&rsquo;s formulas count statuses like &ldquo;Cancelled&rdquo;. The same formulas for the others count these
              words in their own status column instead. Capital letters and _ don&rsquo;t matter, * means any text, a comma
              separates words.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="px-1.5 py-1 font-medium">Market Place</th>
                    {plan.concepts.map((c) => <th key={c} className="px-1.5 py-1 font-medium">{CONCEPT_LABEL[c]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {plan.status.map((s) => (
                    <tr key={s.marketplaceId} className="align-top">
                      <td className="px-1.5 py-1">
                        <span className="font-semibold text-foreground">{s.marketplace}</span>
                        <span className="block text-[10.5px] text-subtle" title="Values saved with its files">
                          {s.samples.length ? `seen: ${s.samples.join(', ')}` : 'no sample values saved'}
                        </span>
                      </td>
                      {plan.concepts.map((c) => (
                        <td key={c} className="px-1.5 py-1">
                          <input
                            value={typed[s.marketplaceId]?.[c] ?? (s.words[c] || []).join(', ')}
                            onChange={(e) => setWord(s.marketplaceId, c, e.target.value)}
                            aria-label={`${s.marketplace} — ${CONCEPT_LABEL[c]} words`}
                            className="w-full min-w-[7rem] rounded-md border border-divider bg-background px-2 py-1 text-[12px] focus:border-accent focus:outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {plan.mappings.length > 0 && (
          <Section title="Columns to map" count={plan.mappings.length}>
            {[...groupBy(plan.mappings, (x) => x.marketplace)].map(([mp, list]) => (
              <div key={mp}>
                <p className="mb-1 text-[12px] font-semibold text-foreground">{mp} <span className="font-normal text-subtle">· {list.length}</span></p>
                <ul className="space-y-0.5">
                  {list.map((x) => (
                    <li key={`${x.slotId}|${x.sheet}|${x.column}|${x.headerId}`} className="flex items-center gap-2 text-[11.5px]">
                      <Why>{x.why}</Why>
                      <span className="min-w-0 truncate text-muted" title={x.where}>{x.where.replace(/\s+/g, ' ')}</span>
                      <span className="shrink-0 text-subtle">→</span>
                      <span className="min-w-0 truncate font-medium text-foreground" title={x.header}>{x.header}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Section>
        )}

        {plan.formulas.length > 0 && (
          <Section title="Formulas to write" count={plan.formulas.length} open>
            {[...groupBy(plan.formulas, (x) => x.marketplace)].map(([mp, list]) => (
              <div key={mp}>
                <p className="mb-1 text-[12px] font-semibold text-foreground">{mp} <span className="font-normal text-subtle">· {list.length}</span></p>
                <ul className="space-y-1">
                  {list.map((x) => (
                    <li key={x.headerId} className="flex flex-wrap items-baseline gap-x-2 text-[11.5px]">
                      <Why>{x.why === 'P&L' ? 'P&L' : 'copied'}</Why>
                      <span className="font-medium text-foreground">{x.header}</span>
                      <code className="break-all font-mono text-[11px] text-muted">= {x.formula}</code>
                      {x.why !== 'P&L' && <span className="text-[10.5px] text-subtle">({x.why})</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Section>
        )}

        {plan.skipped.length > 0 && (
          <Section title="Can’t do yet — needs you" count={plan.skipped.length}>
            <ul className="space-y-1">
              {plan.skipped.map((x) => (
                <li key={`${x.marketplace}|${x.header}`} className="text-[11.5px] text-muted">
                  <span className="font-medium text-foreground">{x.header}</span> — {x.why}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </Modal>
    </div>
  );
}
