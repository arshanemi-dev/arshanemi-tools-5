// The headers every Global Settings config has built in on top of the two
// required ones (Order-Id / Transaction-Id — data/templateSchema.js). Locked
// the same way — name and type can't be changed, no Delete — but never
// required to be mapped, because the dashboard fills them itself:
//   - Account Name: the "MarketPlace_Brand" picked in the dashboard toolbar
//     before an upload (row.company).
//   - the cost headers and Product GST %: per SKU, from the SKU Cost sheet — Download SKU
//     Cost, fill it in, Upload SKU Cost (lib/profitLoss/skuCosts.js).
//   - Review + Reason: per transaction, set on the dashboard's Transactions
//     page — has someone confirmed this (pending) payment: Yes / No (No
//     until set), and why. Kept on the order's own row (`row.review`,
//     `row.reviewReason`), so the automatic row save stores it.
// lib/profitLoss/resolveTemplate.js readHeaderFromRow is where both are read.
//
// A fixed header is found by `fixedKey`, not by id: a config saved before
// these were built in already has headers with these names under their own
// generated ids, and Tabs / Overview Tabs / mappings / My Details ticks all
// point at those ids — withFixedHeaders adopts them in place rather than
// adding a second header beside each. Client-side only: the hub's
// lib/templateConfig.js stores a header as it is given and doesn't need to
// know about these.

export const ACCOUNT_NAME_KEY = 'accountName';
export const REVIEW_KEY = 'review';
export const REVIEW_REASON_KEY = 'reviewReason';
// Low Settlement Order-Id — worked out per order (lib/profitLoss/lowSettlement.js).
export const LOW_SETTLEMENT_KEY = 'lowSettlementOrderId';

