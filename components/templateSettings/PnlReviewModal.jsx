'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Columns3, HelpCircle, Sparkles, Trash2 } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { planPnlReview, withNeeds, withPnlCardCleanup, withPnlChanges, withPnlCleanup, withPnlColumnOff, withoutDeadLinks } from '@/lib/profitLoss/pnlReview';

// Header › P&L Check — the suggestions of lib/profitLoss/pnlReview.js, in
// batches, each with what it is now, what it would be and why. Nothing is
// ticked to start with and nothing changes until Apply; ticking one also
// ticks what it needs (its new header, the columns it reads). Clean Up lists
// headers that do nothing, each deleted only by its own Delete (asked
// twice). Every change goes into the Global Settings draft — never saved
// here: Save New Version keeps it.

const KIND = {
  new: ['New header', 'bg-action-soft text-action'],
  mapping: ['Read column', 'bg-link/10 text-link'],
  formula: ['Formula', 'bg-accent/10 text-foreground'],
  shared: ['Formula', 'bg-accent/10 text-foreground'],
  format: ['Format', 'bg-card-hover text-muted'],
  combine: ['Sum / Avg', 'bg-link/10 text-link'],
  description: ['Description', 'bg-card-hover text-muted'],
  rename: ['Name', 'bg-card-hover text-muted'],
  card: ['Title Card', 'bg-accent/10 text-foreground'],
  cardNew: ['New Title Card', 'bg-action-soft text-action'],
  overview: ['New Overview Tab', 'bg-action-soft text-action'],
  tabCols: ['Columns', 'bg-card-hover text-muted'],
  tabCards: ['Title Cards', 'bg-accent/10 text-foreground'],
  totals: ['Total row', 'bg-card-hover text-muted'],
};
const LATER = ' — Save New Version to keep it';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function Item({ item, ticked, needed, onToggle, title }) {
  const [label, tone] = KIND[item.kind] || [item.kind, 'bg-card-hover text-muted'];
  const mono = ['formula', 'shared', 'mapping', 'card', 'cardNew', 'totals'].includes(item.kind);
  return (
    <li className={`rounded-lg border px-3 py-2 ${ticked ? 'border-action/40 bg-action-soft/30' : 'border-divider bg-background'}`}>
      <label className="flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" checked={ticked} onChange={onToggle} className="mt-0.5 shrink-0 accent-[var(--color-action)]" />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] font-semibold text-foreground">{item.title}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tone}`}>{label}</span>
            {needed && !ticked && <span className="text-[10.5px] text-action">needed by a ticked one</span>}
          </span>
          <span className="grid grid-cols-[3rem_1fr] gap-x-2 gap-y-0.5 text-[11.5px]">
            <span className="text-subtle">now</span>
            <span className={`min-w-0 break-words text-muted ${mono ? 'font-mono text-[11px]' : ''}`}>{item.current}</span>
            <span className="text-subtle">new</span>
            <span className={`min-w-0 break-words text-foreground ${mono ? 'font-mono text-[11px]' : ''}`}>{item.next}</span>
          </span>
          {item.why && <span className="block text-[11.5px] leading-snug text-subtle">{item.why}</span>}
          {item.needs?.length > 0 && <span className="block text-[10.5px] text-subtle">Also ticks: {item.needs.map(title).join(', ')}</span>}
        </span>
      </label>
    </li>
  );
}

