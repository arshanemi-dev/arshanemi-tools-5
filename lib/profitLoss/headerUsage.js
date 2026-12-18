import { AGGREGATE_BUILTIN_NAMES, refsIn } from '@/data/templateSchema';
import { AGG_FN_RE, formulaRefs, labelPattern } from './formula';

// Where an Our Header (global config header) is used, and how to rename or
// remove one without leaving the config pointing at it.

const norm = (s) => String(s ?? '').trim().toLowerCase();

// Every name a formula of this config can reference — the headers' and the
// built-ins' (the list resolveTemplate evaluates formulas against).
const refNamesOf = (config) => [...(config?.headers || []).map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];

// Does `formula` name the header whose lower-cased name is `key` — as
// [Name], as a bare Name (the tokenizer reads a known name without brackets
// too) or in SUM / COUNT([Name])?
const refsName = (formula, key, refNames) =>
  refsIn(formula).some((r) => norm(r) === key) || formulaRefs(formula, refNames).some((r) => norm(r) === key);

// One formula with every reference to the header `from` pointing at `to`:
// [From], a bare From and SUM / COUNT([From], …), found the way the
// evaluator finds them, against the names the formula was written with
// (`refNames`). A COUNT's filter values are text, not references, so they
// stay as typed — COUNT([Status], "Delivered") keeps its "Delivered" when the
// Delivered header is renamed. The new name is always written as [To]: a
// bracket can't run into the text around it.
export function renameRef(formula, from, to, refNames = []) {
  return renameRefsWith(formula, new Map([[norm(from), to]]), refPattern([...refNames, from]));
}

// What finds a formula's references: TODAY() first, then [bracketed], then
// any bare name of `refNames` (longest first). Built once per rename.
const refPattern = (refNames) => new RegExp(`(\\btoday\\s*\\(\\s*\\))|\\[([^[\\]]+)\\]|(${labelPattern(refNames)})`, 'gi');

// renameRef for several renames at once — `swaps` = Map(lower-cased old name
// → new name), each reference looked up once (so A → B and B → C in one go
// is right).
function renameRefsWith(formula, swaps, re) {
  if (!formula || typeof formula !== 'string') return formula;
  const swap = (text) => text.replace(re, (whole, today, bracketed, bare) => {
    const to = today ? undefined : swaps.get(norm(bracketed ?? bare));
    return to ? `[${to}]` : whole;
  });
  let out = '';
  let last = 0;
  for (const m of formula.matchAll(AGG_FN_RE)) {
    out += swap(formula.slice(last, m.index));
    // The column AND a condition header — SUM([X], [Status], "Delivered").
    out += m[0].replace(/\[([^[\]]+)\]/g, (whole, name) => {
      const to = swaps.get(norm(name));
      return to ? `[${to}]` : whole;
    });
    last = m.index + m[0].length;
  }
  return out + swap(formula.slice(last));
}

// A reusable rewriter for many formulas written against `refNames`:
// (formula, swaps) → the formula with each reference whose lower-cased name
// is in `swaps` (Map → new name) written as [new name]. One pattern for all.
export function makeRefRewriter(refNames) {
  const re = refPattern(refNames);
  return (formula, swaps) => (swaps?.size ? renameRefsWith(formula, swaps, re) : formula);
}

// Rename several headers in one pass — `renames` = Map(header id → new
// name) — and write each new name into every formula that used the old one:
// other headers', the Title Cards' main and sub values, and the Tabs' /
// Overview Tabs' Total-row rules. One pattern for all of them, so renaming
// a few hundred headers (a marketplace's, when it is renamed) stays quick.
// Names aren't checked here (headerNameProblem). Pure.
export function withHeadersRenamed(config, renames) {
  const swaps = new Map();
  const names = new Map();
  for (const h of config?.headers || []) {
    const to = typeof renames.get(h.id) === 'string' ? renames.get(h.id).trim() : '';
    if (!to || to === h.name) continue;
    swaps.set(norm(h.name), to);
    names.set(h.id, to);
  }
  if (!swaps.size) return config;
  // The formulas first — read against the names they were written with, the
  // old ones among them — then the headers get their new names.
  const swapped = withRefsSwapped(config, swaps);
  return { ...swapped, headers: swapped.headers.map((h) => (names.has(h.id) ? { ...h, name: names.get(h.id) } : h)) };
}

