'use client';

import { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Info, X } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import { formatLabel, typeLabel } from '@/lib/sheet/ourHeadersSheet';

const FIELDS = [
  ['name', 'Name'],
  ['type', 'Type'],
  ['format', 'Format'],
  ['description', 'Description'],
];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shown = (field, v, type) => {
  if (field === 'type') return typeLabel(v);
  if (field === 'format') return type === 'date' ? '— (Date)' : formatLabel(v);
  return v;
};

// The review after uploading an Our Headers Sheet (HeaderSection →
// lib/sheet/ourHeadersSheet.js diffOurHeadersSheet): every header the sheet
// changes, and every new one, with what it was → what it becomes, and an
// Accept / Decline on the right. Nothing is decided to start with; "Update"
// applies only the accepted ones (`onApply(items)`), the rest stay as they
// are. A row the sheet can't apply (a name taken, an unknown Type…) says why
// and can't be accepted. `diff` = { items, unchanged, ignored, missing, fileName }.
export default function HeaderImportModal({ diff, onClose, onApply }) {
  const [decision, setDecision] = useState({}); // { [item.key]: 'accept' | 'decline' }
  const { items, unchanged, ignored = [], missing, fileName } = diff;
  const usable = items.filter((it) => !it.problems.length);
  const accepted = usable.filter((it) => decision[it.key] === 'accept');
  const declined = usable.filter((it) => decision[it.key] === 'decline').length;
  const pending = usable.length - accepted.length - declined;
  const changes = items.filter((it) => it.kind === 'change').length;
  const added = items.length - changes;
  const blocked = items.length - usable.length;

  const decide = (key, value) => setDecision((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));
  const decideAll = (value) => setDecision(Object.fromEntries(usable.map((it) => [it.key, value])));

  const chip = 'rounded-full border px-2 py-0.5 text-[11.5px] font-medium';

  return (
    <Modal
      open
      onClose={onClose}
      title="Upload Our Headers Sheet — review the changes"
      maxWidth="max-w-5xl"
      footer={(
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-[12px] text-subtle">
            <span className="font-semibold text-action">{accepted.length} accepted</span> · {declined} declined · {pending} not decided
          </span>
          <button type="button" onClick={onClose} className="ml-auto rounded-full border border-divider px-4 py-1.5 text-[13px] font-medium text-muted hover:bg-card-hover">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply(accepted)}
            disabled={!accepted.length}
            title={accepted.length ? 'Only the accepted rows are applied — declined and undecided ones stay as they are' : 'Accept at least one row first'}
            className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
          >
            <Check size={14} /> Update {plural(accepted.length, 'accepted header')}
          </button>
        </div>
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
        <span className="mr-1 max-w-[18rem] truncate font-medium text-foreground" title={fileName}>{fileName}</span>
        {changes > 0 && <span className={`${chip} border-action/40 text-action`}>{plural(changes, 'change')}</span>}
        {added > 0 && <span className={`${chip} border-link/40 text-link`}>{added} new</span>}
        <span className={`${chip} border-divider-light`}>{unchanged} unchanged</span>
        {blocked > 0 && <span className={`${chip} border-neg/40 text-neg`}>{blocked} can’t be used</span>}
        {missing > 0 && (
          <span className={`${chip} border-divider-light`} title="Headers that aren’t in the sheet are never deleted by it">
            {missing} not in the sheet — left as they are
          </span>
        )}
        {ignored.length > 0 && (
          <span className={`${chip} border-divider-light`} title={ignored.map((x) => `${x.name}: ${x.note}`).join('\n')}>
            {plural(ignored.length, 'locked edit')} ignored
          </span>
        )}
        {usable.length > 0 && (
          <span className="ml-auto inline-flex gap-1.5">
            <button type="button" onClick={() => decideAll('accept')} className="inline-flex items-center gap-1 rounded-full border border-action px-3 py-1 text-[12px] font-semibold text-action hover:bg-action-soft">
              <Check size={12} /> Accept all
            </button>
            <button type="button" onClick={() => decideAll('decline')} className="inline-flex items-center gap-1 rounded-full border border-divider-light px-3 py-1 text-[12px] font-semibold text-foreground hover:bg-card-hover">
              <X size={12} /> Decline all
            </button>
          </span>
        )}
      </div>

      <div className="space-y-2">
        {items.map((it) => {
          const d = decision[it.key];
          const bad = it.problems.length > 0;
          const fields = it.kind === 'new' ? FIELDS.filter(([f]) => f !== 'description' || it.after.description) : FIELDS.filter(([f]) => it.changed.includes(f));
          return (
            <div
              key={it.key}
              className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border p-3 transition-colors ${
                bad ? 'border-neg/30 bg-neg/5' : d === 'accept' ? 'border-action/50 bg-action-soft/40' : d === 'decline' ? 'border-divider bg-card opacity-60' : 'border-divider bg-background'
              }`}
            >
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-px text-[10px] font-bold uppercase tracking-wide ${it.kind === 'new' ? 'bg-link/15 text-link' : 'bg-action-soft text-action'}`}>
                    {it.kind === 'new' ? 'New' : 'Changed'}
                  </span>
                  <span className="min-w-0 truncate text-[13px] font-semibold text-foreground" title={it.before?.name || it.after.name}>
                    {it.before?.name || it.after.name || 'Untitled'}
                  </span>
                  {it.id && <code className="text-[10.5px] text-subtle">{it.id}</code>}
                </div>

                {fields.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {fields.map(([f, label]) => (
                      <div key={f} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 text-[12px]">
                        <span className="text-subtle">{label}</span>
                        {it.kind === 'new' ? (
                          <span className={`min-w-0 text-foreground ${f === 'description' ? 'line-clamp-3 whitespace-pre-line' : 'truncate'}`} title={it.after[f]}>
                            {shown(f, it.after[f], it.after.type)}
                          </span>
                        ) : f === 'description' ? (
                          <span className="grid min-w-0 gap-1">
                            <span className="line-clamp-2 whitespace-pre-line text-subtle line-through" title={it.before.description}>{it.before.description || '(empty)'}</span>
                            <span className="line-clamp-3 whitespace-pre-line font-medium text-foreground" title={it.after.description}>{it.after.description || '(empty)'}</span>
                          </span>
                        ) : (
                          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="truncate text-subtle line-through" title={it.before[f]}>{shown(f, it.before[f], it.before.type)}</span>
                            <ArrowRight size={12} className="shrink-0 text-subtle" />
                            <span className="truncate font-medium text-foreground" title={it.after[f]}>{shown(f, it.after[f], it.after.type)}</span>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {it.notes.map((n) => (
                  <p key={n} className="mt-1.5 flex items-start gap-1 text-[11.5px] text-subtle"><Info size={12} className="mt-0.5 shrink-0" /> {n}</p>
                ))}
                {it.problems.map((p) => (
                  <p key={p} className="mt-1.5 flex items-start gap-1 text-[11.5px] font-medium text-neg"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {p}</p>
                ))}
              </div>

              <div className="flex flex-col items-stretch gap-1.5 self-start">
                {bad ? (
                  <span className="rounded-full border border-neg/30 px-3 py-1 text-center text-[11.5px] font-medium text-neg">Can’t be used</span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => decide(it.key, 'accept')}
                      aria-pressed={d === 'accept'}
                      className={`inline-flex items-center justify-center gap-1 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                        d === 'accept' ? 'border-action bg-action text-white' : 'border-action/60 text-action hover:bg-action-soft'
                      }`}
                    >
                      <Check size={12} /> {d === 'accept' ? 'Accepted' : 'Accept'}
                    </button>
                    <button
                      type="button"
                      onClick={() => decide(it.key, 'decline')}
                      aria-pressed={d === 'decline'}
                      className={`inline-flex items-center justify-center gap-1 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                        d === 'decline' ? 'border-neg bg-neg text-white' : 'border-divider-light text-foreground hover:bg-neg/10 hover:text-neg'
                      }`}
                    >
                      <X size={12} /> {d === 'decline' ? 'Declined' : 'Decline'}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
