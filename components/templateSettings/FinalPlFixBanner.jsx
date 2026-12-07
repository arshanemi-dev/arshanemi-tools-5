'use client';

import { useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { finalPlFixPlan, withFinalPlFix } from '@/lib/profitLoss/finalPlFix';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { versionName } from './useGlobalTemplateDraft';

// Template Settings › Header — the one-time Final P&L update and formula
// fix (lib/profitLoss/finalPlFix.js), shown only while the version open in the
// editor still has something it changes. "Apply & Save New Version" makes
// the change and saves what is in the editor as a new DRAFT version in one
// go (like Clean Up) — never Live: that stays the Version Page's switch.
export default function FinalPlFixBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => finalPlFixPlan(draft.config), [draft.config]);
  const [running, setRunning] = useState(null); // the plan being applied — kept on screen while it saves
  const shown = plan || running;
  if (!shown) return null;

  const apply = async () => {
    const result = withMarketplaceHeaderLinks(withFinalPlFix(draft.config, plan));
    const check = validateGlobalConfig(result);
    setRunning(plan);
    try {
      draft.setConfig(result);
      if (!check.ok) { addToast(`Template updated but not saved — ${check.errors[0]}`, 'error'); return; }
      const note = [
        plan.swaps.length ? 'Final P&L is one formula [P&L]' : '',
        plan.remove.length ? `removed ${plan.remove.map((h) => h.name).join(', ')}` : '',
        ...plan.formulaFixes.map((x) => `${x.header.name} formula fixed`),
      ].filter(Boolean).join(' · ');
      const res = await draft.saveNewVersion({ note, config: result });
      if (!res.ok) { addToast(`Template updated but the save failed — ${res.error || 'press Save New Version'}`, 'error'); return; }
      addToast(`Template updated — saved as ${versionName(res.version)} (a draft: switch it Live on the Version Page)`);
    } catch {
      addToast('Template updated but the save failed — press Save New Version', 'error');
    } finally {
      setRunning(null);
    }
  };

  const busy = !!running || draft.saving;
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">Template update</p>
        {shown.remove.length > 0 && (
          <p>
            {shown.swaps.length > 0 && <>Final P&amp;L becomes one formula, <code className="font-mono">[{shown.pl?.name || 'P&L'}]</code>. </>}
            These go and stay gone: <span className="font-medium">{shown.remove.map((h) => h.name).join(', ')}</span>.
            {shown.swaps.length > 0 && (
              <span className="text-muted">
                {' '}Anything that used them switches to that marketplace&rsquo;s P&amp;L ({shown.swaps.filter((s) => s.to).map((s) => s.to.name).join(', ')}) — the same value.
              </span>
            )}
          </p>
        )}
        {shown.formulaFixes.map((x) => (
          <p key={x.header.id}>
            <span className="font-medium">{x.header.name}</span> has text left over after its end, so it gives nothing — and neither do the
            Tax Ledger and P&amp;L that use it. Fixed to: <code className="break-all font-mono">{x.to}</code>
            <span className="block break-all text-muted">Now: <code className="font-mono">{x.from}</code></span>
          </p>
        ))}
        <p className="text-muted">It saves what is in the editor as a new draft version; switch it Live on the Version Page.</p>
        {shown.problem && <p className="font-medium text-neg">Can&rsquo;t be done yet: {shown.problem}</p>}
      </div>
      <button
        type="button"
        onClick={apply}
        disabled={busy || !!shown.problem}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Apply &amp; Save New Version
      </button>
    </div>
  );
}
