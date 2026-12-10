import { LOOSE_END_RULE } from './prompts.mjs';
// Loose ends: the three kinds of open item an analysis carries, and Counsel's "resolve" round trip.
//   gotchas[]  an unconfirmed 1.0 change that would hurt the build
//   gaps[]     a missing piece in the build as planned
//   untapped[] a resource or mechanic the build has but does not spend (flask charges it never needs)
//   suggestions[] something Loom would add to an empty slot or socket; nothing is added until the player
//              presses Add (applySuggestion), and Not now sets it aside
// Asking Counsel to resolve one sends the item and the player's note; Counsel researches, answers, and ends its
// reply with a ```loom-change block proposing edits. Nothing changes until the player presses Apply.

export const KINDS = {
  gotcha: { list: 'gotchas', label: '1.0 gotcha' },
  gap: { list: 'gaps', label: 'gap' },
  untapped: { list: 'untapped', label: 'untapped resource' },
  suggestion: { list: 'suggestions', label: 'suggestion' },
};

// A status that means the item needs no more attention ("safe", "cleared: …", "resolved", "used", "accepted").
export const SETTLED = /^\s*(safe|clear(ed)?|fixed|resolved|fine|ok|not an issue|non-issue|used|spent|accepted|dropped|closed|added|declined)\b/i;
export const isSettled = (item) => SETTLED.test(String(item?.status || ''));

export function itemOf(analysis, kind, index) {
  const k = KINDS[kind];
  if (!k) throw new Error(`Unknown kind "${kind}".`);
  const item = analysis?.[k.list]?.[index];
  if (!item || typeof item !== 'object') throw new Error(`There is no ${k.label} number ${Number(index) + 1} in the current reading.`);
  return item;
}

// What the player sees in Counsel for the request.
export function resolveDisplay(kind, item, note) {
  return `Resolve the ${KINDS[kind].label} "${item.title}"${note ? `\n\n${note}` : ''}`;
}

// The full request: the item, the player's note, the method and the change protocol.
// paste: the agent cannot run Loom's tools or read files, so it gets the graph inline.
export function resolvePrompt({ kind, item, note, analysis, paste = false }) {
  const graph = (analysis?.nodes || []).map((n) => `- ${n.id}: ${n.label} [${n.type}, ${n.era || 'both'}]${n.summary ? ` ${n.summary}` : ''}`).join('\n');
  const goal = {
    gotcha: 'Settle it if the evidence exists now (patch notes, poe2db, developer statements), rank that evidence, and if it is still open, sharpen how to confirm it on day one and what to do if it goes wrong.',
    gap: 'Find what fills it: a skill, support, item, passive or play pattern, with numbers. If nothing does, say how the build lives with it.',
    suggestion: 'Check the suggestion holds up for this build, with numbers. If something else fills the slot better, propose that instead as a new suggestion (add.suggestions) and mark this one declined. Never add the pieces to the build yourself: suggestions are added only by the player.',
    untapped: 'Find ways to turn it into power: what spends, converts or benefits from it (uniques, supports, passives, charms, ascendancy nodes). Rank them by value for this build and cost to fit in. If nothing is worth it, say so and why.',
  }[kind];
  return `[Loom resolve request. Reply in Counsel's narrow side panel: short paragraphs and lists, no tables.]

The player asks you to research and resolve this ${KINDS[kind].label} from the build reading${paste ? '' : ' (the current analysis.json; see CLAUDE.md for the files)'}:

${JSON.stringify(item, null, 1)}
${note ? `\nThe player adds:\n"""${note}"""\nTake this as first-hand evidence or direction, and say where it changes your answer.\n` : ''}
${paste ? `The build's chart (node ids you may use in a change):\n${graph || '(no nodes yet)'}\n` : ''}
${goal}
${LOOSE_END_RULE} This applies to the item you propose and to any you add.
Keep the eras apart and say which one each fact belongs to. Never state a 1.0 fact from memory as confirmed: cite where it came from, and rank 1.0 evidence (released, confirmed by developers, leaked, rumour).
${paste ? '' : 'Do not edit the build files (analysis.json, board.json): the player decides whether your proposal is applied. The lookup tools are fine to run, and do snapshot into the Codex anything you mention that is not there yet.\n'}
End your reply with exactly one fenced block tagged loom-change holding the change you propose, as JSON. Loom shows it to the player with Apply and Not now buttons. Every field but "target" and "summary" is optional; leave out what does not change:
\`\`\`loom-change
{
  "target": { "kind": "${kind}", "title": ${JSON.stringify(String(item.title || ''))} },
  "outcome": "resolved|mitigated|confirmed|still-open",
  "summary": "one line: what you found and what changes",
  "item": { "status": "the item's new status", "...": "any other field of the item to set (why, workaround, detail, ideas)" },
  "remove": false,
  "nodes": { "add": [{ "id": "kebab-id", "label": "", "type": "", "era": "pre|one|both", "confidence": "solid|likely|speculative", "summary": "", "detail": [] }], "update": [{ "id": "existing id", "summary": "fields to set" }], "remove": ["node ids"] },
  "edges": { "add": [{ "from": "", "to": "", "kind": "enables|scales|triggers|converts|sustains|requires|conflicts", "label": "" }], "remove": [{ "from": "", "to": "" }] },
  "supports": [{ "node": "skill node id", "name": "support gem name, exactly as in game" }],
  "gear": [{ "slot": "weapon|offhand|helmet|body|gloves|boots|amulet|ring1|ring2|belt|flask1|flask2|charm|jewel", "name": "exact item name", "note": "", "planned": true }],
  "next": { "add": ["next steps"], "remove": ["exact text of steps that no longer apply"] },
  "add": { "gaps": [], "gotchas": [], "untapped": [], "suggestions": [] }
}
\`\`\`
Something new for an empty slot or socket goes in add.suggestions, in the same shape as the build's suggestions, for the player to add or not: do not put it straight into nodes, supports or gear.
Status words: use "resolved" (gaps), "safe", "cleared: …" or "changed: …" (gotchas), or "used" (untapped) when the item is settled; Loom then stops writing it on the chart. Use "still-open" with a sharper item when the evidence is not there yet. If the honest answer is that nothing should change, propose only the item's new status and why.`;
}

