'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { AGGREGATE_BUILTIN_NAMES, FORMATS, HEADER_DESCRIPTION_MAX_WORDS, HEADER_TYPES, capWords, makeHeader } from '@/data/templateSchema';
import { fixedHeaderType, isFixedHeader } from '@/data/fixedHeaders';
import { headerNameProblem, isOurHeader, withHeaderUpdate } from '@/lib/profitLoss/headerUsage';
import { mappedColumnsByHeader } from '@/lib/profitLoss/marketplaceHeaders';
import { sortItems } from '@/lib/profitLoss/listSort';
import {
  canTakeMarketplaceHeaders, finalHeaderName, guessMarketplaceId, linkOf, linkSuggestions, linkedHeadersOf, prefixSplitter,
  marketplaceHeaderPatch, marketplaceHeaderProblem, withHeaderLinked, withMarketplaceHeaderAdded, withOurHeaderAdded,
} from '@/lib/profitLoss/marketplaceHeaderLinks';
import { Chip } from './HeaderGroupsRow';
import { matches } from './HeaderMappingTable';
import InlineTable, { CellArea, CellInput, CellSelect, FormulaCell, FormulaText, Muted, Tag } from './InlineTable';

// Header › New — every Our Header with its marketplace headers, in one
// table edited in place:
//
//   Our Headers | Id | Market Place | Final Header Name | Formula | Hover Description | Header Details | Edit / Delete / Save
//   Cancelled   | –  | All · common | Cancelled         |         | …                 | Number · int   |
//     (merged)  | 1  | Meesho       | Meesho_Cancelled  | COUNT…  | …                 |                |
//               | 2  | Amazon       | Amazon_Cancelled  | …
//
// The first row of each Our Header is the header itself (what every
// dashboard shows): rename it, its type / format, its formula (a Formula
// header), its Description. Below it, one row per marketplace (the Market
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

const TYPE_LABEL = { formula: 'Formula', number: 'Number', text: 'Text', alphanumeric: 'Alphanumeric', date: 'Date' };
const EMPTY_KEY = 'pl-template-header-new-empty'; // show marketplace rows not made yet
const COLUMNS = [
  { key: 'market', label: 'Market Place', width: 9 },
  { key: 'final', label: 'Final Header Name', width: 14, hint: 'A marketplace header is always named <Marketplace>_<Our Header> — it follows both' },
  { key: 'formula', label: 'Formula', width: 22 },
  { key: 'description', label: 'Hover Description', width: 18, hint: 'Shown on the dashboard when hovering the ⓘ beside the column' },
  { key: 'details', label: 'Header Details', width: 16, hint: 'Type, format, the sheet columns it reads, and your own notes' },
];
const BLANK = { name: '', type: 'number', format: 'money', formula: '', description: '', details: '' };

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

