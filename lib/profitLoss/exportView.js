import { applyLayout, emptySection } from './layoutSections';
import { partItems, partShown } from './tabParts';
import { myDetailColumns, tabColumnDefs } from './tabColumns';
import { isShown } from './headerGroups';
import { withoutHidden } from './hiddenColumns';

// What one dashboard page looks like, as plain text rows for a PDF / Excel
// download — exactly what TabView / OverviewTab show for it: the same Title
// Cards and Graphs and the same columns in the same order, i.e. the user's
// Position Settings (layout.perTab[tab.id] — hidden and reordered items)
// applied first, then their "My Details" ticks (`myColumns`). A column
// hidden on screen is never downloaded. Pure — no React, no browser.
//
// `source` = a resolveTemplate result (the export resolves every date —
// DashboardWorkspace's resolveEverything). → { tabName, cards, graphs,
// table: { columns, rows }, levelTables? } — `levelTables` only for an
// Overview tab: one table per hierarchy level (Excel puts each on its own
// sheet), every row also carrying its parent levels' values.

// `parent` = an Overview node that opens into others: a cost shown per order
// (resolveTemplate perOrderCells) is downloaded as its orders' total there,
// as the table shows it.
const texts = (defs, cells, parent = false) => defs.map((d) => {
  const cell = cells?.[d.id];
  return (parent && cell?.totalDisplay !== undefined ? cell.totalDisplay : cell?.display) ?? '';
});

// The tab's own Title Cards / Graphs plus any the user added (tabParts.js).
function cardsAndGraphs(tab, source, config, section) {
  const cards = partShown(partItems(tab, config, 'titleCards'), section('titleCards'))
    .map((c) => {
      const v = source.titleCardValues?.[c.id] || {};
      return { name: c.name || c.id, mainDisplay: v.main?.display, subDisplay: v.sub?.display };
    });
  const graphs = partShown(partItems(tab, config, 'graphs'), section('graphs'))
    .map((def) => {
      const { id } = def;
      const data = source.graphSeries?.[id] || null;
      return { id, name: def?.name || id, chartType: data?.chartType || def?.chartType || 'line', series: data?.series || [] };
    })
    .filter((g) => g.series.length > 0);
  return { cards, graphs };
}

// A normal tab's table columns, exactly as TabView shows them: the sticky
// key column, then the other headers through the user's arrangement,
// narrowed to their My Details ticks. Also what decides how its rows are
// keyed (DashboardWorkspace rowKeyIds — resolveTemplate.js).
export function tabShownHeaders({ tab, headers = [], config, layout = {}, myColumns = [] }) {
  const section = ((tab?.id && layout.perTab?.[tab.id]) || {}).headers || emptySection();
  const { key, rest } = tabColumnDefs(tab, headers, { allHeaders: true, groupByHeaderId: config?.marketplace?.groupByHeaderId });
  const arranged = applyLayout(rest, section);
  const shown = key ? [key, ...arranged] : arranged;
  return shown.length ? [shown[0], ...myDetailColumns(shown.slice(1), myColumns, tab?.headerIds)] : shown;
}

// `hidden` = columns hidden for now (the header bar's Columns dropdown —
// hiddenColumns.js): not downloaded either. Never a hierarchy level, nor a
// table's first column.
export function tabExportView({ tab, isOverview = false, source, config, layout = {}, myColumns = [], hidden = null }) {
  const tabLayout = (tab?.id && layout.perTab?.[tab.id]) || {};
  const section = (key) => tabLayout[key] || emptySection();
  const { cards, graphs } = cardsAndGraphs(tab, source, config, section);

  if (isOverview) {
    // OverviewTab: the hierarchy levels pinned first, then ov.headers (already
    // just the My Details ones) through the user's arrangement.
    const ov = source.overviews?.[tab?.id] || { name: tab?.name, levels: [], headers: [], flatRows: [] };
    const levels = ov.levels || (ov.fixedHeader ? [ov.fixedHeader] : []);
    const headers = withoutHidden(applyLayout(ov.headers || [], section('headers')), hidden);
    const nodes = ov.flatRows || ov.rows || [];
    const defs = levels.length ? [...levels, ...headers] : [];
    return {
      tabName: ov.name || tab?.name || 'Overview',
      cards,
      graphs,
      table: { columns: defs.map((d) => d.name), rows: nodes.map((n) => texts(defs, n.cells, !!n.children?.length)) },
      levelTables: levels.map((level, depth) => {
        const cols = [...levels.slice(0, depth + 1), ...headers];
        return {
          name: level.name,
          columns: cols.map((d) => d.name),
          rows: nodes.filter((n) => n.depth === depth).map((n) => texts(cols, n.cells, !!n.children?.length)),
        };
      }),
    };
  }

  const defs = withoutHidden(tabShownHeaders({ tab, headers: source.headers || [], config, layout, myColumns }), hidden, 1);
  return {
    tabName: tab?.name || '',
    cards,
    graphs,
    table: { columns: defs.map((d) => d.name), rows: (source.tableRows || []).map((r) => texts(defs, r.cells)) },
  };
}

// Transactions — no template config of its own: every header, one row per
// Order Id (+ Transaction Id), as on screen.
export function transactionsExportView(source, hidden = null) {
  const headers = withoutHidden((source.headers || []).filter(isShown), hidden, 1); // switched to Hidden = not a column (headerGroups.js)
  return {
    tabName: 'Transactions',
    cards: [],
    graphs: [],
    table: { columns: headers.map((h) => h.name), rows: (source.rows || []).map((r) => texts(headers, r.cells)) },
  };
}
