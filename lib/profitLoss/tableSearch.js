// The dashboard's one search box (TableSearchBox), over every table on
// every tab: a row stays when each word typed is found in at least one of
// its shown cells (any column, any order, upper/lower case alike) —
// "meesho 1234" keeps a Meesho row whose Order-Id has 1234 in it.

// The words of what was typed, lower-cased; [] = no search.
export function searchWords(query) {
  return String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

// Does a row whose cells read `texts` hold every word? No words = yes.
export function textsMatch(words, texts) {
  if (!words.length) return true;
  const hay = texts.map((t) => String(t ?? '').toLowerCase());
  return words.every((w) => hay.some((t) => t.includes(w)));
}
