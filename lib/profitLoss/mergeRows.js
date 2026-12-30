import { readHeaderFromRow, normalizeOrderId, rowValueReader } from './resolveTemplate';
import { normHeader } from '@/data/platforms/canonical';
import { mergedSources, sourcesOf } from './rowSources';
import { hasOrderFile, orderFilesOf, orderPartOf, withFirstOrderDates } from './orderDates';
import { SIZE_KEY, rowIdentity, sameVariant as sameVariantBy, sizeReader, variantKey as variantKeyBy } from './rowIdentity';
import { rowOrderRef, rowTxnRef, sharedTransactionIds } from './rowsPayload';
import { isMyntraRow, myntraRepeatedRows, myntraStaleCopies } from './myntraRules';

// The upload that holds the rows saved in the user's account (loaded back on
// refresh) — DashboardWorkspace's restored slot. Always the OLDEST copy.
export const RESTORED_SLOT_ID = 'restored';

// Which raw sheet columns hold an AMOUNT — something that adds up (money, a
// quantity) rather than describes (a name, a date, a rate). Built from the
// template's Number headers: the columns each is mapped to, plus the header's
// own name / id (readHeaderFromRow matches those too). A percentage header is
// a rate, not an amount. → a `(columnName) => boolean` test for
// mergeUploadsAcrossSlots.
export function additiveColumnTest(headers) {
  const exact = new Set();
  const normalized = new Set();
  for (const h of headers || []) {
    if (h?.type !== 'number' || h.format === 'pct') continue;
    for (const col of h.mappedFrom?.sheetHeaders || (h.mappedFrom?.sheetHeader ? [h.mappedFrom.sheetHeader] : [])) exact.add(col);
    normalized.add(normHeader(h.name));
    normalized.add(normHeader(h.id));
  }
  if (!exact.size && !normalized.size) return () => false;
  return (col) => exact.has(col) || normalized.has(normHeader(col));
}

// A row's VARIANT — its SKU and its Size (rowIdentity.js: the template's
// Size header, else a sheet column named Size / Variant / Variation). Two
// rows of one Order Id + Transaction Id that differ in either are different
// items — a size S and a size M line — and are never merged, de-duped or
// saved over each other. An empty side matches anything (a Payment file with
// no size column still enriches its order's sized row).

