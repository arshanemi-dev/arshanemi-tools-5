import test from 'node:test';
import assert from 'node:assert/strict';
import { isOwnIdHeader, resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { tableTotals } from '../lib/profitLoss/tableTotals.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// SKU1 sold in 2 accounts × 4 sizes, 3 orders each → 24 sheet rows.
const rows = [];
for (const company of ['Meesho_A', 'Meesho_B']) {
  for (const size of ['S', 'M', 'L', 'XL']) {
    for (let o = 1; o <= 3; o += 1) {
      rows.push({ rowId: `${company}-${size}-${o}`, company, sku: 'SKU1', platform: 'meesho', orderDate: '2026-11-01', orderId: `${company}-${size}-${o}`, meta: { Size: size } });
    }
  }
}
const H = {
  sku: { id: 'hdr_sku', name: 'SKU', type: 'text', primitive: 'sku' },
  size: { id: 'hdr_size', name: 'Size', type: 'text', fixedKey: 'size' },
  order: { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text' },
};
const config = (levels, shown) => ({
  headers: [H.sku, H.size, H.order],
  overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: levels, headerIds: shown }],
});
const leaves = (nodes) => nodes.flatMap((n) => (n.children?.length ? leaves(n.children) : [n]));

test('Level SKU, Size not shown → one row per account, every size added up', () => {
  const ov = resolveTemplate(config(['hdr_sku'], []), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 2);
  assert.ok(ov.tree.every((n) => !n.children.length));
  assert.ok(ov.tree.every((n) => n.rowCount === 12));
});

test('Level SKU, Size column shown → 1 × 4 sizes × 2 accounts = 8 plain rows', () => {
  const ov = resolveTemplate(config(['hdr_sku'], ['hdr_size']), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 8);
  assert.ok(ov.tree.every((n) => n.rowCount === 3));
});

test('Levels SKU → Size → dropdowns, 8 leaves', () => {
  const ov = resolveTemplate(config(['hdr_sku', 'hdr_size'], []), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 2); // SKU1 per account
  assert.equal(leaves(ov.tree).length, 8);
});

test('Levels SKU → Order Id (Size not a level) → one SKU dropdown per account + size, each with only its own orders', () => {
  const ov = resolveTemplate(config(['hdr_sku', RESERVED_HEADER_IDS.orderId], ['hdr_size']), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 8); // 2 accounts × 4 sizes
  for (const n of ov.tree) {
    assert.equal(n.value, 'SKU1'); // Size column is shown → not repeated in the label
    assert.equal(n.cells.hdr_size.raw, n.children[0].cells.hdr_size.raw); // one size per SKU row
    assert.equal(n.children.length, 3); // that size's 3 orders
    assert.equal(n.fields.size, n.cells.hdr_size.raw); // the price boxes' size
    assert.ok(n.children.every((c) => c.fields.size === n.fields.size)); // inherited below
    assert.ok(n.children.every((c) => c.children.length === 0));
  }
});

test('a custom "SKU ID" header (mapped to the sheet, not the built-in SKU) as Level 1 is still split per size', () => {
  const skuId = { id: 'hdr_sku_id', name: 'SKU ID', type: 'text' };
  const withCol = rows.map((r) => ({ ...r, meta: { ...r.meta, 'SKU ID': r.sku } }));
  const cfg = {
    headers: [skuId, H.size, H.order],
    overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: ['hdr_sku_id', RESERVED_HEADER_IDS.orderId], headerIds: ['hdr_size'] }],
  };
  const ov = resolveTemplate(cfg, { canonicalRows: withCol }).overviews.ov;
  assert.equal(ov.tree.length, 8); // 2 accounts × 4 sizes, not one SKU row with every size
  assert.ok(ov.tree.every((n) => n.children.length === 3 && !String(n.cells.hdr_size.raw).includes(',')));
});

test('Size column not shown → not split by size, the label stays the SKU', () => {
  const ov = resolveTemplate(config(['hdr_sku', RESERVED_HEADER_IDS.orderId], []), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 2); // one per account
  assert.ok(ov.tree.every((n) => n.value === 'SKU1' && n.children.length === 12));
});

