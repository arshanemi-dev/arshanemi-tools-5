// A Title Card can open a Tab or Overview Tab (`openTabId`, picked in
// Template Settings › Title Card). On the dashboard, clicking it opens that
// tab with the tab strip hidden: a bar shows the card's name and value and a
// Back button that returns to the tab it was clicked on
// (DashboardWorkspace `drill`). A card whose tab was deleted is a plain card
// again. Pure.

// Every Tab and Overview Tab, as [{ id, name, overview }] — what a card can open.
export function linkableTabs(config) {
  return [
    ...(config?.tabs || []).map((t) => ({ id: t.id, name: t.name || 'Tab', overview: false })),
    ...(config?.overviewTabs || []).map((t) => ({ id: t.id, name: t.name || 'Overview Tab', overview: true })),
  ];
}

// The tab `card` opens → { id, name, overview }, or null (none, or gone).
export function cardTabTarget(config, card) {
  const id = card?.openTabId;
  if (!id) return null;
  return linkableTabs(config).find((t) => t.id === id) || null;
}