// Pull the ```loom-change block out of a reply. Returns { text (without the block), proposal | null, error }.
export function parseProposal(text) {
  const t = String(text || '');
  const m = t.match(/```\s*loom-change\s*\n([\s\S]*?)```/);
  if (!m) return { text: t, proposal: null };
  const rest = (t.slice(0, m.index) + t.slice(m.index + m[0].length)).replace(/\n{3,}/g, '\n\n').trim();
  try {
    const p = JSON.parse(m[1].trim());
    if (!p || typeof p !== 'object' || !p.target?.kind || !KINDS[p.target.kind]) return { text: rest, proposal: null, error: 'The proposed change names no loose end Loom knows.' };
    return { text: rest, proposal: p };
  } catch (e) { return { text: rest, proposal: null, error: `The proposed change was not valid JSON (${e.message}).` }; }
}

const arr = (v) => (Array.isArray(v) ? v : []);
const norm = (s) => String(s || '').trim().toLowerCase();

// Apply a proposal to copies of the analysis and board. Returns { analysis, board, lines } where lines say, in
// plain words, what changed (also used before applying, to show the player what Apply will do).
export function applyProposal(analysis, board, p, now = Date.now()) {
  const an = structuredClone(analysis || {});
  const bd = structuredClone(board || {});
  const lines = [];
  const k = KINDS[p.target.kind];
  const list = (an[k.list] = arr(an[k.list]));
  const at = list.findIndex((x) => norm(x?.title) === norm(p.target.title));
  const label = `${k.label} "${p.target.title}"`;
  if (at < 0) lines.push(`The ${label} is no longer in the reading: its own changes are skipped.`);
  else if (p.remove === true) { list.splice(at, 1); lines.push(`Remove the ${label}.`); }
  else {
    const it = list[at];
    const set = p.item && typeof p.item === 'object' ? p.item : {};
    for (const [f, v] of Object.entries(set)) {
      if (f === 'title' || f === '...' || v === undefined) continue;
      if (JSON.stringify(it[f]) === JSON.stringify(v)) continue;
      it[f] = v;
      lines.push(f === 'status' ? `Mark "${p.target.title}" as ${String(v)}.` : `Update "${p.target.title}": ${f}.`);
    }
    it.resolution = { outcome: p.outcome || '', summary: String(p.summary || ''), at: now };
  }

  an.nodes = arr(an.nodes);
  const ids = new Set(an.nodes.map((n) => n.id));
  for (const n of arr(p.nodes?.add)) {
    if (!n?.id || !n.label) continue;
    if (ids.has(n.id)) { lines.push(`Skip adding "${n.label}": a card with id ${n.id} exists.`); continue; }
    an.nodes.push({ era: 'both', confidence: 'likely', type: 'mechanic', ...n, id: String(n.id) }); ids.add(String(n.id));
    lines.push(`Add the card "${n.label}".`);
  }
  for (const u of arr(p.nodes?.update)) {
    const n = an.nodes.find((x) => x.id === u?.id);
    if (!n) continue;
    const { id, ...rest } = u;
    Object.assign(n, rest);
    lines.push(`Update the card "${n.label}": ${Object.keys(rest).join(', ')}.`);
  }
  for (const id of arr(p.nodes?.remove)) {
    const n = an.nodes.find((x) => x.id === id);
    if (!n) continue;
    an.nodes = an.nodes.filter((x) => x.id !== id); ids.delete(id);
    an.edges = arr(an.edges).filter((e) => e.from !== id && e.to !== id);
    for (const g of arr(an.groups)) if (Array.isArray(g.nodes)) g.nodes = g.nodes.filter((x) => x !== id);
    lines.push(`Remove the card "${n.label}" and its links.`);
  }
  an.edges = arr(an.edges);
  const nameOf = (id) => an.nodes.find((n) => n.id === id)?.label || id;
  for (const e of arr(p.edges?.remove)) {
    const before = an.edges.length;
    an.edges = an.edges.filter((x) => !(x.from === e?.from && x.to === e?.to));
    if (an.edges.length < before) lines.push(`Remove the link ${nameOf(e.from)} → ${nameOf(e.to)}.`);
  }
  for (const e of arr(p.edges?.add)) {
    if (!ids.has(e?.from) || !ids.has(e?.to)) continue;
    if (an.edges.some((x) => x.from === e.from && x.to === e.to && x.kind === e.kind)) continue;
    an.edges.push({ kind: 'enables', ...e });
    lines.push(`Link ${nameOf(e.from)} → ${nameOf(e.to)} (${e.kind || 'enables'}).`);
  }

  for (const sp of arr(p.supports)) {
    const n = an.nodes.find((x) => x.id === sp?.node);
    if (!n || !sp.name) continue;
    n.supports = arr(n.supports);
    if (n.supports.some((x) => norm(x) === norm(sp.name))) continue;
    n.supports.push(String(sp.name));
    lines.push(`Socket ${sp.name} in ${n.label}.`);
  }

  bd.gear = arr(bd.gear);
  const MANY = new Set(['charm', 'jewel']);
  for (const g of arr(p.gear)) {
    if (!g?.slot || !g.name) continue;
    const item = { slot: g.slot, name: String(g.name), note: String(g.note || ''), planned: g.planned !== false };
    const same = bd.gear.find((x) => x.slot === g.slot && (MANY.has(g.slot) ? norm(x.name) === norm(g.name) || !x.name : true));
    if (same) {
      const was = same.name;
      Object.assign(same, item);
      lines.push(was && norm(was) !== norm(item.name) ? `Gear: ${item.name} replaces ${was} (${g.slot}${item.planned ? ', planned' : ''}).` : `Gear: ${item.name} in ${g.slot}${item.planned ? ', planned' : ''}.`);
    } else {
      bd.gear.push({ id: Math.random().toString(36).slice(2, 10), ...item });
      lines.push(`Gear: add ${item.name} (${g.slot}${item.planned ? ', planned' : ''}).`);
    }
  }

  an.next = arr(an.next);
  for (const s of arr(p.next?.remove)) {
    const i = an.next.findIndex((x) => norm(x) === norm(s));
    if (i >= 0) { an.next.splice(i, 1); lines.push(`Drop the next step "${String(s).slice(0, 60)}${String(s).length > 60 ? '…' : ''}".`); }
  }
  for (const s of arr(p.next?.add)) {
    if (!s || an.next.some((x) => norm(x) === norm(s))) continue;
    an.next.unshift(String(s));
    lines.push(`New next step: "${String(s).slice(0, 70)}${String(s).length > 70 ? '…' : ''}".`);
  }

  for (const [kind, kk] of Object.entries(KINDS)) {
    for (const x of arr(p.add?.[kk.list])) {
      if (!x?.title) continue;
      an[kk.list] = arr(an[kk.list]);
      if (an[kk.list].some((y) => norm(y.title) === norm(x.title))) continue;
      an[kk.list].push(x);
      lines.push(`New ${KINDS[kind].label}: "${x.title}".`);
    }
  }
  return { analysis: an, board: bd, lines };
}

