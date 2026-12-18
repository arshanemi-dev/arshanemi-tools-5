'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check as CheckIcon, Link2, Lock, Pencil, Trash2, X } from 'lucide-react';
import ColumnFilterButton from '@/components/dashboard/ColumnFilterButton';
import { isColumnMapped, mappedColumnsByHeader, marketplaceColumns } from '@/lib/profitLoss/marketplaceHeaders';
import { DEFAULT_LIST_SORT, sortItems } from '@/lib/profitLoss/listSort';
import { isFixedHeader } from '@/data/fixedHeaders';
import { linkOf } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { canCombine } from '@/lib/profitLoss/combineMode';
import CombineToggle from './CombineToggle';
// The "Our Headers" column: Our Headers mapped into another Our Header
// (header.fromHeaders — on a sheet row its value is the first of them with
// one; on a dashboard row, its marketplace's own, or several added up /
// averaged by its Sum / Avg buttons; see
// resolveTemplate rowValueReader). Its ticks share `checked` with the
// marketplace columns, under this id in place of a marketplace's.
export const OURS_ID = '__ours__';

const OUR_COL = '__our__';
const norm = (s) => String(s ?? '').trim().toLowerCase();
// A marketplace column's tick key — the marketplace + the column's own key
// (its file, sheet and header — marketplaceHeaders.js marketplaceColumns).
export const colKey = (marketplaceId, columnKey) => JSON.stringify([marketplaceId, columnKey]);
// The search box: every word typed, in any order, anywhere in the text —
// spaces / _ / - / . aside ("order id" finds "Order_ID", "sub-order id").
const squash = (s) => norm(s).replace(/[\s_\-./()]+/g, '');
export const matches = (text, q) => {
  const words = norm(q).split(/[\s_\-./()]+/).filter(Boolean);
  if (!words.length) return true;
  const t = squash(text);
  return words.every((w) => t.includes(w));
};

function ColumnHead({ label, sub, filter, onFilter, getOptions, onOpenChange, sortDir, onSort }) {
  // `wide` — the filter's list in 3 columns, so long header lists show at a glance.
  return (
    <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
      <span className="min-w-0 truncate font-normal" title={label}>{label}</span>
      {sub && <span className="text-[10.5px] font-normal text-subtle">· {sub}</span>}
      <ColumnFilterButton label={label} filter={filter} getOptions={getOptions} onChange={onFilter} onOpenChange={onOpenChange} size={13} sortDir={sortDir} onSort={onSort} wide />
    </div>
  );
}

function RowBtn({ title, onClick, disabled, tone, children }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} className={`shrink-0 rounded p-1 disabled:opacity-30 ${tone}`}>
      {children}
    </button>
  );
}

