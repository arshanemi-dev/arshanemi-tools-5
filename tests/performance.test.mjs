import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAllPages } from '../lib/profitLoss/loadAllPages.js';
import { runCalculationTask, configForView, viewCells } from '../lib/profitLoss/calculationTasks.js';
import { createCalculationClient } from '../lib/profitLoss/calculationClient.js';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { withSkuCosts, unitCostMap } from '../lib/profitLoss/skuCosts.js';
import { createRowLedger } from '../lib/profitLoss/rowLedger.js';
import { packRows, unpackRows, withCells } from '../lib/profitLoss/packedRows.js';
import { canonicalRow } from '../data/platforms/canonical.js';
import { DEFAULT_HEADERS } from '../data/defaultHeaders.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

const orderIdHeader = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text', mappedFrom: { sheetHeader: 'Order Id' } };
const headers = [...DEFAULT_HEADERS, orderIdHeader,
  { id: 'company', name: 'Company', type: 'text', mappedFrom: { sheetHeader: 'Company' } },
  { id: 'formula', name: 'Calculated Profit', type: 'formula', formula: '[Settlement] - [Product Cost]', format: 'money' },
];
const config = {
  headers, marketplace: { groupByHeaderId: 'hdr_sku' },
  titleCards: [{ id: 'profit', mainValue: { formula: 'SUM([Calculated Profit])', format: 'money' } }, { id: 'orders', mainValue: { formula: '[Row Count]', format: 'int' } }],
  graphs: [{ id: 'chart', headerIds: ['formula'], chartType: 'line' }, { id: 'other', headerIds: ['hdr_total_order'], chartType: 'bar' }],
  tabs: [{ id: 'detail', titleCardIds: ['profit'], graphIds: ['chart'] }],
  overviewTabs: [
    { id: 'overview', hierarchyHeaderIds: ['company', 'hdr_sku'], headerIds: ['formula', 'hdr_total_order'], titleCardIds: ['profit'], graphIds: ['chart'] },
    { id: 'otherOverview', hierarchyHeaderIds: ['hdr_sku'], headerIds: ['hdr_total_order'], titleCardIds: ['orders'] },
  ],
};
const rows = Array.from({ length: 18 }, (_, index) => canonicalRow({
  orderId: `order${index}`, sku: `sku${index % 3}`, company: index % 2 ? 'Shop_A' : 'Shop_B',
  orderDate: index % 4 ? '2026-10-10' : null, platform: 'manual', qty: 1,
  grossSale: 200, settlement: 160, status: index % 3 ? 'delivered' : 'return',
  meta: { 'Order Id': `order${index}`, Company: index % 2 ? 'Shop_A' : 'Shop_B' },
}));
const skuCosts = { sku0: { cogs: 20 }, sku1: { cogs: 30 }, sku2: { cogs: 40 } };
const options = { ads: { mode: 'percent', value: 5 }, dateFrom: '2026-10-09', dateTo: '2026-10-12', company: 'all', platform: 'all', now: Date.UTC(2026, 9, 13) };
const fullOptions = { ...options, canonicalRows: withSkuCosts(rows, skuCosts), skuCostMap: unitCostMap(skuCosts) };

test('active view keeps hidden formula dependencies and matches full totals, chart and pivot', async () => {
  const expected = resolveTemplate(config, fullOptions);
  for (const activeTabId of ['detail', 'overview']) {
    const { resolved } = await runCalculationTask('view', { config, rows, skuCosts, options, activeTabId });
    // A normal tab's table: every sheet row on its own, nothing merged. (The
    // per-SKU table behind the cards isn't shown on either kind of tab, so
    // only what the Title Cards / Graphs read is worked out for it.)
    if (activeTabId === 'detail') assert.deepEqual(resolved.tableRows, resolveTransactionRows(config, { ...fullOptions, everyRow: true }).rows);
    assert.equal(resolved.aggregate['Calculated Profit'], expected.aggregate['Calculated Profit']); // what the card reads
    assert.deepEqual(resolved.graphSeries.chart, expected.graphSeries.chart);
    assert.equal(resolved.graphSeries.other, undefined);
    assert.equal(resolved.overviews.otherOverview, undefined);
    if (activeTabId === 'overview') assert.deepEqual(resolved.overviews.overview, expected.overviews.overview);
    else assert.deepEqual(resolved.overviews, {});
  }
  assert.equal(configForView(config, 'detail').headers, config.headers);
});

