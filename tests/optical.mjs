/* Optical spacing of a rendered PDF (used by tests/e2e.mjs): gaps measured on the page's pixels, not on box metrics.
 *
 * measure(pdf, dir) renders every page with pdftoppm (144 dpi, grey: 2 px per point) and reads the text lines' places with
 * pdftotext -bbox-layout. For each line it finds, inside the line's own box, the ink's top row and its baseline (the
 * lowest row at least half as dark as the line's darkest row: descenders are sparse, so they do not count); full-width
 * horizontal rules are rows inked across 80 % of the text width. → { pages: [{ lines, rules }], gap(a, b), lineOf(text) }:
 * gap(a, b) is from line a's baseline to the ink top of b (a line or a rule), in pixels — what the eye reads as the
 * space between two lines whatever their sizes, leading or descenders. */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const K = 2; // px per pt at 144 dpi
const INK = 235; // grey level below which a pixel is ink

function pgm(file) {
  const b = readFileSync(file);
  let i = 0; const tok = () => { while (/\s/.test(String.fromCharCode(b[i]))) i++; let s = ''; while (!/\s/.test(String.fromCharCode(b[i]))) s += String.fromCharCode(b[i++]); return s; };
  if (tok() !== 'P5') throw new Error('not a binary PGM: ' + file);
  const w = +tok(), h = +tok(); tok(); i++;
  return { w, h, px: b.subarray(i, i + w * h) };
}

export function measure(pdf, dir) {
  mkdirSync(dir, { recursive: true });
  const stem = join(dir, basename(pdf).replace(/\.pdf$/, ''));
  const r = spawnSync('pdftoppm', ['-r', String(72 * K), '-gray', pdf, stem]);
  if (r.status !== 0) throw new Error('pdftoppm failed: ' + r.stderr);
  const pngs = readdirSync(dir).filter((f) => f.startsWith(basename(stem) + '-') && f.endsWith('.pgm')).sort((a, c) => +/-(\d+)\.pgm$/.exec(a)[1] - +/-(\d+)\.pgm$/.exec(c)[1]);
  const xml = spawnSync('pdftotext', ['-bbox-layout', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout;
  const num = (s, k) => +new RegExp(`${k}="([\\d.]+)"`).exec(s)[1];
  const pages = xml.split('<page ').slice(1).map((pg, pi) => {
    const img = pgm(join(dir, pngs[pi])), dark = (x, y) => img.px[y * img.w + x] < INK;
    const pw = num(pg, 'width'), ph = num(pg, 'height');
    const lines = [...pg.matchAll(/<line (xMin[^>]*)>([\s\S]*?)<\/line>/g)].map(([, a, body]) => {
      const x0 = Math.floor(num(a, 'xMin') * K), x1 = Math.ceil(num(a, 'xMax') * K), y0 = Math.floor(num(a, 'yMin') * K), y1 = Math.min(img.h - 1, Math.ceil(num(a, 'yMax') * K));
      const text = [...body.matchAll(/<word[^>]*>([^<]*)<\/word>/g)].map((w) => w[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")).join(' ');
      const count = []; for (let y = y0; y <= y1; y++) { let c = 0; for (let x = x0; x <= x1; x++) if (dark(x, y)) c++; count.push(c); }
      const max = Math.max(...count), rows = count.map((c, i) => [c, y0 + i]).filter(([c]) => c > 0);
      if (!rows.length) return null;
      const base = count.map((c, i) => [c, y0 + i]).filter(([c]) => c >= max / 2).pop()[1];
      return { page: pi, text, x0: x0 / K, x1: x1 / K, top: rows[0][1], bottom: rows[rows.length - 1][1], base };
    }).filter(Boolean);
    // rules: rows inked across most of the text width (the page less 54 pt margins), not in the running footer
    const rx0 = Math.round(60 * K), rx1 = Math.round((pw - 60) * K), rules = [];
    for (let y = 0; y < Math.round((ph - 50) * K); y++) {
      let c = 0; for (let x = rx0; x < rx1; x++) if (dark(x, y)) c++;
      if (c >= 0.8 * (rx1 - rx0)) { const last = rules[rules.length - 1]; if (last && y - last.bottom <= 2) last.bottom = y; else rules.push({ page: pi, top: y, bottom: y, base: y, rule: true }); }
    }
    rules.forEach((rl) => (rl.base = rl.bottom));
    return { lines, rules };
  });
  const all = pages.flatMap((p) => p.lines);
  return {
    pages,
    /** The first line whose text starts with (a string) or matches (a RegExp) `t`. */
    lineOf(t) { const l = all.find((x) => (typeof t === 'string' ? x.text.replace(/^[–•]\s*/, '').startsWith(t) : t.test(x.text))); if (!l) throw new Error('no line ' + t); return l; },
    gap: (a, b) => b.top - a.base,
  };
}

/** The spread of a set of gaps: [min, max] and whether all lie within ±tol of one another's middle. */
export const spread = (gs, tol = 1) => { const lo = Math.min(...gs), hi = Math.max(...gs); return { lo, hi, ok: hi - lo <= 2 * tol + 1e-9 }; };
