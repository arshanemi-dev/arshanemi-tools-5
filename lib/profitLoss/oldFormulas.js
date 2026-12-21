// A header switched from Formula to another type kept the formula it had: never
// worked out again (only a Formula header is), but still in every version saved
// since. Template Settings clears it as a version opens and after every edit
// (useGlobalTemplateDraft.js), so a header has the formula it uses, or none.
// → the config (the same object when there is nothing to clear). Pure.
const isOld = (h) => h?.type !== 'formula' && !!h?.formula;

export function withoutOldFormulas(config) {
  if (!config?.headers?.some(isOld)) return config;
  return { ...config, headers: config.headers.map((h) => (isOld(h) ? { ...h, formula: '' } : h)) };
}
