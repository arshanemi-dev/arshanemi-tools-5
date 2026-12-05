import { readFileSync } from 'node:fs';
const { parseAllTabs } = await import('@/lib/sheet/parseWorkbook');
const { ingestWorkbook } = await import('@/lib/profitLoss/ingest');
const { effectiveConfig, readingConfig } = await import('@/lib/profitLoss/effectiveConfig');
const { rowOverrideFor } = await import('@/lib/sheet/rowOverride');
const { marketplaceConfigOf } = await import('@/lib/profitLoss/versionMarketplaces');
const { runCalculationTask, orderReaders } = await import('@/lib/profitLoss/calculationTasks');
const { withFixedHeaders } = await import('@/data/fixedHeaders');
const { withSkuCosts, costsOncePerOrder } = await import('@/lib/profitLoss/skuCosts');
const { readHeaderFromRow, rowValueReader } = await import('@/lib/profitLoss/resolveTemplate');

const P = 'f:/Satyam_Workspace/arshanemi/arshanemi-admin-pannels/payment tamplate/';
const F = { 'Payment File': 'MEESHO ORDER PAYMENT REPORT/PAYMENT & ADS REPOST FREELAX.xlsx', 'Order File': 'MEESHO ORDER PAYMENT REPORT/Orders_2026-07-01_2026-07-31_2026-10-16_15_12-15_17_62512.csv' };
const live = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const global = withFixedHeaders(live.global);
const templates = (global.marketplaces || []).map((m) => ({ ...m, config: marketplaceConfigOf(m) }));
const mp = templates.find((m) => m.name === 'Meesho');
const { marketplaces, ...rest } = global;
const writeConfig = effectiveConfig(withFixedHeaders(rest), mp.config, live.headerGroups || null, mp.id);
const config = readingConfig(writeConfig, withFixedHeaders(rest), templates);

