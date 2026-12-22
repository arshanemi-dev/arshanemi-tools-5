'use client';

import { Fragment, useCallback, useMemo, useState } from 'react';
import { defaultTabFilters } from '@/lib/profitLoss/defaultTabFilters';
import { createPortal } from 'react-dom';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, PanelLeftOpen } from 'lucide-react';
import KpiCardRow from './KpiCardRow';
import GraphStrip from './GraphStrip';
import DetailsViewPills from './DetailsViewPills';
import HiddenItemsChip from './HiddenItemsChip';
import OverviewHierarchyNav from './OverviewHierarchyNav';
import OverviewTreeTable from './OverviewTreeTable';
import { levelStyle } from './overviewLevelStyles';
import { emptySection, reorderItems, startingOrder } from '@/lib/profitLoss/layoutSections';
import { useArrangeableList } from '@/lib/profitLoss/useArrangeableList';
import { partItems, partLayout } from '@/lib/profitLoss/tabParts';
import { TREE_COL, ancestorKeys, keysToDepth } from '@/lib/profitLoss/overviewTree';
import { overviewColumnDefs } from '@/lib/profitLoss/tabColumns';
import { withoutHidden } from '@/lib/profitLoss/hiddenColumns';

function SectionLabel({ text, hidden, onShow }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{text}</span>
      <HiddenItemsChip hidden={hidden} onShow={onShow} />
    </div>
  );
}

