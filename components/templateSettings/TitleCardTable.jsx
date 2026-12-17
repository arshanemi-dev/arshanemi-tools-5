'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { AGGREGATE_BUILTIN_NAMES, FORMATS, isHexColor, HEADER_DESCRIPTION_MAX_WORDS, capWords, isDuplicateName, makeTitleCard } from '@/data/templateSchema';
import { isOurHeader } from '@/lib/profitLoss/headerUsage';
import { allHeaderSections } from '@/lib/profitLoss/formulaPicks';
import { matchesQuery, sortItems } from '@/lib/profitLoss/listSort';
import { itemUsages, withoutTitleCard } from '@/lib/profitLoss/sectionItems';
import { cardTabTarget, linkableTabs } from '@/lib/profitLoss/titleCardLinks';
import { ColorPick } from './ColorField';
import InlineTable, { CellArea, CellInput, CellSelect, FormulaCell, FormulaNoteText, Muted, Tag } from './InlineTable';

// Title Card › New — every title card in one table, edited in place:
//   Id | Title Card Name | Formula · Main Value | Formula · Sub Value | Opens Tab | Hover Description | Details | Edit / Delete / Save
// Opens Tab: clicking the card on the dashboard opens that Tab / Overview Tab,
// the tab strip hidden under a bar with the card and Back (titleCardLinks.js).
// The Hover Description is the ⓘ beside the card's name on the dashboard
// (KpiCard). Details = each value's type + format, and the admin's own notes.
// Colours = the card's own Background and Text colour (asked for on
// 2026-12-17 — they were only in the Current view), '' = the theme's.

const VALUE_TYPES = [['formula', 'Formula'], ['number', 'Number'], ['text', 'Text']];
const TYPE_LABEL = Object.fromEntries(VALUE_TYPES);
const COLUMNS = [
  { key: 'name', label: 'Title Card Name', width: 12 },
  { key: 'main', label: 'Formula · Main Value', width: 19 },
  { key: 'sub', label: 'Formula · Sub Value', width: 16 },
  { key: 'opens', label: 'Opens Tab', width: 11, hint: 'Clicking the card on the dashboard opens this tab — the tab strip hides, with the card’s name, value and a Back button' },
  { key: 'description', label: 'Hover Description', width: 15, hint: 'Shown on the dashboard when hovering the ⓘ beside the card name' },
  { key: 'details', label: 'Details', width: 13, hint: 'Each value’s type and format, and your own notes' },
  { key: 'colors', label: 'Colours', width: 13, hint: 'The card’s own Background and Text colour on the dashboard — empty = the theme’s' },
];

const valuesOf = (c) => ({
  name: c.name || '',
  mainType: c.mainValue?.type || 'formula',
  main: c.mainValue?.formula || '',
  mainFormat: c.mainValue?.format || 'money',
  subType: c.subValue?.type || 'formula',
  sub: c.subValue?.formula || '',
  subFormat: c.subValue?.format || 'int',
  description: c.description || '',
  details: c.details || '',
  openTabId: c.openTabId || '',
  bgColor: isHexColor(c.bgColor) ? c.bgColor.toLowerCase() : '',
  textColor: isHexColor(c.textColor) ? c.textColor.toLowerCase() : '',
});
const BLANK = valuesOf({ name: '' });

