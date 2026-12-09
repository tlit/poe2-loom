// Export: the Flow chart as a picture (PNG) or a drawing (SVG), self-contained, at full detail whatever the
// zoom. The chart's own nodes and lines are cloned into an SVG <foreignObject> with the page's styles and its
// pictures inlined, so the file looks like the chart on screen and needs nothing else to open.

const fileName = (name, ext) => `${String(name || 'build').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'build'}-flow.${ext}`;

function pageCss() {
  const out = [];
  for (const ss of document.styleSheets) {
    let rules;
    try { rules = ss.cssRules; } catch { continue; } // another site's sheet: not readable, and not ours
    for (const r of rules) out.push(r.cssText);
  }
  return out.join('\n');
}

// The page's web fonts come from Google Fonts, whose stylesheet the page cannot read; fetch it, keep the Latin
// faces and inline the font files, so the file keeps its small caps. Offline, the file falls back to Georgia.
async function fontCss() {
  const link = document.querySelector('link[href*="fonts.googleapis.com/css"]');
  if (!link) return '';
  try {
    const css = await (await fetch(link.href)).text();
    const blocks = css.split(/(?=\/\* [a-z-]+ \*\/)/).filter((b) => /^\/\* latin(-ext)? \*\//.test(b));
    const out = await Promise.all(blocks.map(async (b) => {
      const url = b.match(/url\((https:[^)]+)\)/)?.[1];
      return url ? b.replace(url, await asDataUrl(await (await fetch(url)).blob())) : '';
    }));
    return out.join('\n');
  } catch { return ''; }
}

const asDataUrl = (blob) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });

async function inlineImages(root) {
  const cache = new Map();
  await Promise.all([...root.querySelectorAll('img')].map(async (img) => {
    const src = img.getAttribute('src');
    if (!src || src.startsWith('data:')) return;
    try {
      if (!cache.has(src)) cache.set(src, fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject())).then(asDataUrl));
      img.setAttribute('src', await cache.get(src));
    } catch { img.remove(); }
  }));
}

// world: the live #flow-world; bounds: { x0, y0, w, h } in chart units; title: shown above the chart.
export async function chartSvg(world, bounds, title) {
  const pad = 48, head = title ? 64 : 0;
  const W = Math.ceil(bounds.w + pad * 2), H = Math.ceil(bounds.h + pad * 2 + head);
  const clone = world.cloneNode(true);
  clone.removeAttribute('id');
  clone.classList.remove('glide');
  clone.style.transform = `translate(${pad - (bounds.x0 || 0)}px, ${pad + head - (bounds.y0 || 0)}px)`;
  clone.querySelectorAll('[id]').forEach((el) => { if (el.id !== 'crayon') el.removeAttribute('id'); });
  clone.querySelectorAll('.dim, .lit, .selected').forEach((el) => el.classList.remove('dim', 'lit', 'selected'));
  await inlineImages(clone);
  const NS = 'http://www.w3.org/1999/xhtml';
  const frame = document.createElementNS(NS, 'div');
  frame.setAttribute('class', 'flow-canvas loom-export');
  const bs = getComputedStyle(document.body);
  frame.setAttribute('style', `position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#0b0a09;color:${bs.color};font-family:${bs.fontFamily.replace(/"/g, "'")};font-size:${bs.fontSize};line-height:${bs.lineHeight};`);
  if (title) {
    const t = document.createElementNS(NS, 'div');
    t.setAttribute('style', 'position:absolute;left:36px;top:22px;font:600 30px/1.1 var(--serif);font-variant:small-caps;letter-spacing:.06em;color:#d8b25a;text-shadow:0 1px 0 #000;');
    t.textContent = title;
    frame.append(t);
  }
  frame.append(clone);
  const css = ((await fontCss()) + '\n' + pageCss()).replace(/\]\]>/g, ''); // nothing may close the CDATA early
  const body = new XMLSerializer().serializeToString(frame);
  return {
    W, H,
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<style><![CDATA[${css}\n.loom-export .flow-world{transition:none!important}]]></style>` +
      `<foreignObject x="0" y="0" width="${W}" height="${H}">${body}</foreignObject></svg>`,
  };
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function exportChart(kind, world, bounds, title) {
  const { svg, W, H } = await chartSvg(world, bounds, title);
  if (kind === 'svg') { download(new Blob([svg], { type: 'image/svg+xml' }), fileName(title, 'svg')); return 'svg'; }
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  // twice the size for a sharp picture, but never past what a browser canvas can hold
  const scale = Math.min(2, Math.sqrt(64e6 / (W * H)), 16000 / W, 16000 / H);
  const c = document.createElement('canvas');
  c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.drawImage(img, 0, 0, W, H);
  const blob = await new Promise((ok, no) => { try { c.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/png'); } catch (e) { no(e); } });
  download(blob, fileName(title, 'png'));
  return 'png';
}

export { download as _download, fileName as _fileName };
