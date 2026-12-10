// Prompts for the Analyse button and the Counsel chat: run by Claude Code or Codex headless, or copied
// into any chat site in copy-and-paste mode (agent 'paste').
// Edit freely: the server reads this module at start, so restart after changing it.
import path from 'node:path';

export const NODE_TYPES = ['skill', 'support', 'gear', 'passive', 'ascendancy', 'mechanic', 'resource', 'defence', 'payoff', 'gap'];
export const EDGE_KINDS = ['enables', 'scales', 'triggers', 'converts', 'sustains', 'requires', 'conflicts'];

const ZONE = { pre: 'TODAY (pre-1.0)', one: '1.0' };

export function describeBoard(board, readings, imagesDir, attached = false) {
  const lines = [];
  for (const zone of ['pre', 'one']) {
    const cards = board.cards.filter((c) => c.zone === zone);
    lines.push(`\n## Cards tagged ${ZONE[zone]}: ${cards.length}`);
    for (const c of cards) {
      const bits = [`card ${c.id}`];
      if (c.kind && c.kind !== 'auto') bits.push(`kind: ${c.kind}`);
      if (zone === 'one') bits.push(`provenance: ${c.source || 'confirmed'}`);
      if (c.label) bits.push(`label: "${c.label}"`);
      if (c.type === 'note') {
        bits.push(`note: """${(c.text || '').trim()}"""`);
      } else {
        const file = path.basename(c.src || '');
        bits.push(attached ? `image: attached (${file})` : `image: ${path.join(imagesDir, file)}`);
        const r = readings[file];
        if (r) bits.push(`cached reading: ${JSON.stringify(r)}`);
      }
      lines.push(`- ${bits.join(' | ')}`);
    }
  }
  // the Gear panel: what the character wears (or plans to), slot by slot
  const gear = (board.gear || []).filter((g) => g?.name?.trim());
  if (gear.length) {
    lines.push(`\n## Gear the player lists (${gear.length} item(s)). Name gear nodes with these exact item names so the Gear panel links to them.`);
    for (const g of gear) lines.push(`- ${g.slot}: ${g.name.trim()}${g.planned ? ' (planned, not owned yet)' : ''}${g.note?.trim() ? ` | ${g.note.trim()}` : ''}`);
  }
  return lines.join('\n');
}


// Lessons from the Guild (data/guild/lessons.json, written by tools/guild.mjs after every round): build-checking
// rules the Guild's critics proved on their own builds. Loom applies them to the player's build too. Only lessons
// for everyone (scope all or streamer) come through; newcomer and per-persona ones stay in the Guild. The recent
// rounds' player takeaways (store.takeaways: ideas aimed at the player's own builds) come through as well.
export function guildLessons(store, { compact = false } = {}) {
  const list = (store?.lessons || []).filter((l) => l?.text && (!l.scope || l.scope === 'all' || l.scope === 'streamer'))
    .sort((a, b) => (b.weight || 1) - (a.weight || 1));
  const ideas = (store?.takeaways || []).filter((t) => t?.text);
  if (!list.length && !ideas.length) return '';
  const lines = list.map((l) => `- ${l.text}`).join('\n'), tips = ideas.map((t) => `- (round ${t.round}) ${t.text}`).join('\n');
  if (compact) return [
    list.length ? `[Guild lessons, checks proved on other builds; apply them to this build where they fit, and say when one finds a problem:\n${lines}]` : '',
    ideas.length ? `[Guild ideas for the player's own builds, newest first; each names the build it is for. Raise one when it fits the build under discussion, as a Guild suggestion, speculative until tested:\n${tips}]` : '',
  ].filter(Boolean).join('\n');
  return [
    list.length ? `# Lessons from Loom's Guild\nPersona agents built and critiqued 1.0 builds, and these checks came out of their feedback (heavier first). Apply each one to this build. Where the build breaks one, put it in "gaps" with a short title and the nodes it is about.\n${lines}` : '',
    ideas.length ? `# Ideas the Guild flagged for the player's builds\nNewest first. Each names the build it is for: weigh those meant for this build or for any build, and skip the rest. Where one holds up against the board and the evidence, put it in "next" or "untapped", say it came from the Guild, and mark it speculative until tested. Where the board already does it or rules it out, leave it out.\n${tips}` : '',
  ].filter(Boolean).join('\n\n');
}

