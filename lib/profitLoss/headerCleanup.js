import { AGGREGATE_BUILTIN_NAMES, refsIn } from '@/data/templateSchema';
import { formulaRefs } from './formula';
import { withoutHeaders } from './headerUsage';
import { withoutHeaderMappings } from './marketplaceHeaders';
import { linkOf, linkedHeadersOf } from './marketplaceHeaderLinks';
import { withMarketplaceConfig } from './versionMarketplaces';

// Template Settings › Header › Clean Up — the Our Headers with a _ or - in
// their name ("ORDERS_NEFT ID", "Seller_Orders_Reportseller id",
// "AMA_GST_B2C_Invoice Date": a sheet column's copy) that nothing is worked
// out with, deleted with their sub headers and their column mappings.
// One stays (`keep`, with why) when it or one of its sub headers:
//   - is built in (Order-Id, Transaction-Id, the SKU Cost ones…),
//   - has a formula of its own,
//   - is named by a formula of another header, a Title Card, or a Tab's /
//     Overview Tab's Total row,
//   - is shown in a Tab / Overview Tab / Graph,
//   - is a marketplace's company / brand / group-by header.
// The admin then unticks any other to keep. All pure.

const norm = (s) => String(s ?? '').trim().toLowerCase();
const hasFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';
export const NAME_MARK = /[_-]/;

// Every formula of the config, read once: lower-cased name → where it is
// named ([{ label, ownerId }] — ownerId = the header whose formula it is).
function namedIn(config) {
  const headers = config.headers || [];
  const refNames = [...headers.map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];
  const out = new Map();
  const note = (formula, label, ownerId = null) => {
    if (!String(formula || '').trim()) return;
    for (const n of new Set([...refsIn(formula), ...formulaRefs(formula, refNames)].map(norm))) {
      out.set(n, [...(out.get(n) || []), { label, ownerId }]);
    }
  };
  for (const h of headers) if (hasFormula(h)) note(h.formula, `Header “${h.name}” formula`, h.id);
  for (const c of config.titleCards || []) {
    note(c.mainValue?.formula, `Title Card “${c.name}”`);
    note(c.subValue?.formula, `Title Card “${c.name}”`);
  }
  for (const [list, what] of [[config.tabs, 'Tab'], [config.overviewTabs, 'Overview Tab']]) {
    for (const t of list || []) for (const r of Object.values(t.totals || {})) note(r?.formula, `${what} “${t.name}” Total row`);
  }
  return out;
}

// Where a header is shown: Tabs, Overview Tabs (columns and levels), Graphs.
function shownIn(config) {
  const out = new Map();
  const add = (id, label) => out.set(id, [...new Set([...(out.get(id) || []), label])]);
  for (const t of config.tabs || []) for (const id of t.headerIds || []) add(id, `Tab “${t.name}”`);
  for (const o of config.overviewTabs || []) {
    for (const id of [...(o.headerIds || []), ...(o.hierarchyHeaderIds || []), o.fixedHeaderId].filter(Boolean)) add(id, `Overview Tab “${o.name}”`);
  }
  for (const g of config.graphs || []) for (const id of g.headerIds || []) add(id, `Graph “${g.name}”`);
  for (const m of config.marketplaces || []) {
    for (const k of ['companyHeaderId', 'brandHeaderId', 'groupByHeaderId']) if (m.marketplace?.[k]) add(m.marketplace[k], `${m.name}’s ${k.replace('HeaderId', '')} header`);
  }
  return out;
}

// → { remove: [{ header, subs: [headers], mapped }], keep: [{ header, subs, why: [text] }] }
// in the config's order; `mapped` = how many column mappings go with them.
export function cleanupPlan(config) {
  const headers = config?.headers || [];
  const named = namedIn(config);
  const shown = shownIn(config);
  const mappings = new Map(); // header id → how many columns are mapped to it
  for (const m of config?.marketplaces || []) {
    for (const s of m.fileSlots || []) for (const x of s.mappings || []) mappings.set(x.headerId, (mappings.get(x.headerId) || 0) + 1);
  }
  const remove = [];
  const keep = [];
  for (const h of headers) {
    if (linkOf(h) || !NAME_MARK.test(h.name)) continue;
    const subs = [...linkedHeadersOf(headers, h.id).values()];
    const family = [h, ...subs];
    const ids = new Set(family.map((x) => x.id));
    const why = [];
    if (h.reserved || h.fixedKey || h.primitive) why.push('built in');
    const withFormula = family.filter(hasFormula);
    if (withFormula.length) why.push(`has a formula (${withFormula.map((x) => x.name).join(', ')})`);
    const usedBy = [...new Set(family.flatMap((x) => (named.get(norm(x.name)) || []).filter((u) => !ids.has(u.ownerId)).map((u) => u.label)))];
    if (usedBy.length) why.push(`used in ${usedBy.slice(0, 3).join(', ')}${usedBy.length > 3 ? ` +${usedBy.length - 3}` : ''}`);
    const where = [...new Set(family.flatMap((x) => shown.get(x.id) || []))];
    if (where.length) why.push(`shown in ${where.slice(0, 3).join(', ')}${where.length > 3 ? ` +${where.length - 3}` : ''}`);
    if (why.length) keep.push({ header: h, subs, why });
    else remove.push({ header: h, subs, mapped: family.reduce((n, x) => n + (mappings.get(x.id) || 0), 0) });
  }
  return { remove, keep };
}

// The config without the Our Headers `ids` — each with its sub headers and
// every column mapped to any of them, in every marketplace. Pure.
export function withCleanup(config, ids) {
  const headers = config.headers || [];
  const gone = [...new Set([...ids].flatMap((id) => [id, ...[...linkedHeadersOf(headers, id).values()].map((h) => h.id)]))];
  if (!gone.length) return config;
  const goneSet = new Set(gone);
  let next = withoutHeaders(config, gone);
  for (const m of next.marketplaces || []) {
    if ((m.fileSlots || []).some((s) => (s.mappings || []).some((x) => goneSet.has(x.headerId)))) {
      next = withMarketplaceConfig(next, m.id, (mc) => withoutHeaderMappings(mc, gone));
    }
  }
  return next;
}