// Merges two canonical rows that represent the SAME transaction seen in two
// different uploaded files for one marketplace — e.g. a Payment file's
// settlement row and an Order file's product/date row for the same Order
// Id (+ Transaction Id, when both sheets carry one). Used by
// DashboardWorkspace's canonicalRows so a mapped header finds its value no
// matter which of the two files it actually came from, instead of the two
// sheets staying as disconnected, half-empty rows.
//
// `meta` (every raw sheet column, keyed by its own header text — what
// resolveTemplate's readHeaderFromRow reads a mapped header's value from)
// is unioned first, `a`'s own keys winning on a clash since it's whatever
// has already been accumulated for this transaction. A handful of the
// canonical fields most likely to live on only ONE of the two sheets are
// then filled in from `b` wherever `a` doesn't already have something
// meaningful. Pure — returns a new object, mutates neither input.
//
// `describeOnly` is for when ONE row `b` is being spread across SEVERAL
// rows: only what describes the transaction is copied, never an amount —
// `b`'s money and its `isAdditive` columns go to a single one of those rows
// (a normal merge), or they'd be counted once per row.
export function mergeCanonicalRows(a, b, { describeOnly = false, isAdditive = () => false } = {}) {
  const fromB = describeOnly
    ? Object.fromEntries(Object.entries(b?.meta || {}).filter(([k]) => !isAdditive(k)))
    : (b?.meta || {});
  const mergedMeta = { ...fromB, ...(a?.meta || {}) };
  for (const [k, v] of Object.entries(fromB)) {
    if ((mergedMeta[k] == null || String(mergedMeta[k]).trim() === '') && v != null && String(v).trim() !== '') {
      mergedMeta[k] = v;
    }
  }

  const merged = {
    ...a,
    meta: mergedMeta,
    fees: { ...(a.fees || {}) },
    taxes: { ...(a.taxes || {}) },
  };
  // Which file › sheet each value came from (rowSources.js): `meta` keeps
  // one value per column name, so a column both sheets have with different
  // values keeps each sheet's own in `bySource` — what a header mapped to one
  // sheet's column reads.
  const provenance = mergedSources(a, b, Object.keys(fromB), { describeOnly });
  if (provenance === null) {
    delete merged.src;
    delete merged.srcs;
    delete merged.bySource;
  } else {
    Object.assign(merged, provenance);
  }

  const fillIfEmpty = (field) => {
    if ((merged[field] == null || merged[field] === '') && b[field] != null && b[field] !== '') {
      merged[field] = b[field];
    }
  };
  ['orderDate', 'settlementDate', 'productName', 'commissionRate', 'brand', 'company', 'settlementId'].forEach(fillIfEmpty);
  // A Review set on either sheet's row (data/fixedHeaders.js) carries over.
  if (!merged.review && b.review) {
    merged.review = b.review;
    merged.reviewReason = b.reviewReason;
  }
  // The costs written onto an order at upload (`skuCost` —
  // lib/profitLoss/skuCosts.js) are a price, not an amount: `a` keeps its
  // own, and takes from `b` only a cost it has none of — so an order that is
  // uploaded again keeps the price it already had.
  if (b.skuCost) merged.skuCost = { ...b.skuCost, ...(a.skuCost || {}) };

  if ((merged.sku === '—' || !merged.sku) && b.sku && b.sku !== '—') merged.sku = b.sku;
  // `b` is absorbed into this row and goes: a saved copy of it (its hub id,
  // and the copies it had taken over) must go from the account too, or it
  // came back on the next load and counted its money twice — a payment
  // saved before its Orders file, then joined to its order line (asked
  // 2026-12-24: 9 Nov payment ₹283.36 counted twice).
  const absorbed = [...(b.savedId && b.savedId !== a.savedId ? [b.savedId] : []), ...(b.replacesSavedIds || [])];
  if (absorbed.length) merged.replacesSavedIds = [...new Set([...(a.replacesSavedIds || []), ...absorbed])];
  if (describeOnly) return merged;

  if (!merged.grossSale && b.grossSale) merged.grossSale = b.grossSale;
  if (!merged.settlement && b.settlement) merged.settlement = b.settlement;
  if (!merged.shippingCredit && b.shippingCredit) merged.shippingCredit = b.shippingCredit;

  for (const k of Object.keys(merged.fees)) {
    if (!merged.fees[k] && b.fees?.[k]) merged.fees[k] = b.fees[k];
  }
  for (const k of Object.keys(merged.taxes)) {
    if (!merged.taxes[k] && b.taxes?.[k]) merged.taxes[k] = b.taxes[k];
  }

  return merged;
}

