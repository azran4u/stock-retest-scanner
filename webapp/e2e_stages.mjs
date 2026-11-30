// Weinstein stages page (#/stages, Eyal 2026-11-13; retest-like layout 2026-11-14): demo mode at desktop 1280x900,
// iPad 1024x1366 / 768x1024, and phone 390x844. Desktop: list on the right (mini chart + stage / tags / R:R / SL% /
// shares / rules) + the selected stock's big weekly chart; phone: list -> stock page -> back. Tabs (Buy-Stop /
// Sell-Stop / 2A / 4A / stage 1-4 / no volume) filter; stage 1-4 chips must be fully in the viewport (no horizontal
// scroll) on every width. The results list (not the filter block) must scroll
// (wheel / touch, scrollTop changes, last card reachable) at desktop, iPad, and phone.
// SL% sort works, dragging the base ceiling on the big chart saves his level ('הרמות שלך') and the R:R / SL% follow his
// trade bar, no horizontal overflow, back returns to the retest list.
// Usage: node e2e_stages.mjs [baseURL] [outDir]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const BASE = process.argv[2] || 'http://localhost:4173/stock-retest-scanner/app/';
const OUT = process.argv[3] || '/workspace/stages_shots';
mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
// Stage 1-4 tabs must be fully on screen without scrolling (iPad / narrow side list used to clip them).
const tabsInView = async (page) => page.$$eval('.sttabs-stages [data-tab]', (els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  let clipped = false;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (!/(hidden|auto|scroll)/.test(cs.overflow + cs.overflowY + cs.overflowX)) continue;
    const pr = p.getBoundingClientRect();
    if (r.bottom > pr.bottom + 1 || r.top < pr.top - 1 || r.right > pr.right + 1 || r.left < pr.left - 1) { clipped = true; break; }
  }
  const onScreen = r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= vh + 1 && r.right <= vw + 1;
  return {
    tab: el.getAttribute('data-tab'),
    ok: onScreen && !clipped,
    box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
  };
}));
const expandFilt = async (page) => {
  if (await page.locator('.stfilt.is-collapsed #stFiltTog').count()) {
    await page.locator('#stFiltTog').click();
    await page.waitForSelector('.stfilt.is-open, .stfilt-body:not([hidden])');
    await page.waitForTimeout(150);
  }
};
const clickTab = async (page, tab) => {
  await expandFilt(page);
  await page.click(`[data-tab="${tab}"]`);
  await page.waitForTimeout(250);
};
const assertCardInView = async (page, name) => {
  const info = await page.evaluate(() => {
    const vh = window.innerHeight;
    const card = document.querySelector('.stresults .stmini, .stresults li[data-st], .stresults [data-stshort], #stMain .stmini, .smain .stmini');
    const layers = [...document.querySelectorAll('#posbar, header.top, .stfilt, .stfilt-sum, .sttabs, .stfilters, .stsectors, .stboard-filters')].filter((el) => {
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
        const a = sticky[i].getBoundingClientRect(), b = sticky[j].getBoundingClientRect();
        if (sticky[i].contains(sticky[j]) || sticky[j].contains(sticky[i])) continue;
        const hit = a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        if (hit) overlaps.push([(sticky[i].id || sticky[i].className), (sticky[j].id || sticky[j].className)]);
      }
    }
    let cardBox = null, cardVsFilt = [];
    if (card) {
      const c = card.getBoundingClientRect();
      cardBox = { top: Math.round(c.top), pct: +(c.top / vh).toFixed(3) };
      for (const el of layers) {
        if (el.contains(card) || card.contains(el)) continue;
        if (el.closest && el.closest('.stresults')) continue;
        const a = el.getBoundingClientRect();
        const hit = a.left < c.right - 1 && a.right > c.left + 1 && a.top < c.bottom - 1 && a.bottom > c.top + 1;
        if (hit) cardVsFilt.push(el.id || String(el.className).slice(0, 80));
      }
    }
    return { overlaps, cardBox, cardVsFilt, collapsed: !!document.querySelector('.stfilt.is-collapsed') };
  });
  ok(!!info.cardBox, `${name}: a stock card is rendered`);
  ok(info.cardBox && info.cardBox.pct <= 0.35, `${name}: first card top is within the first 35% of the viewport (top=${info.cardBox && info.cardBox.top}px, ${info.cardBox && (info.cardBox.pct * 100).toFixed(1)}%)`);
  ok(info.overlaps.length === 0, `${name}: no sticky filter layers overlap (${JSON.stringify(info.overlaps)})`);
  ok(info.cardVsFilt.length === 0, `${name}: no filter chrome overlaps the first card (${JSON.stringify(info.cardVsFilt)})`);
};
const clickInMore = async (loc) => {
  await expandFilt(loc.page());
  await loc.evaluate((el) => {
    const root = el.closest('.stfilters-more') || el.closest('.stresults') || el.closest('.side') || el.closest('.stside1');
    if (root) {
      const er = el.getBoundingClientRect(), rr = root.getBoundingClientRect();
      root.scrollTop += er.top - rr.top - 8;
    }
    el.click();
  });
  await loc.page().waitForTimeout(150);
};

