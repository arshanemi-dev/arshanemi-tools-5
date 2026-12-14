import { AGGREGATE_BUILTIN_NAMES, capWords, makeHeader } from '@/data/templateSchema';
import { SKIP_KEY, headerNameProblem, withHeadersRenamed } from './headerUsage';
import { FORMULA_NOTE_MAX } from './formulaNote';
import { normHeader } from '@/data/platforms/canonical';
import { marketplaceColumns, withAddedMappings } from './marketplaceHeaders';
import { marketplaceConfigOf, withMarketplaceConfig } from './versionMarketplaces';

// Marketplace headers — one Our Header per marketplace that feeds a common
// Our Header. "Cancelled" is the common header every dashboard shows; each
// marketplace works it out its own way in its own header — "Meesho_Cancelled",
// "Amazon_Cancelled", "Flipkart_Cancelled" — and those are mapped into it
// (`fromHeaders`, the Header section's Our Headers column). On a marketplace's
// dashboard the common header takes the value of the first of them that has
// one (resolveTemplate rowReaders / seedGroupValue) — nothing new there.
//
// What this file adds is the LINK: a marketplace header carries
// `marketplaceLink: { marketplaceId, headerId }` — which marketplace it is
// for and which common header it feeds. A linked header's name is never
// typed: it is always "<Marketplace name>_<common header name>"
// (finalHeaderName), and withMarketplaceHeaderLinks keeps it that way after
// every edit of the Global Settings draft — rename a marketplace or the
// common header and every linked header is renamed to match, with every
// formula that named it rewritten (withHeadersRenamed). Its hover Description
// is what the common header's ⓘ shows on that marketplace's dashboard
// (marketplaceDescriptions → effectiveConfig.js), and on that dashboard the
// common header reads ONLY that marketplace's header (withMarketplaceSources)
// — "the first with a value" alone would let Meesho's COUNT(…), which is 0
// on Amazon's rows (a value), win on Amazon's dashboard too.
//
// Headers are two levels: Our Headers, and under each its sub headers — one
// per marketplace, always "<Marketplace>_<Our Header>". Linking is automatic
// where the name says it: "&MS Cancelled", "MS_Cancelled" or "Meesho
// Cancelled" is Meesho's "Cancelled" (MS = Meesho, FL = Flipkart, MYN =
// Myntra, AMA = Amazon — codeFits), so it is linked, mapped into "Cancelled"
// and renamed "Meesho_Cancelled"; with no "Cancelled" yet, that Our Header
// is made (subHeaderPlan). A header the admin unmaps from its Our Header
// gets `marketplaceAuto: false` and is left alone from then on. All pure.

export const LINK_KEY = 'marketplaceLink';
export const AUTO_KEY = 'marketplaceAuto';

const norm = (s) => String(s ?? '').trim().toLowerCase();
// "AD_Views" and "AD Views" are one name when matching.
const squash = (s) => norm(s).replace(/[\s_-]+/g, '');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "Meesho" + "Cancelled" → "Meesho_Cancelled".
export function finalHeaderName(marketplaceName, baseName) {
  return `${String(marketplaceName ?? '').trim() || 'Marketplace'}_${String(baseName ?? '').trim()}`;
}

// The header's link, or null when it has none (or a broken one).
export function linkOf(h) {
  const l = h?.[LINK_KEY];
  return l && typeof l === 'object' && l.marketplaceId && l.headerId ? l : null;
}

// Can `h` take its value from marketplace headers? The same rule as the
// Header section's Mapped button: not a Formula (it works itself out), not
// an engine metric, and not itself a marketplace header (no chains).
// Engine values that are spent per marketplace and so take each marketplace's
// own header too: the ads spend (Ads Cost ← Meesho_Ads Cost, read from the
// Payment file's Ads Cost tab). Where a marketplace has its own header with a
// value, Ads Cost shows that; elsewhere the engine's (resolveTemplate.js).
export const MARKETPLACE_PRIMITIVES = new Set(['adsCost']);
// (`worksItself` — a built-in the dashboard works out itself, Low Settlement
// Order-Id: nothing per marketplace to read.)
export const canTakeMarketplaceHeaders = (h) => !!h && !h.worksItself && h.type !== 'formula' && (!h.primitive || MARKETPLACE_PRIMITIVES.has(h.primitive)) && !linkOf(h);