// `aliases` = other spellings of an existing header that is adopted as this
// one; `sheetAliases` = further column names an uploaded SKU Cost sheet may
// use for it (an older sheet's "Cost"). Both compared through normName.
export const FIXED_HEADERS = [
  {
    key: ACCOUNT_NAME_KEY,
    id: 'hdr_account_name',
    name: 'Account Name',
    type: 'text',
    hint: 'Filled with the Market Place_Brand picked on the dashboard before an upload.',
  },
  {
    // With the SKU, what makes every row and every price its own
    // (lib/profitLoss/rowIdentity.js). Map it to the sheet's size column per
    // Market Place; unmapped, a column named Size / Variant / Variation is used.
    key: 'size',
    id: 'hdr_size',
    name: 'Size',
    type: 'text',
    aliases: ['Product Size', 'Sku Size', 'Variant', 'Variation'],
    hint: 'The item’s size — map it to the sheet’s Size column (else a Size / Variant column is found by itself). SKU + Size keep every row and every price separate.',
  },
  {
    // Text, not a cost — typed per SKU in its own input box on the
    // dashboard, and a column of the SKU Cost sheet like the costs.
    key: 'masterSku',
    id: 'hdr_master_sku',
    name: 'Master SKU',
    type: 'text',
    skuCost: true,
    sheetAliases: ['Parent SKU', 'Master SKU Code'],
    hint: 'Typed per SKU on the dashboard (or the SKU Cost sheet) — the master / parent SKU this SKU belongs to.',
  },
  {
    key: 'cogs',
    id: 'hdr_cogs_product_cost',
    name: 'Product Cost',
    type: 'number',
    skuCost: true,
    sheetAliases: ['COGS', 'Cost', 'Unit Cost', 'Product Cost', 'Cost Price', 'Purchase Price', 'Buy Price'],
  },
  {
    // Asked for on 2026-12-14 — "Min Payout": the least the marketplace should pay for one
    // order of this SKU — typed per SKU in its own box, like Product Cost,
    // or brought by the SKU Cost sheet (its column comes right after Product
    // Cost). Not a cost: nothing in the P&L takes it off — a formula reads
    // it ([Min Payout]) to check what was really paid against it.
    // `description`: its hover text (ⓘ) on the dashboard, until the admin
    // writes their own.
    // `tabAfter`: when it is first added, it goes into the Upload File &
    // Cost Sheet tab right after Product Cost (withFixedHeaders).
    key: 'minPayout',
    id: 'hdr_min_payout_product',
    name: 'Min Payout',
    type: 'number',
    skuCost: true,
    tabAfter: 'cogs',
    aliases: ['Min Payouts (Product)', 'Min Payout (Product)', 'Min Payouts', 'Minimum Payout'],
    sheetAliases: ['Min Amount', 'Min Payout Amount', 'Minimum Amount', 'Min Settlement', 'Minimum Settlement'],
    description: 'Set here the minimum amount you expect to receive from the e-commerce platform (Meesho, Flipkart, Myntra) for one order of this product, after all their fees and deductions.',
    hint: 'The minimum amount the e-commerce platform should pay for one order of this product — typed per SKU on the dashboard (Upload File & Cost Sheet) or from the SKU Cost sheet.',
  },
  {
    // A rate, not a cost (`rate`): the product's GST %. Typed per SKU in its
    // own box on the dashboard, like Product Cost, or brought by the SKU Cost
    // sheet — changing it prices that SKU's orders again (skuCosts.js
    // repriceRows), so Final Product Cost and the P&L follow. An order with
    // one uses it; one without reads the marketplace file's GST % column the
    // header is mapped to (Meesho's Product GST %, Flipkart's Item GST Rate).
    // A config that already has a "Product GST %" header adopts it in place.
    key: 'gstPct',
    id: 'hdr_product_gst_pct',
    name: 'Product GST %',
    type: 'number',
    format: 'pct',
    rate: true,
    skuCost: true,
    sheetAliases: ['GST %', 'GST Rate', 'GST Rate %', 'GST Percent'],
    hint: 'The product’s GST % — typed per SKU on the dashboard or from the SKU Cost sheet, else the marketplace file’s GST % column it is mapped to.',
  },
  // `noBox`: shown as its value on the dashboard, never a box to type into —
  // the GST paid on the product is worked out (Product Cost × Product GST %,
  // the marketplace header's formula). The SKU Cost sheet can still carry it.
  { key: 'costGst', id: 'hdr_cost_gst_in', name: 'Product GST In', type: 'number', skuCost: true, noBox: true, aliases: ['Cost GST in'], sheetAliases: ['Cost GST'] },
  { key: 'finalCost', id: 'hdr_final_product_cost', name: 'Final Product Cost', type: 'number', skuCost: true, sheetAliases: ['Final Cost'] },
  {
    key: 'otherExpense',
    id: 'hdr_other_expense_per_order',
    name: 'Office Expense (Per Order)',
    type: 'number',
    skuCost: true,
    aliases: ['Other Expense (per order)', 'Other Expanse (per order)'],
    sheetAliases: ['Office Expense', 'Other Expense', 'Other Expanse'],
  },
  {
    // Worked out by the dashboard per order (lib/profitLoss/lowSettlement.js):
    // the Order-Id of a settled order, not returned / exchanged / cancelled,
    // paid less than its SKU's Min Payout (else its Product Cost). Blank on
    // every other order. `worksItself`: no marketplace headers under it.
    key: LOW_SETTLEMENT_KEY,
    id: 'hdr_low_settlement_order_id',
    name: 'Low Settlement Order-Id',
    type: 'text',
    worksItself: true,
    aliases: ['Low Settlement Order Id'],
    description: 'Orders the e-commerce platform paid less than it should have: settled, never returned, exchanged or cancelled, and the total settlement for the order is below the SKU’s Min Payout — or its Product Cost when no Min Payout is set.',
    hint: 'Worked out by the dashboard for every order — the Order-Id when the order’s settlement is below its SKU’s Min Payout (else its Product Cost), with no return or exchange. Blank otherwise.',
  },
  {
    key: REVIEW_KEY,
    id: 'hdr_review',
    name: 'Review',
    type: 'text',
    hint: 'Yes / No per transaction — set on the dashboard’s Transactions page; No until someone confirms it.',
  },
  {
    key: REVIEW_REASON_KEY,
    id: 'hdr_review_reason',
    name: 'Reason',
    type: 'text',
    hint: 'Why a transaction’s Review is Yes — typed on the dashboard’s Transactions page.',
  },
];