test('a normal tab works out only the headers it shows — the same cells as working out every header', async () => {
  const shown = ['hdr_sku', 'formula', RESERVED_HEADER_IDS.orderId];
  const narrowed = await runCalculationTask('view', { config, rows, skuCosts, options: { ...options, tableHeaderIds: shown }, activeTabId: 'detail' });
  const full = resolveTransactionRows(config, { ...fullOptions, everyRow: true }).rows;
  assert.equal(narrowed.resolved.tableRows.length, full.length);
  narrowed.resolved.tableRows.forEach((r, i) => {
    for (const id of shown) assert.deepEqual(r.cells[id], full[i].cells[id]);
    assert.ok(r.cells.hdr_settlement, 'what a shown formula reads is worked out too'); // Calculated Profit = [Settlement] - [Product Cost]
    assert.equal(r.cells.hdr_total_order, undefined); // a header nothing shown reads isn't
  });
});

test('transactions skip other outputs and match existing transaction calculations', async () => {
  const result = await runCalculationTask('view', { config, rows, skuCosts, options, transactions: true });
  // Sent back column by column (packedRows.js) — the same values.
  assert.deepEqual(result.transactionResolved, packRows(resolveTransactionRows(config, fullOptions)));
  assert.deepEqual(result.resolved.tableRows, []);
  assert.deepEqual(result.resolved.companyOptions, ['Shop_A', 'Shop_B']);
});

test('packed Transactions rows read exactly like the plain ones', () => {
  const plain = resolveTransactionRows(config, fullOptions);
  const back = unpackRows(structuredClone(packRows(plain)));
  assert.equal(back.rows.length, plain.rows.length);
  assert.equal(back.rowCount, plain.rowCount);
  plain.rows.forEach((row, i) => {
    assert.equal(back.rows[i].key, row.key);
    assert.equal(back.rows[i].company, row.company);
    for (const h of plain.headers) assert.deepEqual(back.rows[i].cells[h.id], row.cells[h.id]);
  });
  // A changed cell laid over a packed row; the rest still read through.
  const [first] = plain.headers;
  const changed = withCells(back.rows[0].cells, { [first.id]: { raw: 'x', display: 'x' } });
  assert.deepEqual(changed[first.id], { raw: 'x', display: 'x' });
  for (const h of plain.headers.slice(1)) assert.deepEqual(changed[h.id], plain.rows[0].cells[h.id]);
});

test('all-date export includes inactive overview tabs and complete financial data', async () => {
  const exportOptions = { ...options, dateFrom: null, dateTo: null };
  const result = await runCalculationTask('export', { config, rows, skuCosts, options: exportOptions, transactions: true });
  const expectedOptions = { ...fullOptions, dateFrom: null, dateTo: null };
  assert.deepEqual(result.full, { ...resolveTemplate(config, expectedOptions), tableRows: resolveTransactionRows(config, { ...expectedOptions, everyRow: true }).rows });
  // Nothing merged: one table row per sheet row.
  assert.equal(result.full.tableRows.length, rows.length);
  assert.deepEqual(result.fullTransactions, packRows(resolveTransactionRows(config, expectedOptions)));
  assert.deepEqual(Object.keys(result.full.overviews), ['overview', 'otherOverview']);
});

test('company/date filtering and undated rows retain the original engine semantics', async () => {
  const filtered = { ...options, company: 'Shop_A', dateFrom: '2026-10-11' };
  const result = await runCalculationTask('view', { config, rows, skuCosts, options: filtered, activeTabId: 'overview' });
  assert.deepEqual(result.resolved.tableRows, resolveTemplate(config, { ...fullOptions, ...filtered }).tableRows);
});

test('worker merge preserves original object references for the persistence ledger', async () => {
  const uploads = [{ slotId: 'restored', rows }];
  const input = { uploads, orderIdHeader, transactionIdHeader: null, headers };
  const wireResult = structuredClone(await runCalculationTask('merge', structuredClone(input)));
  const originals = uploads.flatMap((upload) => upload.rows);
  const result = wireResult.map((row) => typeof row === 'number' ? originals[row] : row);
  assert.deepEqual(result, mergeUploadsAcrossSlots(uploads, orderIdHeader, null, headers));
  result.forEach((row, index) => assert.equal(row, rows[index]));
  const ledger = createRowLedger();
  ledger.markStored(rows);
  assert.deepEqual(ledger.pending(result.map((row) => ({ data: row, orderId: row.orderId, transactionId: null }))), []);
});

test('cross-file enrichment survives worker serialization', async () => {
  const uploads = [{ slotId: 'orders', rows: [rows[1]] }, { slotId: 'payments', rows: [{ ...rows[1], meta: { ...rows[1].meta, Extra: 30 } }] }];
  const wireResult = await runCalculationTask('merge', structuredClone({ uploads, orderIdHeader, transactionIdHeader: null, headers }));
  const originals = uploads.flatMap((upload) => upload.rows);
  assert.deepEqual(wireResult.map((row) => typeof row === 'number' ? originals[row] : row), mergeUploadsAcrossSlots(uploads, orderIdHeader, null, headers));
});

