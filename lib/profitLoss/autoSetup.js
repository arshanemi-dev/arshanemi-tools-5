import { AGGREGATE_BUILTIN_NAMES, RESERVED_HEADER_IDS, refsIn } from '@/data/templateSchema';
import { AGG_FN_RE, aggregateCall, formulaRefs } from './formula';
import { makeRefRewriter } from './headerUsage';
import { marketplaceColumns, withAddedMappings } from './marketplaceHeaders';
import { linkOf, prefixSplitter } from './marketplaceHeaderLinks';
import { marketplaceConfigOf, withMarketplaceConfig } from './versionMarketplaces';

// Template Settings › Header › Auto Setup — one press maps every
// marketplace's sheet columns to the Our Headers and writes the formulas
// each marketplace is missing, from what is already there:
//
//  1. Columns → headers
//     a. "same as common": a column mapped straight into a common header
//        (Meesho's "Final Settlement Amount" → "Order Wise Settlement") is
//        mapped into that marketplace's own header too (Meesho_Order Wise
//        Settlement), so its formulas have a value to read.
//     b. "by name": a column of a file › sheet goes to the header named
//        <marketplace code>_<file or sheet>_<column> ("Orders › NEFT ID" →
//        FL_ORDERS_NEFT ID, "seller id" → MYN_Seller_Orders_Reportseller id).
//     c. "by meaning": the order facts every file has under some name —
//        Sub Order No / Order item ID / seller order id → Order-Id,
//        order_item_status / order status → <Marketplace>_Status, Bank
//        Settlement Value → <Marketplace>_Order Wise Settlement… (MEANINGS),
//        read from each file's main sheet (the one with the most rows).
//  2. Formulas
//     a. "copied": every formula of the marketplace with the most of them
//        (Meesho) is written for the others — its headers swapped for theirs
//        ([Meesho_Cancelled] → [Flipkart_Cancelled]) and its status words for
//        theirs (statusWords: "Cancelled" → Myntra's "C"…). One whose header
//        has no counterpart there (MS_Total Cost) is listed as needing you.
//     b. "P&L": the profit chain (PNL_CHAIN) wherever it can be worked out —
//        a formula is written only when every header it reads gets a value
//        on that marketplace (a column, a formula, or the SKU Cost sheet);
//        a formula reading an empty header would only ever show a blank.
// Nothing already there is changed: a header with a formula or a column of
// its own keeps it. All pure — planAutoSetup(config) → the plan and the
// config it makes.

const norm = (s) => String(s ?? '').trim().toLowerCase();
const key = (s) => norm(s).replace(/[^a-z0-9]/g, '');
// A column as matched by meaning: up to a line break or "=", (…) / […] dropped
// — "Bank Settlement Value (Rs.)\n= SUM(J:R)" → "banksettlementvalue".
const colKey = (s) => key(String(s ?? '').split(/\r?\n|=/)[0].replace(/\([^)]*\)|\[[^\]]*\]/g, ''));

// Column names that mean the same thing in every marketplace's files —
// Meesho's as mapped by hand, Flipkart's and Myntra's own. In order of
// preference. `anyFile` = read from a return report too (only Order-Id: it
// is what puts a return's row on its order); the other facts are about the
// order, so a return report's column of that name isn't one of them.
export const MEANINGS = [
  { id: RESERVED_HEADER_IDS.orderId, aliases: ['suborderno', 'orderitemid', 'sellerorderid'], anyFile: true },
  { id: RESERVED_HEADER_IDS.transactionId, aliases: ['transactionid', 'neftid'] },
  { base: 'Status', aliases: ['liveorderstatus', 'orderstatus', 'orderitemstatus'] },
  { base: 'Qty', aliases: ['quantity', 'qty'] },
  { base: 'SKU ID', aliases: ['suppliersku', 'sellersku', 'sellerskucode', 'sku'] },
  { base: 'Order Date', aliases: ['orderdate', 'createdon'] },
  { base: 'Settlement Date', aliases: ['paymentdate'] },
  { base: 'Size', aliases: ['size'] },
  { base: 'State', aliases: ['customerstate', 'state'] },
  { base: 'Dispatch Amount', aliases: ['totalsaleamount', 'saleamount', 'finalamount'] },
  { base: 'Return Amount', aliases: ['totalsalereturnamount'] },
  { base: 'Order Wise Settlement', aliases: ['finalsettlementamount', 'banksettlementvalue'] },
  { base: 'TCS In', aliases: ['tcs'] },
  { base: 'TDS In', aliases: ['tds'] },
  { base: 'Claim Amount', aliases: ['claims'] },
  { base: 'MP Fees Order Wise', aliases: ['marketplacefee'] },
  { base: 'Marketplace GST In', aliases: ['gstonmpfees'] },
];

