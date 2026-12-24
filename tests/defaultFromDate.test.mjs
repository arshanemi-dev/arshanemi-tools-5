import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRangeToMin, validateCustomRange } from '../lib/profitLoss/dateRanges.js';
import { partialSettingsBody } from '../lib/profitLoss/settingsSave.js';

// Position Settings › Default Date — each user's From Date floor.

test('a range reaching before the Default From Date starts on it', () => {
  assert.deepEqual(clampRangeToMin({ preset: '6m', from: '2026-06-24', to: '2026-12-24' }, '2026-10-01'), { preset: '6m', from: '2026-10-01', to: '2026-12-24' });
});

test('"Show all dates" (no From) starts on it too', () => {
  assert.deepEqual(clampRangeToMin({ preset: 'custom', from: null, to: null }, '2026-10-01'), { preset: 'custom', from: '2026-10-01', to: null });
});

test('a range wholly before it becomes just that day', () => {
  assert.deepEqual(clampRangeToMin({ from: '2026-08-01', to: '2026-08-31' }, '2026-10-01'), { from: '2026-10-01', to: '2026-10-01' });
});

test('a range after it, or no Default From Date, is left as it is', () => {
  const r = { from: '2026-11-01', to: '2026-11-30' };
  assert.equal(clampRangeToMin(r, '2026-10-01'), r);
  assert.equal(clampRangeToMin(r, ''), r);
});

test('Custom range: a From before it is refused', () => {
  assert.equal(validateCustomRange('2026-09-01', '2026-10-31', '2026-10-01').ok, false);
  assert.equal(validateCustomRange('2026-10-01', '2026-10-31', '2026-10-01').ok, true);
});

test('it is saved as a user preference (null clears it)', () => {
  assert.deepEqual(partialSettingsBody({ minFromDate: '2026-10-01' }), { preferences: { minFromDate: '2026-10-01' } });
  assert.deepEqual(partialSettingsBody({ minFromDate: null }), { preferences: { minFromDate: null } });
});
