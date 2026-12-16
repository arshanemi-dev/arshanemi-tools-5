import { isHexColor } from '@/data/templateSchema';

// Template Settings › Tab / Overview Tab › "Header colours" (asked for on
// 2026-12-16): each column's header on the dashboard in colours of its own,
// tab by tab — `tab.headerColors` = { [headerId]: { bgColor, textColor } },
// each '#rrggbb' or '' (the theme's: white on the blue band). An Overview
// Tab's hierarchy column is TREE_COL (overviewTree.js). Saved with the
// version like a Title Card's colours, and changed the same way: edit, Save
// New Version, Live. A header with no colours of its own — or one whose
// colours aren't '#rrggbb' — looks as before. All pure.

export const HEAD_BG = '#1565c0'; // the header band's blue (DetailsTable / OverviewTreeTable)
export const HEAD_TEXT = '#ffffff';
const DARK_TEXT = '#111827';
const DARK_EDGE = 'rgb(0 0 0 / 0.12)';

// How light a colour is: 0 (black) … 1 (white) — its relative luminance.
export function lightness(hex) {
  if (!isHexColor(hex)) return 0;
  const lin = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
}
// A light colour: near-black text reads better on it than white (the
// higher contrast ratio).
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
export const isLight = (bg) => contrast(lightness(bg), lightness(DARK_TEXT)) > contrast(lightness(bg), 1);
// White or near-black text — whichever reads better on `bg`.
export const readableTextOn = (bg) => (isLight(bg) ? DARK_TEXT : HEAD_TEXT);

// One header's own colours on a tab — { bgColor, textColor } ('' = the
// theme's), or null when it has none.
export function headerColorOf(colors, key) {
  const c = colors && typeof colors === 'object' ? colors[key] : null;
  if (!c || typeof c !== 'object') return null;
  const bgColor = isHexColor(c.bgColor) ? c.bgColor.toLowerCase() : '';
  const textColor = isHexColor(c.textColor) ? c.textColor.toLowerCase() : '';
  return bgColor || textColor ? { bgColor, textColor } : null;
}

// The colours a header cell shows — its own, else the band's.
export function headColors(colors, key) {
  const c = headerColorOf(colors, key);
  const bg = c?.bgColor || HEAD_BG;
  return { bg, text: c?.textColor || (c?.bgColor ? readableTextOn(bg) : HEAD_TEXT) };
}

// The <th> style for a header — null when it has no colours of its own (the
// band's classes stand). A background with no text colour of its own gets
// white or near-black text, whichever reads on it; a light one gets dark
// grid lines in place of the band's faint white ones. `keepText`: leave the
// text colour to the cell's classes (Template Settings' preview lights a
// picked column's label up).
export function headCellStyle(colors, key, { keepText = false } = {}) {
  if (!headerColorOf(colors, key)) return null;
  const { bg, text } = headColors(colors, key);
  const style = { backgroundColor: bg };
  if (!keepText) style.color = text;
  if (isLight(bg)) {
    style.borderRightColor = DARK_EDGE;
    style.borderBottomColor = DARK_EDGE;
  }
  return style;
}

// `colors` with `key`'s colours changed by `patch` ({ bgColor } and / or
// { textColor }) — a header left with neither colour is taken off.
export function withHeaderColor(colors, key, patch) {
  const next = { ...(colors && typeof colors === 'object' ? colors : {}) };
  const entry = { bgColor: '', textColor: '', ...next[key], ...patch };
  if (entry.bgColor || entry.textColor) next[key] = { bgColor: entry.bgColor || '', textColor: entry.textColor || '' };
  else delete next[key];
  return next;
}

// Every one of `keys` changed the same way — the editor's "All headers" line.
export const withAllHeaderColors = (colors, keys, patch) => keys.reduce((acc, key) => withHeaderColor(acc, key, patch), colors || {});

// A tab's columns for its Header colours editor — [{ key, name }], in the
// tab's order (ids of headers gone are skipped).
export function headerItems(headers, ids) {
  const byId = new Map((headers || []).map((h) => [h.id, h]));
  return (ids || []).map((id) => byId.get(id)).filter(Boolean).map((h) => ({ key: h.id, name: h.name || h.id }));
}

// What every one of `keys` has for `field` — '' when none has one, null
// when they differ.
export function sharedColor(colors, keys, field) {
  const values = new Set(keys.map((key) => headerColorOf(colors, key)?.[field] || ''));
  return values.size === 1 ? [...values][0] : null;
}
