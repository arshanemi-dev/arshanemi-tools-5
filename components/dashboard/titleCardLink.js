'use client';

import { createContext, useContext } from 'react';

// The dashboard's "open the tab this Title Card links to" (titleCardLinks.js):
// { config, onOpen(card, value) } — or null where cards don't open anything
// (the Template Settings preview). KpiCardRow reads it, so TabView and
// OverviewTab need no new props.
export const TitleCardLinkContext = createContext(null);
export const useTitleCardLink = () => useContext(TitleCardLinkContext);
