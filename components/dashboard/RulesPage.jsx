'use client';

import { useState } from 'react';
import { Calendar, CheckCircle2, Info, Landmark, Layers, Package, Store, TriangleAlert, Users } from 'lucide-react';
import { FILTER_RULES, headerRule, headersNamed, marketplaceNames, tabRules, totalRuleWords } from '@/lib/profitLoss/rulesInfo';
import { DEFAULT_OVERVIEW_ICON, DEFAULT_TAB_ICON, tabIconFor } from './tabIcons';

// Tab strip › Rules: how the dashboard works, with a left bar of its own —
// the filters (Date, Account Name, NEFT wise, Order wise, how sheets are
// joined), Meesho's own rules, then every tab. A tab's page has its rules, a live check with the
// filters picked now (`check` — lib/profitLoss/rulesCheck.js: how many rows
// each filter leaves, which rows the table hides, each header's card value
// beside its Total) and every card's and header's formula. The words come
// from lib/profitLoss/rulesInfo.js, read off the live template.
const FILTERS = [
  { key: 'date', icon: Calendar },
  { key: 'account', icon: Users },
  { key: 'neft', icon: Landmark },
  { key: 'order', icon: Package },
  { key: 'rows', icon: Layers },
];
// Rules for one marketplace only — a group of their own in the left bar.
const MARKETPLACE_RULES = [
  { key: 'meesho', icon: Store },
  { key: 'flipkart', icon: Store },
  { key: 'myntra', icon: Store },
];
const num = (n) => Number(n || 0).toLocaleString('en-IN');

const TH = 'border-b border-divider bg-card px-3 py-2 text-left text-[12px] font-semibold text-foreground';
const TD = 'border-b border-divider px-3 py-2 align-top text-[13px] text-foreground';

