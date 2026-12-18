import { isHexColor } from '@/data/templateSchema';

// One-time Apply (asked for on 2026-12-18): every red in the template is
// RED (#ff6b6b) and every green GREEN (#16a34a) — the Title Cards'
// background and text, and every Tab's / Overview Tab's column colours.
// Red and green are told by their shade (hue), so an orange (#f97316), a
// yellow, a blue or white / grey stays as it is. Pure.
export const RED = '#ff6b6b';
export const GREEN = '#16a34a';

// '#rrggbb' → 'red' | 'green' | null
export function colorFamily(hex) {
  if (!isHexColor(hex)) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.25 || max < 0.25) return null; // grey, white, black, too pale
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue <= 15 || hue >= 340) return 'red';
  if (hue >= 90 && hue <= 165) return 'green';
  return null;
}
const target = (hex) => ({ red: RED, green: GREEN }[colorFamily(hex)] || null);
const changed = (hex) => { const t = target(hex); return t && t !== String(hex).toLowerCase() ? t : null; };

function changes(config) {
  const out = [];
  for (const c of config?.titleCards || []) {
    for (const k of ['bgColor', 'textColor']) if (changed(c[k])) out.push({ where: `Title Card “${c.name}”`, from: c[k].toLowerCase(), to: changed(c[k]) });
  }
  for (const t of [...(config?.tabs || []), ...(config?.overviewTabs || [])]) {
    for (const v of Object.values(t.headerColors || {})) {
      for (const k of ['bgColor', 'textColor']) if (changed(v?.[k])) out.push({ where: `tab “${t.name}”`, from: v[k].toLowerCase(), to: changed(v[k]) });
    }
  }
  return out;
}

export function redGreenPlan(config) {
  const list = changes(config);
  if (!list.length) return null;
  const by = new Map();
  for (const c of list) {
    const k = `${c.from} → ${c.to}`;
    if (!by.has(k)) by.set(k, new Set());
    by.get(k).add(c.where);
  }
  return {
    tab: { name: 'Colours' },
    title: `Colours: red → ${RED}, green → ${GREEN}`,
    done: 'Reds and greens changed',
    steps: [...by].map(([k, wheres]) => `${k}: ${[...wheres].join(', ')}`),
  };
}

export function withRedGreen(config) {
  if (!changes(config).length) return config;
  const fix = (v) => (v && typeof v === 'object' ? { ...v, ...(changed(v.bgColor) ? { bgColor: changed(v.bgColor) } : {}), ...(changed(v.textColor) ? { textColor: changed(v.textColor) } : {}) } : v);
  const tab = (t) => (t.headerColors ? { ...t, headerColors: Object.fromEntries(Object.entries(t.headerColors).map(([k, v]) => [k, fix(v)])) } : t);
  return {
    ...config,
    titleCards: (config.titleCards || []).map(fix),
    ...(Array.isArray(config.tabs) ? { tabs: config.tabs.map(tab) } : {}),
    ...(Array.isArray(config.overviewTabs) ? { overviewTabs: config.overviewTabs.map(tab) } : {}),
  };
}
