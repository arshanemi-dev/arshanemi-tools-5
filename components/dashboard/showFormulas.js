'use client';

import { createContext, useContext } from 'react';

// Whether the dashboard shows how numbers are worked out — the formulas in a
// column's / Title Card's ⓘ (HeaderInfoTip.jsx). Only master_admin and users
// given Template Settings access see them (asked for on 2026-12-22), the same
// people who see Template Settings and the Rules page. Everyone else still
// sees the Description. Template Settings' own preview (admins only) keeps
// the default: shown.
export const ShowFormulasContext = createContext(true);
export const useShowFormulas = () => useContext(ShowFormulasContext);
