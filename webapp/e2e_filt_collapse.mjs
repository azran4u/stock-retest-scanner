// Collapsible stages filters (Eyal 2026-11-30): after any filter selection the chrome
// collapses to one compact bar so the first stock card sits in the top ~35% of the
// viewport, with no overlapping sticky layers. iPhone 390x844 + iPad, same on desktop.
// Usage: node e2e_filt_collapse.mjs [baseURL] [outDir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/stock-retest-scanner/app/';
const OUT = process.argv[3] || '/workspace/stages_shots/v9';
mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const assertCardInView = async (page, name) => {
  const info = await page.evaluate(() => {
    const vh = window.innerHeight;
    const card = document.querySelector('.stresults .stmini, .stresults li[data-st], .stresults [data-stshort], #stMain .stmini, .smain .stmini, .enresults li[data-en]');
    const layers = [...document.querySelectorAll('#posbar, header.top, .stfilt, .stfilt-sum, .sttabs, .stfilters, .stsectors, .stboard-filters, .enbanner')].filter((el) => {
      if (el.hasAttribute('hidden')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 1;
    });
    const sticky = layers.filter((el) => /sticky|fixed/.test(getComputedStyle(el).position));
    const overlaps = [];
    for (let i = 0; i < sticky.length; i++) {
      for (let j = i + 1; j < sticky.length; j++) {
        if (sticky[i].contains(sticky[j]) || sticky[j].contains(sticky[i])) continue;
        const a = sticky[i].getBoundingClientRect(), b = sticky[j].getBoundingClientRect();
        const hit = a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        if (hit) overlaps.push([sticky[i].id || sticky[i].className, sticky[j].id || sticky[j].className]);
      }
    }
    let cardBox = null, cardVsFilt = [];
    if (card) {
      const c = card.getBoundingClientRect();
      cardBox = { top: Math.round(c.top), pct: +(c.top / vh).toFixed(3), t: card.getAttribute('data-stmini') || card.getAttribute('data-st') || card.getAttribute('data-en') };
      for (const el of layers) {
        if (el.contains(card) || card.contains(el)) continue;
        if (el.closest && (el.closest('.stresults') || el.closest('.enresults'))) continue;
        const a = el.getBoundingClientRect();
        const hit = a.left < c.right - 1 && a.right > c.left + 1 && a.top < c.bottom - 1 && a.bottom > c.top + 1;
        if (hit) cardVsFilt.push(el.id || String(el.className).slice(0, 80));
      }
    }
    return { overlaps, cardBox, cardVsFilt, vh, collapsed: !!document.querySelector('.stfilt.is-collapsed') };
  });
  ok(!!info.cardBox, `${name}: a stock card is rendered`);
  ok(info.cardBox && info.cardBox.pct <= 0.35, `${name}: first card ${info.cardBox && info.cardBox.t} top is within the first 35% of the viewport (top=${info.cardBox && info.cardBox.top}px / ${info.vh}, ${(info.cardBox && info.cardBox.pct * 100).toFixed(1)}%)`);
  ok(info.overlaps.length === 0, `${name}: no sticky filter layers overlap (${JSON.stringify(info.overlaps)})`);
  ok(info.cardVsFilt.length === 0, `${name}: no filter chrome overlaps the first card (${JSON.stringify(info.cardVsFilt)})`);
  return info;
};

const run = async (name, vp, touch) => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: !!touch, isMobile: name === 'phone', locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1');
  await page.evaluate(() => {
    localStorage.removeItem('srs-stages-ui');
    localStorage.removeItem('srs-stages-filt-collapsed');
    localStorage.removeItem('srs-entries-ui');
    localStorage.removeItem('srs-entries-filt-collapsed');
    localStorage.setItem('srs_posbar_collapsed', '1');
  });
  await page.goto(BASE + '?demo=1#/stages');
  await page.waitForSelector('.stfilt, [data-tab="bs"]');
  await page.waitForTimeout(600);
  ok(await page.locator('.stfilt.is-open, .stfilt-body:not([hidden])').count() > 0, `${name}: filters start expanded (no selection yet)`);
  ok(await page.locator('.stsec-note').count() === 0, `${name}: SPDR explanation is not in the filter block`);
  await page.screenshot({ path: `${OUT}/${name}-before.png`, animations: 'disabled' });

  // pick a sector (פיננסים / XLF) — auto-collapse
  const xlf = page.locator('a.stsec[data-sec="XLF"]');
  ok(await xlf.count() === 1, `${name}: XLF sector tile is on the strip`);
  await xlf.click();
  await page.waitForSelector('.stresults .stmini, .stfilt.is-collapsed');
  await page.waitForTimeout(500);
  ok(await page.locator('.stfilt.is-collapsed #stFiltTog').count() === 1, `${name}: selecting a sector auto-collapses the filters`);
  const sum = await page.locator('#stFiltTog').innerText();
  ok(/פיננסים|XLF/.test(sum) && /מניות/.test(sum), `${name}: compact bar summarizes the selection (${sum.replace(/\s+/g, ' ')})`);
  ok(await page.locator('#stFiltClear').isVisible(), `${name}: compact bar has a clear-filters button`);
  await assertCardInView(page, `${name}-after-sector`);
  await page.screenshot({ path: `${OUT}/${name}-after-sector.png`, animations: 'disabled' });

  // expand again, pick a setup chip, auto-collapse
  await page.locator('#stFiltTog').click();
  await page.waitForSelector('.stfilt.is-open, .stfilt-body:not([hidden])');
  await page.click('[data-bf="2a"]');
  await page.waitForTimeout(500);
  ok(await page.locator('.stfilt.is-collapsed').count() === 1, `${name}: selecting שלב 2a auto-collapses again`);
  const sum2 = await page.locator('#stFiltTog').innerText();
  ok(/2a|פריצה/.test(sum2), `${name}: compact bar includes the 2a filter (${sum2.replace(/\s+/g, ' ')})`);
  await assertCardInView(page, `${name}-after-2a`);
  await page.screenshot({ path: `${OUT}/${name}-after-selection.png`, animations: 'disabled' });

  // persist collapsed state across reload
  await page.reload();
  await page.waitForSelector('#stFiltTog, .stfilt');
  await page.waitForTimeout(700);
  ok(await page.locator('.stfilt.is-collapsed #stFiltTog').count() === 1, `${name}: collapsed state persists after reload`);

  // clear filters -> expands and returns to the default list
  await page.locator('#stFiltClear').click();
  await page.waitForSelector('.stfilt.is-open, .stfilt-body:not([hidden])', { timeout: 8000 });
  ok(/#\/stages/.test(page.url()), `${name}: clear stays on the stages page (${page.url()})`);
  ok(await page.locator('.stfilt.is-open, .stfilt-body:not([hidden])').count() > 0, `${name}: clear expands the filters again`);

  // stage tab also collapses
  await page.click('[data-tab="2"]');
  await page.waitForTimeout(400);
  ok(await page.locator('.stfilt.is-collapsed').count() === 1, `${name}: picking a stage tab auto-collapses`);
  await assertCardInView(page, `${name}-after-stage`);

  // entries page: banner collapses after a tab pick
  await page.goto(BASE + '?demo=1#/entries');
  await page.waitForSelector('.enbanner, #enFilt, [data-entab]');
  await page.waitForTimeout(500);
  await page.locator('[data-entab="near"]').click();
  await page.waitForTimeout(400);
  if (await page.locator('#enFilt').count()) {
    ok(await page.locator('#enFilt.is-collapsed, .enfilt.is-collapsed').count() === 1, `${name}: entries banner collapses after a tab pick`);
    const firstTop = await page.evaluate(() => {
      const el = document.querySelector('li[data-en]');
      return el ? el.getBoundingClientRect().top / window.innerHeight : 1;
    });
    ok(firstTop <= 0.45, `${name}: entries first card is high in the viewport (${(firstTop * 100).toFixed(1)}%)`);
  }
  ok(errors.length === 0, `${name}: no page errors ${errors.join(' | ')}`);
  await browser.close();
};

for (const [name, vp, touch] of [
  ['phone', { width: 390, height: 844 }, true],
  ['ipad', { width: 1024, height: 1366 }, true],
  ['desktop', { width: 1280, height: 900 }, false],
]) await run(name, vp, touch);
