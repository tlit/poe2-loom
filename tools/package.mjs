#!/usr/bin/env node
// Build the standalone, shareable Loom for Windows: a folder (and zip) that runs with a double-click
// on a machine with nothing installed.
//
//   node tools/package.mjs                 clean copy: empty board, passive trees included
//   node tools/package.mjs --with-build    also include your board, images, analysis and Codex (not the chat)
//
// Output: dist/Loom/ and dist/Loom-<version>-win-x64.zip
// The package carries its own Node runtime (a copy of the one running this script). Loom.exe is a tiny
// launcher built from launcher/main.go when Go is installed; without Go the package gets Loom.cmd instead.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const withBuild = process.argv.includes('--with-build');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'Loom');
if (process.platform !== 'win32') { console.error('package: this builds the Windows package and must be run on Windows.'); process.exit(1); }

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const copy = (rel, opts = {}) => fs.cpSync(path.join(ROOT, rel), path.join(OUT, rel), { recursive: true, ...opts });

for (const f of ['server.mjs', 'package.json', 'CLAUDE.md', 'AGENTS.md', 'README.md', 'lib', 'public', 'tools', path.join('.claude', 'skills')]) copy(f);

// data: the app creates what it needs. Trees are public game data, so they always go in.
fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
if (fs.existsSync(path.join(ROOT, 'data', 'trees'))) copy(path.join('data', 'trees'));
if (withBuild) {
  const skip = new Set(['chat.json', 'status.json', 'build-index.json']);
  copy('data', { filter: (src) => !skip.has(path.basename(src)) && !/\.(tmp|log|raw\.txt)$/.test(src) });
}

// runtime
fs.mkdirSync(path.join(OUT, 'runtime'), { recursive: true });
fs.copyFileSync(process.execPath, path.join(OUT, 'runtime', 'node.exe'));
try {
  const r = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
  if (!r.ok) throw new Error(String(r.status));
  fs.writeFileSync(path.join(OUT, 'runtime', 'LICENSE-node.txt'), await r.text(), 'utf8');
} catch {
  fs.writeFileSync(path.join(OUT, 'runtime', 'LICENSE-node.txt'), `node.exe is Node.js ${process.version}, distributed under the MIT licence.\nFull text: https://github.com/nodejs/node/blob/${process.version}/LICENSE\n`, 'utf8');
}

// launcher
let launcher = 'Loom.exe';
try {
  execFileSync('go', ['build', '-ldflags', '-H=windowsgui -s -w', '-o', path.join(OUT, 'Loom.exe'), '.'], { cwd: path.join(ROOT, 'launcher'), stdio: 'pipe', env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' } });
} catch (e) {
  launcher = 'Loom.cmd';
  console.log(`Go is not available (${String(e.message).split('\n')[0]}): using Loom.cmd as the launcher.`);
  fs.writeFileSync(path.join(OUT, 'Loom.cmd'), '@echo off\r\ncd /d "%~dp0"\r\nstart "" /min runtime\\node.exe server.mjs --app\r\n', 'utf8');
}
fs.writeFileSync(path.join(OUT, 'Loom (with console).cmd'), '@echo off\r\ncd /d "%~dp0"\r\nruntime\\node.exe server.mjs --open\r\npause\r\n', 'utf8');

fs.writeFileSync(path.join(OUT, 'READ ME FIRST.txt'), [
  `Loom ${version}: a Path of Exile 2 build-stitching board`,
  '',
  'TO RUN',
  `  1. Unzip the whole Loom folder somewhere you can write to (Documents or Desktop is fine).`,
  `  2. Double-click ${launcher}. Loom opens in its own window. Close the window to quit.`,
  '     Windows may warn that the app is unrecognised (it is not code-signed): choose More info, then Run anyway.',
  '',
  'WHAT WORKS OUT OF THE BOX',
  '  The board (paste or drop screenshots, notes), the passive tree with search, the Range sandbox,',
  '  the Flow view of a saved analysis, and poe2db links with hover cards.',
  '',
  'ANALYSE AND COUNSEL: PICK WHO RUNS THEM (the menu at the top of the Counsel panel)',
  '  - Claude Code: needs a Claude Pro or Max plan (or an Anthropic API key). Install it from',
  '    https://claude.com/claude-code and sign in once by running "claude" in a terminal.',
  '  - Codex: needs a paid ChatGPT plan (or an OpenAI API key). Install it with "npm i -g @openai/codex"',
  '    (needs Node.js) and sign in once with "codex login".',
  '  - Copy and paste: needs nothing. Loom writes the prompt; you paste it, with the screenshots, into',
  '    any chat site (free claude.ai or ChatGPT is fine) and paste the reply back.',
  '  Restart Loom after installing Claude Code or Codex. Loom itself sends nothing anywhere except the',
  '  lookups you ask for (poe2db, poe.ninja, Path of Building tree data); the agent you pick talks to',
  '  its own company on your account.',
  '',
  'YOUR DATA',
  '  Everything you add lives in the data folder next to this file. Copy that folder to back up or',
  '  move your build. To update Loom, unzip the new version and copy your data folder into it.',
  '',
  'TROUBLE',
  '  Nothing opens: run "Loom (with console).cmd" and read what it prints. loom.log holds the last run.',
  '',
  'Loom is a fan-made tool. It is not affiliated with or endorsed by Grinding Gear Games.',
  'Passive tree data comes from the Path of Building Community project. The bundled runtime is Node.js (see runtime).',
  '',
].join('\r\n'), 'utf8');

// zip with Windows' own tar
const zip = path.join(DIST, `Loom-${version}-win-x64.zip`);
fs.rmSync(zip, { force: true });
execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', DIST, 'Loom'], { stdio: 'inherit' });

const size = (f) => `${(fs.statSync(f).size / 1048576).toFixed(1)} MB`;
console.log(`Packaged Loom ${version}${withBuild ? ' with your build' : ' (clean board)'}\n  folder: ${OUT}\n  zip:    ${zip} (${size(zip)})\n  launcher: ${launcher}`);