// The column a marketplace's own header of an engine value reads by itself
// when it is made: the Ads Cost tab's Total Ads Cost (what was cut from the
// payout, GST in) — only where that marketplace's files have that tab.
const PRIMITIVE_COLUMNS = { adsCost: { sheet: /\bads?\b|advert/i, columns: ['totaladscost', 'totaladcost'] } };
function withPrimitiveColumn(config, base, header, marketplaceId) {
  const want = PRIMITIVE_COLUMNS[base?.primitive];
  const entry = (config.marketplaces || []).find((m) => m.id === marketplaceId);
  if (!want || !entry) return config;
  const cols = marketplaceColumns(marketplaceConfigOf(entry))
    .filter((c) => c.sheet && want.sheet.test(c.sheet) && want.columns.includes(normHeader(c.name)));
  if (!cols.length) return config;
  return withMarketplaceConfig(config, marketplaceId, (mc) => withAddedMappings(mc, header.id, cols.slice(0, 1)));
}

const withoutLink = (h) => {
  const { [LINK_KEY]: _drop, ...rest } = h;
  return rest;
};

// Does `code` ("MS", "FL", "MYN", "AMA") stand for the marketplace `name`?
// It starts with the name's first letter and its letters come in the name
// in that order: MS = M(ee)S(ho), FL = FL(ipkart), MYN = MY(N)tra,
// AMA = AMA(zon).
export function codeFits(code, name) {
  const c = String(code || '').toLowerCase();
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (c.length < 2 || !n || c[0] !== n[0]) return false;
  let i = 0;
  for (const ch of n) {
    if (ch === c[i]) i += 1;
    if (i === c.length) return true;
  }
  return false;
}

// A header name read as <marketplace> + <the rest>: "&MS Cancelled",
// "MS_Cancelled", "Meesho_Cancelled", "Meesho Cancelled". The marketplace's
// full name first, else a 2–4 letter code that fits exactly one marketplace.
// → (name) → { marketplaceId, rest } or null — built once for a list of
// marketplaces (its patterns are made once).
export function prefixSplitter(marketplaces = []) {
  const named = marketplaces.filter((m) => String(m?.name || '').trim())
    .sort((a, b) => String(b.name).trim().length - String(a.name).trim().length)
    .map((m) => ({ m, re: new RegExp(`^[^A-Za-z0-9]*${escapeRe(String(m.name).trim())}[\\s_-]+(.+)$`, 'i') }));
  return (name) => {
    const text = String(name || '');
    for (const { m, re } of named) {
      const hit = text.match(re);
      if (hit) return { marketplaceId: m.id, rest: hit[1].trim() };
    }
    const hit = text.match(/^[^A-Za-z0-9]*([A-Za-z]{2,4})[\s_-]+(.+)$/);
    if (!hit) return null;
    const fits = named.filter(({ m }) => codeFits(hit[1], m.name));
    return fits.length === 1 ? { marketplaceId: fits[0].m.id, rest: hit[2].trim() } : null;
  };
}
export const splitMarketplacePrefix = (name, marketplaces = []) => prefixSplitter(marketplaces)(name);