const TOOLS = 'node tools/poe2db.mjs status  says which game version is live. node tools/poe2db.mjs page "Exact Name"  gives a skill, support or unique\'s current stats, stamped with its era. node tools/poe2db.mjs v1 --grep "topic"  searches what is known about 1.0. For each main skill and unique on a card tagged TODAY, also run  node tools/poe2db.mjs snap "Name"  so its pre-1.0 stats are kept for a later diff and it joins the Codex (the page then links every mention of that exact name to poe2db with a hover card, so write names exactly as in game and add no links of your own). node tools/poeninja.mjs meta  shows which ascendancies are popular (it prints the league and era).';
// The player's standing rule (2026-12-10): nothing on the board is owned. Gear, gem levels, item mods and supports
// are plans to be designed, and an empty slot is an invitation, never a question for the player.
export const PLAN_RULE = 'Rules for gear and levels: the player owns none of this yet. Every item, item modifier, gem level, quality and support is to be decided (TBD), and the build is a plan, not an inventory. Price it at what a sensible endgame version would use, name the item class and mods you would aim for, but do not fill an empty slot or socket yourself: leave it empty on the chart and put your best pick in "suggestions", for the player to add or not. Never ask the player what they are using or to paste their sockets, gear or levels; never list something they have not shown as a gap for that reason alone. This overrides the rule to keep earlier entries: drop any earlier gap, question or next step that asks the player for sockets, gear, levels or mods, and answer it with a suggestion instead.';
export const UNCHANGED_RULE = `Rule for 1.0 facts (the player's standing rule): the 1.0 patch notes are released. Anything they do not mention is unchanged in 1.0: take today's poe2db numbers for it as the 1.0 numbers, at the "released" rank, with no hedging. If the notes do not say The Hollow Mask changed, it has not. Only what the notes name as changed (or new or removed) is a 1.0 change. Never make a gotcha, gap or open test out of a mechanic merely because it might have changed: a gotcha needs a line in the notes, or a real ambiguity in how a changed line reads. Drop any earlier gotcha that rests only on "may have changed" and mark it safe.`;
export const LOOSE_END_RULE = 'Rules for wording gaps, gotchas and untapped entries: brief and specific, never vague. The title states the problem itself, not the topic: "Cast on Charm Use casts nothing", not "Cast on Charm Use spell"; "Ward runs dry on bosses", not "Ward". The detail is two or three short sentences: what exactly is wrong or wasted, with a number, then the fix, named (when it adds something, also make it a suggestion), or the one test that settles it. No hedging filler, no restating the title, no background the player already knows.';
const TREE_TOOL ='Ground them in real data: run  node tools/tree-search.mjs "keyword" "another"  (add --era one for a 1.0 tree, --list to see what is imported) and quote real notables and keystones in "nodes". If no tree is imported for an era, give keywords from the cards and mark them unverified.';
const STEPS = {
  claude: { images: 'Open every image card with the Read tool. Transcribe what matters: exact name, tags, key numbers, mod lines.', lookups: `Check facts against data, sparingly. ${TOOLS}`, tree: TREE_TOOL },
  codex: { images: 'The board\'s screenshots are attached to this message (unread ones first); each card below also gives its file path, so open any that were not attached. Transcribe what matters: exact name, tags, key numbers, mod lines.', lookups: `Check facts against data, sparingly, by running these commands in the shell. ${TOOLS}`, tree: TREE_TOOL },
  paste: { images: 'The player has attached the board\'s screenshots to this message; each card below names its file. If one is missing, say so in "questions". Transcribe what matters: exact name, tags, key numbers, mod lines.', lookups: 'You cannot run Loom\'s lookup tools. Use the poe2db reference cards near the end of this prompt (each is stamped with its era and game version), and web search if you have it. Write skill, support and unique names exactly as in game: Loom links them to poe2db itself.', tree: 'You cannot search the imported passive tree, so give the stat wording to search for and any notable names you are confident of, and set "verified": false on every keyword.' },
};

