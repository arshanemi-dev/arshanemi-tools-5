'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, Check, Copy, Link2, Search, Sigma } from 'lucide-react';
import Modal from '@/components/admin/Modal';
import { DEMO_SUMMARY, FORMULA_GUIDE, MAPPING_GUIDE, templateFormulaReport } from '@/lib/profitLoss/formulaGuide';

// Template Settings › Header › "Headers Formula Info": how to write a
// formula (every part of the language, each with worked examples), how
// mapping works, and this template's own formula and mapped headers — each
// in plain words, with what may be wrong. The content and the checks live
// in lib/profitLoss/formulaGuide.js (its examples are tested against the
// real engine). `headers` = the draft's headers; `groupOf(id)` = a header's
// category (the "Contribution" check).

const TABS = [
  { id: 'formulas', label: 'How to write formulas', icon: Sigma },
  { id: 'mapping', label: 'How mapping works', icon: Link2 },
  { id: 'template', label: 'This template', icon: BookOpen },
];
const WARN = 'bg-amber-500/10 text-amber-700 dark:text-amber-300';

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 1200);
    }).catch(() => {});
  };
  return (
    <button type="button" onClick={copy} title="Copy" aria-label={`Copy ${text}`} className="shrink-0 rounded-md p-1 text-subtle hover:bg-card-hover hover:text-foreground">
      {done ? <Check size={13} className="text-action" /> : <Copy size={13} />}
    </button>
  );
}

const Mono = ({ children, className = '' }) => (
  <code className={`break-all rounded-md bg-surface px-1.5 py-0.5 font-mono text-[12px] text-foreground ${className}`}>{children}</code>
);