// A short, steady id for an Our Header made from a name — the same name
// gives the same id every time the draft is worked out.
function idFor(name, ids) {
  let hash = 2166136261;
  for (const ch of squash(name)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  let id = `hdr_${hash.toString(36)}`;
  while (ids.has(id)) id += 'x';
  ids.add(id);
  return id;
}

// The Our Header made for a marketplace header that has none yet: named
// like the rest of its name, its type (a Formula's comes out a Number) and
// format, nothing else — it takes the value of its sub headers.
function ourHeaderFor(name, sub, ids) {
  const type = sub.type && sub.type !== 'formula' ? sub.type : 'number';
  return {
    id: idFor(name, ids),
    name,
    type,
    formula: '',
    source: 'manual',
    primitive: null,
    mappedFrom: null,
    note: '',
    description: '',
    format: type === 'date' ? 'text' : sub.format || (type === 'text' || type === 'alphanumeric' ? 'text' : 'money'),
    signed: false,
    showInTable: true,
    ...(sub.createdAt ? { createdAt: sub.createdAt } : {}),
  };
}

// Our Headers are one level, their sub headers the next: every header named
// after a marketplace ("&MS Cancelled", "MS_Forward Shipping Cost",
// "FL_ORDERS_NEFT ID") is a sub header, and the rest of its name is its Our
// Header — "Cancelled", "Forward Shipping Cost", "ORDERS_NEFT ID". That Our
// Header is, in order: the one named like the rest; else the one it is
// already mapped into (the old "&MS Dispatch Cust Return %" → "Dispatch to
// Cust Return %"); else a new one, named like the rest (made once, for
// every marketplace's). Left out: one the admin unmapped
// (`marketplaceAuto: false`), built-in / required / engine headers, an Our
// Header itself (others are mapped into it), and — listed in `skipped`, with
// why — one whose Our Header can't take sub headers (a Formula) or already
// has that marketplace's.
// → { links: [{ header, baseId, marketplaceId }], creates: [Our Header], skipped: [{ header, why }] }
export function subHeaderPlan(config) {
  const headers = config?.headers || [];
  const mps = config?.marketplaces || [];
  const out = { links: [], creates: [], skipped: [] };
  if (!mps.length || !headers.length) return out;
  const split = prefixSplitter(mps);
  const mpName = new Map(mps.map((m) => [m.id, m.name]));
  const ids = new Set(headers.map((h) => h.id));
  const builtins = new Set(AGGREGATE_BUILTIN_NAMES.map(norm));
  const named = new Map(); // squashed name → the headers with it
  for (const h of headers) named.set(squash(h.name), [...(named.get(squash(h.name)) || []), h]);
  const feeding = new Map(); // header id → the headers it is mapped into
  for (const b of headers) for (const id of b.fromHeaders || []) if (id !== b.id) feeding.set(id, [...(feeding.get(id) || []), b]);
  const taken = new Set(headers.map(linkOf).filter(Boolean).map((l) => `${l.headerId}|${l.marketplaceId}`));
  const free = (base, mpId) => !taken.has(`${base.id}|${mpId}`);
  const made = new Map(); // squashed rest → an Our Header this plan makes

  // The headers to place, each with its marketplace and the rest of its name.
  const todo = headers
    .filter((h) => !(linkOf(h) || h[AUTO_KEY] === false || h.reserved || h.primitive || h.fixedKey || h.fromHeaders?.length))
    .map((h) => ({ h, s: split(h.name) }))
    .filter((x) => x.s?.rest);
  const sameNameOf = (h, rest) => (named.get(squash(rest)) || []).filter((x) => x.id !== h.id);
  // First every header whose Our Header is named exactly like the rest of its
  // name — "&MYN SKU ID" is Myntra's "SKU ID" before any other header only
  // mapped into "SKU ID" can claim that place.
  const placed = new Set();
  for (const { h, s } of todo) {
    const same = sameNameOf(h, s.rest);
    if (same.length !== 1 || !canTakeMarketplaceHeaders(same[0]) || !free(same[0], s.marketplaceId)) continue;
    taken.add(`${same[0].id}|${s.marketplaceId}`);
    out.links.push({ header: h, baseId: same[0].id, marketplaceId: s.marketplaceId });
    placed.add(h.id);
  }

  for (const { h, s } of todo) {
    if (placed.has(h.id)) continue;
    const { marketplaceId: mpId, rest } = s;
    const k = squash(rest);
    const sameName = sameNameOf(h, rest);
    const sameOk = sameName.length === 1 && canTakeMarketplaceHeaders(sameName[0]);
    const feeds = (feeding.get(h.id) || []).filter(canTakeMarketplaceHeaders);
    let base = null;
    if (feeds.length === 1 && free(feeds[0], mpId) && !sameName.length) base = feeds[0];
    else if (sameName.length) {
      const other = sameName[0];
      out.skipped.push({
        header: h,
        why: sameOk ? `“${other.name}” already has a ${mpName.get(mpId)} sub header`
          : other.type === 'formula' ? `its Our Header “${other.name}” is a Formula — make it a Number to put ${mpName.get(mpId)}’s under it`
            : `“${other.name}” can’t take sub headers`,
      });
      continue;
    } else {
      base = made.get(k) || null;
      if (!base) {
        if (/[[\]]/.test(rest) || builtins.has(norm(rest))) { out.skipped.push({ header: h, why: `“${rest}” can’t be an Our Header name` }); continue; }
        base = ourHeaderFor(rest, h, ids);
        made.set(k, base);
        out.creates.push(base);
      }
      if (!free(base, mpId)) { out.skipped.push({ header: h, why: `another ${mpName.get(mpId)} header goes under “${base.name}” too` }); continue; }
    }
    taken.add(`${base.id}|${mpId}`);
    out.links.push({ header: h, baseId: base.id, marketplaceId: mpId });
  }
  return out;
}

// The headers that would become sub headers now → [{ header, baseId, marketplaceId }].
export const nameMatches = (config) => subHeaderPlan(config).links;

// Link headers to a marketplace and an Our Header in one pass — `list` =
// [{ headerId, baseId, marketplaceId }]; each goes into its Our Header's
// `fromHeaders` too. A link made by hand or by name clears `marketplaceAuto`.
export function withHeadersLinked(config, list) {
  if (!list?.length) return config;
  const links = new Map(list.map((x) => [x.headerId, { marketplaceId: x.marketplaceId, headerId: x.baseId }]));
  const adds = new Map();
  for (const x of list) adds.set(x.baseId, [...(adds.get(x.baseId) || []), x.headerId]);
  return {
    ...config,
    headers: (config.headers || []).map((h) => {
      let next = h;
      if (links.has(h.id)) {
        const { [AUTO_KEY]: _auto, ...rest } = h;
        next = { ...rest, [LINK_KEY]: links.get(h.id) };
      }
      const add = (adds.get(h.id) || []).filter((id) => !(h.fromHeaders || []).includes(id));
      return add.length ? { ...next, fromHeaders: [...(h.fromHeaders || []), ...add] } : next;
    }),
  };
}

// headers → the marketplaces they were last found settled with — so the
// sync after an edit that touched neither (most typing) costs nothing.
const SETTLED = new WeakMap();
const NO_MARKETPLACES = {};

// The draft after any edit (and a version as it opens):
//  1. every header named after a marketplace becomes a sub header of its
//     Our Header, which is made when there is none (subHeaderPlan);
//  2. every link that no longer holds is dropped — its Our Header or
//     marketplace is gone, a second header claims the same pair, or the admin
//     unmapped it from the Our Header (× in the Our Headers column — then it
//     is also marked `marketplaceAuto: false`, so step 1 leaves it alone);
//  3. every linked header is renamed to its final name, all at once. A name
//     another header already has is skipped (the New table flags it).
// Returns `config` itself when nothing changes.
export function withMarketplaceHeaderLinks(config) {
  const before = config?.headers;
  if (!Array.isArray(before)) return config;
  const mpsKey = config.marketplaces ?? NO_MARKETPLACES;
  if (SETTLED.get(before) === mpsKey) return config;
  const marketplaces = new Map((config.marketplaces || []).map((m) => [m.id, m]));

  const plan = subHeaderPlan(config);
  let next = plan.creates.length ? { ...config, headers: [...config.headers, ...plan.creates] } : config;
  next = withHeadersLinked(next, plan.links.map((m) => ({ headerId: m.header.id, baseId: m.baseId, marketplaceId: m.marketplaceId })));

  const byId = new Map(next.headers.map((h) => [h.id, h]));
  const broken = new Map(); // header id → true when the admin unmapped it
  const taken = new Set(); // `${headerId}|${marketplaceId}` — the first one keeps it
  for (const h of next.headers) {
    if (!h?.[LINK_KEY]) continue;
    const l = linkOf(h);
    const base = l ? byId.get(l.headerId) : null;
    const pair = l ? `${l.headerId}|${l.marketplaceId}` : '';
    const there = !!base && base.id !== h.id && !linkOf(base) && marketplaces.has(l.marketplaceId);
    const mapped = there && (base.fromHeaders || []).includes(h.id);
    if (mapped && !taken.has(pair)) taken.add(pair);
    else broken.set(h.id, there && !mapped);
  }
  if (broken.size) {
    next = {
      ...next,
      headers: next.headers.map((h) => (broken.has(h.id) ? { ...withoutLink(h), ...(broken.get(h.id) ? { [AUTO_KEY]: false } : {}) } : h)),
    };
  }

  // An Our Header is never linked itself, so its name holds still while its
  // marketplace headers are renamed. A rename can free the name another one
  // was waiting for — hence the passes.
  const baseName = new Map(next.headers.map((h) => [h.id, h.name]));
  const count = new Map(); // lower-cased name → how many headers have it now
  for (const h of next.headers) count.set(norm(h.name), (count.get(norm(h.name)) || 0) + 1);
  const builtins = new Set(AGGREGATE_BUILTIN_NAMES.map(norm));
  const renames = new Map();
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (const h of next.headers) {
      const l = linkOf(h);
      if (!l) continue;
      const now = renames.get(h.id) ?? h.name;
      const want = finalHeaderName(marketplaces.get(l.marketplaceId).name, baseName.get(l.headerId));
      if (now === want) continue;
      const key = norm(want);
      const others = (count.get(key) || 0) - (key === norm(now) ? 1 : 0);
      if (others > 0 || /[[\]]/.test(want) || builtins.has(key)) continue;
      count.set(norm(now), count.get(norm(now)) - 1);
      count.set(key, (count.get(key) || 0) + 1);
      renames.set(h.id, want);
      moved = true;
    }
    if (!moved) break;
  }
  if (renames.size) next = withHeadersRenamed(next, renames);
  if (next === config) SETTLED.set(before, mpsKey);
  return next;
}

