// Makes the link-preview images (Open Graph / Twitter, 1200×630), committed; the site build serves each under a
// content-hashed name:
//   assets/og-image-en.png          the app and the site's own pages: a page of the fictitious English sample CV as the
//                                   app typesets it, next to the plain text a résumé parser extracts from that same PDF
//                                   (pdftotext, no layout mode: the order of the content stream), under the headline of
//                                   site-strings/en.json
//   assets/og-image-<page>.png      each form page (FORM_PAGES): its ogImageText (in the page's language) next to the
//                                   first page of the fictitious sample in that page's layout, as the app typesets it
// Usage: node tools/og-image.mjs [en|<form page> …]     (default: all) needs Playwright's Chromium, poppler (pdftotext,
//   pdftoppm), Python 3 with Pillow (palette PNG, to keep it small) and network access for any font the samples need
//   beyond the bundled ones (fetched with curl, cached in .cache/og-fonts). Uses only the bundled sample data, which is
//   fictitious.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root, strings, formPage, ogImageFile, OG_IMAGE, FORM_PAGES } from './site-pages.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const s = strings('en'), W = OG_IMAGE.width, H = OG_IMAGE.height;
const cache = join(root, '.cache', 'og-fonts'); mkdirSync(cache, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'pcv-og-'));
const run = (cmd, a, opts) => { const r = spawnSync(cmd, a, { maxBuffer: 64 << 20, ...opts }); if (r.status) throw new Error(`${cmd} failed: ${r.stderr}`); return r.stdout; };
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['en', ...FORM_PAGES];
for (const t of targets) if (t !== 'en' && !FORM_PAGES.includes(t)) throw new Error(`unknown image ${t}: en or one of ${FORM_PAGES.join(', ')}`);
/** A file fetched once with curl (proxy-aware), cached in .cache/og-fonts. */
const fetched = (url) => {
  const f = join(cache, createHash('sha1').update(url).digest('hex'));
  if (!existsSync(f) && spawnSync('curl', ['-fsSL', '--retry', '2', '-o', f, url]).status) return null;
  return f;
};
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fonts = JSON.parse(readFileSync(join(root, 'js', 'fonts.js'), 'utf8').match(/PCV\.FONTS = (\{.*\});/s)[1]);
const face = (w, key) => `@font-face{font-family:"PCV Sans";font-weight:${w};src:url(data:font/ttf;base64,${fonts[key]}) format("truetype")}`;
/** The headline font of a form page in Japanese or Korean: Noto Sans JP / KR SemiBold (the app's CJK family, same package). */
function cjkFace(lang) {
  const pkg = { ja: 'noto-sans-jp', ko: 'noto-sans-kr' }[lang];
  if (!pkg) return '';
  const name = pkg.split('-').map((x) => x[0].toUpperCase() + x.slice(1)).join('').replace(/Jp$|Kr$/, (x) => x.toUpperCase());
  const f = fetched(`https://cdn.jsdelivr.net/npm/@expo-google-fonts/${pkg}@0.4.4/600SemiBold/${name}_600SemiBold.ttf`);
  if (!f) throw new Error('could not fetch the ' + pkg + ' font');
  return `@font-face{font-family:"PCV CJK";font-weight:600;src:url(data:font/ttf;base64,${readFileSync(f).toString('base64')}) format("truetype")}`;
}

