// Unit tests for the pure data-layer modules, run in headless Chromium against the real app (file://).
// Usage: node tests/unit.mjs
// Each test body is serialised and runs in the page, with window.PCV available plus assert(cond, msg) and
// eq(a, b, msg) (deep equality via JSON). Tests do not build PDFs, so no fonts are needed.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const tests = [];
const test = (name, fn) => tests.push({ name, fn: fn.toString() });

test('model sample loads', () => eq(PCV.model.sample('en').basics.name.length > 0, true));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* first-visit welcome would cover the UI */ }
});
await page.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html')));
await page.waitForFunction(() => window.PCV && window.PCV.app);

let failures = 0;
for (const t of tests) {
  const err = await page.evaluate(async ({ fn }) => {
    const { PCV } = window;
    const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
    const eq = (a, b, m) => {
      const x = JSON.stringify(a), y = JSON.stringify(b);
      if (x !== y) throw new Error((m ? m + ': ' : '') + 'expected ' + y + ', got ' + x);
    };
    try { await new Function('PCV', 'assert', 'eq', 'return (' + fn + ')()')(PCV, assert, eq); return null; }
    catch (e) { return String((e && e.message) || e); }
  }, { fn: t.fn });
  if (err) { failures++; console.log('  ✗ ' + t.name + ': ' + err); } else console.log('  ✓ ' + t.name);
}
await browser.close();
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log('\nALL PASSED');