// The full cross-file match/merge + same-slot de-dupe DashboardWorkspace's
// canonicalRows runs — extracted here so anything else that needs the exact
// same result (the Sheet Debugger's "Merged" preview tab, currently) calls
// this instead of hand-copying the logic somewhere it could quietly drift
// out of sync. `uploads` = [{ slotId, mergeKey?, rows }] — `mergeKey`
// (one per sheet when a file's several sheets are read, see
// lib/profitLoss/ingest.js) wins over `slotId` as the "source" a row came
// from, so two sheets of one workbook match/merge by Order Id exactly like
// two separate files would. `rows` only need a `.meta`
// (or whatever readHeaderFromRow can already resolve a header against) to
// work; a full canonicalRow works too, `.meta` is all this function reads.
// `headers` (the template's own, optional) tells it which sheet columns are
// amounts — see additiveColumnTest.
//
// Rows of different files are one order when their Order Ids are the very
// same — nothing is taken off an Order Id (Meesho's "…_1" and "…_2" are two
// orders, each paid on its own). Before the Order Id + Transaction Id match,
// rows of one Order Id are joined across DIFFERENT sources, per order:
//   - some source has several rows (line items) → every source with exactly
//     ONE row is order-level data, absorbed into each of those line items —
//     never kept as its own separate line. What DESCRIBES the order (product,
//     dates, text columns) goes onto every line item; its AMOUNTS (settlement,
//     gross sale, fees, taxes, Number-header columns) go onto the first line
//     item only. Copying an amount onto every line item counted it once per
//     line — an order with two item rows and one payment row showed twice
//     the settlement.
//   - every source has exactly one row (e.g. an Orders file + a Payments
//     file, one row per order each) → the earliest-uploaded source's row is
//     kept and the others are absorbed into it. (Each used to pick the other
//     as "its" source, so BOTH rows were dropped.)
// Within the SAME source, Order Id alone never merges/collapses anything —
// only an identical Order Id + Transaction Id pair does; anything short of
// that is always kept as its own row.
// The same item uploaded AGAIN replaces its earlier copy instead of being
// added a second time. An item is the uniqueness hierarchy — Account Name +
// SKU + Size + Order Id (rowIdentity.js); two copies are the same item when
// their Transaction Ids agree (or one of them has none).
//
// A row replaces an earlier copy when that copy came from an EARLIER upload
// (a different file / a second upload of the same file — never another line
// of the same file, which is kept as it always was) and either
//  - both came from the same file slot (› sheet), or
//  - the copy is one saved in the account (RESTORED_SLOT_ID) that the same
//    slot built (or one saved before rows recorded where they came from).
// The new row wins on every value; the copy only fills what the new row
// has empty — so what another file (a Payments sheet) had merged into the
// saved copy is kept. A saved copy's hub id goes on the new row
// (`replacesSavedIds`) so the save can drop the old copy there too.
//
// A new row with no Transaction Id takes over only copies with none: one
// that has one (an order's Payment rows merged into it) is the order's
// settled copy, maybe one of several lines (Flipkart pays a sale and its
// offer on rows of their own) — taking it over swallowed the other lines.
// The cross-file merge below joins the new row to it instead.
//
// → the uploads again, the saved rows first (they are always the oldest),
// with replaced copies gone (and stale saved copies — staleSavedCopies).
// Untouched rows stay the same objects.
export function replaceEarlierCopies(uploads, { orderIdHeader, transactionIdHeader, readSize, sourceOf }) {
  const oldestFirst = [
    ...uploads.filter((u) => u.slotId === RESTORED_SLOT_ID).map((u) => withoutStaleCopies(u, { orderIdHeader, transactionIdHeader, readSize })),
    ...uploads.filter((u) => u.slotId !== RESTORED_SLOT_ID),
  ];
  // Myntra: a line an earlier upload already holds in full (myntraRules.js Rule 4).
  const repeated = myntraRepeatedRows(oldestFirst, myntraReaders({ orderIdHeader, transactionIdHeader, readSize }));
  const ordered = !repeated.size ? oldestFirst
    : oldestFirst.map((u) => (u.rows.some((r) => repeated.has(r)) ? { ...u, rows: u.rows.filter((r) => !repeated.has(r)) } : u));
  // Transaction Ids that several orders carry (Flipkart's NEFT ID — a bank
  // payout): one of them can't tell an item's lines apart (its sale and its
  // offer, paid on rows of their own), so a new row takes over the copy most
  // like it, not every copy with that id.
  const batchTxns = sharedTransactionIds(ordered.flatMap((u) => u.rows || []), orderIdHeader, transactionIdHeader);
  const groups = new Map(); // item key → [{ row, uid, upload, txn }]
  const swapped = new Map(); // a row → the row that took its copy over
  const dropped = new Set();
  const canReplace = (old, upload, row) => {
    if (sourceOf(old.upload) === sourceOf(upload)) return true;
    if (old.upload.slotId !== RESTORED_SLOT_ID) return false;
    const from = sourcesOf(old.row);
    return !from.length || !row.src || from.includes(row.src);
  };
  ordered.forEach((u, ui) => {
    const uid = u.id ?? `#${ui}`;
    for (const raw of u.rows) {
      const orderId = rowOrderRef(raw, orderIdHeader);
      if (!orderId) continue; // only an Order Id says two rows are one item
      const key = rowIdentity(raw, { orderId, size: readSize(raw) }).key;
      const txn = rowTxnRef(raw, transactionIdHeader) || '';
      const list = groups.get(key) || [];
      if (!groups.has(key)) groups.set(key, list);
      let copies = list.filter((e) => e.uid !== uid && (!e.txn || !txn || e.txn === txn) && canReplace(e, u, raw));
      // A row with no Transaction Id takes over only the copies with none
      // (see above).
      if (!txn) copies = copies.filter((e) => !e.txn);
      if (copies.length > 1 && txn && batchTxns.has(txnOf(raw, txn))) copies = [closestCopy(raw, copies)];
      if (!copies.length) { list.push({ row: raw, uid, upload: u, txn }); continue; }
      const row = mergeCanonicalRows(raw, copies[0].row);
      const savedIds = copies.flatMap((e) => [
        ...(e.upload.slotId === RESTORED_SLOT_ID && e.row.savedId ? [e.row.savedId] : []),
        ...(e.row.replacesSavedIds || []),
      ]);
      delete row.savedId; // a fresh row — its own hub id comes when it is saved
      if (savedIds.length) row.replacesSavedIds = [...new Set(savedIds)];
      else delete row.replacesSavedIds;
      for (const e of copies) dropped.add(e.row);
      swapped.set(raw, row);
      groups.set(key, [...list.filter((e) => !copies.includes(e)), { row, uid, upload: u, txn: txn || copies[0].txn }]);
    }
  });
  if (!swapped.size) return ordered;
  return ordered.map((u) => {
    const rows = u.rows.map((r) => swapped.get(r) || r).filter((r) => !dropped.has(r));
    return rows.length === u.rows.length && rows.every((r, i) => r === u.rows[i]) ? u : { ...u, rows };
  });
}

