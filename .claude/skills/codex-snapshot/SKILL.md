---
name: codex-snapshot
description: Snapshot every skill, support, unique and mechanic relevant to the player's Path of Exile 2 build from poe2db into the Codex, so each mention of them in Loom becomes a poe2db link with a hover card. Use when asked to snapshot the build, refresh poe2db data, add something to the Codex, when new cards land on the board, and again once 1.0 goes live.
---

# Snapshot the build into the Codex

The Codex is `data/codex.json`. Every entry is one poe2db page: name, link, kind and a tooltip card per era
(`pre` and `one`). The page links every mention of an entry's name, anywhere in Loom, to its poe2db page and
shows the card on hover. Snapshots also save the page's full text under `data/poe2db/<pre|one>/` for `diff`.

## 1. Work out what is relevant
Collect exact in-game names from:
- `data/readings.json` (what each board image shows) and note cards in `data/board.json`;
- `data/analysis.json` (node labels, cards, keywords, gaps, next steps);
- the Counsel thread's recent messages (`data/chat.json`), for things under discussion but not on the board.

Include: every skill gem, support gem (with its tier numeral, e.g. "Burgeon II"), unique item, charm, the
ascendancy and its granted skills, and the mechanics the build leans on (Ignite, Presence, Runic Ward...).
Include alternatives being weighed, not only what is equipped. Leave out passive tree nodes (those come from
`tools/tree-search.mjs`) and patch-note pages.

## 2. Snapshot
```
node tools/poe2db.mjs codex                          what is already held, and in which era
node tools/poe2db.mjs snap "Flame Breath" "Xoph's Pyre" "The Hollow Mask" ...
node tools/poe2db.mjs snap --all                     re-snapshot everything already in the Codex
node tools/poe2db.mjs forget "Name"                  drop an entry that links wrongly
```
- Names are poe2db page names: the in-game name, spaces allowed. A 404 means the name is off; check spelling
  or search the web for the poe2db page, then retry. Do not guess more than twice.
- "has no item card" means the page is a list or patch page: fine, it just is not linked.
- The tool waits between requests. Do not parallelise it or loop it faster.
- After a run, read a couple of the new entries in `data/codex.json`. If a card is plainly the wrong thing
  (a buff instead of the gem), `forget` it and say so.

## 3. Eras
A snapshot is stamped with whichever game version is live (`node tools/poe2db.mjs status`). While live is
0.x everything lands under `pre`. Once `status` reports 1.x, run `snap --all`: each entry then gains a `one`
card, the hover card shows 1.0 with changed lines marked and the removed pre-1.0 lines listed beneath, and
`node tools/poe2db.mjs diff "Name"` gives the full text diff. Never overwrite or delete `pre` data.

## 4. Writing afterwards
- In Loom (chat replies, analysis JSON): write names exactly as the Codex has them, capitalised as in game.
  The page links them itself; do not add markdown links for Codex names.
- In the editor or terminal, where nothing auto-links: write the first mention of each as a markdown link to
  its `url` from the Codex.
- If you mention a skill, support or unique that is not in the Codex yet, snapshot it first.

Report: how many were added, anything skipped and why, and which era they were stamped with.
