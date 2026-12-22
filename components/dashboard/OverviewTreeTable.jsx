'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import ColumnHeaderCell from './ColumnHeaderCell';
import CostCell from './CostCell';
import { ReasonInput, ReviewSelect } from './ReviewCells';
import styles from './DataTable.module.css';
import TableText from './TableText';
import TablePager, { DEFAULT_PAGE_SIZE } from './TablePager';
import useCostFill from './useCostFill';
import useFillHeight from './useFillHeight';
import useHeldOrder from './useHeldOrder';
import { levelStyle } from './overviewLevelStyles';
import { useTableSearch } from './TableSearchContext';
import { searchWords, textsMatch } from '@/lib/profitLoss/tableSearch';
import { HL_CELL, HL_HEAD, isHighlighted, usePreviewHighlight } from './previewHighlight';
import { BLANK_VALUE, OVERVIEW_LEVEL_INDENT_PX, TREE_COL, ancestorKeys, filterTree, firstColumnSort, flattenTree, indexPathOf, sortTree } from '@/lib/profitLoss/overviewTree';
import { activeFilters, cellNumber, cellPasses, cellText, columnOptions, columnRange, isNumberHeader } from '@/lib/profitLoss/columnFilter';
import { boxCost, boxHint, costCellKey, costFieldOf, costKeyParts, fileRateOf, isRealSku, isSkuHeader, isTextCostField, rowCostKey, sameTyped } from '@/lib/profitLoss/skuCosts';
import { SIZE_KEY } from '@/lib/profitLoss/rowIdentity';
import { tableTotals } from '@/lib/profitLoss/tableTotals';
import { withContributionsTree } from '@/lib/profitLoss/contribution';
import { withTotalRefsTree } from '@/lib/profitLoss/totalRefs';
import { cellTints, headCellStyle, totalTints } from '@/lib/profitLoss/headerColors';
import { ACCOUNT_NAME_KEY, REVIEW_KEY, isReviewField } from '@/data/fixedHeaders';
import { RESERVED_HEADER_IDS } from '@/data/templateSchema';

// How far each deeper level (and its colour bar) steps in from its parent —
// set in lib/profitLoss/overviewTree.js (OVERVIEW_LEVEL_INDENT_PX).
const LEVEL_STEP_PX = OVERVIEW_LEVEL_INDENT_PX;

// The Total row's cells — black on light green, right under the blue header row, pinned with it.
const TOTAL_CELL = 'bg-[#dcfce7] px-3 py-2 font-semibold text-black whitespace-nowrap';
const TOTAL_VALUE = 'bg-[#dcfce7] px-3 py-2 font-semibold whitespace-nowrap'; // its colour set per value — black, or red when negative

const CHILD_PAGE = 100; // children rendered per open node before "Show more"

// A node's cell in one column — its own value in the hierarchy column.
const nodeCell = (node, key) => (key === TREE_COL ? { raw: node.value, display: node.value } : node.cells[key]);

