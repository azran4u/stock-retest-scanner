// Entry filter page (#/entries, Eyal t457u): banner / tabs / rows with copy / large chart + drawing tools,
// desktop + iPad split view and the phone list -> stock flow (demo mode). Screenshots to OUT.
// Usage: node e2e_entries.mjs [baseURL] [outDir]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/stock-retest-scanner/app/';
const OUT = process.argv[3] || '/workspace/stages_shots/entries';
mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const ED = JSON.parse(readFileSync(new URL('../app/data/entries.json', import.meta.url)));
const tabOf = (r) => (r.status === 'missed' ? 'missed' : r.status === 'near' ? 'near' : r.side === 'long' ? 'long' : 'short');
const CNT = { long: 0, short: 0, missed: 0, near: 0 };
for (const r of ED.rows) CNT[tabOf(r)]++;
const TAB = ['long', 'short', 'missed', 'near'].find((t) => CNT[t] > 0);
const ROWS = ED.rows.filter((r) => tabOf(r) === TAB).sort((a, b) => a.dist_pct - b.dist_pct);

const run = async (name, vp, wide) => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: wide ? 1 : 2, hasTouch: name !== 'desktop', isMobile: name === 'phone', locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1');
  await page.evaluate(() => { localStorage.removeItem('srs-entries-ui'); localStorage.removeItem('srs-demo-stage-drawings'); });
  await page.goto(BASE + '?demo=1');
  await page.waitForTimeout(1500);
  ok(await page.locator('#entriesLink').count() === 1, `${name}: header has the כניסות link`);
  await page.goto(BASE + '?demo=1#/entries');
  await page.waitForSelector('.enbanner');
  await page.waitForTimeout(600);
  const ban = await page.locator('.enreg').innerText();
  ok(/SPY/.test(ban) && /QQQ/.test(ban) && /IWM/.test(ban), `${name}: banner shows SPY/QQQ/IWM stages (${ban.replace(/\s+/g, ' ')})`);
  ok(/Long (ON|OFF)/.test(ban) && /Short (ON|OFF)/.test(ban), `${name}: banner shows Long / Short ON/OFF`);
  const tabs = await page.$$eval('[data-entab]', (xs) => xs.map((x) => [x.dataset.entab, +(x.querySelector('.cnt')?.textContent || -1)]));
  ok(tabs.length === 4 && tabs.every(([t, n]) => n === CNT[t]), `${name}: 4 tabs with counts ${JSON.stringify(tabs)}`);
  await page.locator('.ensec summary').click();
  await page.waitForTimeout(200);
  ok(await page.locator('.entbl tbody tr').count() === ED.sectors.length, `${name}: sector table has ${ED.sectors.length} SPDR rows`);
  await page.locator('.ensec summary').click();
  await page.locator(`[data-entab="${TAB}"]`).click();
  await page.waitForTimeout(900);
  const lis = await page.$$eval('li[data-en]', (xs) => xs.map((x) => x.dataset.en));
  ok(lis.length === ROWS.length && lis[0] === ROWS[0].t, `${name}: tab ${TAB} lists ${lis.length} rows sorted by distance (first ${lis[0]})`);
  const cp = await page.locator('li[data-en] .cpy').first().getAttribute('data-copy');
  ok(/^(NYSE|NASDAQ|AMEX):[A-Z.]+$/.test(cp || ''), `${name}: copy button = EXCHANGE:TICKER (${cp})`);
  const nums = await page.locator('li[data-en] .ennums').first().innerText();
  ok(['SL%', 'R:R', 'לטריגר', '$Vol', 'RS', 'דוח', 'מניות'].every((k) => nums.includes(k)), `${name}: row shows entry / SL / SL% / target / R:R / dist / $vol / RS / earnings / shares`);
  if (TAB === 'near') ok(await page.locator('li[data-en] .enfails').count() > 0, `${name}: near/blocked rows list the failed rules`);
  await page.screenshot({ path: `${OUT}/${name}-list.png` });
  const T = ROWS[0].t;
  if (wide) {
    await page.waitForSelector('#enMain #stbigd canvas', { timeout: 10000 });
    ok(page.url().includes('#/entries/' + T), `${name}: split view opened the first row ${T}`);
    ok(await page.locator('#enSide').isVisible() && await page.locator('#enMain').isVisible(), `${name}: list (right) + chart (left) side by side`);
    const sb = await page.locator('#enSide').boundingBox(), mb = await page.locator('#enMain').boundingBox();
    ok(sb.x > mb.x, `${name}: list is on the right of the chart`);
  } else {
    ok(await page.locator('#enMain').count() === 0, `${name}: phone shows the list first`);
    await page.locator(`li[data-en="${T}"]`).click();
    await page.waitForSelector('#enMain #stbigd canvas', { timeout: 10000 });
    ok(await page.locator('#enBack').count() === 1, `${name}: stock page has a back-to-list link`);
  }
  await page.waitForTimeout(1200);
  for (const id of ['sttool-long', 'sttool-short', 'sttool-hline', 'streset', 'stdelline']) ok(await page.locator('#' + id).count() === 1, `${name}: tool ${id}`);
  const lbl = await page.$$eval('#stbigd svg.overlay text', (xs) => xs.map((e) => e.textContent || '').join(' | '));
  ok(/R:R/.test(lbl), `${name}: chart draws the trade bar with R:R`);
  const plan = await page.locator('.enplan').innerText();
  ok(plan.includes(ROWS[0].entry.toFixed(2)) && plan.includes(ROWS[0].sl.toFixed(2)), `${name}: plan shows entry $${ROWS[0].entry} / SL $${ROWS[0].sl}`);
  ok(await page.locator('.enchecks li').count() >= 6, `${name}: rule checks listed`);
  // horizontal line tool: tap on the chart -> saved (demo localStorage)
  await page.locator('#sttool-hline').click();
  const box = await page.locator('#stbigd').boundingBox();
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.3);
  await page.waitForTimeout(700);
  const saved = await page.evaluate(() => localStorage.getItem('srs-demo-stage-drawings') || '');
  ok(saved.includes('"line"') && saved.includes(T), `${name}: horizontal line saved for ${T}`);
  ok(await page.locator('#streset').isVisible(), `${name}: reset control visible after an edit`);
  await page.screenshot({ path: `${OUT}/${name}-chart.png` });
  // the detail panel scrolls (desktop / iPad: #enMain; phone: the page)
  if (wide) {
    const sc = await page.evaluate(() => { const m = document.getElementById('enMain'); m.scrollTop = 99999; return [m.scrollHeight > m.clientHeight, m.scrollTop > 0]; });
    ok(!sc[0] || sc[1], `${name}: chart panel scrolls or fits (${sc})`);
    const ls = await page.evaluate(() => { const m = document.querySelector('#enSide .enresults'); m.scrollTop = 600; return [m.scrollHeight, m.clientHeight, m.scrollTop]; });
    ok(ls[0] <= ls[1] || ls[2] > 0, `${name}: list scrolls (${ls})`);
  } else {
    await page.evaluate(() => window.scrollTo(0, 99999));
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => window.scrollY > 0), `${name}: stock page scrolls`);
  }
  await page.screenshot({ path: `${OUT}/${name}-panel.png` });
  await page.locator('#streset').scrollIntoViewIfNeeded();
  await page.locator('#streset').click();
  await page.waitForTimeout(500);
  if (!wide) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#enBack').click();
    await page.waitForSelector('li[data-en]');
    ok(true, `${name}: back to the list`);
  }
  // other tabs render (missed / blocked labels)
  for (const t of ['long', 'short', 'missed', 'near']) {
    await page.locator(`[data-entab="${t}"]`).click();
    await page.waitForTimeout(500);
    const n = await page.locator('li[data-en]').count();
    ok(n === CNT[t] || (n === 0 && CNT[t] === 0), `${name}: tab ${t} -> ${n} rows`);
    if (t === 'missed' && n) ok((await page.locator('li[data-en]').first().innerText()).includes('Missed Entry - Wait for Pullback'), `${name}: missed rows labelled`);
    if (t === 'long' && !n) ok(/לונג כבוי/.test(await page.locator('.enempty').innerText()) || ED.regime.long_on, `${name}: empty Long tab explains the market gate`);
  }
  await page.locator('[data-entab="near"]').click(); await page.waitForTimeout(500);
  if (ED.rows.some((r) => r.status === 'near' && r.gate_only)) ok(await page.locator('.badge.b-warn', { hasText: 'חסומה' }).count() > 0, `${name}: gate-only rows labelled blocked`);
  await page.screenshot({ path: `${OUT}/${name}-near.png` });
  // stages page still works after leaving
  await page.goto(BASE + '?demo=1#/stages');
  await page.waitForTimeout(1500);
  ok(await page.locator('.sttabs').count() > 0, `${name}: stages page renders after entries`);
  ok(errors.length === 0, `${name}: no page errors ${errors.join(' | ')}`);
  await browser.close();
};

await run('desktop', { width: 1440, height: 900 }, true);
await run('ipad', { width: 1024, height: 1366 }, true);
await run('ipad-land', { width: 1366, height: 1024 }, true);
await run('phone', { width: 390, height: 844 }, false);
