import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTabFilters } from '../lib/profitLoss/defaultTabFilters.js';
import { tabRules } from '../lib/profitLoss/rulesInfo.js';

// Pending Settlement and Low Settlement open with Review = No (Yes unticked).

const headers = [{ id: 'h_sku', name: 'Sku Name' }, { id: 'h_rev', name: 'Review', fixedKey: 'review' }];

test('Pending and Low Settlement start with Review filtered to No', () => {
  for (const name of ['Pending Settlement', 'Low Settlement', 'low settlements']) {
    assert.deepEqual(defaultTabFilters({ name }, headers), { h_rev: { values: ['No'] } }, name);
  }
});

test('other tabs, and a template with no Review header, start with no filter', () => {
  assert.deepEqual(defaultTabFilters({ name: 'SKU Wise P&L' }, headers), {});
  assert.deepEqual(defaultTabFilters({ name: 'Pending Settlement' }, [headers[0]]), {});
  assert.deepEqual(defaultTabFilters(null, headers), {});
});

test('the Rules page says so', () => {
  const rules = tabRules({ id: 't', name: 'Low Settlement' }, { headers }, { overview: true });
  assert.equal(rules.some(([k]) => k === 'Review filter'), true);
  assert.equal(tabRules({ id: 't', name: 'Orders' }, { headers }, { overview: true }).some(([k]) => k === 'Review filter'), false);
});