// The Overview tab's right-hand table — DetailsTable's look and features
// (only the overview's own picked headers — no automatic Company column —
// plus the cost inputs — on the rows of a level that is the SKU header, each
// cost header's column is a CostCell, exactly as in DetailsTable; every
// other level shows those columns as the numbers they add up to — row
// checkboxes, sort/filter per column,
// edit-mode arrange, pagination, spreadsheet-style filters whose checklist
// and Min / Max range hold the values of every level's rows) but over the unique-value hierarchy: every
// Level-1 value is a row, and opening it (here or in the left
// OverviewHierarchyNav — they share `expanded`) reveals its Level-2 rows
// underneath, marked with that level's colour, and so on down. Parent rows are
// subtotals of their children. Sort orders siblings within each level;
// filters keep a row when it or anything beneath it matches, with the path
// to a deeper match opened automatically. Pagination is over Level-1 rows.
// Checking a parent row selects its whole branch (its children show as
// included) — DashboardWorkspace's delete matches raw rows by path prefix.
// Typing a cost keeps every row where it is, as in DetailsTable
// (useHeldOrder), until a sort, a filter or "Sort rows again".
// The pager renders in the footer, or wherever `pagerSlot` points.
export default function OverviewTreeTable({
  levels = [], columns = [], tree: treeIn = [], expanded, onToggle, activeKey, focusTick = 0, onActivate,
  editMode = false, arrange, skuCosts = {}, onCostChange, onCostFill,
  selectedKeys, onToggleRow = () => {}, onToggleAll = () => {}, dirtyKeys, dirtyCostCells, pagerSlot = null, fillHeight = false,
  // Every header of the template — what a ratio formula's Total reads
  // (lib/profitLoss/tableTotals.js); defaults to just the columns shown.
  headers = null,
  defaultFilters = null,
  // The Overview tab's own Total-row rules (tableTotals.js).
  totalRules = null,
  // The Overview tab's own header colours (headerColors.js) — its hierarchy
  // column's under TREE_COL.
  headerColors = null,
  // { onChangeMany(txns, patch) } makes the Review / Reason columns a Yes /
  // No pick and a reason box on every node that lists its orders (`txns`).
  review = null,
}) {
  // "Contribution" columns: each node's (value * 100) / Total — contribution.js.
  // TOTAL([Header]) formulas get the real Total row values first — totalRefs.js.
  const tree = useMemo(() => withContributionsTree(headers || columns, columns, withTotalRefsTree(headers || columns, columns, treeIn, totalRules), totalRules), [headers, columns, treeIn, totalRules]);
  const [pickedSort, setSort] = useState(null);
  // None chosen (or its column is gone) → the first column (the hierarchy), A→Z.
  const sort = pickedSort?.key && (pickedSort.key === TREE_COL || columns.some((h) => h.id === pickedSort.key))
    ? pickedSort
    : firstColumnSort(TREE_COL);
  const sortKey = sort.key;
  const sortDir = sort.dir;
  // `defaultFilters` = the tab's starting filters (defaultTabFilters.js) — the
  // table is made fresh for each tab, so they apply each time it opens.
  const [filters, setFilters] = useState(() => defaultFilters || {}); // { [columnKey]: { values, min, max } | null }
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [childLimits, setChildLimits] = useState({});
  const scrollRef = useRef(null);
  const fillRef = useFillHeight(fillHeight);
  const selectable = !!selectedKeys; // no checkboxes unless the caller selects (the dashboard doesn't)
  const selected = selectedKeys || new Set();
  const dirty = dirtyKeys || new Set();
  const hl = usePreviewHighlight();
  // A header picked in the builder lights up its column — or the hierarchy
  // column when it's one of the levels.
  const hlHead = (col) => (col.key === TREE_COL
    ? levels.some((h) => isHighlighted(hl, 'header', h.id))
    : isHighlighted(hl, 'header', col.id));

  // Only the filters of columns that are on screen count.
  const colKeys = [TREE_COL, ...columns.map((h) => h.id)].join('\u0000');
  const applied = useMemo(() => activeFilters(filters, colKeys.split('\u0000')), [filters, colKeys]);
  // The dashboard's search box (TableSearchBox): a row stays when every word
  // is in one of its shown cells (its level value too) — with the rows
  // above it, opened so it can be seen.
  const search = useTableSearch();
  const words = useMemo(() => searchWords(search), [search]);
  const [seenSearch, setSeenSearch] = useState(search);
  if (search !== seenSearch) { setSeenSearch(search); setPage(1); } // a new search starts on page 1
  const filtering = applied.length > 0 || words.length > 0;
  const fresh = useMemo(() => {
    const ids = colKeys.split('\u0000');
    const kept = applied.length || words.length
      ? filterTree(tree, (n) => applied.every(([k, f]) => cellPasses(f, nodeCell(n, k))) && textsMatch(words, ids.map((k) => cellText(nodeCell(n, k)))))
      : tree;
    // Column by column: the sorted one, then every other in table order.
    return sortTree(kept, { key: sortKey, dir: sortDir }, colKeys.split('\u0000'));
  }, [tree, applied, words, sortKey, sortDir, colKeys]);
  const order = useHeldOrder(tree, fresh, true);
  const view = order.view;
  const startFill = useCostFill(onCostFill && ((field, skus, text) => { order.hold(); onCostFill(field, skus, text); })); // Excel's fill handle on the SKU rows' cost boxes — parent rows are skipped
  // The Total row, over the top level only — each node already adds up its
  // children, so counting them too would count everything twice.
  const totals = useMemo(() => tableTotals(headers || columns, view, columns.map((h) => h.id), totalRules), [headers, columns, view, totalRules]);
  // One column's checklist: its value on every row of every level that the
  // OTHER columns' filters leave — and its Min / Max range: the numbers
  // those same rows span (a parent's subtotal is a row like any other).
  const leftFor = (key) => flattenTree(tree).filter((n) => applied.every(([k, f]) => k === key || cellPasses(f, nodeCell(n, k))));
  const optionsFor = (key) => columnOptions(leftFor(key), (n) => cellText(nodeCell(n, key)), (n) => nodeCell(n, key)?.raw);
  const rangeFor = (key) => columnRange(leftFor(key), (n) => cellNumber(nodeCell(n, key)));

  const pageCount = Math.max(1, Math.ceil(view.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const pageNodes = view.slice(pageStart, pageStart + pageSize);

  // A node focused from the hierarchy nav may sit on another page, or past
  // its parent's "Show more" cut — jump there. Adjusting state while
  // rendering (keyed off the focus tick) instead of in an effect, so the
  // scroll effect below already sees the right page.
  const [seenTick, setSeenTick] = useState(focusTick);
  if (focusTick !== seenTick) {
    setSeenTick(focusTick);
    const idx = activeKey ? indexPathOf(view, activeKey) : null;
    if (idx) {
      setPage(Math.floor(idx[0] / pageSize) + 1);
      const parents = ancestorKeys(activeKey);
      setChildLimits((prev) => {
        const next = { ...prev };
        parents.forEach((parent, d) => {
          const i = idx[d + 1];
          if (i >= (next[parent] || CHILD_PAGE)) next[parent] = (Math.floor(i / CHILD_PAGE) + 1) * CHILD_PAGE;
        });
        return next;
      });
    }
  }

  useEffect(() => {
    if (!focusTick || !activeKey || typeof CSS === 'undefined') return;
    scrollRef.current
      ?.querySelector(`[data-row-key="${CSS.escape(activeKey)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusTick, activeKey]);

  // Visible rows = this page's Level-1 nodes + every open descendant.
  const isOpen = (n) => n.children?.length > 0 && (expanded.has(n.key) || (filtering && n.openedByMatch));
  const visible = [];
  const walk = (nodes, parentKey) => {
    const limit = parentKey ? childLimits[parentKey] || CHILD_PAGE : nodes.length;
    for (const n of nodes.slice(0, limit)) {
      visible.push({ kind: 'node', node: n });
      if (isOpen(n)) walk(n.children, n.key);
    }
    if (nodes.length > limit) visible.push({ kind: 'more', parentKey, depth: nodes[0].depth, limit, rest: nodes.length - limit });
  };
  walk(pageNodes, null);

  // A level whose value IS the SKU — Sku Name, or a formula copying it ("SKU ID").
  const skuLevels = new Set(levels.map((h, i) => (isSkuHeader(h, headers || []) ? i : -1)).filter((i) => i >= 0));
  const treeCol = { key: TREE_COL, id: TREE_COL, label: levels.map((h) => h.name).join(' › ') || 'Hierarchy', type: 'text' };
  const cols = columns.map((h) => ({ id: h.id, key: h.id, label: h.name, description: h.description || '', formula: h.infoFormula || '', formulaFrom: h.infoFormulaFrom || '', type: h.format === 'text' ? 'text' : 'num', numeric: isNumberHeader(h), signed: !!h.signed, costField: costFieldOf(h), reviewField: review && isReviewField(h) ? h.fixedKey : null }));
  // A column whose header has a background colour of its own — the
  // hierarchy one too — its rows in that colour, lighter (headerColors.js).
  const tints = useMemo(() => cellTints(headerColors, [TREE_COL, ...columns.map((h) => h.id)]), [headerColors, columns]);
  // …and its Total cell in that colour at twice that (totalTints).
  const totalTint = useMemo(() => totalTints(headerColors, [TREE_COL, ...columns.map((h) => h.id)]), [headerColors, columns]);
  // The node's own Review, which its Reason box opens on.
  const reviewId = columns.find((h) => h.fixedKey === REVIEW_KEY)?.id ?? null;
  // The standalone Cost column (a SKU's COGS) steps aside when the COGS
  // header's own column is here to type into.
  const showCost = skuLevels.size > 0 && !cols.some((c) => c.costField === 'cogs');
  const dirtyCells = dirtyCostCells || new Set();
  // What a node's input boxes edit — or null (no boxes): a SKU node, its SKU
  // in its Account Name when the node is one account (else for every
  // account); an Account Name node under a SKU level, that SKU in that
  // account. → { sku, key } (key = skuCosts' key — rowCostKey).
  // A Size level (the fixed Size header) above or at the node makes it that
  // SKU + Size's price (skuCosts.js priceKeys) — or, when Size isn't a
  // level, the size the node was split by (node.fields.size —
  // resolveTemplate overviewSplits).
  const sizeLevel = levels.findIndex((h) => h.fixedKey === SIZE_KEY);
  const costTarget = (n) => {
    const own = n.path?.[n.depth] ?? n.value; // the level's value, not its "SKU1 · M" label
    if (!skuLevels.size || own === BLANK_VALUE) return null;
    let sku = null;
    let account = '';
    const skuAbove = () => [...skuLevels].filter((i) => i < n.depth).pop();
    if (skuLevels.has(n.depth)) {
      sku = own;
      account = n.company;
    } else if (levels[n.depth]?.fixedKey === ACCOUNT_NAME_KEY || n.depth === sizeLevel) {
      const at = skuAbove();
      if (at == null) return null;
      sku = n.path[at];
      account = levels[n.depth]?.fixedKey === ACCOUNT_NAME_KEY ? own : n.company;
    }
    if (!sku || sku === BLANK_VALUE || !isRealSku(sku)) return null;
    const size = sizeLevel >= 0
      ? (sizeLevel <= n.depth && n.path[sizeLevel] !== BLANK_VALUE ? n.path[sizeLevel] : '')
      : n.fields?.size || '';
    return { sku, size, account, key: rowCostKey(sku, account, size) };
  };
  // Apply all: one box's value into every box of that column — every page,
  // and the rows still closed under their parents too.
  const applyToAll = (field, text) => {
    const keys = new Set(flattenTree(view).map((n) => costTarget(n)?.key).filter(Boolean));
    order.hold();
    onCostFill(field, [...keys], text, { all: true });
  };
  // The SAVED value — its own, else the one it falls back to — never a
  // greyed stand-in; nothing saved shows "—" — or, in the GST % box, the
  // marketplace file's rate its orders use (skuCosts.js boxCost). `cell` =
  // the node's own cell (fileRateOf).
  const costInput = (target, field, name, cell = null) => {
    const { sku, size, account: company, key } = target;
    const accountName = costKeyParts(key).accountName;
    const account = accountName ? ` (${accountName})` : '';
    const fileRate = fileRateOf(field, cell);
    const saved = boxCost(skuCosts, key, sku, company, size, field, fileRate);
    return (
      <CostCell
        value={saved.value}
        hint={boxHint(field, key, saved.from, fileRate)}
        onCommit={onCostChange && ((text) => {
          // The value it shows, typed again on a line that only shows it (saved for another line, or the file's GST %): nothing to change.
          if ((saved.file || (saved.from && saved.from !== key)) && sameTyped(text, saved.value)) return;
          order.hold();
          onCostChange(key, field, text);
        })}
        dirty={dirtyCells.has(costCellKey(key, field))}
        label={`${name} for ${sku}${size ? ` size ${size}` : ''}${account}`}
        text={isTextCostField(field)}
        fill={onCostFill ? { col: field, sku: key, start: startFill, all: applyToAll } : null}
      />
    );
  };
  const colSpan = cols.length + (showCost ? 2 : 1) + (selectable ? 1 : 0); // (checkbox +) hierarchy (+ cost) + headers

  // A sort or filter the user picks is a new order — the held one goes.
  const resetPaging = () => { order.release(); setPage(1); };
  const allChecked = pageNodes.length > 0 && pageNodes.every((n) => selected.has(n.key));
  const nodeTotal = useMemo(() => {
    let c = 0;
    const count = (list) => { for (const n of list) { c += 1; count(n.children || []); } };
    count(view);
    return c;
  }, [view]);

  const headCell = (col, extra = '') => (
    <th key={col.key} data-preview-hl={hlHead(col) || undefined} style={headCellStyle(headerColors, col.key, { keepText: hlHead(col) }) || undefined} className={`th-3d group/cell bg-[#1565C0] px-1 py-1 text-center font-medium ${hlHead(col) ? HL_HEAD : 'text-white'} ${extra}`}>
      
      <ColumnHeaderCell
        col={col}
        sort={sort}
        onSortChange={(s) => { setSort(s); resetPaging(); }}
        filter={filters[col.key]}
        onFilterChange={(f) => { setFilters((prev) => ({ ...prev, [col.key]: f })); resetPaging(); }}
        getFilterOptions={() => optionsFor(col.key)}
        getFilterRange={col.numeric ? () => rangeFor(col.key) : null}
        onFilterOpenChange={setFilterOpen}
        editMode={editMode}
        showArrange={editMode && col.key !== TREE_COL}
        items={arrange?.allItems}
        hiddenIds={arrange?.hiddenIds}
        onSwapWith={(targetId) => arrange?.swapWith(col.id, targetId)}
        onHide={() => arrange?.hide(col.id)}
      />
    </th>
  );

  return (
    <div ref={fillRef} className={`rounded-xl border border-divider bg-background ${fillHeight ? 'flex min-h-[var(--page-h,20rem)] grow flex-col overflow-clip' : 'overflow-hidden'}`}>
      {/* fillHeight (the dashboard): always the page's full visible height
          (--page-h, useFillHeight) however many rows there are — once the
          page has scrolled the cards / graphs away it fills the screen,
          pager on the bottom edge. Only the rows scroll, inside it, under
          the pinned (sticky) header and Total rows; the sideways scrollbar
          sits under the last row. */}
      {/* Filters on: say so on the table itself, with a one-click way out. */}
      {applied.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider bg-action-soft px-3 py-1.5 text-xs text-foreground">
          <span>
            {applied.length} filter{applied.length === 1 ? '' : 's'} on — showing <span className="font-semibold">{view.length}</span> of {tree.length} {levels[0]?.name || 'rows'}
          </span>
          <button type="button" onClick={() => { setFilters({}); resetPaging(); }} className="font-semibold text-link hover:underline">
            Clear all filters
          </button>
        </div>
      )}
      {order.moved && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider bg-link/10 px-3 py-1.5 text-xs text-foreground">
          <span>Rows stay where they are while you type costs{sort?.key || applied.length ? ' — the sort and filters catch up when you ask' : ''}.</span>
          <button type="button" onClick={resetPaging} className="font-semibold text-link hover:underline">
            Sort rows again
          </button>
        </div>
      )}
      {/* h-0 + grow (fillHeight): the rows never make the table taller — it takes the room it's given and scrolls them */}
      <div ref={scrollRef} data-table-scroll className={`scroll-pt-20 overflow-auto ${fillHeight ? 'h-0 grow' : 'max-h-[65vh]'} ${filterOpen ? 'min-h-[30rem]' : ''}`}>
        <table className={`${styles.table} text-sm`}>
          {/* The whole head is what's pinned (sticky) — the header row and, right
              under it, the Total row — so the two stay together at the top
              whatever height the header labels wrap to. */}
          <thead className="sticky top-0 z-10">
            <tr className="border-b border-divider">
              {selectable && (
                <th className="th-3d w-10 bg-[#1565C0] px-1 py-1">
                  <input type="checkbox" checked={allChecked} onChange={() => onToggleAll(pageNodes.map((n) => n.key))} className="accent-[var(--color-action)]" aria-label="Select all rows on this page" />
                </th>
              )}
              {headCell(treeCol, 'sticky left-0 z-20')}
              {showCost && <th className="th-3d bg-[#1565C0] px-1 py-1 text-center font-medium text-white whitespace-nowrap">Cost</th>}
              {cols.map((c) => headCell(c))}
            </tr>
            {view.length > 0 && (
              <tr>
                {selectable && <td className={TOTAL_CELL} />}
                <td style={totalTint[TREE_COL]} className={`${TOTAL_CELL} sticky left-0 z-20 text-left uppercase tracking-wide`}>Total</td>
                {showCost && <td className={TOTAL_CELL} />}
                {cols.map((c) => {
                  const t = totals[c.key];
                  const neg = c.signed && Number(t?.raw) < 0;
                  return (
                    <td key={c.key} style={totalTint[c.key]} className={`${TOTAL_VALUE} text-center tabular-nums ${neg ? 'text-[#b91c1c]' : 'text-black'}`}>
                      <TableText noMark>{t?.display ?? ''}</TableText>
                    </td>
                  );
                })}
              </tr>
            )}
          </thead>
          <tbody>
            {view.length === 0 && (
              <tr>
                <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-muted">
                  {tree.length === 0 ? 'No data yet — upload a sheet to see rows here.' : 'No rows match the current filters.'}
                </td>
              </tr>
            )}
            {visible.map((item) => {
              if (item.kind === 'more') {
                const st = levelStyle(item.depth);
                return (
                  <tr key={`more:${item.parentKey}`} className="border-t border-divider">
                    {selectable && <td />}
                    <td colSpan={colSpan - (selectable ? 1 : 0)} className="p-0">
                      <button
                        type="button"
                        onClick={() => setChildLimits((prev) => ({ ...prev, [item.parentKey]: item.limit + CHILD_PAGE }))}
                        className={`block border-l-4 py-1.5 pl-7 pr-3 text-left text-[12px] font-medium text-link hover:underline ${st.stripe}`}
                        style={{ marginLeft: item.depth * LEVEL_STEP_PX }}
                      >
                        Show {Math.min(CHILD_PAGE, item.rest)} more <span className="text-subtle">({item.rest} left)</span>
                      </button>
                    </td>
                  </tr>
                );
              }
              const n = item.node;
              const st = levelStyle(n.depth);
              const hasKids = n.children?.length > 0;
              const open = isOpen(n);
              const forced = filtering && n.openedByMatch;
              const isActive = activeKey === n.key;
              const inherited = !selected.has(n.key) && n.depth > 0 && ancestorKeys(n.key).some((k) => selected.has(k));
              const target = costTarget(n);
              const canType = !!target; // a real SKU (and account) to keep the cost under
              const isDirty = !!target && dirty.has(target.sku);
              return (
                <tr
                  key={n.key}
                  data-row-key={n.key}
                  data-selected={inherited || selected.has(n.key)}
                  data-dirty={isDirty}
                  data-active={isActive}
                  className="group/row transition-colors"
                  title={isDirty ? 'Edited — not saved yet' : undefined}
                >
                  {selectable && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={inherited || selected.has(n.key)}
                        disabled={inherited}
                        onChange={() => onToggleRow(n.key)}
                        title={inherited ? 'Included — its parent row is selected' : undefined}
                        className="accent-[var(--color-action)] disabled:opacity-50"
                        aria-label={`Select ${n.value}`}
                      />
                    </td>
                  )}
                  <td style={tints[TREE_COL]} className="sticky left-0 z-[1] bg-inherit p-0">
                    <div
                      className={`flex items-center gap-1 border-l-4 py-2 pl-1 pr-2 ${st.stripe}`}
                      style={{ marginLeft: n.depth * LEVEL_STEP_PX }}
                    >
                      {hasKids ? (
                        <button
                          type="button"
                          onClick={() => onToggle(n.key)}
                          disabled={forced}
                          aria-label={`${open ? 'Collapse' : 'Expand'} ${n.value}`}
                          aria-expanded={open}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-card-hover disabled:cursor-default"
                        >
                          <ChevronRight size={14} className={`transition-transform duration-150 ${open ? 'rotate-90' : ''} ${st.text}`} />
                        </button>
                      ) : (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center"><span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} /></span>
                      )}
                      <button
                        type="button"
                        onClick={() => onActivate(n.key)}
                        title={n.item ? n.value : `${levels[n.depth]?.name || `Level ${n.depth + 1}`}: ${n.value}`}
                        className={`min-w-0 text-left ${
                          // An Order Id with no Transaction Id: grey-blue, never bold.
                          n.noTxn && levels[n.depth]?.id === RESERVED_HEADER_IDS.orderId
                            ? 'font-normal text-no-txn'
                            : `${hasKids ? 'font-semibold' : 'font-medium'} ${isActive ? st.text : 'text-foreground'}`
                        }`}
                      >
                        <TableText>{n.value}</TableText>
                      </button>
                      {hasKids && (
                        <span className={`ml-1 shrink-0 rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${st.badge}`}>{n.children.length}</span>
                      )}
                    </div>
                  </td>
                  {showCost && (
                    <td className="px-3 py-2 whitespace-nowrap">
                      {canType && costInput(target, 'cogs', 'Cost')}
                    </td>
                  )}
                  {cols.map((c) => {
                    const cell = n.cells[c.key] || {};
                    if (c.costField && canType) {
                      return (
                        <td key={c.key} style={tints[c.key]} className={`px-3 py-1.5 whitespace-nowrap ${isHighlighted(hl, 'header', c.id) ? HL_CELL : ''}`}>
                          {costInput(target, c.costField, c.label, cell)}
                        </td>
                      );
                    }
                    // Review / Reason on a node: set on every order in it
                    // (DashboardWorkspace onReviewManyChange).
                    if (c.reviewField && n.txns?.length) {
                      const isYes = n.cells[reviewId]?.raw === 'Yes';
                      const what = `${c.label} for ${n.value} (${n.txns.length} order${n.txns.length === 1 ? '' : 's'})`;
                      return (
                        <td key={c.key} style={tints[c.key]} className="px-3 py-1.5 whitespace-nowrap">
                          {c.reviewField === REVIEW_KEY
                            ? <ReviewSelect value={cell.raw} label={what} onChange={(v) => review.onChangeMany(n.txns, { review: v })} />
                            : <ReasonInput key={`${n.key}:${isYes}`} value={cell.raw} enabled={isYes} label={what} onCommit={(text) => review.onChangeMany(n.txns, { reviewReason: text.trim() })} />}
                        </td>
                      );
                    }
                    const neg = c.signed && Number(cell.raw) < 0;
                    // An Order Id with no Transaction Id: grey-blue, never bold.
                    const noTxn = n.noTxn && c.key === RESERVED_HEADER_IDS.orderId;
                    const tone = noTxn ? 'font-normal text-no-txn' : `${hasKids ? 'font-semibold' : ''} ${neg ? 'text-neg' : 'text-foreground'}`;
                    return (
                      <td key={c.key} style={tints[c.key]} className={`px-3 py-2 whitespace-nowrap tabular-nums ${tone} ${isHighlighted(hl, 'header', c.id) ? HL_CELL : ''}`}>
                        {/* A cost of one order (resolveTemplate perOrderCells): per order on a
                            row of its own, its orders' total on a row that opens into them. */}
                        <TableText>{hasKids && cell.totalDisplay !== undefined ? cell.totalDisplay : (cell.display ?? '')}</TableText>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePager
        slot={pagerSlot}
        summary={(
          <>
            {view.length === 0
              ? '0 rows'
              : `${pageStart + 1}–${Math.min(pageStart + pageSize, view.length)} of ${view.length} ${levels[0]?.name || 'row'}${levels.length > 1 ? ` · ${nodeTotal} rows across ${levels.length} levels` : ''}`}
            {selected.size > 0 && ` · ${selected.size} selected`}
          </>
        )}
        pageSize={pageSize}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        currentPage={currentPage}
        pageCount={pageCount}
        onPageChange={setPage}
      />
    </div>
  );
}