export default function TitleCardTable({ draft, query = '', sort, activeId = null, onActiveId = () => {}, full = false }) {
  const { addToast } = useToast();
  const { config, setConfig, addItem, patchItem } = draft;
  const cards = config.titleCards || [];
  const headers = config.headers || [];
  const [adding, setAdding] = useState(false);
  const [deleteId, setDeleteId] = useState(null);

  // Formula names — as the Current view's editor offers them.
  const names = [...headers.map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];
  const listNames = [...headers.filter(isOurHeader).map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];
  const dateNames = headers.filter((h) => h.type === 'date').map((h) => h.name);
  // The full-page formula builder's columns: Our Headers, each marketplace's
  // own headers, the built-ins — with their ids (lib/profitLoss/formulaPicks.js).
  const sections = useMemo(() => allHeaderSections({ headers: config.headers, marketplaces: config.marketplaces }), [config.headers, config.marketplaces]);

  // What a card can open: none, or any Tab / Overview Tab.
  const tabOptions = [['', '— none —'], ...linkableTabs(config).map((t) => [t.id, `${t.name}${t.overview ? ' (Overview)' : ''}`])];

  const valueCell = (slot, card) => function valueCellOf({ editing, values: v, set, focus }) {
    const type = editing ? v[`${slot}Type`] : card[`${slot}Value`]?.type || 'formula';
    const text = editing ? v[slot] : card[`${slot}Value`]?.formula || '';
    const label = `${slot === 'main' ? 'Main' : 'Sub'} value — ${v.name || card.name || 'new title card'}`;
    if (editing) {
      return type === 'formula'
        ? <FormulaCell value={text} onChange={(f) => set({ [slot]: f })} autoFocus={focus} title={label} names={names} listNames={listNames} dateNames={dateNames} sections={sections} placeholder="e.g. SUM([Settlement])" />
        : <CellInput value={text} onChange={(f) => set({ [slot]: f })} autoFocus={focus} placeholder={type === 'number' ? 'e.g. 0' : 'text'} label={label} />;
    }
    if (!String(text).trim()) return <Muted>—</Muted>;
    return type === 'formula'
      ? <FormulaNoteText formula={text} names={names} /> // with its short line in words above it
      : <span className="flex flex-wrap items-center gap-1"><span className="text-foreground">{text}</span><Tag>{TYPE_LABEL[type] || type}</Tag></span>;
  };

  const render = (card) => function titleCardCell(col, ctx) {
    const { editing, values: v, set, focus } = ctx;
    if (col === 'name') {
      if (editing) return <CellInput value={v.name} onChange={(name) => set({ name })} autoFocus={focus} placeholder="Title card name" />;
      return (
        <span className="flex items-center gap-1.5">
          {(card.bgColor || card.textColor) && (
            <span title="Its own colours" className="h-3 w-3 shrink-0 rounded-full border border-divider-light" style={{ backgroundColor: card.bgColor || undefined, outline: card.textColor ? `2px solid ${card.textColor}` : undefined, outlineOffset: -2 }} />
          )}
          <span className="break-words font-semibold text-foreground">{card.name || 'Untitled'}</span>
        </span>
      );
    }
    if (col === 'main' || col === 'sub') return valueCell(col, card)(ctx);
    if (col === 'opens') {
      if (editing) return <CellSelect value={v.openTabId} onChange={(openTabId) => set({ openTabId })} options={tabOptions} label="Opens tab" />;
      const target = cardTabTarget(config, card);
      return target ? <span className="flex flex-wrap items-center gap-1"><span className="text-foreground">{target.name}</span><Tag>{target.overview ? 'Overview' : 'Tab'}</Tag></span> : <Muted>—</Muted>;
    }
    if (col === 'description') {
      if (editing) return <CellArea value={v.description} onChange={(description) => set({ description })} autoFocus={focus} maxWords={HEADER_DESCRIPTION_MAX_WORDS} placeholder="What this card shows — the ⓘ beside its name on the dashboard" />;
      return card.description ? <p className="whitespace-pre-line break-words text-[12px] text-foreground">{card.description}</p> : <Muted>—</Muted>;
    }
    if (col === 'colors') {
      if (editing) {
        const pick = (field, label, fallback) => (
          <span className="flex items-center gap-1.5">
            <span className="w-8 text-[11px] text-subtle">{label}</span>
            <ColorPick label={`${v.name || 'Title card'} ${label.toLowerCase()}`} value={v[field]} fallback={fallback} boxClassName="w-20" onChange={(c) => set({ [field]: c })} />
          </span>
        );
        return (
          <div className="flex flex-col gap-1.5">
            {pick('bgColor', 'Back', '#ffffff')}
            {pick('textColor', 'Text', '#111827')}
          </div>
        );
      }
      const bg = isHexColor(card.bgColor) ? card.bgColor : '';
      const text = isHexColor(card.textColor) ? card.textColor : '';
      if (!bg && !text) return <Muted>Default</Muted>;
      return (
        <span className="flex flex-col items-start gap-1">
          <span className="max-w-full truncate rounded-xl border border-divider bg-background px-2 py-0.5 text-[12px] font-medium text-foreground" style={{ backgroundColor: bg || undefined, color: text || undefined }}>{card.name || 'Untitled'}</span>
          <span className="font-mono text-[10.5px] text-subtle">{bg || 'default'} · {text || 'default'}</span>
        </span>
      );
    }
    // details
    if (editing) {
      const line = (slot, label) => (
        <span className="flex flex-wrap items-center gap-1">
          <span className="w-8 text-[11px] text-subtle">{label}</span>
          <CellSelect value={v[`${slot}Type`]} onChange={(t) => set({ [`${slot}Type`]: t })} options={VALUE_TYPES} label={`${label} type`} />
          <CellSelect value={v[`${slot}Format`]} onChange={(f) => set({ [`${slot}Format`]: f })} options={FORMATS.map((f) => [f, f])} label={`${label} format`} />
        </span>
      );
      return (
        <div className="flex flex-col gap-1.5">
          {line('main', 'Main')}
          {line('sub', 'Sub')}
          <CellArea value={v.details} onChange={(details) => set({ details })} rows={2} placeholder="Your own notes (not shown on the dashboard)" />
        </div>
      );
    }
    return (
      <span className="flex flex-col gap-1 text-[11.5px] text-muted">
        <span>Main: {TYPE_LABEL[card.mainValue?.type] || 'Formula'} · {card.mainValue?.format || 'money'}</span>
        <span>Sub: {TYPE_LABEL[card.subValue?.type] || 'Formula'} · {card.subValue?.format || 'int'}</span>
        {String(card.details || '').trim() && <span className="whitespace-pre-line break-words text-[12px]">{card.details}</span>}
      </span>
    );
  };

  const fieldsOf = (v, card = {}) => ({
    name: String(v.name || '').trim(),
    openTabId: v.openTabId || '',
    mainValue: { ...(card.mainValue || {}), type: v.mainType, formula: String(v.main || '').trim(), format: v.mainFormat },
    subValue: { ...(card.subValue || {}), type: v.subType, formula: String(v.sub || '').trim(), format: v.subFormat },
    description: capWords(String(v.description || '').trim()),
    details: String(v.details || '').trim(),
    bgColor: isHexColor(v.bgColor) ? v.bgColor : '',
    textColor: isHexColor(v.textColor) ? v.textColor : '',
  });
  const problemOf = (id, name) => {
    if (!name) return 'Give the title card a name';
    if (isDuplicateName(cards, id, name)) return `Another title card is already called “${name}”`;
    return '';
  };
  const save = (card) => (v) => {
    const fields = fieldsOf(v, card);
    const problem = problemOf(card.id, fields.name);
    if (problem) return problem;
    patchItem('titleCards', card.id, fields);
    return '';
  };
  const saveNew = (v) => {
    const fields = fieldsOf(v);
    const problem = problemOf(null, fields.name);
    if (problem) return problem;
    const base = makeTitleCard(fields.name);
    const item = { ...base, ...fieldsOf(v, base) };
    addItem('titleCards', item);
    onActiveId(item.id);
    setAdding(false);
    addToast(`Title card “${item.name}” added — pick it in a Tab to show it`);
    return '';
  };

  const listed = sortItems(cards, sort).filter((c) => matchesQuery(c.name, query));
  // What each cell shows, in words — what the column filters and sorts read.
  const valueText = (v) => `${TYPE_LABEL[v?.type] || 'Formula'} · ${v?.format || 'money'}`;
  const rows = listed.map((c, i) => ({
    key: c.id,
    num: i + 1,
    idTitle: c.id,
    values: valuesOf(c),
    texts: {
      name: c.name || '',
      main: c.mainValue?.formula || '',
      sub: c.subValue?.formula || '',
      opens: cardTabTarget(config, c)?.name || '',
      description: c.description || '',
      details: `Main ${valueText(c.mainValue)} · Sub ${valueText(c.subValue)}`,
      colors: [c.bgColor, c.textColor].filter(Boolean).join(' · ') || 'Default',
    },
    autoFocus: 'main',
    render: render(c),
    onSave: save(c),
    onDelete: () => setDeleteId(c.id),
  }));
  if (adding) {
    rows.unshift({
      key: '__new__', num: '+', tone: 'new', pinned: true, values: BLANK, autoEdit: true, autoFocus: 'name', editLabel: 'New title card',
      render: render({ name: '' }), onSave: saveNew, onCancel: () => setAdding(false),
    });
  }

  const target = cards.find((c) => c.id === deleteId) || null;
  const usedIn = target ? itemUsages(config, 'titleCard', target.id) : [];

  return (
    <div className={`flex flex-col gap-2 ${full ? 'min-h-0 flex-1' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAdding(true)}
          disabled={adding}
          className="inline-flex items-center gap-1.5 rounded-full bg-action px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
        >
          <Plus size={14} /> Add New Title Card
        </button>
        <span className="ml-auto text-[12px] text-subtle">{listed.length} of {cards.length} · double-click a cell to edit its row</span>
      </div>
      <InlineTable
        columns={COLUMNS}
        groups={[{ key: 'all', rows }]}
        full={full}
        selectedKey={activeId}
        empty={cards.length ? 'No title card matches.' : 'No title cards yet — press Add New Title Card.'}
      />
      <ConfirmDialog
        open={!!target}
        title={`Delete title card “${target?.name || ''}”?`}
        description={usedIn.length ? `It's shown in ${usedIn.join(', ')} — it is taken off ${usedIn.length === 1 ? 'that tab' : 'those tabs'} too.` : 'It isn’t shown in any Tab or Overview Tab.'}
        onConfirm={() => {
          setConfig((c) => withoutTitleCard(c, target.id));
          if (target.id === activeId) onActiveId(null);
          addToast(`Title card “${target.name}” deleted`);
          setDeleteId(null);
        }}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