// What `after` changed against `before` — the headers it made sub headers
// (their names then and now) and how many Our Headers it made for them:
// what opening a version did by itself (useGlobalTemplateDraft).
// → { items: [{ from, to }], made } — null when nothing.
export function newlyLinked(before, after) {
  const old = new Map((before?.headers || []).map((h) => [h.id, h]));
  const items = (after?.headers || [])
    .filter((h) => linkOf(h) && old.has(h.id) && !linkOf(old.get(h.id)))
    .map((h) => ({ from: old.get(h.id).name, to: h.name }));
  const made = (after?.headers || []).filter((h) => !old.has(h.id)).length;
  return items.length || made ? { items, made } : null;
}

// { [marketplaceId]: header } — the marketplace headers of common header `baseId`.
export function linkedHeadersOf(headers, baseId) {
  const out = new Map();
  for (const h of headers || []) {
    const l = linkOf(h);
    if (l?.headerId === baseId && !out.has(l.marketplaceId)) out.set(l.marketplaceId, h);
  }
  return out;
}

// The type a marketplace header has without a formula of its own — its
// common header's (a Number, Text, Date… read from its own sheet columns).
export const plainTypeOf = (base) => (base?.type && base.type !== 'formula' ? base.type : 'number');

// The fields a marketplace header row edits (formula, description, details)
// as a patch of that header: a formula makes it a Formula; clearing it gives
// it back its common header's type. `formulaNote` = the admin's // note.
export function marketplaceHeaderPatch(header, base, { formula = '', description = '', details = '', formulaNote } = {}) {
  const f = String(formula || '').trim();
  const patch = { description: capWords(String(description || '').trim()), details: String(details || '').trim() };
  if (formulaNote !== undefined) patch.formulaNote = String(formulaNote || '').trim().slice(0, FORMULA_NOTE_MAX); // the admin's // note on it
  if (f) return { ...patch, type: 'formula', formula: f, format: header?.format || base?.format || 'money' };
  if (header?.type === 'formula') {
    const type = plainTypeOf(base);
    return { ...patch, type, formula: '', format: type === 'date' ? 'text' : base?.format || 'money' };
  }
  return patch;
}

