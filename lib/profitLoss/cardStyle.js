import { isHexColor } from '@/data/templateSchema';
import { isLight } from './headerColors';

// The Title Cards' 3D look (asked for on 2026-12-18), made from each card's
// own colour (Template Settings › Title Card): a gradient from a lighter to
// a darker shade of it, a light line along the top edge and a darker one
// along the bottom (raised, like a key), and a soft shadow in its own
// colour. A card with no colour of its own gets the same in white / grey.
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
const rgba = (hex, a) => `rgba(${channels(hex).join(', ')}, ${a})`;

export function cardStyle(bgColor, textColor = '') {
  if (!isHexColor(bgColor)) {
    return {
      dark: false,
      style: {
        backgroundImage: 'linear-gradient(160deg, #ffffff 0%, #f8fafc 55%, #eef2f7 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.9), inset 0 -3px 0 rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.08), 0 6px 14px -6px rgba(15, 23, 42, 0.18)',
      },
    };
  }
  const bg = bgColor.toLowerCase();
  return {
    dark: isHexColor(textColor) ? isLight(textColor.toLowerCase()) : !isLight(bg),
    style: {
      backgroundColor: bg,
      backgroundImage: `linear-gradient(160deg, ${shade(bg, 0.22)} 0%, ${bg} 52%, ${shade(bg, -0.18)} 100%)`,
      boxShadow: [
        'inset 0 1px 0 rgba(255, 255, 255, 0.45)', // the light top edge
        `inset 0 -3px 0 ${shade(bg, -0.3)}`, // the raised bottom edge
        `0 2px 3px ${rgba(bg, 0.25)}`,
        `0 8px 18px -6px ${rgba(bg, 0.55)}`, // the shadow, in its own colour
      ].join(', '),
      borderColor: shade(bg, -0.12),
    },
  };
}
