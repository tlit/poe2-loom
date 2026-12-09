// The Gear panel: what the character wears, slot by slot. Kept in board.gear, so every variant has its own.
// An item is { id, slot, name, note, planned }. "planned" marks a target piece not yet owned.
// Items and Flow nodes are linked by name: hovering an item lights the nodes that name it, and hovering a
// node (or a group ring) lights the items it names. The Flow view tells us what it is focusing on with
// 'flow-focus'; we ask it to focus with 'gear-hover', to select with 'flow-select', and to open an item's pinned
// pop-up (with its box to ask Counsel) with 'gear-open'.
import { state, on, emit, h, $, $$, uid, saveBoard } from './core.js';
import { codexIn, codexEntries, grantsOf, grantTargets } from './codex.js';

export const SLOTS = [
  { id: 'weapon', label: 'Weapon' }, { id: 'offhand', label: 'Off hand' },
  { id: 'weapon2', label: 'Weapon II' }, { id: 'offhand2', label: 'Off hand II' },
  { id: 'helmet', label: 'Helmet' }, { id: 'body', label: 'Body armour' },
  { id: 'gloves', label: 'Gloves' }, { id: 'boots', label: 'Boots' },
  { id: 'amulet', label: 'Amulet' }, { id: 'ring1', label: 'Left ring' }, { id: 'ring2', label: 'Right ring' },
  { id: 'belt', label: 'Belt' }, { id: 'flask1', label: 'Life flask' }, { id: 'flask2', label: 'Mana flask' },
  { id: 'charm', label: 'Charms', many: true }, { id: 'jewel', label: 'Jewels', many: true },
];
const SLOT = new Map(SLOTS.map((s) => [s.id, s]));

// Codex item class (the first line of its card) to a slot. Classes carry prefixes ("Vaal Gloves",
// "Ezomyte Talismans"), so match the end. Anything else (currency, mechanics) is not equipment.
const CLASS_SLOT = [
  [/body armours?$/i, 'body'], [/amulets?$/i, 'amulet'], [/\brings?$/i, 'ring'], [/belts?$/i, 'belt'],
  [/helmets?$/i, 'helmet'], [/gloves$/i, 'gloves'], [/boots$/i, 'boots'], [/charms?$/i, 'charm'],
  [/jewels?$/i, 'jewel'], [/life flasks?$/i, 'flask1'], [/mana flasks?$/i, 'flask2'],
  [/(shields?|foci|focus|quivers?|bucklers?)$/i, 'offhand'],
  [/(talismans?|quarterstaves|staves|staffs?|wands?|sceptres?|bows|crossbows?|spears?|maces?|swords?|axes?|daggers?|claws?|flails?|traps?)$/i, 'weapon'],
];
const gear = () => (state.board.gear ||= []);
const norm = (s) => String(s || '').trim().toLowerCase();

function codexEntry(name) {
  const n = norm(name);
  return n ? codexIn(name).find((e) => norm(e.name) === n) || null : null;
}
function guessSlot(name) {
  const e = codexEntry(name);
  const era = e && (e.eras.one || e.eras.pre);
  const cls = era?.lines?.find((l) => l.c === 'prop')?.t || '';
  let slot = CLASS_SLOT.find(([re]) => re.test(cls))?.[1] || null;
  if (slot === 'ring') slot = gear().some((g) => g.slot === 'ring1') ? 'ring2' : 'ring1';
  return slot;
}

// ---------- matching items and Flow nodes ----------
// A node names an item when its label contains the item's name (Ruby Charm in "Ruby Charm x3"), or the item's
// name contains a node label of four letters or more.
function names(node, item) {
  const n = norm(item.name), l = norm(node.label);
  return !!n && !!l && (l.includes(n) || (l.length >= 4 && n.includes(l)));
}
export const nodesForItem = (item) => (state.analysis?.nodes || []).filter((n) => n?.id && names(n, item));
export const itemsForNode = (node) => (state.board?.gear || []).filter((g) => names(node, g));