test('Level Order Id only, SKU / Size not shown → one row per order, no SKU in its name', () => {
  const two = [
    { rowId: 'a', company: 'A', sku: 'SKU1', platform: 'meesho', orderDate: '2026-11-01', orderId: 'O1', meta: { Size: 'S' } },
    { rowId: 'b', company: 'A', sku: 'SKU2', platform: 'meesho', orderDate: '2026-11-01', orderId: 'O1', meta: { Size: 'M' } },
  ];
  const ov = resolveTemplate(config([RESERVED_HEADER_IDS.orderId], []), { canonicalRows: two }).overviews.ov;
  assert.deepEqual(ov.tree.map((n) => n.value), ['O1']);
  assert.equal(ov.tree[0].rowCount, 2);
});

test('a row with no value at a level ("(No Order Id)") is hidden', () => {
  const some = [
    { rowId: 'a', company: 'A', sku: 'SKU1', platform: 'meesho', orderDate: '2026-11-01', orderId: 'O1', meta: {} },
    { rowId: 'b', company: 'A', sku: 'SKU2', platform: 'meesho', orderDate: '2026-11-01', orderId: '', meta: {} },
  ];
  const ov = resolveTemplate(config([RESERVED_HEADER_IDS.orderId], []), { canonicalRows: some }).overviews.ov;
  assert.deepEqual(ov.tree.map((n) => n.value), ['O1']);
});