// A header with a saved formula of its own: its value is the formula's,
// never one the dashboard fills in or picks by hand.
export const hasOwnFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';

// Review / Reason picked by hand on the dashboard — unless switched to a
// formula, which then shows its own result like any other Formula header.
export const isReviewField = (h) => (h?.fixedKey === REVIEW_KEY || h?.fixedKey === REVIEW_REASON_KEY) && !hasOwnFormula(h);

// The two required headers' names (data/templateSchema.js makes them), by
// their fixed ids — kept here so withFixedHeaders can bring a config saved
// under an older name ("Order Id") up to the current one.
export const RESERVED_HEADER_NAMES = {
  hdr_order_id: 'Order-Id',
  hdr_transaction_id: 'Transaction-Id',
};

// The fixed headers the SKU Cost sheet carries, in its column order.
export const SKU_COST_FIELDS = FIXED_HEADERS.filter((f) => f.skuCost);
// The ones that are one ORDER's money (Product Cost, Product GST In, Final
// Product Cost, Office Expense (Per Order)) — not the Master SKU (text), not
// the GST % (a rate). lib/profitLoss/skuCosts.js costsOncePerOrder keeps them
// once per order; resolveTemplate.js shows them per order on a single row
// and in total on a row that opens into its orders.
export const ORDER_COST_KEYS = SKU_COST_FIELDS.filter((f) => f.type === 'number' && !f.rate).map((f) => f.key);
const SKU_COST_HINT = 'Filled per SKU from the SKU Cost sheet — Download SKU Cost, fill it in, Upload SKU Cost.';

const BY_KEY = new Map(FIXED_HEADERS.map((f) => [f.key, f]));

// "Other Expanse (per order )" and "other expanse (per order)" are one name.
export const normName = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export const isFixedHeader = (h) => !!h?.fixedKey && BY_KEY.has(h.fixedKey);

// The type a built-in header has when it isn't worked out by a formula —
// what the Edit popup's "Work it out with a formula" switch goes back to.
// null for any other header.
export const fixedHeaderType = (h) => BY_KEY.get(h?.fixedKey)?.type ?? null;

// Why this header is locked, for the Edit popup. '' for any other header.
export function fixedHeaderHint(h) {
  const def = BY_KEY.get(h?.fixedKey);
  return def ? def.hint || SKU_COST_HINT : '';
}

// A header with a format of its own (Product GST % — a %) always has it.
const formatFor = (def, current) => (def.type === 'text' ? 'text' : def.format || (['money', 'int', 'pct'].includes(current) ? current : 'money'));

function makeFixedHeader(def) {
  return {
    id: def.id,
    name: def.name,
    type: def.type,
    formula: '',
    source: 'default',
    primitive: null,
    mappedFrom: null,
    note: '',
    format: formatFor(def),
    signed: false,
    showInTable: true,
    reserved: true,
    fixedKey: def.key,
    ...(def.description ? { description: def.description } : {}),
    ...(def.worksItself ? { worksItself: true } : {}),
  };
}

export function makeFixedHeaders() {
  return FIXED_HEADERS.map(makeFixedHeader);
}

// The header already standing in for `def`: stamped with its key, else under
// its built-in id, else an unlocked header with its name (the exact name
// before any alias).
function existingFor(def, headers) {
  const named = (name) => headers.find((h) => h && !h.fixedKey && !h.reserved && normName(h.name) === normName(name));
  return headers.find((h) => h?.fixedKey === def.key)
    || headers.find((h) => h?.id === def.id && !h.fixedKey)
    || [def.name, ...(def.aliases || [])].map(named).find(Boolean)
    || null;
}

// `[Old Name]` → `[New Name]` in one formula, for a header renamed below.
function renameRefs(formula, renames) {
  if (!formula || typeof formula !== 'string') return formula;
  return formula.replace(/\[([^[\]]+)\]/g, (whole, ref) => {
    const to = renames.get(ref.trim().toLowerCase());
    return to ? `[${to}]` : whole;
  });
}

