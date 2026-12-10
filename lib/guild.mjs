// The Guild: persona agents that invent builds, critique each other's, and distil what the feedback teaches
// into lessons that every later round reads. Prompts and the lesson store live here; tools/guild.mjs runs it.
// Prompts must work for Claude Code and Codex alike, so they name commands, not tool names.
import fs from 'node:fs';
import path from 'node:path';

export const SCORE_AXES = ['fun', 'power', 'survivability', 'clarity', 'originality', 'budget'];

// ---------- files ----------
export function guildPaths(root) {
  const dir = path.join(root, 'data', 'guild');
  return { dir, personas: path.join(dir, 'personas.json'), lessons: path.join(dir, 'lessons.json'), lessonsMd: path.join(dir, 'lessons.md'), rounds: path.join(dir, 'rounds'), ledger: path.join(dir, 'ledger.json') };
}
export const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
export function writeJson(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1), 'utf8'); }

export function extractJson(text) {
  const t = String(text || '');
  const fences = [...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]).reverse();
  for (const cand of [t, ...fences, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    if (!cand) continue;
    try { const v = JSON.parse(cand.trim()); if (v && typeof v === 'object') return v; } catch { /* next */ }
  }
  return null;
}

// Where the released 1.0 patch notes are cached (moves to the 1.0 folder once 1.0 snapshots exist).
export function patchNotesPath(root) {
  for (const era of ['one', 'pre']) { const f = path.join(root, 'data', 'poe2db', era, 'Version_1.0.0.txt'); if (fs.existsSync(f)) return path.relative(root, f).replace(/\\/g, '/'); }
  return null;
}

// ---------- shared rules ----------
// The player's bar (data/guild/player.json): their standing musts, and what their own builds already do.
export function playerBar(root) {
  const p = readJson(path.join(root, 'data', 'guild', 'player.json'), null);
  if (!p) return '';
  return `
# The player's bar (hard rules: a build that breaks one has failed, however strong it is)
${(p.musts || []).map((m) => `- ${m}`).join('\n')}
What the player's own builds already do (usable, never the selling point):
${(p.alreadyHas || []).map((m) => `- ${m}`).join('\n')}`;
}

function houseRules(root) {
  return houseRulesCore(root) + playerBar(root);
}

function houseRulesCore(root) {
  const notes = patchNotesPath(root);
  return `House rules (Loom, a Path of Exile 2 build board; CLAUDE.md / AGENTS.md in this folder have the full set):
- Target the 1.0 release (launch 11 December 2026). Your memory of PoE2 may predate 1.0: never state a 1.0 fact from memory as confirmed.
- Evidence ranks for 1.0 claims: released patch notes and live data, then confirmed developer statements, then leaks and datamining, then rumour. Mark anything inferred as speculative.
- The player's standing rule: anything the 1.0 patch notes do not mention is unchanged in 1.0. Take today's poe2db numbers for it as 1.0 numbers (rank: released), and never call it a risk just because it might have changed. Only what the notes name as changed is a 1.0 change.
- ${notes ? `The released 1.0 patch notes are cached at ${notes} (about 1,800 lines). Search it, e.g. with a text search for a skill name, rather than reading it whole.` : 'No 1.0 patch notes are cached yet.'}
- Lookup commands (run them in the shell, sparingly, only where the answer decides something):
  node tools/poe2db.mjs page "Exact Name" [--grep x]   current poe2db stats for a skill, support or unique (pre-1.0 numbers until launch)
  node tools/poe2db.mjs v1 --grep "topic"              what is known about 1.0
  node tools/poeninja.mjs meta                         which ascendancies are popular (prints league and era)
  node tools/tree-search.mjs "keyword" [--era one]     passive tree notables, if a tree is imported
  Web search, if you have it. Fetch politely; stop if a site challenges automation. Change no files.
- Write skill, support, unique and ascendancy names exactly as in game.
- Never mention that 1.0 is a fresh start, and never mention that lineage gems are drop-only or what they cost.
- You play a persona. Streamer-inspired personas are archetypes drawn from public reputation: speak as the archetype, never claim to be the person, never invent quotes from them.`;
}