test('an order not paid yet stays in the table: its Total is the Title Card\'s number', () => {
  const txn = { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction-Id', type: 'text' };
  const all = { id: 'hdr_all', name: 'All Orders', type: 'formula', format: 'int', formula: `COUNTUNIQUE([${H.order.name}])` };
  const row = (id, settlementId, sku = 'SKU1') => ({ rowId: id, company: 'A', sku, platform: 'meesho', orderDate: '2026-10-01', orderId: id, settlementId, meta: {} });
  const list = [row('O1', 'T1'), row('O2', ''), row('O3', '', 'SKU2'), row('O4', 'T4', '—'), row('O5', '', '—'), { ...row('', ''), rowId: 'x' }]; // O4: paid, no SKU · O5: neither · the last: no order, no transaction
  const base = config(['hdr_sku', RESERVED_HEADER_IDS.orderId, txn.id], ['hdr_all']);
  const cfg = { ...base, headers: [...base.headers.filter((h) => h.id !== txn.id), txn, all] };
  const r = resolveTemplate(cfg, { canonicalRows: list });
  assert.equal(r.aggregate['All Orders'], 5);
  assert.equal(tableTotals(cfg.headers, r.overviews.ov.tree, ['hdr_all']).hdr_all.raw, 5);
  const orders = r.overviews.ov.tree.flatMap((n) => n.children);
  assert.deepEqual(orders.map((n) => [n.value, n.children.length]), [['O4', 1], ['O5', 0], ['O1', 1], ['O2', 0], ['O3', 0]]); // unpaid: nothing more to open
});

test('Order Id shown → split per order too (24 rows)', () => {
  const ov = resolveTemplate(config(['hdr_sku'], [RESERVED_HEADER_IDS.orderId]), { canonicalRows: rows }).overviews.ov;
  assert.equal(ov.tree.length, 24);
});

// ── a line's own id column (Site Id) ──────────────────────────────────────
// Flipkart's Settled Transaction Report: payout NEFT1 = 3 order lines + 2 Ads
// lines of campaign C1 + 1 Ads line of C2 + 1 Storage line (listing L1);
// payout NEFT2 = 1 order line + 1 Ads line of C1. Order lines have no Site
// Id (their Order-Id is their id), Ads / Storage lines no Order-Id.
const S = {
  txn: { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction-Id', type: 'text' },
  order: { id: RESERVED_HEADER_IDS.orderId, name: 'Order-Id', type: 'text' },
  siteId: { id: 'hdr_site_id', name: 'Site Id', type: 'text' },
  siteType: { id: 'hdr_site_type', name: 'Site Type', type: 'text' },
  amount: { id: 'hdr_site_amount', name: 'Site Amount', type: 'number', format: 'money' },
};
const siteLine = (rowId, txn, { order = '', site = '', type, amount }) => ({
  rowId, company: 'Flipkart_A', sku: order ? 'SKU1' : '', platform: 'flipkart', orderDate: '2026-11-01',
  orderId: order || `NONORDER:${rowId}`,
  meta: { 'Transaction-Id': txn, 'Site Id': site, 'Site Type': type, 'Site Amount': amount },
});
const siteLines = [
  siteLine('o1', 'NEFT1', { order: 'OI1', type: 'Orders-Order item ID', amount: 100 }),
  siteLine('o2', 'NEFT1', { order: 'OI2', type: 'Orders-Order item ID', amount: 200 }),
  siteLine('o3', 'NEFT1', { order: 'OI3', type: 'Orders-Order item ID', amount: 300 }),
  siteLine('a1', 'NEFT1', { site: 'C1', type: 'Ads-Campaign ID', amount: -10 }),
  siteLine('a2', 'NEFT1', { site: 'C1', type: 'Ads-Campaign ID', amount: -5 }),
  siteLine('a3', 'NEFT1', { site: 'C2', type: 'Ads-Campaign ID', amount: -7 }),
  siteLine('s1', 'NEFT1', { site: 'L1', type: 'Storage_Recall-Listing ID', amount: -3 }),
  siteLine('o4', 'NEFT2', { order: 'OI4', type: 'Orders-Order item ID', amount: 400 }),
  siteLine('a4', 'NEFT2', { site: 'C1', type: 'Ads-Campaign ID', amount: -20 }),
];
const siteConfig = (shown) => ({
  headers: Object.values(S),
  overviewTabs: [{ id: 'ov', name: 'Site Settlement', hierarchyHeaderIds: [S.txn.id], headerIds: shown }],
});
const siteRows = (ov) => ov.tree.map((n) => [n.value, n.cells.hdr_site_id.raw ?? '', n.rowCount]);

test('Level Transaction-Id + a Site Id column → one row per Transaction-Id + Site Id (orders on one row), never "C1, C2" in a cell', () => {
  const ov = resolveTemplate(siteConfig([S.siteId.id, S.siteType.id, S.amount.id]), { canonicalRows: siteLines }).overviews.ov;
  const got = siteRows(ov).sort((a, b) => `${a[0]}|${a[1]}`.localeCompare(`${b[0]}|${b[1]}`));
  assert.deepEqual(got, [
    ['NEFT1', '', 3], ['NEFT1', 'C1', 2], ['NEFT1', 'C2', 1], ['NEFT1', 'L1', 1],
    ['NEFT2', '', 1], ['NEFT2', 'C1', 1],
  ]);
  // Plain rows named by their Transaction-Id only (the Site Id has its own column), each with one Site Type.
  assert.ok(ov.tree.every((n) => n.item && !n.children.length && ['NEFT1', 'NEFT2'].includes(n.value)));
  assert.ok(ov.tree.every((n) => !String(n.cells.hdr_site_type.raw ?? '').includes(',')));
  // Nothing lost: the rows still add up to every line.
  assert.equal(ov.tree.reduce((s, n) => s + n.rowCount, 0), siteLines.length);
  assert.equal(new Set(ov.tree.map((n) => n.key)).size, ov.tree.length);
});

test('Site Id column without Site Id values (only orders) → one row per Transaction-Id, as before', () => {
  const orders = siteLines.filter((r) => r.rowId.startsWith('o'));
  const ov = resolveTemplate(siteConfig([S.siteId.id, S.amount.id]), { canonicalRows: orders }).overviews.ov;
  assert.deepEqual(siteRows(ov), [['NEFT1', '', 3], ['NEFT2', '', 1]]);
  assert.ok(ov.tree.every((n) => !n.item));
});

test('Site Id + Order-Id columns → each order on a row of its own, each Site Id on its own', () => {
  const ov = resolveTemplate(siteConfig([S.siteId.id, S.order.id, S.amount.id]), { canonicalRows: siteLines }).overviews.ov;
  const neft1 = ov.tree.filter((n) => n.value === 'NEFT1');
  // 3 orders + the Ads / Storage lines — a non-order line has its own made-up order id, so each is a row.
  assert.equal(neft1.length, 7);
  assert.ok(ov.tree.every((n) => n.rowCount === 1));
});

test('no Site Id column → the old way: one row per Transaction-Id', () => {
  const ov = resolveTemplate(siteConfig([S.siteType.id, S.amount.id]), { canonicalRows: siteLines }).overviews.ov;
  assert.deepEqual(ov.tree.map((n) => [n.value, n.rowCount]), [['NEFT1', 7], ['NEFT2', 2]]);
});

test('Site Id as a level → a dropdown per Transaction-Id (lines with no Site Id hidden, as any level blank)', () => {
  const cfg = { headers: Object.values(S), overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: [S.txn.id, S.siteId.id], headerIds: [S.amount.id] }] };
  const ov = resolveTemplate(cfg, { canonicalRows: siteLines }).overviews.ov;
  assert.deepEqual(ov.tree.map((n) => [n.value, n.children.map((c) => c.value)]), [['NEFT1', ['C1', 'C2', 'L1']], ['NEFT2', ['C1']]]);
});