const browser = await chromium.launch();
try {
  /* 1. The samples' PDFs, built by the app */
  const ctx = await browser.newContext();
  await ctx.route((u) => /^https?:/.test(u.href), async (route) => { // fonts from the CDN mirrors, through curl (proxy-aware)
    const f = fetched(route.request().url());
    if (!f) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
    return route.fulfill({ body: readFileSync(f), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } });
  });
  await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
  const app = await ctx.newPage();
  await app.goto('file://' + join(root, 'index.html'));
  await app.waitForFunction(() => window.PCV && window.PCV.app);
  /** The fictitious sample in a layout, typeset by the app (forms dated 2026-12-18, so the image does not change daily). */
  const samplePdf = async (layout, name) => {
    const b64 = await app.evaluate(async (layout) => {
      const m = PCV.model.sampleFor(layout);
      m.meta.polyglotcv.documentDate = '2026-12-18';
      const r = await PCV.pdf.build(m, { layout });
      let bin = ''; for (const b of r.bytes) bin += String.fromCharCode(b); return btoa(bin);
    }, layout);
    const f = join(tmp, name + '.pdf'); writeFileSync(f, Buffer.from(b64, 'base64')); return f;
  };
  /** Page 1 as a PNG data URL. */
  const pageImage = (pdf, name, dpi = 96) => {
    run('pdftoppm', ['-f', '1', '-l', '1', '-r', String(dpi), '-png', '-singlefile', pdf, join(tmp, name)]);
    return 'data:image/png;base64,' + readFileSync(join(tmp, name + '.png')).toString('base64');
  };
  /** Screenshot of the composition → a palette PNG (a fraction of the size, no visible change for flat colours and text). */
  const shoot = async (html, file) => {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await page.setContent(html); await page.evaluate(() => document.fonts.ready);
    const raw = join(tmp, 'og.png'); await page.screenshot({ path: raw }); await page.close();
    const out = join(root, file); mkdirSync(join(root, 'assets'), { recursive: true });
    run('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGB").quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(sys.argv[2], optimize=True)', raw, out]);
    return out;
  };

  for (const target of targets) {
    if (target !== 'en') {
      /* A form page: its headline next to page 1 of the sample in its layout */
      const f = formPage(target), pdf = await samplePdf(f.layout, target), img = pageImage(pdf, target, 110);
      const html = `<!DOCTYPE html><html lang="${f.lang}"><head><meta charset="utf-8"><style>
${face(400, 'sans-regular')}${face(600, 'sans-semibold')}${cjkFace(f.lang)}
*{box-sizing:border-box;margin:0}
body{width:${W}px;height:${H}px;overflow:hidden;background:#f4f2ee;color:#1d2026;font-family:"PCV Sans","PCV CJK",sans-serif;position:relative}
.brand{position:absolute;left:56px;top:44px;font-size:30px;font-weight:600;display:flex;align-items:center;gap:12px}
.brand b{color:#1f5f6b;font-family:Georgia,serif;font-size:38px;font-weight:400}
h1{position:absolute;left:56px;top:130px;width:560px;font-size:${f.lang === 'en' || f.lang === 'de' ? 50 : 46}px;line-height:1.22;font-weight:600;letter-spacing:-.3px;color:#1d2026;line-break:strict;overflow-wrap:anywhere}
.bar{position:absolute;left:56px;bottom:56px;width:72px;height:8px;border-radius:4px;background:#1f5f6b}
.paper{position:absolute;left:672px;top:44px;width:472px;height:600px;background:#fff;border-radius:8px 8px 0 0;box-shadow:0 6px 28px rgba(0,0,0,.16);overflow:hidden}
.paper img{width:472px;display:block}
</style></head><body>
<div class="brand"><b>¶</b>${esc(s.name)}</div>
<h1>${esc(f.p.ogImageText)}</h1>
<div class="bar"></div>
<div class="paper"><img src="${img}" alt=""></div>
</body></html>`;
      const out = await shoot(html, ogImageFile(target));
      console.log(`${ogImageFile(target)}: ${W}×${H}, ${(readFileSync(out).length / 1024).toFixed(0)} KB (${f.layout})`);
      continue;
    }
    const pdf = await samplePdf('default', 'sample');

    /* 2. What a parser reads (first page, content-stream order) and what a person sees */
    const text = run('pdftotext', ['-f', '1', '-l', '1', '-enc', 'UTF-8', pdf, '-']).toString('utf8');
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 16);
    const pageImg = pageImage(pdf, 'page');

    /* 3. The composition, in the app's look (fonts: the app's own Source Sans 3) */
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
    const out = await shoot(html, OG_IMAGE.file);
    console.log(`${OG_IMAGE.file}: ${W}×${H}, ${(readFileSync(out).length / 1024).toFixed(0)} KB; extracted lines:\n  ` + lines.join('\n  '));
  }
  await ctx.close();
} finally {
  await browser.close(); rmSync(tmp, { recursive: true, force: true });
}
