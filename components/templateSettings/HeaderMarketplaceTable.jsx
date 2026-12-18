'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { AGGREGATE_BUILTIN_NAMES, FORMATS, HEADER_DESCRIPTION_MAX_WORDS, HEADER_TYPES, capWords, makeHeader } from '@/data/templateSchema';
import { fixedHeaderType, isFixedHeader } from '@/data/fixedHeaders';
import { headerNameProblem, isOurHeader, withHeaderUpdate } from '@/lib/profitLoss/headerUsage';
import { mappedColumnsByHeader } from '@/lib/profitLoss/marketplaceHeaders';
import { ourHeaderBases } from '@/lib/profitLoss/headerHierarchy';
import {
  canTakeMarketplaceHeaders, finalHeaderName, guessMarketplaceId, linkOf, linkSuggestions, linkedHeadersOf,
  marketplaceHeaderPatch, marketplaceHeaderProblem, withHeaderLinked, withMarketplaceHeaderAdded, withOurHeaderAdded,
} from '@/lib/profitLoss/marketplaceHeaderLinks';
import { Chip } from './HeaderGroupsRow';
import { matches } from './HeaderMappingTable';
import CombineToggle from './CombineToggle';
import { COMBINE_KEY, canCombine } from '@/lib/profitLoss/combineMode';
import InlineTable, { CellArea, CellInput, CellSelect, FormulaNoteCell, FormulaNoteText, Muted, Tag } from './InlineTable';
import { FORMULA_NOTE_MAX, joinFormulaText, splitFormulaText } from '@/lib/profitLoss/formulaNote';
import ReadsFromCell, { ReadsChips } from './ReadsFromCell';
import { columnIndex, withHeaderColumns } from '@/lib/profitLoss/headerColumns';
import { formulaPickSections } from '@/lib/profitLoss/formulaPicks';
import { parseFolded, shownGroupRows, toggledFold, withFolds } from '@/lib/profitLoss/foldedRows';
import { ShowSwitch } from './HeaderMappingTable';

// Header › New — every Our Header with its marketplace headers, in one
// table edited in place:
//
//   Our Headers | Id | Market Place | Final Header Name | Reads From · Formula | Hover Description | Header Details | Edit / Delete / Save
//   Cancelled   | –  | All · common | Cancelled         |         | …                 | Number · int   |
//     (merged)  | 1  | Meesho       | Meesho_Cancelled  | COUNT…  | …                 |                |
//               | 2  | Amazon       | Amazon_Cancelled  | …
//
// The Our Header itself (what every dashboard shows) is the merged cell —
// ✎ opens its Edit Header popup (name, type, format, formula, Description),
// 🗑 deletes it. Its own "All · common" row is hidden unless the "Common
// rows" chip is on — except a Formula / engine Our Header's, which has no
// marketplace rows to show instead. Beside it, one row per marketplace (the Market
// Places row's ticks): that marketplace's own header for it, always named
// "<Marketplace>_<Our Header>" — renaming the marketplace or the Our Header
// renames it too (lib/profitLoss/marketplaceHeaderLinks.js). Saving a row
// that isn't made yet makes it: linked, mapped into the Our Header, Hidden on
// the dashboard (the Our Header shows its value — the first marketplace
// header with one, so on Meesho's dashboard "Cancelled" is Meesho_Cancelled),
// in the category named like the marketplace if there is one. Its Hover
// Description is what "Cancelled"'s ⓘ says on that marketplace's dashboard.
// A header whose name says its marketplace and Our Header ("&MS Cancelled",
// "MS_Cancelled" = Meesho's "Cancelled") is linked, mapped and renamed by
// itself (marketplaceHeaderLinks.js nameMatches). Other headers mapped into
// an Our Header ("&MS Dispatch Cust Return %" → "Dispatch to Cust Return %")
// are listed under it until linked — "Link to…" per row, or "Link & rename"
// for every one whose marketplace it can tell. Search, Categories, Market
// Places and sort come from HeaderSection.
//
// Id = each header's own unique id (hdr_…) — an Our Header's and every sub
// header's ("not made yet" has none until it is saved). Reads From · Formula
// = the sheet columns it reads (ReadsFromCell — tick several; a
// marketplace's row offers only that marketplace's files and sheets, an Our
// Header's own row every marketplace's) and its formula, set together in the
// row; the formula builder's Header List offers the Our Headers and that
// marketplace's own sub headers only. With both, the formula is what counts.
//
// Every Our Header with marketplace rows has a Show / Hide button under its
// name: Hide folds those rows into one line ("4 rows hidden" + their names),
// Show opens them again. Show all / Hide all above the table do every Our
// Header at once. Only the view changes — nothing in the template — and
// it is remembered in this browser (lib/profitLoss/foldedRows.js).

