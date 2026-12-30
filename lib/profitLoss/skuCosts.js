import { ORDER_COST_KEYS, SKU_COST_FIELDS, normName } from '@/data/fixedHeaders';
import { STATUS, classifyStatus, parseNumberish } from '@/data/platforms/canonical';
import { autoSize, sizeMatchKey } from './rowIdentity';
import { accountInMarketplace } from './brands';
import { flipkartCostStatus, isFlipkartRow } from './flipkartRules';

// Per-SKU costs — what the four fixed cost headers (data/fixedHeaders.js
// SKU_COST_FIELDS: Product Cost, Product GST In, Final Product Cost,
// Office Expense (Per Order)) show on the dashboard.
//
// Two things, kept apart:
//  - A SKU's DEFAULT costs, one record per SKU:
//      { [sku]: { cogs, costGst, finalCost, otherExpense } }   (numbers; a
//      field with no value is simply absent)
//    Filled from the SKU Cost sheet (lib/sheet/skuCostTemplate.js writes it,
//    parseSkuCostSheet in lib/sheet/parseWorkbook.js reads it back) or typed
//    straight into the table — each cost header's own column is an input on
//    a SKU's row (components/dashboard/CostCell.jsx). Kept per user in the
//    hub's profit_loss_sku_costs table (lib/profitLoss/useSkuCosts.js).
//  - An ORDER's own costs, `row.skuCost` — the same record shape, on the
//    canonical row and saved with it. Its SKU's default is written onto an
//    order when the order is uploaded (stampSkuCosts). Editing a default
//    afterwards (a box, the fill handle, an uploaded SKU Cost sheet) prices
//    the orders it covers again (repriceRows) — an order with a more exact
//    price of its own (its size's, its account's) keeps that. An order
//    uploaded before its SKU had a default carries none and shows the SKU's
//    default as it stands (withSkuCosts) until the next upload of that SKU
//    writes it on.
// All pure.

const FIELD_KEYS = SKU_COST_FIELDS.map((f) => f.key);
// The fields that hold text (the Master SKU), not a cost.
const TEXT_KEYS = new Set(SKU_COST_FIELDS.filter((f) => f.type === 'text').map((f) => f.key));
export const isTextCostField = (field) => TEXT_KEYS.has(field);
const MAX_TEXT = 255; // the hub's master_sku column
// Does `v` count as a value for this field — a number for a cost, non-blank
// text for a text field?
const hasValue = (field, v) => (TEXT_KEYS.has(field) ? typeof v === 'string' && v.trim() !== '' : Number.isFinite(v));

// Does this header's value equal the row's SKU — so a table / Overview level
// keyed on it has SKUs for rows and gets the SKU input boxes (Master SKU,
// the costs)? The built-in Sku Name header (primitive 'sku'), or a Formula
// that is nothing but a copy of one: "[Sku Name]", "=[Sku Name]", "Sku Name"
// (formula.js passes such a formula's value through exactly — "SKU ID").
const SKU_COPY_RE = /^=?\s*\[?\s*([^[\]]+?)\s*\]?\s*$/;
export function isSkuHeader(header, headers = [], seen = new Set()) {
  if (!header) return false;
  if (header.primitive === 'sku') return true;
  if (header.type !== 'formula' || !header.formula || seen.has(header.id)) return false;
  const m = SKU_COPY_RE.exec(String(header.formula));
  if (!m) return false;
  const name = m[1].toLowerCase();
  const target = headers.find((h) => String(h.name ?? '').trim().toLowerCase() === name);
  return !!target && isSkuHeader(target, headers, new Set(seen).add(header.id));
}

// ── SKU + Account Name ────────────────────────────────────────────────────
// A cost (or Master SKU) is kept for a SKU across ALL accounts — key = the
// SKU itself, what every cost saved before this is — or for a SKU in ONE
// Account Name (the upload's Market Place_Brand, `row.company`) — key =
// SKU + an invisible separator + the account. An order is priced with its
// own account's value where there is one, else its SKU's (underlay).
const ACCOUNT_SEP = String.fromCharCode(31); // unit separator, never typed in a SKU

// ── SKU + Size ────────────────────────────────────────────────────────────
// A price can also be for ONE size of a SKU (rowIdentity.js — SKU + Size is
// one item). Kept, and saved to the hub, under the SKU code "SKU [Size: M]"
// (the hub stores it as any other SKU — nothing changes server side). An
// order is priced with the most exact one there is — see priceKeys.
const SIZE_TAG = / \[Size: ([^\]]*)\]$/;
export const variantSku = (sku, size = '') => {
  const s = sizeMatchKey(size);
  const code = String(sku ?? '');
  return s ? `${code} [Size: ${s}]` : code;
};
function splitVariant(code) {
  const m = SIZE_TAG.exec(code);
  return m ? { sku: code.slice(0, m.index), size: m[1] } : { sku: code, size: '' };
}

