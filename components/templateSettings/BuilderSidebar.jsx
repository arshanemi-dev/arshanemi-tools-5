'use client';

import { useMemo, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, Globe, Loader2, Pencil, Plus, Search, Settings, Store, Table, Trash2, X,
} from 'lucide-react';
import {
  makeFileSlot, makeGraph, makeOverviewTab, makeTitleCard,
} from '@/data/templateSchema';
import SearchSelect from '@/components/dashboard/SearchSelect';

// One left rail for the whole builder. Two top-level areas:
//   - Global Settings — Header / Graph / Title Card / Tab / Overview Tab.
//     One shared definition every marketplace's dashboard renders
//     identically. No per-marketplace duplication anymore.
//   - Market Place — add / rename / delete / switch marketplaces; the active
//     one only shows its Files group (upload slots + column mapping against
//     the global headers).
// Each group is a collapsible accordion (one open at a time) with its own
// search box and inline rename / delete, plus an "add" on the group header.
// `version` is a read-only row. In Global Settings, every row / group the
// user clicks opens that section in the main column (onOpenSection) — only
// the one picked is shown, nothing opens on its own.
//
// The Settings toggle at the top puts every group in the active area into
// reorder mode: each row becomes a dropdown you can swap another item into
// (picking one swaps the two positions — a poor man's drag-and-drop). Tabs
// reorder by swapping their `order` field (that's what the live dashboard
// actually sorts by); every other group swaps its raw array position
// (cosmetic — those lists don't have an inherent order, tab/title-card/
// header/graph *display* order inside a Tab is its own reorderable strip via
// HeaderPickerStrip). While reorder mode is on, each group's "+Add" button
// turns into a "Save" (done) button.

const GLOBAL_GROUPS = [
  // `plain` — a simple jump row, no dropdown list: the Header section's own
  // "Mapped" table already lists, adds, selects and deletes every header.
  { key: 'header', label: 'Header', anchor: 'section-header', listKey: 'headers', plain: true },
   {
    key: 'graph', label: 'Graph', anchor: 'section-graph',
    listKey: 'graphs', nameField: 'name', addLabel: 'Add Graph',
    make: (n) => makeGraph(`Graph ${n}`, 'line'),
  },
  {
    key: 'titleCard', label: 'Title Card', anchor: 'section-title-card',
    listKey: 'titleCards', nameField: 'name', addLabel: 'Add Title Card',
    make: (n) => makeTitleCard(`Title Card ${n}`),
  },
  // Plain too: the Tab section lists, picks, adds and deletes its tabs itself.
  { key: 'tab', label: 'Tab', anchor: 'section-tab', listKey: 'tabs', plain: true },
  // Global position of every Tab (TabsOrganizerSection) — a plain jump row.
  { key: 'tabsOrganizer', label: 'Tabs Organizer', anchor: 'section-tabs-organizer', listKey: 'tabs', plain: true },
  {
    key: 'overview', label: 'Overview Tab', anchor: 'section-overview',
    listKey: 'overviewTabs', nameField: 'name', addLabel: 'Add Overview Tab',
    make: (n) => makeOverviewTab(`Overview ${n}`, n - 1),
    orderField: 'order',
    sortBy: (a, b) => (a.order ?? 0) - (b.order ?? 0),
  },
  { key: 'overviewOrganizer', label: 'Overview Organizer', anchor: 'section-overview-organizer', listKey: 'overviewTabs', plain: true },
];

// Every Global Settings section the main column can open, in sidebar order —
// TemplateBuilder renders only the one picked (see GlobalSectionPicker).
export const GLOBAL_SECTIONS = [
  ...GLOBAL_GROUPS.map((g) => ({ key: g.key, label: g.label, anchor: g.anchor })),
  { key: 'version', label: 'Version Page', anchor: 'section-version' },
];

// The Market Place list (add / rename / delete / open a marketplace) and an
// open marketplace's Files are hidden from the rail: every header is common
// to every marketplace, an upload says which marketplace and file it is by
// its own columns (the dashboard matches it — lib/profitLoss/fileTarget.js),
// and All Marketplaces shows every marketplace's files and Header Ids.
// `true` brings both back.
export const SHOW_MARKETPLACE_RAIL = false;

const MARKETPLACE_GROUPS = [
  {
    key: 'file', label: 'Files', anchor: 'section-market-place',
    listKey: 'fileSlots', nameField: 'label', addLabel: 'Add File',
    make: (n) => makeFileSlot(`File ${n}`, 'aux'),
  },
];