const uploads = [];
for (const slot of writeConfig.fileSlots) {
  const rel = F[slot.label.trim()]; if (!rel) { console.log('slot not fed:', slot.label); continue; }
  const file = new File([readFileSync(P + rel)], rel.split('/').pop());
  const res = ingestWorkbook(await parseAllTabs(file, rowOverrideFor(slot)), { slotDef: slot, config: writeConfig, tag: { brand: 'Nirmita', company: 'Meesho_Nirmita' }, fileName: file.name });
  for (const part of res.parts) uploads.push({ id: `${slot.id}:${part.sheetName}`, slotId: slot.id, mergeKey: res.parts.length > 1 ? `${slot.id}::${part.sheetName}` : slot.id, platform: part.platform, rows: part.rows });
  console.log('slot', slot.label, '→', res.parts.map((p) => `${p.sheetName}: ${p.rows.length} rows`).join(', '));
}
const H = config.headers;
const idx = await runCalculationTask('merge', { uploads, orderIdHeader: H.find((h) => h.id === 'hdr_order_id'), transactionIdHeader: H.find((h) => h.id === 'hdr_transaction_id'), headers: H });
const all = uploads.flatMap((u) => u.rows); const rows = idx.map((x) => (typeof x === 'number' ? all[x] : x));
const { stampSkuCosts, repriceRows, rowCostKey, boxCost, withSkuCostField, mergeSkuCosts } = await import('@/lib/profitLoss/skuCosts');
const { sizeReader } = await import('@/lib/profitLoss/rowIdentity');
const sheet = await runCalculationTask('skuCosts', { file: new File([readFileSync(process.argv[3])], 'sku-cost.xlsx') });
const costs = mergeSkuCosts({}, sheet.costs);
console.log('sheet costs keys:', Object.keys(costs).length);
const readSize = sizeReader(H.find((h) => h.fixedKey === "size"), readHeaderFromRow);
for (const k of Object.keys(costs)) costs[k] = { ...costs[k], otherExpense: 10 };
const uploaded = stampSkuCosts(rows, costs, null, readSize);
const { resolveTemplate } = await import('@/lib/profitLoss/resolveTemplate');
const { withSkuGst } = await import('@/lib/profitLoss/skuCosts');
const { gstReader } = await import('@/lib/profitLoss/calculationTasks');
const priced = costsOncePerOrder(withSkuGst(withSkuCosts(uploaded, costs, readSize), gstReader(config).gstOf), orderReaders(config));
const opts = { ads: { mode: 'percent', value: 0 }, platform: 'all', company: 'all', canonicalRows: priced, skuCostMap: {}, adsDays: null, tableRows: false };
const res = resolveTemplate(config, opts);
const A = res.aggregate;
for (const n of ['Meesho_All Orders', 'Meesho_Cancelled', 'Meesho_Dispatch Order', 'Meesho_RTO', 'Meesho_Customer Return', 'Meesho_Delivered', 'Meesho_Dispatched Office Expense', 'Dispatched Office Expense', 'Office Expense (Per Order)']) console.log(n.padEnd(34), A[n]);
// What it should be: each dispatched (not cancelled) order once × its Office Expense
const read = rowValueReader(H);
const off = H.find((h) => h.fixedKey === 'otherExpense'); const st = H.find((h) => h.name === 'Meesho_Status'); const oid = H.find((h) => h.id === 'hdr_order_id'); const tx = H.find((h) => h.id === 'hdr_transaction_id'); const da = H.find((h) => h.name === 'Meesho_Dispatch Amount');
const orders = new Map();
for (const r of priced) { const id = read(oid, r); if (!id) continue; const o = orders.get(id) || { statuses: new Set(), exp: 0, settled: false, sale: false }; const s = read(st, r); if (s) o.statuses.add(String(s)); const e = Number(read(off, r)); if (Number.isFinite(e)) o.exp += e; if (String(read(tx, r) ?? '').trim()) o.settled = true; if (Number(read(da, r))) o.sale = true; orders.set(id, o); }
const cancelled = (o) => [...o.statuses].some((s) => /^cancelled$/i.test(s));
const disp = [...orders.values()].filter((o) => !cancelled(o));
console.log('orders', orders.size, '| dispatched (not cancelled)', disp.length, '| their Office Expense', disp.reduce((a, o) => a + o.exp, 0));
console.log('dispatched but not paid yet (no Transaction-Id)', disp.filter((o) => !o.settled).length, '| their Office Expense', disp.filter((o) => !o.settled).reduce((a, o) => a + o.exp, 0));
console.log('dispatched, paid, but no Dispatch Amount', disp.filter((o) => o.settled && !o.sale).length);
console.log('cancelled orders', orders.size - disp.length, '| their Office Expense', [...orders.values()].filter(cancelled).reduce((a, o) => a + o.exp, 0));
const st2 = new Map(); for (const o of orders.values()) { const k = [...o.statuses].sort().join('+') || '(none)'; st2.set(k, (st2.get(k) || 0) + 1); } console.log('statuses', Object.fromEntries(st2));
const exps = new Map(); for (const r of priced) { const e = r.skuCost?.otherExpense; exps.set(e, (exps.get(e) || 0) + 1); } console.log('office expense values on rows', Object.fromEntries(exps));
const TRY = {
  F1: 'IF(COUNT([Account Name], "Meesho*") > 0, SUM([Office Expense (Per Order)], [Account Name], "Meesho*") - SUM([Office Expense (Per Order)], [Account Name], "Meesho*", [Meesho_Status], "Cancelled"), 1/0)',
  F2: 'IF(COUNT([Account Name], "Meesho*") > 0, SUM([Office Expense (Per Order)], [Account Name], "Meesho*", [Meesho_Status], "<>Cancelled"), 1/0)',
};
for (const [k, f] of Object.entries(TRY)) {
  const cfg2 = { ...config, headers: config.headers.map((h) => (h.name === 'Meesho_Dispatched Office Expense' ? { ...h, formula: f } : h)) };
  const A2 = resolveTemplate(cfg2, opts).aggregate;
  console.log(k, A2['Meesho_Dispatched Office Expense'], '| main', A2['Dispatched Office Expense']);
}
// orders whose cost row isn't the cancelled one though the order is cancelled, and dispatched orders whose cost row has no status
const st3 = H.find((h) => h.name === 'Meesho_Status');
let miss = 0, blankCostRow = 0;
const byOrder = new Map(); for (const r of priced) { const id = read(oid, r); if (!id) continue; (byOrder.get(id) || byOrder.set(id, []).get(id)).push(r); }
for (const list of byOrder.values()) { const c = list.some((r) => /^cancelled$/i.test(String(read(st3, r) ?? ''))); const costRow = list.find((r) => Number.isFinite(r.skuCost?.otherExpense)); if (!costRow) continue; const s = String(read(st3, costRow) ?? ''); if (c && !/^cancelled$/i.test(s)) miss++; if (!c && !s.trim()) blankCostRow++; }
console.log('cancelled orders whose cost sits on a not-cancelled row:', miss, '| dispatched orders whose cost row has no status:', blankCostRow);