// Every formula of the config — the headers', the Title Cards' main and sub
// values, and the Tabs' / Overview Tabs' Total-row rules — with each
// reference whose lower-cased name is in `swaps` (Map → another name)
// pointing at that other name instead. No header is renamed: this is how a
// formula moves from one header to another ([Meesho_Final P&L] →
// [Meesho_P&L]) before the first one is deleted. Pure.
export function withRefsSwapped(config, swaps) {
  if (!swaps?.size) return config;
  const re = refPattern(refNamesOf(config)); // the names every formula was written against
  const rename = (formula) => renameRefsWith(formula, swaps, re);
  const value = (v) => (v?.formula ? { ...v, formula: rename(v.formula) } : v);
  const withTotals = (t) => (t?.totals && typeof t.totals === 'object'
    ? { ...t, totals: Object.fromEntries(Object.entries(t.totals).map(([k, r]) => [k, r?.formula ? { ...r, formula: rename(r.formula) } : r])) }
    : t);
  return {
    ...config,
    headers: (config.headers || []).map((h) => (h.formula ? { ...h, formula: rename(h.formula) } : h)),
    titleCards: (config.titleCards || []).map((c) => ({ ...c, mainValue: value(c.mainValue), subValue: value(c.subValue) })),
    ...(Array.isArray(config.tabs) ? { tabs: config.tabs.map(withTotals) } : {}),
    ...(Array.isArray(config.overviewTabs) ? { overviewTabs: config.overviewTabs.map(withTotals) } : {}),
  };
}

// Why `name` can't be a header's name, or '' when it can: a formula names a
// header by its name, so no two headers (or a header and a built-in) may
// share one — renaming would merge their references — and a bracket would
// end the [reference] early.
export function headerNameProblem(config, id, name) {
  const key = norm(name);
  if (!key) return 'Give the header a name';
  const own = (config?.headers || []).find((h) => h.id === id);
  if (own && own.name.trim() === name.trim()) return ''; // keeping its own name (even one saved before this check)
  if (/[[\]]/.test(name)) return 'A header name can’t contain [ or ]';
  const clash = (config?.headers || []).find((h) => h.id !== id && norm(h.name) === key);
  if (clash) return `Another header is already called “${clash.name}”`;
  if (AGGREGATE_BUILTIN_NAMES.some((b) => norm(b) === key)) return `“${name.trim()}” is a built-in name`;
  return '';
}

// Edit one header (`patch` — any of its fields, the Edit popup's or just a
// rename). A new name is written into every formula that used the old one —
// other headers', the Title Cards' main and sub values and the Tabs' Total
// rules (withHeadersRenamed). Everything else points at a header by id, so
// it follows on its own: Tabs, Overview Tabs, Graphs, hierarchy levels and
// every marketplace's mappings. Pure.
export function withHeaderUpdate(config, id, patch) {
  const header = (config?.headers || []).find((h) => h.id === id);
  if (!header) return config;
  const to = typeof patch?.name === 'string' ? patch.name.trim() : header.name;
  const headers = config.headers.map((h) => (h.id === id ? { ...h, ...patch, name: header.name } : h));
  return withHeadersRenamed({ ...config, headers }, new Map([[id, to]]));
}

// An Our Header = one created in Global Settings (default / manual), never a
// marketplace sheet column copied in automatically (source 'extracted').
export const isOurHeader = (h) => !!h && h.source !== 'extracted';

// Picker options for the Tab / Overview Tab / Graph header lists in Template
// Settings: every header of the template — Our Headers and the marketplace
// sheet columns copied in (flagged "(sheet)" so the two read apart).
// `extra`: not one of Our Headers — a marketplace's own header
// (Meesho_…, Flipkart_…, Amazon_…, Myntra_…) or a sheet column. The lists
// hide those until their "Marketplace headers" switch is on
// (OurHeadersSwitch.jsx).
export const isMarketplaceHeader = (h) => !!h?.marketplaceLink?.headerId;
export function headerPickerOptions(headers) {
  return (headers || []).map((h) => ({
    id: h.id,
    name: isOurHeader(h) ? h.name : `${h.name} (sheet)`,
    ...(!isOurHeader(h) || isMarketplaceHeader(h) ? { extra: true } : {}),
  }));
}

// The options a list shows: Our Headers only, unless `showAll` — those
// already picked (`keepIds`) always stay, so a picked one never goes blank.
export function shownHeaderOptions(options, showAll, keepIds = []) {
  if (showAll) return options;
  const keep = new Set(keepIds);
  return options.filter((o) => !o.extra || keep.has(o.id));
}

// The formulas that name `header` — other headers' and the Title Cards'.
// → ['Header “Net” formula', 'Title Card “Bank”']. A header any formula
// names can't be deleted (HeaderSection): a [reference] to a deleted header
// only fails validation, but a bare-word one is just skipped, and the
// formula quietly computes something else.
export function formulaUsages(config, header) {
  if (!header) return [];
  const key = norm(header.name);
  const refNames = refNamesOf(config);
  const out = [];
  for (const h of config?.headers || []) {
    if (h.id !== header.id && h.type === 'formula' && refsName(h.formula, key, refNames)) out.push(`Header “${h.name}” formula`);
  }
  for (const c of config?.titleCards || []) {
    if (refsName(c.mainValue?.formula, key, refNames) || refsName(c.subValue?.formula, key, refNames)) out.push(`Title Card “${c.name}”`);
  }
  return out;
}

