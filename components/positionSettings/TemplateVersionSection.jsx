'use client';

import { useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { versionLabel } from '@/lib/profitLoss/templateVersion';

// Position Settings › Template Version — which version of the dashboard
// template this account is on, which one is live, and Upgrade. The account
// stays on its version until Upgrade (lib/profitLoss/templateVersion.js):
// publishing a new live version never changes a seller's dashboard under
// them. Upgrading moves every page of this account (every browser) to the
// live version; the seller's own arrangement stays — what the new version
// adds shows where it puts it, what it took away goes (reconcileLayout.js).

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

function VersionCard({ title, version, tone, children }) {
  return (
    <div className={`flex min-w-0 flex-1 flex-col gap-1 rounded-xl border p-4 ${tone}`}>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{title}</span>
      <span className="text-3xl font-bold leading-tight text-foreground">{versionLabel(version) || '—'}</span>
      {version?.publishedAt && <span className="text-[12px] text-muted">Made live {when(version.publishedAt)}</span>}
      {String(version?.note || '').trim() && <span className="text-[12px] text-muted">“{version.note}”</span>}
      {children}
    </div>
  );
}

// `yours` / `live` = { id, name, number, publishedAt, note? } (null from an
// older hub). `loading` = the templates are being fetched again (after an
// Upgrade, until the new version is in).
export default function TemplateVersionSection({ yours, live, upgradeAvailable, onUpgrade, loading = false }) {
  const [asking, setAsking] = useState(false);

  if (!yours?.id && !live?.id) {
    return (
      <section aria-label="Template Version" className="flex flex-col gap-2 rounded-2xl border border-divider bg-background p-4">
        <p className="flex items-start gap-2 text-[13px] text-muted">
          <Info size={15} className="mt-0.5 shrink-0" />
          The version numbers aren’t available yet — the admin app has to be updated first. Your dashboard shows the live template meanwhile.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Template Version" className="flex flex-col gap-4 rounded-2xl border border-divider bg-background p-4">
      <p className="text-[13px] text-muted">
        Your dashboard stays on your version until you press Upgrade — a new version made live doesn’t change it by itself.
      </p>
      <div className="flex flex-wrap gap-3">
        <VersionCard title="Your version" version={yours} tone={upgradeAvailable ? 'border-divider' : 'border-pos/40 bg-pos/5'} />
        <VersionCard title="Live version" version={live} tone={upgradeAvailable ? 'border-action/40 bg-action-soft/40' : 'border-divider'} />
      </div>
      {upgradeAvailable ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-action/40 bg-action-soft/30 px-4 py-3">
          <p className="min-w-0 flex-1 text-[13px] text-foreground">
            <span className="font-semibold">{versionLabel(live)}</span> is live — you are on {versionLabel(yours)}. Upgrade to see its tabs, headers and Title Cards.
            Your own arrangement stays: what is new shows where the template puts it.
          </p>
          <button
            type="button"
            onClick={() => setAsking(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-2 text-sm font-semibold text-white hover:bg-action-hover disabled:opacity-50"
          >
            {loading ? <Loader2 size={15} className="animate-spin" /> : <ArrowUpCircle size={15} />} Upgrade to {versionLabel(live)}
          </button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-[13px] font-medium text-pos">
          {loading ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
          {loading ? 'Loading the version…' : 'You are on the live version.'}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        title={`Upgrade to ${versionLabel(live)}?`}
        description={`Your dashboard moves from ${versionLabel(yours)} to ${versionLabel(live)} — on every browser you use. Your own arrangement stays; tabs, columns and Title Cards the new version adds show where it puts them, and what it took away goes. There is no going back to ${versionLabel(yours)} from here.`}
        confirmLabel="Upgrade"
        loadingLabel="Upgrading…"
        onConfirm={() => { setAsking(false); onUpgrade(); }}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}
