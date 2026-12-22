'use client';

import { BookOpen, PanelsTopLeft, Settings, Receipt } from 'lucide-react';
import { DEFAULT_OVERVIEW_ICON, DEFAULT_TAB_ICON, tabIconFor } from './tabIcons';

// Each Tab / Overview Tab's own icon, picked in Template Settings.
const tabIcon = (t) => tabIconFor(t.icon, DEFAULT_TAB_ICON);
const overviewIcon = (o) => tabIconFor(o.icon, DEFAULT_OVERVIEW_ICON);

// ui-3d / ui-3d-on (globals.css): the 3D shape and shadow only — the
// colours are the same as before.
const PILL = 'inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-transparent text-[13.5px] font-medium';
const pillTone = (active) => (active ? 'ui-3d-on bg-footer text-white' : 'ui-3d text-foreground/75 hover:bg-foreground/5 hover:text-foreground');

function TabPill({ active = false, icon: Icon, label, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined} className={`${PILL} px-3 py-1.5 ${pillTone(active)}`}>
      {Icon && <Icon size={16} className="shrink-0" />}
      {label}
    </button>
  );
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-divider" />;

// The dashboard's page switcher, right under the navbar (it replaced the
// left sidebar): the tab strip — `strip`, the visible Tabs and Overview Tabs
// as ONE list, in the user's own order (Position Settings; an Overview Tab
// is any id in `overviewIds` and gets its own icon) — then, right-aligned:
// Position (signed-in users — `showPositions`: the Position Settings page,
// where they arrange their own dashboard) and, for master_admin / granted
// users, Template Settings. Active tab = dark filled pill. One line that
// scrolls sideways when the tabs don't fit.
export default function DashboardTabBar({
  strip = [],
  overviewIds = new Set(),
  activeKey,
  onSelect,
  showTemplateSettings = false,
  onOpenTemplateSettings,
  showPositions = false,
  onOpenPositions,
  // The always-available, non-configurable "one row per Order Id +
  // Transaction Id" view (see resolveTransactionRows) — only meaningful once
  // Order Id is mapped. Not part of the arranged strip. Hidden for now —
  // DashboardWorkspace doesn't pass these, so the tab never renders.
  showTransactions = false,
  transactionsActive = false,
  onOpenTransactions,
  // How every filter, tab and header works (RulesPage) — master_admin /
  // granted users only, like Template Settings (null = no Rules button).
  rulesActive = false,
  onOpenRules = null,
}) {
  return (
    <div className="border-b border-divider bg-background">
      <nav aria-label="Dashboard pages" className="flex w-full items-center gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6 lg:px-10">
        {strip.map((t) => (
          <TabPill key={t.id} active={activeKey === t.id} icon={overviewIds.has(t.id) ? overviewIcon(t) : tabIcon(t)} label={t.name} onClick={() => onSelect(t.id)} />
        ))}

        {showTransactions && (
          <>
            <Divider />
            <TabPill active={transactionsActive} icon={Receipt} label="Transactions" onClick={onOpenTransactions} />
          </>
        )}

        {(onOpenRules || showPositions || showTemplateSettings) && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
            {onOpenRules && <TabPill active={rulesActive} icon={BookOpen} label="Rules" onClick={onOpenRules} />}
            {showPositions && <TabPill icon={PanelsTopLeft} label="Position" onClick={onOpenPositions} />}
            {showTemplateSettings && <TabPill icon={Settings} label="Template" onClick={onOpenTemplateSettings} />}
          </span>
        )}
      </nav>
    </div>
  );
}
