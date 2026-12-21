import { STATUS, classifyStatus, toISODate } from '@/data/platforms/canonical';
import { linkOf } from './marketplaceHeaderLinks';
import { orderDateColumns } from './orderDates';
import { sourceValue, sourcesOf } from './rowSources';

// Pending Settlement goes by an order's LAST status (asked for on 2026-12-21):
// an order that ended RTO_COMPLETE or Cancelled is not waiting for money, so
// it is not pending even with no Transaction-Id. Meesho's Orders file has one
// line per step (DELIVERED 6 Oct, RTO_COMPLETE 11 Oct) and the template's
// formula reads each line on its own, so the first line alone would keep the
// order in the tab. Said on the Rules page (rulesInfo.js). Pure.

const letters = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
export const isClosedStatus = (status) => letters(status) === 'rtocomplete' || classifyStatus(status) === STATUS.CANCELLED;

// `keyOf(row)` = its account + order, or null. → Set of the orders whose last
// line (by the date its own sheet gives; same day: the later line) is closed.
export function closedOrders(rows, headers, read, keyOf) {
  const statusHeader = headers.find((h) => !linkOf(h) && letters(h.name) === 'status');
  const last = new Map(); // order → { date, status }
  if (!statusHeader) return new Set();
  const columns = orderDateColumns(headers);
  for (const r of rows) {
    const key = keyOf(r);
    const status = key ? String(read(statusHeader, r) ?? '').trim() : '';
    if (!status) continue;
    const srcs = [...new Set([...sourcesOf(r), ...Object.keys(r.bySource || {})])];
    const dates = columns.flatMap((c) => (srcs.length ? srcs.map((s) => sourceValue(r, s, c)) : [r.meta?.[c]])).map(toISODate).filter(Boolean);
    const date = dates.sort().at(-1) || r.orderDate || '';
    if (!last.has(key) || date >= last.get(key).date) last.set(key, { date, status });
  }
  return new Set([...last].filter(([, l]) => isClosedStatus(l.status)).map(([key]) => key));
}