// ---------- rendering ----------
const panel = () => $('#gear-panel');
let focusIds = new Set();

function row(item, slot) {
  const e = item ? codexEntry(item.name) : null;
  const linked = item?.name ? nodesForItem(item) : [];
  const el = h('div', {
    class: `gear-row${item?.name ? '' : ' empty'}${item?.planned ? ' planned' : ''}${item?.name && !linked.length ? ' unlinked' : ''}`,
    dataset: { id: item?.id || '', slot: slot.id },
    onmouseenter: () => { if (linked.length) emit('gear-hover', linked.map((n) => n.id)); },
    onmouseleave: () => emit('gear-hover', null),
    // a click on a named item, anywhere but its fields and buttons, opens its pop-up as a card on the chart does
    onclick: (ev) => { if (item?.name && !ev.target.closest('input, .gear-plan, .gear-del')) emit('gear-open', { id: item.id, el }); },
  });
  const ensure = () => {
    if (item) item = gear().find((g) => g.id === item.id) || (gear().push(item), item);
    if (!item) { item = { id: uid(), slot: slot.id, name: '', note: '', planned: false }; gear().push(item); el.dataset.id = item.id; }
    return item;
  };
  const icon = h('button', {
    class: 'gear-icon', type: 'button', 'aria-label': item?.name ? `Open ${item.name}` : `${slot.label}, empty`,
    title: item?.name ? (linked.length ? 'Open its details and ask Counsel' : 'Not in the Flow chart yet. Open its details and ask Counsel') : '',
  }, e?.icon ? h('img', { src: e.icon, alt: '', draggable: false }) : h('span', { class: 'gear-glyph' }, slot.label[0]));
  const name = h('input', {
    class: 'gear-name', value: item?.name || '', placeholder: 'empty', 'aria-label': `${slot.label} item`, spellcheck: false, autocomplete: 'off',
    oninput: (ev) => { ensure().name = ev.target.value; saveBoard(); },
    onchange: () => { prune(); render(); },
    // an added row left empty goes away again when you click elsewhere
    onblur: () => { if (item && !item.name && slot.many) setTimeout(() => { if (!item.name && !el.contains(document.activeElement)) { prune(); render(); } }, 120); },
  });
  name.setAttribute('list', 'gear-names');
  const note = h('input', {
    class: 'gear-note', value: item?.note || '', placeholder: 'mods, rolls, why', 'aria-label': `${slot.label} notes`, spellcheck: false,
    oninput: (ev) => { ensure().note = ev.target.value; saveBoard(); },
  });
  const plan = h('button', {
    class: `gear-plan${item?.planned ? ' on' : ''}`, type: 'button', 'aria-pressed': item?.planned ? 'true' : 'false',
    title: item?.planned ? 'Planned: a target piece you do not have yet. Click to mark it worn.' : 'Worn. Click to mark it as planned.',
    onclick: () => { if (!item?.name) return; item.planned = !item.planned; saveBoard(); render(); },
  }, item?.planned ? 'Planned' : 'Worn');
  const del = slot.many && item ? h('button', { class: 'gear-del', type: 'button', title: 'Remove', 'aria-label': `Remove ${item.name || slot.label}`, onclick: () => { state.board.gear = gear().filter((g) => g !== item); saveBoard(); render(); } }, '×') : null;
  el.append(icon, h('div', { class: 'gear-body' }, h('div', { class: 'gear-slot' }, slot.label, item?.name ? plan : null, del), name, item?.name ? note : null, grantChips(item, linked)));
  return el;
}

