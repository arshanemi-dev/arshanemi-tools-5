import { roundCalc } from './precision';

// Template Settings › Header — the Sum / Avg buttons beside every main (Our)
// Header: how it adds up its marketplaces. An Our Header ("Cancelled") is
// filled by one sub header per marketplace ("Meesho_Cancelled",
// "Flipkart_Cancelled"…). Wherever one dashboard row holds more than one
// marketplace's orders — the same SKU sold on Meesho and on Flipkart — each
// marketplace's sub header is worked out over its own orders, and the Our
// Header is then:
//   sum  the marketplaces added up — counts and amounts (orders, sales, P&L)
//   avg  their average — rates and per-order values (a %, P&L per order,
//        days pending)
// The same choice is how its Total row and the Title Cards add the table's
// rows up. Stored on the header as `combine`; a header saved without one is
// Avg when it is a % (format 'pct') and Sum otherwise — what the Total row
// always did. Pure; no imports beyond the rounding every total uses.

export const COMBINE_KEY = 'combine';
export const COMBINE_MODES = [
  { id: 'sum', label: 'Sum', hint: 'Add the marketplaces up — counts and amounts' },
  { id: 'avg', label: 'Avg', hint: 'Average of the marketplaces — rates, %, per-order values' },
];
const MODE_IDS = new Set(COMBINE_MODES.map((m) => m.id));

// A marketplace's own header ("Meesho_Cancelled") — it has a single
// marketplace, so there is nothing for it to add up.
const isSubHeader = (h) => !!(h?.marketplaceLink?.marketplaceId && h.marketplaceLink.headerId);

// The mode a header saved without one gets.
export const defaultCombine = (h) => (h?.format === 'pct' ? 'avg' : 'sum');

// The header's mode: its own when set, else the default.
export const combineOf = (h) => (MODE_IDS.has(h?.[COMBINE_KEY]) ? h[COMBINE_KEY] : defaultCombine(h));

// Does the header get the Sum / Avg buttons? A main header that holds a
// number: a Number or a Formula Our Header — not a marketplace's own header,
// not text / ids / dates (nothing to add up), not the required Order-Id /
// Transaction-Id.
export function canCombine(h) {
  if (!h || isSubHeader(h)) return false;
  if (h.id === 'hdr_order_id' || h.id === 'hdr_transaction_id') return false;
  return h.type === 'number' || h.type === 'formula';
}

// `values` added up the header's way → a number, or '' when none of them is
// one (blank stays blank — a 0 that was never there would read as data).
export function combineValues(mode, values) {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v === '' || v == null || typeof v === 'boolean') continue;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) continue;
    sum += n;
    count += 1;
  }
  if (!count) return '';
  return roundCalc(mode === 'avg' ? sum / count : sum);
}