function RowShell({ selected, onOpen, meta, name, onRename, onDelete, canDelete = true }) {
  return (
    <div
      className={`group/item flex items-center gap-1 rounded-md px-2 py-1 text-[12px] transition-colors ${
        selected ? 'bg-accent/10 font-semibold text-foreground' : 'text-muted hover:bg-card-hover'
      }`}
    >
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 truncate text-left">
        {name || 'Untitled'}
        {meta ? <span className="ml-1 text-[10px] uppercase text-subtle">{meta}</span> : null}
      </button>
      {onRename && (
        <button type="button" onClick={onRename} title="Rename" className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-foreground group-hover/item:opacity-100">
          <Pencil size={11} />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          disabled={!canDelete}
          onClick={onDelete}
          title={canDelete ? 'Delete' : 'Default — can’t delete'}
          className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-neg group-hover/item:opacity-100 disabled:opacity-0"
        >
          <Trash2 size={11} />
        </button>
      )}
    </div>
  );
}

function SearchBox({ value, onChange }) {
  return (
    <div className="relative mb-1.5">
      <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-subtle" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search…"
        className="w-full rounded-md border border-divider bg-background py-1 pl-6 pr-2 text-[11.5px] focus:border-accent focus:outline-none"
      />
    </div>
  );
}

// ── Global Settings (top block) — one shared config, no list to pick from ──
function GlobalSettingsBlock({ active, onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-1.5 border-b border-divider px-3.5 py-2.5 text-left text-[12.5px] font-bold hover:bg-card-hover ${
        active ? 'bg-accent/10 text-foreground' : 'text-foreground'
      }`}
    >
      <Globe size={13} /> Global Settings
      <span className="text-[11px] font-normal text-subtle">· Header · Graph · Title Card · Tab · Overview</span>
    </button>
  );
}

// ── All Marketplaces — every marketplace › file › sheet header and its
// Header Id in one table (MarketplaceFilesSection) ──────────────────────────
function AllMarketplacesBlock({ active, onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-1.5 border-b border-divider px-3.5 py-2.5 text-left text-[12.5px] font-bold hover:bg-card-hover ${
        active ? 'bg-accent/10 text-foreground' : 'text-foreground'
      }`}
    >
      <Table size={13} /> All Marketplaces
      <span className="text-[11px] font-normal text-subtle">· Files · Header Ids</span>
    </button>
  );
}

