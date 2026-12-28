import { isHexColor } from '@/data/templateSchema';
import { shade } from './cardStyle';
import { lightness } from './headerColors';

// One-time Apply (asked for on 2026-12-28): every Title Card with a strong
// background gets that colour at 20% (on white), with its text in the same
// colour, fully dark — green #16a34a → light green with dark green text. A
// card already on a light background keeps it; only text too faint to read
// on it is made dark. White cards and cards with no colour stay. Pure.
export const CARD_TINT = 0.2;
const DARK_CONTRAST = 7; // the text made: easy to read (WCAG AAA)
const OK_CONTRAST = 4.5; // a light card's own text at this or better stays

const hexOf = (v) => (isHexColor(v) ? v.toLowerCase() : '');
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const contrast = (a, b) => {
  const [x, y] = [lightness(a), lightness(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
// 20% of any colour on white has every channel at 204 or more.
const isPale = (hex) => channels(hex).every((c) => c >= 204);

export const lightCardColor = (hex) => shade(hex, 1 - CARD_TINT);
// The strong colour a light one is 20% of.
const strongOf = (pale) => `#${channels(pale).map((c) => Math.max(0, Math.min(255, Math.round((c - 255 * (1 - CARD_TINT)) / CARD_TINT))).toString(16).padStart(2, '0')).join('')}`;
// `hex` darkened until it reads well on `bg` — at least by half.
export function darkCardText(hex, bg) {
  let out = '#000000';
  for (let k = 0.5; k < 1; k += 0.05) {
    out = shade(hex, -k);
    if (contrast(out, bg) >= DARK_CONTRAST) return out;
  }
  return out;
}

// The colours a card gets, null when it stays as it is.
function newColors(card) {
  const bg = hexOf(card?.bgColor);
  const text = hexOf(card?.textColor);
  if (!bg || bg === '#ffffff') return null;
  if (!isPale(bg)) {
    const bgColor = lightCardColor(bg);
    return { bgColor, textColor: darkCardText(bg, bgColor) };
  }
  if (!text || contrast(text, bg) >= OK_CONTRAST) return null;
  return { bgColor: bg, textColor: darkCardText(strongOf(bg), bg) };
}

export function lightCardsPlan(config) {
  const by = new Map(); // 'from → to' → card names
  let count = 0;
  for (const c of config?.titleCards || []) {
    const to = newColors(c);
    if (!to) continue;
    count += 1;
    const key = `${hexOf(c.bgColor)} → background ${to.bgColor}, text ${to.textColor}`;
    by.set(key, [...(by.get(key) || []), c.name || c.id]);
  }
  if (!count) return null;
  return {
    tab: { name: 'Title Cards' },
    title: `Title Cards: light background, dark text (${count})`,
    done: 'Title Cards have light backgrounds and dark text now',
    steps: [...by].map(([k, names]) => `${k}: ${names.join(', ')}`),
  };
}

export function withLightCards(config) {
  if (!lightCardsPlan(config)) return config;
  return { ...config, titleCards: config.titleCards.map((c) => { const to = newColors(c); return to ? { ...c, ...to } : c; }) };
}