export function analysisPrompt({ board, readings, imagesDir, treeSummaries, chatTail, agent = 'claude', reference = [], lessons = null }) {
  const guild = guildLessons(lessons);
  const paste = agent === 'paste';
  const step = STEPS[agent] || STEPS.claude;
  return `You are the build analyst inside Loom, a Path of Exile 2 build-stitching board${paste ? '' : ` (${agent === 'codex' ? 'AGENTS.md' : 'CLAUDE.md'} in this folder has the house rules)`}.

TASK: work out how everything on the board fits together, then reply with ONE JSON object matching the schema below. ${paste ? 'Reply with that JSON object inside a single ```json code block and nothing else, so it can be copied in one go.' : 'Your final message must be that JSON object and nothing else: no prose before or after, no code fence.'}

# The board: "${board.name || 'Untitled build'}"
The board is the player's Scrapbook: screenshots and notes on one surface, each tagged with its era.
Cards tagged TODAY are the game as it stands right now, before 1.0: skills, supports, gear and passives the player has been looking at, not things they own.
Cards tagged 1.0 are information about the 1.0 release. Each also carries a provenance tag: released, confirmed, leaked or rumour.
${describeBoard(board, readings, imagesDir, paste)}

# Passive tree allocations
${treeSummaries.length ? JSON.stringify(treeSummaries, null, 1) : 'None allocated in the tree view.'}

# What the player has said recently in chat
${chatTail || '(nothing yet)'}

# Method
1. ${step.images} A card with a cached reading may be skipped unless the reading looks thin or wrong. Transcribe what matters: exact name, tags, key numbers, mod lines.
2. Find the engine: which skill deals the damage, what feeds it (supports, gear mods, passives, ascendancy), what triggers or converts what, how resources and defences are sustained.
3. Lay TODAY against 1.0: what carries over, what changes, what breaks, what new option opens up. A node is era "pre" if it only exists or works today, "one" if it comes from 1.0 information, "both" if it holds in each.
4. ${step.lookups}
5. Be honest. The cards and notes are ground truth. poe2db page stats belong to whichever version is live, so before launch they are pre-1.0, and 1.0 entries there are developer statements, not shipped numbers. Your own memory of Path of Exile 2 may predate 1.0, so never assert a 1.0 fact that is not on the board or checked${paste ? ' against the reference below or a web search, if you can search' : ' with these tools or a web search'}. Look things up at most a handful of times, and only where the answer decides something. Use confidence "speculative" for anything inferred, and put open issues in "gaps" or "questions" instead of guessing.
6. Name the passive-tree keywords to aim for: the stat wording and node names the player should search for and path towards (for example "Shock", "Spell Damage", "Energy Shield Recharge"). ${step.tree}
7. If the board is thin, still return a valid object: say what is missing in "gaps" and "questions".
${guild ? `
${guild}
` : ''}
${reference.length ? `# Reference: poe2db cards for things on this board (era and version on each)\n${reference.join('\n\n')}\n\n` : ''}# Output schema
{
  "title": "short name for the build as you understand it",
  "verdict": "2-4 sentences: does it hang together, where is the power, what is the biggest risk",
  "readings": [{ "card": "<card id>", "name": "what the image shows", "type": "skill|support|gear|passive|mechanic|other", "text": "compact transcription of the lines that matter" }],
  "nodes": [{
    "id": "kebab-case-id",
    "label": "Short Name",
    "type": "${NODE_TYPES.join('|')}",
    "era": "pre|one|both",
    "confidence": "solid|likely|speculative",
    "summary": "one line, under 90 characters",
    "detail": ["tooltip-style lines: numbers, mods, why it matters"],
    "supports": ["for a skill node: the exact in-game names of the support gems socketed in it, in socket order"],
    "cards": ["<card ids this node is drawn from>"]
  }],
  "edges": [{ "from": "node id", "to": "node id", "kind": "${EDGE_KINDS.join('|')}", "label": "at most five words" }],
  "groups": [{ "id": "kebab-case-id", "label": "the concept or mechanic, two to four words", "note": "one line: what ties these nodes together", "nodes": ["node ids"] }],
  "keywords": [{ "keyword": "exact wording to search the passive tree for", "why": "what it does for this build", "priority": "core|strong|nice", "era": "pre|one|both", "nodes": ["real notable or keystone names from tree-search, best first"], "verified": true }],
  "avoid": [{ "keyword": "wording that looks tempting but is wasted or harmful here", "why": "" }],
  "gaps": [{ "title": "the problem itself, at most six words", "detail": "what is wrong, with a number, then the fix or the test", "severity": "high|medium|low", "status": "open|resolved", "nodes": ["ids of the nodes it is about"] }],
  "untapped": [{ "title": "the unspent resource or mechanic, at most six words", "detail": "what the build makes or has access to, and why it goes unused", "value": "high|medium|low", "status": "open|used|accepted", "ideas": ["ways to spend or convert it, each marked speculative unless checked"], "nodes": ["ids of the nodes that produce or make it redundant"] }],
  "suggestions": [{ "title": "what to add and where, at most eight words: \"Living Bomb in Cast on Charm Use\"", "detail": "two short sentences: why, with a number, and what it beats", "value": "high|medium|low", "status": "open|added|declined", "nodes": ["ids of the existing nodes it attaches to"], "add": { "nodes": [{ "id": "kebab-case-id", "label": "", "type": "", "era": "pre|one|both", "confidence": "solid|likely|speculative", "summary": "", "detail": [] }], "edges": [{ "from": "node id", "to": "node id", "kind": "", "label": "" }], "supports": [{ "node": "skill node id", "name": "support gem name" }], "gear": [{ "slot": "gear slot", "name": "exact item name", "note": "mods to aim for" }] } }],
  "changes": [{ "title": "what 1.0 changes", "detail": "", "impact": "buff|nerf|rework|new|removed|unknown", "confidence": "solid|likely|speculative" }],
  "gotchas": [{ "title": "an unconfirmed 1.0 change that would break the build", "severity": "wreck|dent|rough", "status": "unfilled|safe|broken|changed", "why": "why it is still unconfirmed", "confirm": "command or source that will settle it", "workaround": "what to do if it goes wrong", "knockOn": "what else in the setup changes if the workaround is used", "nodes": ["ids of the nodes it is about"] }],
  "gotchasNote": "one line on when the list was last checked",
  "next": ["concrete next steps for the player, most valuable first"],
  "questions": ["things you need the player to paste or answer"]
}

Rules for conditions: a node that only works on some damage, hits or sources (Sundered Armour scales Physical Hits only; Ruby Charm needs Fire damage from a Hit) gets an edge from or to every node that meets its condition, and a "conflicts" edge to the big ones that do not. Check each source's damage type on its card; if a card does not say, leave the link out and say so in the node's detail.
Rules for "untapped": look for what the build generates or has access to but never spends: charges it fills and never uses (flask charges when Remnants and charms already cover recovery; Power, Frenzy or Endurance Charges), a resource that overflows (Spirit, Mana, Ward), a defence layer the build ignores, an ailment or debuff it applies but does not exploit, a slot or socket that does nothing. Name what makes it redundant in "nodes", and give concrete ideas to cash it in. Leave it empty when nothing is wasted. "value" is how much the build would gain.
Rules for "suggestions": Loom suggests, the player adds. Every empty slot or socket the plan needs (a trigger with no spell, a skill with open support sockets, an empty gear slot) gets one suggestion with your best pick; the chart and the Gear panel stay as the board shows until the player presses Add, which puts the "add" pieces in. Additions only: a change or removal goes in "next", not here. One suggestion per slot (a skill's supports together). Keep earlier suggestions with their status: "added" ones are now part of the build, so their pieces belong in nodes, edges and supports as usual; never offer a "declined" one again unchanged. While a suggestion is open or declined, its pieces stay out of nodes, supports and gear, even when you are sure of the pick: Loom takes them back out.
Rules for status: keep earlier gaps and untapped entries from the previous analysis, with their "status" and any "resolution" field, unless the board shows they no longer apply. A settled status ("resolved", "used", "accepted") keeps the item listed but off the chart.
Rules for "supports": give every skill node its supports, names exactly as in game. Where a card shows the sockets, use them. Where none does, the sockets are open: leave them out of "supports" and put your picks, from the cached gem pages and the patch notes, in one suggestion for that skill. Supports added earlier from a suggestion, or chosen by the player in Counsel, stay. Never make a gap or a question out of supports the board does not show. Loom draws each as a gem icon under the skill with its hover card, so snapshot any that are not in the Codex.
${PLAN_RULE}
${UNCHANGED_RULE}
Rules for notes: every gap, gotcha and untapped entry names in "nodes" what it is about. Loom writes them on the chart as short notes with arrows to those nodes, so keep titles short.
${LOOSE_END_RULE}
Rules for "gotchas": keep any existing entries from the previous analysis unless data has settled them; then set "status" and say what the data showed in "why". Only wreck-level items need to be exhaustive.
Rules for the graph: 6 to 28 nodes. Edges point the way power flows (source to what it feeds), ending in one or more "payoff" nodes (damage, clear, survival). Use "conflicts" for anti-synergies. A "gap" node marks a missing piece inside the flow. Every node except a gap should connect to something. "groups" ring the nodes that serve one concept or mechanic together (the ignite loop, the Ward economy, the charm sustain): 2 to 6 groups of 2 to 7 nodes, each node in at most one group, grouped by what they do together rather than by node type. Leave payoffs and anything that belongs to no single idea outside. "readings" must include one entry per image card you read.`;
}

export function chatPrompt({ message, board, analysis, trees, dataDir = 'data', variant = 'main', sharedDir = 'data', lessons = null }) {
  const guild = lessons ? guildLessons(lessons, { compact: true }) : '';
  const pre = board.cards.filter((c) => c.zone === 'pre').length;
  const one = board.cards.filter((c) => c.zone === 'one').length;
  const where = variant === 'main'
    ? `State lives in ${dataDir}: board.json, analysis.json, readings.json, images/, trees/.`
    : `This is the variant "${board.name || variant}" (a branch of the main build): its board.json, analysis.json and chat.json live in ${dataDir}, and that is where edits go. ` +
      `The main build in ${sharedDir} must be left alone; readings.json, images/, codex.json and trees/ there are shared.`;
  return `[Loom context: board "${board.name || 'Untitled build'}" has ${pre} card(s) tagged TODAY and ${one} tagged 1.0; ` +
    `${analysis ? `latest analysis "${analysis.title}"` : 'no analysis yet'}; ` +
    `trees imported: ${trees.length ? trees.map((t) => `${t.label} [${t.era}]`).join(', ') : 'none'}. ` +
    `${where} See CLAUDE.md. Anything the 1.0 patch notes do not mention is unchanged in 1.0: no hedging on it. Gear, gem levels, mods and supports are all TBD: the player owns none of it, so design them yourself and never ask what they use. Offer additions for empty slots or sockets as suggestions in analysis.json "suggestions" (the player presses Add); do not write them into nodes, supports or gear unless the player asks.]\n${guild ? `${guild}\n` : ''}\n${message}`;
}

// What the player has open when they write to Counsel from its pop-up: a Flow card (a node id) or a Gear panel
// item ("gear:<item id>"). Returns { id, label, type, text }, where text is the block put ahead of their message,
// or null when there is no such thing.
const norm = (s) => String(s || '').trim().toLowerCase();
export function aboutCard(analysis, board, about) {
  const a = about && typeof about === 'object' ? about : { id: about };
  const id = String(a.id || '').slice(0, 200);
  if (id.startsWith('group:')) return aboutGroup(analysis, id, a);
  if (!id.startsWith('gear:')) {
    const n = (analysis?.nodes || []).find((x) => x.id === id);
    return n ? { id: n.id, label: n.label || n.id, type: n.type || '',
      text: `[The player has this card open on the Flow chart and is asking about it. Answer about this card in particular, in the context of the build.\n${nodeLines(analysis, n).join('\n')}]` } : null;
  }
  const item = (board?.gear || []).find((g) => `gear:${g.id}` === id);
  if (!item || !norm(item.name)) return null;
  // the chart's card for it, matched as the Gear panel matches them (the label holds the name, or the reverse)
  const i = norm(item.name);
  const n = (analysis?.nodes || []).find((x) => { const l = norm(x.label); return l && (l.includes(i) || (l.length >= 4 && i.includes(l))); });
  const lines = [
    `"${item.name}": ${item.planned ? 'planned (a target piece the player does not have yet)' : 'worn'} in the ${item.slot} slot (gear item id "${item.id}" in board.json)`,
    item.note ? `Player's notes: ${item.note}` : '',
    n ? `Its card on the Flow chart:\n${nodeLines(analysis, n).join('\n')}` : 'It has no card on the Flow chart yet.',
  ].filter(Boolean);
  return { id, label: item.name, type: 'gear',
    text: `[The player has this item open in the Gear panel and is asking about it. Answer about this item in particular, in the context of the build.\n${lines.join('\n')}]` };
}

