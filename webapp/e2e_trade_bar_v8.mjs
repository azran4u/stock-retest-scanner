// Trade-bar label layout (Eyal t458u) + entries side-list scroll (t459u).
// Screenshots: /workspace/stages_shots/v8/ — a short and a long, desktop / iPad / phone.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/stock-retest-scanner/app/';
const OUT = process.argv[3] || '/workspace/stages_shots/v8';
mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const ED = JSON.parse(readFileSync(new URL('../app/data/entries.json', import.meta.url)));
const SD = JSON.parse(readFileSync(new URL('../app/data/stages.json', import.meta.url)));
const shortT = (ED.rows.find((r) => r.side === 'short' && r.t === 'WAFD') || ED.rows.find((r) => r.side === 'short'))?.t;
const longT = (ED.rows.find((r) => r.side === 'long' && r.t === 'AES') || ED.rows.find((r) => r.side === 'long'))?.t;
const stLong = (SD.rows.find((r) => r.plan && r.plan.swing_low != null && (r.base || r.bo)) || SD.rows.find((r) => r.plan))?.t;
if (!shortT || !longT) { console.log('FAIL need a short and a long in entries.json'); process.exit(1); }

const inspect = async (page, sel) => page.evaluate((sel) => {
  const svg = document.querySelector(sel);
  if (!svg) return { ok: false, why: 'no svg' };
  const boxes = [...svg.querySelectorAll('rect')].filter((r) => {
    const f = r.getAttribute('fill') || '';
    return f.includes('38,166,154') || f.includes('239,83,80');
  });
  if (!boxes.length) return { ok: false, why: 'no position box' };
  const boxLeft = Math.min(...boxes.map((r) => +r.getAttribute('x')));
  const boxRight = Math.max(...boxes.map((r) => +r.getAttribute('x') + +r.getAttribute('width')));
  const labels = [...svg.querySelectorAll('g.plbl')].map((g) => {
    const rect = g.querySelector('rect'), text = g.querySelector('text');
    const rb = rect.getBoundingClientRect(), tb = text.getBoundingClientRect();
    const x = +rect.getAttribute('x'), w = +rect.getAttribute('width');
    return {
      txt: text.textContent, x, w,
      contained: tb.left >= rb.left - 1 && tb.right <= rb.right + 1 && tb.top >= rb.top - 2 && tb.bottom <= rb.bottom + 2,
      overCandles: x + 2 < boxLeft,
      onRight: x + w / 2 >= (boxLeft + boxRight) / 2 - 4 || x >= boxRight - 2,
      dir: text.getAttribute('direction'),
    };
  });
  const kinds = {
    rr: labels.some((l) => /R:R/.test(l.txt)),
    entry: labels.some((l) => /Sell-Stop|Entry|E \$/.test(l.txt)),
    sl: labels.some((l) => /^SL /.test(l.txt)),
    tp: labels.some((l) => /^TP /.test(l.txt)),
  };
  return { ok: labels.length >= 3 && labels.every((l) => l.contained && !l.overCandles) && kinds.rr && kinds.sl, boxLeft, boxRight, labels, kinds };
}, sel);

const shot = async (page, name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); };

const run = async (name, vp, wide) => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: name === 'desktop' ? 1 : 2, hasTouch: name !== 'desktop', isMobile: name === 'phone', locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1');
  await page.evaluate(() => { localStorage.removeItem('srs-entries-ui'); localStorage.removeItem('srs-demo-stage-drawings'); localStorage.removeItem('srs-stages-ui'); });

  // ---- short (entries) ----
  await page.goto(BASE + `?demo=1#/entries/${encodeURIComponent(shortT)}`);
  await page.waitForSelector((wide ? '#enMain ' : '') + '#stbigd canvas', { timeout: 12000 });
  await page.waitForTimeout(1200);
  if (!wide && await page.locator('li[data-en]').count() && !(await page.locator('#stbigd canvas').count())) {
    await page.locator(`li[data-en="${shortT}"]`).click();
    await page.waitForSelector('#stbigd canvas', { timeout: 12000 });
    await page.waitForTimeout(800);
  }
  const gS = await inspect(page, '#stbigd svg.overlay');
  ok(gS.ok, `${name}: SHORT ${shortT} labels ok (${JSON.stringify(gS).slice(0, 400)})`);
  await shot(page, `${name}-short-${shortT}`);

  // ---- long (entries) ----
  if (wide) {
    await page.goto(BASE + `?demo=1#/entries/${encodeURIComponent(longT)}`);
  } else {
    if (await page.locator('#enBack').count()) await page.locator('#enBack').click();
    await page.waitForSelector('li[data-en], [data-entab="long"]');
    await page.locator('[data-entab="long"]').click().catch(() => {});
    await page.waitForTimeout(400);
    if (!(await page.locator(`li[data-en="${longT}"]`).count())) {
      await page.locator('[data-entab="near"]').click();
      await page.waitForTimeout(400);
    }
    await page.locator(`li[data-en="${longT}"]`).click();
  }
  await page.waitForSelector('#stbigd canvas', { timeout: 12000 });
  await page.waitForTimeout(1200);
  const gL = await inspect(page, '#stbigd svg.overlay');
  ok(gL.ok, `${name}: LONG ${longT} labels ok (${JSON.stringify(gL).slice(0, 400)})`);
  await shot(page, `${name}-long-${longT}`);

  // ---- entries list scroll (near tab, last card) ----
  if (wide) {
    await page.locator('[data-entab="near"]').click();
    await page.waitForTimeout(600);
  } else {
    await page.locator('#enBack').click();
    await page.waitForSelector('li[data-en]');
    await page.locator('[data-entab="near"]').click();
    await page.waitForTimeout(600);
  }
  const lastT = await page.locator('#enSide li[data-en]').last().getAttribute('data-en');
  await page.locator('#enSide li[data-en]').last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const vis = await page.evaluate((lastT) => {
    const side = document.getElementById('enSide');
    const el = document.querySelector(`#enSide li[data-en="${CSS.escape(lastT)}"]`);
    if (!side || !el) return { ok: false };
    const sr = side.getBoundingClientRect(), er = el.getBoundingClientRect();
    return { ok: side.scrollHeight > side.clientHeight + 40 && er.bottom <= sr.bottom + 4 && er.top >= sr.top - 4, sh: side.scrollHeight, ch: side.clientHeight, st: side.scrollTop, lastT };
  }, lastT);
  ok(vis.ok, `${name}: last near card ${lastT} scrolled into view (${JSON.stringify(vis)})`);
  await shot(page, `${name}-entries-scrolled`);

  // ---- stages long (shared component) ----
  if (stLong && wide) {
    await page.goto(BASE + `?demo=1#/stages/${encodeURIComponent(stLong)}`);
    await page.waitForSelector('#stbig canvas', { timeout: 12000 });
    await page.waitForTimeout(1100);
    const gSt = await inspect(page, '#stbig svg.overlay');
    ok(gSt.ok, `${name}: stages LONG ${stLong} labels ok (${JSON.stringify(gSt).slice(0, 300)})`);
    await shot(page, `${name}-stages-long-${stLong}`);
  }
  ok(errors.length === 0, `${name}: no page errors ${errors.join(' | ')}`);
  await browser.close();
};

await run('desktop', { width: 1440, height: 900 }, true);
await run('ipad', { width: 1024, height: 1366 }, true);
await run('phone', { width: 390, height: 844 }, false);
