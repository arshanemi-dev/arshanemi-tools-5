'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Maximize2, Pencil, Plus, Trash2, X } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import { useToast } from '@/components/admin/Toast';
import ColumnFilterButton from '@/components/dashboard/ColumnFilterButton';
import { columnOptions } from '@/lib/profitLoss/columnFilter';
import { LEAD, cellTextOf, leadTextOf, visibleGroups } from '@/lib/profitLoss/tableView';
import { joinFormulaText, splitFormulaText } from '@/lib/profitLoss/formulaNote';
import { describeFormula } from '@/lib/profitLoss/formulaDescribe';
import { formulaReadProblem } from '@/lib/profitLoss/formula';
import { AGGREGATE_BUILTIN_NAMES, capWords, refsIn, wordCount } from '@/data/templateSchema';
import FormulaEditor from './FormulaEditor';

// The "New" view's table — one table shape for Header, Title Card and Graph,
// every row edited in place: double-click a cell (or ✎) and the row turns into
// input boxes; Save ✓ (Enter — Ctrl+Enter in a text box) keeps it, Cancel ×
// (Esc) drops it. One row is edited at a time: starting another one saves
// this one first. Nothing here saves to the server — like the rest of
// Template Settings it is the Global Settings draft, kept with Save New
// Version.
//
//   columns = [{ key, label, width, hint }]
//   groups  = [{ key, lead, rows }] — `lead` (with the `lead` prop set) is
//             one cell merged down the whole group (Header: the common Our
//             Header, one row per marketplace beside it)
//   row     = { key, num, values, render(colKey, ctx), onSave(values) →
//             '' | why not, onDelete?, onCancel?, autoEdit?, autoFocus?,
//             tone?, editTitle?, deleteTitle?, actions?, editLabel? }
// `editLabel` = what the Save / Close bar above the table calls the row while
// it is edited ("New header") — else its typed name, its shown name, its number.
// `render` gets ctx = { editing, values, set(patch), focus } and returns the
// cell — view or input boxes. A row without `onSave` can't be edited.
// `autoEdit` opens a row (a new one being added) in edit mode straight away.
// `full` — the section is in Full Page: the table fills the height.
//
// Every column head has the same funnel as the other tables
// (ColumnFilterButton — Sort A → Z / Z → A, then search + tick the values to
// keep) and a count: the merged column's = the groups shown, any other's =
// the rows shown with something in it. Filters and sorts read `row.texts`
// ({ [colKey]: what the cell shows }) and `group.leadText`; a `pinned` row
// (the one being added) is never filtered out and stays on top. A sort on
// the merged column orders the groups; on any other it orders the rows in
// each group, and the groups by their first row (lib/profitLoss/tableView.js).
// While a filter is on, a bar above says how many rows are shown and clears
// them all.

const norm = (s) => String(s ?? '').trim().toLowerCase();
const TONES = {
  common: 'bg-card/80',
  new: 'bg-action-soft/50',
  extra: 'bg-link/5',
  ghost: '',
};