// Why the marketplace header of `baseId` for `marketplaceId` can't be made
// (its final name is taken…), or ''.
export function marketplaceHeaderProblem(config, baseId, marketplaceId, { includeCalculated = false } = {}) {
  const base = (config.headers || []).find((h) => h.id === baseId);
  const mp = (config.marketplaces || []).find((m) => m.id === marketplaceId);
  if (!base || !mp) return 'That header or marketplace is gone';
  if (linkOf(base)) return `“${base.name}” is already a marketplace header`;
  if (base.worksItself) return `“${base.name}” is worked out by the dashboard — it takes no marketplace headers`;
  if (!includeCalculated && !canTakeMarketplaceHeaders(base)) return `“${base.name}” is ${base.type === 'formula' ? 'a Formula' : 'worked out by the engine'} — it can’t take marketplace headers`;
  if (linkedHeadersOf(config.headers, baseId).has(marketplaceId)) return `“${base.name}” already has a ${mp.name} header`;
  return headerNameProblem(config, null, finalHeaderName(mp.name, base.name));
}

// The Our Header `h` with `marketplaceId` off its deleted-on-purpose list
// (SKIP_KEY) — its header for that marketplace is being made again.
function withoutSkip(h, marketplaceId) {
  if (!(h[SKIP_KEY] || []).includes(marketplaceId)) return h;
  const left = h[SKIP_KEY].filter((id) => id !== marketplaceId);
  const { [SKIP_KEY]: _drop, ...rest } = h;
  return left.length ? { ...rest, [SKIP_KEY]: left } : rest;
}