// Skills the item's card grants, each lighting the item and the skill's nodes together in the Flow chart
function grantChips(item, linked) {
  const e = item?.name ? codexEntry(item.name) : null;
  const grants = e ? grantsOf(e) : [];
  if (!grants.length) return null;
  const nodes = state.analysis?.nodes || [];
  const back = () => emit('gear-hover', linked.length ? linked.map((n) => n.id) : null);
  return h('div', { class: 'gear-grants' }, ...grants.map((g) => {
    const targets = grantTargets(g, nodes, linked[0]);
    const ids = [...linked.map((n) => n.id), ...targets.map((t) => t.id)];
    return h('span', {
      class: `gear-grant${targets.length ? '' : ' unlinked'}`,
      title: `${item.name} grants ${g.skill}${g.level ? ` (level ${g.level})` : ''}${targets.length ? `; in the chart as ${targets.map((t) => t.label).join(', ')}` : '; not in the chart'}`,
      onmouseenter: () => { if (ids.length) emit('gear-hover', ids); },
      onmouseleave: back,
    }, g.entry?.icon ? h('img', { src: g.entry.icon, alt: '', draggable: false }) : null, h('span', { class: 'gear-grant-text' }, `grants ${g.skill}`,
      targets.length && !targets.some((t) => t.label.toLowerCase().includes(g.skill.toLowerCase())) ? h('em', {}, ` → ${targets.map((t) => t.label).join(', ')}`) : null));
  }));
}

// drop items whose name was cleared, so an emptied slot is simply empty again
function prune() {
  const before = gear().length;
  state.board.gear = gear().filter((g) => norm(g.name));
  if (state.board.gear.length !== before) saveBoard();
}

// Equipment the build already talks about but the list does not hold yet: Codex uniques and items named in
// any Flow node (not just gear nodes) or read off a gear screenshot on the board. Only things with a slot.
function suggestions() {
  const listed = new Set(gear().map((g) => norm(g.name)));
  const texts = [
    ...(state.analysis?.nodes || []).map((n) => n?.label || ''),
    ...(state.board?.cards || []).map((c) => (c.src && state.readings?.[c.src.split('/').pop()]) || null).filter((r) => r?.type === 'gear').map((r) => r.name || ''),
  ];
  const out = [], seen = new Set();
  for (const e of codexIn(texts.join(' | '))) {
    if (!(e.kind === 'unique' || e.kind === 'item') || seen.has(norm(e.name)) || listed.has(norm(e.name))) continue;
    seen.add(norm(e.name));
    const slot = guessSlot(e.name);
    if (slot) out.push({ name: e.name, slot });
  }
  return out;
}

function add(name, slot) {
  if (!SLOT.get(slot).many) state.board.gear = gear().filter((g) => g.slot !== slot);
  gear().push({ id: uid(), slot, name, note: '', planned: false });
}

// a suggestion shown faintly in the slot it would fill: one click makes it real
function ghostRow(sug, slot) {
  const e = codexEntry(sug.name);
  const linked = nodesForItem({ name: sug.name });
  return h('button', {
    class: 'gear-row ghost', type: 'button', dataset: { ghost: sug.name, slot: slot.id },
    title: `In the chart but not in your list. Click to add it to ${slot.label}.`,
    onclick: () => { add(sug.name, sug.slot); saveBoard(); render(); },
    onmouseenter: () => { if (linked.length) emit('gear-hover', linked.map((n) => n.id)); },
    onmouseleave: () => emit('gear-hover', null),
  },
    h('span', { class: 'gear-icon' }, e?.icon ? h('img', { src: e.icon, alt: '', draggable: false }) : h('span', { class: 'gear-glyph' }, slot.label[0])),
    h('span', { class: 'gear-body' }, h('span', { class: 'gear-slot' }, slot.label, h('span', { class: 'gear-ghost-tag' }, '+ add')), h('span', { class: 'gear-ghost-name' }, sug.name),
      ...(e ? grantsOf(e) : []).map((g) => h('span', { class: 'gear-ghost-grant' }, `grants ${g.skill}`))));
}

