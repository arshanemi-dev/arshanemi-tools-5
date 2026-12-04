'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

// Which Global Settings version a signed-in seller's dashboard is on. A
// seller stays on their version until they press Upgrade (Position Settings
// › Template version) — publishing a new live version no longer changes a
// seller's dashboard under them. Signed out there is no version of your
// own: always the live one.
//
// Kept in two places:
//  - the account (the settings row's preferences.templateVersion — every
//    browser the seller uses follows it), and
//  - this browser (localStorage), so the very first request of a visit
//    already asks for the right version, before the account has loaded.
// A version is { id, name, number, publishedAt } (the hub's /live `version`).

const KEY = 'pl-template-version';
const listeners = new Set();
let current;

function read() {
  if (current === undefined) {
    current = null;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved?.id) current = saved;
    } catch { /* nothing saved, or storage is blocked */ }
  }
  return current;
}

// The version this browser asks for (null = the live one).
export function setPinnedVersion(version) {
  current = version?.id ? pickVersion(version) : null;
  try {
    if (current) localStorage.setItem(KEY, JSON.stringify(current));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked — this visit still follows it */ }
  for (const fn of listeners) fn();
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// → the pinned version on this browser, or null. Re-renders when it changes.
export function usePinnedVersion() {
  return useSyncExternalStore(subscribe, read, () => null);
}

// Just what is kept of a version.
export function pickVersion(v) {
  return v?.id ? { id: v.id, name: v.name || (v.number ? `v${v.number}` : ''), number: v.number ?? null, publishedAt: v.publishedAt ?? null } : null;
}

export const versionLabel = (v) => v?.name || (v?.number ? `v${v.number}` : '');

// Keeps this browser, the account and the version on screen in step — run
// on every page that loads the templates (the dashboard, Position Settings).
//   shown         the version the templates came back as (/live `version`)
//   live          the live one (/live `liveVersion`)
//   versionGone   the version asked for couldn't be sent (deleted) — the live one came instead
//   account       the account's saved version (null until loaded / never set)
//   saveAccount   (version) → saves it on the account
// → { yours, live, upgradeAvailable, upgrade }
export function useTemplateVersion({ loggedIn, settingsLoaded, templatesCurrent, shown, live, versionGone, account, saveAccount, addToast }) {
  const pinned = usePinnedVersion();
  const told = useRef(false);

  // Signed out: always the live version — a pin left in this browser by an
  // account is not this visitor's.
  useEffect(() => {
    if (!loggedIn && read()) setPinnedVersion(null);
  }, [loggedIn]);

  // The account says which version (another browser may have upgraded):
  // this browser follows it.
  useEffect(() => {
    if (!loggedIn || !settingsLoaded || !account?.id) return;
    if (read()?.id !== account.id) setPinnedVersion(account);
  }, [loggedIn, settingsLoaded, account]);

  // The first visit since versions are kept: the version on screen becomes
  // this account's — from now on it stays until Upgrade.
  useEffect(() => {
    if (!loggedIn || !settingsLoaded || !templatesCurrent || account?.id || !shown?.id) return;
    setPinnedVersion(shown);
    saveAccount?.(pickVersion(shown));
  }, [loggedIn, settingsLoaded, templatesCurrent, account, shown, saveAccount]);

  // The version asked for is gone (deleted on the Version Page): on to the
  // one that came instead, said once.
  useEffect(() => {
    if (!loggedIn || !versionGone || !shown?.id || !settingsLoaded) return;
    setPinnedVersion(shown);
    saveAccount?.(pickVersion(shown));
    if (!told.current) {
      told.current = true;
      addToast?.(`Your template version was removed — you are on ${versionLabel(shown)} now`, 'error');
    }
  }, [loggedIn, versionGone, shown, settingsLoaded, saveAccount, addToast]);

  const upgrade = useCallback(() => {
    if (!live?.id) return;
    setPinnedVersion(live);
    saveAccount?.(pickVersion(live));
  }, [live, saveAccount]);

  const yours = loggedIn ? (shown?.id ? shown : pinned) : null;
  return {
    yours,
    live: live || null,
    upgradeAvailable: !!(loggedIn && yours?.id && live?.id && yours.id !== live.id),
    upgrade,
  };
}