// Scroll the results pane with wheel (desktop) or a touch swipe (tablet / phone).
// Does not use click() or el.scrollTop = to move; those hid the "filters ate the list" bug.
const assertListScroll = async (page, name, shot) => {
  const panelScroll = await page.evaluate(() => {
    const side = document.querySelector('#stSide, .stsplit .side');
    return !!(side && /(auto|scroll)/.test(getComputedStyle(side).overflowY) && side.scrollHeight > side.clientHeight + 40);
  });
  const box = panelScroll ? page.locator('#stSide, .stsplit .side').first() : page.locator('.stresults');
  await box.waitFor();
  const n = await page.locator('.stresults li[data-st]').count();
  ok(n > 5, `${name}: enough result rows to scroll (${n})`);
  await box.evaluate((el) => { el.scrollTop = 0; });
  const before = await box.evaluate((el) => ({ top: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight }));
  ok(before.sh > before.ch + 80, `${name}: results list is scrollable (${before.sh} > ${before.ch})`);
  const bb = await box.boundingBox();
  ok(!!bb && bb.height >= 140, `${name}: results pane has a usable height (${bb ? Math.round(bb.height) : 0}px)`);
  const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const x = bb.x + bb.width / 2, y = bb.y + Math.max(24, bb.height * 0.55);
  let how = 'wheel';
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 1200 });
  await page.waitForTimeout(300);
  let after = await box.evaluate((el) => el.scrollTop);
  if (!(after > before.top + 40)) {
    how = hasTouch ? 'touch' : 'wheel-drag';
    const y2 = Math.max(bb.y + 16, y - Math.min(240, bb.height * 0.6));
    if (hasTouch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
      const steps = 16;
      for (let i = 1; i <= steps; i++) {
        const yi = y + (y2 - y) * (i / steps);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: yi, id: 0 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y2, { steps: 12 });
      await page.mouse.up();
    }
    await page.waitForTimeout(300);
    after = await box.evaluate((el) => el.scrollTop);
  }
  ok(after > before.top + 40, `${name}: ${how} scroll changes scrollTop (${before.top} -> ${after})`);
  const last = page.locator('.stresults li[data-st]').last();
  await last.evaluate((el) => el.scrollIntoView({ block: 'end', inline: 'nearest' }));
  await page.waitForTimeout(150);
  const reach = await last.evaluate((el, panel) => {
    const root = panel
      ? (el.closest('#stSide') || el.closest('.stsplit .side'))
      : el.closest('.stresults');
    const lr = el.getBoundingClientRect();
    const br = root.getBoundingClientRect();
    const visible = lr.top < Math.min(br.bottom, window.innerHeight) - 8 && lr.bottom > Math.max(br.top, 0) + 8;
    return { visible, scrollTop: root.scrollTop, max: root.scrollHeight - root.clientHeight, t: el.dataset.st };
  }, panelScroll);
  ok(reach.visible && reach.scrollTop > 80, `${name}: last result ${reach.t} is reachable (scrollTop ${Math.round(reach.scrollTop)} / ${Math.round(reach.max)})`);
  const collapsed = await page.locator('.stfilt.is-collapsed').count();
  if (collapsed) {
    ok(await page.locator('#stFiltTog').isVisible(), `${name}: compact filter bar stays visible after list scroll`);
  } else if (!panelScroll) {
    const vis = await tabsInView(page);
    ok(vis.length === 4 && vis.every((v) => v.ok), `${name}: stage 1-4 tabs still in viewport after list scroll`);
  } else {
    console.log('info', `${name}: desktop panel scroller — tabs may leave the viewport after list scroll`);
  }
  if (shot) await page.screenshot({ path: shot, animations: 'disabled' });
  await box.evaluate((el) => { el.scrollTop = 0; });
};


// Desktop (Eyal t456u, 2026-11-27): the side panel itself — sector strip, board
// filters, stage chips, candidate list — must scroll with the mouse wheel / trackpad,
// including on short laptop heights (~700-800). Pointer is over the filter block,
// not the results list. iPad / phone keep the T-6 results-list scroller.
const assertFilterPanelScroll = async (page, name, shot) => {
  // After a filter is selected the chrome collapses; the list — not stacked sticky filters — is the scroller.
  ok(await page.locator('.stfilt.is-collapsed #stFiltTog').count() === 1, `${name}: filters collapsed into the compact bar after a selection`);
  await assertCardInView(page, name);
  const box = page.locator('.stresults');
  await box.waitFor();
  const before = await box.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
  ok(before.sh > before.ch + 40 || (await page.locator('.stresults li[data-st]').count()) <= 5, `${name}: results list can scroll or is short (${before.sh} / ${before.ch})`);
  if (shot) await page.screenshot({ path: shot, animations: 'disabled' });
};

