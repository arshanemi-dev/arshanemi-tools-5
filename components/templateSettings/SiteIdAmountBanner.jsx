'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { NEFT_CARD, SITE_AMOUNT, SITE_ID, SITE_TAB, SITE_TYPE, siteIdAmountPlan, withSiteIdAmount } from '@/lib/profitLoss/siteIdAmount';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Template Settings › Header — "Site Id" + "Site Type" + "Site Amount" for
// Flipkart and their "Site Settlement" tab (lib/profitLoss/siteIdAmount.js):
// every sheet of its files with the columns picked for it, the old id headers
// that go, and "Apply". Apply only puts it in the editor, as an unsaved
// change like any edit: Save New Version keeps it, the Version Page makes it
// Live. Shown again when a new sheet has columns to map.

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function Cell({ column, isNew, text }) {
  if (!column) return <td className="pr-3 text-subtle">—</td>;
  return <td className={`pr-3 ${isNew ? '' : 'text-subtle'}`}>{text ?? oneLine(column)}{!isNew && ' ✓'}</td>;
}

// What a Flipkart header showed and shows now (sheetLabel.js modes).
const LABEL_TEXT = { '': 'the id only', prefix: 'the sheet name in front of the value', name: 'the sheet name only', column: '[sheet]-[its id column]' };

export default function SiteIdAmountBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => siteIdAmountPlan(draft.config), [draft.config]);
  if (!plan) return null;
  const mp = plan.marketplace.name;
  const made = Object.values(plan.site).every((s) => s.sub);
  // The mappings coming off, by header — "Site Type × 13".
  const off = Object.values(plan.site)
    .map((s) => [s.def.name, plan.unmap.filter((m) => m.headerId === s.sub?.id).length])
    .filter(([, n]) => n);

  const apply = () => {
    const result = withSiteIdAmount(draft.config, plan);
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    const gone = plan.remove.reduce((n, r) => n + r.family.length, 0);
    addToast(`Site headers mapped on ${plan.sheets.length} ${mp} sheets${gone ? `, ${gone} old id headers removed` : ''}${plan.tab ? (plan.tabNeedsOrderId ? `, Order-Id added to “${SITE_TAB}”` : '') : `, “${SITE_TAB}” tab added`} — not saved yet: press Save New Version to keep it`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">{mp}: {SITE_ID}, {SITE_TYPE} and {SITE_AMOUNT} — every line of every payout in one place</p>
        <p>
          <span className="font-medium">{SITE_ID}</span> = the line&rsquo;s id as its sheet has it (SPWT2606…, never an Order item ID — that is the Order-Id) ·
          {' '}<span className="font-medium">{SITE_TYPE}</span> = <code className="font-mono">[sheet]-[its id column]</code> (Ads-Campaign / Transaction ID, Orders-Order item ID) ·
          {' '}<span className="font-medium">{SITE_AMOUNT}</span> = its Settlement Value (Orders: Bank Settlement Value).
          {' '}{made ? 'Already there — only what is missing below is done.' : `Each with a ${mp} header under it; other marketplaces are left out.`}
        </p>
        <div className="overflow-x-auto">
          <table className="mt-1 w-full min-w-[480px] text-left text-[11.5px]">
            <thead className="text-muted">
              <tr><th className="pr-3 font-medium">Sheet</th><th className="pr-3 font-medium">{SITE_ID} ←</th><th className="pr-3 font-medium">{SITE_TYPE} shows</th><th className="font-medium">{SITE_AMOUNT} ←</th></tr>
            </thead>
            <tbody>
              {plan.sheets.map((s) => (
                <tr key={`${s.slot.id}::${s.sheet}`} className="align-top">
                  <td className="pr-3 font-medium">{s.sheet}</td>
                  {s.idColumn ? <Cell column={s.idColumn} isNew={s.new.id} /> : <td className="pr-3 text-subtle">{s.orders ? 'none — its Order-Id is the id' : 'none — no id of its own'}</td>}
                  <Cell column={s.typeColumn} isNew={s.new.type} text={`${s.sheet}-${oneLine(s.typeColumn)}`} />
                  <Cell column={s.amountColumn} isNew={s.new.amount} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {plan.skipped.map((s) => (
          <p key={`${s.slot.id}::${s.sheet}`} className="text-muted">Left out: <span className="font-medium">{s.sheet}</span> — {s.why}.</p>
        ))}
        {plan.txn.length > 0 && (
          <p><span className="font-medium">Transaction-Id</span> ← NEFT ID on {plan.txn.map((t) => t.sheet).join(', ')} (it was mapped on Orders only — those lines had no Transaction-Id).</p>
        )}
        {plan.relabel.map((r) => (
          <p key={r.key}><span className="font-medium">{mp}_{r.name}</span> shows {LABEL_TEXT[r.to]} now (it showed {LABEL_TEXT[r.from]}).</p>
        ))}
        {off.length > 0 && <p className="text-muted">Mappings an earlier Apply made on a wrong sheet or column come off:{off.map(([name, n]) => `${name} × ${n}`).join(', ')}.</p>}
        {plan.remove.length > 0 && (
          <div>
            <p className="font-medium text-neg">Removed — {SITE_ID} holds these ids now (with their mappings, and every marketplace&rsquo;s header under each):</p>
            <p className="break-words">{plan.remove.map((r) => r.header.name).join(' · ')}</p>
          </div>
        )}
        {plan.keep.map((k) => (
          <p key={k.header.id} className="text-muted">Kept: <span className="font-medium">{k.header.name}</span> — {k.why}.</p>
        ))}
        {!plan.tab && (
          <p>
            New Overview Tab <span className="font-medium">{SITE_TAB}</span> with only: Transaction-Id → {SITE_ID} (its levels), Order-Id, {SITE_TYPE}, {SITE_AMOUNT} (added up). Orders have no {SITE_ID}, so they don&rsquo;t show there.
          </p>
        )}
        {!plan.card && (
          <p>
            New Title Card <span className="font-medium">{NEFT_CARD}</span> = {SITE_AMOUNT} added up (under it: how many NEFT payouts){plan.host ? <> on the <span className="font-medium">{plan.host.name}</span> tab</> : ' — add it to a tab yourself'}. Clicking it opens <span className="font-medium">{SITE_TAB}</span>, with the card&rsquo;s name, value and a Back button in place of the tab strip.
          </p>
        )}
        {plan.cardNeedsLink && <p>The <span className="font-medium">{NEFT_CARD}</span> card will open <span className="font-medium">{SITE_TAB}</span> when clicked.</p>}
        {plan.tabNeedsOrderId && <p>Order-Id is added to the <span className="font-medium">{SITE_TAB}</span> tab as its first column.</p>}
        <p className="text-muted">No formula uses the Site headers, so the P&amp;L doesn&rsquo;t change. Apply puts it in the editor only: press Save New Version to keep it, then switch it Live on the Version Page.</p>
        {plan.problem && <p className="font-medium text-neg">Can&rsquo;t be done yet: {plan.problem}</p>}
      </div>
      <button
        type="button"
        onClick={apply}
        disabled={draft.saving || !!plan.problem}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
      >
        <Check size={14} /> Apply
      </button>
    </div>
  );
}
