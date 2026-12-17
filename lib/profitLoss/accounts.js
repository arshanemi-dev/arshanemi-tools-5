// Are two Account Names one account? The same rule the hub deletes an
// account's data by (deleteMarketplaceCompany in the hub's lib/db.js).
const accountKey = (v) => String(v ?? '').trim().toLowerCase();
export const sameAccount = (a, b) => accountKey(a) === accountKey(b);