// → ['Tab “Dashboard”', 'Graph “Sales”', 'Header “Net” formula', ...]
export function headerUsages(config, header) {
  if (!header) return [];
  const { id } = header;
  const out = [];
  for (const t of config?.tabs || []) if ((t.headerIds || []).includes(id)) out.push(`Tab “${t.name}”`);
  for (const o of config?.overviewTabs || []) {
    if ((o.headerIds || []).includes(id) || (o.hierarchyHeaderIds || []).includes(id) || o.fixedHeaderId === id) out.push(`Overview Tab “${o.name}”`);
  }
  for (const g of config?.graphs || []) if ((g.headerIds || []).includes(id)) out.push(`Graph “${g.name}”`);
  return [...out, ...formulaUsages(config, header)];
}

// Remove a header and drop its id from every Tab / Overview Tab / Graph
// pick. Not for a header a formula still names — the delete is refused
// while formulaUsages lists any. Pure.
export function withoutHeader(config, id) {
  return withoutHeaders(config, [id]);
}

// An Our Header's list of the marketplaces whose own header of it was
// deleted on purpose ("Flipkart_Final P&L After Ads" deleted → "Final P&L
// After Ads" lists Flipkart). The editor fills in every missing marketplace
// header by itself (marketplaceHeaderLinks.js withAllMarketplaceHeaders) but
// not these, so a delete stays deleted; making that marketplace's header
// again ("+ Marketplace") takes it off the list.
export const SKIP_KEY = 'marketplaceSkip';

// withoutHeader for many at once — one pass (Header › Clean Up removes
// hundreds). A marketplace header that goes while its Our Header stays is
// remembered on that Our Header (SKIP_KEY). Pure.
export function withoutHeaders(config, ids) {
  const gone = new Set(ids);
  if (!gone.size) return config;
  const drop = (list) => (list || []).filter((x) => !gone.has(x));
  const skips = new Map(); // Our Header id → the marketplaces whose header of it goes
  for (const h of config.headers || []) {
    const l = h.marketplaceLink; // its link (marketplaceHeaderLinks.js LINK_KEY)
    if (!gone.has(h.id) || !l?.headerId || !l.marketplaceId || gone.has(l.headerId)) continue;
    skips.set(l.headerId, [...(skips.get(l.headerId) || []), l.marketplaceId]);
  }
  const skipped = (h) => (skips.has(h.id) ? { ...h, [SKIP_KEY]: [...new Set([...(h[SKIP_KEY] || []), ...skips.get(h.id)])] } : h);
  // A tab's Header colours of a header going (headerColors.js) go with it.
  const colorsOf = (t) => (t.headerColors && typeof t.headerColors === 'object' && Object.keys(t.headerColors).some((id) => gone.has(id))
    ? { headerColors: Object.fromEntries(Object.entries(t.headerColors).filter(([id]) => !gone.has(id))) }
    : {});
  return {
    ...config,
    // …and from every header it was mapped into (the Our Headers column).
    headers: (config.headers || []).filter((h) => !gone.has(h.id))
      .map((h) => skipped(h.fromHeaders?.some((x) => gone.has(x)) ? { ...h, fromHeaders: drop(h.fromHeaders) } : h)),
    tabs: (config.tabs || []).map((t) => ({ ...t, headerIds: drop(t.headerIds), ...colorsOf(t) })),
    graphs: (config.graphs || []).map((g) => ({ ...g, headerIds: drop(g.headerIds) })),
    overviewTabs: (config.overviewTabs || []).map((o) => {
      const levels = o.hierarchyHeaderIds ? drop(o.hierarchyHeaderIds) : null;
      return {
        ...o,
        headerIds: drop(o.headerIds),
        ...(levels ? { hierarchyHeaderIds: levels } : {}),
        fixedHeaderId: gone.has(o.fixedHeaderId) ? (levels?.[0] ?? null) : o.fixedHeaderId,
        ...colorsOf(o),
        ...(Array.isArray(o.requiredHeaderIds) && o.requiredHeaderIds.some((id) => gone.has(id)) ? { requiredHeaderIds: drop(o.requiredHeaderIds) } : {}),
      };
    }),
  };
}

// Headers auto-imported from marketplace sheets (source 'extracted', from
// before Our Headers stopped importing them): the unused ones are removed,
// the ones already picked into a Tab / Overview Tab / Graph / formula, or
// mapped in a marketplace (`mappedIds`), become regular Our Headers.
// → { config, removed, kept }
export function withoutAutoImported(config, mappedIds = new Set()) {
  let next = config;
  let removed = 0;
  let kept = 0;
  for (const h of config.headers || []) {
    if (h.source !== 'extracted') continue;
    if (mappedIds.has(h.id) || headerUsages(config, h).length) {
      kept += 1;
      next = { ...next, headers: next.headers.map((x) => (x.id === h.id ? { ...x, source: 'manual' } : x)) };
    } else {
      removed += 1;
      next = { ...next, headers: next.headers.filter((x) => x.id !== h.id) };
    }
  }
  return { config: next, removed, kept };
}