// Make the marketplace header of common header `baseId` for `marketplaceId`
// — named "<Marketplace>_<Header>", linked, mapped into the common header,
// Hidden on the dashboard (the common header shows its value), and put in
// the category named like the marketplace when there is one.
// → { config, header } (header null when it can't be made — see
// marketplaceHeaderProblem).
export function withMarketplaceHeaderAdded(config, baseId, marketplaceId, fields = {}, options) {
  if (marketplaceHeaderProblem(config, baseId, marketplaceId, options)) return { config, header: null };
  const base = config.headers.find((h) => h.id === baseId);
  const mp = config.marketplaces.find((m) => m.id === marketplaceId);
  const type = plainTypeOf(base);
  const group = (config.headerGroups || []).find((g) => g.kind !== 'general' && norm(g.name) === norm(mp.name));
  const header = {
    ...makeHeader({ name: finalHeaderName(mp.name, base.name), type, source: 'manual' }),
    format: type === 'date' ? 'text' : base.format || 'money',
    details: '',
    [LINK_KEY]: { marketplaceId, headerId: baseId },
    isHidden: true,
    ...(group ? { groupId: group.id } : {}),
  };
  Object.assign(header, marketplaceHeaderPatch(header, base, fields));
  const made = {
    header,
    config: {
      ...config,
      headers: [
        ...config.headers.map((h) => (h.id === baseId ? withoutSkip({ ...h, fromHeaders: [...new Set([...(h.fromHeaders || []), header.id])] }, marketplaceId) : h)),
        header,
      ],
    },
  };
  // A marketplace's own header of an engine value (Meesho_Ads Cost) reads its
  // column straight away — the Ads Cost tab's Total Ads Cost.
  return base.primitive ? { ...made, config: withPrimitiveColumn(made.config, base, header, marketplaceId) } : made;
}