function lessonsBlock(lessons, personaId) {
  const active = (lessons?.lessons || []).filter((l) => !l.scope || l.scope === 'all' || l.scope === personaId || (l.scope === 'noob' && personaId && lessons.kinds?.[personaId] === 'noob') || (l.scope === 'streamer' && lessons.kinds?.[personaId] === 'streamer'));
  const note = lessons?.personaNotes?.[personaId];
  if (!active.length && !note) return '# What the Guild has learned so far\nNothing yet: this is the first round.';
  return `# What the Guild has learned so far (from earlier rounds' feedback; heavier lessons have been confirmed more often)
${active.sort((a, b) => (b.weight || 1) - (a.weight || 1)).map((l) => `- [${l.id}, weight ${l.weight || 1}] ${l.text}${l.why ? ` (why: ${l.why})` : ''}`).join('\n')}
${note ? `\nFeedback aimed at you personally last time: ${note}` : ''}
Apply these. If you deliberately break one, say which and why in "lessonsApplied".`;
}

const personaBlock = (p) => `# Who you are: ${p.name} (${p.kind === 'noob' ? 'a newcomer' : p.group === 'mvp' ? 'an MVP-level expert: elite at finding synergies and at the analysis that proves them' : 'an experienced build creator'})
Inspired by: ${p.inspiredBy}
How you build: ${p.builds}
You value: ${(p.values || []).join(', ')}. You dislike: ${(p.dislikes || []).join(', ')}.
Voice: ${p.voice}.`;

// ---------- forge: invent a build ----------
export const BUILD_SCHEMA = `{
  "title": "a catchy build name",
  "pitch": "two sentences: what it is and why it is exciting",
  "class": "base class", "ascendancy": "ascendancy, and the ascendancy notables in the order taken",
  "ascendancyPath": [{ "order": 1, "node": "exact ascendancy notable name", "why": "what it does for this build, with its number" }],
  "engine": "one paragraph: what deals the damage, what feeds it, what triggers or converts what",
  "skills": [{ "name": "exact skill name", "role": "main|clear|single-target|movement|buff|aura|trigger|minion|utility", "set": 1, "supports": ["exact support names, socket order"], "why": "" }],
  "gear": [{ "slot": "weapon|offhand|weapon2|offhand2|helmet|body|gloves|boots|amulet|ring1|ring2|belt|flask1|flask2|charm|jewel", "name": "exact unique name, or a rare's base and the mods that matter", "why": "", "required": true }],
  "keywords": [{ "keyword": "stat wording to search on the passive tree", "why": "", "nodes": ["notable or keystone names, if known"] }],
  "defences": ["each defensive layer with rough numbers"],
  "progression": { "levelling": "", "earlyMaps": "", "endgame": "" },
  "playstyle": "what the player presses, and how it feels",
  "budget": "low|mid|high|mirror", "difficulty": 3,
  "risks": ["what could break it, especially unconfirmed 1.0 changes"],
  "evidence": [{ "claim": "a 1.0 fact the build depends on", "source": "where you checked it", "rank": "released|confirmed|leaked|rumour|memory" }],
  "lessonsApplied": ["lesson ids you applied, or broke on purpose and why"],
  "playerBar": { "onTheMove": "how the boss damage is dealt while walking, with the main skill's movement penalty as a number", "buttons": ["the skills pressed for damage on a boss: at most two"], "newToPlayer": "what this build does that the player's own builds do not: the real selling point" },
  "inCharacter": "two or three sentences in your persona's voice about the build"
}`;