// A group: one the reading names (analysis.groups), or one Loom found by itself, whose members the page sends.
function aboutGroup(analysis, id, a) {
  const nodes = analysis?.nodes || [];
  const g = (analysis?.groups || []).find((x) => `group:${x.id}` === id);
  const ids = (g ? g.nodes : Array.isArray(a.members) ? a.members : []).map(String).filter((m) => nodes.some((n) => n.id === m)).slice(0, 40);
  if (!ids.length) return null;
  const label = String(g?.label || a.label || id.slice(6)).slice(0, 120), note = String(g?.note || a.note || '').slice(0, 400);
  const name = (i) => nodes.find((x) => x.id === i)?.label || i, inside = new Set(ids);
  const outs = (analysis.edges || []).filter((e) => inside.has(e.from) !== inside.has(e.to));
  const lines = [
    `"${label}": a group on the Flow chart${g ? '' : ' (found automatically by Loom, not named in analysis.json)'}${g ? ` (group id "${g.id}" in analysis.json)` : ''}`,
    note ? `What ties it together: ${note}` : '',
    'Members:', ...ids.map((i) => { const n = nodes.find((x) => x.id === i); return `- ${n.label || n.id} (${[n.type, n.era].filter(Boolean).join(', ')})${n.summary ? `: ${n.summary}` : ''}`; }),
    outs.length ? `Links out of the group: ${outs.map((e) => `${name(e.from)} ${e.kind || 'feeds'} ${name(e.to)}`).join('; ')}` : '',
  ].filter(Boolean);
  return { id, label, type: 'group',
    text: `[The player has this group open on the Flow chart and is asking about it. Answer about the group as a whole, in the context of the build.\n${lines.join('\n')}]` };
}