// A header's Show / Hide switch — on = a column on the dashboard.
export function ShowSwitch({ hidden, onToggle, name }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!hidden}
      aria-label={`${hidden ? 'Show' : 'Hide'} ${name} on the dashboard`}
      title={hidden ? 'Hidden on the dashboard — click to show it' : 'Shown on the dashboard — click to hide it'}
      onClick={onToggle}
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${hidden ? 'bg-divider-light' : 'bg-action'}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow transition-transform ${hidden ? '' : 'translate-x-3'}`} />
    </button>
  );
}

function Check({ checked, onChange, label, disabled }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      className="h-4 w-4 shrink-0 accent-[var(--color-action)] disabled:opacity-30"
    />
  );
}

// The Header section's mapping table. Every header has its own checkbox:
// Our Header is single-select (it's also the header the editor below opens),
// every marketplace column is multi-select. The Mapped button (HeaderSection)
// merges the ticked marketplace headers into the ticked Our Header.
//
// Rows are always grouped "merged first": each mapped Our Header is one row
// with every marketplace's mapped headers as boxes to its right (× unmaps
// one). Below that, the Unmapped block lists — independently per column —
// the Our Headers with no mapping yet and each marketplace's headers not
// mapped to anything. A header on screen in the Mapped part (as a row or as
// a box) is never listed again under Unmapped. Every column has the same spreadsheet-style filter the
// dashboard tables have (the funnel — search + tick the headers to keep,
// several at once): the Our Header column offers every Our Header, a
// marketplace column every header of that marketplace's sheets. Our Headers
// within each block follow `ourSort` (Name / Created —
// lib/profitLoss/listSort.js); marketplace columns keep their sheet order.
// `ourQuery` (HeaderSection's search box) narrows the Our Header column by
// text on top of its filter.
//
// The same menu sorts: Our Header's "Sort A → Z / Z → A" is the section's own
// Name sort (`ourSort` — the menu and the sort picker above the table are
// one setting, `onOurSort`); a marketplace column's orders that column's
// headers — its Unmapped list, and the Mapped rows by the header mapped
// there (rows with nothing mapped in that column go last). One marketplace
// column at a time, and it steps aside when Our Header is sorted.
//
// `groupFilter` (a Set of header ids, or null) is the Our Groups row's pick
// (HeaderGroupsRow) — the Our Header column shows only that group's headers;
// `groupTag(id)` names the group of a header in one of the admin's own
// groups, shown beside it. `isHiddenOf(id)` / `onToggleHidden(id)` drive
// each Our Header's Show / Hide switch (left out while they're null — the
// groups not loaded yet). `onCombine(id, 'sum' | 'avg')` drives each main
// header's Sum / Avg buttons (lib/profitLoss/combineMode.js) — how it adds
// up its marketplaces; left out while null.
//
// `oursColumns` ([{ id, name, ids: Set }] — one per ticked group, or null
// before the groups load) splits the "Our Headers" column into one column
// per group: "Our Headers (General)", "Our Headers (Meesho)"… each listing,
// filtering, sorting and showing the mapped boxes of its own group only — in
// the Mapped part, a row's own header shows in its group's column too.
// Their ticks all share the OURS_ID key, so Mapped works the same.
// `shownMarketplaceIds` (null = all) — the Market Places row's ticks: only
// those marketplaces get a column (a header mapped in a hidden one still
// counts as mapped).
// `showMapped` / `showUnmapped` — the Show toggles: a hidden block gives its
// height to the other (the column heads and their filters always stay).
// `full` — the section is in Full Page: with both blocks on, each takes a
// share of the screen height instead of a fixed box.
export default function HeaderMappingTable({ headers, marketplaces, activeId, onSelect, checked, onToggleCheck, onUnmap, onRename, onDelete, busy = false, ourQuery, ourSort = DEFAULT_LIST_SORT, onOurSort = () => {}, groupFilter = null, oursColumns = null, shownMarketplaceIds = null, showMapped = true, showUnmapped = true, onViewMapped = null, full = false, groupTag = () => '', isHiddenOf = null, onToggleHidden = null, onCombine = null }) {
  const [colSort, setColSort] = useState(null); // { id, dir } — the marketplace column the table is sorted on
  const [oursSorts, setOursSorts] = useState({}); // { [ours column key]: 'asc' | 'desc' } — each Our Headers column's own list
  const [filters, setFilters] = useState({}); // { [column]: { values: [header name, ...] } | null }
  const [menuOpen, setMenuOpen] = useState(false); // a filter menu is open — the table makes room for it
  const setFilter = (col) => (f) => setFilters((prev) => ({ ...prev, [col]: f }));
  const allowed = (col) => (filters[col]?.values ? new Set(filters[col].values) : null);
  const filterCount = Object.values(filters).filter((f) => f?.values).length;
  // Two levels: each Our Header, then its sub headers right under it
  // ("Cancelled", ↳ Meesho_Cancelled, ↳ Flipkart_Cancelled) — each level in
  // the section's sort order (marketplaceHeaderLinks.js).
  const ordered = useMemo(() => {
    const sorted = sortItems(headers, ourSort);
    const ids = new Set(headers.map((h) => h.id));
    const subsOf = new Map();
    for (const h of sorted) {
      const l = linkOf(h);
      if (l && ids.has(l.headerId)) subsOf.set(l.headerId, [...(subsOf.get(l.headerId) || []), h]);
    }
    return sorted.flatMap((h) => (linkOf(h) && ids.has(linkOf(h).headerId) ? [] : [h, ...(subsOf.get(h.id) || [])]));
  }, [headers, ourSort]);
  const parentName = (h) => {
    const l = linkOf(h);
    return l ? headers.find((x) => x.id === l.headerId)?.name || '' : '';
  };

  const knownIds = useMemo(() => new Set(headers.map((h) => h.id)), [headers]);

  // Oldest marketplace first — the list itself is sorted by last update, which
  // would shuffle the columns every time a mapping saves.
  const allColumns = useMemo(() => [...(marketplaces || [])]
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((t) => {
      const mapped = mappedColumnsByHeader(t.config, knownIds);
      const all = marketplaceColumns(t.config); // File › Sheet › Header, every sheet's own
      return { id: t.id, name: t.marketplaceName || 'Marketplace', mapped, total: all.length, all: all.map((o) => o.label), unmapped: all.filter((o) => !isColumnMapped(t.config, o, knownIds)) };
    }), [marketplaces, knownIds]);
  const shownKey = shownMarketplaceIds ? shownMarketplaceIds.join('|') : null;
  const columns = useMemo(
    () => (shownKey == null ? allColumns : allColumns.filter((c) => shownKey.split('|').includes(c.id))),
    [allColumns, shownKey],
  );

  const fromOurs = (h) => (h.fromHeaders || []).map((id) => headers.find((x) => x.id === id)).filter(Boolean);
  // Mapped ANYWHERE — every marketplace and group, shown or not.
  const isMergedAnywhere = (h) => fromOurs(h).length > 0 || allColumns.some((c) => (c.mapped.get(h.id) || []).length);
  const ourAllowed = allowed(OUR_COL);
  // The search box looks in EVERY column: a Mapped row shows when its Our
  // Header, an Our Header merged into it, or any marketplace column mapped
  // to it matches; the Unmapped lists are each searched on their own.
  const rowMatches = (h) => !ourQuery || matches(h.name, ourQuery)
    || fromOurs(h).some((src) => matches(src.name, ourQuery))
    || columns.some((c) => (c.mapped.get(h.id) || []).some((s) => matches(s.label, ourQuery)));
  const inGroup = (h) => (!ourAllowed || ourAllowed.has(h.name)) && (!groupFilter || groupFilter.has(h.id));
  const ourShown = (h) => matches(h.name, ourQuery) && inGroup(h);
  const colAllowed = columns.map((c) => allowed(c.id));
  // The Our Headers columns — one per ticked group, or a single one for all.
  const oursCols = (oursColumns || [{ id: '', name: '', ids: null }]).map((oc) => ({
    ...oc,
    key: oc.id ? `${OURS_ID}:${oc.id}` : OURS_ID, // its filter / sort key
    label: oc.name ? `Our Headers (${oc.name})` : 'Our Headers',
    has: (h) => !oc.ids || oc.ids.has(h.id),
  }));
  // Mapped IN THIS VIEW — something in one of the columns on screen: an Our
  // Header of a ticked group merged into it, or a header of a shown Market
  // Place. With the Categories / Market Places narrowed, a header whose
  // mappings are all in hidden columns would be a row of blank cells — it
  // counts as Unmapped instead (tagged "mapped elsewhere"), back under Mapped
  // as soon as its columns are shown again.
  const isMerged = (h) => fromOurs(h).some((src) => oursCols.some((oc) => oc.has(src)))
    || columns.some((c) => (c.mapped.get(h.id) || []).length);
  // Our Headers shown as a box in a Mapped row right now — merged into
  // another Our Header (of a ticked category) in one of the columns on screen.
  const inMappedBox = new Set(headers
    .filter((r) => !groupFilter || groupFilter.has(r.id))
    .flatMap((r) => fromOurs(r).filter((src) => src.id !== r.id && oursCols.some((oc) => oc.has(src))).map((src) => src.id)));
  // In the Mapped part now — as a row or as a box. Such a header is never
  // listed again under Unmapped; it comes back there once it's unmapped (×)
  // or its columns are hidden.
  const inMapped = (h) => isMerged(h) || inMappedBox.has(h.id);
  const mappedElsewhere = (h) => !isMerged(h) && isMergedAnywhere(h);
  const elsewhereTitle = (h) => {
    const where = [
      ...allColumns.filter((c) => !columns.includes(c) && (c.mapped.get(h.id) || []).length).map((c) => c.name),
      ...(fromOurs(h).length ? ['a hidden category'] : []),
    ];
    return `Mapped in ${where.join(', ')} — not shown now. It moves back to Mapped when that column is shown.`;
  };
  // The Mapped / Unmapped counts above the table follow this view: the Our
  // Headers of the ticked Categories, Mapped by the columns on screen.
  const inGroupList = headers.filter((h) => !groupFilter || groupFilter.has(h.id));
  const viewMappedCount = inGroupList.filter(inMapped).length;
  const viewTotal = inGroupList.length;
  useEffect(() => {
    onViewMapped?.({ mapped: viewMappedCount, total: viewTotal });
  }, [onViewMapped, viewMappedCount, viewTotal]);
  const sortCol = colSort ? columns.find((c) => c.id === colSort.id) : null;
  const sign = colSort?.dir === 'desc' ? -1 : 1;
  const byText = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  const mappedIn = (h) => (sortCol.mapped.get(h.id) || [])[0]?.label;
  const mergedMatches = ordered.filter((h) => isMerged(h)
    && inGroup(h) && rowMatches(h)
    && oursCols.every((oc) => {
      const a = allowed(oc.key); // that column's filter (header names) — the row's own header counts in its group's column
      return !a || [h, ...fromOurs(h)].some((src) => oc.has(src) && a.has(src.name));
    })
    && columns.every((c, ci) => !colAllowed[ci] || (c.mapped.get(h.id) || []).some((s) => colAllowed[ci].has(s.label))));
  const mergedRows = sortCol
    ? [...mergedMatches].sort((a, b) => {
      const x = mappedIn(a);
      const y = mappedIn(b);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // nothing mapped here → last
      return sign * byText(x, y);
    })
    : mergedMatches;
  const ourUnmapped = ordered.filter((h) => !inMapped(h) && ourShown(h));
  const colUnmapped = columns.map((c, ci) => {
    const list = c.unmapped.filter((o) => (!colAllowed[ci] || colAllowed[ci].has(o.label)) && matches(o.label, ourQuery));
    return sortCol?.id === c.id ? [...list].sort((a, b) => sign * byText(a.label, b.label)) : list;
  });
  const ourSortDir = ourSort === 'name-asc' ? 'asc' : ourSort === 'name-desc' ? 'desc' : null;
  const sortOur = (dir) => { setColSort(null); onOurSort(dir ? `name-${dir}` : DEFAULT_LIST_SORT); };
  // Each Our Headers column's list to tick: the Our Headers of its group not
  // already in the Mapped part, narrowed by its own filter, in its own order.
  const oursLists = oursCols.map((oc) => {
    const a = allowed(oc.key);
    const dir = oursSorts[oc.key];
    const list = ordered.filter((h) => oc.has(h) && !inMapped(h) && (!a || a.has(h.name)) && matches(h.name, ourQuery));
    return dir ? [...list].sort((x, y) => (dir === 'desc' ? -1 : 1) * byText(x.name, y.name)) : list;
  });
  const anyUnmapped = ourUnmapped.length > 0 || oursLists.some((l) => l.length) || colUnmapped.some((l) => l.length) || columns.some((c) => !c.total);

  // "required" = must be mapped (Order Id / Transaction Id); "fixed" = the
  // other built-in headers (Account Name, the SKU Cost ones — data/fixedHeaders.js).
  const badge = (h) => (isFixedHeader(h) ? 'fixed' : h.reserved ? 'required' : h.source === 'default' ? 'default' : h.source === 'extracted' ? 'sheet' : '');

  // Per-row rename: Edit swaps the name for an input with Save ✓ / Cancel ×
  // (Enter / Escape too); Delete stays beside them. The required and the
  // fixed headers can't be renamed or deleted — they show a lock instead.
  const [editing, setEditing] = useState(null); // { id, text }
  const commitEdit = () => {
    const text = editing?.text.trim();
    if (!text) return;
    onRename(editing.id, text);
    setEditing(null);
  };

  const ourCell = (h, tint, inList = false) => {
    const selected = h.id === activeId;
    const isEditing = editing?.id === h.id;
    const Tag = inList ? 'div' : 'td';
    return (
      <Tag key={inList ? h.id : undefined} className={`${inList ? 'border-b border-divider last:border-b-0' : 'sticky left-0 z-[1] border border-divider'} px-2 py-1.5 ${selected ? 'bg-action-soft' : tint}`}>
        {isEditing ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={editing.text}
              onChange={(e) => setEditing({ id: h.id, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') setEditing(null); }}
              aria-label={`Rename ${h.name}`}
              className="min-w-0 flex-1 rounded-md border border-accent bg-background px-2 py-0.5 text-[12.5px] text-foreground focus:outline-none"
            />
            <RowBtn title="Save" onClick={commitEdit} disabled={!editing.text.trim()} tone="text-action hover:bg-action-soft"><CheckIcon size={13} /></RowBtn>
            <RowBtn title="Cancel" onClick={() => setEditing(null)} tone="text-subtle hover:bg-card-hover hover:text-foreground"><X size={13} /></RowBtn>
            <RowBtn title="Delete" onClick={() => { setEditing(null); onDelete(h.id); }} tone="text-neg hover:bg-neg/10"><Trash2 size={13} /></RowBtn>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
              <Check checked={selected} onChange={() => onSelect(selected ? null : h.id)} label={`Select ${h.name}`} />
              <span className={`min-w-0 truncate ${selected ? 'font-semibold text-foreground' : 'text-muted'} ${isHiddenOf?.(h.id) ? 'opacity-60' : ''}`} title={parentName(h) ? `${h.name} — a sub header of “${parentName(h)}”` : h.name}>
                {parentName(h) && <span className="mr-1 text-subtle">↳</span>}
                {h.name || 'Untitled'}
                {badge(h) && <span className="ml-1.5 text-[9.5px] font-medium uppercase tracking-wide text-subtle">{badge(h)}</span>}
                {groupTag(h.id) && (
                  <span title="Its group" className="ml-1.5 rounded-full bg-card px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wide text-muted">
                    {groupTag(h.id)}
                  </span>
                )}
                {isHiddenOf?.(h.id) && <span className="ml-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-subtle">hidden</span>}
                {inList && mappedElsewhere(h) && (
                  <span title={elsewhereTitle(h)} className="ml-1.5 rounded-full border border-divider-light px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wide text-link">
                    mapped elsewhere
                  </span>
                )}
              </span>
            </label>
            {onCombine && canCombine(h) && <CombineToggle header={h} onChange={(mode) => onCombine(h.id, mode)} />}
            {isHiddenOf && onToggleHidden && <ShowSwitch hidden={isHiddenOf(h.id)} onToggle={() => onToggleHidden(h.id)} name={h.name} />}
            {h.reserved ? (
              <span title={`${isFixedHeader(h) ? 'Built-in' : 'Required'} header — can’t be renamed or deleted`} className="shrink-0 p-1 text-subtle"><Lock size={12} /></span>
            ) : (
              <>
                {linkOf(h) ? (
                  // A marketplace header ("Meesho_Cancelled") is named automatically — marketplaceHeaderLinks.js
                  <span title="Named automatically — <Marketplace>_<Our Header>. Rename the marketplace or the Our Header and it follows." className="shrink-0 p-1 text-link"><Link2 size={12} /></span>
                ) : (
                  <RowBtn title="Edit" onClick={() => setEditing({ id: h.id, text: h.name })} tone="text-subtle hover:bg-card-hover hover:text-foreground"><Pencil size={12} /></RowBtn>
                )}
                <RowBtn title="Delete" onClick={() => onDelete(h.id)} tone="text-subtle hover:bg-neg/10 hover:text-neg"><Trash2 size={12} /></RowBtn>
              </>
            )}
          </div>
        )}
      </Tag>
    );
  };
  // A Mapped row's "Our Headers (<group>)" cell: the row's own header when
  // it is in that group (so every mapped header shows in its category's
  // column — it's no longer listed under Unmapped), then that group's Our
  // Headers mapped into it, × to unmap. A click on a name ticks that header
  // — for the toolbar's Edit / Delete / Assign headers.
  const oursMappedCell = (h, oc) => {
    const own = oc.has(h);
    const from = fromOurs(h).filter(oc.has);
    return (
      <td key={oc.key} className={`border border-divider px-1.5 py-1 align-top ${h.id === activeId ? 'bg-action-soft/40' : ''}`}>
        {own || from.length ? (
          <div className="flex flex-wrap gap-1">
            {own && (
              <span className={`inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[12px] font-medium text-foreground ${h.id === activeId ? 'border-action bg-action-soft font-semibold' : 'border-divider-light bg-card'}`}>
                <button
                  type="button"
                  onClick={() => onSelect(h.id === activeId ? null : h.id)}
                  title={`${h.name} — this row’s header${oc.name ? `, in “${oc.name}”` : ''}. ${h.id === activeId ? 'Ticked; click to untick' : 'Click to tick it'}`}
                  className="min-w-0 truncate text-left hover:underline"
                >
                  {h.name || 'Untitled'}
                </button>
              </span>
            )}
            {from.map((src) => (
              <span key={src.id} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[12px] text-foreground ${src.id === activeId ? 'border-action bg-action-soft font-semibold' : 'border-link/30 bg-link/10'}`}>
                <button
                  type="button"
                  onClick={() => onSelect(src.id === activeId ? null : src.id)}
                  title={src.id === activeId ? `${src.name} — ticked; click to untick` : `${src.name} — click to tick it (Edit / Delete in the toolbar)`}
                  className="min-w-0 truncate text-left hover:underline"
                >
                  {src.name}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onUnmap(OURS_ID, h.id, src.id)}
                  aria-label={`Unmap ${src.name} from ${h.name}`}
                  className="shrink-0 rounded p-0.5 text-subtle hover:bg-neg/10 hover:text-neg disabled:opacity-40"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[12px] text-subtle">—</span>
        )}
      </td>
    );
  };
  // One line of the Our Headers column's list: an Our Header to tick.
  const oursPickItem = (o) => {
    const key = colKey(OURS_ID, o.id);
    const on = checked.has(key);
    return (
      <div key={o.id} className={`border-b border-divider px-2 py-1.5 last:border-b-0 ${on ? 'bg-action-soft/60' : ''}`}>
        <label className="flex min-w-0 cursor-pointer items-center gap-2" title={o.name}>
          <Check checked={on} onChange={() => onToggleCheck(key)} label={`Select ${o.name} (Our Headers)`} />
          <span className={`min-w-0 truncate ${on ? 'text-foreground' : 'text-muted'}`}>{o.name || 'Untitled'}</span>
        </label>
      </div>
    );
  };
  // One line of a marketplace column's list: one of its sheet headers to tick.
  const colPickItem = (c, o) => {
    const key = colKey(c.id, o.key);
    const on = checked.has(key);
    return (
      <div key={o.key} className={`border-b border-divider px-2 py-1.5 last:border-b-0 ${on ? 'bg-action-soft/60' : ''}`}>
        <label className="flex min-w-0 cursor-pointer items-center gap-2" title={o.label}>
          <Check checked={on} onChange={() => onToggleCheck(key)} label={`Select ${o.label} (${c.name})`} />
          <span className="min-w-0">
            <span className="block truncate text-[10.5px] leading-tight text-subtle">{o.path}</span>
            <span className={`block truncate ${on ? 'text-foreground' : 'text-muted'}`}>{o.name}</span>
          </span>
        </label>
      </div>
    );
  };
  // What's ticked in one column, pinned above its own list — so a tick
  // stays in sight however far that list (or another) is scrolled. × unticks.
  const tickedBar = (items) => (items.length ? (
    <div className="flex min-w-0 flex-wrap items-center gap-1 overflow-hidden border-b border-divider bg-action-soft/40 px-1.5 py-1">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-action">Ticked · {items.length}</span>
      {items.map(({ key, label, title, onRemove }) => (
        <span key={key} className="inline-flex max-w-full items-center gap-0.5 rounded-md border border-action/40 bg-background px-1.5 py-px text-[11.5px] text-foreground">
          <span className="min-w-0 truncate" title={title || label}>{label}</span>
          <button type="button" onClick={onRemove} aria-label={`Untick ${title || label}`} className="shrink-0 rounded p-0.5 text-subtle hover:bg-neg/10 hover:text-neg">
            <X size={10} />
          </button>
        </span>
      ))}
    </div>
  ) : null);
  // A column's own scroll box in the Unmapped part — each list scrolls by
  // itself, never along with another one or with the Mapped rows above.
  const scrollList = (items, empty = null) => (
    <div className={`${!showMapped ? 'max-h-[calc(100vh-16rem)] min-h-[18rem]' : full ? 'max-h-[34vh]' : 'max-h-[18rem]'} overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable]`}>
      {items.length ? items : <p className="px-2 py-1.5 text-[11.5px] text-subtle">{empty}</p>}
    </div>
  );
  const span = 1 + oursCols.length + columns.length;
  const sectionRow = (label) => (
    <tr>
      <td colSpan={span} className="border border-divider bg-card px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-subtle">{label}</td>
    </tr>
  );

  // The ticks per column (only unmapped items can be ticked).
  const activeHeader = headers.find((h) => h.id === activeId) || null;
  const oursTicked = (oc) => headers.filter((h) => oc.has(h) && checked.has(colKey(OURS_ID, h.id)))
    .map((h) => ({ key: h.id, label: h.name, onRemove: () => onToggleCheck(colKey(OURS_ID, h.id)) }));
  const colTicked = (c) => c.unmapped.filter((o) => checked.has(colKey(c.id, o.key)))
    .map((o) => ({ key: o.key, label: o.name, title: o.label, onRemove: () => onToggleCheck(colKey(c.id, o.key)) }));

  // The Mapped table and the Unmapped lists are two tables with the same
  // fixed column widths, so they line up; they share only the sideways
  // scroll. Up and down, the Mapped rows scroll together in their own box,
  // and each Unmapped list scrolls by itself.
  const tableWidth = { width: `${18 + 14 * (oursCols.length + columns.length)}rem`, minWidth: '100%' };
  const colGroup = (
    <colgroup>
      <col style={{ width: '18rem' }} />
      {oursCols.map((oc) => <col key={oc.key} style={{ width: '14rem' }} />)}
      {columns.map((c) => <col key={c.id} style={{ width: '14rem' }} />)}
    </colgroup>
  );

  return (
    <>
      {filterCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider bg-action-soft px-4 py-1.5 text-xs text-foreground">
          <span>{filterCount} column filter{filterCount === 1 ? '' : 's'} on</span>
          <button type="button" onClick={() => setFilters({})} className="font-semibold text-link hover:underline">Clear all filters</button>
        </div>
      )}
      <div className="overflow-x-auto border-y border-divider">
        <div className="w-max min-w-full pb-2">
          {/* Mapped — its rows scroll together, under the column heads; taller
              while a filter menu is open, so the menu isn't cut off. */}
          <div data-table-scroll className={`${!showMapped ? '' : !showUnmapped ? 'max-h-[calc(100vh-14rem)] min-h-[22rem]' : full ? 'max-h-[38vh]' : 'max-h-[22rem]'} overflow-y-auto overscroll-contain [scrollbar-gutter:stable] ${menuOpen ? 'min-h-[32rem]' : ''}`}>
            <table className="table-fixed border-collapse text-left text-[13px] [&_td]:overflow-hidden" style={tableWidth}>
              {colGroup}
              <thead className="sticky top-0 z-10 bg-background text-muted">
                <tr>
                  <th className="border border-divider bg-background px-2 py-1.5">
                    <ColumnHead label="Our Headers Mapped By" sub={`${headers.length}`} filter={filters[OUR_COL]} onFilter={setFilter(OUR_COL)} getOptions={() => ordered.map((h) => ({ text: h.name }))} onOpenChange={setMenuOpen} sortDir={sortCol ? null : ourSortDir} onSort={sortOur} />
                  </th>
                  {oursCols.map((oc) => (
                    <th key={oc.key} className="border border-divider bg-background px-2 py-1.5" title={`${oc.label} mapped into another Our Header — tick them and one Our Header, then Mapped`}>
                      <ColumnHead
                        label={oc.label}
                        sub={`${oc.ids ? oc.ids.size : headers.length}`}
                        filter={filters[oc.key]}
                        onFilter={setFilter(oc.key)}
                        getOptions={() => ordered.filter(oc.has).map((h) => ({ text: h.name }))}
                        onOpenChange={setMenuOpen}
                        sortDir={oursSorts[oc.key] || null}
                        onSort={(dir) => setOursSorts((prev) => ({ ...prev, [oc.key]: dir || null }))}
                      />
                    </th>
                  ))}
                  {columns.map((c) => (
                    <th key={c.id} className="border border-divider bg-background px-2 py-1.5">
                      <ColumnHead label={c.name} sub={c.total ? `${c.unmapped.length} unmapped` : 'no headers'} filter={filters[c.id]} onFilter={setFilter(c.id)} getOptions={() => c.all.map((label) => ({ text: label }))} onOpenChange={setMenuOpen} sortDir={sortCol?.id === c.id ? colSort.dir : null} onSort={(dir) => setColSort(dir ? { id: c.id, dir } : null)} />
                    </th>
                  ))}
                </tr>
              </thead>
              {showMapped && <tbody>
                {sectionRow(`Mapped · ${mergedRows.length}`)}
                {mergedRows.map((h) => (
                  <tr key={h.id}>
                    {ourCell(h, 'bg-background')}
                    {oursCols.map((oc) => oursMappedCell(h, oc))}
                    {columns.map((c) => {
                      const cols = c.mapped.get(h.id) || [];
                      return (
                        <td key={c.id} className={`border border-divider px-1.5 py-1 align-top ${h.id === activeId ? 'bg-action-soft/40' : ''}`}>
                          {cols.length ? (
                            <div className="flex flex-wrap gap-1">
                              {cols.map((s) => (
                                <span key={s.label} className="inline-flex max-w-full items-center gap-1 rounded-md border border-action/40 bg-action-soft px-1.5 py-0.5 text-[12px] text-foreground">
                                  <span className="min-w-0 truncate" title={s.label}>
                                    <span className="text-[10.5px] text-subtle">{s.path} › </span>{s.name}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => onUnmap(c.id, h.id, s)}
                                    aria-label={`Unmap ${s.label} from ${h.name}`}
                                    className="shrink-0 rounded p-0.5 text-subtle hover:bg-neg/10 hover:text-neg disabled:opacity-40"
                                  >
                                    <X size={11} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[12px] text-subtle">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {!mergedRows.length && (
                  <tr>
                    <td colSpan={span} className="px-3 py-3 text-center text-[12px] text-subtle">
                      {!headers.length ? 'No headers yet — press Add to create one.'
                        : groupFilter && !groupFilter.size ? 'No headers in the ticked groups — tick a group above, or Assign headers to one.'
                          : 'Nothing mapped yet (or nothing matches the filters).'}
                    </td>
                  </tr>
                )}
              </tbody>}
            </table>
          </div>

          {/* Unmapped — every column its own list, each scrolling by itself,
              with what's ticked in it pinned on top. */}
          {showUnmapped && anyUnmapped && (
            <table className="table-fixed border-collapse text-left text-[13px] [&_td]:overflow-hidden" style={tableWidth}>
              {colGroup}
              <tbody>
                {sectionRow('Unmapped')}
                <tr>
                  <td className="border border-divider bg-background p-0 align-top">
                    {/* The ticked Our Header is pinned here only while it's an
                        Unmapped one — a Mapped one is already marked up in the
                        Mapped part (its row, or its box), never listed twice. */}
                    {tickedBar(activeHeader && !inMapped(activeHeader) ? [{ key: activeHeader.id, label: activeHeader.name, onRemove: () => onSelect(null) }] : [])}
                    {scrollList(ourUnmapped.map((h) => ourCell(h, 'bg-background', true)), 'Every Our Header is mapped.')}
                  </td>
                  {oursCols.map((oc, oi) => (
                    <td key={oc.key} className="border border-divider p-0 align-top">
                      {tickedBar(oursTicked(oc))}
                      {scrollList(oursLists[oi].map(oursPickItem), oc.ids && !oc.ids.size ? 'No headers in this group yet.'
                        : !ordered.some((h) => oc.has(h) && !inMapped(h)) ? 'Every header here is mapped.' : 'Nothing matches the filter.')}
                    </td>
                  ))}
                  {columns.map((c, ci) => (
                    <td key={c.id} className="border border-divider p-0 align-top">
                      {tickedBar(colTicked(c))}
                      {scrollList(colUnmapped[ci].map((o) => colPickItem(c, o)), !c.total ? 'No headers saved — Market Place › file › Save All Sheets' : 'All mapped.')}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
