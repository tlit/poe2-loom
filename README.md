# Loom

A board for stitching a Path of Exile 2 build together across the 1.0 launch, with an AI analyst (Claude Code,
Codex, or any chat site by copy and paste).

![The Flow view: how the build's gear, skills and mechanics feed each other](docs/screenshots/flow.webp)

## Run it
Double-click `start.cmd`, or run `node server.mjs --open`. It serves http://localhost:4712.
Needs Node 20+. No install step and no dependencies.

## Who runs Analyse and Counsel
Pick in the menu at the top of the Counsel panel (stored in `data/settings.json`). *Auto* uses the first
that is installed.
- **Claude Code** (`claude`, signed in): Claude Pro or Max, or an Anthropic API key.
- **Codex** (`codex`, from `npm i -g @openai/codex`, then `codex login`): a paid ChatGPT plan, or an OpenAI
  API key. It reads `AGENTS.md`, which points it at `CLAUDE.md`. Codex has no per-command allowlist: it runs
  in its workspace-write sandbox with network on, and Loom warns if an Analyse run changed app files.
- **Copy and paste**: no CLI and any plan, free included. Loom builds the full prompt (with poe2db cards for
  what is on the board), you paste it and the screenshots into any chat site, and paste the reply back.
  It cannot run Loom's lookup tools or edit the app.

## Share it (standalone Windows app)
    node tools/package.mjs                 clean copy: empty board, passive trees included
    node tools/package.mjs --with-build    also your board, images, analysis and Codex (never the chat)

This writes `dist/Loom/` and `dist/Loom-<version>-win-x64.zip`. The zip carries its own Node runtime, so
the person you send it to installs nothing: unzip, double-click `Loom.exe`. Loom opens in its own window
and quits when the window is closed. Their data lives in the `data` folder beside the app.

The board, tree, Range view and poe2db hover cards work on their own. Analyse and Counsel need Claude Code or
Codex on that machine (each person uses their own account), or work by copy and paste with any chat site.
`Loom.exe` is not code-signed, so Windows shows an "unrecognised app" prompt the first time. Building the launcher needs Go;
without it the package gets a `Loom.cmd` instead.

Loom is a fan-made tool, not affiliated with or endorsed by Grinding Gear Games.

## Use it
- **Board.** Two zones: *As It Stands* (the game today) and *1.0* (released, confirmed, leaked). Drop
  screenshots in, or hover a zone and press Ctrl+V. Drag cards around and between zones, resize from the
  corner, double-click an image to enlarge, double-click empty space for a note. Click a card's chips to say
  what it is and, in 1.0, how sure it is. Delete removes the selected card.

  ![The board: today's gear and skills on the left, leaked 1.0 information on the right, Counsel alongside](docs/screenshots/board.webp)

- **Analyse.** The analyst reads every card and draws how the build fits together in the **Flow** view: gear
  and passives feed skills, skills feed mechanics and payoffs. Nodes show the game art for the skills and
  items they name. The side panel lists passive-tree keywords to aim for, gaps, what 1.0 changes, and next
  steps. Click a node for its details. *Left to right* switches the chart to run top down.

  | Node details | Top down |
  |---|---|
  | ![A selected node with its gem art, stats and connections](docs/screenshots/flow-inspector.webp) | ![The same chart running top to bottom](docs/screenshots/flow-top-down.webp) |

- **poe2db cards.** Every skill, support, unique and mechanic snapshotted from poe2db (the Codex) is linked
  wherever it is mentioned. Hover for its in-game tooltip, stamped with the game version it came from; after
  1.0, changed lines are marked.

  ![Hovering Flame Breath shows its poe2db tooltip card](docs/screenshots/hover-card.webp)

- **Counsel.** Chat with the analyst running in this folder. It can see the board, search the web, import
  the passive tree and edit this app. Page changes appear live.
- **Copy and paste.** Without Claude Code or Codex, Analyse and Counsel open a dialog: copy the prompt, drag
  the screenshots into any chat site, paste the reply back.

  ![The copy-and-paste dialog: prompt, screenshots to attach, and a box for the reply](docs/screenshots/copy-paste.webp)

- **Passive Tree.** A light viewer for imported trees: search by keyword, click to allocate. Import from
  Path of Building data, a URL or a file.
- **Range.** A top-down sandbox in metres: your Presence, minions in and out of it, minions' own Presence,
  and skill areas such as explosion size. Drag things about; type in tooltip numbers.

  | Passive tree | Range |
  |---|---|
  | ![The passive tree viewer](docs/screenshots/passive-tree.webp) | ![Presence and an explosion radius with minions and enemies](docs/screenshots/range.webp) |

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
`PORT` (default 4712), `CLAUDE_BIN` / `CODEX_BIN` (paths, if not on PATH), `LOOM_MODEL` (Claude model),
`LOOM_CODEX_MODEL` (Codex model), `LOOM_CODEX_ARGS` (extra `codex exec` flags, e.g. web search if your
version supports it there), `LOOM_DATA` (data folder, default `./data`).

Everything you add is stored in `data/`. The server listens on 127.0.0.1 only.