export const costKey = (sku, account = '', size = '') => {
  const code = variantSku(sku, size);
  const a = String(account ?? '').trim();
  return a ? `${code}${ACCOUNT_SEP}${a}` : code;
};
// → { code (the SKU as saved: with its size), sku, size, accountName }.
export function costKeyParts(key) {
  const k = String(key ?? '');
  const at = k.indexOf(ACCOUNT_SEP);
  const code = at === -1 ? k : k.slice(0, at);
  return { code, ...splitVariant(code), accountName: at === -1 ? '' : k.slice(at + 1) };
}
// The hub's item for one key: { sku, accountName?, ...fields }.
export function costItem(key, fields = {}) {
  const { code, accountName } = costKeyParts(key);
  return accountName ? { sku: code, accountName, ...fields } : { sku: code, ...fields };
}
// The key a table row's input box edits: its account's when the row is one
// Account Name, else the SKU's for every account ("Multiple" — a row
// spanning several — or none); and its size's when it has one.
export const MULTIPLE_ACCOUNTS = 'Multiple'; // resolveTemplate companyLabel
const oneAccount = (company) => (company && company !== MULTIPLE_ACCOUNTS ? company : '');
export const rowCostKey = (sku, company, size = '') => costKey(sku, oneAccount(company), size);

// Where an order's price is looked up, most exact first: its account + its
// size → its size in every account → its account → the SKU.
export function priceKeys(sku, company = '', size = '') {
  const a = oneAccount(company);
  const keys = [];
  if (sizeMatchKey(size)) { if (a) keys.push(costKey(sku, a, size)); keys.push(costKey(sku, '', size)); }
  if (a) keys.push(costKey(sku, a));
  keys.push(costKey(sku));
  return keys;
}
// What a cost / rate box shows, always as a value, never a light-grey
// stand-in: its own key's saved value, else the one its orders fall back to
// (the next key down: the SKU's for every size, every account). Nothing
// saved: a rate (Product GST %) shows the one its orders read from the
// marketplace file (`fileRate` — fileRateOf), which IS their GST %; a cost
// (Product Cost) shows nothing — the box's "—" — the price its orders carry
// from an upload isn't a saved cost.
// → { value, from, file } — `from` = the key it is saved under, '' when
// none; `file` = the value is the marketplace file's.
const RATE_KEYS = new Set(SKU_COST_FIELDS.filter((f) => f.rate).map((f) => f.key));
export function boxCost(costs, key, sku, company, size, field, fileRate = null) {
  if (hasValue(field, costs?.[key]?.[field])) return { value: costs[key][field], from: key, file: false };
  const keys = priceKeys(sku, company, size);
  for (const k of keys.slice(keys.indexOf(key) + 1)) {
    if (hasValue(field, costs?.[k]?.[field])) return { value: costs[k][field], from: k, file: false };
  }
  // Nothing saved for the SKU itself: its Master SKU's (masterCosts below).
  if (!TEXT_KEYS.has(field)) {
    const master = masterCodeOf(costs, masterOf(costs, keys, sku));
    if (master) {
      for (const k of priceKeys(master, company, size)) {
        if (hasValue(field, costs?.[k]?.[field])) return { value: costs[k][field], from: k, file: false };
      }
    }
  }
  if (RATE_KEYS.has(field) && fileRate != null) return { value: fileRate, from: '', file: true };
  return { value: undefined, from: '', file: false };
}

// ── Master SKU ────────────────────────────────────────────────────────────
// One product is often sold under another SKU code on each marketplace (or
// each colour / pack is its own code) — its Master SKU box says which master
// it belongs to. A SKU with no price of its own takes its Master SKU's:
// type the cost once, on the master, and every SKU under it is priced. Only
// what the SKU has no value for (in any of its priceKeys); one step only (a
// master's own master isn't followed); the Master SKU text itself isn't
// copied. The master is matched with any upper / lower case.
// `keys` = the SKU's priceKeys — the first that has a Master SKU gives it.
function masterOf(costs, keys, sku) {
  for (const k of keys) {
    const m = costs?.[k]?.masterSku;
    if (typeof m === 'string' && m.trim() && m.trim().toLowerCase() !== String(sku ?? '').trim().toLowerCase()) return m.trim();
  }
  return null;
}
// The master as its costs are saved: the same text, else the saved SKU it
// is in another case ("abc-1" typed, "ABC-1" priced). null: none saved.
function masterCodeOf(costs, master) {
  if (!master || !costs) return null;
  const want = master.toLowerCase();
  let found = null;
  for (const k of Object.keys(costs)) {
    const code = costKeyParts(k).sku;
    if (code === master) return master;
    if (!found && code.trim().toLowerCase() === want) found = code;
  }
  return found;
}
// Is the saved key `from` (boxCost) another SKU's — the Master SKU's?
const isMasterKey = (key, from) => !!from && costKeyParts(from).sku !== costKeyParts(key).sku;

