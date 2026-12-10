# Loom: instructions for Codex

Read `CLAUDE.md` in this folder first: it is the house rulebook for any agent working on Loom, not only
Claude. Everything in it applies to you. Where it names Claude Code tools, use your own equivalents:

- **Read** (including reading screenshots in `data/images/`): open the file. Board screenshots are usually
  attached to an Analyse run already; open any that are not.
- **Glob / Grep**: list and search files in the shell (`rg` if installed).
- **Bash(node tools/...)**: run the same `node tools/*.mjs` commands in the shell. They are Loom's lookup
  tools for poe2db, poe.ninja and the passive tree. Run nothing else that reaches the network.
- **WebSearch / WebFetch**: use web search if it is enabled for you; otherwise rely on the tools above.
- **Edit / Write**: edit files in this folder. On an Analyse run, change nothing outside `data/`.

## Playbooks
`.claude/skills/*/SKILL.md` are step-by-step playbooks. When a task matches one, read it and follow it:
- `.claude/skills/grok-tree/SKILL.md`: import a passive tree, especially the 1.0 tree.
- `.claude/skills/ninja-meta/SKILL.md`: what other strong players run, from poe.ninja.
- `.claude/skills/codex-snapshot/SKILL.md`: snapshot the build's skills, supports and uniques from poe2db.
- `.claude/skills/guild/SKILL.md`: run the Guild, persona agents that invent and critique builds and learn from the feedback.

## Same limits
poe.ninja's build search is protected by bot verification: never try to get round it. Do not commit.