// The dashboard tab the SKU's cost boxes are typed in ("Upload File & Cost Sheet").
const UPLOAD_TAB = /upload|cost sheet/i;

const sameHeader = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);

// `config` with every fixed header present and locked: an existing header
// that already is one (see existingFor) keeps its id, position, format and
// Show-in-table and just gets the fixed name / type / lock; any that is
// missing is added at the end. One that was built as a Formula keeps its
// formula — only its name is locked — instead of losing it to the fixed
// type. A header renamed on the way ("Other Expense (per order)" → "Office
// Expense (Per Order)", "Order Id" → "Order-Id") is renamed in every formula
// that names it. A config
// with no headers at all — nothing published yet — stays as it is. Returns
// `config` itself when nothing changed. Pure.
export function withFixedHeaders(config) {
  const current = Array.isArray(config?.headers) ? config.headers : [];
  if (!current.length) return config;

  let headers = current;
  const renames = new Map(); // lower-cased old name → new name
  const made = []; // the fixed headers this config had none of
  for (const def of FIXED_HEADERS) {
    const existing = existingFor(def, headers);
    if (!existing) { headers = [...headers, makeFixedHeader(def)]; made.push(def); continue; }
    const computed = existing.type === 'formula' && !!existing.formula;
    const fixed = {
      ...existing,
      name: def.name,
      type: computed ? 'formula' : def.type,
      formula: computed ? existing.formula : '',
      primitive: null,
      source: 'default',
      format: computed ? existing.format : formatFor(def, existing.format),
      reserved: true,
      fixedKey: def.key,
      // its built-in hover text, while the admin hasn't written one
      ...(def.description && !String(existing.description ?? '').trim() ? { description: def.description } : {}),
      ...(def.worksItself ? { worksItself: true } : {}),
    };
    if (sameHeader(existing, fixed)) continue;
    const oldName = String(existing.name ?? '').trim();
    if (oldName && oldName !== def.name) renames.set(oldName.toLowerCase(), def.name);
    headers = headers.map((h) => (h === existing ? fixed : h));
  }
  // The required Order-Id / Transaction-Id: only their name follows.
  for (const [id, name] of Object.entries(RESERVED_HEADER_NAMES)) {
    const existing = headers.find((h) => h?.id === id);
    if (!existing || existing.name === name) continue;
    const oldName = String(existing.name ?? '').trim();
    if (oldName) renames.set(oldName.toLowerCase(), name);
    headers = headers.map((h) => (h === existing ? { ...existing, name } : h));
  }
  if (headers === current) return config;

  const next = { ...config, headers };
  // A fixed header made just now with a `tabAfter` (Min Payouts (Product))
  // goes into the Upload / Cost Sheet tab, right after that header. Only
  // when it is first made: taken off the tab later, it stays off.
  const toTab = made.filter((def) => def.tabAfter);
  if (toTab.length && Array.isArray(config.tabs)) {
    next.tabs = config.tabs.map((t) => {
      if (!UPLOAD_TAB.test(String(t?.name ?? ''))) return t;
      let ids = Array.isArray(t.headerIds) ? t.headerIds : [];
      for (const def of toTab) {
        const after = headers.find((h) => h?.fixedKey === def.tabAfter);
        const at = after ? ids.indexOf(after.id) : -1;
        if (at < 0 || ids.includes(def.id)) continue;
        ids = [...ids.slice(0, at + 1), def.id, ...ids.slice(at + 1)];
      }
      return ids === t.headerIds ? t : { ...t, headerIds: ids };
    });
  }
  if (!renames.size) return next;
  next.headers = headers.map((h) => (h.type === 'formula' && h.formula ? { ...h, formula: renameRefs(h.formula, renames) } : h));
  if (Array.isArray(config.titleCards)) {
    const fix = (v) => (v?.formula ? { ...v, formula: renameRefs(v.formula, renames) } : v);
    next.titleCards = config.titleCards.map((c) => ({ ...c, mainValue: fix(c.mainValue), subValue: fix(c.subValue) }));
  }
  return next;
}
