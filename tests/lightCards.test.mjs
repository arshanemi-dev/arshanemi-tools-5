import test from 'node:test';
import assert from 'node:assert/strict';
import { lightCardsPlan, withLightCards, darkCardText } from '../lib/profitLoss/lightCards.js';
import { cardStyle, shade } from '../lib/profitLoss/cardStyle.js';
import { lightness } from '../lib/profitLoss/headerColors.js';

const contrast = (a, b) => { const [x, y] = [lightness(a), lightness(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const card = (bgColor, textColor = '#ffffff') => ({ id: bgColor, name: bgColor, bgColor, textColor });
const hex2 = (n) => n.toString(16).padStart(2, '0');
const LEVELS = [0, 34, 74, 107, 136, 163, 190, 220, 249];
const COLORS = LEVELS.flatMap((r) => LEVELS.flatMap((g) => LEVELS.map((b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`)));

test('strong cards: their colour at 35%, dark text of the same colour', () => {
  const config = { titleCards: [{ ...card('#16a34a'), order: 3 }, card('#ff6b6b')] };
  const next = withLightCards(config);
  assert.equal(next.titleCards[0].bgColor, '#addfc0');
  assert.equal(next.titleCards[0].order, 3);
  assert.equal(cardStyle(next.titleCards[0].bgColor, next.titleCards[0].textColor).dark, false);
  assert.equal(config.titleCards[0].bgColor, '#16a34a', 'the config given is not changed');
});

test('a card the 20% Apply made goes to the same 35% colour', () => {
  for (const strong of ['#16a34a', '#ff6b6b', '#f97316', '#1565c0', '#888888']) {
    const old = shade(strong, 0.8);
    const [a] = withLightCards({ titleCards: [card(old, darkCardText(strong, old))] }).titleCards;
    const [b] = withLightCards({ titleCards: [card(strong)] }).titleCards;
    channels(a.bgColor).forEach((c, i) => assert.ok(Math.abs(c - channels(b.bgColor)[i]) <= 1, `${strong}: ${a.bgColor} / ${b.bgColor}`));
  }
});

test('any colour, strong or at 20%: it reads, and a second Apply does nothing', () => {
  const old = COLORS.map((c) => { const bg = shade(c, 0.8); return card(bg, darkCardText(c, bg)); });
  const next = withLightCards({ titleCards: [...COLORS.map((c) => card(c)), ...old] });
  for (const c of next.titleCards) assert.ok(contrast(c.textColor, c.bgColor) >= 4.5, `${c.name}: ${c.textColor} on ${c.bgColor}`);
  assert.deepEqual(lightCardsPlan(next)?.steps ?? [], []);
  assert.equal(withLightCards(next), next);
});

test('white and uncoloured cards stay', () => {
  const keep = [{ id: 'a', name: 'A' }, card('#FFFFFF', '#000000'), card('', '')];
  assert.equal(lightCardsPlan({ titleCards: keep }), null);
  assert.equal(lightCardsPlan({}), null);
});