function nodeLines(analysis, n) {
  const nodes = analysis?.nodes || [];
  const name = (i) => nodes.find((x) => x.id === i)?.label || i;
  const links = (analysis.edges || []).filter((e) => e.from === n.id || e.to === n.id)
    .map((e) => (e.from === n.id ? `this ${e.kind || 'feeds'} ${name(e.to)}` : `${name(e.from)} ${e.kind || 'feeds'} this`) + (e.label ? ` (${e.label})` : ''));
  const loose = [['gotcha', analysis.gotchas], ['gap', analysis.gaps], ['untapped', analysis.untapped], ['suggestion', analysis.suggestions]]
    .flatMap(([k, list]) => (list || []).filter((x) => (x.nodes || []).includes(n.id)).map((x) => `${k}: ${x.title}${x.status ? ` [${x.status}]` : ''}`));
  const detail = [].concat(n.detail || []).map((l) => String(l).trim()).filter(Boolean);
  const lines = [
    `"${n.label || n.id}": ${[n.type, n.era === 'pre' ? 'pre-1.0' : n.era === 'one' ? '1.0' : n.era, n.confidence].filter(Boolean).join(', ')} (node id "${n.id}" in analysis.json)`,
    n.summary ? `Summary: ${n.summary}` : '',
    n.supports?.length ? `Supports: ${n.supports.join(', ')}` : '',
    detail.length ? `Detail: ${detail.join(' | ')}` : '',
    links.length ? `Links: ${links.join('; ')}` : '',
    loose.length ? `Loose ends on it: ${loose.join('; ')}` : '',
    n.cards?.length ? `Board cards behind it: ${n.cards.join(', ')}` : '',
  ].filter(Boolean);
  return lines;
}

