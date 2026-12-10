---
name: guild
description: Run Loom's Guild, persona agents (streamer-inspired archetypes and newcomers) that invent new Path of Exile 2 builds, critique each other's with plaudits, criticisms, suggestions and fact-checks, and distil the feedback into lessons the next round reads. Use when asked for new build ideas, for the Guild or its personas, to run another round, revise builds, or to see what the Guild has learned.
---

# The Guild

`node tools/guild.mjs` runs three stages through Loom's own agent runner (`lib/agents.mjs`: Claude Code or
Codex, whichever `data/settings.json` picks; `--agent` overrides). Prompts are in `lib/guild.mjs`.

1. **Forge.** Each persona in `data/guild/personas.json` invents one 1.0 build (JSON: class, ascendancy,
   engine, skills with supports, gear, tree keywords, defences, progression, risks, evidence with ranks).
   They are told not to repeat the player's builds or earlier Guild builds.
2. **Critique.** Every persona reviews every other build: scores on fun, power, survivability, clarity,
   originality and budget, an overall /10, plaudits, criticisms, suggestions, and (experienced personas)
   fact-checks against the 1.0 patch notes and poe2db. Newcomers mostly say what confused them.
3. **Learn.** A chronicler reads the builds and critiques and returns lessons. `mergeLessons` adds new
   ones, reinforces repeated ones (weight +1), retires contradicted ones, and stores per-persona advice.
   `data/guild/lessons.json` (and the readable `lessons.md`) are fed into every later forge and critique
   prompt. That is the learning loop. `data/guild/ledger.json` tracks scores round by round, so improvement
   shows as rising means.

## Commands
- `node tools/guild.mjs round` a full new round. `--theme "..."` or `--theme next` (the chronicler's
  suggestion), `--only a,b` / `--critics a,b` to limit personas, `--parallel 4`, `--timeout 20` (minutes).
- `node tools/guild.mjs round --revise` builders revise their last build from its feedback instead.
- `forge|critique|learn --round N` runs or reruns one stage (e.g. after a failed agent).
- `report [N]` prints and writes `data/guild/rounds/NNN/report.md`. `lessons` prints the lessons.
- `promote N/persona` makes a build a Loom variant (`data/variants/guild-rN-persona/`) with a plan note,
  a feedback note and planned gear; the player picks it and presses Analyse.

- `node tools/guild-report.mjs --from 1 --to 2` the illustrated report of a revision round: one chart run per
  build (cached as `rounds/NNN/chart-*.json`; `--rechart` redoes them), then a sandbox Loom on :4790 draws
  each version in Flow with the critics' bugs as crayon notes, and headless Chrome takes the charts and a
  close-up of each bug (before, and after for fixed ones). Output: `rounds/NNN/site/` (page template
  `tools/guild-report.html`), ready for publish_files.

## Lessons are wired into Loom (every session, no exceptions)
The player's standing order: every Guild session ends with its lessons in Loom. The wiring is automatic, but
check it each time:
- `server.mjs` reads `data/guild/lessons.json` fresh on every run (`readLessons`). `lib/prompts.mjs`
  `guildLessons()` puts the lessons for everyone (scope all or streamer) into the Analyse prompt, which raises a
  broken lesson as a gap, and into copy-and-paste prompts. Counsel gets them on a session's first message, on
  every resolve request, and on the first message after a round changes `updatedAt`.
- The player takeaways from the last three rounds (`TAKEAWAY_ROUNDS` in `lib/guild.mjs`) ride along as
  `takeaways` in lessons.json; `mergeLessons` replaces a round's own on a re-run. `guildLessons()` adds them as
  "Ideas the Guild flagged for the player's builds": Analyse weighs those for the active build and puts any that hold
  up in "next" or "untapped", marked as from the Guild.
- After a round, confirm `learn` printed "wired into Loom: N lesson(s) and M takeaway(s)". If lessons were retired or reworded,
  re-read them as Loom will see them: `node -e "import('./lib/prompts.mjs').then(p=>console.log(p.guildLessons(require('./data/guild/lessons.json'))))"`.
  A lesson only about Guild write-ups (word counts, persona voice) belongs in scope `noob` or a persona, not `all`.
- Then offer to press Analyse (or run it) on the player's active build so it is re-checked against the new lessons.
- If the wiring ever changes (new prompt, new agent path), carry the lessons into it too.

## Seeded rounds (complete a build from a few screenshots)
- Put a few crops of someone else's build in `data/guild/seeds/<id>/` with `seed.json` (`name`, `source`,
  `note`, `images`). Keep the full guide OUTSIDE the repo while the round runs (builders can read the repo).
- `node tools/guild.mjs round --seed <id>`, then `node tools/guild.mjs compare --round N --guide <file>`
  (the judge scores alignment and potential and lists where 1.0 breaks the guide; the guide is copied into
  the round folder afterwards).
- Illustrated report: `node tools/guild-seeded-report.mjs --round N` (seed screenshots, alignment chart, and
  per build a step-through: what it took from the seed, the chart, red problem notes, gold "beyond the guide"
  notes, the verdict). Template `tools/guild-seeded.html`; browser work in `tools/flowshots.mjs`.
- The player browses every build in Loom's Guild library (header link, `public/guild.html`); it reads the round
  folders live, so new rounds appear by themselves, and serves each round's `site/` at `/guild-report/NNN/`.
- MVP personas (`group: "mvp"` in personas.json) are expert archetypes with no real player behind them.
- Ordinary rounds (fresh builds, no seed, no revision): `node tools/guild-round-report.mjs --round N`
  (standings with streamer and newcomer marks, the lessons, then per build the chart, red problem notes with
  wrong fact-checks flagged, gold notes for what critics praised, and the six score axes with each critic's
  comment). Template `tools/guild-round.html`. All three report tools retry a chart once when its JSON does not parse; if it still fails, rerun with `--only <persona>`.
- End of a round: the player expects the illustrated report and a fresh Analyse. Offer both and start them
  together; Analyse runs on live Loom and the report in the :4790 sandbox, so they don't collide.
- Usage limit mid-round: keep the builds; after the reset run `critique --round N` then `learn --round N`.
- Sites that challenge automation (Mobalytics) are off limits; Maxroll guides render in headless Chrome.

## Running it
- A round is ~17 agent runs (8 builds, 8 critiques, 1 chronicle), each several minutes. Run it in the
  background and report when done. If one agent fails, its raw reply is in `*.raw.txt` beside it; rerun
  that stage with `--only` / `--critics`.
- When reporting back: the standings, two or three standout builds, the sharpest criticisms, what the
  chronicler learned, and the "worth trying in your own build" list. Link Codex names as usual.
- The personas are archetypes from creators' public reputations, not the creators. Keep it that way when
  editing them: never write quotes or claims in a real person's name.
- Never edit `lessons.json` by hand to make the Guild "agree" with you; add a persona or a theme instead.
