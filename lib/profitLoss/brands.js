// A brand belongs to the user, not to a marketplace. The user's accounts
// (market_place_companies — Marketplace x Brand, e.g. "Meesho_Barmeto") are
// where the brands are saved, so the toolbar's Brand picker lists the brands
// of EVERY marketplace, each name once — and switching marketplace keeps the
// brand picked. Uploading a marketplace's file with a brand it has no account
// for yet adds that account then (DashboardWorkspace.onUpload › saveCompany).

const key = (name) => String(name ?? '').trim().toLowerCase();

// Every brand of the user's accounts, each name once (the same name in
// another case counts as the same brand — the first one's spelling is kept).
export function userBrands(companies) {
  const seen = new Map();
  for (const c of companies || []) {
    const name = String(c?.brand ?? '').trim();
    if (name && !seen.has(key(name))) seen.set(key(name), name);
  }
  return [...seen.values()];
}

// Is this Account Name ("Meesho_Barmeto") one of this marketplace's? Its
// marketplace is the part before the "_", trimmed and case-blind — the same
// rule the dashboard splits rows by marketplace with (resolveTemplate.js).
export function accountInMarketplace(company, marketplaceName) {
  const c = key(company);
  const mp = key(marketplaceName);
  return !!c && !!mp && (c === mp || c.startsWith(`${mp}_`));
}

// The brands with an account on one marketplace (its "All Companies" list).
export function marketplaceBrands(companies, marketplaceName) {
  const mp = key(marketplaceName);
  return userBrands((companies || []).filter((c) => key(c?.marketplace) === mp));
}

// The brand picked, spelled as the list has it — null once it's no longer
// one of the user's (deleted in Position Settings › Account Names).
export function pickedBrand(selected, brands) {
  const k = key(selected);
  return (k && (brands || []).find((b) => key(b) === k)) || null;
}