// Rows (already through underlay) with what their Master SKU's price adds:
// each row's master is the Master SKU it now carries. Same array back when
// no row takes anything.
function masterCosts(rows, costs, readSize) {
  if (!costs || !Object.values(costs).some((rec) => typeof rec?.masterSku === 'string' && rec.masterSku.trim())) return rows;
  const codes = new Map(); // master as typed → as saved
  let changed = false;
  const out = rows.map((r) => {
    const m = r?.skuCost?.masterSku;
    if (typeof m !== 'string' || !m.trim() || m.trim().toLowerCase() === String(r.sku ?? '').trim().toLowerCase()) return r;
    if (!codes.has(m)) codes.set(m, masterCodeOf(costs, m.trim()));
    const master = codes.get(m);
    if (!master) return r;
    let next = r;
    for (const k of priceKeys(master, r.company, readSize(r))) {
      if (Object.hasOwn(costs, k)) next = underlaid(next, costs[k]);
    }
    if (next !== r) changed = true;
    return next;
  });
  return changed ? out : rows;
}

// Is `text` (typed in a box) the value `value` — the same number ("5%" is
// 5), or the same text? A box showing a value saved for another line, typed
// again as it is, saves nothing: a copy under this line's key would stop
// that line following the other one.
export function sameTyped(text, value) {
  const t = String(text ?? '').trim();
  if (typeof value === 'string') return t === value.trim();
  const n = Number(t.replace(/\s*%$/, ''));
  return t !== '' && Number.isFinite(n) && n === value;
}

// The box's tooltip: where its value is saved, or — nothing saved — what
// its orders use now (`fileRate` — fileRateOf). Plain words.
export function boxHint(field, key, from, fileRate = null) {
  const rate = field === 'gstPct';
  const what = rate ? 'GST %' : TEXT_KEYS.has(field) ? 'Master SKU' : 'price';
  if (from && from === key) return TEXT_KEYS.has(field) ? 'Saved Master SKU for this SKU' : `Saved ${what} — changing it recalculates this SKU’s orders`;
  if (isMasterKey(key, from)) return `${what === 'price' ? 'Price' : what} of its Master SKU ${costKeyParts(from).sku} — type here to save one for this SKU only`;
  if (from) {
    const { size, accountName } = costKeyParts(from);
    return `Saved ${what} for this SKU (${size ? `size ${size}` : 'every size'}, ${accountName || 'every account'}) — type here to save one for this line only`;
  }
  if (fileRate == null) return `Nothing saved — type a ${what} to save one`;
  return rate
    ? `${fileRate}% from the marketplace file — type a GST % to use your own for this SKU`
    : `Nothing saved — its orders still carry ${fileRate} from when they were uploaded. Type a price to save one`;
}

// A canonical row with no SKU of its own carries this placeholder.
export const isRealSku = (sku) => !!String(sku ?? '').trim() && String(sku).trim() !== '—';

// The cost field a header's column types into — 'cogs', 'costGst', … — or
// null: any other header, and a cost header whose value is worked out, not
// typed — built as a formula, or taking the open marketplace's own header
// that is one (Product GST In ← Meesho_Product GST In = Product Cost × GST %:
// effectiveConfig's `infoFormula`). Its column then shows that value; a box
// there showed only what was typed — nothing. A field marked `noBox`
// (Product GST In) is always shown as its value, on every marketplace.
const NO_BOX_KEYS = new Set(SKU_COST_FIELDS.filter((f) => f.noBox).map((f) => f.key));
export const costFieldOf = (header) => (header?.type !== 'formula' && !header?.infoFormula && FIELD_KEYS.includes(header?.fixedKey) && !NO_BOX_KEYS.has(header.fixedKey) ? header.fixedKey : null);

// What a cost / rate box's orders really use while nothing is saved for its
// SKU: the marketplace file's GST % (shown in the GST % box — boxCost), the
// price an order was uploaded with (told in a cost box's tooltip only). A money
// cost's cell is already per order (resolveTemplate perOrderCells — its
// total kept apart), so it reads as a unit price, like what is typed. The
// Master SKU (text) has none.
export const fileRateOf = (field, cell) => (!TEXT_KEYS.has(field) && typeof cell?.raw === 'number' && Number.isFinite(cell.raw) ? cell.raw : null);

// One cost of one SKU as a single key — which cells are typed-but-not-saved
// is kept as a Set of these (lib/profitLoss/useSkuCosts.js).
const CELL_SEP = '\u0000';
export const costCellKey = (sku, field) => `${sku}${CELL_SEP}${field}`;
export function costCellOf(key) {
  const at = key.lastIndexOf(CELL_SEP);
  return [key.slice(0, at), key.slice(at + 1)];
}