function NavItem({ icon: Icon, label, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] ${active ? 'bg-footer font-semibold text-white' : 'text-foreground hover:bg-card-hover'}`}
    >
      {Icon && <Icon size={15} className="shrink-0" />}
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}

function Section({ title, note, children }) {
  return (
    <section className="mb-7">
      <h3 className="text-[15px] font-bold text-foreground">{title}</h3>
      {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function RuleList({ rules }) {
  return (
    <dl className="divide-y divide-divider rounded-lg border border-divider">
      {rules.map(([name, text]) => (
        <div key={name} className="grid gap-x-4 gap-y-0.5 px-3 py-2.5 text-[13px] sm:grid-cols-[230px_1fr]">
          <dt className="font-semibold text-foreground">{name}</dt>
          <dd className="text-foreground/85">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

const Warn = ({ children }) => (
  <p className="mt-1 flex items-start gap-1.5 text-[12px] text-neg"><TriangleAlert size={13} className="mt-0.5 shrink-0" />{children}</p>
);
const Code = ({ children }) => <code className="block whitespace-pre-wrap break-words rounded bg-card px-2 py-1 font-mono text-[12px] text-foreground">{children}</code>;
const Lines = ({ lines }) => [...new Set(lines)].map((l) => <p key={l} className="mt-1 text-[12px] text-muted">{l}</p>);

// What a header reads: its own formula, and for each marketplace its formula
// or its File › Sheet › Column.
function HeaderWorks({ rule }) {
  return (
    <div className="space-y-2.5">
      {rule.formula && <div><Code>{rule.formula}</Code><Lines lines={rule.lines} /></div>}
      {rule.fixed && <p className="text-[13px]">{rule.fixed}</p>}
      {rule.per.map((p, i) => (
        <div key={`${p.name}-${p.header}-${i}`}>
          <p className="text-[12px] font-semibold">{p.name}</p>
          {p.formula && <><Code>{p.formula}</Code><Lines lines={p.lines} /></>}
          {p.columns.map((c) => <p key={c} className="text-[13px]">{c}</p>)}
          {p.unmapped && <p className="text-[13px] text-muted">Not mapped — always blank.</p>}
          {p.problem && <Warn>{p.problem}</Warn>}
        </div>
      ))}
      {!rule.formula && !rule.fixed && !rule.per.length && <p className="text-[13px] text-muted">Not mapped — always blank.</p>}
    </div>
  );
}

// `check` = { [header id]: { total, card, same } }; `tab` null = just the rules.
function HeaderTable({ headers, config, marketplaces, tab = null, check = null }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-divider">
      <table className="w-full min-w-[720px] border-collapse">
        <thead>
          <tr>
            <th className={`${TH} w-[190px]`}>Header</th>
            <th className={TH}>How it is worked out</th>
            {tab && <th className={`${TH} w-[230px]`}>Total row</th>}
            {tab && check && <th className={`${TH} w-[170px]`}>Card and total now</th>}
          </tr>
        </thead>
        <tbody>
          {headers.map((h) => {
            const rule = headerRule(h, config, marketplaces);
            const total = tab ? totalRuleWords(tab, h) : null;
            const c = check?.[h.id];
            return (
              <tr key={h.id}>
                <td className={TD}>
                  <p className="font-semibold">{rule.name}</p>
                  {rule.description && <p className="mt-0.5 text-[12px] text-muted">{rule.description}</p>}
                </td>
                <td className={TD}><HeaderWorks rule={rule} /></td>
                {tab && <td className={TD}>{total.text}{total.warn && <Warn>{total.warn}</Warn>}</td>}
                {tab && check && (
                  <td className={`${TD} tabular-nums`}>
                    {c?.same == null ? <p>{c?.total || '—'}</p> : (
                      <>
                        <p>Card: {c.card || '—'}</p>
                        <p>Total: {c.total || '—'}</p>
                        {c.same
                          ? <p className="mt-1 flex items-center gap-1 text-[12px] text-pos"><CheckCircle2 size={13} /> Same</p>
                          : <Warn>Different — because of the hidden rows above.</Warn>}
                      </>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LiveCheck({ check, config, rangeText, orderBasis }) {
  const nameOf = (id) => (config.headers || []).find((h) => h.id === id)?.name || 'value';
  const label = {
    all: 'All your saved and uploaded rows',
    account: 'After the Account Names filter',
    date: `After the Date filter (${rangeText}, ${orderBasis ? 'Order' : 'Settlement'} Date Wise) — the Title Cards count these`,
    shown: 'Shown in the table — the Total row counts these',
  };
  const { dated } = check;
  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-divider">
        <table className="w-full min-w-[560px] border-collapse">
          <thead><tr><th className={TH}>Step</th><th className={`${TH} w-[110px] text-right`}>Rows</th><th className={`${TH} w-[110px] text-right`}>Orders</th></tr></thead>
          <tbody>
            {check.steps.map((s) => (
              <tr key={s.key} className={s.key === 'date' || s.key === 'shown' ? 'font-semibold' : ''}>
                <td className={TD}>{s.key === 'marketplace' ? `Only ${s.name} accounts (this tab’s own rule)` : label[s.key]}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(s.rows)}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(s.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {check.hidden.map((h) => (
        <p key={h.headerId} className="mt-2 text-[13px]">
          <b>{num(h.rows)} rows hidden</b> from the table: no {nameOf(h.headerId)}. They hold {num(h.orders)} orders.
        </p>
      ))}
      <p className="mt-2 text-[13px] text-muted">
        Date used: {num(dated.order)} rows by Order Date
        {dated.duration > 0 && `, ${num(dated.duration)} by Transaction Durations`}
        {dated.paid > 0 && `, ${num(dated.paid)} by paid date (they have no Order Date)`}
        {dated.none > 0 && `, ${num(dated.none)} with no date (always shown)`}.
      </p>
    </>
  );
}

function CardTable({ cards, values }) {
  const formulaOf = (v) => String(v?.formula || '').trim();
  return (
    <div className="overflow-x-auto rounded-lg border border-divider">
      <table className="w-full min-w-[560px] border-collapse">
        <thead><tr><th className={`${TH} w-[190px]`}>Card</th><th className={TH}>Big number</th><th className={TH}>Small number</th></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.id}>
              <td className={TD}><p className="font-semibold">{c.name}</p>{c.description && <p className="mt-0.5 text-[12px] text-muted">{c.description}</p>}</td>
              {['mainValue', 'subValue'].map((k) => (
                <td key={k} className={TD}>
                  {formulaOf(c[k]) ? <Code>{formulaOf(c[k])}</Code> : <span className="text-muted">None</span>}
                  {formulaOf(c[k]) && values[c.id] && <p className="mt-1 tabular-nums">{values[c.id][k === 'mainValue' ? 'main' : 'sub']?.display || '—'}</p>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RulesPage({
  config, marketplaces = [], strip = [], overviewIds, tabId, onSelectTab, columnIds = null,
  check = null, calculating = false, cards = [], cardValues = {}, rangeText = '', orderBasis = false,
}) {
  const [filterKey, setFilterKey] = useState('date'); // null = the tab picked
  const mps = marketplaceNames(marketplaces);
  const tab = strip.find((t) => t.id === tabId) || null;
  const filter = filterKey ? FILTER_RULES[filterKey] : null;
  // A marketplace's own tab: only that marketplace's rules.
  const tabMps = tab?.marketplaceId ? mps.filter((m) => m.id === tab.marketplaceId) : mps;
  const live = check?.tabId === tabId ? check : null;

  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  const isOverview = !!tab && overviewIds.has(tab.id);
  const headers = tab ? (columnIds || tab.headerIds || []).map((id) => byId.get(id)).filter(Boolean) : [];
  const filterHeaders = filter?.headers ? headersNamed(config, filter.headers) : [];
  const dateHeaders = filterKey === 'date' ? headersNamed(config, ['Order Date', 'Transaction Date', 'Transaction Durations']) : [];
  const shownCards = cards.map((id) => (config.titleCards || []).find((c) => c.id === id)).filter(Boolean);

  return (
    <div className="flex flex-1 flex-col gap-4 px-2 pb-16 sm:px-4 lg:flex-row lg:px-8">
      <nav aria-label="Rules" className="shrink-0 self-start rounded-lg border border-divider bg-background p-2 max-lg:w-full lg:sticky lg:top-0 lg:w-56">
        <p className="px-2.5 pb-1 pt-1 text-[12px] font-semibold text-muted">Filters</p>
        {FILTERS.map((f) => <NavItem key={f.key} icon={f.icon} label={FILTER_RULES[f.key].title} active={filterKey === f.key} onClick={() => setFilterKey(f.key)} />)}
        <p className="px-2.5 pb-1 pt-3 text-[12px] font-semibold text-muted">Marketplace rules</p>
        {MARKETPLACE_RULES.map((f) => <NavItem key={f.key} icon={f.icon} label={FILTER_RULES[f.key].title} active={filterKey === f.key} onClick={() => setFilterKey(f.key)} />)}
        <p className="px-2.5 pb-1 pt-3 text-[12px] font-semibold text-muted">Tabs</p>
        {strip.map((t) => (
          <NavItem
            key={t.id}
            icon={tabIconFor(t.icon, overviewIds.has(t.id) ? DEFAULT_OVERVIEW_ICON : DEFAULT_TAB_ICON)}
            label={t.name}
            active={!filterKey && t.id === tabId}
            onClick={() => { setFilterKey(null); onSelectTab(t.id); }}
          />
        ))}
      </nav>

      <div className="min-w-0 flex-1">
        {filter && (
          <>
            <h2 className="text-xl font-bold text-foreground">{filter.title}</h2>
            <p className="mb-4 mt-1 max-w-3xl text-[14px] text-foreground/85">{filter.intro}</p>
            <Section title="Rules"><RuleList rules={filter.rules} /></Section>
            {dateHeaders.length > 0 && <Section title="Which sheet columns the dates come from"><HeaderTable headers={dateHeaders} config={config} marketplaces={mps} /></Section>}
            {filterHeaders.length > 0 && <Section title="Headers and formulas"><HeaderTable headers={filterHeaders} config={config} marketplaces={mps} /></Section>}
            <Section title="Files in the code">{filter.where.map((w) => <p key={w} className="font-mono text-[12px] text-muted">{w}</p>)}</Section>
          </>
        )}

        {!filter && tab && (
          <>
            <h2 className="mb-4 text-xl font-bold text-foreground">{tab.name}</h2>
            <Section title="Rules of this tab"><RuleList rules={tabRules(tab, config, { overview: isOverview })} /></Section>
            <Section title="Your data now" note="With the filters picked at the top.">
              {live && !calculating
                ? <LiveCheck check={live} config={config} rangeText={rangeText} orderBasis={orderBasis} />
                : <p className="flex items-center gap-1.5 text-[13px] text-muted"><Info size={14} />{calculating ? 'Working it out…' : 'Upload a sheet to see your own numbers here.'}</p>}
            </Section>
            {shownCards.length > 0 && <Section title="Title Cards" note="Worked out from every row left after the Date filter."><CardTable cards={shownCards} values={live ? cardValues : {}} /></Section>}
            {headers.length > 0 && (
              <Section title="Table headers" note="Card = the same header on a Title Card. Total = the table’s Total row.">
                <HeaderTable headers={headers} config={config} marketplaces={tabMps} tab={tab} check={live && !calculating ? live.headers : null} />
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