function Section({ id, index, title, text, points = [], children }) {
  return (
    <section id={id} className="scroll-mt-16 space-y-2 rounded-xl border border-divider p-4">
      <h3 className="text-[14px] font-semibold text-foreground">{index}. {title}</h3>
      {text && <p className="text-[12.5px] leading-relaxed text-muted">{text}</p>}
      {points.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-[12.5px] leading-relaxed text-muted">
          {points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      {children}
    </section>
  );
}

function FormulaExamples({ examples }) {
  return (
    <div className="divide-y divide-divider-light rounded-lg border border-divider-light">
      {examples.map((ex) => (
        <div key={ex.formula + (ex.wrong || '')} className="grid gap-1.5 px-3 py-2 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-center">
          <div className="min-w-0 space-y-1">
            {ex.wrong && (
              <div className="flex items-center gap-1.5">
                <span className="w-12 shrink-0 text-[10.5px] font-semibold uppercase text-neg">Wrong</span>
                <Mono className="line-through decoration-neg/60">{ex.wrong}</Mono>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              {ex.wrong && <span className="w-12 shrink-0 text-[10.5px] font-semibold uppercase text-action">Right</span>}
              <Mono>{ex.formula}</Mono>
              <CopyButton text={ex.formula} />
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-2 text-[12.5px]">
            <ArrowRight size={13} className="mt-0.5 shrink-0 text-subtle" />
            <span className="min-w-0">
              <span className="font-semibold text-foreground">{ex.show}</span>
              <span className="text-muted"> — {ex.say}</span>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function MappingExamples({ examples }) {
  return (
    <div className="divide-y divide-divider-light rounded-lg border border-divider-light">
      {examples.map((ex) => (
        <div key={ex.what} className="grid gap-1.5 px-3 py-2 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-center">
          <span className="min-w-0 text-[12.5px] font-medium text-foreground">{ex.what}</span>
          <span className="flex min-w-0 items-start gap-2 text-[12.5px] text-muted">
            <ArrowRight size={13} className="mt-0.5 shrink-0 text-subtle" />
            {ex.result}
          </span>
        </div>
      ))}
    </div>
  );
}

function JumpChips({ sections, prefix }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {sections.map((s, i) => (
        <button
          key={s.id}
          type="button"
          onClick={() => document.getElementById(`${prefix}-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="rounded-full border border-divider-light px-2.5 py-1 text-[11.5px] text-muted hover:bg-card-hover hover:text-foreground"
        >
          {i + 1}. {s.title.split(' — ')[0]}
        </button>
      ))}
    </div>
  );
}

function Warnings({ items }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1">
      {items.map((w) => (
        <li key={w} className={`flex items-start gap-1.5 rounded-md px-2 py-1 text-[12px] leading-relaxed ${WARN}`}>
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>{w}</span>
        </li>
      ))}
    </ul>
  );
}

const typeLabel = (h) => `${h.type}${h.format && h.type !== 'text' && h.type !== 'date' ? ` · ${h.format}` : ''}`;

function TemplateTab({ headers, groupOf }) {
  const [query, setQuery] = useState('');
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const report = useMemo(() => templateFormulaReport(headers, { groupOf, query }), [headers, groupOf, query]);
  const formulas = onlyWarnings ? report.formulas.filter((f) => f.warnings.length) : report.formulas;
  const mapped = onlyWarnings ? report.mapped.filter((m) => m.warnings.length) : report.mapped;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[14rem] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a header name or formula…"
            className="w-full rounded-lg border border-divider bg-background py-1.5 pl-8 pr-3 text-[13px] text-foreground focus:border-accent focus:outline-none"
          />
        </label>
        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
          <input type="checkbox" checked={onlyWarnings} onChange={(e) => setOnlyWarnings(e.target.checked)} className="accent-[var(--color-action)]" />
          Only ones to check
        </label>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${report.warningCount ? WARN : 'bg-action-soft text-action'}`}>
          {report.warningCount ? `${report.warningCount} thing${report.warningCount === 1 ? '' : 's'} to check` : 'Nothing to check'}
        </span>
      </div>

      <Section id="tpl-formulas" index={1} title={`Formula headers (${formulas.length})`} text="Every header worked out by a formula, in plain words.">
        {!formulas.length && <p className="text-[12.5px] text-subtle">None{query || onlyWarnings ? ' match' : ''}.</p>}
        <div className="space-y-2">
          {formulas.map(({ header: h, lines, warnings }) => (
            <div key={h.id} className="space-y-1.5 rounded-lg border border-divider-light p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-foreground">{h.name}</span>
                <span className="rounded-full border border-divider-light px-2 py-0.5 text-[10.5px] text-subtle">{typeLabel(h)}</span>
              </div>
              <div className="flex items-center gap-1.5"><Mono>{h.formula}</Mono><CopyButton text={h.formula} /></div>
              {lines.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-[12px] leading-relaxed text-muted">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
              )}
              <Warnings items={warnings} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="tpl-mapped" index={2} title={`Mapped headers (${mapped.length})`} text="Every header that takes its value from other Our Headers, with its sub headers in the order a row tries them.">
        {!mapped.length && <p className="text-[12.5px] text-subtle">None{query || onlyWarnings ? ' match' : ''}.</p>}
        <div className="space-y-2">
          {mapped.map(({ header: h, subs, shows, notes, warnings }) => (
            <div key={h.id} className="space-y-1.5 rounded-lg border border-divider-light p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-foreground">{h.name}</span>
                <span className="rounded-full border border-divider-light px-2 py-0.5 text-[10.5px] text-subtle">{typeLabel(h)}</span>
              </div>
              <ol className="space-y-1 text-[12px]">
                {subs.map(({ id, header: s }, i) => (
                  <li key={id} className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="w-5 shrink-0 text-right text-subtle">{i + 1}.</span>
                    {s ? (
                      <>
                        <span className="font-medium text-foreground">{s.name}</span>
                        <span className="text-[10.5px] text-subtle">{s.type}</span>
                        {s.type === 'formula' && s.formula && <Mono className="text-[11.5px]">{s.formula}</Mono>}
                      </>
                    ) : <span className="text-neg">(deleted header)</span>}
                  </li>
                ))}
              </ol>
              <p className="text-[12px] leading-relaxed text-muted">{shows}</p>
              {notes.map((n) => <p key={n} className="break-all text-[11.5px] italic leading-relaxed text-subtle">{n}</p>)}
              <Warnings items={warnings} />
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

export default function HeaderFormulaInfoModal({ open, onClose, headers = [], groupOf }) {
  const [tab, setTab] = useState('formulas');
  return (
    <Modal open={open} onClose={onClose} title="Headers Formula Info" maxWidth="max-w-5xl">
      <div className="sticky -top-5 z-10 -mx-6 -mt-5 flex flex-wrap gap-1.5 border-b border-divider bg-card px-6 py-3">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium ${tab === id ? 'bg-action text-white' : 'border border-divider-light text-foreground hover:bg-card-hover'}`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === 'formulas' && (
        <div className="space-y-4">
          <p className="text-[12.5px] leading-relaxed text-muted">
            A Formula header works its value out from other headers. Every example below was worked out with these sample values — the answer after the arrow is what the dashboard shows. Copy any formula with the copy button.
          </p>
          <div className="rounded-lg bg-surface px-3 py-2 text-[11.5px] leading-relaxed text-muted">
            <span className="font-semibold text-foreground">Sample values</span>
            {DEMO_SUMMARY.map((line) => <span key={line} className="block">{line}</span>)}
          </div>
          <JumpChips sections={FORMULA_GUIDE} prefix="fg" />
          {FORMULA_GUIDE.map((s, i) => (
            <Section key={s.id} id={`fg-${s.id}`} index={i + 1} title={s.title} text={s.text} points={s.points}>
              <FormulaExamples examples={s.examples} />
            </Section>
          ))}
        </div>
      )}

      {tab === 'mapping' && (
        <div className="space-y-4">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Mapping tells a header where its value comes from: a marketplace sheet&rsquo;s column, or other Our Headers. Formulas then work with the header — they never need to know which sheet it came from.
          </p>
          <JumpChips sections={MAPPING_GUIDE} prefix="mg" />
          {MAPPING_GUIDE.map((s, i) => (
            <Section key={s.id} id={`mg-${s.id}`} index={i + 1} title={s.title} text={s.text} points={s.points}>
              <MappingExamples examples={s.examples} />
            </Section>
          ))}
        </div>
      )}

      {tab === 'template' && <TemplateTab headers={headers} groupOf={groupOf} />}
    </Modal>
  );
}