const TYPE_LABEL = { formula: 'Formula', number: 'Number', text: 'Text', alphanumeric: 'Alphanumeric', date: 'Date' };
const EMPTY_KEY = 'pl-template-header-new-empty-v2'; // 'on' = show marketplace rows not made yet (hidden by default)
const COMMON_KEY = 'pl-template-header-new-common'; // show each Our Header's own "All · common" row
const FOLD_KEY = 'pl-template-header-new-folded'; // the Our Headers whose marketplace rows are folded away
const COLUMNS = [
  { key: 'market', label: 'Market Place', width: 9 },
  { key: 'final', label: 'Final Header Name', width: 14, hint: 'A marketplace header is always named <Marketplace>_<Our Header> — it follows both' },
  { key: 'formula', label: 'Reads From · Formula', width: 25, hint: 'The sheet columns it reads (this marketplace’s only) and / or its formula — with both, the formula is what counts' },
  { key: 'description', label: 'Hover Description', width: 18, hint: 'Shown on the dashboard when hovering the ⓘ beside the column' },
  { key: 'details', label: 'Header Details', width: 16, hint: 'Type, format, the sheet columns it reads, and your own notes' },
];
const BLANK = { name: '', type: 'number', format: 'money', formulaText: '', description: '', details: '' };
// A header's formula cell as text: "// its note" on top, then its formula.
const formulaTextOf = (h) => joinFormulaText(h?.formulaNote, h?.type === 'formula' ? h.formula : '');

// The types an Our Header may switch between here (null = locked).
function typeOptionsOf(h) {
  if (h.primitive) return null;
  const builtIn = fixedHeaderType(h);
  if (builtIn) return [builtIn, 'formula'];
  if (h.reserved) return null;
  return HEADER_TYPES;
}
const badgeOf = (h) => (isFixedHeader(h) ? 'fixed' : h.reserved ? 'required' : h.primitive ? 'engine' : '');
const short = (s, n = 60) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));

// A header's Show / Hide switch on the dashboard, with its word beside it —
// its own clicks never open the row for editing.
function HideSwitch({ hidden, onToggle, name }) {
  return (
    <span className="inline-flex w-fit items-center gap-1.5" onDoubleClick={(e) => e.stopPropagation()}>
      <ShowSwitch hidden={hidden} onToggle={onToggle} name={name} />
      <span className={`text-[11px] ${hidden ? 'text-subtle' : 'text-muted'}`}>{hidden ? 'Hidden' : 'Shown'}</span>
    </span>
  );
}

