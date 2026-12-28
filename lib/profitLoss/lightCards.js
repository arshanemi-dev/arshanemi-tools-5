import { isHexColor } from '@/data/templateSchema';
import { shade } from './cardStyle';
import { lightness } from './headerColors';

// One-time Apply (asked for on 2026-12-28): every Title Card with a strong
// background gets that colour at 35% (on white), with its text in the same
// colour, fully dark — green #16a34a → light green with dark green text. It
// was 20% first; a card that light (made by that Apply, or picked) is taken
// to 35% too, once: a card already as this makes it is left alone. White
// cards and cards with no colour stay. Pure.
export const CARD_TINT = 0.35;
const OLD_TINT = 0.2;
const DARK_CONTRAST = 7; // the text made: easy to read (WCAG AAA)
const OK_CONTRAST = 4.5; // a light card's own text at this or better stays

const hexOf = (v) => (isHexColor(v) ? v.toLowerCase() : '');
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const contrast = (a, b) => {
  const [x, y] = [lightness(a), lightness(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
// `tint` of any colour on white has every channel at this or more.
const isTint = (hex, tint) => channels(hex).every((c) => c >= Math.floor(255 * (1 - tint)));

export const lightCardColor = (hex) => shade(hex, 1 - CARD_TINT);
// The strong colour a light one is `tint` of.
const strongOf = (light, tint) => `#${channels(light).map((c) => Math.max(0, Math.min(255, Math.round((c - 255 * (1 - tint)) / tint))).toString(16).padStart(2, '0')).join('')}`;
// `hex` darkened until it reads well on `bg` — at least by half.
export function darkCardText(hex, bg, wanted = DARK_CONTRAST) {
  let out = '#000000';
  for (let k = 0.5; k < 1; k += 0.05) {
    out = shade(hex, -k);
    if (contrast(out, bg) >= wanted) return out;
  }
  return out;
}

const near = (a, b) => channels(a).every((c, i) => Math.abs(c - channels(b)[i]) <= 3);
// A card this Apply has already done: its text is the dark one made from its
// background at 35% (a hair either side of the contrast, for rounding).
const isDone = (bg, text) => !!text && isTint(bg, CARD_TINT)
  && [0, -0.15, 0.15].some((d) => near(text, darkCardText(strongOf(bg, CARD_TINT), bg, DARK_CONTRAST + d)));

// The colours a card gets, null when it stays as it is.
function newColors(card) {
  const bg = hexOf(card?.bgColor);
  const text = hexOf(card?.textColor);
  if (!bg || bg === '#ffffff' || isDone(bg, text)) return null;
  const strong = !isTint(bg, CARD_TINT) ? bg : isTint(bg, OLD_TINT) ? strongOf(bg, OLD_TINT) : null;
  if (strong) {
    const bgColor = lightCardColor(strong);
    return { bgColor, textColor: darkCardText(strong, bgColor) };
  }
  // Already about this light: only text too faint to read is changed.
  if (!text || contrast(text, bg) >= OK_CONTRAST) return null;
  return { bgColor: bg, textColor: darkCardText(strongOf(bg, CARD_TINT), bg) };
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
    title: `Title Cards: background ${CARD_TINT * 100}%, dark text (${count})`,
    done: `Title Card backgrounds are ${CARD_TINT * 100}% now, with dark text`,
    steps: [...by].map(([k, names]) => `${k}: ${names.join(', ')}`),
  };
}

export function withLightCards(config) {
  if (!lightCardsPlan(config)) return config;
  return { ...config, titleCards: config.titleCards.map((c) => { const to = newColors(c); return to ? { ...c, ...to } : c; }) };
}
