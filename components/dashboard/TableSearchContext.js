'use client';

import { createContext, useContext } from 'react';

// What the dashboard's search box holds (TableSearchBox) — read by every
// table (DetailsTable, OverviewTreeTable) on every tab without passing it
// through each tab view. '' = no search.
export const TableSearchContext = createContext('');

export const useTableSearch = () => useContext(TableSearchContext);
