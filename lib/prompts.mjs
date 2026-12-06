// Prompts sent to Claude Code (headless) by the Analyse button and the Counsel chat.
// Edit freely: the server reads this module at start, so restart after changing it.
import path from 'node:path';

export const NODE_TYPES = ['skill', 'support', 'gear', 'passive', 'ascendancy', 'mechanic', 'resource', 'defence', 'payoff', 'gap'];
export const EDGE_KINDS = ['enables', 'scales', 'triggers', 'converts', 'sustains', 'requires', 'conflicts'];

const ZONE = { pre: 'TODAY (pre-1.0)', one: '1.0' };

export function describeBoard(board, readings, imagesDir) {
  const lines = [];
  for (const zone of ['pre', 'one']) {
    const cards = board.cards.filter((c) => c.zone === zone);
    lines.push(`\n## Zone ${ZONE[zone]}: ${cards.length} card(s)`);
    for (const c of cards) {
      const bits = [`card ${c.id}`];
      if (c.kind && c.kind !== 'auto') bits.push(`kind: ${c.kind}`);
      if (zone === 'one') bits.push(`provenance: ${c.source || 'confirmed'}`);
      if (c.label) bits.push(`label: "${c.label}"`);
      if (c.type === 'note') {
        bits.push(`note: """${(c.text || '').trim()}"""`);
      } else {
        const file = path.basename(c.src || '');
        bits.push(`image: ${path.join(imagesDir, file)}`);
        const r = readings[file];
        if (r) bits.push(`cached reading: ${JSON.stringify(r)}`);
      }
      lines.push(`- ${bits.join(' | ')}`);
    }
  }
  return lines.join('\n');
}

export function analysisPrompt({ board, readings, imagesDir, treeSummaries, chatTail }) {
  return `You are the build analyst inside Loom, a Path of Exile 2 build-stitching board (CLAUDE.md in this folder has the house rules).

TASK: work out how everything on the board fits together, then reply with ONE JSON object matching the schema below. Your final message must be that JSON object and nothing else: no prose before or after, no code fence.

# The board: "${board.name || 'Untitled build'}"
Zone TODAY holds the game as it stands right now, before 1.0: the player's current skills, supports, gear and passives.
Zone 1.0 holds information about the 1.0 release. Each card there carries a provenance tag: released, confirmed, leaked or rumour.
${describeBoard(board, readings, imagesDir)}

# Passive tree allocations
${treeSummaries.length ? JSON.stringify(treeSummaries, null, 1) : 'None allocated in the tree view.'}

# What the player has said recently in chat
${chatTail || '(nothing yet)'}

# Method
1. Open every image card with the Read tool. A card with a cached reading may be skipped unless the reading looks thin or wrong. Transcribe what matters: exact name, tags, key numbers, mod lines.
2. Find the engine: which skill deals the damage, what feeds it (supports, gear mods, passives, ascendancy), what triggers or converts what, how resources and defences are sustained.
3. Lay TODAY against 1.0: what carries over, what changes, what breaks, what new option opens up. A node is era "pre" if it only exists or works today, "one" if it comes from 1.0 information, "both" if it holds in each.
4. Check facts against data, sparingly. node tools/poe2db.mjs status  says which game version is live. node tools/poe2db.mjs page "Exact Name"  gives a skill, support or unique's current stats, stamped with its era. node tools/poe2db.mjs v1 --grep "topic"  searches what is known about 1.0. For each main skill and unique in the TODAY zone, also run  node tools/poe2db.mjs snap "Name"  so its pre-1.0 stats are kept for a later diff and it joins the Codex (the page then links every mention of that exact name to poe2db with a hover card, so write names exactly as in game and add no links of your own). node tools/poeninja.mjs meta  shows which ascendancies are popular (it prints the league and era).
5. Be honest. The cards and notes are ground truth. poe2db page stats belong to whichever version is live, so before launch they are pre-1.0, and 1.0 entries there are developer statements, not shipped numbers. Your own memory of Path of Exile 2 may predate 1.0, so never assert a 1.0 fact that is not on the board or checked with these tools or WebSearch. Look things up at most a handful of times, and only where the answer decides something. Use confidence "speculative" for anything inferred, and put open issues in "gaps" or "questions" instead of guessing.
6. Name the passive-tree keywords to aim for: the stat wording and node names the player should search for and path towards (for example "Shock", "Spell Damage", "Energy Shield Recharge"). Ground them in real data: run  node tools/tree-search.mjs "keyword" "another"  (add --era one for a 1.0 tree, --list to see what is imported) and quote real notables and keystones in "nodes". If no tree is imported for an era, give keywords from the cards and mark them unverified.
7. If the board is thin, still return a valid object: say what is missing in "gaps" and "questions".

# Output schema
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
    "cards": ["<card ids this node is drawn from>"]
  }],
  "edges": [{ "from": "node id", "to": "node id", "kind": "${EDGE_KINDS.join('|')}", "label": "at most five words" }],
  "keywords": [{ "keyword": "exact wording to search the passive tree for", "why": "what it does for this build", "priority": "core|strong|nice", "era": "pre|one|both", "nodes": ["real notable or keystone names from tree-search, best first"], "verified": true }],
  "avoid": [{ "keyword": "wording that looks tempting but is wasted or harmful here", "why": "" }],
  "gaps": [{ "title": "", "detail": "", "severity": "high|medium|low" }],
  "changes": [{ "title": "what 1.0 changes", "detail": "", "impact": "buff|nerf|rework|new|removed|unknown", "confidence": "solid|likely|speculative" }],
  "next": ["concrete next steps for the player, most valuable first"],
  "questions": ["things you need the player to paste or answer"]
}

Rules for the graph: 6 to 28 nodes. Edges point the way power flows (source to what it feeds), ending in one or more "payoff" nodes (damage, clear, survival). Use "conflicts" for anti-synergies. A "gap" node marks a missing piece inside the flow. Every node except a gap should connect to something. "readings" must include one entry per image card you read.`;
}

export function chatPrompt({ message, board, analysis, trees, dataDir = 'data' }) {
  const pre = board.cards.filter((c) => c.zone === 'pre').length;
  const one = board.cards.filter((c) => c.zone === 'one').length;
  return `[Loom context: board "${board.name || 'Untitled build'}" has ${pre} card(s) in TODAY and ${one} in 1.0; ` +
    `${analysis ? `latest analysis "${analysis.title}"` : 'no analysis yet'}; ` +
    `trees imported: ${trees.length ? trees.map((t) => `${t.label} [${t.era}]`).join(', ') : 'none'}. ` +
    `State lives in ${dataDir}: board.json, analysis.json, readings.json, images/, trees/. See CLAUDE.md.]\n\n${message}`;
}