// `idWidth` (rem) / `idMono` — an Id column wide enough for a real id
// (hdr_nwnCj4cV) in a fixed-width font, selectable to copy.
export default function InlineTable({ columns, groups, lead = null, idLabel = 'Id', idWidth = 3.5, idMono = false, empty = 'Nothing here yet.', full = false, selectedKey = null, actionsLabel = 'Edit / Delete / Save' }) {
  const { addToast } = useToast();
  const [edit, setEdit] = useState(null); // { key, values, focus }
  const [filters, setFilters] = useState({}); // { [colKey | LEAD]: { values: [text…] } | null }
  const [sort, setSort] = useState(null); // { key, dir: 'asc' | 'desc' }
  const [menuOpen, setMenuOpen] = useState(false); // a filter menu is open — the table makes room for it
  const rows = groups.flatMap((g) => g.rows);
  const textOf = cellTextOf;
  const leadOf = leadTextOf;
  // What is on screen: each group's rows that pass every filter, sorted (lib/profitLoss/tableView.js).
  const shown = useMemo(() => visibleGroups(groups, filters, sort), [groups, filters, sort]);
  const shownRows = shown.flatMap((g) => g.rows).filter((r) => !r.pinned);
  const allRows = rows.filter((r) => !r.pinned);
  const filterCount = Object.values(filters).filter((f) => f?.values).length;
  const setFilter = (k) => (f) => setFilters((prev) => ({ ...prev, [k]: f }));
  const head = (k, label, count, countTitle, getOptions) => (
    <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
      <span className="min-w-0 truncate" title={label}>{label}</span>
      <span className="text-[10.5px] font-normal tabular-nums text-subtle" title={countTitle}>· {count}</span>
      <ColumnFilterButton
        label={label}
        filter={filters[k]}
        getOptions={getOptions}
        onChange={setFilter(k)}
        onOpenChange={setMenuOpen}
        size={13}
        sortDir={sort?.key === k ? sort.dir : null}
        onSort={(dir) => setSort(dir ? { key: k, dir } : null)}
        wide
      />
    </div>
  );
  const auto = rows.find((r) => r.autoEdit) || null;
  // The row being edited: the one started (while it's still listed), else a
  // row that opens in edit mode by itself.
  const started = edit && rows.some((r) => r.key === edit.key) ? edit : null;
  const active = started || (auto ? { key: auto.key, values: { ...auto.values }, focus: auto.autoFocus || null } : null);
  const activeRow = active ? rows.find((r) => r.key === active.key) : null;

  // The common Save / Close bar (above the table, always in view) names the
  // row being edited — its own Save ✓ / × sit at the far end of a wide row.
  const tableRef = useRef(null);
  const typedName = String(active?.values?.name ?? '').trim();
  const editLabel = !activeRow ? ''
    : activeRow.editLabel ? `${activeRow.editLabel}${typedName ? ` “${typedName}”` : ''}`
      : typedName || activeRow.texts?.final || activeRow.texts?.name || `row ${activeRow.num}`;
  const goToRow = () => tableRef.current?.querySelector('tr[data-row-editing]')?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });

  const save = () => {
    if (!activeRow) return true;
    const problem = activeRow.onSave(active.values);
    if (problem) { addToast(problem, 'error'); return false; }
    setEdit(null);
    return true;
  };
  const cancel = () => {
    activeRow?.onCancel?.();
    setEdit(null);
  };
  const start = (row, focus = null) => {
    if (!row.onSave || active?.key === row.key) return;
    if (active && !save()) return;
    setEdit({ key: row.key, values: { ...row.values }, focus: focus || row.autoFocus || null });
  };
  const set = (patch) => setEdit({ ...active, values: { ...active.values, ...patch } });

  const onRowKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    const tag = e.target.tagName;
    if (e.key === 'Enter' && tag !== 'SELECT' && tag !== 'BUTTON' && (tag === 'INPUT' || e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  };
  // A double-click on a cell edits its row — unless it was on something of
  // its own. A single click does nothing: the cells read as plain text, to
  // select and copy.
  const onCellDoubleClick = (row, colKey) => (e) => {
    if (e.target.closest('button, a, input, select, textarea, label, [role="dialog"]')) return;
    start(row, colKey);
  };

  const width = `${(lead ? parseFloat(lead.width || 12) : 0) + idWidth + columns.reduce((n, c) => n + parseFloat(c.width || 14), 0) + 8}rem`;
  const th = 'border border-divider bg-background px-2 py-1.5 text-[12px] font-semibold text-muted';

  const leadGroups = shown.filter((g) => !g.rows.every((r) => r.pinned));
  return (
    <>
    {filterCount > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-action-soft px-3 py-1.5 text-xs text-foreground">
        <span>
          {filterCount} column filter{filterCount === 1 ? '' : 's'} on · showing {shownRows.length} of {allRows.length} row{allRows.length === 1 ? '' : 's'}
          {lead ? ` · ${leadGroups.length} of ${groups.filter((g) => !g.rows.every((r) => r.pinned)).length} ${lead.label}` : ''}
        </span>
        <button type="button" onClick={() => setFilters({})} className="font-semibold text-link hover:underline">Clear all filters</button>
      </div>
    )}
    {/* While a row is being edited (a new one being added too): Save / Close
        for it here, always in view — the same as its own buttons at the far
        end of the row, so there is no scrolling across to reach them. */}
    {activeRow && (
      <div
        role="toolbar"
        aria-label="Row being edited"
        className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-action/40 bg-background/95 px-3 py-1.5 shadow-sm backdrop-blur"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-foreground">
          <Pencil size={12} className="shrink-0 text-action" />
          <span className="min-w-0 truncate">Editing <span className="font-semibold">{editLabel}</span></span>
          <span className="hidden shrink-0 text-[11px] text-subtle sm:inline">· Enter saves · Esc closes</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={goToRow} title="Scroll to the row being edited" className="rounded-full px-2.5 py-1 text-[12px] font-medium text-link hover:underline">
            Go to row
          </button>
          <button type="button" onClick={cancel} title="Close without saving (Esc)" className="inline-flex items-center gap-1 rounded-full border border-divider px-3 py-1 text-[12px] font-medium text-muted hover:bg-card-hover hover:text-foreground">
            <X size={12} /> Close
          </button>
          <button type="button" onClick={save} title="Save this row (Enter)" className="inline-flex items-center gap-1 rounded-full bg-action px-3 py-1 text-[12px] font-semibold text-white hover:bg-action-hover">
            <Check size={12} /> Save
          </button>
        </span>
      </div>
    )}
    <div ref={tableRef} data-table-scroll className={`overflow-auto overscroll-contain rounded-lg border border-divider [scrollbar-gutter:stable] ${full ? 'min-h-0 flex-1' : `max-h-[72vh] ${menuOpen ? 'min-h-[32rem]' : ''}`}`}>
      <table className="table-fixed border-collapse text-left text-[12.5px]" style={{ width, minWidth: '100%' }}>
        <colgroup>
          {lead && <col style={{ width: `${parseFloat(lead.width || 12)}rem` }} />}
          <col style={{ width: `${idWidth}rem` }} />
          {columns.map((c) => <col key={c.key} style={{ width: `${parseFloat(c.width || 14)}rem` }} />)}
          <col style={{ width: '8rem' }} />
        </colgroup>
        <thead className="sticky top-0 z-10">
          <tr>
            {lead && (
              <th className={`${th} sticky left-0 z-20`}>
                {head(LEAD, lead.label, leadGroups.length, `${leadGroups.length} shown`, () => columnOptions(groups.filter((g) => !g.rows.every((r) => r.pinned)), leadOf))}
              </th>
            )}
            <th className={th} title={`${shownRows.length} rows shown`}>{idLabel} <span className="text-[10.5px] font-normal text-subtle">· {shownRows.length}</span></th>
            {columns.map((c) => {
              const filled = shownRows.filter((r) => textOf(r, c.key)).length;
              return (
                <th key={c.key} className={th} title={c.hint}>
                  {head(c.key, c.label, filled, `${filled} of the ${shownRows.length} rows shown have something here`, () => columnOptions(allRows, (r) => textOf(r, c.key)))}
                </th>
              );
            })}
            <th className={th}>{actionsLabel}</th>
          </tr>
        </thead>
        <tbody>
          {!shown.length && (
            <tr>
              <td colSpan={columns.length + (lead ? 3 : 2)} className="px-3 py-6 text-center text-[12.5px] text-subtle">
                {rows.length ? 'Nothing matches the column filters.' : empty}
              </td>
            </tr>
          )}
          {shown.map((g) => g.rows.map((row, i) => {
            const editing = active?.key === row.key;
            const ctx = { editing, values: editing ? active.values : row.values, set, focus: editing ? active.focus : null };
            const tone = editing ? 'bg-action-soft/30' : row.key === selectedKey ? 'bg-action-soft/20' : TONES[row.tone] || '';
            return (
              <tr key={row.key} data-row-editing={editing || undefined} onKeyDown={editing ? onRowKey : undefined} className={`${tone} ${i === 0 ? '[&>td]:border-t-2 [&>td]:border-t-divider-light' : ''}`}>
                {lead && i === 0 && (
                  <td rowSpan={g.rows.length} className="sticky left-0 z-[1] border border-divider bg-background px-2 py-1.5 align-top">
                    {g.lead}
                  </td>
                )}
                <td className={`border border-divider px-2 py-1.5 align-top text-subtle ${idMono ? 'select-all break-all font-mono text-[10.5px]' : 'text-[11.5px] tabular-nums'}`} title={row.idTitle}>{row.num}</td>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    onDoubleClick={onCellDoubleClick(row, c.key)}
                    title={row.onSave && !editing ? 'Double-click to edit' : undefined}
                    className="border border-divider px-2 py-1.5 align-top"
                  >
                    {row.render(c.key, { ...ctx, focus: ctx.focus === c.key })}
                  </td>
                ))}
                <td className="border border-divider px-1.5 py-1 align-top">
                  <div className="flex flex-wrap items-center gap-1">
                    {editing ? (
                      <>
                        <button type="button" onClick={save} title="Save (Enter)" className="inline-flex items-center gap-1 rounded-full bg-action px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-action-hover">
                          <Check size={12} /> Save
                        </button>
                        <IconBtn title="Cancel (Esc)" onClick={cancel}><X size={13} /></IconBtn>
                      </>
                    ) : (
                      <>
                        {row.onSave && (
                          <IconBtn title={row.editTitle || 'Edit'} onClick={() => start(row)}>
                            {row.tone === 'ghost' ? <Plus size={13} /> : <Pencil size={12} />}
                          </IconBtn>
                        )}
                        {row.onDelete && <IconBtn title={row.deleteTitle || 'Delete'} onClick={row.onDelete} danger><Trash2 size={12} /></IconBtn>}
                      </>
                    )}
                    {row.actions}
                  </div>
                </td>
              </tr>
            );
          }))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function IconBtn({ title, onClick, danger = false, children }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`rounded-md p-1.5 text-subtle ${danger ? 'hover:bg-neg/10 hover:text-neg' : 'hover:bg-card-hover hover:text-foreground'}`}
    >
      {children}
    </button>
  );
}

