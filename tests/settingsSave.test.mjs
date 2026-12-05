import test from 'node:test';
import assert from 'node:assert/strict';
import { partialSettingsBody } from '../lib/profitLoss/settingsSave.js';

// A save of the settings row sends only what it changes — Position Settings'
// Save used to send the whole row, per-SKU snapshot and all, and went over
// the hub's size cap ("Request is too large (max 1024 KB)").

test('Position Settings Save: layout + ticks only — no snapshot, no headers, no ads', () => {
  const body = partialSettingsBody({ layout: { tabs: [1] }, myDetails: { t: ['h'] }, myDetailsBase: { t: ['h'] } });
  assert.deepEqual(body, { preferences: { layout: { tabs: [1] }, myDetails: { t: ['h'] }, myDetailsBase: { t: ['h'] } } });
});

test('the dashboard\'s ads / date choice rides along; a snapshot save sends just the snapshot', () => {
  const body = partialSettingsBody({ extractedData: { S1: { h: 1 } } }, { ads: { mode: 'pct', value: 5 }, dateRange: { preset: 'last30' } });
  assert.deepEqual(body.preferences, { adsMode: 'pct', adsValue: 5, defaultDatePreset: 'last30', extractedData: { S1: { h: 1 } } });
  assert.equal('headers' in body, false);
});

test('Reset Position sends the empty headers list; dropping old costs sends null', () => {
  assert.deepEqual(partialSettingsBody({ headers: [], layout: {}, myDetails: {}, myDetailsBase: {} }), {
    preferences: { layout: {}, myDetails: {}, myDetailsBase: {} },
    headers: [],
  });
  assert.deepEqual(partialSettingsBody({ skuCosts: null }).preferences, { skuCosts: null });
});