// "account␀txn" — how sharedTransactionIds (rowsPayload.js) names a batch id.
const txnOf = (row, txn) => `${String(row?.company ?? '').trim().toLowerCase()}\u0000${txn}`;

// Of an item's earlier copies, the one most like `row` (the most sheet
// values the same).
function closestCopy(row, copies) {
  const a = row?.meta || {};
  let best = copies[0];
  let bestScore = -1;
  for (const e of copies) {
    const b = e.row?.meta || {};
    let score = 0;
    for (const k in a) if (k in b && String(a[k] ?? '').trim() === String(b[k] ?? '').trim()) score += 1;
    if (score > bestScore) { best = e; bestScore = score; }
  }
  return best;
}

// How myntraRules.js Rule 4 reads and compares rows.
const myntraReaders = ({ orderIdHeader, transactionIdHeader, readSize }) => ({
  orderIdOf: (r) => rowOrderRef(r, orderIdHeader),
  txnOf: (r) => rowTxnRef(r, transactionIdHeader),
  sizeOf: readSize,
  holdsAll: holdsOwnSheet,
});

// Does `big` hold every value `small` has, read the way `small`'s own sheet
// is read from it: that sheet's own value where two sheets differ (bySource),
// else the shared one? Never one from each — a row mixed from two payments
// would then pass for both.
function holdsOwnSheet(big, small) {
  const own = sourcesOf(small).map((src) => big?.bySource?.[src]).filter(Boolean);
  const from = small?.bySource ? Object.values(small.bySource) : [];
  let any = false;
  for (const k in small?.meta || {}) {
    const text = String(small.meta[k] ?? '').trim();
    if (!text) continue;
    any = true;
    const kept = own.filter((o) => String(o[k] ?? '').trim() !== '');
    const values = kept.length ? kept.map((o) => String(o[k]).trim()) : [String(big?.meta?.[k] ?? '').trim()];
    const wanted = [text, ...from.map((o) => String(o[k] ?? '').trim()).filter(Boolean)];
    if (!values.some((v) => wanted.includes(v))) return false;
  }
  return any;
}

// Two rows holding the very same sheet values.
const sameValues = (a, b) => holdsAllOf(a, b) && holdsAllOf(b, a);