// ── cells ────────────────────────────────────────────────────────────────

const inputCls = 'w-full min-w-0 rounded-md border border-divider bg-background px-2 py-1 text-[12.5px] text-foreground placeholder:text-subtle focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';

export function CellInput({ value, onChange, placeholder, autoFocus = false, disabled = false, mono = false, label, title }) {
  return (
    <input
      autoFocus={autoFocus}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={label || placeholder}
      title={title}
      className={`${inputCls} ${mono ? 'font-mono text-[12px]' : ''}`}
    />
  );
}

// A text box that grows a little; `maxWords` caps it (a Description) and
// shows the count.
export function CellArea({ value, onChange, placeholder, autoFocus = false, maxWords = null, rows = 3, label }) {
  const words = maxWords ? wordCount(value) : 0;
  return (
    <div className="flex flex-col gap-0.5">
      <textarea
        autoFocus={autoFocus}
        value={value ?? ''}
        onChange={(e) => onChange(maxWords ? capWords(e.target.value, maxWords) : e.target.value)}
        placeholder={placeholder}
        rows={rows}
        aria-label={label || placeholder}
        className={`${inputCls} resize-y leading-relaxed`}
      />
      {maxWords && (
        <span className={`self-end text-[10.5px] tabular-nums ${words >= maxWords ? 'text-neg' : 'text-subtle'}`}>{words} / {maxWords} words · Ctrl+Enter saves</span>
      )}
    </div>
  );
}

