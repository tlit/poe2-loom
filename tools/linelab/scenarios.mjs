// Line lab scenarios: small analyses built to stress one thing each about how Flow draws its lines, plus the
// real builds (main and every variant), which run.mjs adds itself. Each scenario is { name, why, analysis }.
import fs from 'node:fs';
const node = (id, type = 'mechanic', label) => ({ id, label: label || id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), type, era: 'one', summary: `${type} card for the line lab` });
const edge = (from, to, kind = 'enables', label) => ({ from, to, kind, ...(label ? { label } : {}) });
const make = (name, why, nodes, edges, groups = []) => ({ name, why, analysis: { title: `Line lab: ${name}`, verdict: why, nodes, edges, groups } });

// a seeded random source, so the dense scenario is the same every run
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

export const SCENARIOS = [
  make('chain', 'A straight chain: every link should be one straight line.',
    ['a', 'b', 'c', 'd'].map((i) => node(i, 'skill')), [edge('a', 'b'), edge('b', 'c'), edge('c', 'd')]),

  make('fan-out', 'One card feeding six: the lines leave one side, so they need their own lanes from the port.',
    [node('source', 'skill'), ...[1, 2, 3, 4, 5, 6].map((i) => node(`t${i}`, 'mechanic'))],
    [1, 2, 3, 4, 5, 6].map((i) => edge('source', `t${i}`, i % 2 ? 'enables' : 'scales'))),

  make('fan-in', 'Six cards feeding one: the lines meet one side, so they must arrive spaced and never cross.',
    [...[1, 2, 3, 4, 5, 6].map((i) => node(`s${i}`, 'support')), node('payoff', 'payoff')],
    [1, 2, 3, 4, 5, 6].map((i) => edge(`s${i}`, 'payoff', i % 3 ? 'scales' : 'triggers'))),

  make('skips', 'Long links over a chain: they must go round the cards between, in lanes of their own.',
    ['a', 'b', 'c', 'd', 'e'].map((i) => node(i, 'skill')),
    [edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('d', 'e'), edge('a', 'e', 'scales', 'long way round'), edge('a', 'd', 'triggers'), edge('b', 'e', 'sustains')]),

  make('diamond', 'Splits and joins with a cross link: few crossings, no almost-straight lines.',
    ['top', 'left', 'right', 'bottom', 'tail'].map((i) => node(i, 'mechanic')),
    [edge('top', 'left'), edge('top', 'right'), edge('left', 'bottom'), edge('right', 'bottom'), edge('left', 'right', 'triggers'), edge('bottom', 'tail', 'scales')]),

  make('two-way', 'Two cards that feed each other, plus a third: the pair must not tangle at their ports.',
    [node('engine', 'skill'), node('fuel', 'resource'), node('spark', 'support'), node('loop', 'payoff')],
    [edge('engine', 'fuel', 'sustains', 'flat Life'), edge('fuel', 'engine', 'enables', 'feeds back'), edge('spark', 'engine', 'triggers'), edge('engine', 'loop', 'scales'), edge('fuel', 'loop', 'scales')]),

  make('backward', 'Links that run against the flow: routed round, never through cards.',
    ['a', 'b', 'c', 'd'].map((i) => node(i, 'skill')),
    [edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('d', 'a', 'conflicts', 'fights it'), edge('c', 'a', 'sustains')]),

  make('group-skip', 'A link inside a group that skips a card: it must stay inside its group.',
    [node('in', 'gear'), ...['a', 'b', 'c', 'd'].map((i) => node(i, 'mechanic')), node('out', 'payoff')],
    [edge('in', 'a'), edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('a', 'c', 'scales', 'skips one'), edge('a', 'd', 'triggers'), edge('d', 'out', 'scales')],
    [{ id: 'g', label: 'The loop', note: 'lab group', nodes: ['a', 'b', 'c', 'd'] }]),

  make('groups', 'Groups side by side with links between and past them: no corner cuts, no hugging the rims.',
    ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'x', 'y', 'z'].map((i) => node(i, i[0] === 'a' ? 'skill' : i[0] === 'b' ? 'resource' : 'mechanic')),
    [edge('x', 'a1'), edge('a1', 'a2'), edge('a2', 'a3'), edge('x', 'b1'), edge('b1', 'b2'), edge('b2', 'b3'), edge('a2', 'b3', 'triggers', 'across'), edge('b1', 'a3', 'sustains'),
      edge('c1', 'c2'), edge('x', 'c1'), edge('a3', 'z', 'scales'), edge('b3', 'z', 'scales'), edge('c2', 'z'), edge('y', 'z', 'conflicts', 'only physical'), edge('x', 'y')],
    [{ id: 'ga', label: 'Group A', note: 'lab', nodes: ['a1', 'a2', 'a3'] }, { id: 'gb', label: 'Group B', note: 'lab', nodes: ['b1', 'b2', 'b3'] }, { id: 'gc', label: 'Group C', note: 'lab', nodes: ['c1', 'c2'] }]),

  make('crowded-side', 'Eight cards in one column all feeding two targets: crowded sides, many lanes.',
    [...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => node(`m${i}`, 'passive')), node('hit', 'payoff'), node('dot', 'payoff')],
    [1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [edge(`m${i}`, 'hit', 'scales'), ...(i % 2 ? [edge(`m${i}`, 'dot', 'enables')] : [])])),

  make('labels', 'Long labels on short links: they split, and never cover cards or each other.',
    ['a', 'b', 'c'].map((i) => node(i, 'skill')),
    [edge('a', 'b', 'enables', 'more slots, shorter lockout'), edge('b', 'c', 'scales', 'Remnant pickup (Physical?)'), edge('a', 'c', 'triggers', 'a really quite long connector label that goes on')]),
];

