'use client';

import { useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { aggregateCalls, describeCall, evaluateFormulaTyped } from '@/lib/profitLoss/formula';
import { fmtTyped } from '@/lib/profitLoss/fmt';
import { namesSection } from '@/lib/profitLoss/formulaPicks';
import CountFilterPanel from './CountFilterPanel';

// Everything a formula can name, column by column (lib/profitLoss/
// formulaPicks.js — Our Headers, the marketplace's own headers and sheet
// columns, each with its id), with one search over all of them. A click puts
// it in at the cursor. `tall` = the full-page builder: the columns get most
// of the screen. Also the Graph Headers page: `picked` (a Set of item keys)
// marks the ones already chosen ✓ — a click there adds or takes one off —
// and `hint` says what a click does.
export function HeaderPicker({ sections, onPick, disabled = false, tall = false, picked = null, hint = 'click one to add it at the cursor' }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const shown = useMemo(() => sections.map((sec) => ({
    ...sec,
    items: s ? sec.items.filter((it) => [it.label, it.id, it.sub].some((t) => String(t || '').toLowerCase().includes(s))) : sec.items,
  })), [sections, s]);
  const total = shown.reduce((n, sec) => n + sec.items.length, 0);
  const cols = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' }[Math.min(4, sections.length)] || 'sm:grid-cols-2';
  return (
    <div className="rounded-xl border border-divider bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-divider px-3 py-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={disabled}
            placeholder="Search headers, ids (hdr_…, ms-12), sheet columns…"
            aria-label="Search what the formula can use"
            className="h-8 w-full rounded-full border border-divider bg-background pl-8 pr-8 text-[12.5px] focus:border-accent focus:outline-none"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-foreground">
              <X size={12} />
            </button>
          )}
        </div>
        <span className="text-[11.5px] text-subtle">{s ? `${total} found · ` : ''}{hint}</span>
      </div>
      <div className={`grid grid-cols-1 gap-px bg-divider ${cols}`}>
        {shown.map((sec) => (
          <div key={sec.key} className="flex min-w-0 flex-col bg-card">
            <p className="sticky top-0 border-b border-divider bg-card px-3 py-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted">
              {sec.title} <span className="font-normal normal-case tracking-normal text-subtle">· {sec.items.length}</span>
            </p>
            <ul className={`overflow-y-auto p-1 ${tall ? 'h-[40vh]' : 'max-h-56'}`}>
              {!sec.items.length && <li className="px-2 py-2 text-[11.5px] text-subtle">{s ? 'Nothing matches.' : 'None.'}</li>}
              {sec.items.map((it) => {
                const on = !!picked?.has(it.key);
                return (
                <li key={it.key}>
                  <button
                    type="button"
                    disabled={disabled || !it.insert}
                    onClick={() => onPick(it)}
                    title={it.hint}
                    aria-pressed={picked ? on : undefined}
                    className={`flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1 text-left disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent ${on ? 'bg-action-soft/60 hover:bg-action-soft' : 'hover:bg-card-hover'}`}
                  >
                    {picked && <Check size={13} className={`mt-0.5 shrink-0 ${on ? 'text-action' : 'text-transparent'}`} />}
                    {it.id && <code className="mt-px shrink-0 rounded bg-action-soft px-1 font-mono text-[10px] font-semibold text-action">{it.id}</code>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] text-foreground">{it.label}</span>
                      {it.sub && <span className="block truncate text-[10.5px] text-subtle">{it.sub}</span>}
                    </span>
                  </button>
                </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

// The token strip, in groups. [shown, inserted, hint]
const TOKENS = [
  ['+', '+', 'Add'], ['-', '-', 'Subtract'], ['×', '*', 'Multiply'], ['÷', '/', 'Divide'],
  ['^', '^', 'Power — [A] ^ 2 is A squared'], ['%', '%', 'Per cent — [MRP] * 18% is 18% of MRP'],
  ['(', '(', 'Open bracket'], [')', ')', 'Close bracket'], [',', ', ', 'Comma — between a function’s parts'],
];
const COMPARISONS = [
  ['>', ' > ', 'Greater than — 1 when true, 0 when not'], ['<', ' < ', 'Less than'],
  ['≥', ' >= ', 'Greater than or equal'], ['≤', ' <= ', 'Less than or equal'],
  ['=', ' = ', 'Equal'], ['≠', ' <> ', 'Not equal'],
];
// [label, text before the cursor, text after it, hint]
const FUNCTIONS = [
  ['IF', 'IF(', ', , 0)', 'IF(condition, then, else) — IF([Profit] > 0, [Profit], 0)'],
  ['Round', 'ROUND(', ', 2)', 'ROUND(x, places) — ROUND([Margin], 2)'],
  ['Abs', 'ABS(', ')', 'ABS(x) — the number without its minus sign'],
  ['Ceil', 'CEIL(', ')', 'CEIL(x) — rounds up to a whole number'],
  ['Floor', 'FLOOR(', ')', 'FLOOR(x) — rounds down to a whole number'],
  ['√', 'SQRT(', ')', 'SQRT(x) — square root'],
];
// Across the group's rows — each opens the builder (CountFilterPanel).
const AGGREGATES = [
  ['SUM', 'Sum', 'Add up a column across the group — every row, or only where a header has a value (SUMIF)'],
  ['AVG', 'Avg', 'Average of a column across the group — every row, or only where a header has a value'],
  ['MIN', 'Min', 'Smallest value of a column across the group'],
  ['MAX', 'Max', 'Largest value of a column across the group'],
  ['COUNT', 'Count', "Count a column's values across the group — all of them, or only where a header has a value"],
  ['VALUE', 'Value', 'Take a column’s value itself (text too) — every distinct value when they differ'],
];

// The formula builder from the Header design, stacked in three rows: every
// header it can name, column by column with their ids (HeaderPicker — a
// click drops one in at the cursor; `sections` from lib/profitLoss/
// formulaPicks.js, else `listNames` as one list), then the operator token
// strip, then the formula field + helper + live preview. Used by Header /
// Title Card (×2) / Graph Data. `refNames` are the names a [bracket] can
// point at; `previewScope` (optional) is a { name: number } map for the live
// result. `tall` = the full-page builder. Sum / Count open CountFilterPanel — the aggregate operators
// (lib/profitLoss/formula.js: SUM, COUNT, AVG, MIN, MAX, VALUE) that reduce a
// column across every row in the current group, over every row or only the
// rows where a header has the typed values — SUM([Settlement], [Status],
// "Delivered"). Every call in the formula is spelled out in words below it.
// Today drops in TODAY() — today's date. `dateNames` (optional) = the
// headers that are Dates, so the live result can show what date maths gives:
// one Date minus another, or TODAY() minus one, is a number of days.
// `listNames` (optional) narrows only what is listed — e.g. to Our Headers —
// while `refNames` stays the full set the live preview resolves.
export default function FormulaEditor({ value = '', onChange, refNames = [], listNames = refNames, sections = null, tall = false, previewScope, dateNames = [], placeholder = 'ed.abc&123*dss', disabled = false }) {
  const inputRef = useRef(null);
  const [pick, setPick] = useState(''); // the header last added from the list — Total and Sum / Count start from it
  const lists = useMemo(() => sections || namesSection(listNames), [sections, listNames]);
  const [panelFn, setPanelFn] = useState(null); // 'SUM' | 'COUNT' — which button opened the builder

  // `text` goes in at the cursor and `after` right behind it, the cursor
  // left between them — a function's "(" … ")" wraps a selection.
  const insert = (text, after = '') => {
    if (disabled) return;
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const picked = value.slice(start, end);
    const wrap = after && picked;
    const next = value.slice(0, start) + text + (wrap ? picked : '') + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + text.length + (wrap ? picked.length : 0);
      el.setSelectionRange(pos, pos);
    });
  };

  // Every SUM / COUNT / … call, in words. One with a condition can't be
  // previewed off the placeholder scope (no sample value ever equals
  // "Delivered"), nor can VALUE (it takes real text) — the words stand in.
  const calls = aggregateCalls(value);
  const noPreview = calls.some((c) => c.values.length || c.where || c.fn === 'VALUE');
  // The placeholder scope holds a number for every name; a Date header gets
  // a date instead (each one a day apart, a few days back) so date maths
  // previews as real days.
  const dateSet = new Set(dateNames);
  const today = new Date();
  const sampleDate = (i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - 5 + i).getTime();
  const typedScope = previewScope && dateNames.length
    ? { ...previewScope, ...Object.fromEntries(dateNames.map((n, i) => [n, sampleDate(i % 4)])) }
    : previewScope;
  const result = previewScope && !noPreview
    ? evaluateFormulaTyped(value, typedScope, refNames, null, { kindOf: (n) => (dateSet.has(n) ? 'date' : null) })
    : null;
  const preview = result ? (result.kind === 'date' || result.kind === 'days' ? fmtTyped(result.value, result.kind) : result.value) : null;
  const token = 'flex h-8 min-w-8 items-center justify-center rounded-full border border-divider-light bg-background px-2 text-[13px] text-muted hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className="space-y-2">
      <HeaderPicker
        sections={lists}
        disabled={disabled}
        tall={tall}
        onPick={(it) => {
          if (!it.insert) return;
          insert(it.insert);
          setPick(it.insert.replace(/^\[|\]$/g, ''));
        }}
      />

      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-divider bg-card px-3 py-2">
        {TOKENS.map(([label, text, hint]) => (
          <button key={label} type="button" title={hint} aria-label={hint} disabled={disabled} onClick={() => insert(text)} className={token}>
            {label}
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-divider-light" />
        {COMPARISONS.map(([label, text, hint]) => (
          <button key={label} type="button" title={hint} aria-label={hint} disabled={disabled} onClick={() => insert(text)} className={token}>
            {label}
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-divider-light" />
        {FUNCTIONS.map(([label, before, after, hint]) => (
          <button key={label} type="button" title={hint} disabled={disabled} onClick={() => insert(before, after)} className={token}>
            {label}
          </button>
        ))}
        <button type="button" disabled={disabled} onClick={() => insert('Text')} className={token}>
          Text
        </button>
        <button type="button" title="Today's date — TODAY() - [a Date header] is how many days ago" disabled={disabled} onClick={() => insert('TODAY()')} className={token}>
          Today
        </button>
        <button
          type="button"
          title="TOTAL([Header]) — that header's value on the table's TOTAL row. [Profit] / TOTAL([Profit]) * 100 is each row's share. Add a header from the list first and Total takes it; else it opens TOTAL([ ]) for you to fill."
          disabled={disabled}
          onClick={() => (pick ? insert(`TOTAL([${pick}])`) : insert('TOTAL([', '])'))}
          className={token}
        >
          Total
        </button>
        <span className="mx-0.5 h-5 w-px bg-divider-light" />
        {AGGREGATES.map(([fn, label, hint]) => (
          <button
            key={fn}
            type="button"
            title={hint}
            disabled={disabled}
            aria-expanded={panelFn === fn}
            onClick={() => setPanelFn((cur) => (cur === fn ? null : fn))}
            className={`${token} ${panelFn === fn ? 'border-accent text-foreground' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      {panelFn && !disabled && (
        <CountFilterPanel
          key={`${panelFn}:${pick}`}
          columns={listNames}
          initialColumn={pick}
          initialFn={panelFn}
          onInsert={(text) => { insert(text); setPanelFn(null); }}
          onClose={() => setPanelFn(null)}
        />
      )}

      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="h-11 w-full rounded-xl border border-divider bg-card px-3 text-[13px] text-foreground placeholder:text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      />

      <p className="text-[11.5px] leading-relaxed text-muted">
        Reference other columns by name in brackets. Supports <code>+ - * /</code>, <code>^</code> (or the word “power”), <code>%</code>,
        parentheses, comparisons <code>&gt; &lt; &gt;= &lt;= = &lt;&gt;</code> (1 when true, 0 when not),{' '}
        <code>IF(condition, then, else)</code>, <code>ROUND(x, 2)</code>, <code>ABS</code> / <code>CEIL</code> / <code>FLOOR</code> / <code>SQRT(x)</code>,
        and <code>SUM</code> / <code>COUNT</code> / <code>AVG</code> / <code>MIN</code> / <code>MAX</code> / <code>VALUE([..])</code> across the group —{' '}
        <code>COUNT([Status], &quot;Delivered&quot;)</code> counts only that value; <code>SUM([Settlement], [Status], &quot;Delivered&quot;)</code> adds Settlement only where Status is Delivered.
        Dates: one Date header minus another gives days, <code>TODAY() - [Order Date]</code> is days since, <code>[Order Date] + 7</code> is a date.{' '}
        <code>TOTAL([Profit])</code> is Profit&rsquo;s value on the table&rsquo;s TOTAL row — <code>[Profit] / TOTAL([Profit]) * 100</code> is each row&rsquo;s share
        (the preview uses the sample value; for a SUM / COUNT, give it a header of its own and TOTAL() that header).
        {calls.map((c, i) => (
          <span key={i} className="block font-medium text-foreground">
            {calls.length > 1 ? `${i + 1}. ` : ''}{describeCall(c)}
          </span>
        ))}
        {preview !== null && (
          <>
            {' '}·{' '}
            <span className="font-medium text-foreground">
              = {preview === '' ? '—' : String(preview)}
            </span>
          </>
        )}
      </p>
    </div>
  );
}
