'use client';

import { ChevronDown, Columns3 } from 'lucide-react';
import Popover from './Popover';
import SearchChecklist from './SearchChecklist';

// The header bar's Columns dropdown, before Account Names: every column the
// open page's table shows (an Overview's hierarchy levels and a table's
// first, pinned column never — they always stay), all ticked to start with.
// Untick → Apply hides them; Reset shows them all again. For now only —
// nothing is saved, and opening another page resets it (DashboardWorkspace;
// lib/profitLoss/hiddenColumns.js).
// `options` = [{ id, name }], `hidden` = the ids hidden now,
// `onChange(hiddenIds)`.
export default function ColumnsFilter({ options = [], hidden = [], onChange }) {
  const hiddenSet = new Set(hidden);
  const shown = options.filter((o) => !hiddenSet.has(o.id));
  const some = shown.length < options.length;
  const disabled = !options.length;
  const current = some ? `${shown.length} of ${options.length} Columns` : 'All Columns';

  return (
    <Popover
      panelClass="p-1"
      trigger={() => (
        <button
          type="button"
          disabled={disabled}
          title={disabled ? 'Columns: no table on this page' : 'Show or hide this table’s columns — for now only, not saved'}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${
            some
              ? 'border-accent bg-accent/5 text-foreground'
              : 'border-divider-light bg-background text-muted hover:border-divider'
          } disabled:opacity-45`}
        >
          <Columns3 size={14} className="shrink-0" />
          <span className="max-w-[9rem] truncate">{current}</span>
          <ChevronDown size={13} className="shrink-0" />
        </button>
      )}
    >
      {(close) => (
        <SearchChecklist
          label="columns"
          options={options.map((o) => ({ value: o.id, label: o.name }))}
          initial={shown.map((o) => o.id)}
          allowEmpty
          okLabel="Apply"
          onSubmit={(values) => {
            const keep = new Set(values);
            onChange(options.filter((o) => !keep.has(o.id)).map((o) => o.id));
          }}
          onClose={close}
          placeholder="Search columns…"
          footer={(
            <button
              type="button"
              disabled={!some}
              onClick={() => { onChange([]); close(); }}
              title="Show every column again"
              className="rounded-lg px-2 py-1 text-[12px] font-medium text-muted hover:bg-card-hover hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
            >
              Reset
            </button>
          )}
        />
      )}
    </Popover>
  );
}