// a dense random build: what a busy real analysis looks like
{
  const r = rng(7);
  const types = ['skill', 'support', 'gear', 'passive', 'mechanic', 'resource', 'defence'];
  const nodes = Array.from({ length: 22 }, (_, i) => node(`n${i}`, i > 18 ? 'payoff' : types[Math.floor(r() * types.length)]));
  const kinds = ['enables', 'scales', 'triggers', 'sustains', 'converts', 'requires'];
  const edges = [], seen = new Set();
  while (edges.length < 38) {
    const a = Math.floor(r() * 19), b = a + 1 + Math.floor(r() * Math.min(6, 21 - a));
    if (b > 21 || seen.has(`${a}>${b}`)) continue;
    seen.add(`${a}>${b}`);
    edges.push(edge(`n${a}`, `n${b}`, kinds[Math.floor(r() * kinds.length)], r() < 0.3 ? ['more damage', 'feeds it', 'on hit', 'charges'][Math.floor(r() * 4)] : undefined));
  }
  edges.push(edge('n20', 'n3', 'conflicts', 'clashes'));
  const groups = [{ id: 'g1', label: 'Engine', note: 'lab', nodes: ['n0', 'n1', 'n2', 'n4'] }, { id: 'g2', label: 'Sustain', note: 'lab', nodes: ['n6', 'n7', 'n9'] }, { id: 'g3', label: 'Defence', note: 'lab', nodes: ['n11', 'n12', 'n14', 'n15'] }];
  SCENARIOS.push(make('dense', 'A busy random build (seeded): the overall look under load.', nodes, edges, groups));
}

// Frozen copies of real charts that once showed a fault, so the case stays in the lab after the build changes.
// port-run (2026-12-09, Repulsion variant, top down): a port nudged onto the lane of its second stretch left the
// first stretch behind, so manifestations>withered stepped 7px off its lane and back ('needless jog').
{
  const fixture = (file) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8'));
  const a = fixture('port-run.json');
  SCENARIOS.push(make('port-run', 'A real chart where a nudged port left its straight run behind: every link should keep one lane where it can.', a.nodes, a.edges, a.groups));
}