// The hub's list ([{ sku, cogs?, costGst?, finalCost?, otherExpense? }] —
// GET /api/profit-loss/sku-costs) → the per-SKU map above.
export function skuCostsFromList(list) {
  return normalizeSkuCosts(Object.fromEntries((Array.isArray(list) ? list : []).filter((item) => item?.sku != null).map((item) => [costKey(item.sku, item.accountName), item])));
}

// What differs between two per-SKU maps, as items to save ([{ sku, <cost>:
// number | null }] — PUT /api/profit-loss/sku-costs): each cost that isn't
// what it was, null for one that is gone. A SKU with nothing changed isn't
// listed, so an uploaded sheet only sends what it actually altered.
export function changedCostItems(before, after) {
  const items = [];
  for (const sku of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const item = costItem(sku);
    const base = Object.keys(item).length;
    for (const k of FIELD_KEYS) {
      const was = hasValue(k, before?.[sku]?.[k]) ? before[sku][k] : null;
      const now = hasValue(k, after?.[sku]?.[k]) ? after[sku][k] : null;
      if (was !== now) item[k] = now;
    }
    if (Object.keys(item).length > base) items.push(item);
  }
  return items;
}

// Which cost field an uploaded sheet's column is, by its header text — the
// field's own name, a known other spelling, or an older sheet's "Cost".
const FIELD_BY_COLUMN = new Map(SKU_COST_FIELDS.flatMap(
  (f) => [f.name, ...(f.aliases || []), ...(f.sheetAliases || [])].map((name) => [normName(name), f.key]),
));
export const skuCostFieldFor = (column) => FIELD_BY_COLUMN.get(normName(column)) || null;

// Whatever was saved → the record shape above. preferences.skuCosts used to
// be { [sku]: unit cost } — that number is the SKU's COGS.
export function normalizeSkuCosts(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  for (const [sku, value] of Object.entries(saved)) {
    const rec = {};
    if (value && typeof value === 'object') {
      for (const k of FIELD_KEYS) {
        if (TEXT_KEYS.has(k)) {
          const t = typeof value[k] === 'string' ? value[k].trim() : '';
          if (t) rec[k] = t;
          continue;
        }
        const n = parseNumberish(value[k]);
        if (Number.isFinite(n)) rec[k] = n;
      }
    } else {
      const n = parseNumberish(value);
      if (Number.isFinite(n)) rec.cogs = n;
    }
    if (Object.keys(rec).length) out[sku] = rec;
  }
  return out;
}

// An uploaded sheet's rows laid over what's saved. `incoming` =
// { [sku]: { [field]: number | null } } — only the fields the sheet has a
// column for: a number sets the field, null (an emptied cell) clears it. A
// SKU the sheet doesn't list, and a field it has no column for, keep what
// they had.
export function mergeSkuCosts(saved, incoming) {
  const next = { ...saved };
  for (const [sku, fields] of Object.entries(incoming || {})) {
    const rec = { ...(next[sku] || {}) };
    for (const [k, v] of Object.entries(fields)) {
      if (v == null) delete rec[k]; else rec[k] = v;
    }
    if (Object.keys(rec).length) next[sku] = rec; else delete next[sku];
  }
  return next;
}

// One field of one SKU set from typed text ('' clears it; for a cost, text
// that isn't a number changes nothing — `costs` itself comes back; the
// Master SKU keeps the text) — a table input box.
export function withSkuCostField(costs, sku, field, rawValue) {
  const typed = String(rawValue ?? '').trim();
  const text = TEXT_KEYS.has(field) ? typed : typed.replace(/\s*%$/, ''); // "5%" is 5
  // A text field (Master SKU) takes the text as typed.
  if (TEXT_KEYS.has(field)) return mergeSkuCosts(costs, { [sku]: { [field]: text === '' ? null : text.slice(0, MAX_TEXT) } });
  const n = Number(text);
  if (text !== '' && !Number.isFinite(n)) return costs;
  return mergeSkuCosts(costs, { [sku]: { [field]: text === '' ? null : n } });
}

// { [sku]: cogs } — each SKU's default unit cost, what the P&L engine
// (lib/profitLoss/engine.js skuCostMap) prices an order with when the order
// carries no COGS of its own.
export function unitCostMap(costs) {
  const out = {};
  for (const [sku, rec] of Object.entries(costs || {})) {
    if (sku.includes(ACCOUNT_SEP) || SIZE_TAG.test(sku)) continue; // one account's / one size's — rows carry it themselves (underlay)
    if (Number.isFinite(rec?.cogs)) out[sku] = rec.cogs;
  }
  return out;
}

// One row with its SKU's default laid UNDER the costs it already carries:
// its own costs stay, a cost it has none of takes the default. → the row
// itself when the default adds nothing.
function underlaid(row, record) {
  if (!record) return row;
  let costs = null;
  for (const k of FIELD_KEYS) {
    if (!hasValue(k, record[k]) || hasValue(k, row.skuCost?.[k])) continue;
    costs = costs || { ...(row.skuCost || {}) };
    costs[k] = record[k];
  }
  return costs ? { ...row, skuCost: costs } : row;
}

