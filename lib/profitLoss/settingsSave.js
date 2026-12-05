// What one save of the settings row sends (useDashboardSettings `save`):
// only the preferences it changes, as a partial save (PATCH — the hub keeps
// every key it isn't sent). The whole row used to go with every save, the
// per-SKU snapshot (extractedData) included, so a Position Settings Save of
// a few KB of layout went out at over 1 MB and the hub turned it down:
// "Request is too large (max 1024 KB)".

// The preferences a save can change — the keys of `save(partial)`; anything
// else in `partial` (headers) is not a preference.
const PREFERENCE_KEYS = ['myDetails', 'myDetailsBase', 'layout', 'brands', 'skuCosts', 'extractedData', 'adsLedger'];

// `partial` → { preferences, headers? }. A key set to null is removed from
// the saved row (skuCosts: null). The dashboard's ads / date choice (`ads`,
// `dateRange` — absent on Position Settings) rides along with every save from
// the dashboard, as it always has.
export function partialSettingsBody(partial = {}, { ads, dateRange } = {}) {
  const preferences = {};
  if (ads) {
    preferences.adsMode = ads.mode;
    preferences.adsValue = ads.value;
  }
  if (dateRange) preferences.defaultDatePreset = dateRange.preset;
  for (const key of PREFERENCE_KEYS) {
    if (partial[key] !== undefined) preferences[key] = partial[key];
  }
  return Array.isArray(partial.headers) ? { preferences, headers: partial.headers } : { preferences };
}