// One Overview tab (one entry of config.overviewTabs) — its own Title Cards
// (KPI band, reading the same global resolved.titleCardValues every Tab
// reads) → its own Graphs → then the pivot on its unique-value hierarchy
// (resolveTemplate().overviews[tab.id].tree, e.g. Company → Sku → Order Id):
// a left hierarchy sidebar (OverviewHierarchyNav) beside a tree table
// (OverviewTreeTable). The two share ONE expanded-set here, so opening a
// Company in the sidebar opens its Sku rows in the table and vice versa;
// every level has its own colour in both.
//
// Callers key this component by tab id, so expand state resets per tab.
// Laid out with a container query (not viewport breakpoints) — it renders
// both full-width on /profit-loss and in Template Settings' half-width live
// preview, and should go side-by-side whenever ITS OWN width allows.
//
// Edit mode works exactly like TabView's — layout.perTab[tab.id] — the
// hierarchy column stays pinned, same rule as a regular Tab's first column,
// and My Details gets its Column order list the same way.
// `pagerSlot` (optional) is handed straight to the tree table's pager.
//
// My Details (the /profit-loss dashboard — passed `onMyColumnsChange`): the
// same button a regular Tab has, portaled into `viewPillsSlot` — the
// toolbar's, there only while Position Settings is on; no slot, no My
// Details. Its checklist
// is every header that isn't one of the levels; this tab's own picks are
// the ones ticked until the user ticks their own (`myColumns`). The table
// itself just shows ov.headers — DashboardWorkspace already had
// resolveTemplate compute the tree for exactly the ticked ones. Template
// Settings' preview passes none of this and shows the tab's own picks.
// `hiddenColumnIds` = columns the header bar's Columns dropdown hides for
// now (lib/profitLoss/hiddenColumns.js) — the hierarchy is never one.
export default function OverviewTab({ config, tab, resolved, hiddenColumnIds = null, editMode = false, layout = {}, onSetTabSection = () => {}, skuCosts, onCostChange, onCostFill, selectedKeys, onToggleRow, onToggleAll, dirtyKeys, dirtyCostCells, pagerSlot = null, myColumns = null, onMyColumnsChange = null, viewPillsSlot = null, fillHeight = false, cardsSlot = null, review = null, expandSlot = null, aboveTable = null }) {
  // Every hook below must run unconditionally (same order every render), so
  // the `!tab` bail-out happens at the return instead of up here.
  const tabId = tab?.id ?? null;
  const ov = (tabId && resolved.overviews?.[tabId]) || { name: tab?.name, levels: [], headers: [], tree: [] };
  const levels = ov.levels || (ov.fixedHeader ? [ov.fixedHeader] : []);
  const tree = ov.tree || [];

  const tabLayout = (tabId && layout.perTab?.[tabId]) || {};
  const cardsSection = tabLayout.titleCards || emptySection();
  const graphsSection = tabLayout.graphs || emptySection();
  const headersSection = tabLayout.headers || emptySection();

  // Its own Title Cards / Graphs plus any other the user added (tabParts.js).
  const allCards = partItems(tab, config, 'titleCards');
  const allGraphs = partItems(tab, config, 'graphs').map((g) => ({ ...g, name: g.name || g.id, span: 1 }));

  const cardsArrange = useArrangeableList(allCards, partLayout(allCards, cardsSection), (next) => onSetTabSection(tabId, 'titleCards', next));
  const graphsArrange = useArrangeableList(allGraphs, partLayout(allGraphs, graphsSection), (next) => onSetTabSection(tabId, 'graphs', next));
  // Saved with the overview's own headers then (`picks`) — see TabView.
  const setHeadersSection = (next) => onSetTabSection(tabId, 'headers', { ...next, picks: [...(tab?.headerIds || [])] });
  const headersArrange = useArrangeableList(ov.headers || [], headersSection, setHeadersSection);

  // Every level starts closed — only the top level shows — and what's kept
  // is what the user OPENED. Open all / Close all above the table (and the
  // nav's per-level expand) set it in one go. Keys a fresh upload or filter
  // no longer has simply match nothing, so what stays open stays open.
  const [opened, setOpened] = useState(() => new Set());
  const allParentKeys = useMemo(() => keysToDepth(ov.tree || [], Infinity), [ov.tree]);
  const expanded = useMemo(() => new Set(allParentKeys.filter((k) => opened.has(k))), [allParentKeys, opened]);
  const allOpen = allParentKeys.length > 0 && expanded.size === allParentKeys.length;
  const noneOpen = expanded.size === 0;
  const openAll = () => setOpened(new Set(allParentKeys));
  const closeAll = () => setOpened(new Set());
  // `tick` only moves on a sidebar focus — that's what makes the table
  // jump/scroll to the row; a click inside the table just marks it active.
  const [active, setActive] = useState({ key: null, tick: 0 });
  const [navOpen, setNavOpen] = useState(true);

  const toggle = useCallback((key) => {
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);
  // Open levels 1…depth+1, close the rest (the nav's per-level expand).
  const expandToDepth = (depth) => setOpened(new Set(keysToDepth(tree, depth)));
  // Sidebar label click: open the path down to it, open/close the node
  // itself like a dropdown, and bring its row into view in the table.
  const focusFromNav = (key) => {
    const reclick = active.key === key;
    setOpened((prev) => {
      const next = new Set(prev);
      ancestorKeys(key).forEach((k) => next.add(k));
      if (reclick && next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
    setActive((a) => ({ key, tick: a.tick + 1 }));
  };
  const activateFromTable = (key) => {
    toggle(key);
    setActive((a) => ({ key, tick: a.tick }));
  };

  if (!tab) return null;

  const pickable = overviewColumnDefs(tab, config.headers || []);
  // Position Settings on: My Details' Column order arranges every pickable
  // header (the table only has the ticked ones yet) — in the order the table
  // would show it, leaving out any hidden in edit mode.
  const pickableIds = pickable.rest.map((h) => h.id);
  const pickableSet = new Set(pickableIds);
  const orderIds = editMode
    ? startingOrder(headersSection, pickableIds).filter((id) => pickableSet.has(id) && !headersSection.hidden.includes(id))
    : null;
  const pills = onMyColumnsChange && viewPillsSlot && levels.length > 0 && (
    <DetailsViewPills
      tabHeaders={[{ id: TREE_COL, name: levels.map((h) => h.name).join(' › ') }, ...pickable.rest]}
      myColumns={myColumns || []}
      defaultIds={pickable.defaultIds}
      emptyShowsAll={false}
      onMyColumnsChange={onMyColumnsChange}
      onReorder={editMode ? (ids) => setHeadersSection(reorderItems(headersSection, pickableIds, ids)) : null}
      orderIds={orderIds}
      size="md"
      groups={config.headerGroups}
    />
  );

  // Open all / Close all — on the dashboard portaled into the header bar,
  // before the Account Names filter (`expandSlot`); in Template Settings'
  // preview, above the table.
  const expandButtons = levels.length > 1 && allParentKeys.length > 0 && (
    <div className="ui-3d inline-flex h-9 shrink-0 overflow-hidden rounded-full border border-divider-light bg-background text-sm font-medium">
      <button
        type="button"
        onClick={openAll}
        disabled={allOpen}
        title="Open every level"
        className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 text-muted hover:bg-card-hover hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <ChevronsUpDown size={15} /> Open all
      </button>
      <button
        type="button"
        onClick={closeAll}
        disabled={noneOpen}
        title="Close everything back to the top level"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-l border-divider-light px-3 text-muted hover:bg-card-hover hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <ChevronsDownUp size={15} /> Close all
      </button>
    </div>
  );

  // The Title Cards. On the dashboard they portal up into `cardsSlot` —
  // above the header bar (DashboardWorkspace) — so the header bar sits
  // between them and the graphs / table; the preview keeps them here.
  const cards = cardsArrange.visible.length > 0 && (
    <div className="space-y-2">
      {editMode && <SectionLabel text="Title Cards" hidden={cardsArrange.hidden} onShow={cardsArrange.show} />}
      {cardsArrange.visible.length > 0 && (
        <KpiCardRow cards={cardsArrange.visible} values={resolved.titleCardValues} editMode={editMode} arrange={cardsArrange} columns={tab?.layout?.titleCards?.columns} />
      )}
    </div>
  );

  // fillHeight (the dashboard, not Template Settings' preview): stretch to
  // the height the page leaves and let the table take what's left over —
  // the Hierarchy nav keeps its own height beside it.
  return (
    <div className={`@container ${fillHeight ? 'flex flex-1 flex-col gap-2' : 'space-y-5'}`}>
      {pills && createPortal(pills, viewPillsSlot)}
      {expandButtons && expandSlot && createPortal(expandButtons, expandSlot)}
      {cards && (cardsSlot ? createPortal(cards, cardsSlot) : cards)}

      {graphsArrange.visible.length > 0 && (
        <div className="space-y-2">
          {editMode && <SectionLabel text="Graphs" hidden={graphsArrange.hidden} onShow={graphsArrange.show} />}
          {graphsArrange.visible.length > 0 && (
            <GraphStrip graphs={graphsArrange.visible} series={resolved.graphSeries} editMode={editMode} arrange={graphsArrange} />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground">{ov.name || tab.name || 'Overview'}</h2>
          {levels.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {levels.map((h, i) => {
                const st = levelStyle(i);
                return (
                  <Fragment key={h.id}>
                    {i > 0 && <ChevronRight size={12} className="text-subtle" />}
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.badge}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                      {h.name}
                    </span>
                  </Fragment>
                );
              })}
              <span className="ml-1 text-[12px] text-muted">— other columns summed within each level, for the current filters.</span>
            </div>
          )}
        </div> */}
        <div className="flex items-center gap-2">
          {!navOpen && levels.length > 0 && (
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-divider px-3 py-1 text-[12px] font-medium text-muted hover:bg-card-hover"
            >
              <PanelLeftOpen size={13} /> Hierarchy
            </button>
          )}
          {!expandSlot && expandButtons}
          {editMode && ov.headers?.length > 0 && (
            <HiddenItemsChip hidden={headersArrange.hidden} onShow={headersArrange.show} />
          )}
        </div>
      </div>

      {!levels.length ? (
        <div className="rounded-xl border border-divider bg-background px-4 py-10 text-center text-sm text-muted">
          Pick at least one unique value level for this Overview tab in Template Settings.
        </div>
      ) : (
        <div className={`flex flex-col gap-4 @lg:flex-row @lg:items-start ${fillHeight ? 'flex-1' : ''}`}>
          {!navOpen && (
            <OverviewHierarchyNav
              className="shrink-0 @lg:sticky @lg:top-4 @lg:w-44 @3xl:w-56 @5xl:w-64"
              levels={levels}
              tree={tree}
              expanded={expanded}
              onToggle={toggle}
              activeKey={active.key}
              onFocus={focusFromNav}
              onExpandToDepth={expandToDepth}
              onHide={() => setNavOpen(false)}
            />
          )}
          <div className={`min-w-0 flex-1 ${fillHeight ? 'flex flex-col gap-2 @lg:self-stretch' : ''}`}>
            {/* e.g. the dashboard's "Fetching data" bar, right on the table header */}
            {aboveTable}
            <OverviewTreeTable
              levels={levels}
              columns={withoutHidden(headersArrange.visible, hiddenColumnIds)}
              tree={tree}
              expanded={expanded}
              onToggle={toggle}
              activeKey={active.key}
              focusTick={active.tick}
              onActivate={activateFromTable}
              editMode={editMode}
              arrange={headersArrange}
              skuCosts={skuCosts}
              onCostChange={onCostChange}
              onCostFill={onCostFill}
              selectedKeys={selectedKeys}
              onToggleRow={onToggleRow}
              onToggleAll={onToggleAll}
              dirtyKeys={dirtyKeys}
              dirtyCostCells={dirtyCostCells}
              pagerSlot={pagerSlot}
              fillHeight={fillHeight}
              headers={config.headers}
              totalRules={tab?.totals || null}
              headerColors={tab?.headerColors || null}
              review={review}
              defaultFilters={defaultTabFilters(tab, config.headers)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