test('a marketplace copy of Order-Id shown on a SKU tab does not split it (one row per SKU stays)', () => {
  const copy = { id: 'hdr_mo', name: 'Meesho_Order-Id', type: 'text', marketplaceLink: { marketplaceId: 'mp_m', headerId: RESERVED_HEADER_IDS.orderId } };
  const cfg = { headers: [H.sku, H.size, H.order, copy], overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: ['hdr_sku'], headerIds: ['hdr_mo'] }] };
  const withCopy = rows.map((r) => ({ ...r, meta: { ...r.meta, 'Meesho_Order-Id': r.orderId } }));
  const ov = resolveTemplate(cfg, { canonicalRows: withCopy }).overviews.ov;
  assert.equal(ov.tree.length, 2); // one per account, as without it
});

test('isOwnIdHeader: a Text header of the admin named "… Id"', () => {
  const sku = { id: 'hdr_sku', name: 'SKU ID', type: 'alphanumeric', primitive: 'sku' };
  const site = { id: 'hdr_site', name: 'Site Id', type: 'text' };
  const all = [sku, site, H.order];
  const yes = [site, { name: 'SiteId', type: 'text' }, { name: 'UPI ID', type: 'alphanumeric' }, { name: 'Flipkart_Site Id', type: 'text', marketplaceLink: { headerId: 'hdr_site' } }];
  const no = [
    sku, { name: 'Paid', type: 'text' }, { name: 'Status', type: 'text' }, { name: 'Site Id', type: 'number' },
    { id: RESERVED_HEADER_IDS.orderId, name: 'Order-Id', type: 'text' }, { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction-Id', type: 'text' },
    { name: 'Low Settlement Order-Id', type: 'text', fixedKey: 'lowSettlementOrderId' },
    { name: 'Meesho_Order-Id', type: 'text', marketplaceLink: { headerId: RESERVED_HEADER_IDS.orderId } },
    { name: 'Meesho_SKU ID', type: 'alphanumeric', marketplaceLink: { headerId: 'hdr_sku' } },
    // A SKU header that isn't the built-in one (no primitive) — by its name.
    { name: 'SKU ID', type: 'alphanumeric' }, { name: 'Flipkart_SKU ID', type: 'alphanumeric', marketplaceLink: { headerId: 'hdr_plain_sku' } },
  ];
  for (const h of yes) assert.equal(isOwnIdHeader(h, all), true, h.name);
  for (const h of no) assert.equal(isOwnIdHeader(h, all), false, `${h.name} (${h.type})`);
});