// Fill missing marketplace headers while keeping existing mappings and formulas
// — except the ones deleted on purpose (the Our Header's SKIP_KEY list,
// headerUsage.js withoutHeaders).
export function withAllMarketplaceHeaders(config) {
  let next = config;
  for (const base of (config.headers || []).filter((header) => !linkOf(header))) {
    const linked = linkedHeadersOf(next.headers, base.id);
    const skip = new Set(base[SKIP_KEY] || []);
    for (const marketplace of config.marketplaces || []) {
      if (!linked.has(marketplace.id) && !skip.has(marketplace.id)) {
        next = withMarketplaceHeaderAdded(next, base.id, marketplace.id, {}, { includeCalculated: true }).config;
      }
    }
  }
  return next;
}

// Add a header the two-level way: marketplaces first, then the name. The
// Our Header `form` (made unless one by that name is there) and, under it, a
// sub header "<Marketplace>_<name>" for each of `marketplaceIds`. A name typed
// with a marketplace in front ("MS_Cancelled", "&FL Cancelled") is that
// marketplace's: the prefix picks it and isn't part of the name. A Formula
// Our Header gets no sub headers (it works itself out).
// → { config, base, subs: [names], existed } | { config, problem }
export function withOurHeaderAdded(config, form, marketplaceIds = []) {
  const mps = config.marketplaces || [];
  const split = prefixSplitter(mps)(form.name);
  const name = String(split ? split.rest : form.name || '').trim();
  const picks = [...new Set([...(split ? [split.marketplaceId] : []), ...marketplaceIds])].filter((id) => mps.some((m) => m.id === id));
  const existing = (config.headers || []).find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;
  let next = config;
  let base = existing;
  if (existing) {
    if (!picks.length) return { config, problem: `Another header is already called “${existing.name}” — pick the marketplaces to add its sub headers` };
    if (!canTakeMarketplaceHeaders(existing)) return { config, problem: `“${existing.name}” is ${existing.type === 'formula' ? 'a Formula' : 'worked out by the engine'} — it takes no marketplace sub headers` };
  } else {
    const problem = headerNameProblem(config, form.id, name);
    if (problem) return { config, problem };
    base = { ...form, name };
    next = { ...config, headers: [...(config.headers || []), base] };
  }
  const subs = [];
  if (canTakeMarketplaceHeaders(base)) {
    for (const mid of picks) {
      if (marketplaceHeaderProblem(next, base.id, mid)) continue;
      const made = withMarketplaceHeaderAdded(next, base.id, mid);
      next = made.config;
      subs.push(made.header.name);
    }
  }
  if (existing && !subs.length) return { config, problem: `“${existing.name}” already has a sub header for every marketplace picked` };
  return { config: next, base, subs, existed: !!existing };
}

// Link an existing header (one already mapped into `baseId`, e.g. an old
// "&MS Cancelled") to `marketplaceId` — the next sync renames it.
export function withHeaderLinked(config, headerId, baseId, marketplaceId) {
  return withHeadersLinked(config, [{ headerId, baseId, marketplaceId }]);
}

// The marketplace an unlinked header mapped into a common header most likely
// belongs to: its name starts with the marketplace's name or code ("&MS …"),
// its category is named like the marketplace, or it is mapped to sheet
// columns of that one marketplace only. null when nothing points at exactly one.
export function guessMarketplaceId(config, header) {
  const mps = config?.marketplaces || [];
  const one = (list) => (list.length === 1 ? list[0].id : null);
  const byPrefix = splitMarketplacePrefix(header?.name, mps); // "&MS …" → Meesho
  if (byPrefix) return byPrefix.marketplaceId;
  const group = (config?.headerGroups || []).find((g) => g.id === header?.groupId);
  if (group) {
    const id = one(mps.filter((m) => norm(m.name) === norm(group.name)));
    if (id) return id;
  }
  const name = norm(header?.name);
  const byName = one(mps.filter((m) => norm(m.name) && name.startsWith(norm(m.name))));
  if (byName) return byName;
  return one(mps.filter((m) => (m.fileSlots || []).some((s) => (s.mappings || []).some((x) => x.headerId === header?.id))));
}

