// The connection gate: Loom is no use until something can do the thinking, so the page waits behind this until
// the player has signed in to Claude Code or Codex (ChatGPT), or chosen copy-and-paste with any chat site.
// The server checks each sign-in (GET /api/connect); a Sign in button opens a terminal running the CLI's own
// sign-in, which finishes in the browser, and the gate notices by itself.
import { state, api, h, $, toast } from './core.js';

const ROUTES = [
  {
    id: 'claude', name: 'Claude', via: 'Claude Code', plan: 'Claude Pro or Max, or an Anthropic API key',
    install: 'npm install -g @anthropic-ai/claude-code', login: 'claude auth login',
    blurb: 'Analyse and Counsel run on your computer, read every screenshot themselves, look things up and can change Loom while you watch.',
  },
  {
    id: 'codex', name: 'ChatGPT', via: 'OpenAI Codex', plan: 'a paid ChatGPT plan, or an OpenAI API key',
    install: 'npm install -g @openai/codex', login: 'codex login',
    blurb: 'The same, run by OpenAI’s Codex with your ChatGPT account.',
  },
  {
    id: 'paste', name: 'Copy and paste', via: 'any chat site', plan: 'free plans work',
    blurb: 'No install. Loom writes each prompt; you paste it into Claude, ChatGPT or another chat site with the screenshots, and paste the reply back.',
  },
];

let gate = null, poll = 0, status = null, waiting = null;

function routeCard(r) {
  const st = r.id === 'paste' ? { installed: true, signedIn: true } : status?.[r.id] || {};
  const state_ = r.id === 'paste' ? 'ready' : !st.installed ? 'missing' : st.signedIn ? 'ready' : 'signed-out';
  const chip = { ready: r.id === 'paste' ? 'No account needed' : `Signed in${st.how ? ` · ${st.how}` : ''}`, missing: 'Not installed', 'signed-out': waiting === r.id ? 'Waiting for you to sign in…' : 'Not signed in' }[state_];
  const code = (txt) => h('div', { class: 'cx-code' }, h('code', {}, txt),
    h('button', { type: 'button', class: 'btn-mini', onclick: () => { navigator.clipboard?.writeText(txt); toast('Copied.'); } }, 'Copy'));
  let body;
  if (state_ === 'missing') {
    body = [h('p', { class: 'cx-step' }, 'Install it in a terminal (it needs Node.js), then press Check again:'), code(r.install)];
  } else if (state_ === 'signed-out') {
    body = [
      h('p', { class: 'cx-step' }, 'Sign in with your account. Loom opens a terminal running the sign-in, which carries on in your browser.'),
      h('div', { class: 'cx-actions' }, h('button', { type: 'button', class: 'btn-gold small', onclick: () => signIn(r) }, `Sign in to ${r.name}`)),
      h('p', { class: 'cx-alt' }, 'Or run it yourself:'), code(r.login),
    ];
  } else {
    body = [h('div', { class: 'cx-actions' }, h('button', { type: 'button', class: 'btn-gold small', onclick: () => choose(r) }, r.id === 'paste' ? 'Use copy and paste' : `Use ${r.name}`))];
  }
  // two parts, each a row shared across the cards, so the steps start level whatever the blurb's length
  return h('section', { class: `cx-route cx-${state_}`, dataset: { route: r.id } },
    h('div', { class: 'cx-top' },
      h('div', { class: 'cx-head' }, h('h3', {}, r.name), h('span', { class: 'cx-via' }, r.via)),
      h('span', { class: 'cx-chip' }, chip),
      h('p', { class: 'cx-blurb' }, r.blurb),
      h('p', { class: 'cx-plan' }, r.id === 'paste' ? 'Free chat plans work.' : `Needs ${r.plan}.`)),
    h('div', { class: 'cx-body' }, ...body));
}

function render() {
  if (!gate) return;
  $('.cx-routes', gate).replaceChildren(...ROUTES.map(routeCard));
}

async function check(fresh = true) {
  try { status = await api(`/api/connect${fresh ? '?fresh=1' : ''}`); } catch (e) { if (gate) toast(`Could not check the sign-ins: ${e.message}`, 'bad'); return gate ? status : null; }
  if (waiting && status[waiting]?.signedIn) { toast(`Signed in to ${ROUTES.find((r) => r.id === waiting).name}.`); waiting = null; }
  render();
  return status;
}

async function signIn(r) {
  waiting = r.id; render();
  try {
    const res = await api('/api/connect/sign-in', { method: 'POST', body: { agent: r.id } });
    if (!res.ok) toast(`Could not open a terminal (${res.error}). Run ${res.command || r.login} yourself.`, 'bad');
  } catch (e) { toast(e.message, 'bad'); }
}

async function choose(r) {
  try {
    const res = await api('/api/connect', { method: 'POST', body: { agent: r.id } });
    state.agent = res.status;
    close();
    toast(r.id === 'paste' ? 'Copy-and-paste mode: Analyse and Counsel will give you prompts to paste into a chat site.' : `Analyse and Counsel now run by ${r.via}.`);
    window.dispatchEvent(new CustomEvent('loom-connected'));
  } catch (e) { toast(e.message, 'bad'); check(); }
}

function close() {
  clearInterval(poll); poll = 0;
  gate?.remove(); gate = null;
  document.body.classList.remove('gated');
}

function open() {
  if (gate) return;
  gate = h('div', { class: 'cx-gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cx-title' },
    h('div', { class: 'cx-panel' },
      h('div', { class: 'cx-brand' }, h('span', { class: 'cx-mark', 'aria-hidden': 'true' }, '◆'), 'Loom'),
      h('h2', { id: 'cx-title' }, 'Connect an AI to begin'),
      h('p', { class: 'cx-lede' }, 'Loom reads your screenshots and stitches the build together with an AI you already use. Pick one: sign in to Claude or ChatGPT, or relay by copy and paste with any chat site.'),
      h('div', { class: 'cx-routes' }),
      h('div', { class: 'cx-foot' },
        h('span', {}, 'Loom checks again every few seconds. Your account stays with the provider: Loom never sees your password.'),
        h('button', { type: 'button', class: 'btn-mini', onclick: () => check(true) }, 'Check again'))));
  document.body.append(gate);
  document.body.classList.add('gated');
  render();
  poll = setInterval(() => { if (document.visibilityState === 'visible') check(true); }, 4000);
}

// Show the gate unless the chosen way of thinking is ready. Resolves once the player is through.
export async function requireConnection() {
  const st = await check(false);
  // a server that cannot say (one started before the gate existed) is not a reason to lock the player out
  if (!st) { toast('Loom needs a restart to check your AI sign-in: close it and start it again.', 'bad'); return; }
  if (st.ready) return;
  open();
  await new Promise((resolve) => window.addEventListener('loom-connected', resolve, { once: true }));
}
