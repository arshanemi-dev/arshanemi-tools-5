import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, makeOverviewTab, makeTab, RESERVED_HEADER_IDS, validateGlobalConfig } from '../data/templateSchema.js';
import { HEAD_BG, HEAD_TEXT, headCellStyle, headColors, headerColorOf, headerItems, readableTextOn, sharedColor, withAllHeaderColors, withHeaderColor } from '../lib/profitLoss/headerColors.js';
import { withoutHeaders } from '../lib/profitLoss/headerUsage.js';
import { TREE_COL } from '../lib/profitLoss/overviewTree.js';

// A tab's Header colours: each column's header on the dashboard in colours
// of its own, saved with the version.

test('a header with no colours of its own stays on the blue band', () => {
  assert.equal(headerColorOf(null, 'h1'), null);
  assert.equal(headCellStyle({}, 'h1'), null);
  assert.equal(headCellStyle({ h1: { bgColor: '', textColor: '' } }, 'h1'), null);
  // Not a #rrggbb colour: as if none.
  assert.equal(headCellStyle({ h1: { bgColor: 'green', textColor: '#12' } }, 'h1'), null);
  assert.deepEqual(headColors({}, 'h1'), { bg: HEAD_BG, text: HEAD_TEXT });
});

test('its own colours — and text that reads on a background left without one', () => {
  assert.deepEqual(headCellStyle({ h1: { bgColor: '#2E7D32', textColor: '#FFEB3B' } }, 'h1'), { backgroundColor: '#2e7d32', color: '#ffeb3b' });
  // Dark green: white text. Yellow: dark text, and dark grid lines.
  assert.equal(headCellStyle({ h1: { bgColor: '#2e7d32' } }, 'h1').color, '#ffffff');
  const yellow = headCellStyle({ h1: { bgColor: '#ffeb3b' } }, 'h1');
  assert.equal(yellow.color, '#111827');
  assert.ok(yellow.borderRightColor && yellow.borderBottomColor);
  assert.equal(readableTextOn('#ffffff'), '#111827');
  assert.equal(readableTextOn(HEAD_BG), '#ffffff');
  // Only a text colour: on the band's own blue.
  assert.deepEqual(headCellStyle({ h1: { textColor: '#ffeb3b' } }, 'h1'), { backgroundColor: HEAD_BG, color: '#ffeb3b' });
  // The preview lighting a column up keeps its own text colour.
  assert.equal('color' in headCellStyle({ h1: { bgColor: '#2e7d32' } }, 'h1', { keepText: true }), false);
});

test('one header, or every one at once — a header left with no colour is taken off', () => {
  let c = withHeaderColor(null, 'h1', { bgColor: '#2e7d32' });
  assert.deepEqual(c, { h1: { bgColor: '#2e7d32', textColor: '' } });
  c = withHeaderColor(c, 'h1', { textColor: '#ffffff' });
  assert.deepEqual(c.h1, { bgColor: '#2e7d32', textColor: '#ffffff' });
  c = withHeaderColor(c, 'h1', { bgColor: '', textColor: '' });
  assert.deepEqual(c, {});

  const all = withAllHeaderColors({ h2: { bgColor: '#000000', textColor: '#ffeb3b' } }, ['h1', 'h2'], { bgColor: '#c62828' });
  assert.deepEqual(all, { h1: { bgColor: '#c62828', textColor: '' }, h2: { bgColor: '#c62828', textColor: '#ffeb3b' } });
  assert.equal(sharedColor(all, ['h1', 'h2'], 'bgColor'), '#c62828');
  assert.equal(sharedColor(all, ['h1', 'h2'], 'textColor'), null); // they differ
  assert.equal(sharedColor({}, ['h1', 'h2'], 'textColor'), '');
  assert.deepEqual(withAllHeaderColors(all, ['h1', 'h2'], { bgColor: '', textColor: '' }), {});
});

function config() {
  const a = makeHeader({ name: 'Site Amount', type: 'number' });
  const b = makeHeader({ name: 'Site Type', type: 'text' });
  const tab = { ...makeTab('Orders'), headerIds: [a.id, b.id], headerColors: { [a.id]: { bgColor: '#2e7d32', textColor: '' }, [b.id]: { bgColor: '#ffeb3b', textColor: '' } } };
  const ov = { ...makeOverviewTab('Site Settlement'), hierarchyHeaderIds: [b.id], fixedHeaderId: b.id, headerIds: [a.id], headerColors: { [TREE_COL]: { bgColor: '#6a1b9a', textColor: '' }, [a.id]: { bgColor: '#2e7d32', textColor: '' } } };
  const fixed = [
    { ...makeHeader({ name: 'Order-Id', type: 'text' }), id: RESERVED_HEADER_IDS.orderId, reserved: true },
    { ...makeHeader({ name: 'Transaction-Id', type: 'text' }), id: RESERVED_HEADER_IDS.transactionId, reserved: true },
  ];
  return { a, b, cfg: { headers: [...fixed, a, b], titleCards: [], graphs: [], tabs: [tab], overviewTabs: [ov] } };
}

test('colours are saved with the version — a bad one is refused', () => {
  const { a, cfg } = config();
  assert.equal(validateGlobalConfig(cfg).ok, true);
  const bad = { ...cfg, tabs: [{ ...cfg.tabs[0], headerColors: { [a.id]: { bgColor: 'green' } } }] };
  const check = validateGlobalConfig(bad);
  assert.equal(check.ok, false);
  assert.match(check.errors.join('\n'), /tab "Orders" header colour of "Site Amount": its background colour must be a #rrggbb colour/);
  assert.equal(validateGlobalConfig({ ...cfg, overviewTabs: [{ ...cfg.overviewTabs[0], headerColors: [] }] }).ok, false);
});

test('a header deleted takes its colours with it; the editor lists the tab\'s columns in order', () => {
  const { a, b, cfg } = config();
  const next = withoutHeaders(cfg, [a.id]);
  assert.deepEqual(Object.keys(next.tabs[0].headerColors), [b.id]);
  assert.deepEqual(Object.keys(next.overviewTabs[0].headerColors), [TREE_COL]);
  // A tab with no colours gets none.
  const plain = { ...cfg, tabs: [{ ...makeTab('Plain'), headerIds: [a.id, b.id] }] };
  assert.equal('headerColors' in withoutHeaders(plain, [a.id]).tabs[0], false);
  assert.deepEqual(headerItems(cfg.headers, [b.id, 'gone', a.id]), [{ key: b.id, name: 'Site Type' }, { key: a.id, name: 'Site Amount' }]);
});
