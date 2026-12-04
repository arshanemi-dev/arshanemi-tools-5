'use client';

// Which Global Settings version the dashboard shows: always the one live in
// the database (lib/liveTemplates.js checks on every load). An earlier build
// let a signed-in seller stay on their version until they pressed Upgrade and
// kept it in this browser — that is let go here.

const KEY = 'pl-template-version';

export function forgetPinnedVersion() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked — nothing kept either */ }
}

export const versionLabel = (v) => v?.name || (v?.number ? `v${v.number}` : '');