// ── Marketplaces (top block) — templates list ─────────────────────────────
function MarketplacesBlock({ templates, activeId, onSwitch, onAdd, onRename, onDelete, open, onToggle }) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState('');
  const loading = templates === null;
  const list = useMemo(() => templates || [], [templates]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((t) => (t.marketplaceName || '').toLowerCase().includes(s)) : list;
  }, [q, list]);
  // An empty list has nothing to collapse and needs its add button reachable.
  const expanded = open || list.length === 0;

  return (
    <div className="border-b border-divider bg-card/40">
      <div className="flex items-center gap-1 px-2 py-2">
        <button type="button" onClick={onToggle} className="flex flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[12.5px] font-bold text-foreground hover:bg-card-hover">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Store size={13} /> Market Place
          <span className="text-[11px] font-normal text-subtle">· {list.length}</span>
        </button>
        <button type="button" onClick={onAdd} title="Add New Market Place" className="rounded-md p-1 text-action hover:bg-action-soft">
          <Plus size={13} />
        </button>
      </div>

      {expanded && (
      <div className="px-2 pb-2">
        {loading ? (
          <div className="flex justify-center py-3 text-subtle"><Loader2 size={14} className="animate-spin" /></div>
        ) : list.length === 0 ? (
          <button
            type="button"
            onClick={onAdd}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-divider-light px-2.5 py-2 text-[12px] font-semibold text-action hover:bg-action-soft"
          >
            <Plus size={13} /> Add New Market Place
          </button>
        ) : (
          <>
            <SearchBox value={q} onChange={setQ} />
            <ul className="space-y-0.5">
              {filtered.length === 0 && <li className="px-2 py-1.5 text-center text-[11px] text-subtle">No match.</li>}
              {filtered.map((t) =>
                editing === t.id ? (
                  <li key={t.id}>
                    <input
                      autoFocus
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onBlur={() => { if (editText.trim()) onRename(t.id, editText.trim()); setEditing(null); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { if (editText.trim()) onRename(t.id, editText.trim()); setEditing(null); }
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="w-full rounded-md border border-accent bg-background px-2 py-1 text-[12px] focus:outline-none"
                    />
                  </li>
                ) : (
                  <li key={t.id}>
                    <RowShell
                      selected={t.id === activeId}
                      name={t.marketplaceName}
                      meta={t.isLive ? 'live' : ''}
                      onOpen={() => onSwitch(t.id)}
                      onRename={() => { setEditing(t.id); setEditText(t.marketplaceName || ''); }}
                      onDelete={() => onDelete(t.id)}
                    />
                  </li>
                ),
              )}
            </ul>
          </>
        )}
      </div>
      )}
    </div>
  );
}

// ── One config-driven section group (accordion — one open at a time) ──────
function GroupBlock({ group, draft, selectedId, onSelect, open, onToggle, reorderMode, onExitReorder }) {
  const { config, addItem, patchItem, removeItem, patchConfig } = draft;
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState('');
  const selectionKey = group.selectionKey || group.key;

  const items = useMemo(() => {
    let list = (config[group.listKey] || []).filter(group.filter || (() => true));
    if (group.sortBy) list = [...list].sort(group.sortBy);
    return list;
  }, [config, group.listKey, group.filter, group.sortBy]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((it) => String(it[group.nameField] || '').toLowerCase().includes(s)) : items;
  }, [q, items, group.nameField]);

  const add = () => {
    if (!open) onToggle();
    const it = group.make(items.length + 1);
    addItem(group.listKey, it);
    onSelect(selectionKey, it.id, group.anchor);
  };
  const commitRename = (id) => {
    if (editText.trim()) patchItem(group.listKey, id, { [group.nameField]: editText.trim() });
    setEditing(null);
  };
  const del = (id) => {
    removeItem(group.listKey, id);
    if (selectedId === id) onSelect(selectionKey, null, group.anchor);
  };
  const swap = (id, otherId) => {
    if (!otherId || otherId === id) return;
    if (group.orderField) {
      const a = items.find((x) => x.id === id);
      const b = items.find((x) => x.id === otherId);
      if (!a || !b) return;
      const field = group.orderField;
      patchItem(group.listKey, a.id, { [field]: b[field] });
      patchItem(group.listKey, b.id, { [field]: a[field] });
    } else {
      const list = config[group.listKey] || [];
      const ia = list.findIndex((x) => x.id === id);
      const ib = list.findIndex((x) => x.id === otherId);
      if (ia === -1 || ib === -1) return;
      const next = [...list];
      [next[ia], next[ib]] = [next[ib], next[ia]];
      patchConfig({ [group.listKey]: next });
    }
  };

  return (
    <div className="border-b border-divider">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" onClick={onToggle} className="flex flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[12.5px] font-bold text-foreground hover:bg-card-hover">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {group.label}
          <span className="text-[11px] font-normal text-subtle">· {items.length}</span>
        </button>
        {reorderMode ? (
          <button type="button" onClick={onExitReorder} title="Done reordering" className="rounded-md p-1 text-action hover:bg-action-soft">
            <Check size={13} />
          </button>
        ) : !group.noAdd && (
          <button type="button" onClick={add} title={group.addLabel} className="rounded-md p-1 text-action hover:bg-action-soft">
            <Plus size={13} />
          </button>
        )}
      </div>

      {open && (
        <div className="px-2 pb-2">
          {reorderMode ? (
            <ul className="space-y-1">
              {items.length === 0 && <li className="px-2 py-1.5 text-center text-[11px] text-subtle">None yet.</li>}
              {items.map((it) => (
                <li key={it.id}>
                  <SearchSelect
                    value={it.id}
                    options={items.map((opt) => ({ value: opt.id, label: opt[group.nameField] || 'Untitled' }))}
                    onChange={(otherId) => swap(it.id, otherId)}
                    ariaLabel={`Position of ${it[group.nameField] || 'Untitled'}`}
                    panelClass="w-56"
                  />
                </li>
              ))}
            </ul>
          ) : (
            <>
              <SearchBox value={q} onChange={setQ} />
              <ul className="space-y-0.5">
                {filtered.length === 0 && (
                  <li className="px-2 py-1.5 text-center text-[11px] text-subtle">{items.length ? 'No match.' : 'None yet.'}</li>
                )}
                {filtered.map((it) =>
                  editing === it.id ? (
                    <li key={it.id}>
                      <input
                        autoFocus
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onBlur={() => commitRename(it.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(it.id);
                          if (e.key === 'Escape') setEditing(null);
                        }}
                        className="w-full rounded-md border border-accent bg-background px-2 py-1 text-[12px] focus:outline-none"
                      />
                    </li>
                  ) : (
                    <li key={it.id}>
                      <RowShell
                        selected={selectedId === it.id}
                        name={it[group.nameField]}
                        meta={group.meta?.(it)}
                        canDelete={group.canDelete ? group.canDelete(it) : true}
                        onOpen={() => onSelect(selectionKey, it.id, group.anchor)}
                        onRename={() => { setEditing(it.id); setEditText(it[group.nameField] || ''); }}
                        onDelete={() => del(it.id)}
                      />
                    </li>
                  ),
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StaticRow({ label, count, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-1.5 border-b border-divider px-3.5 py-2 text-left text-[12.5px] font-bold hover:bg-card-hover ${
        active ? 'bg-accent/10 text-foreground' : 'text-foreground'
      }`}
    >
      {label}
      {count != null && <span className="text-[11px] font-normal text-subtle">· {count}</span>}
    </button>
  );
}

export default function BuilderSidebar({
  activeArea, onOpenGlobal, onOpenAll = () => {}, globalDraft,
  draft, selection, onSelect, onOpenSection = () => {},
  templates, activeTemplateId, onSwitchTemplate, onAddMarketplace, onRenameMarketplace, onDeleteMarketplace,
  mobileOpen = false, onCloseMobile = () => {},
}) {
  const isGlobal = activeArea === 'global';
  const isMarketplace = SHOW_MARKETPLACE_RAIL && activeArea === 'marketplace' && !!activeTemplateId;
  const hasActive = isGlobal || isMarketplace;

  // Accordion — one section open at a time; all collapsed by default.
  // Expanding a group also opens its section in the main column (which
  // scrolls it into view); collapsing only folds the sidebar list.
  const [openKey, setOpenKey] = useState(null);
  const toggle = (key) => setOpenKey((k) => (k === key ? null : key));

  // Settings toggle — reorder mode for every group in the active area at
  // once (see GLOBAL_GROUPS/MARKETPLACE_GROUPS comment).
  const [reorderMode, setReorderMode] = useState(false);
  const activeGroups = isGlobal ? GLOBAL_GROUPS : MARKETPLACE_GROUPS;
  const activeDraft = isGlobal ? globalDraft : draft;

  return (
    <>
      <div
        onClick={onCloseMobile}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity lg:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      />
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-full w-64 flex-col overflow-y-auto border-r border-divider bg-background shadow-xl transition-transform duration-300
        lg:static lg:z-auto lg:w-64 lg:flex-shrink-0 lg:translate-x-0 lg:shadow-none
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex items-center justify-between border-b border-divider px-3 py-2.5">
          <span className="text-[13px] font-bold text-foreground">Builder</span>
          <div className="flex items-center gap-1.5">
            {hasActive && (
              reorderMode ? (
                <button
                  type="button"
                  onClick={() => setReorderMode(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-action px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-action-hover"
                >
                  <Check size={12} /> Save
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setReorderMode(true)}
                  title="Reorder lists"
                  className="inline-flex items-center gap-1 rounded-full border border-divider px-2.5 py-1 text-[11.5px] font-medium text-subtle hover:bg-card-hover hover:text-foreground"
                >
                  <Settings size={13} /> Settings
                </button>
              )
            )}
            <button onClick={onCloseMobile} aria-label="Close" className="rounded p-1 text-subtle hover:bg-card-hover lg:hidden">
              <X size={16} />
            </button>
          </div>
        </div>

        <AllMarketplacesBlock active={activeArea === 'all'} onOpen={() => { onOpenAll(); onCloseMobile(); }} />

        <GlobalSettingsBlock active={isGlobal} onOpen={onOpenGlobal} />

        {SHOW_MARKETPLACE_RAIL && (
          <MarketplacesBlock
            templates={templates}
            activeId={isMarketplace ? activeTemplateId : null}
            onSwitch={onSwitchTemplate}
            onAdd={onAddMarketplace}
            onRename={onRenameMarketplace}
            onDelete={onDeleteMarketplace}
            open={openKey === 'marketPlace'}
            onToggle={() => toggle('marketPlace')}
          />
        )}

        {hasActive && (
          <>
            {activeGroups.map((g) => (g.plain ? (
              <StaticRow
                key={g.key}
                label={g.label}
                count={(activeDraft.config[g.listKey] || []).length}
                active={selection.__open === g.key}
                onClick={() => { setOpenKey(null); onSelect(g.key, selection[g.key] ?? null, g.anchor); }}
              />
            ) : (
              <GroupBlock
                key={g.key}
                group={g}
                draft={activeDraft}
                selectedId={selection[g.selectionKey || g.key]}
                onSelect={onSelect}
                open={openKey === g.key}
                onToggle={() => { if (openKey !== g.key) onOpenSection(g.key, g.anchor); toggle(g.key); }}
                reorderMode={reorderMode}
                onExitReorder={() => setReorderMode(false)}
              />
            )))}
            {isGlobal && (
              <StaticRow
                label="Version Page"
                count={globalDraft.versions?.length ?? 0}
                active={selection.__open === 'version'}
                onClick={() => { setOpenKey(null); onOpenSection('version', 'section-version'); }}
              />
            )}
          </>
        )}
      </aside>
    </>
  );
}
