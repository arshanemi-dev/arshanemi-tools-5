import { REVIEW_KEY } from '@/data/fixedHeaders';

// A table's starting column filters, by tab. Asked on 2026-12-22: the
// Pending Settlement and Low Settlement tabs open with their Review column
// filtered to "No" — "Yes" unticked, so orders already confirmed are out of
// the way. Only a starting point: the column's filter menu shows it, and it
// can be changed or cleared like any filter (cards are never filtered).
// Shown on the Rules page (rulesInfo.js tabRules). Pure.
export const REVIEW_NO_TAB_RE = /pending|low settlement/i;

// → { [headerId]: { values: ['No'] } }, or {} for any other tab / a template
// with no Review header.
export function defaultTabFilters(tab, headers = []) {
  if (!tab || !REVIEW_NO_TAB_RE.test(String(tab.name ?? ''))) return {};
  const review = (headers || []).find((h) => h?.fixedKey === REVIEW_KEY);
  return review ? { [review.id]: { values: ['No'] } } : {};
}