export function renderGear() {
  const p = panel();
  if (!p || !state.board) return;
  // do not rebuild under the player's cursor while they are typing
  if (p.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') {
    if (!p.dataset.stale) { p.dataset.stale = '1'; p.addEventListener('focusout', () => setTimeout(() => { if (!p.contains(document.activeElement)) { delete p.dataset.stale; renderGear(); } }, 0), { once: true }); }
    return;
  }
  const items = gear();
  const sug = suggestions();
  const extra = []; // suggestions whose slot is already taken
  const body = h('div', { class: 'gear-list' });
  for (const slot of SLOTS) {
    const mine = sug.filter((s) => s.slot === slot.id);
    if (slot.many) {
      const list = items.filter((g) => g.slot === slot.id);
      body.append(h('div', { class: 'gear-group' }, slot.label, h('button', { class: 'gear-add', type: 'button', title: `Add to ${slot.label}`, onclick: () => { gear().push({ id: uid(), slot: slot.id, name: '', note: '', planned: false }); render(); $(`.gear-row[data-id="${gear().at(-1).id}"] .gear-name`, p)?.focus(); } }, '+ Add')));
      list.forEach((g) => body.append(row(g, slot)));
      mine.forEach((s) => body.append(ghostRow(s, slot)));
    } else {
      const worn = items.find((g) => g.slot === slot.id);
      if (worn || !mine.length) body.append(row(worn || null, slot));
      else body.append(ghostRow(mine[0], slot));
      extra.push(...mine.slice(worn ? 0 : 1));
    }
  }
  const head = h('div', { class: 'gear-head' }, h('h3', {}, 'Gear'), h('span', { class: 'gear-count' }, `${items.filter((g) => g.name && !g.planned).length} worn · ${items.filter((g) => g.name && g.planned).length} planned`));
  const addAll = sug.length > extra.length ? h('button', {
    class: 'gear-add-all', type: 'button', title: 'Add every faint item to its slot',
    onclick: () => { sug.filter((s) => !extra.includes(s)).forEach((s) => add(s.name, s.slot)); saveBoard(); render(); },
  }, `Add ${sug.length - extra.length} from the chart`) : null;
  const extraEl = extra.length ? h('div', { class: 'gear-sug' }, h('div', { class: 'gear-sug-title' }, 'Also in the chart (slot taken)'),
    ...extra.map((s) => h('button', {
      class: 'gear-sug-item', type: 'button', title: `Replace what is in ${SLOT.get(s.slot).label}`,
      onclick: () => { add(s.name, s.slot); saveBoard(); render(); },
    }, h('b', {}, `+ ${s.name}`), h('span', {}, SLOT.get(s.slot).label)))) : null;
  // name suggestions while typing: uniques and items from the Codex
  const picks = h('datalist', { id: 'gear-names' }, ...codexEntries().filter((e) => e.kind === 'unique' || e.kind === 'item').map((e) => h('option', { value: e.name })));
  p.replaceChildren(head, addAll || '', body, extraEl || '', picks);
  paintFocus();
}
const render = renderGear;

function paintFocus() {
  $$('.gear-row', panel()).forEach((el) => {
    const item = el.dataset.ghost ? { name: el.dataset.ghost } : gear().find((g) => g.id === el.dataset.id);
    const lit = !!item?.name && nodesForItem(item).some((n) => focusIds.has(n.id));
    el.classList.toggle('lit', lit);
  });
}

export function initGear() {
  const btn = $('#flow-gear');
  const show = (on) => {
    panel().hidden = !on;
    btn.classList.toggle('on', on);
    btn.title = on ? 'Hide the Gear panel' : 'Show what the character wears';
    localStorage.setItem('loom.flow.gear', on ? 'on' : 'off');
    window.dispatchEvent(new Event('resize'));
  };
  btn.onclick = () => show(panel().hidden);
  show(localStorage.getItem('loom.flow.gear') ? localStorage.getItem('loom.flow.gear') !== 'off' : innerWidth > 640);
  on('board', renderGear);
  on('analysis', renderGear);
  on('codex-loaded', renderGear);
  on('flow-focus', (ids) => { focusIds = new Set(ids || []); paintFocus(); });
}