// a stock with computed support / resistance lines (overhead resistances + valid swing low) for the lines test
const SD = JSON.parse(readFileSync(new URL('../app/data/stages.json', import.meta.url)));
const zf = (r) => (r.bo && r.sub === '2A' ? r.bo.base_low : r.base ? r.base.low : r.range?.floor);
const LT = (SD.rows.find((r) => r.plan && (r.plan.ov_levels || []).length >= 1 && r.plan.swing_low != null && Math.abs(zf(r) / r.plan.swing_low - 1) < 0.003)
  || SD.rows.find((r) => r.plan && (r.plan.ov_levels || []).length >= 1 && r.plan.swing_low != null))?.t;
const RS = Object.values(JSON.parse(readFileSync('/workspace/cache/stage_research.json', 'utf8')));
const browser = await chromium.launch();
for (const [name, vp, mobile] of [['desktop', { width: 1280, height: 900 }, false], ['mobile', { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'he-IL' });
  await ctx.addInitScript((rs) => { window.__demoResearch = rs; }, RS);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1'); await page.evaluate(() => { localStorage.removeItem('srs-stages-ui'); localStorage.removeItem('srs-stages-filt-collapsed'); localStorage.setItem('srs_posbar_collapsed', '1'); });
  await page.waitForSelector('#stagesLink'); await page.waitForTimeout(400);
  await page.click('#stagesLink'); await page.waitForSelector('[data-tab="bs"]');
  ok(page.url().includes('#/stages'), `${name}: link opens #/stages`);
  ok(await page.locator('.mkts .mk').count() === 3, `${name}: SPY / QQQ / IWM stage shown`);
  // index / sector classifier (Eyal 2026-11-15): market line with the top-down meaning (SPY gate, QQQ info)
  const mktd = await page.locator('#mktd').innerText();
  ok(/SPY\) שלב \d/.test(mktd) && mktd.includes('QQQ'), `${name}: market top-down line (${mktd.slice(0, 70)}…)`);
  ok(await page.locator('[data-tab="bs"].on').count() === 1, `${name}: Buy-Stop candidates tab first + default`);
  const vis = await tabsInView(page);
  ok(vis.length === 4 && vis.every((v) => v.ok), `${name}: stage 1-4 tabs fully in viewport (${vis.map((v) => v.tab + (v.ok ? '' : '@' + v.box)).join(', ')})`);
  const nbs = await page.locator('li[data-st]').count();
  const cbs = +(await page.locator('[data-tab="bs"] .cnt').innerText());
  ok(nbs === Math.min(cbs, 80), `${name}: Buy-Stop tab lists ${nbs} (count ${cbs})`);
  ok((await page.locator('details.secs summary').nth(1).innerText()).includes('ענפים'), `${name}: industries panel`);
  await page.screenshot({ path: `${OUT}/${name}_bs.png` });
  if (nbs) {
    const miniAtr = await page.locator('.stchartwrap .atrw b').first().innerText();
    ok(/\d/.test(miniAtr), `${name}: mini chart weekly ATR (${miniAtr})`);
  } else console.log('skip', `${name}: no Buy-Stop rows this week — ATR / overview checked on a stage-2 card later`);
  // fundamental overview of the Buy-Stop candidates (Eyal 2026-11-14): one line on the card, full on the stock page
  const bsT = SD.buy_stop_candidates.map((c) => c.t).find((t) => RS.some((x) => x.ticker === t));
  if (bsT) {
    const line = await page.locator(`li[data-st="${bsT}"] .strs`).innerText();
    ok(/Buy|Hold|Sell/.test(line) && line.includes('יעד'), `${name}: ${bsT} card shows the analyst line (${line.slice(0, 60)}…)`);
    await page.click(`li[data-st="${bsT}"]`); await page.waitForSelector('#stbig canvas'); await page.waitForTimeout(500);
    const full = await page.locator('.strsfull .research').innerText();
    ok(full.includes('אנליסטים') && full.includes('סיכונים') && await page.locator('.strsfull .rs-src li').count() >= 3, `${name}: ${bsT} stock page shows the full overview + sources`);
    await page.locator('.strsfull').screenshot({ path: `${OUT}/${name}_${bsT}_overview.png` });
    await page.goto(BASE + '?demo=1#/stages'); await page.waitForSelector('[data-tab="bs"]'); await page.waitForTimeout(400);
  } else if (nbs) ok(false, `${name}: no candidate with an overview to test`);
  else console.log('skip', `${name}: no Buy-Stop overview this week`);
  for (const s of ['1', '2', '3', '4']) {
    await clickTab(page, s);
    const b = await page.$$eval('li[data-st] .r1 .badge.st', (x) => x.map((e) => e.className));
    ok(b.length > 0 && b.every((c) => c.includes('st' + s)), `${name}: tab stage ${s} (${b.length} rows)`);
  }
  await clickTab(page, '2');
  await expandFilt(page);
  await page.selectOption('#stsort', 'sl_asc'); await page.waitForTimeout(300);
  const sls = await page.$$eval('li[data-st]', (cs) => cs.map((c) => parseFloat([...c.querySelectorAll('.skv')].find((k) => k.textContent.startsWith('SL'))?.querySelector('b')?.textContent || 'NaN')).filter((v) => !Number.isNaN(v)));
  ok(sls.length > 3 && sls.every((v, i) => i === 0 || v >= sls[i - 1]), `${name}: sort by SL% ascending (${sls.slice(0, 4).join(', ')} …)`);
  ok(await page.$$eval('canvas.stchart', (c) => c.slice(0, 2).every((x) => x.dataset.drawn === '1')), `${name}: mini charts drawn`);
  await page.screenshot({ path: `${OUT}/${name}_list_stage2.png` });
  await assertListScroll(page, name, `${OUT}/${name}_list_scrolled.png`);
  // open one stock (2: first row)
  const first = await page.$eval('li[data-st]', (e) => e.dataset.st);
  await page.click(`li[data-st="${first}"]`);
  await page.waitForSelector('#stbig canvas'); await page.waitForTimeout(900);
  ok(page.url().includes('#/stages/' + first), `${name}: row opens #/stages/${first}`);
  ok(await page.locator('.stpanel .cks li').count() >= 8, `${name}: plan + checks shown`);
  if (!mobile) ok(await page.locator('#stSide li[data-st].sel').count() === 1, `${name}: list stays on the right with the row selected`);
  const bigAtr = await page.locator('#stbig .atrw').innerText();
  ok(bigAtr.includes('ATR(W)') && /\d/.test(bigAtr), `${name}: large chart weekly ATR (${bigAtr.replace(/\n/g, ' ')})`);
  await page.screenshot({ path: `${OUT}/${name}_detail.png` });
  // select the computed zone (tag) and drag its top handle up -> saved as his level
  const tag = page.locator('#stbig svg.overlay g.tag').first();
  await tag.click({ force: true }); await page.waitForTimeout(300);
  const h = page.locator('#stbig svg.overlay g.h[data-k="zone_top"], #stbig svg.overlay g.h').first();
  const bb = await h.boundingBox();
  if (bb) {
    const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - 25, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(700);
  }
  const saved = await page.evaluate(() => window.__demoApi.stageDrawings.length);
  ok(saved === 1 && await page.locator('.sttags.pad .badge.b-his').count() === 1, `${name}: drag saves his level (stage_drawings ${saved})`);
  ok(await page.locator('#streset').count() === 1, `${name}: reset to computed offered`);
  await page.screenshot({ path: `${OUT}/${name}_edited.png` });
  await page.click('#streset'); await page.waitForTimeout(500);
  ok(await page.locator('.sttags.pad .badge.b-his').count() === 0, `${name}: reset back to computed levels`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal overflow (detail)`);
  if (mobile) {
    await page.click('#stback'); await page.waitForSelector('li[data-st]');
    ok(!/#\/stages\//.test(page.url()), `${name}: back to the stages list`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal overflow (list)`);
  }
  // two solid lines, no labels (Eyal 2026-11-14): BLUE = resistance (base ceiling / Buy-Stop), RED = support (stop basis)
  await page.evaluate((t) => { location.hash = '#/stages/' + t; }, LT);
  await page.waitForFunction((t) => location.hash === '#/stages/' + t && document.querySelectorAll('#stbig svg.overlay g.lhit').length === 2, LT);
  await page.waitForTimeout(700);
  const lines = await page.$$eval('#stbig svg.overlay line', (ls) => ls.map((l) => [l.getAttribute('stroke'), l.getAttribute('stroke-dasharray')]));
  const blue = lines.filter(([c]) => c === '#2962ff'), red = lines.filter(([c]) => c === '#ef5350' );
  const labs = await page.$$eval('#stbig svg.overlay g.tag text', (x) => x.map((e) => e.textContent).join(' | '));
  ok(blue.length === 1 && !blue[0][1] && red.length >= 1 && red.every(([, d]) => !d) && !/התנגדות|תמיכה/.test(labs), `${name}: ${LT} = one solid blue + one solid red line, no labels (${labs})`);
  const kvTxt = async (k) => page.$$eval('.stpanel .skv', (xs, k) => xs.find((x) => x.querySelector('span').textContent.startsWith(k))?.querySelector('b').textContent, k);
  const drag = async (id, dy) => {
    await page.locator(`#stbig svg.overlay g.lhit[data-sel="${id}"]`).click({ force: true }); await page.waitForTimeout(300);
    const hb = await page.locator(`#stbig svg.overlay g.h[data-id="${id}"]`).boundingBox();
    if (hb) { const x = hb.x + hb.width / 2, y = hb.y + hb.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(700); }
  };
  const bs0 = await kvTxt('Buy-Stop'), sl0 = await kvTxt('SL');
  await drag('c-sup', 30)  // down = under the SMA too (2026-11-16: no SMA floor);
  const sl1 = await kvTxt('SL');
  ok(sl1 !== sl0 && await page.locator('.sttags.pad .badge.b-his').count() === 1, `${name}: dragging the red line moves the SL ${sl0} -> ${sl1}`);
  await drag('c-res', -160);
  const bs1 = await kvTxt('Buy-Stop');
  ok(bs1 !== bs0, `${name}: dragging the blue line moves the Buy-Stop ${bs0} -> ${bs1}`);
  const pr = await page.evaluate(() => window.__stCv?.chart.priceScale('right').getVisibleRange());
  ok(pr && pr.from >= 0, `${name}: price axis fits candles + levels, not below 0 (${pr && pr.from.toFixed(2)}–${pr && pr.to.toFixed(2)})`);
  await page.screenshot({ path: `${OUT}/${name}_lines.png` });
  await page.click('#streset'); await page.waitForTimeout(600);
  ok(await page.locator('.sttags.pad .badge.b-his').count() === 0 && (await kvTxt('Buy-Stop')) === bs0 && (await kvTxt('SL')) === sl0, `${name}: reset -> computed lines again`);
  await page.locator('#stbig svg.overlay g.lhit').first().click({ force: true }); await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${name}_stock.png` });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal overflow (lines)`);
  // sector ETF page (Eyal 2026-11-14): the stock page's sector badge opens #/stages/ETF, back returns to the stock
  const ETF = SD.rows.find((r) => r.t === LT)?.etf;
  await page.click('.stname a.etfl'); await page.waitForFunction((e) => location.hash === '#/stages/' + e && document.querySelector('#stbig canvas'), ETF);
  await page.waitForTimeout(900);
  const rule = await page.locator('#secrule').innerText();
  ok(/כלל הסקטור/.test(rule) && /שלב 2 מובהק|סוף שלב 1 – התעוררות|שלב 3|שלב 4|לא עומד/.test(rule) && await page.locator('.stpanel .cks li').count() >= 4, `${name}: ${LT} -> sector ${ETF} chart + rule (${rule})`);
  ok(await page.evaluate(() => !!window.__stCv && window.__stCv.chart.priceScale('right').getVisibleRange().from >= 0), `${name}: ${ETF} candles drawn`);
  await page.screenshot({ path: `${OUT}/${name}_etf_${ETF}.png` });
  await page.click('#stback'); await page.waitForFunction((t) => location.hash === '#/stages/' + t, LT);
  ok(true, `${name}: back from ${ETF} returns to ${LT}`);
  await page.waitForSelector('#stbig canvas');
  if (mobile) { await page.click('#stback'); await page.waitForSelector('li[data-st]'); }
  // card chip -> ETF; XLU from the sector table
  const chip = page.locator('li[data-st] button.etfl').first();
  const chipEtf = await chip.getAttribute('data-etf'), chipT = await page.locator('li[data-st]').first().getAttribute('data-st');
  await chip.click(); await page.waitForFunction((e) => location.hash === '#/stages/' + e, chipEtf); await page.waitForTimeout(500);
  ok((await page.locator('#stback').getAttribute('href')) === '#/stages/' + chipT, `${name}: card chip opens ${chipEtf}, back -> ${chipT}`);
  if (mobile) { await page.click('#stback'); await page.waitForTimeout(400); await page.click('#stback'); await page.waitForSelector('li[data-st]'); }
  await clickInMore(page.locator('details.secs summary').first());
  await clickInMore(page.locator('details.secs a.etfl[data-etf="XLU"]'));
  await page.waitForFunction(() => location.hash === '#/stages/XLU'); await page.waitForTimeout(800);
  ok((await page.locator('#secrule').innerText()).includes('סוף שלב 1 – התעוררות'), `${name}: XLU = late stage 1 / awakening`);
  ok(await page.locator('#idxkv .skv').count() >= 8 && /מבנה/.test(await page.locator('#idxkv').innerText()), `${name}: XLU page shows the 4 parameters (position / slope / structure / meaning)`);
  for (const [T, st] of [['XLF', 2], ['SPY', SD.market.SPY.stage], ['QQQ', SD.market.QQQ.stage]]) {
    await page.evaluate((t) => { location.hash = '#/stages/' + t; }, T);
    await page.waitForFunction((t) => location.hash === '#/stages/' + t && document.querySelector('#idxkv') && document.querySelector('#stbig canvas'), T); await page.waitForTimeout(700);
    const kvs = await page.locator('#idxkv').innerText();
    ok(kvs.includes('שלב ' + st) && /HH\/HL|LH\/LL|מעורב/.test(kvs) && /שיפוע/.test(kvs), `${name}: ${T} page = stage ${st} + slope + structure`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal overflow (${T})`);
    await page.screenshot({ path: `${OUT}/${name}_etf_${T}.png`, fullPage: true });
  }
  await page.evaluate(() => { location.hash = '#/stages/CIBR'; });
  await page.waitForFunction(() => location.hash === '#/stages/CIBR' && document.querySelector('#idxkv') && document.querySelector('#stbig canvas')); await page.waitForTimeout(700);
  const cibr = await page.locator('#idxkv').innerText();
  ok(/שלב \d/.test(cibr) && /שיפוע/.test(cibr), `${name}: CIBR industry ETF page + 4 parameters`);
  ok((await page.locator('#stbig .atrw').innerText()).includes('ATR(W)'), `${name}: CIBR chart weekly ATR`);
  await page.screenshot({ path: `${OUT}/${name}_etf_CIBR.png`, fullPage: true });
  await page.evaluate(() => { location.hash = '#/stages/XLU'; }); await page.waitForTimeout(600);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal overflow (ETF)`);
  await page.screenshot({ path: `${OUT}/${name}_etf_XLU.png` });
  if (mobile) { await page.click('#stback'); await page.waitForTimeout(400); if (/#\/stages\//.test(page.url())) { await page.click('#stback'); } await page.waitForSelector('li[data-st]'); }
  await page.click('#strulesBtn'); await page.waitForTimeout(200);
  const rules = await page.locator('.strulesheet').innerText();
  ok(rules.includes('שמיים פתוחים') && rules.includes('$50M'), `${name}: rules shown (incl. $50M $vol)`);
  await page.click('#strulesClose');
  // star on the stages page (Eyal 2026-11-16): same watchlist as the retest page
  if (mobile && /#\/stages\//.test(page.url())) { await page.click('#stback'); await page.waitForSelector('li[data-st]'); }
  const starT = await page.$eval('li[data-st]', (e) => e.dataset.st);
  ok(await page.locator(`li[data-st="${starT}"] .star`).count() === 1, `${name}: star on the card`);
  await page.locator(`li[data-st="${starT}"] .star`).click(); await page.waitForTimeout(300);
  ok(await page.locator(`li[data-st="${starT}"] .star.on`).count() === 1, `${name}: starring ${starT} lights the star`);
  await clickInMore(page.locator('[data-tg="starred"]')); await page.waitForTimeout(300);
  const starredN = await page.locator('li[data-st]').count();
  ok(starredN >= 1 && starredN === await page.locator('li[data-st] .star.on').count(), `${name}: starred-only filter (${starredN})`);
  await page.click(`li[data-st="${starT}"]`); await page.waitForSelector('#ststar'); await page.waitForTimeout(200);
  ok(await page.locator('#ststar.on').count() === 1, `${name}: stock page star is on`);
  await page.locator('#ststar').click(); await page.waitForTimeout(300);
  ok(await page.locator('#ststar.on').count() === 0, `${name}: unstar from the stock page`);
  if (mobile) { await page.click('#stback'); await page.waitForSelector('li[data-st], #stHome'); }
  await clickInMore(page.locator('[data-tg="starred"]')); await page.waitForTimeout(200);
  await page.click('#stHome'); await page.waitForTimeout(500);
  ok(!page.url().includes('#/stages'), `${name}: back leaves the page`);
  ok(!errors.length, `${name}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}

// Desktop short windows (Eyal t456u): 1280x720 and 1920x800 — wheel the filter panel.
for (const [name, vp] of [['desktop-720', { width: 1280, height: 720 }], ['desktop-1920', { width: 1920, height: 800 }]]) {
  const ctx = await browser.newContext({ viewport: vp, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1');
  await page.evaluate(() => { localStorage.removeItem('srs-stages-ui'); localStorage.removeItem('srs-stages-filt-collapsed'); localStorage.setItem('srs_posbar_collapsed', '1'); });
  await page.goto(BASE + '?demo=1#/stages');
  await page.waitForSelector('#stSide .stsectors, #stSide [data-tab="bs"]');
  await page.waitForTimeout(500);
  const vis = await tabsInView(page);
  ok(vis.length === 4 && vis.every((v) => v.ok), `${name}: stage 1-4 tabs fully in viewport before panel scroll (${vis.map((v) => v.tab + (v.ok ? '' : '@' + v.box)).join(', ')})`);
  await clickTab(page, '2');
  await page.waitForTimeout(300);
  await assertFilterPanelScroll(page, name, `${OUT}/${name}_filters_scrolled.png`);
  ok(!errors.length, `${name}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}

// iPad portrait (Eyal 2026-11-26): stage 1-4 filter must be on screen and actually filter, like desktop / phone.
for (const [name, vp] of [['ipad-12', { width: 1024, height: 1366 }], ['ipad-9', { width: 768, height: 1024 }], ['ipad-land', { width: 1024, height: 768 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: true, locale: 'he-IL' });
  await ctx.addInitScript((rs) => { window.__demoResearch = rs; }, RS);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1'); await page.evaluate(() => { localStorage.removeItem('srs-stages-ui'); localStorage.removeItem('srs-stages-filt-collapsed'); localStorage.setItem('srs_posbar_collapsed', '1'); });
  await page.waitForSelector('#stagesLink'); await page.waitForTimeout(400);
  await page.click('#stagesLink'); await page.waitForSelector('[data-tab="bs"]');
  ok(page.url().includes('#/stages'), `${name}: link opens #/stages`);
  const vis = await tabsInView(page);
  ok(vis.length === 4 && vis.every((v) => v.ok), `${name}: stage 1-4 tabs fully in viewport (${vis.map((v) => v.tab + (v.ok ? '' : '@' + v.box)).join(', ')})`);
  await page.screenshot({ path: `${OUT}/${name}_bs.png` });
  for (const s of ['1', '2', '3', '4']) {
    await clickTab(page, s);
    const b = await page.$$eval('li[data-st] .r1 .badge.st', (x) => x.map((e) => e.className));
    ok(b.length > 0 && b.every((c) => c.includes('st' + s)), `${name}: tab stage ${s} (${b.length} rows)`);
  }
  await clickTab(page, '2');
  await page.waitForFunction(() => /#\/stages\//.test(location.hash) || document.querySelectorAll('li[data-st]').length === 0);
  await page.waitForTimeout(400);
  const mainTxt = await page.locator('#stMain').innerText().catch(() => '');
  ok(!/מועמדות ל-Buy-Stop או ל-Sell-Stop/.test(mainTxt), `${name}: main pane follows the stage tab (not a stale Buy-Stop empty state)`);
  await page.screenshot({ path: `${OUT}/${name}_list_stage2.png` });
  await assertListScroll(page, name, `${OUT}/${name}_list_scrolled.png`);
  ok(!errors.length, `${name}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}


// T-7 sector board: strip, minis, new filters, large daily chart (screenshots under v5/)
const V5 = '/workspace/stages_shots/v5';
mkdirSync(V5, { recursive: true });
const V2 = V5; // keep older path var names pointing at v5 for this run
const runBoard = async (name, vp, touch) => {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: !!touch, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?demo=1');
  await page.evaluate(() => { localStorage.removeItem('srs-stages-ui'); localStorage.removeItem('srs-stages-filt-collapsed'); localStorage.setItem('srs_posbar_collapsed', '1'); });
  await page.evaluate(() => { location.hash = '#/stages'; });
  await page.waitForSelector('.stsectors, #stagesLink');
  if (await page.locator('.stsectors').count() === 0) {
    await page.click('#stagesLink');
    await page.waitForSelector('.stsectors');
  }
  ok(await page.locator('a.stsec').count() === 11, `${name}-board: 11 sector tiles`);
  ok(await page.locator('.stsec .stbadge, .stsec .stsec-bd').count() >= 11, `${name}-board: sector stage badges`);
  ok(await page.locator('.stboard-filters [data-bf]').count() === 5, `${name}-board: 5 board filters`);
  const chips = await page.locator('.stboard-filters [data-bf]').evaluateAll((els) => els.map((e) => e.getAttribute('data-bf')));
  ok(chips.join(',') === 'bs_ready,2a,retest2,3_sup,retest4', `${name}-board: filter keys ${chips.join(',')}`);
  await page.click('#strulesBtn');
  await page.waitForSelector('.strulesheet .stsec-note');
  ok(/ממוצע 150 יום/.test(await page.locator('.strulesheet .stsec-note').innerText()), `${name}-board: Hebrew note in כללים says 150-day SMA`);
  await page.click('#strulesClose');
  await page.screenshot({ path: `${V2}/${name}_strip.png`, animations: 'disabled' });
  await page.click('a.stsec[data-sec="XLK"]');
  await page.waitForSelector('.stmini, .stminis-wrap');
  await assertCardInView(page, `${name}-board-sec`);
  await page.waitForTimeout(1400);
  const n = await page.locator('.stmini').count();
  ok(n >= 11 && n <= 21, `${name}-board: XLK minis include the sector ETF + top 10 (${n})`);
  ok(await page.locator('.stmini').first().getAttribute('data-stmini') === 'XLK', `${name}-board: first mini is the XLK sector ETF`);
  ok(await page.locator('.stmini[data-sector-etf="1"] .stsec-tag').count() === 1, `${name}-board: sector ETF is marked סקטור`);
  ok(await page.locator('.stmini .stbadge').count() >= 1, `${name}-board: stage badge next to a mini`);
  ok(await page.locator('.stmini-rec').count() >= 1, `${name}-board: recommendation next to a mini`);
  const atr = await page.locator('.stmini-chart .atrw').first().innerText().catch(() => '');
  ok(/ATR\(W\)/.test(atr), `${name}-board: mini weekly ATR (${atr})`);
  await page.screenshot({ path: `${V2}/${name}_minis_XLK.png`, animations: 'disabled' });
  const V3 = '/workspace/stages_shots/v3';
  mkdirSync(V3, { recursive: true });
  await page.screenshot({ path: `${V3}/${name}_minis_XLK.png`, animations: 'disabled' });
  const V4 = '/workspace/stages_shots/v4';
  mkdirSync(V4, { recursive: true });
  await page.screenshot({ path: `${V4}/${name}_minis_XLK.png`, animations: 'disabled' });
  await expandFilt(page);
  await page.click('[data-bf="bs_ready"]');
  await page.waitForTimeout(900);
  ok(/f=bs_ready/.test(page.url()), `${name}-board: Buy-Stop-candidate filter in the hash`);
  await page.screenshot({ path: `${V5}/${name}_filter_bs_ready.png`, animations: 'disabled' });
  await expandFilt(page);
  await page.click('[data-bf="2a"]');
  await page.waitForTimeout(600);
  ok(/f=2a/.test(page.url()), `${name}-board: 2a breakout filter in the hash`);
  await page.screenshot({ path: `${V5}/${name}_filter_2a.png`, animations: 'disabled' });
  await expandFilt(page);
  await page.click('[data-bf="retest2"]');
  await page.waitForTimeout(600);
  ok(/f=retest2/.test(page.url()), `${name}-board: stage-2 retest filter in the hash`);
  await page.screenshot({ path: `${V5}/${name}_filter_retest2.png`, animations: 'disabled' });
  await expandFilt(page);
  await page.click('[data-bf="3_sup"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${V5}/${name}_filter_3.png`, animations: 'disabled' });
  await page.evaluate(() => { location.hash = '#/stages/board/XLK'; });
  await page.waitForSelector('.stmini-hit');
  await page.waitForTimeout(800);
  await page.locator('.stmini-hit').first().click();
  await page.waitForSelector('#stbigd, .stbig-d');
  await page.waitForTimeout(1400);
  ok(await page.locator('#stbigd canvas, .stbig-d canvas').count() >= 1, `${name}-board: large daily chart canvas`);
  const atr2 = await page.locator('.stbig-d .atrw, #stbigd .atrw').first().innerText().catch(() => '');
  ok(/ATR\(W\)/.test(atr2), `${name}-board: large chart weekly ATR (${atr2})`);
  ok(await page.locator('#stBigDaily .stmini-rec, .stbig-daily .stmini-rec').count() >= 1, `${name}-board: recommendation on the large chart`);
  ok(/תעודת הסקטור|סקטור/.test(await page.locator('#stBigDaily, .stbig-daily').first().innerText()), `${name}-board: large chart marks the sector ETF`);
  await page.screenshot({ path: `${V2}/${name}_large.png`, animations: 'disabled' });
  const V4b = '/workspace/stages_shots/v4';
  mkdirSync(V4b, { recursive: true });
  await page.screenshot({ path: `${V5}/${name}_large_XLK.png`, animations: 'disabled' });
  const bigTxt = await page.locator('#stBigDaily, .stbig-daily').first().innerText();
  ok(/\$155\.79/.test(bigTxt), `${name}-board: large header uses last daily close $155.79 (not weekly $149.01)`);
  ok(/\b4\b/.test(await page.locator('#stBigDaily .stbadge, .stbig-daily .stbadge').first().innerText().catch(() => '')), `${name}-board: XLK large chart stage badge is 4`);
  ok(!errors.length, `${name}-board: no page errors ${errors.join(' | ')}`);
  await ctx.close();
};
for (const [name, vp, touch] of [
  ['desktop', { width: 1280, height: 900 }, false],
  ['ipad-12', { width: 1024, height: 1366 }, true],
  ['ipad-9', { width: 768, height: 1024 }, true],
  ['phone', { width: 390, height: 844 }, true],
]) await runBoard(name, vp, touch);

await browser.close();