export function forgePrompt({ root, persona, lessons, avoid = [], previous = null, feedback = [], theme = '', seed = null }) {
  const revise = !!previous;
  if (seed && !revise) return seededPrompt({ root, persona, lessons, seed });
  return `You are one agent in Loom's Guild: personas who invent Path of Exile 2 builds and then critique each other's.

${personaBlock(persona)}

${houseRules(root)}

${lessonsBlock(lessons, persona.id)}

# Task
${revise
    ? `Revise your build from the last round. Keep its core idea unless the feedback shows it does not work; fix what the critics found, and say what you changed in "lessonsApplied".

Your previous build:
${JSON.stringify(previous, null, 1)}

What the other Guild members said about it:
${feedback.map((f) => `- ${f.reviewer} (${f.kind}): overall ${f.overall}/10. Plaudits: ${(f.plaudits || []).join('; ')}. Criticisms: ${(f.criticisms || []).join('; ')}. Suggestions: ${(f.suggestions || []).join('; ')}.${(f.factcheck || []).filter((x) => x.verdict !== 'ok').map((x) => ` Fact-check (${x.verdict}): ${x.claim}: ${x.note}`).join('')}`).join('\n') || '(none)'}`
    : `Invent one NEW and exciting Path of Exile 2 build for 1.0, the kind of build you would make.${theme ? ` This round's theme: ${theme}.` : ''}
Do not repeat any of these (the player's own builds and earlier Guild builds):
${avoid.map((a) => `- ${a}`).join('\n') || '(none yet)'}`}

${persona.kind === 'noob'
    ? 'Build as this newcomer honestly would: your blind spots are part of what the Guild learns from, so do not secretly play like an expert. But use real names (check any you are unsure of) so the build can be judged.'
    : 'Check the facts the build stands on (at most about eight lookups), and put each one in "evidence" with its rank.'}

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it:
${BUILD_SCHEMA}`;
}

// A seeded round: everyone gets the same few screenshots from part of someone else's build and completes it.
function seededPrompt({ root, persona, lessons, seed }) {
  return `You are one agent in Loom's Guild: personas who invent Path of Exile 2 builds and then critique each other's.

${personaBlock(persona)}

${houseRules(root)}

${lessonsBlock(lessons, persona.id)}

# Task: complete a build from fragments
${seed.note}
Source: ${seed.source}
Screenshots (open every one before anything else; if they are attached to this message, use those):
${seed.images.map((f) => `- ${f}`).join('\n')}

1. Transcribe exactly what the screenshots show (skills, supports, items, mods). That is your fixed starting point.
2. Work out the engine those fragments imply, and complete the build for 1.0, the way you would build it: class and ascendancy order, every other skill with its supports, gear, defences, tree keywords, progression, playstyle.
3. Keep what the screenshots show unless the 1.0 patch notes say it no longer works; if you change something, say why in "risks" or "evidence".
4. Do not search for, fetch or read any existing guide for this build (or the guide the screenshots came from): design it yourself from game data. poe2db pages, the patch notes and the lookup commands are fine.
${persona.kind === 'noob' ? 'Build as this newcomer honestly would, but use real names.' : 'Check the facts the build stands on (at most about eight lookups), and put each one in "evidence" with its rank.'}

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it. Add a field "fromScreenshots": ["what you took from the screenshots, verbatim"].
${BUILD_SCHEMA}`;
}

// ---------- relay: each build passes through several builders in turn ----------
// Leg 1 lights the spark; each later leg takes the build as the last builder left it, may bulldoze anything
// with a reason, and adds its own layer; the last leg finishes and audits the whole build.
export const RELAY_LEGS = [
  { name: 'Spark', job: 'Lay down the core idea only: the engine (what deals the damage, what feeds it, what triggers or converts what), the main skill or skills with supports, the ascendancy direction, and the one to three items the engine cannot work without. Leave the rest of the schema empty or rough: the next builder fills it. Spend your effort on the idea, with at most about four lookups.' },
  { name: 'Scaffold', job: 'Stress-test the engine you were handed and build it out: check the one or two claims it stands on, fix or replace what is broken, then add every other skill with its supports, the full "ascendancyPath" in order, and the gear (each rare\'s base and the mods to aim for). At most about six lookups.' },
  { name: 'Armour', job: 'Make it survive and scale: every defensive layer with a number (and at least one the engine never spends), tree keywords with notables, the resource budget (Spirit, mana, charges, Ward: income against spend), and progression from levelling to endgame. Cut anything that does not earn its slot. At most about six lookups.' },
  { name: 'Finish', job: 'Own the finished build. Audit it end to end: one conservative floor DPS on one timeline, risks, evidence with ranks, the playstyle, the title and pitch. Fix every contradiction the earlier legs left; reverse an earlier choice if it is wrong, and say so. Every field of the schema must be complete. At most about eight lookups.' },
];

export const RELAY_HANDOFF = `"handoff": {
    "kept": ["what you kept from the build you were handed, and why it earns its slot"],
    "changed": [{ "what": "", "why": "" }],
    "added": ["what you added"],
    "cut": [{ "what": "", "why": "" }],
    "forNext": "one or two sentences to the next builder: the weakest part you are handing on"
  }`;

export function relayPrompt({ root, persona, lessons, avoid = [], theme = '', leg, legs, chain = [] }) {
  const stage = RELAY_LEGS[Math.min(leg, RELAY_LEGS.length) - 1];
  const last = leg === legs;
  const prev = chain[chain.length - 1];
  return `You are one agent in Loom's Guild: personas who invent Path of Exile 2 builds and then critique each other's.

${personaBlock(persona)}

${houseRules(root)}

${lessonsBlock(lessons, persona.id)}

# This is a relay round
Each build passes through ${legs} builders in turn. You run leg ${leg} of ${legs}: "${stage.name}".${theme ? `\nThe round's brief: ${theme}` : ''}
${leg === 1
    ? `You start this build. Do not repeat any of these (the player's own builds and earlier Guild builds):
${avoid.map((a) => `- ${a}`).join('\n') || '(none yet)'}`
    : `The build so far, as the last builder left it:
${JSON.stringify(prev.build, null, 1)}

How it got here:
${chain.map((c) => `- Leg ${c.leg} (${c.stage}) by ${c.personaName}: kept ${(c.handoff?.kept || []).length}, changed ${(c.handoff?.changed || []).map((x) => x.what).join('; ') || 'nothing'}; added ${(c.handoff?.added || []).join('; ') || 'nothing'}; cut ${(c.handoff?.cut || []).map((x) => x.what).join('; ') || 'nothing'}. To the next builder: ${c.handoff?.forNext || '-'}`).join('\n')}

It is yours now. Nothing on it is sacred: keep what earns its slot, bulldoze what does not (say why), and build on it in your own style. Do not throw the whole idea away unless it cannot work; if so, say so in "handoff" and replace it with the nearest idea that does.`}

# Your leg: ${stage.name}
${stage.job}
${last ? '' : 'You do not have to fill every field: leave what is outside your leg for the builders after you, but keep everything earlier legs wrote unless you mean to change it.'}

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it:
{
  "build": ${BUILD_SCHEMA.replace(/\n/g, '\n  ')},
  ${RELAY_HANDOFF}
}`;
}

// ---------- compare: judge completed builds against the full guide they were seeded from ----------
export const COMPARE_SCHEMA = `{
  "summary": "three or four sentences: how close the Guild got, what it found that the guide missed, and what it missed",
  "results": [{
    "build": "build id",
    "alignment": 0-10,
    "potential": "strong|promising|weak",
    "why": "one or two sentences on the build's potential on its own merits, whether or not it matches the guide",
    "matched": ["what the build got the same as the guide (engine, skills, supports, ascendancy, gear, defences)"],
    "diverged": [{ "what": "", "guide": "", "build": "", "verdict": "better|fine|worse|1.0-justified", "note": "" }],
    "missed": ["important pieces of the guide the build lacks"],
    "beyond": ["ideas the build has that the guide lacks and that look worth testing"]
  }],
  "best": "the build id with the most potential, and why",
  "guideGaps": ["things the 1.0 patch notes suggest the 0.5.5 guide will need to change"]
}`;

export function comparePrompt({ root, guide, builds, seed }) {
  return `You are the Guild's judge in Loom. The Guild's personas were each given the same ${seed?.images?.length || 'few'} screenshots from part of a published Path of Exile 2 build guide, and completed the rest of the build themselves without seeing the guide. Now compare each completed build with the full guide.

${houseRules(root)}

# The full guide (the screenshots were fragments of this)
${guide}

# The completed builds
${builds.map((b) => `## ${b.id} by ${b.personaName} (${b.kind})\n${JSON.stringify(b.build)}`).join('\n\n')}

# How to judge
- "alignment" is how close the build is to the guide (10 = the same build). It is not the score: a build may diverge and still have potential.
- "potential" judges the build on its own merits for 1.0: does the engine work, does it scale, can it survive. Be fair to divergence: the guide is for 0.5.5, so a difference may be justified by 1.0 (check the patch notes before you say so, and mark it "1.0-justified"). Check the one or two claims per build that decide its potential.
- In "beyond", list only ideas that look genuinely worth testing.

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it:
${COMPARE_SCHEMA}`;
}

// ---------- critique: review the other builds ----------
export const CRITIQUE_SCHEMA = `{
  "reviews": [{
    "build": "the build id given above",
    "scores": { ${SCORE_AXES.map((a) => `"${a}": 1-5`).join(', ')} },
    "overall": 1-10,
    "plaudits": ["what is genuinely good"],
    "criticisms": ["what is wrong, weak or unclear, specifically"],
    "suggestions": ["concrete changes: a support, a unique, a tree keyword, a different layer"],
    "factcheck": [{ "claim": "", "verdict": "ok|wrong|unverified", "note": "what you checked and found" }],
    "comment": "one or two sentences in your persona's voice"
  }]
}`;

export function critiquePrompt({ root, persona, builds, lessons }) {
  return `You are one agent in Loom's Guild: personas who invent Path of Exile 2 builds and then critique each other's.

${personaBlock(persona)}

${houseRules(root)}

${lessonsBlock(lessons, persona.id)}

# Task
Review every build below, honestly and in character, from your persona's point of view. Each review gives scores, plaudits, criticisms, suggestions and a short comment.
${persona.kind === 'noob'
    ? 'You are a newcomer: judge mostly whether you could understand and play it, what confused you, and whether it looks fun. Say plainly what you did not understand: that is the most useful thing you can give. Leave "factcheck" empty unless something looked obviously off.'
    : 'You are experienced: find the real problems (broken interactions, missing defences, wrong 1.0 assumptions, weak scaling). Fact-check the one to three claims per build that matter most with the lookup commands, and report each in "factcheck". Be fair: give plaudits where earned.'}
Score axes: ${SCORE_AXES.join(', ')} (1 = poor, 5 = excellent; budget 5 = cheap). "overall" is out of 10.
Judge every build against the player's bar above. Check its "playerBar" claims yourself: a build that stands still to deal its damage, needs three or more pressed skills on a boss, or whose selling point is on the player's alreadyHas list has failed. Say which in "criticisms" and cap its "overall" at 4. "originality" is judged against the player's own builds, not only the Guild's: a headline the player already has scores 1.

# The builds
${builds.map((b) => `## Build id "${b.id}"\n${JSON.stringify(b.build, null, 1)}`).join('\n\n')}

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it:
${CRITIQUE_SCHEMA}`;
}

// ---------- learn: distil the feedback ----------
export const LEARN_SCHEMA = `{
  "summary": "three or four sentences: what this round showed",
  "lessons": [{ "id": "an existing lesson id to reinforce or revise, or omit for a new one", "text": "a general, reusable build-making lesson, one sentence", "why": "the feedback that taught it", "evidence": ["build ids"], "scope": "all|streamer|noob|<persona id>" }],
  "retire": [{ "id": "an existing lesson id this round contradicts", "why": "" }],
  "personaNotes": { "<persona id>": "one or two sentences of advice for that persona's next build" },
  "newcomerConfusions": ["what the newcomers found confusing, as things a build write-up must explain"],
  "playerTakeaways": ["ideas from this round worth trying in the player's own build, with the build id they came from"],
  "themeIdea": "a theme for the next round that would test the weakest lessons"
}`;

export function learnPrompt({ root, round, builds, critiques, lessons, standings, playerBuilds }) {
  return `You are the Guild's chronicler in Loom. The Guild's personas invented builds and critiqued each other's. Your job is to learn from the feedback: turn it into lessons that will make the next round's builds better.

${houseRules(root)}

# Existing lessons
${(lessons?.lessons || []).map((l) => `- [${l.id}, weight ${l.weight || 1}, scope ${l.scope || 'all'}] ${l.text}`).join('\n') || '(none: this is the first round)'}

# Round ${round}: the builds
${builds.map((b) => `## ${b.id} by ${b.personaName} (${b.kind})\n${JSON.stringify(b.build)}`).join('\n\n')}

# The critiques
${critiques.map((c) => `## From ${c.personaName} (${c.kind})\n${JSON.stringify(c.reviews)}`).join('\n\n')}

# Standings (mean overall score; streamer and newcomer views apart)
${standings.map((s) => `- ${s.id}: ${s.mean ?? '-'} overall (experienced ${s.streamer ?? '-'}, newcomers ${s.noob ?? '-'})`).join('\n')}

# The player's own builds (for "playerTakeaways")
${playerBuilds.join('\n') || '(none)'}

# How to learn
- A lesson is general and reusable ("state each defensive layer with a number", "check whether a trigger needs a Hit before relying on it"), not a note about one build. Prefer lessons that several critics agree on, or that a fact-check proved.
- Reinforce an existing lesson by giving its id (it gains weight); revise its text if the feedback sharpens it. Retire lessons this round contradicts.
- Treat fact-checks marked "wrong" as the strongest evidence. Treat a newcomer's confusion as a lesson about explaining, not about power.
- Keep at most about 8 new or revised lessons. Do not invent 1.0 facts.

Reply with ONE JSON object in this shape, as your final message, with nothing before or after it:
${LEARN_SCHEMA}`;
}

// ---------- the lesson store ----------
// Player takeaways (ideas for the player's own builds) from the last few rounds ride along in lessons.json, so
// Loom's Analyse and Counsel see them next to the lessons. Older rounds drop out: their builds have moved on.
export const TAKEAWAY_ROUNDS = 3;
export function recentTakeaways(list) {
  const keep = [...new Set(list.map((t) => t.round))].sort((a, b) => b - a).slice(0, TAKEAWAY_ROUNDS);
  return list.filter((t) => t?.text && keep.includes(t.round)).sort((a, b) => b.round - a.round);
}

export function mergeLessons(store, learned, round, personas) {
  const s = { lessons: [], retired: [], personaNotes: {}, rounds: [], ...store };
  s.kinds = Object.fromEntries(personas.map((p) => [p.id, p.kind]));
  let next = s.lessons.reduce((m, l) => Math.max(m, Number(String(l.id).replace(/\D/g, '')) || 0), 0) + 1;
  for (const r of learned.retire || []) {
    const i = s.lessons.findIndex((l) => l.id === r.id);
    if (i >= 0) s.retired.push({ ...s.lessons.splice(i, 1)[0], retiredIn: round, retiredWhy: r.why || '' });
  }
  for (const l of learned.lessons || []) {
    if (!l?.text) continue;
    const old = l.id && s.lessons.find((x) => x.id === l.id);
    if (old) Object.assign(old, { text: l.text, why: l.why || old.why, scope: l.scope || old.scope, weight: (old.weight || 1) + 1, lastSeen: round, evidence: [...new Set([...(old.evidence || []), ...(l.evidence || [])])] });
    else s.lessons.push({ id: `L${next++}`, text: l.text, why: l.why || '', scope: l.scope || 'all', weight: 1, since: round, lastSeen: round, evidence: l.evidence || [] });
  }
  s.personaNotes = { ...s.personaNotes, ...(learned.personaNotes || {}) };
  s.newcomerConfusions = learned.newcomerConfusions || s.newcomerConfusions || [];
  s.themeIdea = learned.themeIdea || '';
  s.takeaways = recentTakeaways([...(learned.playerTakeaways || []).filter(Boolean).map((text) => ({ text, round })), ...(s.takeaways || []).filter((t) => t.round !== round)]);
  s.rounds = [...new Set([...(s.rounds || []), round])];
  s.updatedAt = new Date().toISOString();
  return s;
}

export function renderLessons(s) {
  const byScope = (l) => (l.scope && l.scope !== 'all' ? ` _(for ${l.scope})_` : '');
  return `# What the Guild has learned

Written by \`node tools/guild.mjs\` after each round (${s.rounds?.length || 0} so far, last ${s.updatedAt || 'never'}). Every forge and critique prompt reads these. Weight counts how many rounds confirmed a lesson.

## Lessons
${(s.lessons || []).slice().sort((a, b) => (b.weight || 1) - (a.weight || 1)).map((l) => `- **${l.id}** (weight ${l.weight || 1})${byScope(l)}: ${l.text}${l.why ? `\n  Why: ${l.why}` : ''}`).join('\n') || '_None yet._'}

## What newcomers found confusing
${(s.newcomerConfusions || []).map((x) => `- ${x}`).join('\n') || '_Nothing recorded._'}

## Notes for each persona's next build
${Object.entries(s.personaNotes || {}).map(([k, v]) => `- **${k}**: ${v}`).join('\n') || '_None._'}

${s.takeaways?.length ? `## Ideas for the player's builds (wired into Loom)\n${s.takeaways.map((t) => `- (round ${t.round}) ${t.text}`).join('\n')}\n\n` : ''}${s.themeIdea ? `## Suggested theme for the next round\n${s.themeIdea}\n` : ''}
${s.retired?.length ? `## Retired lessons\n${s.retired.map((l) => `- ~~${l.id}: ${l.text}~~ (round ${l.retiredIn}: ${l.retiredWhy})`).join('\n')}\n` : ''}`;
}

// ---------- promote a build to a Loom variant ----------
const SLOTS = new Set(['weapon', 'offhand', 'weapon2', 'offhand2', 'helmet', 'body', 'gloves', 'boots', 'amulet', 'ring1', 'ring2', 'belt', 'flask1', 'flask2', 'charm', 'jewel']);
export function promoteBuild({ dataDir, round, persona }) {
  const rn = Number(round), pid = String(persona || ''), dirR = path.join(dataDir, 'guild', 'rounds', String(rn).padStart(3, '0'));
  if (!rn || !/^[a-z0-9-]+$/.test(pid)) throw new Error('Give a round number and a persona id, e.g. 1/alchemist.');
  const b = readJson(path.join(dirR, `build-${pid}.json`), null);
  if (!b?.build) throw new Error(`No build ${rn}/${pid}.`);
  const critiques = (fs.existsSync(dirR) ? fs.readdirSync(dirR) : []).filter((f) => /^critique-.+.json$/.test(f)).map((f) => readJson(path.join(dirR, f), null)).filter((c) => c?.reviews);
  const x = b.build;
  const id = `guild-r${Number(rn)}-${pid}`;
  const dir = path.join(dataDir, 'variants', id);
  if (fs.existsSync(dir)) throw new Error(`Variant ${id} already exists.`);
  const plan = [x.pitch, `${x.class}, ${x.ascendancy}`, ...(x.ascendancyPath?.length ? [`Ascendancy path:\n${x.ascendancyPath.map((a) => `${a.order}. ${a.node}: ${a.why}`).join('\n')}`] : []), `Engine: ${x.engine}`,
    `Skills:\n${(x.skills || []).map((s) => `- ${s.name}${s.set ? ` (set ${s.set})` : ''}: ${(s.supports || []).join(', ')}`).join('\n')}`,
    `Defences: ${(x.defences || []).join('; ')}`, `Playstyle: ${x.playstyle || ''}`, `Risks: ${(x.risks || []).join('; ')}`,
    `Evidence: ${(x.evidence || []).map((e) => `${e.claim} [${e.rank}: ${e.source}]`).join('; ')}`].join('\n\n');
  const fb = critiques.map((c) => { const r = c.reviews.find((y) => y.build === b.id); return r ? `${c.personaName} (${r.overall}/10): ${(r.criticisms || []).slice(0, 2).join('; ')}${r.suggestions?.length ? ` | Try: ${r.suggestions.slice(0, 2).join('; ')}` : ''}` : null; }).filter(Boolean).join('\n\n');
  const now = Date.now();
  const board = {
    name: `${x.title} (Guild: ${b.personaName})`, layout: 'scrapbook', trees: {}, activeTree: null,
    cards: [
      { id: 'guildplan', type: 'note', zone: 'one', x: 20, y: 20, w: 380, z: 1, label: `Guild build plan: ${b.personaName}`, kind: 'other', source: 'rumour', text: plan },
      { id: 'guildfb', type: 'note', zone: 'one', x: 420, y: 20, w: 380, z: 2, label: 'What the Guild said', kind: 'other', source: 'rumour', text: fb || '(no critiques)' },
    ],
    gear: (x.gear || []).filter((g) => SLOTS.has(g.slot)).map((g, i) => ({ id: `g${now.toString(36)}${i}`, slot: g.slot, name: g.name, note: g.why || '', planned: true })),
  };
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, 'board.json'), board);
  writeJson(path.join(dir, 'chat.json'), { sessionId: null, sessionAgent: null, messages: [] });
  writeJson(path.join(dir, 'variant.json'), { id, name: board.name, from: 'guild', createdAt: now, note: `Promoted from Guild round ${rn}, build ${b.id}.` });
  return id;
}


// ---------- scoring ----------
export function standings(builds, critiques) {
  const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return builds.map((b) => {
    const got = critiques.flatMap((c) => (c.reviews || []).filter((r) => r.build === b.id && typeof r.overall === 'number').map((r) => ({ ...r, kind: c.kind })));
    const axes = Object.fromEntries(SCORE_AXES.map((a) => [a, mean(got.map((r) => Number(r.scores?.[a])).filter(Number.isFinite))]));
    return { id: b.id, title: b.build?.title, persona: b.personaName, kind: b.kind, mean: mean(got.map((r) => r.overall)), streamer: mean(got.filter((r) => r.kind === 'streamer').map((r) => r.overall)), noob: mean(got.filter((r) => r.kind === 'noob').map((r) => r.overall)), axes, reviews: got.length };
  }).sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
}
