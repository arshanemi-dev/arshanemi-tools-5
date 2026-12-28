import { isHexColor } from '@/data/templateSchema';
import { shade } from './cardStyle';
import { lightness } from './headerColors';

// One-time Apply (asked for on 2026-12-28): every Title Card's text is
// black, and a coloured background is that colour at 45% (on white) — green
// #16a34a → light green. It was 20%, then 35%, with dark text of the card's
// own colour; a card those Applies made is taken to 45% too. White cards and
// cards with no colour keep their background. A light card with black text is
// done: Apply never darkens it again. Pure.
export const CARD_TINT = 0.45;
export const CARD_TEXT_BLACK = '#000000';
const DARK_CONTRAST = 7; // the dark text the earlier Applies made (WCAG AAA)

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
// The text the earlier Applies gave a card — how madeAt knows them: `hex`
// darkened until it reads well on `bg`, at least by half.
export function darkCardText(hex, bg, wanted = DARK_CONTRAST) {
  let out = '#000000';
  for (let k = 0.5; k < 1; k += 0.05) {
    out = shade(hex, -k);
    if (contrast(out, bg) >= wanted) return out;
  }
  return out;
}

const near = (a, b) => channels(a).every((c, i) => Math.abs(c - channels(b)[i]) <= 3);
// A card an Apply made at `tint`: its text is the dark one made from its
// background (a hair either side of the contrast, for rounding). A plain
// grey card at 20% can look the same as a lighter grey at 45% — it is then
// taken as done, and only its text changes.
const madeAt = (bg, text, tint) => !!text && isTint(bg, tint)
  && [0, -0.15, 0.15].some((d) => near(text, darkCardText(strongOf(bg, tint), bg, DARK_CONTRAST + d)));
// The strong colour of a card — null when it is already about this light.
function strongColor(bg, text) {
  if (!isTint(bg, CARD_TINT)) return bg;
  if (madeAt(bg, text, 0.35)) return strongOf(bg, 0.35);
  if (isTint(bg, 0.2)) return strongOf(bg, 0.2);
  return isTint(bg, 0.35) ? strongOf(bg, 0.35) : null;
}

// The colours a card gets, null when it stays as it is.
function newColors(card) {
  const bg = hexOf(card?.bgColor);
  const text = hexOf(card?.textColor);
  const colored = !!bg && bg !== '#ffffff';
  const black = text === CARD_TEXT_BLACK;
  if (black && (!colored || isTint(bg, CARD_TINT))) return null;
  const strong = colored && !madeAt(bg, text, CARD_TINT) ? strongColor(bg, text) : null;
  return { ...(strong ? { bgColor: lightCardColor(strong) } : {}), textColor: CARD_TEXT_BLACK };
}

export function lightCardsPlan(config) {
  const by = new Map(); // 'from → to' → card names
  let count = 0;
  for (const c of config?.titleCards || []) {
    const to = newColors(c);
    if (!to) continue;
    count += 1;
    const key = to.bgColor ? `Background ${hexOf(c.bgColor)} → ${to.bgColor}, black text` : 'Black text, same background';
    by.set(key, [...(by.get(key) || []), c.name || c.id]);
  }
  if (!count) return null;
  return {
    tab: { name: 'Title Cards' },
    title: `Title Cards: background ${CARD_TINT * 100}%, black text (${count})`,
    done: 'Title Cards have black text now',
    steps: [...by].map(([k, names]) => `${k}: ${names.join(', ')}`),
  };
}

export function withLightCards(config) {
  if (!lightCardsPlan(config)) return config;
  return { ...config, titleCards: config.titleCards.map((c) => { const to = newColors(c); return to ? { ...c, ...to } : c; }) };
}
