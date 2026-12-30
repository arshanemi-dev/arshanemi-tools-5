// One-time Apply (asked for on 2026-12-30): every Title Card gets the same
// colours — blue background (#1565C0; first asked as #0F0F34), white text — whatever it had before.
// Replaces the light-background, black-text Apply of 2026-12-28. Only the two
// colours change. Pure.
export const CARD_BACKGROUND = '#1565c0';
export const CARD_TEXT = '#ffffff';

const same = (a, b) => String(a ?? '').trim().toLowerCase() === b;
const isDone = (card) => same(card?.bgColor, CARD_BACKGROUND) && same(card?.textColor, CARD_TEXT);

export function titleCardColorsPlan(config) {
  const left = (config?.titleCards || []).filter((c) => !isDone(c));
  if (!left.length) return null;
  return {
    tab: { name: 'Title Cards' },
    title: `Title Cards: background ${CARD_BACKGROUND.toUpperCase()}, white text (${left.length})`,
    done: 'All Title Cards have a blue background and white text now',
    steps: [left.map((c) => c.name || c.id).join(', ')],
  };
}

export function withTitleCardColors(config) {
  if (!titleCardColorsPlan(config)) return config;
  return { ...config, titleCards: config.titleCards.map((c) => (isDone(c) ? c : { ...c, bgColor: CARD_BACKGROUND, textColor: CARD_TEXT })) };
}
