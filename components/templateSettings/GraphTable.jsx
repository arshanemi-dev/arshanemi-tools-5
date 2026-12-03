'use client';

import { useState } from 'react';
import { Check, ListChecks, Plus } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { CHART_LABELS, CHART_TYPES, HEADER_DESCRIPTION_MAX_WORDS, TIME_UNITS, capWords, isDuplicateName, makeGraph } from '@/data/templateSchema';
import { headerPickerOptions } from '@/lib/profitLoss/headerUsage';
import { DEFAULT_LIST_SORT, matchesQuery, sortItems } from '@/lib/profitLoss/listSort';
import { itemUsages, withoutGraph } from '@/lib/profitLoss/sectionItems';
import HeaderPickerStrip from './HeaderPickerStrip';
import ListSearchSort from './ListSearchSort';
import InlineTable, { CellArea, CellInput, CellSelect, Muted, RowPopup, Tag } from './InlineTable';

// Graph › New — every graph in one table, edited in place:
//   Id | Graph Name | Graph Headers | Hover Description | Details | Edit / Delete / Save
// A graph has no formula of its own — it plots the headers picked (the
// Graph Headers popup is the Current view's ordered picker). The Hover
// Description is the ⓘ beside the graph's title on the dashboard
// (GraphStrip). Details = chart type, time bucket and the admin's notes.

const COLUMNS = [
  { key: 'name', label: 'Graph Name', width: 13 },
  { key: 'headers', label: 'Graph Headers', width: 24, hint: 'The headers it plots — one line / bar / slice each' },
  { key: 'description', label: 'Hover Description', width: 17, hint: 'Shown on the dashboard when hovering the ⓘ beside the graph title' },
  { key: 'details', label: 'Details', width: 15, hint: 'Chart type, time bucket and your own notes' },
];
const valuesOf = (g) => ({
  name: g.name || '',
  headerIds: g.headerIds || [],
  chartType: g.chartType || 'line',
  timeUnit: g.timeUnit || 'day',
  description: g.description || '',
  details: g.details || '',
});
const BLANK = valuesOf({});
const needed = (chartType) => (chartType === 'pie' ? 2 : 1);

function HeadersPopup({ options, value, onClose, onDone }) {
  const [ids, setIds] = useState(value);
  return (
    <RowPopup
      title="Graph Headers"
      onClose={onClose}
      maxWidth="max-w-xl"
      footer={(
        <div className="flex w-full justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full border border-divider px-4 py-1.5 text-[13px] font-medium text-muted hover:bg-card-hover">Cancel</button>
          <button type="button" onClick={() => onDone(ids)} className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover">
            <Check size={14} /> Use these
          </button>
        </div>
      )}
    >
      <HeaderPickerStrip label="Graph Header" options={options} selectedIds={ids} onChange={setIds} />
      <p className="text-[11.5px] text-subtle">Top = first. The row is saved with its own Save ✓.</p>
    </RowPopup>
  );
}

