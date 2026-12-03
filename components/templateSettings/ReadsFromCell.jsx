'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListChecks, X } from 'lucide-react';
import SearchChecklist from '@/components/dashboard/SearchChecklist';
import { Muted } from './InlineTable';

// A row's "Reads from" in Header › New — the sheet columns a header reads
// its value from (lib/profitLoss/headerColumns.js). `choices` = the columns
// it may read: one marketplace's for a marketplace's row, every
// marketplace's for an Our Header's own (`showMarketplace` then names each
// one's marketplace). `value` = the ticked picks.

// Hover text: "ms-12 — Meesho › Payment File › Order Payments › Sub Order No".
const nameOf = (c) => `${c.hid ? `${c.hid} — ` : ''}${c.path || `${c.marketplace} › ${c.label}`}`;
// A chip: its Header Id and name ("ms-12 Sub Order No"); without an id yet,
// the marketplace (when the list mixes them) and name as before.
const chipText = (c, showMarketplace) => (c.hid ? `${c.hid} ${c.name || c.column.name}` : `${showMarketplace ? `${c.marketplace}: ` : ''}${c.column.name}`);

// View: the columns, short — the column name, its file › sheet on hover.
export function ReadsChips({ picks, byKey, showMarketplace = false, max = 4 }) {
  const list = picks.map((k) => byKey.get(k)).filter(Boolean);
  if (!list.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-[10.5px] text-subtle">Reads</span>
      {list.slice(0, max).map((c) => (
        <span key={c.key} title={nameOf(c)} className="inline-flex max-w-full items-center truncate rounded-full border border-link/30 bg-link/10 px-1.5 py-px text-[10.5px] font-medium text-link">
          {chipText(c, showMarketplace)}
        </span>
      ))}
      {list.length > max && <span className="text-[10.5px] text-subtle" title={list.slice(max).map((c) => nameOf(c)).join('\n')}>+{list.length - max}</span>}
    </span>
  );
}

// The column list covers the whole screen — over the page, the sidebar and
// a Full Page section alike (put on <body>, above them). Esc or × closes it
// without touching the row; its keys never reach the row being edited
// (Enter there would save it). The page behind doesn't scroll while it's open.
function FullScreenPicker({ title, onClose, children }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}
      className="fixed inset-0 z-[80] flex flex-col gap-2 bg-background p-3 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-divider pb-2">
        <h2 className="truncate text-[15px] font-bold text-foreground">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className="rounded-full p-1.5 text-subtle hover:bg-card-hover hover:text-foreground">
          <X size={18} />
        </button>
      </div>
      {children}
    </div>,
    document.body,
  );
}

// Edit: the ticked columns (× drops one) and "Pick columns" — a searchable
// tick list of every column it may read, each saying what it already feeds.
export default function ReadsFromCell({ choices, byKey, value = [], onChange, ownName = '', showMarketplace = false, title = 'Reads from' }) {
  const [open, setOpen] = useState(false);
  const picked = value.map((k) => byKey.get(k)).filter(Boolean);
  // Each column like the All Marketplaces table: its Header Id, its name,
  // and under them its path Marketplace › File › Sheet › Header (+ what it
  // already feeds).
  const options = choices.map((c) => {
    const others = c.mappedTo.filter((n) => n !== ownName);
    return {
      value: c.key,
      badge: c.hid || undefined,
      label: c.name || c.column.name,
      hint: `${c.path}${others.length ? `  → ${others.join(', ')}` : ''}`,
      muted: others.length > 0,
    };
  });
  return (
    <div className="flex flex-col gap-1 rounded-md border border-dashed border-divider-light p-1.5">
      <span className="flex items-center justify-between gap-1">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-subtle">Reads from</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={!choices.length}
          className="inline-flex items-center gap-1 rounded-full border border-divider-light px-2 py-0.5 text-[11px] font-medium text-action hover:bg-action-soft disabled:opacity-40"
        >
          <ListChecks size={11} /> Pick columns
        </button>
      </span>
      {picked.length ? (
        <span className="flex flex-wrap gap-1">
          {picked.map((c) => (
            <span key={c.key} className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-link/30 bg-link/10 px-1.5 py-px text-[10.5px] text-link">
              <span className="min-w-0 truncate" title={nameOf(c)}>{chipText(c, showMarketplace)}</span>
              <button type="button" onClick={() => onChange(value.filter((k) => k !== c.key))} aria-label={`Stop reading ${c.label}`} className="shrink-0 rounded p-0.5 hover:bg-neg/10 hover:text-neg">
                <X size={9} />
              </button>
            </span>
          ))}
        </span>
      ) : (
        <Muted>{choices.length ? 'No column — pick the ones it reads' : 'This marketplace has no saved sheet columns yet'}</Muted>
      )}
      {open && (
        <FullScreenPicker title={`${title}${ownName ? ` — ${ownName}` : ''} · ${choices.length} columns · ${value.length} ticked`} onClose={() => setOpen(false)}>
          <p className="text-[12px] text-subtle">
            Tick every column it reads — a row reads the first of them with a value. Columns already feeding another header say so (→); a
            column can feed several. The row is saved with its own Save ✓.
          </p>
          <div className="min-h-0 flex-1">
            <SearchChecklist
              label="columns"
              options={options}
              initial={value}
              onSubmit={(keys) => onChange(keys)}
              onClose={() => setOpen(false)}
              okLabel={(n) => `Read ${n} column${n === 1 ? '' : 's'}`}
              placeholder="Search columns…"
              allowEmpty
              narrowOnSearch={false}
              columns={3}
              showAll
              fill
            />
          </div>
        </FullScreenPicker>
      )}
    </div>
  );
}
