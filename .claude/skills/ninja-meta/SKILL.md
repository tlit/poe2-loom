---
name: ninja-meta
description: Check poe.ninja for what other high-level, high-damage Path of Exile 2 players run (ascendancies, skills, supports, items, keystones and passive nodes) and turn it into suggestions for the player's build, keeping each league's era and rules straight. Use when asked what is popular, what top players use, or for meta comparisons.
---

# What strong players run (poe.ninja)

## 1. Know which league you are reading
Run `node tools/poeninja.mjs leagues` first, every time. It prints each main league with its kind and era.

- **Era.** PRE-1.0 or 1.0 ERA, from a local ledger that stamps a league with the game version live when it
  was first seen (`data/poeninja/leagues-seen.json`). Never present PRE-1.0 popularity as a 1.0 fact: 1.0
  brings announced balance changes (see `node tools/poe2db.mjs v1 --grep "<topic>"`). Say "popular before
  1.0" and then say what 1.0 is known to change about it.
- **Trade softcore challenge league.** The reference meta: most players, best gear. Use it by default
  (the tool marks one as the reference).
- **HC.** Same patch, but only what survives. Strong evidence for defensive layers; weak for peak damage.
- **SSF.** No trading. Shows what is reachable self-found; chase uniques are under-represented.
- **Standard.** Permanent, full of legacy gear from older patches. Do not use it as evidence for balance.
- **Private (PLnnnn) and event leagues.** Tiny samples, often with house rules. Ignore unless asked.
- Two challenge leagues can run at once. Name the one you used. If the player plays in a specific league,
  use theirs.

## 2. What scripts can fetch
`node tools/poeninja.mjs meta [league]` gives ascendancy shares and whether each is rising or falling. That
is everything poe.ninja exposes openly.

The build search (skill, support, item, keystone and node combinations, sortable by DPS and level) comes
from an endpoint the site protects with bot verification. Do not try to get round that: no alternate
clients, no headless browsers, no replaying its internal calls.

## 3. Getting the combinations anyway
1. Build the exact filtered page:
   `node tools/poeninja.mjs link [league] --class Stormweaver --skills "Spark" --sort dps`
   Filters: `--class`, `--skills`, `--allskills`, `--items`, `--uniqueitems`, `--keystones`, `--passives`,
   `--anointed`, `--sort`, `--timemachine` (for example `week-1`). Comma-separate several values.
2. Give the player the link and ask them to open it, sort by DPS (or filter level 90+), and paste
   screenshots of the Skills, Support gems, Items and Keystones panels onto the board, in the TODAY zone
   for a PRE-1.0 league or the 1.0 zone for a 1.0-era league. If a browser tool the player has approved is
   available (their own signed-in browser), you may read the page through that instead.
3. Read the screenshots like any other card.

## 4. Turning it into advice
- Compare against the player's board: what do most top players of this skill use that the player lacks
  (a support, a unique, a keystone), and what does the player use that almost nobody else does?
- Give shares as numbers ("71% of level 90+ Spark Stormweavers") and say the league and era.
- Check each suggestion still exists and works: `node tools/poe2db.mjs page "<name>"` for current stats,
  `node tools/tree-search.mjs "<keyword>"` for passives.
- Popular is not the same as right for this player. Say when a popular pick depends on expensive gear or
  on something 1.0 is changing.
