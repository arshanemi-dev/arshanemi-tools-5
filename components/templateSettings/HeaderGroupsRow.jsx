'use client';

import { useState } from 'react';
import { Check, ChevronDown, Lock, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import Popover from '@/components/dashboard/Popover';
import SearchChecklist from '@/components/dashboard/SearchChecklist';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { useToast } from '@/components/admin/Toast';
import { GENERAL_GROUP_ID, groupCounts, groupIdOf } from '@/lib/profitLoss/headerGroups';

const NAME_MAX = 80;
const KIND_ICON = { general: Lock };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ASSIGN_WIDTH = 896; // px — the Assign headers list in 4 columns (56rem)
const EDGE = 12; // px kept free between the panel and the edge of its area

// The part of the screen an element's dropdown can show in: the nearest
// box around it that cuts off what spills out sideways (the page's scroll
// area), within the window.
function roomAround(el) {
  let left = 0;
  let right = window.innerWidth;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowX !== 'visible') {
      const r = p.getBoundingClientRect();
      left = Math.max(left, r.left);
      right = Math.min(right, r.right);
      break;
    }
  }
  return { left, right };
}

// A multi-select chip — a tick box inside, on = its headers are in the table.
// `actions` (small icon buttons) sit inside the same box, hidden until the
// chip is hovered or has focus (a tap on touch screens).
export function Chip({ active, mixed = false, onClick, icon: Icon, children, count, actions = null }) {
  const look = `rounded-full border text-[12px] font-semibold transition-colors ${
    active ? 'border-action bg-action text-white' : 'border-divider-light bg-background text-foreground hover:bg-card-hover'
  }`;
  const inner = (
    <>
      <span className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ${active ? 'border-white bg-white text-action' : 'border-divider-light bg-background'}`}>
        {active && <Check size={10} strokeWidth={3} />}
        {!active && mixed && <span className="h-0.5 w-2 rounded bg-action" />}
      </span>
      {Icon && <Icon size={12} />}
      {children}
      <span className={`tabular-nums ${active ? 'text-white/80' : 'text-subtle'}`}>{count}</span>
    </>
  );
  if (!actions) {
    return (
      <button type="button" onClick={onClick} aria-pressed={mixed ? 'mixed' : active} className={`inline-flex items-center gap-1.5 px-3 py-1 ${look}`}>
        {inner}
      </button>
    );
  }
  return (
    <span className={`group inline-flex items-center ${look}`}>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={mixed ? 'mixed' : active}
        className="inline-flex items-center gap-1.5 rounded-full py-1 pl-3 pr-3 focus:outline-none group-hover:pr-1.5 group-focus-within:pr-1.5"
      >
        {inner}
      </button>
      <span className="hidden items-center gap-0.5 pr-1 group-hover:inline-flex group-focus-within:inline-flex">{actions}</span>
    </span>
  );
}

// A group name box (Add / Rename) — Enter or ✓ saves, Escape or × cancels.
// ✓ and × sit inside the box.
function NameBox({ initial = '', placeholder, onSave, onCancel }) {
  const [text, setText] = useState(initial);
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full border border-accent bg-background py-0.5 pl-3 pr-1">
      <input
        autoFocus
        value={text}
        maxLength={NAME_MAX}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') onSave(text); if (e.key === 'Escape') onCancel(); }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-36 bg-transparent py-0.5 text-[12px] text-foreground focus:outline-none"
      />
      <button type="button" onClick={() => onSave(text)} disabled={!text.trim()} title="Save" className="rounded-full p-1 text-action hover:bg-action-soft disabled:opacity-30"><Check size={13} /></button>
      <button type="button" onClick={onCancel} title="Cancel" className="rounded-full p-1 text-subtle hover:bg-card-hover hover:text-foreground"><X size={13} /></button>
    </span>
  );
}

// A group name problem, or '' — empty, too long, or already taken.
function nameProblemOf(groups, name, exceptId = null) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Give the group a name';
  if (clean.length > NAME_MAX) return `A group name can be at most ${NAME_MAX} characters`;
  if (groups.some((x) => x.id !== exceptId && x.name.toLowerCase() === clean.toLowerCase())) return `There is already a group called “${clean}”`;
  return '';
}

// "Categories" — one line above the Our Header table (HeaderSection): the
// header groups as multi-select chips (`selectedIds`, `onToggle(id)`,
// `onAll(on)`), all ticked by default — the table shows the ticked groups'
// headers, one "Our Headers (<group>)" column each — plus Add Group.
// Every header is in one group: the built-in General (locked) or one made
// here. Each of the admin's own groups has its own Edit (rename in place)
// and Delete (the group goes, its headers move back to General — no header
// is ever deleted). All and General can't be edited or deleted. Assign
// headers lives in the toolbar (GroupManageControls), which also has
// Rename / Delete. `g` = useHeaderGroups(); `headers` = the Our Headers.
export default function HeaderGroupsRow({ g, headers = [], selectedIds = [], onToggle, onAll }) {
  const { addToast } = useToast();
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState(null); // group being renamed in place
  const [deleteId, setDeleteId] = useState(null); // group awaiting the delete confirm
  const [busy, setBusy] = useState(false);

  const counts = groupCounts(g.headerGroups, headers);
  const selected = new Set(selectedIds);
  const allOn = g.groups.length > 0 && g.groups.every((x) => selected.has(x.id));
  const someOn = g.groups.some((x) => selected.has(x.id));
  const run = async (fn) => { setBusy(true); try { return await fn(); } finally { setBusy(false); } };
  const deleteTarget = g.groups.find((x) => x.id === deleteId && x.kind === 'custom') || null;
  const deleteCount = deleteTarget ? counts[deleteTarget.id] || 0 : 0;

  const add = async (name) => {
    const problem = nameProblemOf(g.groups, name);
    if (problem) { addToast(problem, 'error'); return; }
    if (await run(() => g.create(name.trim()))) setAdding(false);
  };
  const rename = async (id, name) => {
    const problem = nameProblemOf(g.groups, name, id);
    if (problem) { addToast(problem, 'error'); return; }
    if (await run(() => g.rename(id, name.trim()))) setEditId(null);
  };
  // Only the group goes — its headers move back to General (withGroupRemoved).
  const remove = async () => {
    if (deleteTarget) await run(() => g.remove(deleteTarget.id));
    setDeleteId(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 px-4">
      <span className="w-24 shrink-0 text-[12.5px] font-semibold text-foreground">Categories</span>
      <Chip active={allOn} mixed={!allOn && someOn} onClick={() => onAll(!allOn)} count={headers.length}>All</Chip>
      {g.groups.map((x) => {
        if (x.id === editId) {
          return <NameBox key={x.id} initial={x.name} placeholder="Group name" onSave={(name) => rename(x.id, name)} onCancel={() => setEditId(null)} />;
        }
        const on = selected.has(x.id);
        // Inside the chip, shown on hover — white on a ticked chip.
        const iconBtn = 'rounded-full p-1 disabled:opacity-40';
        const onLook = 'text-white/85 hover:bg-white/20 hover:text-white';
        const editLook = on ? onLook : 'text-subtle hover:bg-card-hover hover:text-foreground';
        const deleteLook = on ? onLook : 'text-subtle hover:bg-neg/10 hover:text-neg';
        return (
          <Chip
            key={x.id}
            active={on}
            onClick={() => onToggle(x.id)}
            icon={KIND_ICON[x.kind]}
            count={counts[x.id] || 0}
            actions={x.kind === 'custom' ? (
              <>
                <button
                  type="button"
                  onClick={() => { setAdding(false); setEditId(x.id); }}
                  disabled={busy}
                  title={`Rename category “${x.name}”`}
                  aria-label={`Rename category ${x.name}`}
                  className={`${iconBtn} ${editLook}`}
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteId(x.id)}
                  disabled={busy}
                  title={`Delete category “${x.name}” — its headers move back to General`}
                  aria-label={`Delete category ${x.name}`}
                  className={`${iconBtn} ${deleteLook}`}
                >
                  <Trash2 size={11} />
                </button>
              </>
            ) : null}
          >
            {x.name}
          </Chip>
        );
      })}
      {adding ? (
        <NameBox placeholder="Group name" onSave={add} onCancel={() => setAdding(false)} />
      ) : (
        <button type="button" onClick={() => { setEditId(null); setAdding(true); }} className="inline-flex items-center gap-1 rounded-full border border-dashed border-divider-light px-3 py-1 text-[12px] font-medium text-action hover:bg-action-soft">
          <Plus size={12} /> Add Group
        </button>
      )}
      {busy && <Loader2 size={13} className="animate-spin text-subtle" />}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete category “${deleteTarget?.name || ''}”?`}
        description={deleteCount
          ? `Only the category is removed. Its ${plural(deleteCount, 'header')} ${deleteCount === 1 ? 'is' : 'are'} not deleted — ${deleteCount === 1 ? 'it moves' : 'they move'} back to General.`
          : 'It has no headers. Only the category is removed.'}
        loading={busy}
        onConfirm={remove}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

// The toolbar's group controls (after Mapped): pick a group, then Assign
// headers (tick its members — ticking one moves it here out of its old
// group, unticking one sends it back to General), and Rename / Delete for
// the admin's own groups. Every change is part of the Global Settings draft
// — Save New Version keeps it.
export function GroupManageControls({ g, headers = [] }) {
  const { addToast } = useToast();
  const [manageId, setManageId] = useState(GENERAL_GROUP_ID);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  // The Assign headers panel: as wide as 4 columns, or the room there is,
  // shifted left when it would run past the right edge.
  const [place, setPlace] = useState({ left: 0, width: ASSIGN_WIDTH });
  const placeAssign = (e) => {
    const at = e.currentTarget.getBoundingClientRect();
    const room = roomAround(e.currentTarget);
    const width = Math.max(240, Math.min(ASSIGN_WIDTH, room.right - room.left - 2 * EDGE - 12));
    const outer = width + 12; // the panel's own padding and border
    const left = Math.max(Math.min(0, room.right - EDGE - (at.left + outer)), room.left + EDGE - at.left);
    setPlace({ left, width });
  };

  const counts = groupCounts(g.headerGroups, headers);
  const active = g.groups.find((x) => x.id === manageId) || g.groups[0] || null;
  const inGroup = (id) => headers.filter((h) => groupIdOf(g.headerGroups, h.id) === id);
  const run = async (fn) => { setBusy(true); try { return await fn(); } finally { setBusy(false); } };
  if (!active) return null;

  const rename = async (name) => {
    const problem = nameProblemOf(g.groups, name, active.id);
    if (problem) { addToast(problem, 'error'); return; }
    if (await run(() => g.rename(active.id, name.trim()))) setRenaming(false);
  };
  const remove = async () => {
    if (await run(() => g.remove(active.id))) setManageId(GENERAL_GROUP_ID);
    setDeleting(false);
  };

  // The tick list's Save: ticked ones move into the group, unticked members
  // back to General (in General itself an untick changes nothing).
  const isGeneral = active.id === GENERAL_GROUP_ID;
  const assign = async (values) => {
    const members = inGroup(active.id).map((h) => h.id);
    const keep = new Set(values);
    const before = new Set(members);
    const added = values.filter((id) => !before.has(id));
    const removed = isGeneral ? [] : members.filter((id) => !keep.has(id));
    const backName = g.groups.find((x) => x.id === GENERAL_GROUP_ID)?.name || 'General';
    if (!added.length && !removed.length) return;
    const ok = await run(async () => (await g.assign(added, active.id)) && (await g.assign(removed, GENERAL_GROUP_ID)));
    if (ok) {
      addToast([
        added.length && `${plural(added.length, 'header')} moved to “${active.name}”`,
        removed.length && `${plural(removed.length, 'header')} moved to “${backName}”`,
      ].filter(Boolean).join(' · ') + ' — Save New Version to keep it');
    }
  };

  return (
    <>
      {renaming ? (
        <NameBox initial={active.name} placeholder="Group name" onSave={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <select
          value={active.id}
          onChange={(e) => setManageId(e.target.value)}
          disabled={busy}
          aria-label="Group to assign headers to"
          title="The group Assign headers / Rename / Delete act on"
          className="rounded-full border border-divider-light bg-background px-2.5 py-1.5 text-[13px] font-medium text-foreground focus:border-accent focus:outline-none"
        >
          {g.groups.map((x) => <option key={x.id} value={x.id}>{x.name} ({counts[x.id] || 0})</option>)}
        </select>
      )}
      <Popover
        align="left"
        panelStyle={{ left: place.left }}
        trigger={(open) => (
          <span onClick={open ? undefined : placeAssign} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-action px-3 py-1.5 text-[13px] font-semibold text-action hover:bg-action-soft ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            Assign headers <ChevronDown size={12} className={open ? 'rotate-180' : ''} />
          </span>
        )}
      >
        {(close) => (
          <SearchChecklist
            columns={4}
            width={place.width}
            showAll
            label="headers"
            options={headers.map((h) => {
              const other = groupIdOf(g.headerGroups, h.id);
              return { value: h.id, label: h.name || 'Untitled', count: other === active.id ? null : g.groups.find((x) => x.id === other)?.name || null };
            })}
            initial={inGroup(active.id).map((h) => h.id)}
            onSubmit={assign}
            onClose={close}
            okLabel="Save"
            allowEmpty
            narrowOnSearch={false}
            placeholder="Search headers…"
            emptyText="No headers yet."
          />
        )}
      </Popover>
      {active.kind === 'custom' && !renaming && (
        <>
          <button type="button" onClick={() => setRenaming(true)} title={`Rename group “${active.name}”`} aria-label={`Rename group ${active.name}`} className="rounded-full border border-divider-light p-1.5 text-foreground hover:bg-card-hover"><Pencil size={13} /></button>
          <button type="button" onClick={() => setDeleting(true)} title={`Delete group “${active.name}”`} aria-label={`Delete group ${active.name}`} className="rounded-full border border-neg/40 p-1.5 text-neg hover:bg-neg/10"><Trash2 size={13} /></button>
        </>
      )}
      {busy && <Loader2 size={13} className="animate-spin text-subtle" />}

      <ConfirmDialog
        open={deleting}
        title={`Delete group “${active.name}”?`}
        description={!(counts[active.id] || 0) ? 'It has no headers.'
          : `Its ${plural(counts[active.id], 'header')} go${counts[active.id] === 1 ? 'es' : ''} back to General. Shown and hidden headers stay as they are.`}
        loading={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(false)}
      />
    </>
  );
}
