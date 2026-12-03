// Removing a Title Card or a Graph without leaving a Tab / Overview Tab
// pointing at it, and saying where one is used first. Pure.

const drop = (ids, id) => (ids || []).filter((x) => x !== id);

// → ['Tab “Dashboard”', 'Overview Tab “Brands”']
export function itemUsages(config, kind, id) {
  const field = kind === 'graph' ? 'graphIds' : 'titleCardIds';
  return [
    ...(config?.tabs || []).filter((t) => (t[field] || []).includes(id)).map((t) => `Tab “${t.name}”`),
    ...(config?.overviewTabs || []).filter((o) => (o[field] || []).includes(id)).map((o) => `Overview Tab “${o.name}”`),
  ];
}

export function withoutTitleCard(config, id) {
  return {
    ...config,
    titleCards: (config.titleCards || []).filter((c) => c.id !== id),
    tabs: (config.tabs || []).map((t) => ({ ...t, titleCardIds: drop(t.titleCardIds, id) })),
    overviewTabs: (config.overviewTabs || []).map((o) => ({ ...o, titleCardIds: drop(o.titleCardIds, id) })),
  };
}

// …a graph also leaves its Tab's layout (its width there).
export function withoutGraph(config, id) {
  const offLayout = (layout) => (Array.isArray(layout?.graphs) ? { ...layout, graphs: layout.graphs.filter((g) => g?.id !== id) } : layout);
  return {
    ...config,
    graphs: (config.graphs || []).filter((g) => g.id !== id),
    tabs: (config.tabs || []).map((t) => ({ ...t, graphIds: drop(t.graphIds, id), ...(t.layout ? { layout: offLayout(t.layout) } : {}) })),
    overviewTabs: (config.overviewTabs || []).map((o) => ({ ...o, graphIds: drop(o.graphIds, id), ...(o.layout ? { layout: offLayout(o.layout) } : {}) })),
  };
}
