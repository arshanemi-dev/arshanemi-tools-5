'use client';

import { CheckCircle2, Info, Loader2 } from 'lucide-react';
import { versionLabel } from '@/lib/profitLoss/templateVersion';

// Position Settings › Template Version — which version of the dashboard
// template is live. Every dashboard always shows the live version: the server
// checks the database for it on every load (lib/liveTemplates.js), so a
// version made live shows on the next load everywhere.

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// `live` = { id, name, number, publishedAt, note? } (null from an older hub).
// `loading` = the templates are still being checked.
export default function TemplateVersionSection({ live, loading = false }) {
  if (!live?.id) {
    return (
      <section aria-label="Template Version" className="flex flex-col gap-2 rounded-2xl border border-divider bg-background p-4">
        <p className="flex items-start gap-2 text-[13px] text-muted">
          {loading ? <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" /> : <Info size={15} className="mt-0.5 shrink-0" />}
          {loading ? 'Checking the live version…' : 'The version number isn’t available yet — the admin app has to be updated first. Your dashboard shows the live template.'}
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Template Version" className="flex flex-col gap-4 rounded-2xl border border-divider bg-background p-4">
      <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-pos/40 bg-pos/5 p-4">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Live version</span>
        <span className="text-3xl font-bold leading-tight text-foreground">{versionLabel(live)}</span>
        {live.publishedAt && <span className="text-[12px] text-muted">Made live {when(live.publishedAt)}</span>}
        {String(live.note || '').trim() && <span className="text-[12px] text-muted">“{live.note}”</span>}
      </div>
      <p className="flex items-center gap-2 text-[13px] font-medium text-pos">
        {loading ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
        {loading ? 'Checking the live version…' : 'Your dashboard always shows the live version — a version made live shows on the next load.'}
      </p>
    </section>
  );
}