// Counsel in copy-and-paste mode: one self-contained message, since the chat site has no memory of Loom.
export function pasteChatPrompt({ message, board, readings, analysis, chatTail, reference = [], lessons = null }) {
  const guild = guildLessons(lessons, { compact: true });
  const a = analysis ? `Title: ${analysis.title}\nVerdict: ${analysis.verdict}\nGraph: ${(analysis.nodes || []).map((n) => `${n.label} [${n.type}, ${n.era}]`).join('; ')}\nNext steps: ${(analysis.next || []).join(' | ')}` : 'No analysis yet.';
  return `You are a Path of Exile 2 build expert helping a player through Loom, their build-planning board. They paste your reply back into the app, which shows it in a narrow side panel: keep it to short paragraphs and short lists, no tables.

House rules:
- Keep the eras apart and say which one you mean: TODAY is the live game before 1.0; 1.0 is the coming release. Never state a 1.0 fact from memory as confirmed; rank 1.0 evidence as released, confirmed by developers, leaked, or rumour. The 1.0 patch notes are out: anything they do not mention is unchanged, so today's numbers stand for it.
- Give direct advice with numbers: what the engine is, what scales it, what is missing, what to drop.
- The player owns none of the gear yet: items, mods, gem levels and supports are all to be decided. For an empty slot, say what you would add as a suggestion; never ask them what they use.
- For the passive tree, name the stat wording to search for and the notables worth pathing to.
- Write skill, support and unique names exactly as in game (Loom links them to poe2db).
- You cannot change the app or its files from here; if the player asks for that, say it needs Claude Code or Codex.
${guild ? `${guild}
` : ''}
# The board: "${board.name || 'Untitled build'}"
${describeBoard(board, readings, '', true)}
(Screenshots are attached only if the player chose to attach them; the cached readings above describe each one.)

# Latest analysis
${a}

# The conversation so far
${chatTail || '(this is the first message)'}

${reference.length ? `# Reference: poe2db cards (era and version on each)\n${reference.join('\n\n')}\n\n` : ''}# The player's message
${message}`;
}