// Every row through underlaid (`skus`: only the rows of those SKUs) → the
// same array when nothing changed, so a caller holding it in state can tell.
function underlay(rows, costs, skus = null, readSize = autoSize) {
  if (!costs || !Object.keys(costs).length) return rows;
  let changed = false;
  const out = rows.map((r) => {
    if (skus && !skus.has(r.sku)) return r;
    // Most exact first (priceKeys): account + size, size, account, SKU —
    // each fills only the costs the ones before it left empty.
    let next = r;
    for (const k of priceKeys(r.sku, r.company, readSize(r))) {
      if (Object.hasOwn(costs, k)) next = underlaid(next, costs[k]);
    }
    if (next !== r) changed = true;
    return next;
  });
  return changed ? out : rows;
}

// Canonical rows as the dashboard is resolved from them: each carries the
// costs written onto it at upload, and — for any cost it has none of — its
// SKU's default as it stands (`costs`). `row.skuCost` is where
// readHeaderFromRow reads the fixed cost headers from, and the engine an
// order's unit cost. These copies are for resolving only, never what gets
// saved — an order with no price of its own must stay that way in storage,
// or it would stop following its SKU's default.
// `readSize` = rowIdentity.js sizeReader — the row's size for its SKU + Size
// price. A cost the SKU has no value for anywhere comes from its Master
// SKU's (masterCosts) — here only, never stamped onto a saved order, so the
// SKU's orders follow the master's price each time it is changed.
export function withSkuCosts(rows, costs, readSize = autoSize) {
  return masterCosts(underlay(rows, costs, null, readSize), costs, readSize);
}

// ── a GST % for orders whose file has none ────────────────────────────────
// Meesho's Orders file has no GST % column — only its Payment file has — so
// an order that is delivered but not paid yet carries none. Its Final
// Product Cost (Product Cost + its GST %) stayed blank, and never moved when
// its Product Cost was changed. A GST % belongs to the product, so each such
// order takes the one its SKU's other orders carry (the most common, if they
// differ). `gstOf(row)` = the GST % the row reads now — saved, else its
// file's — a number, or null. A SKU with no GST % anywhere stays without:
// type one in its box. For resolving only, like withSkuCosts — never saved.
// Same array back when nothing is filled.
export function withSkuGst(rows, gstOf) {
  if (!Array.isArray(rows) || !rows.length || typeof gstOf !== 'function') return rows;
  const counts = new Map(); // sku → Map(rate → orders)
  const missing = [];
  rows.forEach((r, i) => {
    if (!r?.sku) return;
    const rate = gstOf(r);
    if (rate == null || !Number.isFinite(rate)) { missing.push(i); return; }
    let byRate = counts.get(r.sku);
    if (!byRate) counts.set(r.sku, (byRate = new Map()));
    byRate.set(rate, (byRate.get(rate) || 0) + 1);
  });
  if (!missing.length || !counts.size) return rows;
  let out = null;
  const best = new Map();
  for (const i of missing) {
    const r = rows[i];
    if (!counts.has(r.sku)) continue;
    if (!best.has(r.sku)) {
      let top = null;
      let most = 0;
      for (const [rate, n] of counts.get(r.sku)) if (n > most || (n === most && rate > top)) { top = rate; most = n; }
      best.set(r.sku, top);
    }
    out ??= [...rows];
    out[i] = { ...r, skuCost: { ...(r.skuCost || {}), gstPct: best.get(r.sku) } };
  }
  return out || rows;
}