// Every header mapped into a common header but not linked to a marketplace
// yet whose marketplace can be guessed — what "Link & rename" does.
// → [{ header, base, marketplaceId, to }] (one per common header + marketplace).
export function linkSuggestions(config) {
  const headers = config?.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const mpName = new Map((config?.marketplaces || []).map((m) => [m.id, m.name]));
  const out = [];
  for (const base of headers) {
    if (!canTakeMarketplaceHeaders(base) || !base.fromHeaders?.length) continue;
    const taken = new Set(linkedHeadersOf(headers, base.id).keys());
    for (const id of base.fromHeaders) {
      const h = byId.get(id);
      if (!h || linkOf(h) || h.id === base.id || h.primitive) continue;
      const marketplaceId = guessMarketplaceId(config, h);
      if (!marketplaceId || taken.has(marketplaceId)) continue;
      taken.add(marketplaceId);
      out.push({ header: h, base, marketplaceId, to: finalHeaderName(mpName.get(marketplaceId), base.name) });
    }
  }
  return out;
}

// The headers as one marketplace's dashboard reads them: a common header
// takes its value from that marketplace's own header (first), never from
// another marketplace's; headers mapped in without a link stay as they were,
// after it. No marketplace (Template Settings' preview) → as they are.
export function withMarketplaceSources(headers, marketplaceId) {
  const list = headers || [];
  if (!marketplaceId || !list.some((h) => h?.[LINK_KEY])) return list;
  const links = new Map(list.map((h) => [h.id, linkOf(h)]));
  return list.map((h) => {
    if (!h.fromHeaders?.length) return h;
    const own = [];
    const rest = [];
    for (const id of h.fromHeaders) {
      const l = links.get(id);
      if (l?.headerId !== h.id) rest.push(id);
      else if (l.marketplaceId === marketplaceId) own.push(id);
    }
    const next = [...own, ...rest];
    return next.length === h.fromHeaders.length && next.every((id, i) => id === h.fromHeaders[i]) ? h : { ...h, fromHeaders: next };
  });
}

// The formula a dashboard column's ⓘ shows (DashboardWorkspace → the tables'
// HeaderInfoTip): a Formula header's own; for a common header that takes its
// value from the open marketplace's own header ("Final P&L" ← "Meesho_Final
// P&L"), that header's formula and its name. A column read straight off a
// sheet has none. → Map(header id → { formula, from }).
const formulaText = (h) => (h?.type === 'formula' ? String(h.formula ?? '').trim().replace(/^=\s*/, '') : '');
export function headerInfoFormulas(headers, marketplaceId) {
  const out = new Map();
  const list = headers || [];
  for (const h of list) if (formulaText(h)) out.set(h.id, { formula: formulaText(h), from: '' });
  if (!marketplaceId) return out;
  for (const h of list) {
    const l = linkOf(h);
    if (l?.marketplaceId !== marketplaceId || !formulaText(h)) continue;
    const common = list.find((x) => x.id === l.headerId);
    if (common && common.type !== 'formula') out.set(common.id, { formula: formulaText(h), from: h.name });
  }
  return out;
}

// What the common header's ⓘ shows on one marketplace's dashboard: its
// marketplace header's own Description, when it has one.
// → Map(common header id → description).
export function marketplaceDescriptions(headers, marketplaceId) {
  const out = new Map();
  if (!marketplaceId) return out;
  for (const h of headers || []) {
    const l = linkOf(h);
    if (l?.marketplaceId === marketplaceId && String(h.description || '').trim()) out.set(l.headerId, h.description);
  }
  return out;
}