test('spreadsheet parsing and mapping run without DOM APIs', async () => {
  const file = new File(['Order Id,SKU,Order Date,Settlement\nA1,SKU1,2026-10-10,160\nA2,SKU2,2026-10-11,190'], 'orders.csv', { type: 'text/csv' });
  const result = await runCalculationTask('upload', { file, options: { config, fileName: file.name, tag: { company: 'Shop_A' } } });
  assert.equal(result.ok, true);
  assert.equal(result.parts[0].rows.length, 2);
});

test('out-of-order page completion still restores every row in page order with bounded concurrency', async () => {
  const delivered = [];
  let running = 0;
  let maxRunning = 0;
  const result = await loadAllPages({
    concurrency: 3,
    fetchPage: async (page) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, (8 - page) * 2));
      running--;
      return { rows: [page], totalPages: page === 1 ? 7 : null, totalCount: page === 1 ? 7 : null };
    },
    onRows: (batch) => delivered.push(...batch),
  });
  assert.equal(result.complete, true);
  assert.deepEqual(delivered, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(maxRunning <= 3);
});

test('failed restore never reports complete or delivers rows after a gap', async () => {
  const delivered = [];
  const result = await loadAllPages({
    fetchPage: async (page) => page === 2 ? null : { rows: [page], totalCount: 4, totalPages: 4 },
    onRows: (batch) => delivered.push(...batch),
  });
  assert.equal(result.complete, false);
  assert.deepEqual(delivered, [1]);
});

test('first-page failure and count mismatch are incomplete restores', async () => {
  assert.equal((await loadAllPages({ fetchPage: async () => null, onRows() {} })).complete, false);
  assert.equal((await loadAllPages({ fetchPage: async () => { throw new Error('Network unavailable'); }, onRows() {} })).complete, false);
  assert.equal((await loadAllPages({ fetchPage: async () => ({ rows: [], totalPages: 1, totalCount: 3 }), onRows() {} })).complete, false);
});

test('Excel export produces worksheets containing complete calculation results', async (t) => {
  const { downloadTab } = await import('../lib/profitLoss/exportTemplate.js');
  const { default: ExcelJS } = await import('exceljs');
  const { full } = await runCalculationTask('export', { config, rows, skuCosts, options: { ...options, dateFrom: null, dateTo: null } });
  let blob;
  let clicks = 0;
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    body: { appendChild() {} },
    createElement: () => ({ click() { clicks += 1; }, remove() {} }),
  } });
  t.mock.method(URL, 'createObjectURL', (value) => { blob = value; return 'blob:test'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  const readBook = async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    return workbook;
  };
  try {
    // A normal tab: one sheet, every row.
    await downloadTab('xlsx', { label: 'Regression', tab: {
      tabName: 'Details',
      table: { columns: ['SKU', 'Orders'], rows: full.tableRows.map((row) => [row.key, row.cells.hdr_total_order.raw]) },
    } });
    let workbook = await readBook();
    assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Details']);
    assert.equal(workbook.getWorksheet('Details').rowCount, full.tableRows.length + 1);

    // An Overview tab: a sheet per hierarchy level.
    const flat = full.overviews.otherOverview.flatRows;
    await downloadTab('xlsx', { label: 'Regression', tab: {
      tabName: 'otherOverview',
      table: { columns: ['Key'], rows: flat.map((row) => [row.key]) },
      levelTables: [{ name: 'All', columns: ['Key'], rows: flat.map((row) => [row.key]) }],
    } });
    workbook = await readBook();
    assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['All']);
    assert.equal(workbook.getWorksheet('All').rowCount, flat.length + 1);
    assert.equal(clicks, 2);
  } finally {
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
    else delete globalThis.document;
  }
});

test('cancelled restore does not deliver late responses', async () => {
  let cancelled = false;
  const delivered = [];
  const result = await loadAllPages({
    fetchPage: async () => { cancelled = true; return { rows: [1], totalPages: 1, totalCount: 1 }; },
    cancelled: () => cancelled,
    onRows: (batch) => delivered.push(...batch),
  });
  assert.equal(result.complete, false);
  assert.deepEqual(delivered, []);
});