// Saved rows that are an older copy of another saved row: an order saved
// before it was paid (no Transaction Id — Flipkart's Order Report alone),
// then saved again once its Payment rows merged in. The paid copy has a
// key of its own (a Transaction Id now), so both stay in the account, and
// on every refresh the order showed twice. A saved row with no Transaction
// Id is that older copy when another saved row of the same item (Account
// Name + SKU + Size + Order Id) has a Transaction Id and every value the
// row holds, the same.
// The same goes for a payment saved before its Orders file came (no Size, so
// a key of its own): once a saved row of that order, SKU and Transaction Id
// has a Size and holds all of its values, it is the older copy — it used to
// come back on refresh and count the payment twice. → the upload without them (the same object when
// there are none).
function withoutStaleCopies(upload, { orderIdHeader, transactionIdHeader, readSize }) {
  const rows = upload.rows || [];
  const byItem = new Map(); // item key → [{ row, txn }]
  for (const row of rows) {
    const orderId = rowOrderRef(row, orderIdHeader);
    if (!orderId) continue;
    const key = rowIdentity(row, { orderId, size: readSize(row) }).key;
    if (!byItem.has(key)) byItem.set(key, []);
    byItem.get(key).push({ row, txn: rowTxnRef(row, transactionIdHeader) || '' });
  }
  const stale = new Set();
  const sized = new Map(); // account + SKU + order + transaction → the rows with a size
  const noSizeKey = (row, orderId, txn) => rowIdentity(row, { orderId, transactionId: txn, size: '', both: true }).key;
  const unsized = [];
  for (const list of byItem.values()) {
    for (const { row, txn } of list) {
      if (!txn) continue;
      const key = noSizeKey(row, rowOrderRef(row, orderIdHeader), txn);
      if (!readSize(row)) unsized.push({ row, key });
      else if (sized.has(key)) sized.get(key).push(row);
      else sized.set(key, [row]);
    }
  }
  const keepers = new Map(); // a kept row → the stale copies it stands for
  const markStale = (row, big) => {
    stale.add(row);
    if (!keepers.has(big)) keepers.set(big, []);
    keepers.get(big).push(row);
  };
  // Myntra has its own rule (myntraRules.js Rule 4): its Payment file has no
  // SKU, and its amount isn't in `settlement`, which samePayment goes by.
  for (const [row, big] of myntraStaleCopies(rows, myntraReaders({ orderIdHeader, transactionIdHeader, readSize }))) markStale(row, big);
  for (const { row, key } of unsized) {
    if (isMyntraRow(row)) continue;
    const big = (sized.get(key) || []).find((b) => holdsAllOf(b, row, { fromSource: true }) || samePayment(b, row));
    if (big) markStale(row, big);
  }
  for (const list of byItem.values()) {
    if (list.length < 2 || isMyntraRow(list[0].row)) continue;
    const paid = list.filter((e) => e.txn);
    if (!paid.length) continue;
    for (const e of list) {
      const big = e.txn ? null : paid.find((p) => holdsAllOf(p.row, e.row, { fromSource: true }));
      if (big) markStale(e.row, big.row);
    }
  }
  if (!stale.size) return upload;
  // The kept row carries the stale copies' hub ids, so its next save takes
  // them out of the account as well (rowsPayload.js `replaces`).
  const swap = new Map();
  for (const [big, copies] of keepers) {
    if (stale.has(big)) continue;
    const ids = copies.flatMap((c) => [...(c.savedId ? [c.savedId] : []), ...(c.replacesSavedIds || [])]).filter((id) => id !== big.savedId);
    if (ids.length) swap.set(big, { ...big, replacesSavedIds: [...new Set([...(big.replacesSavedIds || []), ...ids])] });
  }
  return { ...upload, rows: rows.filter((r) => !stale.has(r)).map((r) => swap.get(r) || r) };
}

// The same payment: a payment row saved before its Orders file came (no
// Size) and a saved row of that order, SKU and Transaction Id that has a Size
// and took that payment file's row in (it lists the file as one of its
// sources) — the same money. A text the two files write differently (the
// Orders CSV's "Women?s" for the Payment file's "Women’s") then no longer
// keeps the old copy alive.
function samePayment(big, small) {
  const a = Number(small?.settlement) || 0;
  const b = Number(big?.settlement) || 0;
  if (Math.abs(a - b) > 0.005) return false;
  const from = sourcesOf(small);
  if (!from.length) return false;
  const bigFrom = new Set([...sourcesOf(big), ...Object.keys(big?.bySource || {})]);
  return from.every((src) => bigFrom.has(src));
}

// Does row `big` hold every value `small` has (its sheet values, the same)?
// `fromSource`: a value the two files write differently (the Order Date)
// counts as held when `big` keeps it as `small`'s own sheet had it (bySource).
function holdsAllOf(big, small, { fromSource = false } = {}) {
  const kept = fromSource ? sourcesOf(small).map((src) => big?.bySource?.[src]).filter(Boolean) : [];
  const a = small?.meta || {};
  const b = big?.meta || {};
  let any = false;
  for (const k in a) {
    const v = a[k];
    if (v == null || String(v).trim() === '') continue;
    any = true;
    const text = String(v).trim();
    if (kept.some((own) => String(own[k] ?? '').trim() === text)) continue;
    if (!(k in b) || String(b[k] ?? '').trim() !== text) return false;
  }
  return any;
}