// ── one cost per order ────────────────────────────────────────────────────
// A SKU's costs are an ORDER's — one Product Cost, Product GST In, Final
// Product Cost and Office Expense per order, however many sheet rows the
// order is on. An order is often on more than one: a payment and a later
// correction of it (Meesho pays an adjustment under another Transaction ID,
// with no sale and no status), an exchange's second line, an Order File row
// that didn't join its payment row. Every row carries the same costs
// (withSkuCosts), so each table, total, formula and the engine's product cost
// added them up once per ROW — 6 orders showed 7 costs. Here they stay on
// one row of each order and are taken off its others — blank there, so an
// Avg column (Office Expense per order) isn't pulled down by 0s, and
// `costElsewhere` tells the engine not to fall back to the SKU's default for
// them (engine.js):
//   1. a row that says the order came back (return / RTO / cancelled) — so a
//      returned order's cost drops out, whichever of its rows is read;
//   2. else its first payment (the earliest settlement date — a sale is
//      paid before its corrections);
//   3. else its first row.
// An order is its Account Name + Order Id; rows without an Order Id are
// left as they are. The Master SKU (text) is never touched. For resolving
// only, like withSkuCosts — never what is saved. Same array back when no
// order is on more than one row.
const CAME_BACK = new Set([STATUS.RETURN, STATUS.REFUND, STATUS.RTO, STATUS.CANCELLED]);
// Money only — the Product GST % is a rate: every row of an order keeps it.
const COST_KEYS = ORDER_COST_KEYS;
// One order: `idOf(row)` — the template's Order Id, the ITEM (Flipkart's
// Order item ID, Meesho's Sub Order No) — else the row's own orderId (for
// Flipkart that is the whole order, OD…, which can hold several SKUs).
// `itemOf(row)` (optional) — for an order whose Order Id holds several SKUs,
// which of them the row is: each is priced by itself (Myntra: myntraRules.js
// Rule 7); '' = the order is one item.
const orderKeyOf = (r, idOf, itemOf) => {
  const own = idOf ? idOf(r) : null;
  const id = String((own != null && String(own).trim() !== '' ? own : r?.orderId) ?? '').trim();
  if (!id) return null;
  const item = itemOf ? itemOf(r) : '';
  return `${String(r.company ?? '').trim().toLowerCase()}${ACCOUNT_SEP}${id}${item ? `${ACCOUNT_SEP}${item}` : ''}`;
};
// The row an order's costs sit on: a cancelled row first — an order with
// one isn't dispatched (the template's Dispatch Order = All − Cancelled), so
// "Dispatched Office Expense" takes its cost off with that row — read by the
// row's own status or the template's Status (`cancelledOf`: Meesho's Orders
// file says CANCELLED in a column the row's own status never read); then
// another came-back row; else a row that IS the sale (`saleOf` not 0 — the
// template's Dispatch Amount) before one that only adjusts it — Flipkart
// pays an offer on a row of its own, Sale Amount 0, and the "Sold …"
// formulas count a cost only on a row with a sale; then the earliest
// payment, else the first row.
function costRowOf(list, rows, saleOf, cancelledOf) {
  const cancelled = list.find((i) => rows[i].status === STATUS.CANCELLED || (cancelledOf ? cancelledOf(rows[i]) : false));
  if (cancelled != null) return cancelled;
  const back = list.find((i) => CAME_BACK.has(rows[i].status));
  if (back != null) return back;
  const sales = saleOf ? list.filter((i) => { const v = saleOf(rows[i]); return Number.isFinite(v) && v !== 0; }) : [];
  const from = sales.length ? sales : list;
  let best = null;
  for (const i of from) {
    const d = String(rows[i].settlementDate ?? '').trim();
    if (d && (best == null || d < String(rows[best].settlementDate).trim())) best = i;
  }
  return best ?? from[0];
}
// `orderIdOf(row)` / `saleOf(row)` / `cancelledOf(row)` — optional readers
// (calculationTasks.js orderReaders): the template's Order Id, Dispatch
// Amount and whether its Status says Cancelled, on a row.
export function costsOncePerOrder(rows, { orderIdOf = null, saleOf = null, cancelledOf = null, itemOf = null } = {}) {
  if (!Array.isArray(rows) || rows.length < 2) return rows;
  const orders = new Map(); // order key → row indexes
  rows.forEach((r, i) => {
    const k = orderKeyOf(r, orderIdOf, itemOf);
    if (!k) return;
    const list = orders.get(k);
    if (list) list.push(i); else orders.set(k, [i]);
  });
  let out = null;
  for (const list of orders.values()) {
    if (list.length < 2) continue;
    // The costs this order has at all (on any of its rows).
    const has = COST_KEYS.filter((k) => list.some((i) => Number.isFinite(rows[i].skuCost?.[k])));
    if (!has.length) continue;
    const keep = costRowOf(list, rows, saleOf, cancelledOf);
    for (const i of list) {
      if (i === keep) continue;
      out ??= [...rows];
      const skuCost = { ...(rows[i].skuCost || {}) };
      for (const k of has) delete skuCost[k];
      out[i] = { ...rows[i], skuCost, costElsewhere: true };
    }
  }
  return out || rows;
}

