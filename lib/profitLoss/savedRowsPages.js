// The saved rows (GET /api/profit-loss/rows), SAVED_ROWS_PAGE at a time — the
// `fetchPage` of loadAllPages, for the dashboard's load-on-refresh and
// Position Settings › Orders. Pure: `list({ page, limit, includeCount })` →
// { ok, status, data } does the asking (apiClient listExtractedRows).
//
// A big page can fail where a small one goes through (very wide rows, a slow
// moment: over the host's response size, a timeout), so a page that fails is
// asked for again in halves:
//  - page 1: the whole load goes on SAVED_ROWS_HALF rows at a time;
//  - a later page: just that page, as its two half pages (page 3 of 1000 =
//    pages 5 and 6 of 500 — the same rows, in the same order).
// A hub that still caps a page at 500 says so (`limit` in its answer, and its
// totalPages count in 500s): its page numbers are followed as they are.
export const SAVED_ROWS_PAGE = 1000; // the hub's own cap (lib/db.js EXTRACTED_ROWS_PAGE_MAX)
const SAVED_ROWS_HALF = SAVED_ROWS_PAGE / 2;

// No answer, too big, or the server failing — a smaller page may work. Any
// other 4xx is a "no" (signed out, a bad request) that size won't change.
const worthSplitting = (res) => !res?.status || res.status >= 500 || res.status === 413;

// → fetchPage(page) → the hub's answer, or null when the page can't be loaded.
export function savedRowsPager({ list, stopped = () => false }) {
  let size = SAVED_ROWS_PAGE;
  let served = null; // the page size the hub really used
  const ask = async (page, limit) => {
    const res = await list({ page, limit, includeCount: page === 1 }).catch(() => null);
    return { res, data: res?.ok && Array.isArray(res.data?.rows) ? res.data : null };
  };
  return async (page) => {
    const { res, data } = await ask(page, size);
    if (data) {
      if (page === 1) served = data.limit ?? null;
      return data;
    }
    if (stopped() || size !== SAVED_ROWS_PAGE || !worthSplitting(res)) return null;
    if (page === 1) {
      size = SAVED_ROWS_HALF;
      const first = (await ask(1, size)).data;
      served = first?.limit ?? null;
      return first;
    }
    if (served !== SAVED_ROWS_PAGE) return null;
    const [a, b] = await Promise.all([ask(page * 2 - 1, SAVED_ROWS_HALF), ask(page * 2, SAVED_ROWS_HALF)]);
    return a.data && b.data ? { ...a.data, page, limit: SAVED_ROWS_PAGE, rows: [...a.data.rows, ...b.data.rows] } : null;
  };
}