const ITEM_SUFFIX = /_\d+$/;

// Rows saved while "…_1" and "…_2" were still joined into one: the row of one
// item showing the other's Order Id, with the other's payment (its own
// `orderId` says _1, its Order Id column reads _2). Such a saved row goes once
// both items have rows of their own: the one it is, and the one it shows —
// that one holding the same payment (Transaction Id and settlement), so no
// money goes with it. Uploading the two files again puts it right, and it
// stays right on the next load. Until then its order goes on being joined the
// way it was saved (`joined` — or its payment, uploaded again alone, would
// count twice). → { uploads (the same ones when there is nothing to drop),
// joined: Set of "account␀order without its suffix" }.
function withoutMixedItems(uploads, orderIdHeader, transactionIdHeader, headers) {
  const readRow = rowValueReader(headers || []);
  const shownId = (r) => String((orderIdHeader ? readRow(orderIdHeader, r) : null) ?? '').trim();
  const ownId = (r) => String(r?.orderId ?? '').trim();
  const isMixed = (r) => {
    const own = ownId(r);
    if (!ITEM_SUFFIX.test(own)) return false;
    const shown = shownId(r);
    return own !== shown && ITEM_SUFFIX.test(shown) && normalizeOrderId(own) === normalizeOrderId(shown);
  };
  const mixed = new Set(uploads.filter((u) => u.slotId === RESTORED_SLOT_ID).flatMap((u) => u.rows.filter(isMixed)));
  const joined = new Set();
  if (!mixed.size) return { uploads, joined };
  const orderOf = (r, id) => `${String(r?.company ?? '').trim().toLowerCase()}\u0000${id}`;
  const payOf = (r, id) => `${orderOf(r, id)}\u0000${rowTxnRef(r, transactionIdHeader) || ''}\u0000${Number(r.settlement) || 0}`;
  const families = new Set([...mixed].map((r) => normalizeOrderId(ownId(r))));
  const have = new Set();
  for (const u of uploads) {
    for (const r of u.rows) {
      if (!families.has(normalizeOrderId(ownId(r))) || mixed.has(r)) continue;
      have.add(orderOf(r, ownId(r)));
      have.add(payOf(r, ownId(r)));
    }
  }
  const gone = (r) => mixed.has(r) && have.has(orderOf(r, ownId(r)))
    && (Number(r.settlement) ? have.has(payOf(r, shownId(r))) : have.has(orderOf(r, shownId(r))));
  for (const r of mixed) if (!gone(r)) joined.add(orderOf(r, normalizeOrderId(ownId(r))));
  return { uploads: uploads.map((u) => (u.slotId === RESTORED_SLOT_ID && u.rows.some(gone) ? { ...u, rows: u.rows.filter((r) => !gone(r)) } : u)), joined };
}