// Add a suggestion to the build: its pieces (cards, links, supports, gear) go in, and it is marked added.
// The same plain-words lines as a proposal say what it did (or, on copies, what it would do).
export function applySuggestion(analysis, board, index, now = Date.now()) {
  const x = arr(analysis?.suggestions)[index];
  if (!x || typeof x !== 'object') throw new Error('There is no such suggestion in the current reading.');
  const a = x.add && typeof x.add === 'object' ? x.add : {};
  const out = applyProposal(analysis, board, { target: { kind: 'suggestion', title: x.title }, item: { status: 'added' }, nodes: { add: arr(a.nodes?.add ?? a.nodes), update: arr(a.nodes?.update) }, edges: { add: arr(a.edges?.add ?? a.edges) }, supports: a.supports, gear: a.gear }, now);
  const it = out.analysis.suggestions[index];
  delete it.resolution;
  it.addedAt = now;
  out.lines = out.lines.filter((l) => !/^Mark "/.test(l));
  return out;
}

// A fresh Analyse reply against the reading it replaces. Suggestions belong to the player until they press Add or
// Not now, so: earlier suggestions the reply dropped come back; one the player already added or declined keeps that
// status; and anything an open or declined suggestion would add that the reply wrote straight into the build (a card,
// a socketed support) is taken out again, unless the reading it replaces already had it. Returns what it did.
export function guardSuggestions(old, next) {
  const lines = [];
  if (!next || !Array.isArray(next.nodes)) return lines;
  const key = (t) => String(t || '').trim().toLowerCase();
  const was = arr(old?.suggestions).filter((x) => x && typeof x === 'object');
  next.suggestions = arr(next.suggestions).filter((x) => x && typeof x === 'object');
  const have = new Map(next.suggestions.map((x) => [key(x.title), x]));
  // what a suggestion fills: a support in a skill, a card, a gear slot. A reworded one for the same place replaces an open one.
  const fills = (x) => { const a = x.add && typeof x.add === 'object' ? x.add : {}; return [...arr(a.supports).map((p) => `s:${p?.node}:${key(p?.name)}`), ...arr(a.nodes?.add ?? a.nodes).map((p) => `n:${p?.id}`), ...arr(a.gear).map((g) => `g:${g?.slot}`)]; };
  const fresh = new Set(next.suggestions.flatMap(fills));
  let kept = 0;
  for (const o of was) {
    const n = have.get(key(o.title));
    if (!n && !/^(added|declined)$/i.test(String(o.status || '')) && fills(o).some((f) => fresh.has(f))) continue;
    if (!n) { next.suggestions.push(o); have.set(key(o.title), o); kept++; continue; }
    if (/^(added|declined)$/i.test(String(o.status || ''))) for (const f of ['status', 'resolution', 'addedAt']) if (f in o) n[f] = o[f]; else delete n[f];
  }
  if (kept) lines.push(`Kept ${kept} earlier suggestion${kept === 1 ? '' : 's'} the reading left out.`);
  const oldNodes = arr(old?.nodes);
  const oldIds = new Set(oldNodes.map((n) => String(n.id)));
  const oldLabels = new Set(oldNodes.map((n) => key(n.label)));
  const oldSup = new Set(oldNodes.flatMap((n) => arr(n.supports).map((s) => `${n.id}\u0000${key(s)}`)));
  for (const s of next.suggestions) {
    if (/^added$/i.test(String(s.status || ''))) continue;
    const a = s.add && typeof s.add === 'object' ? s.add : {};
    for (const p of arr(a.supports)) {
      const node = next.nodes.find((n) => String(n.id) === String(p?.node));
      if (!node || !Array.isArray(node.supports) || oldSup.has(`${node.id}\u0000${key(p.name)}`)) continue;
      const before = node.supports.length;
      node.supports = node.supports.filter((x) => key(x) !== key(p.name));
      if (node.supports.length < before) lines.push(`Took ${p.name} back out of ${node.label || node.id}: it waits on "${s.title}".`);
      if (!node.supports.length) delete node.supports;
    }
    for (const p of arr(a.nodes?.add ?? a.nodes)) {
      if (!p || typeof p !== 'object') continue;
      const hit = next.nodes.find((n) => (String(n.id) === String(p.id) || (p.label && key(n.label) === key(p.label))) && !oldIds.has(String(n.id)) && !oldLabels.has(key(n.label)) && !arr(n.cards).length);
      if (!hit) continue;
      next.nodes = next.nodes.filter((n) => n !== hit);
      next.edges = arr(next.edges).filter((e) => String(e.from) !== String(hit.id) && String(e.to) !== String(hit.id));
      lines.push(`Took the ${hit.label || hit.id} card back out: it waits on "${s.title}".`);
    }
  }
  return lines;
}