function Batch({ batch, picked, needed, onToggle, onAll, title }) {
  const [open, setOpen] = useState(false);
  const ticked = batch.items.filter((it) => picked.has(it.id)).length;
  return (
    <section className="rounded-xl border border-divider bg-card/40">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="text-[13px] font-bold text-foreground">{batch.title}</span>
          <span className="text-[11.5px] text-subtle">· {plural(batch.items.length, 'suggestion')}{ticked ? ` · ${ticked} ticked` : ''}</span>
        </button>
        <button type="button" onClick={() => onAll(batch, ticked < batch.items.length)} className="rounded-full border border-divider px-2.5 py-0.5 text-[11.5px] font-medium text-muted hover:bg-card-hover">
          {ticked < batch.items.length ? `Tick all ${batch.items.length}` : 'Untick all'}
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-divider px-3 pb-3 pt-2">
          {batch.text && <p className="text-[11.5px] text-subtle">{batch.text}</p>}
          <ul className="space-y-1.5">
            {batch.items.map((it) => (
              <Item key={it.id} item={it} ticked={picked.has(it.id)} needed={needed.has(it.id)} onToggle={() => onToggle(it)} title={title} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function CleanupRow({ entry, onDelete }) {
  const [sure, setSure] = useState(false);
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-divider bg-background px-3 py-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-[12.5px] font-semibold text-foreground">
          {entry.name}
          {entry.subs.length > 0 && <span className="font-normal text-subtle"> · with {plural(entry.subs.length, 'marketplace header')}</span>}
          {entry.mapped > 0 && <span className="font-normal text-subtle"> · {plural(entry.mapped, 'column')} mapped</span>}
        </p>
        <p className="text-[11.5px] leading-snug text-muted">{entry.why}</p>
        {entry.usedIn.length > 0 && <p className="text-[11px] text-neg">Used in: {entry.usedIn.join(', ')} — deleting takes it out of there too.</p>}
      </div>
      {sure ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => setSure(false)} className="rounded-full border border-divider px-2.5 py-1 text-[11.5px] text-muted hover:bg-card-hover">Keep</button>
          <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 rounded-full bg-neg px-2.5 py-1 text-[11.5px] font-semibold text-white hover:opacity-90">
            <Trash2 size={12} /> Delete it
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setSure(true)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-divider px-2.5 py-1 text-[11.5px] font-medium text-muted hover:border-neg/40 hover:text-neg">
          <Trash2 size={12} /> Delete
        </button>
      )}
    </li>
  );
}

export default function PnlReviewModal({ draft, onClose }) {
  const { addToast } = useToast();
  const [tab, setTab] = useState('suggest');
  const [picked, setPicked] = useState(() => new Set());
  const plan = useMemo(() => planPnlReview(draft.config), [draft.config]);
  const live = useMemo(() => new Set([...picked].filter((id) => plan.items.has(id))), [picked, plan]);
  const all = useMemo(() => withNeeds(plan, live), [plan, live]);
  const needed = useMemo(() => new Set([...all].filter((id) => !live.has(id))), [all, live]);
  const titleOf = (id) => plan.items.get(id)?.title || id;
  const check = useMemo(() => (all.size ? validateGlobalConfig(withMarketplaceHeaderLinks(withPnlChanges(draft.config, all))) : { ok: true, errors: [] }), [draft.config, all]);
  const total = plan.batches.reduce((n, b) => n + b.items.length, 0);

  const toggle = (it) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(it.id)) next.delete(it.id); else next.add(it.id);
    return next;
  });
  const tickAll = (batch, on) => setPicked((prev) => {
    const next = new Set(prev);
    for (const it of batch.items) { if (on) next.add(it.id); else next.delete(it.id); }
    return next;
  });

  const apply = () => {
    if (!all.size || !check.ok) return;
    const n = all.size;
    draft.setConfig((c) => withPnlChanges(c, all));
    setPicked(new Set());
    addToast(`P&L Check: ${plural(n, 'change')} applied${LATER}`);
  };

  // Apply all — every suggestion at once (Clean Up stays one by one). The
  // result is checked first; nothing is applied if it wouldn't save.
  const [askAll, setAskAll] = useState(false);
  const applyAll = () => {
    setAskAll(false);
    const ids = [...plan.items.keys()];
    const next = withPnlChanges(draft.config, ids);
    const ok = validateGlobalConfig(withMarketplaceHeaderLinks(next));
    if (!ok.ok) { addToast(`Not applied — ${ok.errors[0]}`, 'error'); return; }
    draft.setConfig((c) => withPnlChanges(c, ids));
    setPicked(new Set());
    addToast(`P&L Check: all ${plural(ids.length, 'suggestion')} applied${LATER}`);
  };

  // Clean Up in one go — only the headers used nowhere (no Tab, Overview,
  // formula or Title Card), plus links to headers that are gone. The ones
  // still used somewhere stay one by one: deleting takes them out of there.
  const [askClean, setAskClean] = useState(false);
  const unused = plan.cleanup.remove.filter((e) => !e.usedIn.length);
  const cleanAll = () => {
    setAskClean(false);
    draft.setConfig((c) => {
      let next = unused.reduce((acc, e) => withPnlCleanup(acc, e.id), c);
      for (const d of plan.cleanup.deadLinks) next = withoutDeadLinks(next, d.id);
      return next;
    });
    addToast(`${plural(unused.length, 'unused header')} deleted${plan.cleanup.deadLinks.length ? ` and ${plural(plan.cleanup.deadLinks.length, 'dead link')} removed` : ''}${LATER}`);
  };
  const remove = (entry) => {
    draft.setConfig((c) => withPnlCleanup(c, entry.id));
    addToast(`“${entry.name}” deleted${entry.subs.length ? ` with ${plural(entry.subs.length, 'marketplace header')}` : ''}${LATER}`);
  };
  const removeCard = (entry) => {
    draft.setConfig((c) => withPnlCardCleanup(c, entry.id));
    addToast(`Title card “${entry.name}” deleted${LATER}`);
  };
  // A marketplace's own column in a tab for every marketplace — taken off
  // that tab only (the header stays), one by one or all at once.
  const columns = plan.cleanup.columns || [];
  const takeOff = (e) => {
    draft.setConfig((c) => withPnlColumnOff(c, e.key, e.tabId, e.id));
    addToast(`“${e.name}” taken off ${e.tabName}${LATER}`);
  };
  const takeOffAll = () => {
    draft.setConfig((c) => columns.reduce((acc, e) => withPnlColumnOff(acc, e.key, e.tabId, e.id), c));
    addToast(`${plural(columns.length, 'column')} taken off${LATER}`);
  };
  const dropDead = (d) => {
    draft.setConfig((c) => withoutDeadLinks(c, d.id));
    addToast(`${plural(d.count, 'link')} to deleted headers removed from “${d.name}”${LATER}`);
  };

  const tabs = [
    ['suggest', `Suggestions · ${total}`],
    ['cleanup', `Clean Up · ${plan.cleanup.remove.length + plan.cleanup.deadLinks.length + plan.cleanup.cards.length + columns.length}`],
    ['notes', `Open questions · ${plan.notes.length}`],
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title="P&L Check — Meesho · Flipkart · Myntra"
      maxWidth="max-w-5xl"
      footer={tab === 'suggest' ? (
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-subtle">
            {all.size ? `${plural(live.size, 'ticked')}${needed.size ? ` + ${needed.size} needed` : ''}` : 'Tick the suggestions to apply — none are ticked to start with.'}
            {!check.ok && <span className="ml-2 inline-flex items-center gap-1 text-neg"><AlertTriangle size={12} /> {check.errors[0]}</span>}
          </span>
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={onClose} className="rounded-full border border-divider px-4 py-2 text-sm font-medium text-muted hover:bg-card-hover">Close</button>
            {total > 0 && (
              <button type="button" onClick={() => setAskAll(true)} title="Apply every suggestion in every batch at once" className="inline-flex items-center gap-1.5 rounded-full border border-action/50 px-4 py-2 text-sm font-semibold text-action hover:bg-action-soft">
                <Sparkles size={15} /> Apply all {total}
              </button>
            )}
            <button type="button" onClick={apply} disabled={!all.size || !check.ok} className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-2 text-sm font-semibold text-white hover:bg-action-hover disabled:opacity-50">
              <Check size={15} /> Apply {all.size ? plural(all.size, 'change') : 'ticked'}
            </button>
          </span>
        </div>
      ) : null}
    >
      <p className="text-[12.5px] text-muted">
        What to change in your headers, Title Cards and tabs so the profit &amp; loss works on Meesho, Flipkart and Myntra (Amazon is left out) — worked out
        from your headers and each marketplace’s files. Nothing changes until you tick and press Apply, and nothing is saved here: <span className="font-semibold text-foreground">Save New Version</span> keeps it.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-full px-3 py-1 text-[12px] font-medium ${tab === k ? 'bg-action text-white' : 'border border-divider text-muted hover:bg-card-hover'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'suggest' && (
        !plan.batches.length ? (
          <p className="flex items-center gap-2 rounded-lg border border-divider bg-background px-3 py-6 text-[13px] text-muted"><Sparkles size={15} /> Everything already matches — nothing to suggest.</p>
        ) : (
          <div className="space-y-2">
            {plan.batches.map((b) => (
              <Batch key={b.key} batch={b} picked={live} needed={needed} onToggle={toggle} onAll={tickAll} title={titleOf} />
            ))}
          </div>
        )
      )}

      {tab === 'cleanup' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 flex-1 text-[12px] text-subtle">
              Headers that do nothing for the P&amp;L. Nothing is deleted unless you press Delete (and confirm). Deleting one also deletes its marketplace
              headers and the columns mapped to them.
            </p>
            {(unused.length > 0 || plan.cleanup.deadLinks.length > 0) && (
              <button
                type="button"
                onClick={() => setAskClean(true)}
                title="Delete every header listed here that is used nowhere, and remove the dead links — the ones used in a Tab / Overview stay for you to decide one by one"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-neg/40 px-3 py-1 text-[12px] font-semibold text-neg hover:bg-neg/5"
              >
                <Trash2 size={12} /> Delete the {unused.length} unused{plan.cleanup.deadLinks.length ? ' + dead links' : ''}
              </button>
            )}
          </div>
          {!plan.cleanup.remove.length && !plan.cleanup.deadLinks.length && !plan.cleanup.cards.length && !columns.length && <p className="text-[13px] text-muted">Nothing to clean up.</p>}
          <ul className="space-y-1.5">
            {plan.cleanup.remove.map((e) => <CleanupRow key={e.id} entry={e} onDelete={() => remove(e)} />)}
            {plan.cleanup.cards.map((e) => <CleanupRow key={e.id} entry={{ ...e, name: `Title Card “${e.name}”`, subs: [], mapped: 0 }} onDelete={() => removeCard(e)} />)}
            {plan.cleanup.deadLinks.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-divider bg-background px-3 py-2">
                <p className="min-w-0 flex-1 text-[12px] text-muted">
                  <span className="font-semibold text-foreground">{d.name}</span> is mapped to {plural(d.count, 'header')} that no longer exist{d.count === 1 ? 's' : ''}.
                </p>
                <button type="button" onClick={() => dropDead(d)} className="rounded-full border border-divider px-2.5 py-1 text-[11.5px] font-medium text-muted hover:bg-card-hover">Remove the dead links</button>
              </li>
            ))}
          </ul>
          {columns.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-[12px] text-subtle">
                  <span className="font-semibold text-foreground">Columns in the wrong tab</span> — a marketplace’s own header in a tab for every marketplace: it is
                  blank on the others. Taking it off only takes the column off that tab; the header stays.
                </p>
                <button type="button" onClick={takeOffAll} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-divider px-3 py-1 text-[12px] font-semibold text-muted hover:bg-card-hover">
                  <Columns3 size={12} /> Take off all {columns.length}
                </button>
              </div>
              <ul className="space-y-1.5">
                {columns.map((e) => (
                  <li key={`${e.tabId}:${e.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-divider bg-background px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-foreground">{e.name} <span className="font-normal text-subtle">· in {e.tabName}</span></p>
                      <p className="text-[11.5px] leading-snug text-muted">{e.why}</p>
                    </div>
                    <button type="button" onClick={() => takeOff(e)} className="rounded-full border border-divider px-2.5 py-1 text-[11.5px] font-medium text-muted hover:bg-card-hover">Take it off</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={askAll}
        title={`Apply all ${plural(total, 'suggestion')}?`}
        description={`Every batch: ${plan.batches.map((b) => `${b.title} (${b.items.length})`).join(' · ')}. It goes into the draft only — nothing is saved until you press Save New Version, and Clean Up is not touched.`}
        confirmLabel="Apply all"
        loadingLabel="Applying…"
        onConfirm={applyAll}
        onCancel={() => setAskAll(false)}
      />
      <ConfirmDialog
        open={askClean}
        title={`Delete ${plural(unused.length, 'unused header')}?`}
        description={`${unused.map((e) => e.name).join(', ')}${plan.cleanup.deadLinks.length ? ` — and the dead links of ${plan.cleanup.deadLinks.map((d) => d.name).join(', ')}` : ''}. Each goes with its marketplace headers and mapped columns. Nothing used in a Tab or Overview is in this list. Save New Version keeps it.`}
        onConfirm={cleanAll}
        onCancel={() => setAskClean(false)}
      />

      {tab === 'notes' && (
        <ul className="space-y-2">
          {plan.notes.map((n) => (
            <li key={n.title} className="rounded-lg border border-divider bg-background px-3 py-2">
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground"><HelpCircle size={13} className="text-subtle" /> {n.title}</p>
              <p className="mt-0.5 text-[12px] leading-snug text-muted">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