test('worker queue removes superseded jobs and avoids recloning unchanged dataset', async () => {
  const messages = [];
  const fakeWorker = { postMessage: (message) => messages.push(message), terminate() {} };
  const client = createCalculationClient({ createWorker: () => fakeWorker });
  const input = { rows, options };
  const first = client.run('view', input);
  const controller = new AbortController();
  const superseded = client.run('view', { rows, options: { company: 'old' } }, { signal: controller.signal });
  const rejected = assert.rejects(superseded, { name: 'AbortError' });
  controller.abort();
  const latest = client.run('view', { rows, options: { company: 'latest' } });
  fakeWorker.onmessage({ data: { id: messages[0].id, result: 'first' } });
  assert.equal(await first, 'first');
  await rejected;
  assert.equal(messages.length, 2);
  assert.equal(messages[1].patch.rows, undefined);
  assert.equal(messages[1].patch.options.company, 'latest');
  fakeWorker.onmessage({ data: { id: messages[1].id, result: 'latest' } });
  assert.equal(await latest, 'latest');
  client.dispose();
});

test('worker errors reject calculations instead of reporting empty financial results', async () => {
  const fakeWorker = { postMessage() {}, terminate() {} };
  const client = createCalculationClient({ createWorker: () => fakeWorker });
  const result = client.run('view', {});
  fakeWorker.onmessage({ data: { id: 1, error: 'Invalid formula configuration' } });
  await assert.rejects(result, /Invalid formula/);
  client.dispose();
});

test('blocked workers fall back to the same engine and dispose cancels pending work', async () => {
  const client = createCalculationClient({ createWorker: () => { throw new Error('Workers blocked'); } });
  const input = { config, rows, skuCosts, options, activeTabId: 'detail' };
  assert.deepEqual(await client.run('view', input), await runCalculationTask('view', input));
  client.dispose();
  const pending = client.run('view', input);
  client.dispose();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('going back to a tab with nothing changed gives its last result at once; any change works it out again', async () => {
  const input = { config, rows, skuCosts, options, activeTabId: 'overview' };
  const first = await runCalculationTask('view', input);
  const again = await runCalculationTask('view', { ...input }); // the same template, rows, costs, filters and tab
  assert.equal(again, first);
  const otherTab = await runCalculationTask('view', { ...input, activeTabId: 'detail' });
  assert.notEqual(otherTab, first);
  assert.equal(await runCalculationTask('view', { ...input }), first); // still kept after another tab
  const filtered = await runCalculationTask('view', { ...input, options: { ...options, company: 'Shop_A' } });
  assert.notEqual(filtered, first); // a filter changed
  const newRows = await runCalculationTask('view', { ...input, rows: [...rows] });
  assert.notEqual(newRows, first); // new rows
  assert.deepEqual(newRows.resolved.titleCardValues, first.resolved.titleCardValues); // …the same numbers
});

test('formulas that read each other in a loop are still marked, and the rest worked out in order', () => {
  const loop = [
    ...DEFAULT_HEADERS, orderIdHeader,
    { id: 'a', name: 'A', type: 'formula', formula: '[B] + 1', format: 'int' },
    { id: 'b', name: 'B', type: 'formula', formula: '[A] + 1', format: 'int' },
    { id: 'c', name: 'C', type: 'formula', formula: '[D] * 2', format: 'int' },
    { id: 'd', name: 'D', type: 'formula', formula: '[Row Count] + 0', format: 'int' },
  ];
  const run = () => resolveTemplate({ ...config, headers: loop, titleCards: [], graphs: [], overviewTabs: [] }, fullOptions).tableRows[0].cells;
  for (const cells of [run(), run()]) { // the second run replays the kept plan
    assert.equal(cells.b.raw, '#CYCLE+1'); // B read A while A was waiting on B — the loop shows
    assert.equal(cells.a.raw, '#CYCLE+1+1');
    assert.equal(cells.c.raw, cells.d.raw * 2); // C after D, though listed first
  }
});

test('a kept result is counted by its size — lines × columns — so a whole year is never kept', async () => {
  const overview = await runCalculationTask('view', { config, rows, skuCosts, options, activeTabId: 'overview' });
  const ov = overview.resolved.overviews.overview;
  const cardTable = overview.resolved.tableRows.reduce((n, r) => n + Object.keys(r.cells).length, 0); // what the cards read
  assert.equal(viewCells(overview), ov.flatRows.length * (ov.headers.length + ov.levels.length) + cardTable);
  const detail = await runCalculationTask('view', { config, rows, skuCosts, options, activeTabId: 'detail' });
  assert.equal(viewCells(detail), detail.resolved.tableRows.reduce((n, r) => n + Object.keys(r.cells).length, 0));
  const txns = await runCalculationTask('view', { config, rows, skuCosts, options, transactions: true });
  assert.equal(viewCells(txns), txns.transactionResolved.packed.keys.length * txns.transactionResolved.headers.length);
  assert.equal(viewCells(null), 0);
});
