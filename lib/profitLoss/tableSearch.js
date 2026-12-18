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

// `text` cut into pieces, `hit: true` on each place a search word is found
// (any case) — the letters TableText marks. Overlapping / touching finds
// join into one piece; no words (or no find) = the whole text, unmarked.
export function markParts(text, words) {
  const s = String(text ?? '');
  if (!s || !words?.length) return [{ text: s, hit: false }];
  const low = s.toLowerCase();
  const on = new Array(s.length).fill(false);
  for (const w of words) {
    if (!w) continue;
    for (let i = low.indexOf(w); i !== -1; i = low.indexOf(w, i + 1)) {
      for (let k = i; k < i + w.length && k < s.length; k += 1) on[k] = true;
    }
  }
  const parts = [];
  for (let i = 0; i < s.length; i += 1) {
    const last = parts[parts.length - 1];
    if (last && last.hit === on[i]) last.text += s[i];
    else parts.push({ text: s[i], hit: on[i] });
  }
  return parts;
}
