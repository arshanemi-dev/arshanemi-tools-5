'use client';

import { useEffect, useRef, useState } from 'react';

const COMMIT_MS = 600; // a pause in typing this long hands the cost over

const isBlank = (text) => String(text).trim() === '';
const asNumber = (text) => Number(String(text).trim().replace(/\s*%$/, '')); // "5%" is 5 (a GST %)
const isNumber = (text) => !isBlank(text) && Number.isFinite(asNumber(text));
// Is what's in the box the cost that's already there?
const sameCost = (text, value) => (isBlank(text) ? !Number.isFinite(value) : asNumber(text) === value);

// One SKU's one DEFAULT cost, typed straight into the table — the body of a
// cost header's cell (Product Cost, Product GST %, Final Product Cost,
// Office Expense (Per Order) — data/fixedHeaders.js) on a SKU's row. No Save
// button: the box keeps what is being typed to itself and hands it over
// (`onCommit(text)`) once the typing pauses, on Enter, or on leaving the box
// — so the dashboard isn't recomputed and re-saved on every digit — and a
// row that leaves the screen mid-edit (next page, a filter, another tab)
// still hands its value over. An empty box clears the cost; text that isn't
// a number is flagged and changes nothing (the box goes back to the cost on
// leaving it).
//
// `value` = the SKU's SAVED value (a number, or nothing) — its own, or the
// one it falls back to (skuCosts.js boxCost) — shown as a value, never
// greyed; nothing saved shows "—". Changing it prices the SKU's orders
// again, so the whole dashboard is worked out again (repriceRows). `dirty` = handed over but not saved yet — the box stays
// tinted from the first keystroke until its own save lands
// (lib/profitLoss/useSkuCosts.js). Just the box, centred in its cell — the
// column's own total across the SKU's orders (each at the price it was
// uploaded with, what its sort, filter and formulas go by) isn't shown
// beside it. Without `onCommit` (Template Settings' preview) the box is
// read-only.
//
// `fill` = { col, sku, start } adds Excel's fill handle: a small square on
// the box's corner (shown on hover / focus) to drag up or down and copy this
// box's value into the boxes passed over — see useCostFill.js, which also
// marks the range being dragged over (`data-fill-on`, tinted here).
// `fill.all(field, text)` adds the "Apply all" button, shown while the row is
// hovered (or the box focused): this box's value into every row's box of the
// column, on every page. Its place is always kept, so nothing moves when it
// appears; not there for an empty box (it would clear the whole column) or a
// Master SKU (every SKU under one master is never meant), nor for Product
// Cost ('cogs' — each SKU's own price; asked on 2026-12-22).
// `text` = a text field (the Master SKU): any text is taken as typed, and
// the box is wider.
// `hint` = the tooltip: where the value is saved, or — nothing saved — what
// the orders use now (skuCosts.js boxHint).
export default function CostCell({ value, onCommit, label, dirty = false, fill = null, text: isText = false, hint = '' }) {
  const [text, setText] = useState(null); // what's being typed; null = showing `value`
  const timer = useRef(null);
  const waiting = useRef(null); // typed text not handed over yet
  const commit = useRef(onCommit);
  useEffect(() => { commit.current = onCommit; });

  const flush = () => {
    clearTimeout(timer.current);
    if (waiting.current == null) return;
    const typed = waiting.current;
    waiting.current = null;
    commit.current?.(typed);
  };

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (waiting.current != null) commit.current?.(waiting.current);
  }, []);

  const onType = (next) => {
    setText(next);
    waiting.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, COMMIT_MS);
  };

  const saved = isText ? (typeof value === 'string' ? value : '') : Number.isFinite(value) ? String(value) : '';
  const bad = !isText && text != null && !isBlank(text) && !isNumber(text);
  const same = (t) => (isText ? t.trim() === saved : sameCost(t, value));
  const unsaved = !bad && (dirty || (text != null && !same(text)));

  const fillable = !!(fill && onCommit);
  // Hand over what's typed first, so the grabbed box is saved with the same
  // value it is copied out with. Text that isn't a number has nothing to copy.
  const startFill = (e) => {
    if (bad) return;
    flush();
    fill.start(e, { field: fill.col, text: text ?? saved });
  };

  const canApplyAll = fillable && !!fill.all && !isText && fill.col !== 'cogs';
  const applyAll = () => {
    const value = text ?? saved;
    flush();
    fill.all(fill.col, value);
  };

  return (
    <div
      data-fill-col={fillable ? fill.col : undefined}
      data-fill-sku={fillable ? fill.sku : undefined}
      className="group/fill flex items-center justify-center gap-1"
    >
      <span className="relative inline-flex">
        <input
          type="text"
          inputMode={isText ? 'text' : 'decimal'}
          autoComplete="off"
          value={text ?? saved}
          readOnly={!onCommit}
          onChange={(e) => onType(e.target.value)}
          onBlur={() => { flush(); setText(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') flush(); }}
          placeholder="—"
          aria-label={label}
          aria-invalid={bad || undefined}
          title={bad ? 'Not a number — nothing is changed' : unsaved ? 'Edited — not saved yet' : hint || (isText ? 'Master SKU for this SKU' : 'Saved for this SKU — changing it recalculates its orders')}
          className={`${isText ? 'w-40' : 'w-24 tabular-nums'} rounded-lg border px-2 py-1 text-sm focus:outline-none group-data-[fill-on]/fill:border-dashed group-data-[fill-on]/fill:border-action group-data-[fill-on]/fill:bg-action-soft ${
            bad ? 'border-neg bg-background' : unsaved ? 'border-link bg-link/10' : 'border-divider bg-background focus:border-accent'
          }`}
        />
        {fillable && (
          <span
            role="presentation"
            onPointerDown={startFill}
            title="Drag up or down to copy this value into those rows"
            className="absolute -bottom-1 -right-1 hidden h-2.5 w-2.5 cursor-crosshair touch-none rounded-[2px] border border-background bg-action group-hover/fill:block group-focus-within/fill:block"
          />
        )}
      </span>
      {canApplyAll && (
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()} // the box keeps its focus
          onClick={applyAll}
          disabled={bad || isBlank(text ?? saved)}
          title="Put this value in every row of this column, on all pages (with filters on: every row they show)"
          aria-label={`Apply to all rows: ${label}`}
          className="invisible shrink-0 whitespace-nowrap rounded-md bg-action px-1.5 py-1 text-[11px] font-semibold leading-none text-white hover:bg-action-hover disabled:!invisible group-hover/row:visible group-focus-within/fill:visible"
        >
          Apply all
        </button>
      )}
    </div>
  );
}