export function mergeUploadsAcrossSlots(allUploads, orderIdHeader, transactionIdHeader, headers = []) {
  const { uploads: rawUploads, joined } = withoutMixedItems(allUploads || [], orderIdHeader, transactionIdHeader, headers);
  const orderFiles = orderFilesOf((allUploads || []).flatMap((u) => u.rows || []), transactionIdHeader);
  const isAdditive = additiveColumnTest(headers);
  const readSize = sizeReader((headers || []).find((h) => h?.fixedKey === SIZE_KEY) || null, readHeaderFromRow);
  const batchTxns = sharedTransactionIds((rawUploads || []).flatMap((u) => u.rows || []), orderIdHeader, transactionIdHeader);
  const uploads = replaceEarlierCopies(rawUploads, { orderIdHeader, transactionIdHeader, readSize, sourceOf: (u) => u.mergeKey || u.slotId });
  const variantKey = (r) => variantKeyBy(r, readSize);
  const sameVariant = (a, b) => sameVariantBy(a, b, readSize);
  const sourceOf = (u) => u.mergeKey || u.slotId;
  const accountOf = (r) => String(r?.company ?? '').trim().toLowerCase();
  const keyFor = (r) => {
    let orderVal = orderIdHeader ? readHeaderFromRow(orderIdHeader, r) : null;
    if (!orderVal) orderVal = r.orderId || r.meta?.Order_ID || r.meta?.Sub_Order_ID || r.meta?.Merchant_Ref_No;

    let txnVal = transactionIdHeader ? readHeaderFromRow(transactionIdHeader, r) : null;
    if (!txnVal) txnVal = r.settlementId || r.meta?.Transaction_ID || r.meta?.Jio_Transaction_ID || r.meta?.Release_ID || r.meta?.Settlement_ID;

    const orderKey = orderVal != null && String(orderVal).trim() !== '' ? String(orderVal).trim() : null;
    const txnKey = txnVal != null && String(txnVal).trim() !== '' ? String(txnVal).trim() : null;
    if (!orderKey) return null;
    // Account Name is part of it: the same Order Id in two accounts is two
    // orders — never merged or de-duped into one.
    return { key: `${accountOf(r)}\u0000${txnKey ? `${orderKey}::${txnKey}` : orderKey}`, hasTxn: !!txnKey };
  };
  const rowOrderText = (r) => {
    const val = orderIdHeader ? readHeaderFromRow(orderIdHeader, r) : (r.orderId || r.meta?.Order_ID || r.meta?.Sub_Order_ID || r.meta?.Merchant_Ref_No);
    return val ? String(val).trim() : '';
  };
  // An Order Id is used exactly as the file has it: "…_1" and "…_2" are two
  // orders. (Only an order still saved mixed up is joined the way it was
  // saved, until both its files are uploaded again — withoutMixedItems.)
  const rowOrderNorm = (r) => {
    const id = rowOrderText(r);
    if (!id) return '';
    const whole = joined.size ? `${accountOf(r)}\u0000${normalizeOrderId(id)}` : '';
    return joined.has(whole) ? whole : `${accountOf(r)}\u0000${id}`;
  };

  const bySlotInGroup = new Map(); // order (rowOrderNorm) -> Map<slotId, rows[]>
  for (const u of uploads) {
    for (const r of u.rows) {
      const nk = rowOrderNorm(r);
      if (!nk) continue;
      if (!bySlotInGroup.has(nk)) bySlotInGroup.set(nk, new Map());
      const bySlot = bySlotInGroup.get(nk);
      if (!bySlot.has(sourceOf(u))) bySlot.set(sourceOf(u), []);
      bySlot.get(sourceOf(u)).push(r);
    }
  }
  // Enrichment plan per normalized group (see the header comment). A Map's
  // keys keep insertion order, so a group's first source = earliest upload.
  const enrichWith = new Map(); // row -> { rows: order-level rows merged into it, describeOnly }
  const consumed = new Set();
  // Two rows with a Transaction Id each, and not the same one, are two
  // payments — an order paid again in a later file (its return, a claim).
  // Neither is ever merged into the other: the second one's money was lost.
  const txnOfRow = (r) => rowTxnRef(r, transactionIdHeader) || '';
  const twoPayments = (a, b) => !!a && !!b && a !== b;
  for (const bySlot of bySlotInGroup.values()) {
    if (bySlot.size < 2) continue;
    const sources = [...bySlot.values()];
    const lineItems = sources.filter((rows) => rows.length > 1).flat();
    const singles = sources.filter((rows) => rows.length === 1).map((rows) => rows[0])
      .filter((s) => !lineItems.some((r) => twoPayments(txnOfRow(s), txnOfRow(r))));
    if (!singles.length) {
      // nothing order-level to spread
    } else if (lineItems.length) {
      for (const s of singles) consumed.add(s);
      lineItems.forEach((r, i) => enrichWith.set(r, { rows: singles, describeOnly: i > 0 }));
    } else {
      // One row per source: the earliest absorbs the others of the SAME
      // variant; a row of another size / SKU stays its own row.
      const [keep, ...rest] = singles;
      let txn = txnOfRow(keep);
      const others = rest.filter((s) => {
        if (!sameVariant(keep, s) || twoPayments(txn, txnOfRow(s))) return false;
        txn = txn || txnOfRow(s);
        return true;
      });
      for (const s of others) consumed.add(s);
      if (others.length) enrichWith.set(keep, { rows: others, describeOnly: false });
    }
    // An order with several orders-file lines (an exchange: the first piece and
    // the new one) and several payments: the first payment (lowest Transaction
    // Id) goes with the lines, whichever file came first; the others stay rows
    // of their own. (It used to depend on the upload order.)
    const all = sources.flat().filter((r) => !consumed.has(r));
    const lines = all.filter((r) => !txnOfRow(r) && !enrichWith.has(r) && hasOrderFile(r, orderFiles));
    const payments = all.filter((r) => txnOfRow(r) && !hasOrderFile(r, orderFiles));
    if (lines.length > 1 && payments.length && !all.some((r) => txnOfRow(r) && hasOrderFile(r, orderFiles))) {
      const first = payments.reduce((x, r) => (txnOfRow(r) < txnOfRow(x) ? r : x));
      const copies = payments.filter((r) => txnOfRow(r) === txnOfRow(first));
      // (Two different lines under one payout — a sale and its offer — can't
      // both go onto the lines: they stay as they are.)
      if (copies.every((r) => !enrichWith.has(r) && sameValues(r, first)) && lines.every((r) => sameVariant(r, first))) {
        for (const r of copies) consumed.add(r);
        lines.forEach((r, i) => enrichWith.set(r, { rows: [first], describeOnly: i > 0 }));
      }
    }
    // A later payment of an order whose earlier payment already has its
    // orders-file row merged in takes the order's description (Size, status,
    // date) from it — as it would had all the files come at once.
    const rows = sources.flat();
    const described = rows.filter((r) => txnOfRow(r) && hasOrderFile(r, orderFiles));
    if (!described.length || new Set(described.map(variantKey)).size > 1) continue;
    for (const r of rows) {
      if (consumed.has(r) || enrichWith.has(r) || !txnOfRow(r) || hasOrderFile(r, orderFiles) || !sameVariant(r, described[0])) continue;
      enrichWith.set(r, { rows: [orderPartOf(described[0], orderFiles)], describeOnly: true });
    }
  }

  // matchKey -> [{ row, slotId, hasTxn, from: Set of sources merged in }] —
  // several per key when an order's lines differ in size / SKU.
  const byKey = new Map();
  const entries = [];
  const kept = [];
  for (const u of uploads) {
    const src = sourceOf(u);
    for (const rawRow of u.rows) {
      if (consumed.has(rawRow)) continue;
      const plan = enrichWith.get(rawRow);
      const r = plan
        ? plan.rows.reduce((acc, s) => mergeCanonicalRows(acc, s, { describeOnly: plan.describeOnly, isAdditive }), rawRow)
        : rawRow;

      const k = keyFor(r);
      if (!k) { kept.push(r); continue; }

      const list = byKey.get(k.key) || [];
      if (!byKey.has(k.key)) byKey.set(k.key, list);
      // The same file: only a true duplicate (same Order Id + Transaction Id
      // AND same size / SKU) goes; any other line is its own row.
      // (A row another file already merged into counts as that file's too.)
      // Under a Transaction Id several orders carry (a NEFT ID — a payout),
      // the same ids don't make a duplicate — an item's sale and its offer
      // share them: only a row holding the very same values does.
      const batch = k.hasTxn && batchTxns.has(txnOf(r, rowTxnRef(r, transactionIdHeader)));
      const sameSource = list.find((e) => e.from.has(src)
        && (variantKey(e.row) === variantKey(r) || (e.slotId !== src && sameVariant(e.row, r)))
        && (!batch || sameValues(e.row, r)));
      if (!sameSource && batch && list.some((e) => e.from.has(src))) { kept.push(r); continue; }
      if (sameSource) {
        if (!k.hasTxn) kept.push(r);
        continue;
      }
      // Another file: merge into a row of the same variant that hasn't
      // taken a row from this file yet — never two sizes into one.
      const match = list.find((e) => !e.from.has(src) && sameVariant(e.row, r));
      if (match) {
        match.row = mergeCanonicalRows(match.row, r);
        match.from.add(src);
        continue;
      }
      const entry = { row: r, slotId: src, hasTxn: k.hasTxn, from: new Set([src]) };
      list.push(entry);
      entries.push(entry);
    }
  }
  // An order's date is its earliest Order Date — for Meesho, the Order File's
  // first (orderDates.js Rule 7).
  return withFirstOrderDates([...entries.map((e) => e.row), ...kept], orderIdHeader, headers || [], orderFiles);
}
