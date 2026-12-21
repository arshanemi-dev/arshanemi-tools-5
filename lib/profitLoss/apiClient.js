'use client';

import { authFetch } from '@/lib/tokenStore';
import { cacheUserKey, clearRowCache, removeAccountFromRowCache, removeFromRowCache } from './rowCache';

// Thin wrappers over the tools-5 /api/profit-loss/* proxy routes. Each returns
// { ok, status, data } and NEVER throws: a request that got no response at
// all — this app restarting, the connection dropping, the page reloading
// under it ("Failed to fetch") — comes back as { ok: false, status: 0, data:
// { error } } like any other failure. Every caller already handles `!ok`;
// several had no `.catch`, which left the browser with an unhandled
// rejection. authFetch attaches the Bearer token + auto-refreshes, and pops
// the shared LoginRequiredModal on a final 401.

async function request(path, options) {
  try {
    const res = await authFetch(path, options);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: `No response from the server (${err?.message || 'network error'}) — try again in a moment` } };
  }
}

export async function getSettings() {
  return request('/api/profit-loss/settings');
}

export async function putSettings({ headers, preferences }) {
  return request('/api/profit-loss/settings', {
    method: 'PUT',
    body: JSON.stringify({ headers, preferences }),
  });
}

// Saves only what changed: `preferences` = the keys to set (null removes
// one), `headers` only when given — the hub keeps the rest of the saved row.
// A hub from before this answers 405 (useDashboardSettings then PUTs).
export async function patchSettings({ headers, preferences }) {
  return request('/api/profit-loss/settings', {
    method: 'PATCH',
    body: JSON.stringify({ preferences, ...(Array.isArray(headers) ? { headers } : {}) }),
  });
}

// The user's per-SKU default costs → data.costs: [{ sku, cogs?, costGst?,
// finalCost?, otherExpense? }] (lib/profitLoss/skuCosts.js).
export async function listSkuCosts() {
  return request('/api/profit-loss/sku-costs');
}

// Saves costs — `items` = [{ sku, <cost>: number | null, ... }]: a number
// sets that cost, null clears it, a cost an item doesn't name is left alone.
// One typed cost is one item naming one cost; an uploaded SKU Cost sheet is
// many, sent in batches. Stops at the first batch the hub turns down and
// returns its result.
const SKU_COSTS_CHUNK = 1000;
export async function saveSkuCosts(items) {
  let last = { ok: true, status: 200, data: { count: 0 } };
  for (let i = 0; i < items.length; i += SKU_COSTS_CHUNK) {
    last = await request('/api/profit-loss/sku-costs', {
      method: 'PUT',
      body: JSON.stringify({ costs: items.slice(i, i + SKU_COSTS_CHUNK) }),
    });
    if (!last.ok) return last;
  }
  return last;
}

export async function listHistory({ limit = 20, cursor } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (cursor) qs.set('cursor', cursor);
  return request(`/api/profit-loss/history?${qs}`);
}

export async function getRun(id) {
  return request(`/api/profit-loss/history/${encodeURIComponent(id)}`);
}

export async function deleteRun(id) {
  return request(`/api/profit-loss/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// One coin charge for an upload (POST /api/profit-loss/billing → the hub's
// /api/wallet/deduct). → data: { ok, coinsCost, remainingCoins }, or 402 with
// { status: 'blocked', reason, data } (BillingGateModal's shape).
export async function chargeFeature({ featureApiIdentifier, quantity, idempotencyKey }) {
  return request('/api/profit-loss/billing', {
    method: 'POST',
    body: JSON.stringify({ featureApiIdentifier, quantity, idempotencyKey }),
  });
}

export async function listCompanies() {
  return request('/api/profit-loss/companies');
}

export async function saveCompany({ marketplace, brand }) {
  return request('/api/profit-loss/companies', {
    method: 'POST',
    body: JSON.stringify({ marketplace, brand }),
  });
}

// Deletes an account and — on the hub — everything saved under it (its
// rows, its Account Name SKU costs, its ads ledger lines). → data: { company,
// sharedWith, removed: { rows, skuCosts, adsLines } }; 404 = already gone
// (deleted elsewhere, its data with it). Either way its rows leave the
// device copy (rowCache.js) — unless another account of the same name still
// has them (`sharedWith`).
export async function deleteCompany({ id, company }) {
  const res = await request(`/api/profit-loss/companies/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if ((res.ok && !res.data?.sharedWith) || res.status === 404) {
    await removeAccountFromRowCache(cacheUserKey(), res.data?.company || company);
  }
  return res;
}

// Fetches this user's previously-saved rows back — newest-saved-first,
// paginated (default 100), across every company. `data.totalPages`/
// `data.totalCount` drive DashboardWorkspace's "Load more" affordance.
// `since` (ISO time) — only rows saved at or after it; page 1 then also says
// `totalAll`, every saved row's count (lib/profitLoss/rowCache.js sync).
export async function listExtractedRows({ page = 1, limit = 100, signal, includeCount = true, since = null } = {}) {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (!includeCount) qs.set('includeCount', 'false');
  if (since) qs.set('since', since);
  return request(`/api/profit-loss/rows?${qs}`, { signal });
}

// Debug-only: wipes every saved row for this user. See SheetDebugger's
// "Delete All Saved Data" button.
export async function deleteAllExtractedRows() {
  const res = await request('/api/profit-loss/rows', { method: 'DELETE' });
  if (res.ok) await clearRowCache(cacheUserKey()); // the device copy goes too
  return res;
}

// Deletes specific saved rows by { orderId, transactionId } key — what the
// dashboard's "Delete selected rows" actually persists. Without this, a row
// removed on screen only ever changed local state: the next load-on-refresh
// (listExtractedRows, above) would pull it straight back in from here.
// Sent in batches of DELETE_CHUNK — each key is a delete query of its own on
// the hub, so these stay smaller than the saves. → { ok, status, data: { deleted } }, the first failing
// batch's result if one fails.
const DELETE_CHUNK = 500;
export async function deleteExtractedRows(keys) {
  let deleted = 0;
  let last = { ok: true, status: 200, data: { deleted } };
  for (let i = 0; i < keys.length; i += DELETE_CHUNK) {
    const part = keys.slice(i, i + DELETE_CHUNK);
    last = await request('/api/profit-loss/rows', {
      method: 'DELETE',
      body: JSON.stringify({ keys: part }),
    });
    if (!last.ok) return last;
    deleted += last.data?.deleted ?? 0;
    // …and from the device copy (rowCache.js), so the next visit doesn't
    // show them before its sync notices.
    await removeFromRowCache(cacheUserKey(), part);
  }
  return { ...last, data: { ...last.data, deleted } };
}

// Automatic (free) per-row persistence, one part at a time: `rows` =
// buildExtractedRowsPayload entries, one saveParts.js nextPart of them (the hub
// caps one request at 2000 rows / ~4 MB). The caller — lib/profitLoss/
// useRowSaver.js — walks a large upload through this part by part, so it can
// say how far along it is and try a failed part again.
export async function saveExtractedRowsPart(rows) {
  return request('/api/profit-loss/rows', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
}