// `options` = [[value, label], …]
export function CellSelect({ value, onChange, options, disabled = false, label }) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={label}
      className="rounded-md border border-divider bg-background px-1.5 py-1 text-[12px] text-foreground focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

// A small label inside a cell.
export function Tag({ children, tone = 'plain', title }) {
  const tones = {
    plain: 'border-divider-light bg-card text-muted',
    action: 'border-action/40 bg-action-soft text-action',
    link: 'border-link/30 bg-link/10 text-link',
    warn: 'border-neg/30 bg-neg/10 text-neg',
  };
  return (
    <span title={title} className={`inline-flex max-w-full items-center truncate rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${tones[tone] || tones.plain}`}>
      {children}
    </span>
  );
}

export const Muted = ({ children, title }) => <span title={title} className="text-[12px] italic text-subtle">{children}</span>;

// What's wrong with a formula, in words: names in [brackets] that aren't a
// header (or a built-in), a formula that names its own header, and one that
// can't be read at all (formula.js formulaReadProblem — text left over from
// an edit, a "(" not closed…; Save New Version refuses those too).
export function formulaProblems(formula, names = [], ownName = '') {
  if (!String(formula || '').trim()) return [];
  const known = new Set([...names, ...AGGREGATE_BUILTIN_NAMES].map(norm));
  const refs = [...new Set(refsIn(formula).map((r) => r.trim()))];
  const out = [];
  const unknown = refs.filter((r) => !known.has(norm(r)));
  if (unknown.length) out.push(`Not a header: ${unknown.map((r) => `[${r}]`).join(', ')}`);
  if (ownName && refs.some((r) => norm(r) === norm(ownName))) out.push('It uses itself — that never works out');
  const unreadable = formulaReadProblem(formula, readNames(names, ownName));
  if (unreadable) out.push(unreadable);
  return out;
}