export default function HeaderMarketplaceTable({
  config, setConfig, marketplaces = [], shownMarketplaceIds = null, query = '', sort, groupFilter = null,
  groupTag = () => '', isHiddenOf = () => false, onDelete, onEdit = null, activeId = null, full = false,
  // Each Our Header row's Show / Hide switch (asked for on 2026-12-18) —
  // HeaderSection's toggleHidden; null = no switch.
  onToggleHidden = null,
}) {
  const { addToast } = useToast();
  const headers = useMemo(() => config.headers || [], [config.headers]);
  const byId = useMemo(() => new Map(headers.map((h) => [h.id, h])), [headers]);
  const [adding, setAdding] = useState(false);
  const [linkAsk, setLinkAsk] = useState(null); // the Link & rename suggestions awaiting the confirm

  // Show available marketplace rows before their sub headers are created.
  const [showEmpty, setShowEmpty] = useState(true);
  useEffect(() => {
    try { if (window.localStorage.getItem(EMPTY_KEY) === 'off') setShowEmpty(false); } catch { /* keep the default */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  // The row just made with "+ Marketplace" opens for editing (its formula,
  // the columns it reads) — until it is saved or cancelled.
  const [openKey, setOpenKey] = useState(null);
  const toggleEmpty = () => setShowEmpty((on) => {
    try { window.localStorage.setItem(EMPTY_KEY, on ? 'off' : 'on'); } catch { /* ignore */ }
    return !on;
  });
  // Each Our Header's own "All · common" row — hidden unless asked for
  // (remembered in this browser). The Our Header is edited from its merged
  // cell (✎ → the Edit Header popup, 🗑). A Formula / engine Our Header
  // keeps it: it has no marketplace rows, so it would show nothing else.
  const [showCommon, setShowCommon] = useState(false);
  useEffect(() => {
    try { if (window.localStorage.getItem(COMMON_KEY) === 'on') setShowCommon(true); } catch { /* keep the default */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  const toggleCommon = () => setShowCommon((on) => {
    try { window.localStorage.setItem(COMMON_KEY, on ? 'off' : 'on'); } catch { /* ignore */ }
    return !on;
  });
  // The Our Headers whose marketplace rows are folded away (their Show /
  // Hide button, Show all / Hide all) — all open by default, remembered in
  // this browser.
  const [folded, setFolded] = useState(() => new Set());
  useEffect(() => {
    try { setFolded(parseFolded(window.localStorage.getItem(FOLD_KEY))); } catch { /* keep the default */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  const changeFolds = (change) => setFolded((prev) => {
    const next = change(prev);
    if (next !== prev) {
      try { window.localStorage.setItem(FOLD_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
    }
    return next;
  });
  const toggleFold = (id) => changeFolds((prev) => toggledFold(prev, id));
  const setFolds = (ids, fold) => changeFolds((prev) => withFolds(prev, ids, fold));

  // Oldest marketplace first, as everywhere in the Header section.
  const mps = useMemo(() => [...marketplaces]
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))), [marketplaces]);
  const shownMps = shownMarketplaceIds ? mps.filter((m) => shownMarketplaceIds.includes(m.id)) : mps;
  const knownIds = useMemo(() => new Set(headers.map((h) => h.id)), [headers]);
  const mapped = useMemo(() => new Map(mps.map((t) => [t.id, mappedColumnsByHeader(t.config, knownIds)])), [mps, knownIds]);
  const colsIn = (mpId, headerId) => mapped.get(mpId)?.get(headerId) || [];
  const mappedSomewhere = (headerId) => mps.some((t) => colsIn(t.id, headerId).length);

  // Names a formula can use (its own header's left out), the formula
  // builder's Header List (Our Headers), and the Date headers.
  const allNames = headers.map((h) => h.name);
  const ourNames = headers.filter(isOurHeader).map((h) => h.name);
  const dateNames = headers.filter((h) => h.type === 'date').map((h) => h.name);
  // The Header List of a marketplace's row: the Our Headers and that
  // marketplace's own sub headers — never another marketplace's. An Our
  // Header's own row (mpId null): the Our Headers only.
  const listByMp = useMemo(() => {
    const ours = headers.filter(isOurHeader);
    const out = new Map([[null, ours.filter((h) => !linkOf(h)).map((h) => h.name)]]);
    for (const m of mps) out.set(m.id, ours.filter((h) => !linkOf(h) || linkOf(h).marketplaceId === m.id).map((h) => h.name));
    return out;
  }, [headers, mps]);
  // Every header's columns, worked out once per change (lib/profitLoss/headerColumns.js).
  const draftMarketplaces = config.marketplaces;
  const columnsIdx = useMemo(() => columnIndex({ headers, marketplaces: draftMarketplaces }), [headers, draftMarketplaces]);
  const formulaProps = (own, mpId = null) => ({
    names: [...allNames.filter((n) => n !== own), ...AGGREGATE_BUILTIN_NAMES],
    listNames: [...(listByMp.get(mpId) || ourNames).filter((n) => n !== own), ...AGGREGATE_BUILTIN_NAMES],
    dateNames: dateNames.filter((n) => n !== own),
    ownName: own,
    // The full-page builder's columns: Our Headers, and for a marketplace's
    // row that marketplace's own headers and sheet columns — with their ids
    // (lib/profitLoss/formulaPicks.js).
    sections: formulaPickSections(config, {
      marketplaceId: mpId,
      marketplaceName: mps.find((m) => m.id === mpId)?.marketplaceName || '',
      ownName: own,
      choices: mpId ? columnsIdx.choices([mpId]) : [],
    }),
  });
  const sameList = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);
  const bothNote = <span className="text-[10.5px] text-subtle">It has a formula — the formula is what counts; the columns count when it has none.</span>;

  // An Our Header gets a group of its own unless it is a marketplace header,
  // or only ever mapped into another one (an old "&MS Cancelled" — listed
  // under the header it feeds).
  // A header named after a marketplace is a sub header by the rules — one
  // that couldn't be made one yet is listed above the table, not as an Our
  // Header here. The Excel download lists the same (lib/profitLoss/headerHierarchy.js).
  const draftMps = config.marketplaces;
  const bases = useMemo(() => ourHeaderBases(headers, draftMps, sort), [headers, sort, draftMps]);
  const suggestions = useMemo(() => linkSuggestions(config), [config]);

  const notes = (text) => (String(text || '').trim() ? <p className="whitespace-pre-line break-words text-[12px] text-muted">{text}</p> : null);

  // ── the Our Header's own row ("All · common"), and the New header row ──
  const commonRender = (h, isNew = false) => function commonCell(col, { editing, values: v, set, focus }) {
    const typeOpts = isNew ? HEADER_TYPES : typeOptionsOf(h);
    const type = editing ? v.type : h.type;
    if (col === 'market') {
      if (isNew && editing && v.type !== 'formula') {
        return <span className="text-[11px] text-subtle">{mps.map((m) => m.marketplaceName).join(', ')}</span>;
      }
      return (
        <span className="flex flex-col gap-0.5">
          <Tag tone="action" title="The header itself — what every marketplace's dashboard shows">All · common</Tag>
        </span>
      );
    }
    if (col === 'final') {
      if (editing) {
        return (
          <CellInput
            value={v.name}
            onChange={(name) => set({ name })}
            autoFocus={focus}
            disabled={!isNew && !!h.reserved}
            placeholder="Our Header name"
            title={!isNew && h.reserved ? 'Built-in header — its name is locked' : 'A new name is written into every formula that used the old one'}
          />
        );
      }
      return <span className="break-words font-semibold text-foreground">{h.name || 'Untitled'}</span>;
    }
    if (col === 'formula') {
      // two lines — the // note, then the formula (or what it does instead);
      // editing, also the columns it reads in every marketplace
      const hasFormula = type === 'formula';
      if (editing) {
        return (
          <span className="flex flex-col gap-1">
            <FormulaNoteCell
              value={v.formulaText}
              onChange={(formulaText) => set({ formulaText })}
              autoFocus={focus}
              noteOnly={!hasFormula}
              title={`Formula — ${v.name || 'new header'}`}
              {...formulaProps(isNew ? v.name : h.name)}
            />
            {!isNew && !h.primitive && (
              <ReadsFromCell choices={columnsIdx.choices()} byKey={columnsIdx.byKey} value={v.columns || []} onChange={(columns) => set({ columns })} ownName={h.name} showMarketplace title="Reads from — every marketplace" />
            )}
            {hasFormula && (v.columns || []).length > 0 && bothNote}
          </span>
        );
      }
      const reads = columnsIdx.picksOf(h.id);
      const fallback = h.primitive ? <Muted>Worked out by the engine ({h.primitive})</Muted>
        : linkedHeadersOf(headers, h.id).size ? <Muted>Takes the value of its marketplace header — rows below</Muted>
          : reads.length ? <ReadsChips picks={reads} byKey={columnsIdx.byKey} showMarketplace /> : <Muted>—</Muted>;
      return <FormulaNoteText note={h.formulaNote} formula={hasFormula ? h.formula : ''} fallback={fallback} {...formulaProps(h.name)} />;
    }
    if (col === 'description') {
      if (editing) {
        return (
          <CellArea
            value={v.description}
            onChange={(description) => set({ description })}
            autoFocus={focus}
            maxWords={HEADER_DESCRIPTION_MAX_WORDS}
            placeholder="What this header shows — the ⓘ beside its column on every dashboard (a marketplace's own row can say it its way)"
          />
        );
      }
      return h.description ? <p className="whitespace-pre-line break-words text-[12px] text-foreground">{h.description}</p> : <Muted>—</Muted>;
    }
    // details
    if (editing) {
      return (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {typeOpts ? (
              <CellSelect value={v.type} onChange={(t) => set({ type: t, format: t === 'date' ? 'text' : v.type === 'date' ? (t === 'text' || t === 'alphanumeric' ? 'text' : 'money') : v.format })} options={typeOpts.map((t) => [t, TYPE_LABEL[t] || t])} label="Type" />
            ) : <Tag title="Locked">{TYPE_LABEL[h.type] || h.type}</Tag>}
            {v.type !== 'date' && <CellSelect value={v.format || 'money'} onChange={(format) => set({ format })} options={FORMATS.map((f) => [f, f])} label="Format" />}
          </div>
          <CellArea value={v.details} onChange={(details) => set({ details })} rows={2} placeholder="Your own notes (not shown on the dashboard)" />
        </div>
      );
    }
    return (
      <span className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-1">
          <Tag>{TYPE_LABEL[h.type] || h.type}</Tag>
          {h.type !== 'date' && h.format && <Tag>{h.format}</Tag>}
          {isHiddenOf(h.id) && <Tag title="Hidden on the dashboard">hidden</Tag>}
          {canCombine(h) && (
            <CombineToggle header={h} onChange={(mode) => setConfig((c) => withHeaderUpdate(c, h.id, { [COMBINE_KEY]: mode }))} />
          )}
        </span>
        {notes(h.details)}
      </span>
    );
  };

  const saveCommon = (h) => (v) => {
    const name = String(v.name || '').trim();
    if (!h.reserved) {
      const problem = headerNameProblem(config, h.id, name);
      if (problem) return problem;
    }
    const type = typeOptionsOf(h) ? v.type : h.type;
    const { note, formula } = splitFormulaText(v.formulaText);
    if (type === 'formula' && !formula) return 'Write the formula, or pick another Type';
    const patch = {
      type,
      format: type === 'date' ? 'text' : v.format || 'money',
      description: capWords(String(v.description || '').trim()),
      details: String(v.details || '').trim(),
      formulaNote: note.slice(0, FORMULA_NOTE_MAX),
      ...(type === 'formula' ? { formula } : fixedHeaderType(h) ? { formula: '' } : {}),
      ...(h.reserved ? {} : { name }),
    };
    const renamed = !h.reserved && name !== h.name;
    const made = linkedHeadersOf(headers, h.id).size;
    const columnsChanged = !h.primitive && !sameList(v.columns, columnsIdx.picksOf(h.id));
    setConfig((c) => {
      const next = withHeaderUpdate(c, h.id, patch);
      return columnsChanged ? withHeaderColumns(next, h.id, v.columns || []) : next;
    });
    if (renamed) addToast(`Renamed to “${name}”${made ? ` · its ${made} marketplace header${made === 1 ? '' : 's'} renamed to match` : ''}`);
    return '';
  };

  // Marketplaces first, then the name: the Our Header and a sub header for
  // each ticked marketplace (withOurHeaderAdded — "MS_…" picks Meesho).
  const saveNew = (v) => {
    const name = String(v.name || '').trim();
    if (!name) return 'Give the header a name';
    const { note, formula } = splitFormulaText(v.formulaText);
    if (v.type === 'formula' && !formula) return 'Write the formula, or pick another Type';
    const header = {
      ...makeHeader({ name, type: v.type, source: 'manual' }),
      format: v.type === 'date' ? 'text' : v.format || 'money',
      formula: v.type === 'formula' ? formula : '',
      formulaNote: note.slice(0, FORMULA_NOTE_MAX),
      description: capWords(String(v.description || '').trim()),
      details: String(v.details || '').trim(),
    };
    const ids = v.type === 'formula' ? [] : mps.map((m) => m.id);
    const made = withOurHeaderAdded(config, header, ids);
    if (made.problem) return made.problem;
    setConfig((c) => withOurHeaderAdded(c, header, ids).config);
    setAdding(false);
    addToast(`${made.existed ? `“${made.base.name}” gets` : `Header “${made.base.name}” added`}${made.subs.length ? `${made.existed ? '' : ' with'} ${made.subs.join(', ')} — fill in their rows` : ''}`);
    return '';
  };

  // ── a marketplace header row (made, not made yet, or an older mapped one) ──
  const subRender = ({ base, header, mp, expected }) => function marketplaceCell(col, { editing, values: v, set, focus }) {
    const own = header?.name || expected;
    if (col === 'market') return <span className="font-medium text-foreground">{mp.marketplaceName}</span>;
    if (col === 'final') {
      if (!header) {
        return (
          <span className="flex flex-col gap-0.5">
            <Muted title="Not made yet — fill in this row and Save to make it">{expected}</Muted>
            {!editing && <span className="text-[10.5px] text-subtle">not made yet</span>}
          </span>
        );
      }
      return (
        <span className="flex flex-col gap-0.5">
          <span className="break-words text-foreground" title="Named automatically — follows the marketplace and the Our Header">{header.name}</span>
          <span className="flex flex-wrap gap-1">
            {header.name !== expected && <Tag tone="warn" title={`Another header is already called “${expected}” — rename that one and this follows`}>name taken</Tag>}
            {!onToggleHidden && isHiddenOf(header.id) && <Tag title={`Hidden on the dashboard — “${base.name}” shows its value`}>hidden</Tag>}
          </span>
          {onToggleHidden && !editing && <HideSwitch hidden={isHiddenOf(header.id)} onToggle={() => onToggleHidden(header.id)} name={header.name} />}
        </span>
      );
    }
    if (col === 'formula') {
      // two lines — the // note, then the formula (or the columns it reads);
      // editing, also the columns it reads — this marketplace's files only
      // (every one's for a header not linked to one)
      const scope = mp.id ? [mp.id] : null;
      if (editing) {
        return (
          <span className="flex flex-col gap-1">
            <FormulaNoteCell
              value={v.formulaText}
              onChange={(formulaText) => set({ formulaText })}
              autoFocus={focus}
              title={`Formula — ${own}`}
              prefix={mp.id ? `${mp.marketplaceName}_` : ''}
              {...formulaProps(own, mp.id)}
            />
            <ReadsFromCell
              choices={columnsIdx.choices(scope)}
              byKey={columnsIdx.byKey}
              value={v.columns || []}
              onChange={(columns) => set({ columns })}
              ownName={own}
              showMarketplace={!scope}
              title={`Reads from — ${mp.id ? `${mp.marketplaceName}’s columns` : 'every marketplace'}`}
            />
            {splitFormulaText(v.formulaText).formula && (v.columns || []).length > 0 && bothNote}
          </span>
        );
      }
      const reads = header ? columnsIdx.picksOf(header.id, scope) : [];
      const fallback = reads.length ? <ReadsChips picks={reads} byKey={columnsIdx.byKey} showMarketplace={!scope} /> : <Muted>—</Muted>;
      return <FormulaNoteText note={header?.formulaNote} formula={header?.type === 'formula' ? header.formula : ''} fallback={fallback} prefix={mp.id ? `${mp.marketplaceName}_` : ''} {...formulaProps(own, mp.id)} />;
    }
    if (col === 'description') {
      if (editing) {
        return (
          <CellArea
            value={v.description}
            onChange={(description) => set({ description })}
            autoFocus={focus}
            maxWords={HEADER_DESCRIPTION_MAX_WORDS}
            placeholder={base.description ? `Empty = “${base.name}”'s: ${short(base.description)}` : `What “${base.name}” means on ${mp.marketplaceName}'s dashboard (its ⓘ)`}
          />
        );
      }
      if (header?.description) return <p className="whitespace-pre-line break-words text-[12px] text-foreground">{header.description}</p>;
      return base.description ? <Muted title={base.description}>Uses the common one</Muted> : <Muted>—</Muted>;
    }
    // details — its type and the notes (what it reads is in Reads From)
    const facts = header ? <span className="flex flex-wrap gap-1"><Tag>{TYPE_LABEL[header.type] || header.type}</Tag></span> : null;
    if (editing) {
      return (
        <div className="flex flex-col gap-1.5">
          {facts}
          <CellArea value={v.details} onChange={(details) => set({ details })} autoFocus={focus} rows={2} placeholder="Your own notes (not shown on the dashboard)" />
        </div>
      );
    }
    return (
      <span className="flex flex-col gap-1">
        {facts}
        {notes(header?.details)}
        {!header && <Muted>—</Muted>}
      </span>
    );
  };

  // …and the columns it reads (this marketplace's only — every one's for a
  // header not linked to a marketplace).
  const saveSub = ({ base, header, mp, expected }) => (rowValues) => {
    const scope = mp.id ? [mp.id] : null;
    const { note, formula } = splitFormulaText(rowValues.formulaText);
    const v = { ...rowValues, formula, formulaNote: note };
    const columns = v.columns || [];
    if (header) {
      const columnsChanged = !sameList(columns, columnsIdx.picksOf(header.id, scope));
      setConfig((c) => {
        const next = withHeaderUpdate(c, header.id, marketplaceHeaderPatch(header, base, v));
        return columnsChanged ? withHeaderColumns(next, header.id, columns, scope) : next;
      });
      return '';
    }
    if (!columns.length && !['formula', 'formulaNote', 'description', 'details'].some((k) => String(v[k] || '').trim())) return ''; // nothing to make
    const problem = marketplaceHeaderProblem(config, base.id, mp.id);
    if (problem) return problem;
    setConfig((c) => {
      const made = withMarketplaceHeaderAdded(c, base.id, mp.id, v);
      return made.header && columns.length ? withHeaderColumns(made.config, made.header.id, columns, scope) : made.config;
    });
    addToast(`“${expected}” made${columns.length ? `, reading ${columns.length} column${columns.length === 1 ? '' : 's'}` : ''} — Hidden on the dashboard; “${base.name}” shows its value on ${mp.marketplaceName}`);
    return '';
  };

  const addMarketplace = (base, mpId) => {
    const mp = mps.find((m) => m.id === mpId);
    const problem = marketplaceHeaderProblem(config, base.id, mpId);
    if (!mp || problem) { if (problem) addToast(problem, 'error'); return; }
    setConfig((c) => withMarketplaceHeaderAdded(c, base.id, mpId).config);
    setFolds([base.id], false); // the new row opens for editing — so it must be in view
    setOpenKey(`${base.id}|${mpId}`);
    addToast(`“${finalHeaderName(mp.marketplaceName, base.name)}” made — write its formula or pick the columns it reads, then Save`);
  };

  const linkTo = (h, base, mpId) => {
    const mp = mps.find((m) => m.id === mpId);
    if (!mp) return;
    setConfig((c) => withHeaderLinked(c, h.id, base.id, mpId));
    addToast(`“${h.name}” linked to ${mp.marketplaceName} — renamed to “${finalHeaderName(mp.marketplaceName, base.name)}”`);
  };

  // ── the groups ──
  // What each cell shows, in words — what the column filters and sorts read.
  const typeText = (h) => [TYPE_LABEL[h.type] || h.type, h.type !== 'date' ? h.format : ''].filter(Boolean).join(' · ');
  // a formula, else what it reads — "reads 2 columns" — else blank
  const formulaText = (h, scope = null) => {
    if (!h) return '';
    if (h.type === 'formula' && h.formula) return h.formula;
    const n = columnsIdx.picksOf(h.id, scope).length;
    return n ? `reads ${n} column${n === 1 ? '' : 's'}` : '';
  };
  const subDetails = (h, mpId) => {
    if (!h) return 'not made yet';
    const n = mpId ? colsIn(mpId, h.id).length : 0;
    return [TYPE_LABEL[h.type] || h.type, n ? `${n} column${n === 1 ? '' : 's'}` : 'no column', isHiddenOf(h.id) ? 'hidden' : ''].filter(Boolean).join(' · ');
  };
  const q = query.trim();
  const groups = [];
  const foldable = []; // the Our Headers on screen with marketplace rows — what Show all / Hide all do
  if (adding) {
    groups.push({
      key: '__new__',
      lead: <Muted>New header</Muted>,
      rows: [{
        key: '__new__',
        num: '+',
        tone: 'new',
        pinned: true, // the column filters / sorts never move it
        values: { ...BLANK },
        autoEdit: true,
        autoFocus: 'final',
        editLabel: 'New header', // the Save / Close bar above the table
        render: commonRender({ ...BLANK, id: '__new__' }, true),
        onSave: saveNew,
        onCancel: () => setAdding(false),
      }],
    });
  }
  for (const base of bases) {
    if (groupFilter && !groupFilter.has(base.id)) continue;
    const linked = linkedHeadersOf(headers, base.id);
    const canTake = canTakeMarketplaceHeaders(base);
    const extras = (base.fromHeaders || []).map((id) => byId.get(id)).filter((h) => h && h.id !== base.id && linkOf(h)?.headerId !== base.id);
    const subs = (canTake || linked.size ? shownMps : [])
      .map((mp) => ({ base, mp, header: linked.get(mp.id) || null, expected: finalHeaderName(mp.marketplaceName, base.name) }))
      .filter((s) => s.header || (canTake && showEmpty));
    if (q && ![base.name, ...subs.map((s) => s.header?.name || s.expected), ...extras.map((h) => h.name)].some((n) => matches(n, q))) continue;

    const own = !showCommon && subs.length > 0 ? [] : [{
      key: `${base.id}|common`,
      num: base.id, // its own unique id
      idTitle: `${base.name} — ${base.id}`,
      tone: 'common',
      values: { name: base.name, type: base.type, format: base.format || 'money', formulaText: formulaTextOf(base), description: base.description || '', details: base.details || '', columns: columnsIdx.picksOf(base.id) },
      texts: { market: 'All · common', final: base.name, formula: formulaText(base), description: base.description || '', details: [typeText(base), isHiddenOf(base.id) ? 'hidden' : ''].filter(Boolean).join(' · ') },
      autoFocus: 'final',
      render: commonRender(base),
      onSave: saveCommon(base),
      onDelete: base.reserved ? undefined : () => onDelete(base.id),
      deleteTitle: linked.size ? `Delete “${base.name}” and its marketplace headers` : `Delete “${base.name}”`,
    }];
    const market = []; // its marketplace rows — what its Show / Hide button folds
    subs.forEach((s) => {
      const n = mps.indexOf(s.mp) + 1;
      market.push({
        key: `${base.id}|${s.mp.id}`,
        num: s.header?.id || '—', // every sub header's own id; none until it is made
        idTitle: s.header ? `${s.header.name} — ${s.header.id} (${s.mp.marketplaceName}, #${n})` : 'Not made yet — it gets its id when saved',
        tone: s.header ? undefined : 'ghost',
        values: { formulaText: formulaTextOf(s.header), description: s.header?.description || '', details: s.header?.details || '', columns: s.header ? columnsIdx.picksOf(s.header.id, [s.mp.id]) : [] },
        texts: { market: s.mp.marketplaceName, final: s.header?.name || s.expected, formula: formulaText(s.header, [s.mp.id]), description: s.header?.description || '', details: subDetails(s.header, s.mp.id) },
        autoFocus: 'formula',
        render: subRender(s),
        autoEdit: openKey === `${base.id}|${s.mp.id}` && !!s.header,
        onSave: (v) => { const problem = saveSub(s)(v); if (!problem) setOpenKey(null); return problem; },
        onCancel: () => setOpenKey(null),
        onDelete: s.header ? () => onDelete(s.header.id) : undefined,
        editTitle: s.header ? 'Edit' : `Make “${s.expected}”`,
        deleteTitle: s.header ? `Delete “${s.header.name}”` : undefined,
      });
    });
    for (const h of extras) {
      const free = mps.filter((m) => !linked.has(m.id));
      const guess = guessMarketplaceId(config, h);
      const linkedElsewhere = !!linkOf(h);
      const fake = { id: null, marketplaceName: 'its marketplace' };
      const render = subRender({ base, header: h, mp: fake, expected: h.name });
      market.push({
        key: `${base.id}|x|${h.id}`,
        num: h.id,
        idTitle: `${h.name} — ${h.id} (not linked to a marketplace)`,
        tone: 'extra',
        values: { formulaText: formulaTextOf(h), description: h.description || '', details: h.details || '', columns: columnsIdx.picksOf(h.id) },
        texts: { market: 'Not linked', final: h.name, formula: formulaText(h), description: h.description || '', details: subDetails(h, null) },
        autoFocus: 'formula',
        render: (col, ctx) => {
          if (col === 'market') {
            if (linkedElsewhere) return <Muted>Feeds another header too</Muted>;
            if (!canTake) return <Muted title={`“${base.name}” works itself out — it doesn't take the values of the headers mapped into it`}>{base.type === 'formula' ? 'Our Header is a Formula' : 'Engine header'}</Muted>;
            return free.length ? (
              <CellSelect
                value=""
                onChange={(id) => id && linkTo(h, base, id)}
                options={[['', 'Link to…'], ...free.map((m) => [m.id, `${m.marketplaceName}${m.id === guess ? ' (suggested)' : ''}`])]}
                label={`Link ${h.name} to a marketplace`}
              />
            ) : <Muted>Every marketplace has one</Muted>;
          }
          if (col === 'final') {
            return (
              <span className="flex flex-col gap-0.5">
                <span className="break-words text-foreground">{h.name}</span>
                <Tag tone="link" title={`Mapped into “${base.name}”, not linked to a marketplace — link it and it is renamed <Marketplace>_${base.name}`}>not linked</Tag>
              </span>
            );
          }
          return render(col, ctx);
        },
        onSave: saveSub({ base, header: h, mp: fake, expected: h.name }),
        onDelete: () => onDelete(h.id),
        deleteTitle: `Delete “${h.name}”`,
      });
    }

    // Folded (its Hide button): one line in place of its marketplace rows —
    // how many, their names, and Show to open them again.
    const isFolded = market.length > 0 && folded.has(base.id);
    if (market.length) foldable.push(base.id);
    const hiddenNames = market.map((r) => r.texts.final).filter(Boolean);
    const rows = shownGroupRows({
      own,
      market,
      folded: isFolded,
      summary: {
        key: `${base.id}|folded`,
        num: '—',
        idTitle: `${market.length} marketplace row${market.length === 1 ? '' : 's'} hidden`,
        tone: 'ghost',
        texts: { market: 'Rows hidden', final: hiddenNames.join(', '), formula: '', description: '', details: '' },
        render: (col) => {
          if (col === 'market') {
            return (
              <button type="button" onClick={() => toggleFold(base.id)} title={`Show “${base.name}”'s marketplace rows`} className="inline-flex items-center gap-1 rounded-full border border-divider-light px-2 py-0.5 text-[11.5px] font-medium text-link hover:bg-card-hover">
                <ChevronRight size={12} /> Show {market.length} row{market.length === 1 ? '' : 's'}
              </button>
            );
          }
          if (col === 'final') return <Muted title={hiddenNames.join('\n')}>{hiddenNames.join(', ') || `${market.length} hidden`}</Muted>;
          return null;
        },
      },
    });

    if (!rows.length) {
      rows.push({
        key: `${base.id}|none`,
        num: '—',
        tone: 'ghost',
        texts: { market: 'none yet', final: '', formula: '', description: '', details: '' },
        render: (col) => (col === 'market' ? <Muted>No marketplace header yet</Muted> : col === 'final' ? <Muted>Pick one in “+ Marketplace”</Muted> : null),
      });
    }

    const made = linked.size;
    const addable = canTake ? mps.filter((m) => !linked.has(m.id)) : [];
    groups.push({
      key: base.id,
      leadText: base.name,
      lead: (
        <span className="flex flex-col gap-1">
          <span className="flex items-start gap-1">
            <span className={`min-w-0 flex-1 break-words font-semibold ${base.id === activeId ? 'text-action' : 'text-foreground'}`}>{base.name || 'Untitled'}</span>
            {/* the Our Header itself — its own row is hidden */}
            {onEdit && (
              <button type="button" onClick={() => onEdit(base.id)} title={`Edit “${base.name}” — name, type, format, formula, description`} aria-label={`Edit ${base.name}`} className="shrink-0 rounded p-1 text-subtle hover:bg-card-hover hover:text-foreground">
                <Pencil size={12} />
              </button>
            )}
            {!base.reserved && (
              <button type="button" onClick={() => onDelete(base.id)} title={linked.size ? `Delete “${base.name}” and its marketplace headers` : `Delete “${base.name}”`} aria-label={`Delete ${base.name}`} className="shrink-0 rounded p-1 text-subtle hover:bg-neg/10 hover:text-neg">
                <Trash2 size={12} />
              </button>
            )}
          </span>
          {market.length > 0 && (
            <button
              type="button"
              onClick={() => toggleFold(base.id)}
              aria-expanded={!isFolded}
              title={isFolded ? `Show “${base.name}”'s ${market.length} marketplace row${market.length === 1 ? '' : 's'}` : `Hide “${base.name}”'s ${market.length} marketplace row${market.length === 1 ? '' : 's'}`}
              className="inline-flex w-fit items-center gap-1 rounded-full border border-divider-light px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-card-hover"
            >
              {isFolded ? <ChevronRight size={12} /> : <ChevronDown size={12} />} {isFolded ? 'Show' : 'Hide'} {market.length} row{market.length === 1 ? '' : 's'}
            </button>
          )}
          {onToggleHidden && <HideSwitch hidden={isHiddenOf(base.id)} onToggle={() => onToggleHidden(base.id)} name={base.name} />}
          <span className="select-all break-all font-mono text-[10px] text-subtle" title="Its unique id">{base.id}</span>
          {addable.length > 0 && (
            <CellSelect
              value=""
              onChange={(id) => id && addMarketplace(base, id)}
              options={[['', '+ Marketplace'], ...addable.map((m) => [m.id, m.marketplaceName])]}
              label={`Make a marketplace header for ${base.name}`}
            />
          )}
          <span className="flex flex-wrap gap-1">
            {badgeOf(base) && <Tag>{badgeOf(base)}</Tag>}
            {groupTag(base.id) && <Tag title="Its category">{groupTag(base.id)}</Tag>}
          </span>
          {canTake && mps.length > 0 && <span className="text-[10.5px] text-subtle">{made} of {mps.length} marketplace{mps.length === 1 ? '' : 's'}</span>}
        </span>
      ),
      rows,
    });
  }

  const shownCount = groups.filter((g) => g.key !== '__new__').length;
  return (
    <div className={`flex flex-col gap-2 px-4 ${full ? 'min-h-0 flex-1' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAdding(true)}
          disabled={adding}
          className="inline-flex items-center gap-1.5 rounded-full bg-action px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
        >
          <Plus size={14} /> Add New Header
        </button>
        <Chip active={showEmpty} onClick={toggleEmpty}>Rows not made yet</Chip>
        <Chip active={showCommon} onClick={toggleCommon}>Common rows</Chip>
        {foldable.length > 0 && (
          <span className="inline-flex items-center gap-0.5 rounded-full border border-divider-light p-0.5" title="Open or fold the marketplace rows of every Our Header shown">
            <span className="pl-2.5 pr-1 text-[12.5px] font-semibold text-foreground">Marketplace rows</span>
            <button
              type="button"
              onClick={() => setFolds(foldable, false)}
              disabled={!foldable.some((id) => folded.has(id))}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40"
            >
              <ChevronDown size={13} /> Show all
            </button>
            <button
              type="button"
              onClick={() => setFolds(foldable, true)}
              disabled={foldable.every((id) => folded.has(id))}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40"
            >
              <ChevronRight size={13} /> Hide all
            </button>
          </span>
        )}
        {suggestions.length > 0 && (
          <button
            type="button"
            onClick={() => setLinkAsk(suggestions)}
            title="Headers mapped into an Our Header that aren't linked to a marketplace yet — link the ones whose marketplace is clear, and rename them <Marketplace>_<Our Header>"
            className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 px-3 py-1.5 text-[13px] font-medium text-accent hover:bg-accent/5"
          >
            <Sparkles size={14} /> Link &amp; rename {suggestions.length}
          </button>
        )}
        <span className="ml-auto text-[12px] text-subtle">
          {shownCount} Our Header{shownCount === 1 ? '' : 's'} · {shownMps.length} marketplace{shownMps.length === 1 ? '' : 's'} · double-click a cell to edit its row
        </span>
      </div>

      <InlineTable
        lead={{ label: 'Our Headers', width: 12 }}
        idWidth={8.5}
        idMono
        columns={COLUMNS}
        groups={groups}
        full={full}
        selectedKey={activeId ? `${activeId}|common` : null}
        empty={!headers.length ? 'No headers yet — press Add New Header.' : 'Nothing matches the search / filters.'}
      />

      <ConfirmDialog
        open={!!linkAsk}
        title={`Link & rename ${linkAsk?.length || 0} header${linkAsk?.length === 1 ? '' : 's'}?`}
        description={`${(linkAsk || []).slice(0, 8).map((s) => `“${s.header.name}” → “${s.to}”`).join(' · ')}${(linkAsk?.length || 0) > 8 ? ` · and ${linkAsk.length - 8} more` : ''}. Every formula that names them is updated. From then on they follow their marketplace's name and their Our Header's name. Save New Version keeps it.`}
        confirmLabel="Link & rename"
        onConfirm={() => {
          const list = linkAsk || [];
          setConfig((c) => list.reduce((acc, s) => withHeaderLinked(acc, s.header.id, s.base.id, s.marketplaceId), c));
          addToast(`${list.length} header${list.length === 1 ? '' : 's'} linked and renamed — Save New Version to keep it`);
          setLinkAsk(null);
        }}
        onCancel={() => setLinkAsk(null)}
      />
    </div>
  );
}
