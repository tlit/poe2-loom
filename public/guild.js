// The Guild library: lists every round's builds from /api/guild, with what the critics said, and lets the player
// copy a build as text, download them all, or make one a Loom variant (/api/guild/promote) and open it.
{
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = (x) => (typeof x === 'number' ? x.toFixed(1) : '–');
  const list = (xs, cls = '') => (xs?.length ? `<ul class="${cls}">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  let data = { rounds: [] };
  const open = new Set();

  const toast = (t) => { const el = $('#toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => { el.style.display = 'none'; }, 3200); };

  function asText(b) {
    const x = b.build;
    return [
      `${x.title}`, `Guild round ${b.round}, by ${b.personaName}; critic score ${num(b.score)}/10`, '', x.pitch, '',
      `${x.class}, ${x.ascendancy}`,
      ...(x.ascendancyPath?.length ? ['', 'Ascendancy path:', ...x.ascendancyPath.map((a) => `${a.order}. ${a.node}: ${a.why}`)] : []),
      '', `Engine: ${x.engine}`, '', 'Skills:', ...(x.skills || []).map((s) => `- ${s.name}${s.set ? ` (set ${s.set})` : ''} [${s.role}]: ${(s.supports || []).join(', ')}${s.why ? `. ${s.why}` : ''}`),
      '', 'Gear:', ...(x.gear || []).map((g) => `- ${g.slot}: ${g.name}${g.why ? `. ${g.why}` : ''}`),
      '', 'Tree keywords:', ...(x.keywords || []).map((k) => `- ${k.keyword}${k.nodes?.length ? ` (${k.nodes.join(', ')})` : ''}`),
      '', 'Defences:', ...(x.defences || []).map((d) => `- ${d}`),
      '', `Levelling: ${x.progression?.levelling || ''}`, `Early maps: ${x.progression?.earlyMaps || ''}`, `Endgame: ${x.progression?.endgame || ''}`,
      '', `Playstyle: ${x.playstyle || ''}`, '', 'Risks:', ...(x.risks || []).map((r) => `- ${r}`),
      '', 'What the critics said:', ...b.reviews.map((r) => `- ${r.critic} (${r.overall}/10): ${r.comment}`),
    ].join('\n');
  }

  function card(b) {
    const x = b.build, isOpen = open.has(b.id);
    const kind = b.group === 'mvp' ? '<span class="chip mvp">MVP</span>' : b.kind === 'noob' ? '<span class="chip noob">newcomer</span>' : '<span class="chip">streamer archetype</span>';
    const wrong = b.reviews.reduce((n, r) => n + r.wrong.length, 0);
    const body = isOpen ? `<div class="body"><div>
      <h3>Engine</h3><p>${esc(x.engine)}</p>
      ${x.ascendancyPath?.length ? `<h3>Ascendancy path</h3><ol class="asc">${x.ascendancyPath.map((a) => `<li><b>${esc(a.node)}</b>: ${esc(a.why)}</li>`).join('')}</ol>` : `<h3>Ascendancy</h3><p>${esc(x.ascendancy)}</p>`}
      <h3>Skills</h3>${(x.skills || []).map((s) => `<div class="sk"><b>${esc(s.name)}</b> <span class="dim">${esc(s.role)}${s.set ? ` · set ${esc(s.set)}` : ''}</span><div class="sup">${esc((s.supports || []).join(' · '))}</div>${s.why ? `<div class="why">${esc(s.why)}</div>` : ''}</div>`).join('')}
      <h3>Gear</h3><ul>${(x.gear || []).map((g) => `<li><span class="dim">${esc(g.slot)}</span> <b style="color:${g.required ? 'var(--unique)' : 'var(--gold-hi)'};font-weight:600">${esc(g.name)}</b>${g.why ? ` <span class="dim">· ${esc(g.why)}</span>` : ''}</li>`).join('')}</ul>
      <h3>Tree keywords</h3><ul>${(x.keywords || []).map((k) => `<li class="mod">${esc(k.keyword)}${k.nodes?.length ? ` <span class="dim">(${esc(k.nodes.join(', '))})</span>` : ''}</li>`).join('')}</ul>
      <h3>Defences</h3>${list(x.defences)}
      <h3>Progression</h3><p><b class="dim">Levelling</b> ${esc(x.progression?.levelling)}</p><p><b class="dim">Early maps</b> ${esc(x.progression?.earlyMaps)}</p><p><b class="dim">Endgame</b> ${esc(x.progression?.endgame)}</p>
      <h3>Playstyle</h3><p>${esc(x.playstyle)}</p>
      <h3>Risks</h3>${list(x.risks)}
      <h3>Evidence</h3><ul class="ev">${(x.evidence || []).map((e) => `<li><span class="rank">${esc(e.rank)}</span>${esc(e.claim)} <span class="dim">· ${esc(e.source)}</span></li>`).join('')}</ul>
    </div><div>
      ${x.inCharacter ? `<h3>In their words</h3><p style="font:italic 16px/1.45 var(--prose);color:#b0763c">${esc(x.inCharacter)}</p>` : ''}
      <h3>What the critics said</h3>
      ${b.reviews.map((r) => `<div class="rv"><div class="who"><span>${esc(r.critic)}</span><span>${esc(r.overall)}/10</span></div>${r.comment ? `<p class="dim">${esc(r.comment)}</p>` : ''}${list(r.plaudits, 'pl')}${list(r.criticisms, 'cr')}${list(r.suggestions, 'sg')}${r.wrong.map((w) => `<div class="wr">Fact-check, wrong: ${esc(w.claim)}. ${esc(w.note)}</div>`).join('')}</div>`).join('') || '<p class="dim">No critiques yet.</p>'}
      <div class="acts">
        ${b.variant ? `<button class="btn primary" data-act="openvar" data-id="${esc(b.variant)}">Open its variant</button>` : `<button class="btn primary" data-act="promote" data-round="${b.round}" data-persona="${esc(b.persona)}" title="Copy this build into a new Loom variant with its plan and the critics' notes on the Scrapbook">Make it a variant</button>`}
        <button class="btn" data-act="copy" data-id="${esc(b.id)}">Copy as text</button>
      </div>
    </div></div>` : '';
    return `<article class="card${isOpen ? ' open' : ''}" id="b-${esc(b.id)}">
      <button class="ch" data-act="toggle" data-id="${esc(b.id)}" aria-expanded="${isOpen}"><div class="t">${esc(x.title)}</div>
        <div class="p"><span>${esc(b.personaName)} · ${esc(String(x.class || '').split(/[.(]/)[0])}, ${esc(String(x.ascendancy || '').split(/[.(,:]/)[0])}</span><span class="s">${num(b.score)}<small>/10</small></span></div></button>
      ${isOpen ? '' : `<div class="pitch">${esc(x.pitch)}</div>`}
      <div class="chips"${isOpen ? ' style="padding-top:10px"' : ''}><span class="chip">round ${b.round}</span>${kind}${b.variant ? '<span class="chip var">variant</span>' : ''}${wrong ? `<span class="chip" style="color:var(--bad)">${wrong} wrong fact-check${wrong === 1 ? '' : 's'}</span>` : ''}<span class="chip">${esc(x.budget || '')} budget</span></div>
      ${body}</article>`;
  }

  function render() {
    const q = $('#q').value.trim().toLowerCase(), bySc = $('#sort').value === 'score';
    const match = (b) => !q || JSON.stringify([b.build, b.personaName]).toLowerCase().includes(q);
    const all = data.rounds.flatMap((r) => r.builds);
    $('#count').textContent = `${all.length} builds from ${data.rounds.length} rounds, newest first`;
    if (!all.length) { $('#main').innerHTML = '<p class="empty">The Guild has not made any builds yet. Run node tools/guild.mjs round.</p>'; return; }
    if (bySc) {
      const bs = all.filter(match).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
      $('#main').innerHTML = `<div class="grid">${bs.map(card).join('') || '<p class="empty">Nothing matches.</p>'}</div>`;
      return;
    }
    $('#main').innerHTML = data.rounds.map((r) => {
      const bs = r.builds.filter(match);
      if (!bs.length) return '';
      const kind = r.seed ? `seeded from ${r.seed}` : r.revise ? 'revisions' : 'new builds';
      return `<section class="round"><div class="rhead"><h2>Round ${r.n}</h2><span class="meta">${kind} · ${r.builds.length} builds${r.startedAt ? ` · ${new Date(r.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</span>${r.report ? `<a class="btn" href="${esc(r.report)}" target="_blank" rel="noopener">Illustrated report</a>` : ''}</div>
        ${r.theme ? `<p class="theme">${esc(r.theme.length > 420 ? `${r.theme.slice(0, 420)}…` : r.theme)}</p>` : ''}
        <div class="grid">${bs.map(card).join('')}</div></section>`;
    }).join('') || '<p class="empty">Nothing matches.</p>';
  }

  async function load() {
    try { data = await (await fetch('/api/guild', { cache: 'no-store' })).json(); } catch { $('#main').innerHTML = '<p class="empty">Could not reach Loom.</p>'; return; }
    const want = decodeURIComponent(location.hash.replace(/^#b-/, ''));
    if (want && !open.size) open.add(want);
    render();
    if (want) document.getElementById(`b-${want}`)?.scrollIntoView();
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const find = (id) => data.rounds.flatMap((r) => r.builds).find((b) => b.id === id);
    if (el.dataset.act === 'toggle') { const id = el.dataset.id; open.has(id) ? open.delete(id) : open.add(id); render(); document.getElementById(`b-${id}`)?.scrollIntoView({ block: 'nearest' }); }
    if (el.dataset.act === 'copy') { await navigator.clipboard.writeText(asText(find(el.dataset.id))); toast('Copied the build as text.'); }
    if (el.dataset.act === 'promote') {
      el.disabled = true;
      const r = await fetch('/api/guild/promote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ round: Number(el.dataset.round), persona: el.dataset.persona }) });
      const j = await r.json();
      if (!r.ok) { toast(j.error || 'Could not make the variant.'); el.disabled = false; return; }
      toast(`Made variant ${j.id}. Open it, then press Analyse to chart it.`);
      await load();
    }
    if (el.dataset.act === 'openvar') {
      const r = await fetch('/api/variants/switch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: el.dataset.id }) });
      if (!r.ok) { toast((await r.json()).error || 'Could not switch.'); return; }
      location.href = '/';
    }
  });
  $('#q').addEventListener('input', render);
  $('#sort').addEventListener('change', render);
  $('#dl').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `loom-guild-builds-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  load();
}