// Every name a formula may use — the same list each time for the same
// headers (each row leaves out its own name), so formula.js builds its
// reader once for all of them instead of once per row.
const READ_NAMES = new Map();
function readNames(names, ownName) {
  const list = [...new Set([...names, ownName, ...AGGREGATE_BUILTIN_NAMES].filter(Boolean))].sort();
  const key = list.join('\u0000');
  if (!READ_NAMES.has(key)) {
    if (READ_NAMES.size >= 8) READ_NAMES.clear();
    READ_NAMES.set(key, list);
  }
  return READ_NAMES.get(key);
}

function Problems({ list }) {
  if (!list.length) return null;
  return (
    <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-snug text-neg">
      <AlertTriangle size={11} className="mt-px shrink-0" /> {list.join(' · ')}
    </span>
  );
}

// A formula and its note, as one piece of text (lib/profitLoss/formulaNote.js).
// Read-only: two paragraphs — the // note, then the formula (or, with no
// formula, `fallback` — what the header does instead). With no note of the
// admin's own, the formula's short line in words stands in for it, in grey
// (lib/profitLoss/formulaDescribe.js — `prefix` = the row's "Meesho_", left
// off the names): every formula always says what it does.
export function FormulaNoteText({ note = '', formula = '', fallback = null, names = [], ownName = '', prefix = '' }) {
  const auto = !String(note).trim() && String(formula).trim() ? describeFormula(formula, { prefix }) : '';
  return (
    <span className="flex flex-col gap-0.5">
      {String(note).trim() && <span className="whitespace-pre-wrap break-words font-mono text-[11.5px] italic text-action">{`// ${note}`}</span>}
      {auto && <span title="Written from the formula — double-click and add a // line to use your own" className="whitespace-pre-wrap break-words font-mono text-[11.5px] italic text-subtle">{`// ${auto}`}</span>}
      {String(formula).trim() ? <FormulaText formula={formula} names={names} ownName={ownName} /> : fallback}
    </span>
  );
}

// Editing it: one box — line 1 the // note, then the formula — with ⤢ for
// the formula builder. `noteOnly` = a header that has no formula (a Number
// reading its columns): just the note.
export function FormulaNoteCell({ value, onChange, autoFocus = false, names = [], listNames = names, dateNames = [], sections = null, ownName = '', title = 'Formula', noteOnly = false, prefix = '' }) {
  const [open, setOpen] = useState(false);
  const { note, formula } = splitFormulaText(value);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-start gap-1">
        <textarea
          autoFocus={autoFocus}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          rows={noteOnly ? 1 : 3}
          spellCheck={false}
          aria-label={title}
          placeholder={noteOnly ? '// What it shows and where from — a note for you' : '// What it works out, and how — a note for you\nCOUNT([Status], "Cancelled")'}
          className={`${inputCls} resize-y font-mono text-[12px] leading-relaxed`}
        />
        {!noteOnly && (
          <button type="button" onClick={() => setOpen(true)} title="Open the formula builder" aria-label="Open the formula builder" className="shrink-0 rounded-md border border-divider p-1 text-subtle hover:bg-card-hover hover:text-foreground">
            <Maximize2 size={12} />
          </button>
        )}
      </div>
      {!noteOnly && <Problems list={formulaProblems(formula, names, ownName)} />}
      <span className="text-[10px] text-subtle">{noteOnly ? 'A // note for you — it has no formula' : 'Line 1: // a note for you · then the formula'} · Ctrl+Enter saves</span>
      {!noteOnly && !note && formula && (
        <span className="font-mono text-[10.5px] italic text-subtle" title="Shown above the formula while it has no // note of yours">{`Auto: // ${describeFormula(formula, { prefix })}`}</span>
      )}
      {open && (
        <FormulaPopup
          title={title}
          value={formula}
          names={names}
          listNames={listNames}
          dateNames={dateNames}
          sections={sections}
          onClose={() => setOpen(false)}
          onDone={(text) => { onChange(joinFormulaText(note, text)); setOpen(false); }}
        />
      )}
    </div>
  );
}

