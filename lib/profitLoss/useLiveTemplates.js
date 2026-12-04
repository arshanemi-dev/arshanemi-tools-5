'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isLoggedIn } from '@/lib/tokenStore';
import { withFixedHeaders } from '@/data/fixedHeaders';
import { failureMessage, listLiveTemplates } from './templatesApi';
import { headerGroupsOf } from './headerGroups';
import { marketplaceListOf } from './versionMarketplaces';
import { usePinnedVersion } from './templateVersion';

// The dashboard's templates — Global Settings (Headers / Title Cards / Graphs
// / Tabs / Overview Tabs, shared by every marketplace) plus each
// marketplace's own files + mappings. There is no built-in fallback config:
// with nothing published `templates` is empty and the dashboard shows "No
// marketplaces yet".
//
// A returning visitor's dashboard is drawn straight away from the copy their
// last visit saved in this browser, while the server is asked — in the
// background — whether that copy is still the current one. Usually it is (an
// empty 304, nothing changes on screen); when it isn't, the new templates
// replace it. A first visit just loads them.
const STORE_KEY = 'pl-live-templates';
const NO_TEMPLATES = [];
const noSubscribe = () => () => {};

// What the last visit saved — { etag, data } — or null. Read once per page
// load: useSyncExternalStore needs the same object back every time, and this
// visit's own answer from the server is held in state instead.
let lastVisit;
function readLastVisit() {
  if (lastVisit === undefined) {
    lastVisit = null;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (saved?.etag && saved.data) lastVisit = saved;
    } catch { /* nothing saved, or storage is blocked */ }
  }
  return lastVisit;
}

function saveForNextVisit(entry) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(entry)); } catch { /* full or blocked — the next visit just loads them */ }
}

// → templates / globalConfig, and:
//   templatesReady    there is something to draw (or the load has finished with nothing)
//   templatesChecked  the server has answered this visit — until then what's
//                     on screen may be the last visit's copy
//   templatesCurrent  …and said that what's on screen IS the live version (a
//                     failed check leaves the last visit's copy, possibly old)
//   templatesError    the load failed and there is no saved copy to show instead
//   templateVersion   which version these are ({ id, name, number, publishedAt } — null from an older hub)
//   liveVersion       which version is live
//   versionGone       the version asked for couldn't be sent (deleted) — these are the live one
// A signed-in seller gets THEIR version (lib/profitLoss/templateVersion.js —
// they stay on it until they press Upgrade); signed out, the live one.
export function useLiveTemplates({ addToast } = {}) {
  const saved = useSyncExternalStore(noSubscribe, readLastVisit, () => null);
  const [loggedIn] = useState(() => isLoggedIn());
  const pinned = usePinnedVersion();
  const versionId = loggedIn ? pinned?.id || null : null;
  const asked = useRef(0); // the latest request — an older one answering late is dropped
  const [loaded, setLoaded] = useState(null);
  const [checked, setChecked] = useState(false);
  const [current, setCurrent] = useState(false); // the server said what's on screen is the live version
  const [error, setError] = useState(null);
  const live = loaded || saved;

  // State is only set inside the promise callbacks (never synchronously) —
  // the first load runs from the mount effect with the initial "not checked,
  // no error" state already in place; retryTemplates resets that state itself.
  const load = useCallback(() => {
    // A failed load is its own state — never "zero marketplaces". With a
    // saved copy on screen it isn't a dead end either: say so and carry on.
    const failed = (res) => {
      const message = failureMessage(res, 'Could not load the marketplaces');
      if (readLastVisit()) addToast?.(`${message} — showing the layout from your last visit`, 'error');
      else setError(message);
    };
    const ask = ++asked.current;
    return listLiveTemplates({ etag: readLastVisit()?.etag, version: versionId })
      .then((res) => {
        if (ask !== asked.current) return;
        if (res.status === 304) { setCurrent(true); return; } // the saved copy is still the current one
        if (!res.ok) { failed(res); return; }
        const entry = { etag: res.etag, data: res.data };
        if (entry.etag) saveForNextVisit(entry);
        setLoaded(entry);
        setCurrent(true);
      })
      .catch((err) => { if (ask === asked.current) failed(err); })
      .finally(() => { if (ask === asked.current) setChecked(true); });
  }, [addToast, versionId]);

  useEffect(() => { load(); }, [load]);
  const retryTemplates = () => {
    setChecked(false);
    setError(null);
    load();
  };

  // Everything comes from the live version: its marketplaces (files +
  // mappings — lib/profitLoss/versionMarketplaces.js) and its header groups +
  // Show / Hide flags (lib/profitLoss/headerGroups.js). A live version saved
  // before those were versioned has neither — then the hub's /live also sends
  // the marketplace rows (`templates`) and the header group tables
  // (`headerGroups`) as they were.
  const liveGlobal = live?.data?.global;
  const templates = useMemo(() => {
    if (Array.isArray(liveGlobal?.marketplaces)) return marketplaceListOf(liveGlobal);
    if (!Array.isArray(live?.data?.templates)) return NO_TEMPLATES;
    // One name per marketplace: the row's own name wins over its config's.
    return live.data.templates.map((t) => (t.marketplaceName
      ? { ...t, config: { ...(t.config || {}), marketplace: { ...(t.config?.marketplace || {}), name: t.marketplaceName } } }
      : t));
  }, [live, liveGlobal]);
  // The built-in Account Name + SKU Cost headers are recognised on the way in
  // (withFixedHeaders), so a version published before they existed fills
  // them the same as one saved since.
  const globalConfig = useMemo(() => {
    if (!live) return null;
    const { marketplaces: _all, ...global } = liveGlobal || {};
    return withFixedHeaders(global);
  }, [live, liveGlobal]);
  // A hidden header is never a column; null = not set up: show them all.
  const headerGroups = useMemo(() => headerGroupsOf(liveGlobal) ?? live?.data?.headerGroups ?? null, [live, liveGlobal]);

  return {
    templates,
    globalConfig,
    headerGroups,
    templateVersion: live?.data?.version || null,
    liveVersion: live?.data?.liveVersion || null,
    versionGone: !!live?.data?.versionGone,
    templatesReady: !!live || checked,
    templatesChecked: checked,
    templatesCurrent: current,
    templatesError: error,
    retryTemplates,
  };
}
