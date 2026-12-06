# Loom

A board for stitching a Path of Exile 2 build together across the 1.0 launch, with Claude as the analyst.

## Run it
Double-click `start.cmd`, or run `node server.mjs --open`. It serves http://localhost:4712.
Needs Node 20+ and the Claude Code CLI (`claude`) signed in. No install step and no dependencies.

## Use it
- **Board.** Two zones: *As It Stands* (the game today) and *1.0* (released, confirmed, leaked). Drop
  screenshots in, or hover a zone and press Ctrl+V. Drag cards around and between zones, resize from the
  corner, double-click an image to enlarge, double-click empty space for a note. Click a card's chips to say
  what it is and, in 1.0, how sure it is. Delete removes the selected card.
- **Analyse.** Claude reads every card and draws how the build fits together in the **Flow** view: gear and
  passives feed skills, skills feed mechanics and payoffs. The side panel lists passive-tree keywords to aim
  for, gaps, what 1.0 changes, and next steps. Click a node for its details.
- **Counsel.** Chat with Claude Code running in this folder. It can see the board, search the web, import
  the passive tree and edit this app. Page changes appear live.
- **Passive Tree.** A light viewer for imported trees: search by keyword, click to allocate. Import from
  Path of Building data, a URL or a file.

- **Range.** A top-down sandbox in metres: your Presence, minions in and out of it, minions' own Presence,
  and skill areas such as explosion size. Drag things about; type in tooltip numbers.

## Command-line tools
    node tools/tree-ingest.mjs --list-pob
    node tools/tree-ingest.mjs --pob 0_5 --label "0.5 live" --era pre
    node tools/tree-ingest.mjs <url-or-file> --label "1.0" --era one
    node tools/tree-search.mjs "shock" "energy shield"
    node tools/poe2db.mjs status            (which game version is live; page lookups are stamped with their era)
    node tools/poe2db.mjs page "Spark"
    node tools/poeninja.mjs leagues         (each league's kind and era)
    node tools/poeninja.mjs meta

## Settings (environment variables)
`PORT` (default 4712), `CLAUDE_BIN` (path to claude.exe if it is not on PATH), `LOOM_MODEL` (model for
Analyse and Counsel), `LOOM_DATA` (data folder, default `./data`).

Everything you add is stored in `data/`. The server listens on 127.0.0.1 only.
