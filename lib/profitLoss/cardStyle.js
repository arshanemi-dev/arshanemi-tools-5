import { isHexColor } from '@/data/templateSchema';
import { isLight } from './headerColors';

// The Title Cards' look, made from each card's own colour (Template Settings
// › Title Card): that one flat colour, with a thin border a little darker —
// no gradient, shine or shadow (asked for on 2026-12-28; it was a raised 3D
// look before). A card with no colour of its own is plain white.
// → { style, dark } — `dark`: the card shows light text (its own text
// colour is light; with none, its background is dark) — the ⓘ then in its
// light version. Pure.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
// `hex` moved `amount` (0…1) of the way to white (amount > 0) or black (< 0)
export function shade(hex, amount) {
  const rgb = channels(hex);
  return toHex(rgb.map((c) => (amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))));
}

export function cardStyle(bgColor, textColor = '') {
  if (!isHexColor(bgColor)) return { dark: false, style: { backgroundColor: '#ffffff' } };
  const bg = bgColor.toLowerCase();
  return {
    dark: isHexColor(textColor) ? isLight(textColor.toLowerCase()) : !isLight(bg),
    style: { backgroundColor: bg, borderColor: shade(bg, -0.12) },
  };
}
