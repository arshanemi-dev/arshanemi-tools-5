'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { allHeaderSections } from '@/lib/profitLoss/formulaPicks';
import { HeaderPicker } from './FormulaEditor';
import { FullPagePopup } from './InlineTable';
import PositionList from './PositionList';

// A Graph's headers on a full page — the same way a formula is built: every
// header in columns with its id (Our Headers, each marketplace's own, …;
// lib/profitLoss/formulaPicks.js allHeaderSections) — click one to add it,
// click it again to take it off — and below, the ones picked in the order
// they are drawn (top = first): ⋮⋮ / ↑ / ↓ to move, × to take one off. No
// dropdowns. `config` = the Global Settings draft's; `value` = the picked
// header ids; `onDone(ids)`.
export default function GraphHeadersPage({ config, title = 'Graph Headers', chartType = 'line', value = [], onClose, onDone }) {
  const [ids, setIds] = useState(value);
  const sections = useMemo(() => allHeaderSections(config, { builtins: false, insertAs: 'id' }), [config]);
  const byId = useMemo(() => new Map((config?.headers || []).map((h) => [h.id, h])), [config]);
  const picked = useMemo(() => new Set(ids), [ids]);
  const need = chartType === 'pie' ? 2 : 1;

  const toggle = (it) => setIds((list) => (list.includes(it.key) ? list.filter((x) => x !== it.key) : [...list, it.key]));
  const move = (from, to) => setIds((list) => {
    const next = [...list];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    return next;
  });

  return (
    <FullPagePopup
      title={title}
      note={chartType === 'pie' ? 'A pie draws one slice per header — pick at least 2.' : 'One line / bar per header — pick at least 1.'}
      onClose={onClose}
      onDone={() => onDone(ids)}
      doneLabel={`Use these ${ids.length}`}
    >
      <HeaderPicker sections={sections} onPick={toggle} picked={picked} tall hint="click one to add it — click again to take it off" />

      <div className="rounded-xl border border-divider bg-card p-3">
        <p className="mb-2 text-[12px] font-semibold text-foreground">
          Picked · {ids.length} <span className="font-normal text-subtle">— top is drawn first</span>
          {ids.length < need && <span className="ml-2 font-normal text-neg">{chartType === 'pie' ? 'A pie needs at least 2 headers.' : 'Pick at least 1 header.'}</span>}
        </p>
        {ids.length ? (
          <PositionList
            items={ids.map((id) => ({ id }))}
            onMove={move}
            nameOf={(it) => byId.get(it.id)?.name || it.id}
            compact
            className="bg-background"
            renderRow={(it) => {
              const h = byId.get(it.id);
              return (
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <code className="shrink-0 rounded bg-action-soft px-1 font-mono text-[10px] font-semibold text-action">{it.id}</code>
                  <span className={`min-w-0 truncate text-[12.5px] ${h ? 'text-foreground' : 'text-neg'}`}>{h ? h.name : 'A header that is gone'}</span>
                </span>
              );
            }}
            renderEnd={(it) => (
              <button
                type="button"
                title="Take it off"
                aria-label={`Take off ${byId.get(it.id)?.name || it.id}`}
                onClick={() => setIds((list) => list.filter((x) => x !== it.id))}
                className="rounded-md p-1 text-subtle hover:bg-card-hover hover:text-neg"
              >
                <X size={14} />
              </button>
            )}
          />
        ) : (
          <p className="text-[12px] text-subtle">Nothing picked yet — click headers above.</p>
        )}
      </div>
    </FullPagePopup>
  );
}