// The profit chain, per marketplace: `@X` = that marketplace's own header
// for the Our Header X, a plain name = that header itself (the SKU Cost
// sheet's Product Cost / Office Expense / Product GST In). The first
// formula of a line whose headers all get a value is the one written.
export const PNL_CHAIN = [
  { base: 'Net Sales', formulas: ['[@Dispatch Amount]-[@Return Amount]'] },
  { base: 'P&L Before EXP', formulas: ['[@Order Wise Settlement]-[Product Cost]'] },
  { base: 'P&L Before Tax', formulas: ['[@P&L Before EXP]-[Office Expense (Per Order)]'] },
  { base: 'Tax Ledger', formulas: ['[@Selling GST Out]-[@Marketplace GST In]-[Product GST In]'] },
  { base: 'P&L', formulas: ['[@P&L Before Tax]-[@Tax Ledger]'] },
  { base: 'Final P&L', formulas: ['[@P&L]+[@Claim P&L]', '[@P&L]', '[@P&L Before Tax]'] },
];

// ── status words ──────────────────────────────────────────────────────────

export const STATUS_CONCEPTS = ['cancelled', 'rto', 'return', 'exchange', 'lost', 'delivered'];
export const CONCEPT_LABEL = { cancelled: 'Cancelled', rto: 'RTO', return: 'Customer return', exchange: 'Exchange', lost: 'Lost', delivered: 'Delivered' };

// What a status word means — "Cancelled", "CANCELLED", "*cancel*" → 'cancelled'.
export function conceptOf(word) {
  const w = norm(word).replace(/[*_\-\s]+/g, ' ');
  if (/cancel/.test(w)) return 'cancelled';
  if (/\brto\b/.test(w)) return 'rto';
  if (/exchange/.test(w)) return 'exchange';
  if (/\blost\b/.test(w)) return 'lost';
  if (/return/.test(w)) return 'return';
  if (/deliver/.test(w)) return 'delivered';
  return null;
}

// How each marketplace's own status column says it (capital letters, _ and
// - don't matter; * = any text). Myntra's order status is a code (F =
// cancelled, C = delivered — see below). A marketplace not listed here
// starts with the words the copied formulas use — the plan shows them all
// to check before anything is saved.
const KNOWN_STATUS = {
  meesho: { cancelled: ['Cancelled'], rto: ['RTO'], return: ['Return'], exchange: ['Exchange'], lost: ['Lost'], delivered: ['Delivered'] },
  flipkart: { cancelled: ['Cancelled'], rto: ['RTO'], return: ['Returned', 'Return Requested'], exchange: ['*Exchange*'], lost: ['Lost'], delivered: ['Delivered'] },
  // Myntra's Seller Orders report: C = delivered (every C has a "delivered
  // on" date), F = cancelled / failed (every F has "cancelled on" and a
  // cancellation reason), RTO — checked against the July sample.
  myntra: { cancelled: ['F', 'Cancelled'], rto: ['RTO'], return: ['*Return*'], exchange: ['*Exchange*'], lost: ['L', 'Lost'], delivered: ['C', 'DL', 'Delivered'] },
  amazon: { cancelled: ['Cancelled'], rto: ['*RTO*'], return: ['*Return*'], exchange: ['*Exchange*'], lost: ['Lost'], delivered: ['Delivered'] },
};
const knownStatusOf = (name) => Object.entries(KNOWN_STATUS).find(([k]) => key(name).includes(k))?.[1] || null;