// ── no product cost for an order that came back ──────────────────────────
// Asked for on 2026-12-24, every marketplace: an order whose status is RTO,
// Cancelled or Customer Return never takes a product cost — its Product
// Cost, Product GST In and Final Product Cost are taken off EVERY row of it
// (blank, and `costElsewhere` so the engine doesn't fall back to the SKU's
// price). Its Office Expense (Per Order) and Min Payout stay. The status is
// the template's Status (`statusOf(row)` — Meesho: Meesho_Status, Payment
// File first), else the row's own. One row saying RTO / Return is enough;
// Cancelled only when no line of the order says Delivered / Shipped /
// Exchange (one size cancelled, another delivered — a size changed — keeps
// its cost). A Meesho Lost order (meeshoRules.js Rules 2–3) is not back
// with you, so it keeps its cost. Flipkart reads its Order Report status
// (flipkartRules.js Rule 1: RETURN_REQUESTED takes it off too). An order = Account Name + Order Id, like
// costsOncePerOrder; a row with no Order Id is judged on its own. For
// resolving only — never saved. Same array back when nothing changes.
export const PRODUCT_COST_KEYS = ['cogs', 'costGst', 'finalCost'];
const letters = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');
export function withoutCameBackCosts(rows, { orderIdOf = null, statusOf = null, itemOf = null } = {}) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const groups = new Map(); // order key → row indexes
  rows.forEach((r, i) => {
    const k = orderKeyOf(r, orderIdOf, itemOf) ?? `\u0000row${i}`;
    const list = groups.get(k);
    if (list) list.push(i); else groups.set(k, [i]);
  });
  let out = null;
  for (const list of groups.values()) {
    let returned = false; // RTO / Return — it went out and came back
    let cancelled = false;
    let sent = false; // a line Delivered / Shipped / Exchange — a product went out
    let lost = false;
    for (const i of list) {
      const raw = statusOf ? statusOf(rows[i]) : null;
      const text = raw != null && String(raw).trim() !== '' ? raw : null;
      if (text != null && letters(text) === 'lost') { lost = true; break; }
      if (text == null && statusOf) continue; // a blank Status (an adjustment row) says nothing
      // Flipkart: its Order Report status only — CANCELLED, RETURNED and
      // RETURN_REQUESTED take the cost off (flipkartRules.js Rule 1).
      if (text != null && isFlipkartRow(rows[i])) {
        const fk = flipkartCostStatus(text);
        if (fk === 'returned') returned = true;
        else if (fk === 'cancelled') cancelled = true;
        else if (fk === 'sent') sent = true;
        continue;
      }
      const status = text != null ? classifyStatus(text) : rows[i].status;
      if (status === STATUS.RTO || status === STATUS.RETURN) returned = true;
      else if (status === STATUS.CANCELLED) cancelled = true;
      else if (status === STATUS.DELIVERED || status === STATUS.EXCHANGE) sent = true;
    }
    // Cancelled takes the cost off only when no line of the order went out:
    // one size Cancelled and another Delivered (a size changed) keeps it.
    if (lost || !(returned || (cancelled && !sent))) continue;
    for (const i of list) {
      const r = rows[i];
      const has = PRODUCT_COST_KEYS.filter((k) => r.skuCost && k in r.skuCost);
      if (!has.length && r.costElsewhere) continue;
      const skuCost = { ...(r.skuCost || {}) };
      for (const k of has) delete skuCost[k];
      out ??= [...rows];
      out[i] = { ...r, skuCost, costElsewhere: true, cameBack: true };
    }
  }
  return out || rows;
}

// Writes the defaults onto rows for good — what an upload does, to the rows
// it brings in and (`skus` = the SKUs in that upload) to the older rows of
// the same SKUs that still had no price. The result is kept and saved: from
// here on those orders have their own price and a later default doesn't
// reach them. Same array back when there was nothing to write.
export function stampSkuCosts(rows, costs, skus = null, readSize = autoSize) {
  return underlay(rows, costs, skus, readSize);
}

// ── a cost edited ─────────────────────────────────────────────────────────
// A cost typed in a box, filled down, or brought by an uploaded SKU Cost
// sheet is the price of the orders it covers from then on — the ones already
// uploaded too, so Product Cost, Final Product Cost and the P&L are worked
// out again straight away. (An order used to keep the price it was uploaded
// at for good: a changed cost showed in its box and nowhere else.)
// An order is covered by an edited key when the key is one of its priceKeys
// and no MORE exact key — its size, its account — has a price of its own for
// that cost: an order priced for its SKU + Size keeps that price when the
// SKU's changes. A cost cleared falls back to the next key down, or to none.
// An order with no price of its own is left as it is — it already follows
// the costs as they stand. `before` / `after` = the costs either side of the
// edit. → the same array when no order's price changes.
export function repriceRows(rows, before, after, readSize = autoSize) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const edited = editedFields(before, after);
  if (!edited.size) return rows;
  const skus = new Set([...edited.keys()].map((k) => costKeyParts(k).sku));
  let out = null;
  rows.forEach((r, i) => {
    if (!skus.has(r?.sku)) return;
    const keys = priceKeys(r.sku, r.company, readSize(r));
    let cost = null;
    keys.forEach((key, at) => {
      for (const field of edited.get(key) || []) {
        // No price of its own: it follows the costs as they stand (withSkuCosts) — nothing to write.
        if (!hasValue(field, r.skuCost?.[field])) continue;
        if (keys.slice(0, at).some((k) => hasValue(field, after?.[k]?.[field]))) continue; // a more exact price covers it
        const from = keys.slice(at).find((k) => hasValue(field, after?.[k]?.[field]));
        cost ??= { ...(r.skuCost || {}) };
        if (from) cost[field] = after[from][field];
        else delete cost[field];
      }
    });
    if (!cost || FIELD_KEYS.every((f) => Object.is(cost[f], r.skuCost?.[f]))) return;
    out ??= [...rows];
    const next = { ...r, skuCost: cost };
    if (!Object.keys(cost).length) delete next.skuCost; // no price of its own any more
    out[i] = next;
  });
  return out || rows;
}

