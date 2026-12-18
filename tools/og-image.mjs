// Makes the link-preview image (Open Graph / Twitter, 1200×630): a page of the fictitious English sample CV as the app
// typesets it, next to the plain text a résumé parser extracts from that same PDF (pdftotext, no layout mode: the order
// of the content stream), under the headline of site-strings/en.json. Writes assets/og-image-en.png (committed; the
// site build serves it under a content-hashed name).
// Usage: node tools/og-image.mjs        needs Playwright's Chromium, poppler (pdftotext, pdftoppm), Python 3 with Pillow
//   (palette PNG, to keep it small) and network access for any font the sample needs beyond the bundled ones (fetched
//   with curl, cached in .cache/og-fonts). Uses only the bundled sample data, which is fictitious.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root, strings, OG_IMAGE } from './site-pages.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const s = strings('en'), W = OG_IMAGE.width, H = OG_IMAGE.height;
const cache = join(root, '.cache', 'og-fonts'); mkdirSync(cache, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'pcv-og-'));
const run = (cmd, a, opts) => { const r = spawnSync(cmd, a, { maxBuffer: 64 << 20, ...opts }); if (r.status) throw new Error(`${cmd} failed: ${r.stderr}`); return r.stdout; };

const browser = await chromium.launch();
try {
  /* 1. The sample's PDF, built by the app (default layout) */
  const ctx = await browser.newContext();
  await ctx.route((u) => /^https?:/.test(u.href), async (route) => { // fonts from the CDN mirrors, through curl (proxy-aware)
    const url = route.request().url(), f = join(cache, createHash('sha1').update(url).digest('hex'));
    if (!existsSync(f) && spawnSync('curl', ['-fsSL', '--retry', '2', '-o', f, url]).status) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
    return route.fulfill({ body: readFileSync(f), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } });
  });
  await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
  const app = await ctx.newPage();
  await app.goto('file://' + join(root, 'index.html'));
  await app.waitForFunction(() => window.PCV && window.PCV.app);
  const b64 = await app.evaluate(async () => {
    const r = await PCV.pdf.build(PCV.model.sample('en'), { layout: 'default' });
    let bin = ''; for (const b of r.bytes) bin += String.fromCharCode(b); return btoa(bin);
  });
  await ctx.close();
  const pdf = join(tmp, 'sample.pdf'); writeFileSync(pdf, Buffer.from(b64, 'base64'));

  /* 2. What a parser reads (first page, content-stream order) and what a person sees */
  const text = run('pdftotext', ['-f', '1', '-l', '1', '-enc', 'UTF-8', pdf, '-']).toString('utf8');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 16);
  run('pdftoppm', ['-f', '1', '-l', '1', '-r', '96', '-png', '-singlefile', pdf, join(tmp, 'page')]);
  const pageImg = 'data:image/png;base64,' + readFileSync(join(tmp, 'page.png')).toString('base64');

  /* 3. The composition, in the app's look (fonts: the app's own Source Sans 3) */
  const fonts = JSON.parse(readFileSync(join(root, 'js', 'fonts.js'), 'utf8').match(/PCV\.FONTS = (\{.*\});/s)[1]);
  const face = (w, key) => `@font-face{font-family:"PCV Sans";font-weight:${w};src:url(data:font/ttf;base64,${fonts[key]}) format("truetype")}`;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const [h1, h2] = s.headline.split(/(?<=\.) (?=Every)/);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${face(400, 'sans-regular')}${face(600, 'sans-semibold')}
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;overflow:hidden;background:#f4f2ee;color:#1d2026;font-family:"PCV Sans",sans-serif;position:relative}
.brand{position:absolute;left:56px;top:40px;font-size:30px;font-weight:600;display:flex;align-items:center;gap:12px}
.brand b{color:#1f5f6b;font-family:Georgia,serif;font-size:38px;font-weight:400}
h1{position:absolute;left:56px;top:92px;width:1100px;font-size:43px;line-height:1.08;font-weight:600;letter-spacing:-.5px}
h1 span{color:#1f5f6b}
.paper{position:absolute;left:56px;top:222px;width:430px;height:420px;background:#fff;border-radius:8px 8px 0 0;box-shadow:0 6px 28px rgba(0,0,0,.16);overflow:hidden}
.paper img{width:430px;display:block}
.arrow{position:absolute;left:506px;top:390px;width:64px;height:64px;border-radius:50%;background:#1f5f6b;color:#fff;font-size:36px;display:grid;place-items:center}
.text{position:absolute;left:590px;top:222px;width:554px;height:420px;background:#fff;border:2px solid #1f5f6b;border-bottom:0;border-radius:8px 8px 0 0;padding:16px 22px;overflow:hidden}
.label{font-size:20px;font-weight:600;color:#1f5f6b;margin-bottom:10px;display:flex;justify-content:space-between}
.label i{font-style:normal;background:#e9f1f2;border-radius:99px;padding:0 12px}
pre{font-family:"JetBrains Mono","DejaVu Sans Mono",monospace;font-size:16.5px;line-height:1.42;white-space:pre;color:#1d2026}
pre em{font-style:normal;color:#8a909b}
</style></head><body>
<div class="brand"><b>¶</b>${esc(s.name)}</div>
<h1>${esc(h1)}<br><span>${esc(h2)}</span></h1>
<div class="paper"><img src="${pageImg}" alt=""></div>
<div class="arrow">→</div>
<div class="text"><div class="label">What résumé software reads <i>✓ in reading order</i></div><pre>${lines.map((l, i) => `<em>${String(i + 1).padStart(2)}</em>  ${esc(l.length > 46 ? l.slice(0, 45) + '…' : l)}`).join('\n')}</pre></div>
</body></html>`;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent(html); await page.evaluate(() => document.fonts.ready);
  const raw = join(tmp, 'og.png'); await page.screenshot({ path: raw });

  /* 4. A palette PNG (a fraction of the size, no visible change for flat colours and text) */
  const out = join(root, OG_IMAGE.file); mkdirSync(join(root, 'assets'), { recursive: true });
  run('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGB").quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(sys.argv[2], optimize=True)', raw, out]);
  console.log(`${OG_IMAGE.file}: ${W}×${H}, ${(readFileSync(out).length / 1024).toFixed(0)} KB; extracted lines:\n  ` + lines.join('\n  '));
} finally {
  await browser.close(); rmSync(tmp, { recursive: true, force: true });
}
