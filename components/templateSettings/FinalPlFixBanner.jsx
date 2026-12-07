'use client';

import { useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { finalPlFixPlan, withFinalPlFix } from '@/lib/profitLoss/finalPlFix';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { versionName } from './useGlobalTemplateDraft';

// Template Settings › Header — the one-time Final P&L update
// (lib/profitLoss/finalPlFix.js), shown only while the version open in the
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
      if (!check.ok) { addToast(`Final P&L updated but not saved — ${check.errors[0]}`, 'error'); return; }
      const res = await draft.saveNewVersion({ note: `Final P&L is one formula [P&L] — removed ${plan.remove.map((h) => h.name).join(', ')}`, config: result });
      if (!res.ok) { addToast(`Final P&L updated but the save failed — ${res.error || 'press Save New Version'}`, 'error'); return; }
      addToast(`Final P&L updated — saved as ${versionName(res.version)} (a draft: switch it Live on the Version Page)`);
    } catch {
      addToast('Final P&L updated but the save failed — press Save New Version', 'error');
    } finally {
      setRunning(null);
    }
  };

  const busy = !!running || draft.saving;
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p>
          <span className="font-semibold">Final P&amp;L update:</span> Final P&amp;L becomes one formula,{' '}
          <code className="font-mono">[{shown.pl?.name || 'P&L'}]</code>. These go:{' '}
          <span className="font-medium">{shown.remove.map((h) => h.name).join(', ')}</span>.
        </p>
        <p className="text-muted">
          Every formula and Total rule that used them switches to that marketplace&rsquo;s P&amp;L
          ({shown.swaps.filter((s) => s.to).map((s) => s.to.name).join(', ')}) — the same value, so the numbers stay the same.
          It saves what is in the editor as a new draft version; switch it Live on the Version Page.
        </p>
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