// Cost key → the fields whose value an edit changed.
function editedFields(before, after) {
  const out = new Map();
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const fields = FIELD_KEYS.filter((f) => {
      const was = hasValue(f, before?.[key]?.[f]) ? before[key][f] : null;
      const now = hasValue(f, after?.[key]?.[f]) ? after[key][f] : null;
      return was !== now;
    });
    if (fields.length) out.set(key, fields);
  }
  return out;
}

// Download SKU Cost — one marketplace's part only (the dashboard holds every
// marketplace's rows at once). ONE row per SKU + Size + Account Name its
// orders have — each row filled in, never a blank "every size" / "every
// account" row (Size stays blank only when the order has no size). Each row
// shows the price its orders use NOW (boxCost: its own saved price, else its
// size's / SKU's / Master SKU's). Only what the current orders have: a cost
// saved for a SKU or account no order has any more isn't listed. A row's
// marketplace is its Account Name's (brands.js accountInMarketplace); a row
// without one goes by its platform. `accounts` = the user's accounts
// (Position Settings › Account Names) — a row of an account not in it (one
// deleted) is left out; null = don't check.
// → { keys, costs } for downloadSkuCostTemplate.
const accountKeyOf = (v) => String(v ?? '').trim().toLowerCase();
export function marketplaceCostSheet(rows, costs, marketplaceName, readSize = autoSize, { accounts = null } = {}) {
  const mp = String(marketplaceName ?? '').trim().toLowerCase();
  const live = Array.isArray(accounts) ? new Set(accounts.map(accountKeyOf)) : null;
  const keys = [];
  const picked = {};
  const seen = new Set();
  for (const r of rows || []) {
    if (!isRealSku(r?.sku)) continue;
    const company = String(r.company ?? '').trim();
    if (company) {
      if (!accountInMarketplace(company, marketplaceName)) continue;
      if (live && !live.has(accountKeyOf(company))) continue;
    } else if (!mp || String(r.platform ?? '').trim().toLowerCase() !== mp) continue;
    const size = readSize(r);
    const key = costKey(r.sku, company, size);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
    const rec = {};
    for (const f of FIELD_KEYS) {
      const { value } = boxCost(costs, key, r.sku, company, size, f);
      if (hasValue(f, value)) rec[f] = value;
    }
    if (Object.keys(rec).length) picked[key] = rec;
  }
  return { keys, costs: picked };
}

// An uploaded SKU Cost sheet (parseSkuCostSheet's `costs`) → only what it
// really changes. A sheet row shows the price its orders use now — often
// one saved for the SKU (every size, every account), not for that row. A
// value left as it was must save nothing: a copy under the row's own key
// would stop it following the SKU's price. So a row with no price of its
// own keeps none unless the sheet holds a DIFFERENT value (then it is saved
// for that SKU + Size + Account Name); a row with its own price takes the
// sheet's, cleared when emptied. Same shape back.
export function sheetCostChanges(incoming, costs) {
  const out = {};
  for (const [key, fields] of Object.entries(incoming || {})) {
    const { sku, size, accountName } = costKeyParts(key);
    const rec = {};
    for (const [f, v] of Object.entries(fields || {})) {
      if (hasValue(f, costs?.[key]?.[f])) { rec[f] = v; continue; }
      if (v == null) continue; // nothing of its own to clear
      const { value } = boxCost(costs, key, sku, accountName, size, f);
      const same = hasValue(f, value) && (TEXT_KEYS.has(f) ? String(v).trim() === String(value).trim() : v === value);
      if (!same) rec[f] = v;
    }
    if (Object.keys(rec).length) out[key] = rec;
  }
  return out;
}

// Costs saved for an Account Name the user no longer has (deleted in
// Position Settings › Account Names before deleting took its costs along,
// or under a name that never matched) → { [key]: every field null }, the
// shape mergeSkuCosts / applyCostSheet take, which deletes them (the hub
// drops a row left with no value). `accounts` = the user's accounts; an
// empty or missing list deletes nothing — it may simply not have loaded.
export function staleAccountCosts(costs, accounts) {
  if (!Array.isArray(accounts) || !accounts.length) return {};
  const live = new Set(accounts.map(accountKeyOf));
  const out = {};
  for (const key of Object.keys(costs || {})) {
    const { accountName } = costKeyParts(key);
    if (accountName && !live.has(accountKeyOf(accountName))) out[key] = Object.fromEntries(FIELD_KEYS.map((f) => [f, null]));
  }
  return out;
}