export default function HeaderMarketplaceTable({
  config, setConfig, marketplaces = [], shownMarketplaceIds = null, query = '', sort, groupFilter = null,
  groupTag = () => '', isHiddenOf = () => false, onDelete, activeId = null, full = false,
}) {
  const { addToast } = useToast();
  const headers = useMemo(() => config.headers || [], [config.headers]);
  const byId = useMemo(() => new Map(headers.map((h) => [h.id, h])), [headers]);
  const [adding, setAdding] = useState(false);
  const [linkAsk, setLinkAsk] = useState(null); // the Link & rename suggestions awaiting the confirm

  // Show the marketplace rows not made yet — remembered in this browser.
  const [showEmpty, setShowEmpty] = useState(true);
  useEffect(() => {
    try { if (window.localStorage.getItem(EMPTY_KEY) === 'off') setShowEmpty(false); } catch { /* keep the default */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  const toggleEmpty = () => setShowEmpty((on) => {
    try { window.localStorage.setItem(EMPTY_KEY, on ? 'off' : 'on'); } catch { /* ignore */ }
    return !on;
  });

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
  const formulaProps = (own) => ({
    names: [...allNames.filter((n) => n !== own), ...AGGREGATE_BUILTIN_NAMES],
    listNames: [...ourNames.filter((n) => n !== own), ...AGGREGATE_BUILTIN_NAMES],
    dateNames: dateNames.filter((n) => n !== own),
    ownName: own,
  });

  // An Our Header gets a group of its own unless it is a marketplace header,
  // or only ever mapped into another one (an old "&MS Cancelled" — listed
  // under the header it feeds).
  // A header named after a marketplace is a sub header by the rules — one
  // that couldn't be made one yet is listed above the table, not as an Our
  // Header here.
  const feedsAnother = useMemo(() => new Set(headers.flatMap((h) => (h.fromHeaders || []).filter((id) => id !== h.id))), [headers]);
  const draftMps = config.marketplaces;
  const bases = useMemo(() => {
    const split = prefixSplitter(draftMps || []);
    return sortItems(headers.filter((h) => !linkOf(h) && (!feedsAnother.has(h.id) || h.fromHeaders?.length) && (h.fromHeaders?.length || !split(h.name))), sort);
  }, [headers, feedsAnother, sort, draftMps]);
  const suggestions = useMemo(() => linkSuggestions(config), [config]);

  const mappedChips = (cols, lead = '') => (cols.length ? (
    <span className="flex flex-wrap items-center gap-1">
      {lead && <span className="text-[10.5px] text-subtle">{lead}</span>}
      {cols.slice(0, 3).map((c) => <Tag key={c.label} tone="link" title={c.label}>{c.name}</Tag>)}
      {cols.length > 3 && <span className="text-[10.5px] text-subtle" title={cols.slice(3).map((c) => c.label).join('\n')}>+{cols.length - 3}</span>}
    </span>
  ) : null);
  const notes = (text) => (String(text || '').trim() ? <p className="whitespace-pre-line break-words text-[12px] text-muted">{text}</p> : null);

  // ── the Our Header's own row ("All · common"), and the New header row ──
  const commonRender = (h, isNew = false) => function commonCell(col, { editing, values: v, set, focus }) {
    const typeOpts = isNew ? HEADER_TYPES : typeOptionsOf(h);
    const type = editing ? v.type : h.type;
    if (col === 'market') {
      // a new header: marketplaces first — each ticked one gets its sub header
      if (isNew && editing) {
        const ids = v.marketplaceIds || [];
        return (
          <span className="flex flex-col gap-1">
            <span className="text-[10.5px] text-subtle">Sub headers for:</span>
            <span className="flex flex-wrap gap-1">
              {mps.map((m) => {
                const on = ids.includes(m.id) && v.type !== 'formula';
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={v.type === 'formula'}
                    aria-pressed={on}
                    onClick={() => set({ marketplaceIds: on ? ids.filter((x) => x !== m.id) : [...ids, m.id] })}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium disabled:opacity-40 ${on ? 'border-action bg-action text-white' : 'border-divider-light bg-background text-foreground hover:bg-card-hover'}`}
                  >
                    {m.marketplaceName}
                  </button>
                );
              })}
            </span>
          </span>
        );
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
      if (type === 'formula') {
        return editing
          ? <FormulaCell value={v.formula} onChange={(formula) => set({ formula })} autoFocus={focus} title={`Formula — ${v.name || 'new header'}`} {...formulaProps(isNew ? v.name : h.name)} />
          : <FormulaText formula={h.formula} {...formulaProps(h.name)} />;
      }
      if (isNew) return <Muted>Pick Type: Formula (Header Details) to write one</Muted>;
      if (h.primitive) return <Muted>Worked out by the engine ({h.primitive})</Muted>;
      const made = linkedHeadersOf(headers, h.id).size;
      if (made) return <Muted>Takes the value of its marketplace header — rows below</Muted>;
      if (mappedSomewhere(h.id)) return <Muted>Read from its mapped sheet columns</Muted>;
      return <Muted>{editing ? 'Pick Type: Formula to write one' : '—'}</Muted>;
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
    const formula = String(v.formula || '').trim();
    if (type === 'formula' && !formula) return 'Write the formula, or pick another Type';
    const patch = {
      type,
      format: type === 'date' ? 'text' : v.format || 'money',
      description: capWords(String(v.description || '').trim()),
      details: String(v.details || '').trim(),
      ...(type === 'formula' ? { formula } : fixedHeaderType(h) ? { formula: '' } : {}),
      ...(h.reserved ? {} : { name }),
    };
    const renamed = !h.reserved && name !== h.name;
    const made = linkedHeadersOf(headers, h.id).size;
    setConfig((c) => withHeaderUpdate(c, h.id, patch));
    if (renamed) addToast(`Renamed to “${name}”${made ? ` · its ${made} marketplace header${made === 1 ? '' : 's'} renamed to match` : ''}`);
    return '';
  };

  // Marketplaces first, then the name: the Our Header and a sub header for
  // each ticked marketplace (withOurHeaderAdded — "MS_…" picks Meesho).
  const saveNew = (v) => {
    const name = String(v.name || '').trim();
    if (!name) return 'Give the header a name';
    const formula = String(v.formula || '').trim();
    if (v.type === 'formula' && !formula) return 'Write the formula, or pick another Type';
    const header = {
      ...makeHeader({ name, type: v.type, source: 'manual' }),
      format: v.type === 'date' ? 'text' : v.format || 'money',
      formula: v.type === 'formula' ? formula : '',
      description: capWords(String(v.description || '').trim()),
      details: String(v.details || '').trim(),
    };
    const ids = v.type === 'formula' ? [] : v.marketplaceIds || [];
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
            {isHiddenOf(header.id) && <Tag title={`Hidden on the dashboard — “${base.name}” shows its value`}>hidden</Tag>}
          </span>
        </span>
      );
    }
    if (col === 'formula') {
      if (editing) {
        return (
          <FormulaCell
            value={v.formula}
            onChange={(formula) => set({ formula })}
            autoFocus={focus}
            title={`Formula — ${own}`}
            placeholder={`How ${mp.marketplaceName} works out “${base.name}” — empty = read its sheet columns`}
            {...formulaProps(own)}
          />
        );
      }
      if (header?.type === 'formula') return <FormulaText formula={header.formula} {...formulaProps(own)} />;
      if (header) return <Muted>{TYPE_LABEL[header.type] || header.type} — read from its mapped sheet columns</Muted>;
      return <Muted>—</Muted>;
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
    // details — what it reads on this marketplace, and the notes
    const cols = header ? colsIn(mp.id, header.id) : [];
    const baseCols = colsIn(mp.id, base.id);
    const facts = (
      <span className="flex flex-col gap-1">
        {header && <span className="flex flex-wrap gap-1"><Tag>{TYPE_LABEL[header.type] || header.type}</Tag></span>}
        {mappedChips(cols, 'Reads')}
        {mappedChips(baseCols, `“${base.name}” reads`)}
      </span>
    );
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
        {!header && !baseCols.length && <Muted>—</Muted>}
      </span>
    );
  };

  const saveSub = ({ base, header, mp, expected }) => (v) => {
    if (header) {
      setConfig((c) => withHeaderUpdate(c, header.id, marketplaceHeaderPatch(header, base, v)));
      return '';
    }
    if (!['formula', 'description', 'details'].some((k) => String(v[k] || '').trim())) return ''; // nothing to make
    const problem = marketplaceHeaderProblem(config, base.id, mp.id);
    if (problem) return problem;
    setConfig((c) => withMarketplaceHeaderAdded(c, base.id, mp.id, v).config);
    addToast(`“${expected}” made — Hidden on the dashboard; “${base.name}” shows its value on ${mp.marketplaceName}`);
    return '';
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
  const formulaText = (h) => (h?.type === 'formula' ? h.formula || '' : '');
  const subDetails = (h, mpId) => {
    if (!h) return 'not made yet';
    const n = mpId ? colsIn(mpId, h.id).length : 0;
    return [TYPE_LABEL[h.type] || h.type, n ? `${n} column${n === 1 ? '' : 's'}` : 'no column', isHiddenOf(h.id) ? 'hidden' : ''].filter(Boolean).join(' · ');
  };
  const q = query.trim();
  const groups = [];
  if (adding) {
    groups.push({
      key: '__new__',
      lead: <Muted>New header</Muted>,
      rows: [{
        key: '__new__',
        num: '+',
        tone: 'new',
        pinned: true, // the column filters / sorts never move it
        values: { ...BLANK, marketplaceIds: mps.map((m) => m.id) }, // every marketplace ticked to start
        autoEdit: true,
        autoFocus: 'final',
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

    const rows = [{
      key: `${base.id}|common`,
      num: '–',
      idTitle: base.id,
      tone: 'common',
      values: { name: base.name, type: base.type, format: base.format || 'money', formula: base.formula || '', description: base.description || '', details: base.details || '' },
      texts: { market: 'All · common', final: base.name, formula: formulaText(base), description: base.description || '', details: [typeText(base), isHiddenOf(base.id) ? 'hidden' : ''].filter(Boolean).join(' · ') },
      autoFocus: 'final',
      render: commonRender(base),
      onSave: saveCommon(base),
      onDelete: base.reserved ? undefined : () => onDelete(base.id),
      deleteTitle: linked.size ? `Delete “${base.name}” and its marketplace headers` : `Delete “${base.name}”`,
    }];
    subs.forEach((s) => {
      const n = mps.indexOf(s.mp) + 1;
      rows.push({
        key: `${base.id}|${s.mp.id}`,
        num: n,
        idTitle: s.header?.id,
        tone: s.header ? undefined : 'ghost',
        values: { formula: s.header?.type === 'formula' ? s.header.formula || '' : '', description: s.header?.description || '', details: s.header?.details || '' },
        texts: { market: s.mp.marketplaceName, final: s.header?.name || s.expected, formula: formulaText(s.header), description: s.header?.description || '', details: subDetails(s.header, s.mp.id) },
        autoFocus: 'formula',
        render: subRender(s),
        onSave: saveSub(s),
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
      rows.push({
        key: `${base.id}|x|${h.id}`,
        num: '·',
        idTitle: h.id,
        tone: 'extra',
        values: { formula: h.type === 'formula' ? h.formula || '' : '', description: h.description || '', details: h.details || '' },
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

    const made = linked.size;
    groups.push({
      key: base.id,
      leadText: base.name,
      lead: (
        <span className="flex flex-col gap-1">
          <span className={`break-words font-semibold ${base.id === activeId ? 'text-action' : 'text-foreground'}`}>{base.name || 'Untitled'}</span>
          <span className="flex flex-wrap gap-1">
            {badgeOf(base) && <Tag>{badgeOf(base)}</Tag>}
            {groupTag(base.id) && <Tag title="Its category">{groupTag(base.id)}</Tag>}
          </span>
          {canTake && mps.length > 0 && <span className="text-[10.5px] text-subtle">{made} of {mps.length} marketplace{mps.length === 1 ? '' : 's'}</span>}
          {!canTake && made > 0 && <Tag tone="warn" title={`“${base.name}” is a Formula — it works itself out and doesn't take its marketplace headers' values. Make it a Number to use them.`}>not used</Tag>}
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
          {shownCount} Our Header{shownCount === 1 ? '' : 's'} · {shownMps.length} marketplace{shownMps.length === 1 ? '' : 's'} · click any cell to edit its row
        </span>
      </div>

      <InlineTable
        lead={{ label: 'Our Headers', width: 12 }}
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
