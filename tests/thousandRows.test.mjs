import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAllPages } from '../lib/profitLoss/loadAllPages.js';
import { savedRowsPager } from '../lib/profitLoss/savedRowsPages.js';
import { ROWS_BYTES, ROWS_CHUNK, nextPart } from '../lib/profitLoss/saveParts.js';

// A hub holding `total` rows; `cap` = its largest page; `fails(ask)` → a status to fail with.
function hub(total, { cap = 1000, fails = () => null } = {}) {
  const asked = [];
  return {
    asked,
    list: async ({ page, limit, includeCount }) => {
      asked.push(`${page}x${limit}`);
      const status = fails({ page, limit });
      if (status != null) return { ok: false, status, data: {} };
      const size = Math.min(limit, cap);
      const from = (page - 1) * size;
      return { ok: true, status: 200, data: {
        rows: Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, i) => from + i),
        page, limit: size, totalCount: includeCount ? total : null, totalPages: includeCount ? Math.max(1, Math.ceil(total / size)) : null,
      } };
    },
  };
}
async function load(h) {
  const got = [];
  const result = await loadAllPages({ fetchPage: savedRowsPager({ list: h.list }), onRows: (r) => got.push(...r) });
  return { got, complete: result.complete };
}
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

test('saved rows load 1000 a request, every row once and in order', async () => {
  const h = hub(3300);
  assert.deepEqual(await load(h), { got: upTo(3300), complete: true });
  assert.deepEqual(h.asked, ['1x1000', '2x1000', '3x1000', '4x1000']);
});

test('a hub that still gives 500 a page is followed as it is', async () => {
  assert.deepEqual(await load(hub(2300, { cap: 500 })), { got: upTo(2300), complete: true });
});

test('a page too big to come through is fetched as two halves', async () => {
  const later = hub(3300, { fails: ({ page, limit }) => (limit === 1000 && [2, 4].includes(page) ? 500 : null) });
  assert.deepEqual(await load(later), { got: upTo(3300), complete: true });
  const always = hub(3300, { fails: ({ limit }) => (limit === 1000 ? 413 : null) });
  assert.deepEqual(await load(always), { got: upTo(3300), complete: true });
  assert.equal(always.asked.filter((a) => a.endsWith('x1000')).length, 1); // told once, not once per page
});

test('a plain no (signed out) is not asked again', async () => {
  const h = hub(10, { fails: () => 401 });
  assert.equal((await load(h)).complete, false);
  assert.equal(h.asked.length, 1);
});

test('saves go out 1000 rows at a time, fewer when the rows are very wide', () => {
  const walk = (items) => {
    const sizes = [];
    for (let i = 0; i < items.length; i += sizes.at(-1)) sizes.push(nextPart(items, i).length);
    return sizes;
  };
  assert.deepEqual(walk(upTo(2500).map((i) => ({ entry: { i } }))), [1000, 1000, 500]);
  const wide = upTo(1000).map((i) => ({ entry: { i, text: '₹'.repeat(3000) } })); // ~9 KB each
  const sizes = walk(wide);
  assert.equal(sizes.reduce((a, b) => a + b, 0), 1000);
  assert.ok(sizes[0] < ROWS_CHUNK && Buffer.byteLength(JSON.stringify(wide.slice(0, sizes[0]).map((w) => w.entry))) <= ROWS_BYTES + 2);
  assert.equal(nextPart([{ entry: { text: 'x'.repeat(ROWS_BYTES + 5) } }]).length, 1); // never stuck
});
