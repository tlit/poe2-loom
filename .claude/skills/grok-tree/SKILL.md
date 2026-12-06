---
name: grok-tree
description: Import a Path of Exile 2 passive skill tree (especially the 1.0 tree) into Loom from Path of Building data, a builder site or a saved file, verify it, and report the keywords worth aiming for. Use when the player asks to grok, fetch, import or update the skill tree.
---

# Grok the passive tree

Goal: get the tree into `data/trees/<id>.json` in the `loom-tree/1` shape, prove it is sane, then use it.

## 1. Find a source, most reliable first
1. **Path of Building (PoE2) data.** `node tools/tree-ingest.mjs --list-pob` lists versions in
   `PathOfBuildingCommunity/PathOfBuilding-PoE2` (`src/TreeData/<version>/tree.json`, branch `dev`).
   A 1.0 tree will show up as a new version folder. Import with
   `node tools/tree-ingest.mjs --pob <version> --label "1.0" --era one`.
2. **An official export.** Check whether Grinding Gear Games has published a PoE2 tree export on GitHub
   (they do for PoE1 as `grindinggear/skilltree-export`). Pass the raw JSON URL to the ingest tool.
3. **A builder site** the player names (Maxroll, Mobalytics, poe2db, poe.ninja and the like). These rarely
   serve the tree as plain JSON. Fetch the planner page, look for the data file it loads (a `.json` URL, or
   a JS bundle with an object holding a `nodes` key), and pass that URL to the ingest tool, which can dig
   an embedded `"nodes"` object out of HTML or JS. If the site blocks automated fetches, ask the player to
   open dev tools, Network tab, save the tree data response to a file, and import the file.

`--era one` files it under 1.0; `--era pre` under today. Use a clear `--label`.

## 2. If the shape is new
The normaliser in `lib/tree.mjs` reads: nodes as an object or array; ids from `skill|id|hash`; names from
`name|dn|label`; stats from `stats|sd|mods|description`; links from `connections|out|in|neighbours|links`;
positions from `x,y` or from `group` + `orbit` + `orbitIndex` with `constants.orbitRadii` and
`orbitAnglesByOrbit` or `skillsPerOrbit`; kinds from `isKeystone|isNotable|isJewelSocket|classesStart|
isAscendancyStart|ascendancyName`. If a source differs, extend `normaliseTree` there (keep old shapes
working), then re-run. That file is server code: the player must restart Loom to import through the page,
but the CLI tool picks the change up immediately.

## 3. Verify before trusting it
- The tool prints node, notable and keystone counts. For scale, the 0.5 tree had 4,546 nodes, 1,193
  notables and 33 keystones across 8 listed classes. A count far below that means a partial parse.
- `node tools/tree-search.mjs --tree <id> "life" "spirit"` should return real-looking notables with stats.
- Tell the player the source URL and the counts. Say plainly if the data is datamined, a preview or a guess.

## 4. Put it to work
- Compare with today's tree: run the same `tree-search` terms with `--era pre` and `--era one` and report
  which of the build's keywords gained or lost nodes, and any keystones that changed.
- Update the advice: revise `keywords` and `avoid` in `data/analysis.json` (schema in `lib/prompts.mjs`),
  or suggest the player press Analyse again.
- The player does not want to plan a whole tree by hand. Lead with keywords and the few notables worth
  pathing to, not a node-by-node route.