// A formula, read-only: monospace, with what's wrong with it.
export function FormulaText({ formula, names = [], ownName = '' }) {
  return (
    <span className="flex flex-col">
      <code className="whitespace-pre-wrap break-words font-mono text-[12px] text-foreground">{formula}</code>
      <Problems list={formulaProblems(formula, names, ownName)} />
    </span>
  );
}

// A formula's input box, with ⤢ for the full formula builder (FormulaEditor
// — the header list, operators, SUM / COUNT…) in a popup. `names` = every
// name a [bracket] may use (all headers but its own), `listNames` = the
// builder's Header List (Our Headers), `dateNames` = the Date headers.
export function FormulaCell({ value, onChange, autoFocus = false, names = [], listNames = names, dateNames = [], sections = null, ownName = '', title = 'Formula', placeholder = 'e.g. COUNT([Status], "Cancelled")' }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1">
        <CellInput value={value} onChange={onChange} autoFocus={autoFocus} mono placeholder={placeholder} label={title} />
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Open the formula builder"
          aria-label="Open the formula builder"
          className="shrink-0 rounded-md border border-divider p-1 text-subtle hover:bg-card-hover hover:text-foreground"
        >
          <Maximize2 size={12} />
        </button>
      </div>
      <Problems list={formulaProblems(value, names, ownName)} />
      {open && (
        <FormulaPopup
          title={title}
          value={value || ''}
          names={names}
          listNames={listNames}
          dateNames={dateNames}
          sections={sections}
          onClose={() => setOpen(false)}
          onDone={(text) => { onChange(text); setOpen(false); }}
        />
      )}
    </div>
  );
}

// A popup kept out of the edited row's keys: Enter / Esc inside it never
// save or cancel the row (Esc closes the popup).
export function RowPopup({ title, onClose, footer, maxWidth = 'max-w-3xl', children }) {
  return (
    <div role="dialog" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
      <Modal open title={title} onClose={onClose} maxWidth={maxWidth} footer={footer}>
        {children}
      </Modal>
    </div>
  );
}

// A full page over everything (put on <body> — above the page, the sidebar
// and a Full Page section alike): a top bar with `title`, Cancel and the
// `doneLabel` button, then `children`. Its keys never reach the row being
// edited behind it (Enter there would save it); Esc closes it. The page
// behind doesn't scroll. Shared by the formula builder and the Graph Headers
// picker.
export function FullPagePopup({ title, note = null, onClose, onDone, doneLabel = 'Use this', doneDisabled = false, children }) {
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
      className="fixed inset-0 z-[80] flex flex-col bg-background"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-4 py-2.5 sm:px-6">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-bold text-foreground">{title}</h2>
          {note && <p className="truncate text-[11.5px] text-subtle">{note}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} title="Close without using it (Esc)" className="inline-flex items-center gap-1 rounded-full border border-divider px-4 py-1.5 text-[13px] font-medium text-muted hover:bg-card-hover">
            <X size={14} /> Cancel
          </button>
          <button type="button" onClick={onDone} disabled={doneDisabled} className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-50">
            <Check size={14} /> {doneLabel}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div className="space-y-3">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// The formula builder as a full page: every header it can name in columns
// with their ids (`sections` — lib/profitLoss/formulaPicks.js), then the
// operators and the formula.
function FormulaPopup({ title, value, names, listNames, dateNames, sections = null, onClose, onDone }) {
  const [text, setText] = useState(value);
  const previewScope = Object.fromEntries(names.map((n) => [n, 100]));
  return (
    <FullPagePopup title={title} onClose={onClose} onDone={() => onDone(text)} doneLabel="Use this formula">
      <FormulaEditor value={text} onChange={setText} refNames={names} listNames={listNames} sections={sections} tall previewScope={previewScope} dateNames={dateNames} />
      <p className="text-[11.5px] text-subtle">The row is saved with its own Save ✓ (or the Save bar above the table) — this only fills in the formula.</p>
    </FullPagePopup>
  );
}
