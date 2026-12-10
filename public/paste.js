// Copy-and-paste mode: for players without Claude Code or Codex. Loom builds the whole prompt; the player
// copies it (and drags the screenshots) into any chat site, then pastes the reply back here.
import { api, h, $, toast } from './core.js';

const SITES = [['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app']];
let dlg;

async function copyImage(src) {
  try {
    const blob = await (await fetch(src)).blob();
    // the clipboard takes PNG everywhere, so convert anything else first
    const png = blob.type === 'image/png' ? blob : await new Promise((res) => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); c.toBlob(res, 'image/png'); };
      img.src = URL.createObjectURL(blob);
    });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Image copied. Paste it into the chat.', 'good');
  } catch (e) { toast(`Could not copy the image (${e.message}). Drag it into the chat instead.`, 'bad'); }
}

// kind: 'analyse' | 'chat'. Resolves true when a reply was saved.
// ask: { kind, index, note } to ask about one loose end; the server writes the message.
// about: what the message is about, if it was written under a pinned tip (see askAbout in chat.js).
export async function openPaste(kind, message = '', ask = null, about = null) {
  let data;
  try { data = await api('/api/paste/prompt', { method: 'POST', body: { kind, message, resolve: ask, about } }); } catch (e) { toast(e.message, 'bad'); return false; }

  dlg?.remove();
  const promptBox = h('textarea', { class: 'paste-prompt', readOnly: true, spellcheck: false, value: data.prompt });
  const replyBox = h('textarea', { class: 'paste-reply', spellcheck: false, placeholder: kind === 'analyse' ? 'Paste the whole reply here (the JSON block is enough)…' : 'Paste the reply here…' });
  const msg = h('p', { class: 'dlg-msg' });
  const imgs = kind === 'analyse' ? data.images : [];

  return new Promise((resolve) => {
    let saved = false;
    const close = () => { dlg.close(); dlg.remove(); dlg = null; resolve(saved); };
    let force = false;
    const drawBtn = h('button', { type: 'button', class: 'btn-gold small', onclick: () => submit() }, kind === 'analyse' ? 'Draw the reading' : 'Add to Counsel');
    const submit = async () => {
      msg.className = 'dlg-msg'; msg.textContent = 'Reading the reply…';
      try {
        const r = await api('/api/paste/reply', { method: 'POST', body: { kind, message, reply: replyBox.value, force, resolve: ask, about } });
        saved = true;
        if (kind === 'analyse' && r?.undo) toast('The reading is ready.', 'good', { label: 'Undo', run: async () => { try { await api('/api/analysis/undo', { method: 'POST' }); toast('The earlier reading is back.', 'good'); } catch (e) { toast(e.message, 'bad'); } } });
        else toast(kind === 'analyse' ? 'The reading is ready.' : 'Reply added to Counsel.', 'good');
        close();
      } catch (e) {
        msg.className = 'dlg-msg bad'; msg.textContent = e.message;
        if (e.data?.confirm || /would drop|already have/.test(e.message)) { force = true; msg.textContent = e.message + ' Press "Draw it anyway" to replace the reading (you can undo it).'; drawBtn.textContent = 'Draw it anyway'; }
      }
    };
    replyBox.addEventListener('input', () => { if (force) { force = false; drawBtn.textContent = kind === 'analyse' ? 'Draw the reading' : 'Add to Counsel'; } });
    replyBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });

    dlg = h('dialog', { class: 'dlg paste-dlg' },
      h('h3', {}, kind === 'analyse' ? 'Analyse by copy and paste' : 'Ask by copy and paste'),
      h('p', { class: 'paste-lede' }, 'You run this step yourself in any chat site: Loom writes the prompt, you bring back the reply. Free plans work; a model that can read images does best.'),
      h('ol', { class: 'paste-steps' },
        h('li', {},
          h('div', { class: 'paste-step-head' }, h('b', {}, 'Copy the prompt'),
            h('button', { type: 'button', class: 'btn-gold small', onclick: async () => {
              try { await navigator.clipboard.writeText(data.prompt); toast('Prompt copied.', 'good'); } catch { promptBox.select(); document.execCommand('copy'); toast('Prompt copied.', 'good'); }
            } }, 'Copy prompt')),
          promptBox,
          h('div', { class: 'paste-sites' }, 'Open a chat:', SITES.map(([name, url]) => h('a', { href: url, target: '_blank', rel: 'noopener' }, name)))),
        imgs.length ? h('li', {},
          h('div', { class: 'paste-step-head' }, h('b', {}, `Attach the ${imgs.length} screenshot${imgs.length === 1 ? '' : 's'}`)),
          h('p', { class: 'paste-hint' }, 'Drag each one into the chat, or click Copy and paste it there.'),
          h('div', { class: 'paste-imgs' }, imgs.map((im) => h('figure', {},
            h('img', { src: im.src, alt: im.label || im.file, title: im.label || im.file, draggable: true }),
            h('figcaption', {}, h('span', {}, im.label || im.file), h('button', { type: 'button', class: 'btn-mini', onclick: () => copyImage(im.src) }, 'Copy')))))) : null,
        h('li', {},
          h('div', { class: 'paste-step-head' }, h('b', {}, 'Paste the reply back')),
          replyBox)),
      msg,
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'btn-mini', onclick: close }, 'Cancel'),
        drawBtn));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (replyBox.value.trim()) { msg.className = 'dlg-msg'; msg.textContent = 'Your pasted reply is still here. Press Cancel to throw it away.'; return; }
      close();
    });
    document.body.append(dlg);
    dlg.showModal();
    promptBox.scrollTop = 0;
  });
}