// "COUNT([X], "A", "B")"'s arguments after [X] → { where, values }.
const ARG_RE = /,\s*("[^"]*"|“[^”]*”|'[^']*'|[^,]+)/g;
function callArgs(argText) {
  const args = [...String(argText || '').matchAll(ARG_RE)]
    .map((m) => m[1].trim())
    .map((a) => (/^["'“]/.test(a) ? a.slice(1, -1).trim() : a))
    .filter(Boolean);
  const w = args.length ? /^\[([^[\]]+)\]$/.exec(args[0]) : null;
  return w ? { where: w[1].trim(), values: args.slice(1) } : { where: null, values: args };
}

// Every SUM / COUNT… call in `formula` whose condition column is a status
// column, its words passed through `swap(word) → [words]`.
function withStatusWords(formula, statusNames, swap) {
  return String(formula).replace(AGG_FN_RE, (call, fn, name, argText) => {
    const { where, values } = callArgs(argText);
    if (!values.length || !statusNames.has(norm(where ?? name))) return call;
    if (values.some((v) => /^[.*]$/.test(v))) return call; // a call with a second condition — left as written
    return aggregateCall(fn.toUpperCase(), name.trim(), where, [...new Set(values.flatMap(swap))]);
  });
}

// ── helpers over the config ───────────────────────────────────────────────

// The marketplace's own header for each Our Header → Map(baseId → header).
const ownHeaders = (headers, marketplaceId) => new Map(headers
  .map((h) => [linkOf(h), h])
  .filter(([l]) => l?.marketplaceId === marketplaceId)
  .map(([l, h]) => [l.headerId, h]));

// The Our Header called `name` (not a marketplace's own) — matched loosely.
const baseNamed = (headers, name) => headers.find((h) => !linkOf(h) && key(h.name) === key(name)) || null;

const hasFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';

// Names a formula reads outside SUM / COUNT… (those always come out a number).
function plainRefs(formula, refNames) {
  const rest = String(formula || '').replace(AGG_FN_RE, ' 0 ');
  return [...new Set([...refsIn(rest), ...formulaRefs(rest, refNames)].map((r) => r.trim()))];
}

// Which headers get a value on marketplace `mp`'s dashboard: one mapped to
// its columns, one the dashboard fills (the SKU Cost sheet's), a common
// header taking it from one of those, and a formula whose headers all do.
// `formulas` = Map(header id → formula) planned on top of the config's;
// `refsOf(formula)` = its plainRefs (remembered — this runs per marketplace).
function fedOn(config, mp, formulas, refsOf) {
  const headers = config.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const byName = new Map(headers.map((h) => [norm(h.name), h]));
  const builtins = new Set(AGGREGATE_BUILTIN_NAMES.map(norm));
  const mapped = new Set((mp.fileSlots || []).flatMap((s) => (s.mappings || []).map((m) => m.headerId)));
  const fed = new Set(headers.filter((h) => h.fixedKey || mapped.has(h.id)).map((h) => h.id));
  const formulaOf = (h) => formulas.get(h.id) ?? (hasFormula(h) ? h.formula : '');
  for (let grew = true; grew;) {
    grew = false;
    for (const h of headers) {
      if (fed.has(h.id)) continue;
      const f = formulaOf(h);
      const ok = f
        ? refsOf(f).every((n) => builtins.has(norm(n)) || fed.has(byName.get(norm(n))?.id))
        : h.type !== 'formula' && (h.fromHeaders || []).some((id) => {
          const l = linkOf(byId.get(id));
          return fed.has(id) && (!l || l.marketplaceId === mp.id);
        });
      if (ok) { fed.add(h.id); grew = true; }
    }
  }
  return fed;
}

// ── 1. columns ────────────────────────────────────────────────────────────

const isReturnFile = (slot) => /return/.test(key(`${slot.label} ${slot.sourceFileName}`));
// A file's main sheet: the included one with the most rows (then the most columns).
function mainSheet(slot) {
  const sheets = (slot.sheets || []).filter((s) => s && s.include !== false && (s.headers || []).length);
  if (!sheets.length) return null;
  return [...sheets].sort((a, b) => (b.dataCount || 0) - (a.dataCount || 0) || (b.headers.length - a.headers.length))[0].name;
}

function planColumns(config) {
  const headers = config.headers || [];
  const mps = config.marketplaces || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const splitOf = prefixSplitter(mps);
  const out = [];
  for (const mp of mps) {
    const mc = marketplaceConfigOf(mp);
    const columns = marketplaceColumns(mc);
    const slots = new Map((mp.fileSlots || []).map((s) => [s.id, s]));
    const taken = new Set(); // `${slotId}|${headerId}` — the header has a column in that file
    const pairs = new Set(); // `${slotId}|${sheet}|${column}|${headerId}`
    const inMp = new Set();
    for (const s of mp.fileSlots || []) {
      for (const m of s.mappings || []) {
        taken.add(`${s.id}|${m.headerId}`);
        inMp.add(m.headerId);
        pairs.add(`${s.id}|${m.sheet ?? ''}|${norm(m.sheetHeader)}|${m.headerId}`);
      }
    }
    const add = (col, header, why) => {
      const pair = `${col.slotId}|${col.sheet ?? ''}|${norm(col.name)}|${header.id}`;
      if (pairs.has(pair)) return;
      pairs.add(pair);
      taken.add(`${col.slotId}|${header.id}`);
      inMp.add(header.id);
      out.push({ marketplaceId: mp.id, marketplace: mp.name, slotId: col.slotId, sheet: col.sheet, column: col.name, where: col.label, headerId: header.id, header: header.name, why });
    };
    const own = ownHeaders(headers, mp.id);
    // a computed concept stays computed: a header that is a formula on some
    // marketplace isn't given a column on another (Myntra's "cancelled on")
    const computed = new Set(headers.filter((h) => hasFormula(h) && linkOf(h)).map((h) => linkOf(h).headerId));

    // a. a column mapped into a common header → that marketplace's own header too
    for (const s of mp.fileSlots || []) {
      for (const m of s.mappings || []) {
        const target = own.get(m.headerId);
        if (!target || computed.has(m.headerId) || target.type === 'formula' || taken.has(`${s.id}|${target.id}`)) continue;
        const col = columns.find((c) => c.slotId === s.id && norm(c.name) === norm(m.sheetHeader) && (m.sheet == null || c.sheet === m.sheet));
        if (col) add(col, target, 'same as common');
      }
    }

    // b. by name — <code>_<file / sheet>_<column>, or a sub header of this
    // marketplace whose Our Header is <file / sheet>_<column>
    // (Flipkart_ORDERS_NEFT ID under "ORDERS_NEFT ID"). A sub header's Our
    // Header must name the file or sheet too: "Status" alone is a meaning
    // (c.), not this file's column.
    const named = headers
      .filter((h) => !h.reserved && !h.fixedKey && !h.primitive && h.type !== 'formula' && !inMp.has(h.id))
      .map((h) => {
        const l = linkOf(h);
        if (l) return l.marketplaceId === mp.id && byId.get(l.headerId) ? { h, rest: key(byId.get(l.headerId).name), sub: true } : null;
        const split = splitOf(h.name);
        return split?.marketplaceId === mp.id ? { h, rest: key(split.rest), sub: false } : null;
      })
      .filter(Boolean);
    for (const col of columns) {
      const ck = key(col.name);
      if (ck.length < 2) continue;
      const slot = slots.get(col.slotId);
      const places = [key(col.sheet), key(slot?.label), key(slot?.sourceFileName)].filter(Boolean);
      const fits = named
        .filter((x) => x.rest.endsWith(ck))
        .map((x) => ({ ...x, mid: x.rest.slice(0, x.rest.length - ck.length) }))
        .filter((x) => (x.mid ? places.some((p) => p.includes(x.mid)) : !x.sub))
        .sort((a, b) => b.mid.length - a.mid.length);
      if (!fits.length || (fits[1] && fits[1].mid.length === fits[0].mid.length)) continue; // none, or two equally good
      add(col, fits[0].h, 'by name');
    }

    // c. by meaning — each file's main sheet
    for (const s of mp.fileSlots || []) {
      const sheet = mainSheet(s);
      if (!sheet) continue;
      const cols = columns.filter((c) => c.slotId === s.id && c.sheet === sheet);
      for (const meaning of MEANINGS) {
        if (!meaning.anyFile && isReturnFile(s)) continue;
        const target = meaning.id ? byId.get(meaning.id) : own.get(baseNamed(headers, meaning.base)?.id);
        if (!target || target.type === 'formula' || taken.has(`${s.id}|${target.id}`)) continue;
        const col = meaning.aliases.map((a) => cols.find((c) => colKey(c.name) === a)).find(Boolean);
        if (col) add(col, target, 'by meaning');
      }
    }
  }
  return out;
}

function withColumns(config, list) {
  let next = config;
  const byMp = new Map();
  for (const x of list) byMp.set(x.marketplaceId, [...(byMp.get(x.marketplaceId) || []), x]);
  for (const [mid, items] of byMp) {
    next = withMarketplaceConfig(next, mid, (mc) => items.reduce(
      (acc, x) => withAddedMappings(acc, x.headerId, [{ slotId: x.slotId, sheet: x.sheet, name: x.column }]),
      mc,
    ));
  }
  return next;
}

// ── 2. formulas ───────────────────────────────────────────────────────────

// The marketplace whose own headers have the most formulas — the one the
// others copy from. The P&L chain's aren't counted (Auto Setup writes those
// itself), so a second run copies from the same one.
function sourceMarketplace(config, chainBaseIds) {
  const count = new Map();
  for (const h of config.headers || []) {
    const l = linkOf(h);
    if (l && hasFormula(h) && !chainBaseIds.has(l.headerId)) count.set(l.marketplaceId, (count.get(l.marketplaceId) || 0) + 1);
  }
  const [best] = [...count].sort((a, b) => b[1] - a[1]);
  return best ? (config.marketplaces || []).find((m) => m.id === best[0]) || null : null;
}

// The status words the source's formulas use, by meaning → { concept: [words] }.
function wordsUsed(config, source, statusNames) {
  const out = {};
  for (const h of config.headers || []) {
    if (linkOf(h)?.marketplaceId !== source.id || !hasFormula(h)) continue;
    withStatusWords(h.formula, statusNames, (w) => {
      const c = conceptOf(w);
      if (c) out[c] = [...new Set([...(out[c] || []), w])];
      return [w];
    });
  }
  return out;
}

// What a marketplace's status column holds, from the sample values saved
// with its files.
function statusSamples(mp, statusIds) {
  const seen = new Set();
  for (const s of mp.fileSlots || []) {
    for (const m of s.mappings || []) {
      if (!statusIds.has(m.headerId)) continue;
      for (const v of [].concat(s.sampleValues?.[m.sheetHeader] ?? [])) if (String(v ?? '').trim()) seen.add(String(v).trim());
    }
  }
  return [...seen].slice(0, 12);
}

const stripEquals = (f) => String(f || '').trim().replace(/^=+\s*/, '');

function planFormulas(config, statusWordsIn = {}) {
  const headers = config.headers || [];
  const mps = config.marketplaces || [];
  const refNames = [...headers.map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES]; // one array — formula.js remembers its work per array
  const rewrite = makeRefRewriter(refNames);
  const refsMemo = new Map();
  const refsOf = (f) => {
    if (!refsMemo.has(f)) refsMemo.set(f, plainRefs(f, refNames));
    return refsMemo.get(f);
  };
  const statusBase = baseNamed(headers, 'Status');
  const statusHeaders = headers.filter((h) => linkOf(h)?.headerId === statusBase?.id || h.id === statusBase?.id);
  const statusNames = new Set(statusHeaders.map((h) => norm(h.name)));
  const chainBaseIds = new Set(PNL_CHAIN.map((line) => baseNamed(headers, line.base)?.id).filter(Boolean));
  const source = sourceMarketplace(config, chainBaseIds);
  const used = source ? wordsUsed(config, source, statusNames) : {};
  const splitter = prefixSplitter(mps);
  const splitOf = new Map(headers.filter((h) => !linkOf(h)).map((h) => [h.id, splitter(h.name)]));
  const concepts = STATUS_CONCEPTS.filter((c) => used[c]);

  const status = [];
  const formulas = [];
  const skipped = [];
  const planned = new Map(); // header id → formula
  const fromSource = new Map(); // header id → { formula, from } — a P&L line's copy, tried first in b.
  const mappedIn = (mp) => new Set((mp.fileSlots || []).flatMap((s) => (s.mappings || []).map((m) => m.headerId)));

  // a. copied from the source marketplace
  if (source) {
    const fromOwn = ownHeaders(headers, source.id);
    for (const mp of mps) {
      if (mp.id === source.id) continue;
      const known = knownStatusOf(mp.name);
      const words = Object.fromEntries(concepts.map((c) => [c, statusWordsIn[mp.id]?.[c] ?? known?.[c] ?? used[c]]));
      const ownStatusIds = new Set(statusHeaders.filter((h) => !linkOf(h) || linkOf(h).marketplaceId === mp.id).map((h) => h.id));
      if (concepts.length) status.push({ marketplaceId: mp.id, marketplace: mp.name, words, samples: statusSamples(mp, ownStatusIds), known: !!known });

      const own = ownHeaders(headers, mp.id);
      const swaps = new Map();
      const missing = new Map(); // lower-cased source name → why
      for (const [baseId, h] of fromOwn) {
        const there = own.get(baseId);
        if (there) swaps.set(norm(h.name), there.name);
        else missing.set(norm(h.name), `${mp.name} has no header for “${headers.find((x) => x.id === baseId)?.name}”`);
      }
      const twins = new Map(); // this marketplace's other headers by the rest of their name
      for (const [id, split] of splitOf) if (split?.marketplaceId === mp.id && !twins.has(key(split.rest))) twins.set(key(split.rest), headers.find((x) => x.id === id));
      for (const [id, split] of splitOf) { // the source's other headers — MS_Total Cost → FL_Total Cost
        if (split?.marketplaceId !== source.id) continue;
        const h = headers.find((x) => x.id === id);
        const twin = twins.get(key(split.rest));
        if (twin) swaps.set(norm(h.name), twin.name);
        else missing.set(norm(h.name), `no ${mp.name} header like “${h.name}”`);
      }
      const mapped = mappedIn(mp);
      const swapWord = (w) => {
        const c = conceptOf(w);
        return c && words[c]?.length ? words[c] : [w];
      };
      for (const [baseId, from] of fromOwn) {
        const to = own.get(baseId);
        if (!hasFormula(from) || !to || hasFormula(to) || mapped.has(to.id)) continue;
        const gaps = refsOf(from.formula).concat(refsIn(from.formula)).map((r) => missing.get(norm(r))).filter(Boolean);
        if (gaps.length) { skipped.push({ marketplace: mp.name, header: to.name, why: `can’t copy ${from.name}: ${[...new Set(gaps)].join('; ')}` }); continue; }
        const formula = withStatusWords(stripEquals(rewrite(from.formula, swaps)), statusNames, swapWord);
        // a P&L line is written only where it has values — b. tries this copy first
        if (chainBaseIds.has(baseId)) { fromSource.set(to.id, { formula, from: from.name }); continue; }
        planned.set(to.id, formula);
        formulas.push({ marketplace: mp.name, headerId: to.id, header: to.name, formula, why: `copied from ${from.name}` });
      }
    }
  }

  // b. the profit chain — everywhere, where it can be worked out
  const byName = new Map(headers.map((h) => [norm(h.name), h]));
  const builtins = new Set(AGGREGATE_BUILTIN_NAMES.map(norm));
  for (const mp of mps) {
    const own = ownHeaders(headers, mp.id);
    const mapped = mappedIn(mp);
    const fed = fedOn(config, mp, planned, refsOf);
    // What's really missing behind a header with no value: a formula's own
    // empty headers, down to the ones that need a column (Myntra_P&L Before
    // EXP → Myntra_Order Wise Settlement).
    const rootGaps = (names, seen = new Set()) => [...new Set(names.flatMap((n) => {
      const h = byName.get(norm(n));
      const f = h ? planned.get(h.id) ?? (hasFormula(h) ? h.formula : '') : '';
      if (!h || !f || seen.has(h.id)) return [n];
      seen.add(h.id);
      const inner = refsOf(f).filter((r) => !builtins.has(norm(r)) && !fed.has(byName.get(norm(r))?.id));
      return inner.length ? rootGaps(inner, seen) : [n];
    }))];
    // A line's formulas, made concrete for this marketplace: the source's own
    // (copied), then the standard ones — `gaps` = the headers with no value.
    const unfed = (f) => refsOf(f).filter((n) => !builtins.has(norm(n)) && !fed.has(byName.get(norm(n))?.id));
    const candidates = (line, target) => [
      ...(fromSource.has(target.id) ? [{ ...fromSource.get(target.id), why: `copied from ${fromSource.get(target.id).from}` }] : []),
      ...line.formulas.map((tpl) => {
        const names = [...tpl.matchAll(/\[([^[\]]+)\]/g)].map((m) => m[1]);
        const resolved = names.map((n) => (n.startsWith('@') ? own.get(baseNamed(headers, n.slice(1))?.id) : baseNamed(headers, n)));
        const missing = names.filter((n, i) => !resolved[i]).map((n) => (n.startsWith('@') ? `${mp.name}_${n.slice(1)}` : n));
        return { formula: missing.length ? null : names.reduce((f, n, i) => f.replace(`[${n}]`, `[${resolved[i].name}]`), tpl), missing, why: 'P&L' };
      }),
    ].map((c) => ({ ...c, gaps: c.formula ? unfed(c.formula) : c.missing }));
    for (const line of PNL_CHAIN) {
      const target = own.get(baseNamed(headers, line.base)?.id);
      if (!target || hasFormula(target) || planned.has(target.id) || mapped.has(target.id)) continue;
      const list = candidates(line, target);
      const chosen = list.find((c) => c.formula && !c.gaps.length);
      if (chosen) {
        planned.set(target.id, chosen.formula);
        fed.add(target.id); // every header it reads has a value, so it has one
        formulas.push({ marketplace: mp.name, headerId: target.id, header: target.name, formula: chosen.formula, why: chosen.why });
      } else {
        const roots = rootGaps(list[0].gaps);
        skipped.push({ marketplace: mp.name, header: target.name, why: `nothing gives ${roots.join(', ')} a value yet — map a column to ${roots.length === 1 ? 'it' : 'them'} (or give ${roots.length === 1 ? 'it' : 'them'} a formula), then run Auto Setup again` });
      }
    }
  }
  return { source: source?.name || null, concepts, status, formulas, skipped, planned };
}

function withFormulas(config, planned) {
  if (!planned.size) return config;
  return { ...config, headers: config.headers.map((h) => (planned.has(h.id) ? { ...h, type: 'formula', formula: planned.get(h.id) } : h)) };
}

// ── the plan ──────────────────────────────────────────────────────────────

// → { mappings, formulas, skipped, status, source, concepts, config }:
// `config` = everything applied. `statusWords` = { [marketplaceId]:
// { [concept]: [words] } } — the words to use instead of the defaults.
export function planAutoSetup(config, { statusWords = {} } = {}) {
  // A column mapped now can lead to another ("same as common" reads the
  // mappings) — so until nothing new turns up, and one press does it all.
  const mappings = [];
  let mappedConfig = config;
  for (let round = 0; round < 4; round += 1) {
    const more = planColumns(mappedConfig);
    if (!more.length) break;
    mappings.push(...more);
    mappedConfig = withColumns(mappedConfig, more);
  }
  const { planned, ...rest } = planFormulas(mappedConfig, statusWords);
  return { mappings, ...rest, config: withFormulas(mappedConfig, planned) };
}
