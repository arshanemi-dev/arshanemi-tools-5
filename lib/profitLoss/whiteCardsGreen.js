import { isHexColor } from '@/data/templateSchema';

// One-time Apply (asked for on 2026-12-17): every Title Card still on a
// white background — no background of its own, or #ffffff — gets the green
// the other cards have (#15a85c) with white text. Pure.
export const CARD_GREEN = '#15a85c';
export const CARD_TEXT = '#ffffff';

const isWhite = (c) => !isHexColor(c?.bgColor) || c.bgColor.toLowerCase() === '#ffffff';
const whiteCards = (config) => (config?.titleCards || []).filter(isWhite);

export function whiteCardsGreenPlan(config) {
  const cards = whiteCards(config);
  if (!cards.length) return null;
  return {
    tab: { name: 'Title Cards' },
    title: `Title Cards: white → green (${cards.length})`,
    done: 'White title cards are green now',
    steps: [`Green background ${CARD_GREEN}, white text: ${cards.map((c) => c.name || c.id).join(', ')}`],
  };
}

export function withWhiteCardsGreen(config) {
  if (!whiteCards(config).length) return config;
  return { ...config, titleCards: config.titleCards.map((c) => (isWhite(c) ? { ...c, bgColor: CARD_GREEN, textColor: CARD_TEXT } : c)) };
}
