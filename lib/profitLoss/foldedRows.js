// Template Settings › Header › New (components/templateSettings/
// HeaderMarketplaceTable.jsx): each Our Header's marketplace rows
// ("Meesho_Final P&L", "Flipkart_Final P&L"…) can be folded away with its
// Show / Hide button, or all at once with Show all / Hide all. `folded` is the
// Set of Our Header ids whose rows are folded; it is remembered in this
// browser as a JSON list. Pure.

// Fold `id` if it is open, open it if it is folded.
export function toggledFold(folded, id) {
  const next = new Set(folded);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

// Fold (fold = true) or open every one of `ids`; the rest stay as they are.
// The same Set back when nothing changes.
export function withFolds(folded, ids, fold) {
  const next = new Set(folded);
  for (const id of ids) {
    if (fold) next.add(id); else next.delete(id);
  }
  return next.size === folded.size && [...next].every((id) => folded.has(id)) ? folded : next;
}

// The folded list as this browser stored it → a Set (empty when missing or
// not a list of ids).
export function parseFolded(text) {
  try {
    const ids = JSON.parse(text || '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id) : []);
  } catch {
    return new Set();
  }
}

// An Our Header's rows on screen: its own row (when shown) and its
// marketplace rows — folded, those become the one `summary` row.
export function shownGroupRows({ own = [], market = [], folded = false, summary = null }) {
  if (folded && market.length && summary) return [...own, summary];
  return [...own, ...market];
}