export default function GraphTable({ draft, activeId = null, onActiveId = () => {}, full = false }) {
  const { addToast } = useToast();
  const { config, setConfig, addItem, patchItem } = draft;
  const graphs = config.graphs || [];
  const headers = config.headers || [];
  const options = headerPickerOptions(headers);
  const nameOf = new Map(options.map((o) => [o.id, o.name]));
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(DEFAULT_LIST_SORT);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false); // the Graph Headers popup of the row being edited
  const [deleteId, setDeleteId] = useState(null);

  const chips = (ids, chartType) => (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap gap-1">
        {ids.map((id) => <Tag key={id} tone={nameOf.has(id) ? 'link' : 'warn'} title={nameOf.get(id) || 'A header that is gone'}>{nameOf.get(id) || 'missing'}</Tag>)}
        {!ids.length && <Muted>None picked</Muted>}
      </span>
      {ids.length < needed(chartType) && <span className="text-[11px] text-neg">{chartType === 'pie' ? 'A pie needs at least 2 headers.' : 'Pick at least 1 header.'}</span>}
    </span>
  );

  const render = (g) => function graphCell(col, { editing, values: v, set, focus }) {
    if (col === 'name') {
      if (editing) return <CellInput value={v.name} onChange={(name) => set({ name })} autoFocus={focus} placeholder="Graph name" />;
      return <span className="break-words font-semibold text-foreground">{g.name || 'Untitled'}</span>;
    }
    if (col === 'headers') {
      if (!editing) return chips(g.headerIds || [], g.chartType);
      return (
        <div className="flex flex-col gap-1.5">
          {chips(v.headerIds, v.chartType)}
          <button
            type="button"
            autoFocus={focus}
            onClick={() => setPicking(true)}
            className="inline-flex items-center gap-1 self-start rounded-full border border-dashed border-divider-light px-2.5 py-1 text-[12px] font-medium text-action hover:bg-action-soft"
          >
            <ListChecks size={12} /> Pick headers
          </button>
          {picking && (
            <HeadersPopup
              options={options}
              value={v.headerIds}
              onClose={() => setPicking(false)}
              onDone={(headerIds) => { set({ headerIds }); setPicking(false); }}
            />
          )}
        </div>
      );
    }
    if (col === 'description') {
      if (editing) return <CellArea value={v.description} onChange={(description) => set({ description })} autoFocus={focus} maxWords={HEADER_DESCRIPTION_MAX_WORDS} placeholder="What this graph shows — the ⓘ beside its title on the dashboard" />;
      return g.description ? <p className="whitespace-pre-line break-words text-[12px] text-foreground">{g.description}</p> : <Muted>—</Muted>;
    }
    // details
    if (editing) {
      return (
        <div className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-1">
            <CellSelect value={v.chartType} onChange={(chartType) => set({ chartType })} options={CHART_TYPES.map((t) => [t, CHART_LABELS[t]])} label="Chart type" />
            {v.chartType !== 'pie' && <CellSelect value={v.timeUnit} onChange={(timeUnit) => set({ timeUnit })} options={TIME_UNITS.map((u) => [u, `by ${u}`])} label="Time bucket" />}
          </span>
          <CellArea value={v.details} onChange={(details) => set({ details })} rows={2} placeholder="Your own notes (not shown on the dashboard)" />
        </div>
      );
    }
    return (
      <span className="flex flex-col gap-1 text-[11.5px] text-muted">
        <span>{CHART_LABELS[g.chartType] || g.chartType}{g.chartType !== 'pie' ? ` · by ${g.timeUnit || 'day'}` : ''}</span>
        {String(g.details || '').trim() && <span className="whitespace-pre-line break-words text-[12px]">{g.details}</span>}
      </span>
    );
  };

  const fieldsOf = (v) => ({
    name: String(v.name || '').trim(),
    headerIds: v.headerIds || [],
    chartType: v.chartType,
    ...(v.chartType !== 'pie' ? { timeUnit: v.timeUnit } : {}),
    description: capWords(String(v.description || '').trim()),
    details: String(v.details || '').trim(),
  });
  const problemOf = (id, name) => {
    if (!name) return 'Give the graph a name';
    if (isDuplicateName(graphs, id, name)) return `Another graph is already called “${name}”`;
    return '';
  };
  const save = (g) => (v) => {
    const fields = fieldsOf(v);
    const problem = problemOf(g.id, fields.name);
    if (problem) return problem;
    patchItem('graphs', g.id, fields);
    setPicking(false);
    return '';
  };
  const saveNew = (v) => {
    const fields = fieldsOf(v);
    const problem = problemOf(null, fields.name);
    if (problem) return problem;
    const item = { ...makeGraph(fields.name, fields.chartType), createdAt: new Date().toISOString(), ...fields };
    addItem('graphs', item);
    onActiveId(item.id);
    setAdding(false);
    setPicking(false);
    addToast(`Graph “${item.name}” added — pick it in a Tab to show it`);
    return '';
  };

  const listed = sortItems(graphs, sort).filter((g) => matchesQuery(g.name, query));
  // What each cell shows, in words — what the column filters and sorts read.
  const rows = listed.map((g, i) => ({
    key: g.id,
    num: i + 1,
    idTitle: g.id,
    values: valuesOf(g),
    texts: {
      name: g.name || '',
      headers: (g.headerIds || []).map((id) => nameOf.get(id) || 'missing').join(', '),
      description: g.description || '',
      details: `${CHART_LABELS[g.chartType] || g.chartType}${g.chartType !== 'pie' ? ` · by ${g.timeUnit || 'day'}` : ''}`,
    },
    autoFocus: 'headers',
    render: render(g),
    onSave: save(g),
    onCancel: () => setPicking(false),
    onDelete: () => setDeleteId(g.id),
  }));
  if (adding) {
    rows.unshift({
      key: '__new__', num: '+', tone: 'new', pinned: true, values: BLANK, autoEdit: true, autoFocus: 'name', editLabel: 'New graph',
      render: render({}), onSave: saveNew, onCancel: () => { setAdding(false); setPicking(false); },
    });
  }

  const target = graphs.find((g) => g.id === deleteId) || null;
  const usedIn = target ? itemUsages(config, 'graph', target.id) : [];

  return (
    <div className={`flex flex-col gap-2 ${full ? 'min-h-0 flex-1' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAdding(true)}
          disabled={adding}
          className="inline-flex items-center gap-1.5 rounded-full bg-action px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
        >
          <Plus size={14} /> Add New Graph
        </button>
        <ListSearchSort className="min-w-0 flex-1" query={query} onQuery={setQuery} sort={sort} onSort={setSort} placeholder="Search graphs…" shown={listed.length} total={graphs.length} />
        <span className="text-[12px] text-subtle">double-click a cell to edit its row</span>
      </div>
      <InlineTable
        columns={COLUMNS}
        groups={[{ key: 'all', rows }]}
        full={full}
        selectedKey={activeId}
        empty={graphs.length ? 'No graph matches.' : 'No graphs yet — press Add New Graph.'}
      />
      <ConfirmDialog
        open={!!target}
        title={`Delete graph “${target?.name || ''}”?`}
        description={usedIn.length ? `It's shown in ${usedIn.join(', ')} — it is taken off ${usedIn.length === 1 ? 'that tab' : 'those tabs'} too.` : 'It isn’t shown in any Tab or Overview Tab.'}
        onConfirm={() => {
          setConfig((c) => withoutGraph(c, target.id));
          if (target.id === activeId) onActiveId(null);
          addToast(`Graph “${target.name}” deleted`);
          setDeleteId(null);
        }}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
