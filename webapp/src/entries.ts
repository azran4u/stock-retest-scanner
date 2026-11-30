// Entry filter page (#/entries, 'כניסות', Eyal t457u 2026-11-28): stocks that fit an entry by Stef's (Weinstein)
// entry & risk rules. Data: entries.json + entries_daily/<T>.json from srs_app/entries.py (a separate evaluation on
// the daily 150d stage engine; the stages page, its Buy-Stop / Sell-Stop alerts and the retest PASS are untouched).
// Recommendations only — the page never places orders.
import { boardAsRow, type StageRow } from './stages';
import type { Bar } from './types';
import { fetchData } from './data';

export interface EnCheck { k: string; ok: boolean | null; he: string; gate?: boolean }
export interface EnRow {
  t: string; n: string; ex: string; sec: string | null; ind: string | null; sec_etf: string | null;
  side: 'long' | 'short'; type: 1 | 2 | 3 | 4; type_he: string; variant: 'pre' | 'breakout' | 'breakdown' | 'rearm' | 'pullback';
  status: 'ready' | 'missed' | 'near'; hot: boolean; gate_only: boolean; tech: boolean; except4?: boolean; mkt_he?: string | null; mkt_en?: string | null;
  line: number; entry: number; sl: number; sl_pct: number; sl_basis: string; anchor: number | null;
  target: number | null; target_src: 'level' | 'open_sky' | null; rr: number | null; levels: number[];
  dist_pct: number; beyond_pct: number; close: number; asof: string; ma150: number; ma_slope: string | null;
  stage: number; sub: string | null; dvol_m: number | null; rs: number | null; rs_up: boolean | null;
  earn: string | null; earn_td: number | null; earn_est: boolean; shares: number; pos_usd: number | null;
  base: { top: number; low: number; days: number; start: string }; bo_date?: string | null; vol_d: number | null; vol_w: number | null;
  fails: EnCheck[]; warns: EnCheck[]; checks: EnCheck[];
}
export interface EnIdx { stage: number | null; sub: string | null; slope_cls: string | null; close: number | null; ma150: number | null }
export interface EnSector { etf: string; name: string; stage: number; slope_cls: string; close: number; ma150: number; above: boolean; long_ok: boolean | null; long_he: string; short_ok: boolean | null; short_he: string; clear4: boolean; rs?: number | null; rs_up?: boolean | null; stage2?: boolean }
export interface EnExceptSec { etf: string; name?: string | null; stage?: number | null; rs?: number | null; rs_up?: boolean | null; he?: string; en?: string }
export interface EntriesDoc {
  version: number; generated_at: string; week: string; today: string; rules: Record<string, number>;
  regime: { indices: Record<string, EnIdx>; majority: number | null; long_on: boolean; short_on: boolean; he: string; long_except_sectors?: EnExceptSec[] };
  sectors: EnSector[]; stats: Record<string, number>; counts: Record<string, number>; rows: EnRow[];
}
export type EnTab = 'long' | 'short' | 'missed' | 'near';
export interface EnUi { tab: EnTab; lastT?: string | null; side?: 'all' | 'long' | 'short' }
export const EN_UI_DEF: EnUi = { tab: 'long', lastT: null, side: 'all' };
export interface EnFilt { collapsed: boolean; summary: string }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const f = (x: unknown, d = 2) => (x == null || x === '' || Number.isNaN(+x!) ? '—' : (+x!).toFixed(d));
const sg = (x: number | null | undefined, d = 1) => (x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(d));
const ddmm = (iso?: string | null) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
const SLOPE_HE: Record<string, string> = { up: 'עולה', flat: 'שטוח', down: 'יורד' };
const VAR_HE: Record<string, string> = { pre: 'לפני פריצה', breakout: 'פרצה', breakdown: 'נשברה', rearm: 'חזרה מתחת לקו — מחדש', pullback: 'פולבק כושל' };

export const tabOf = (r: EnRow): EnTab => (r.status === 'missed' ? 'missed' : r.status === 'near' ? 'near' : r.side === 'long' ? 'long' : 'short');
export const tvSym = (r: EnRow) => {
  const ex = (r.ex || '').toUpperCase();
  const t = r.t.toUpperCase().replace(/[-/]/g, '.');
  return ex === 'NYSE' || ex === 'NASDAQ' || ex === 'AMEX' ? `${ex}:${t}` : t;
};
export function rowsOf(d: EntriesDoc, ui: EnUi): EnRow[] {
  return d.rows.filter((r) => tabOf(r) === ui.tab && (ui.tab !== 'near' || !ui.side || ui.side === 'all' || r.side === ui.side))
    .sort((a, b) => a.dist_pct - b.dist_pct);
}

const stChip = (t: string, x: EnIdx) => `<span class="enidx s${x.stage ?? 0}" title="${esc(SLOPE_HE[x.slope_cls ?? ''] ?? '')}"><b dir="ltr">${esc(t)}</b> שלב ${x.stage ?? '?'}</span>`;
const onOff = (on: boolean, he: string) => `<span class="enonoff ${on ? 'on' : 'off'}">${he} ${on ? 'ON' : 'OFF'}</span>`;

export function bannerHtml(d: EntriesDoc): string {
  const g = d.regime;
  const exc = g.long_except_sectors || [];
  const sec = d.sectors.map((s) => {
    const ok4 = exc.some((x) => x.etf === s.etf);
    const rs = s.rs == null ? '—' : ((s.rs > 0 ? '+' : '') + Number(s.rs).toFixed(1) + (s.rs_up ? '↑' : s.rs_up === false ? '↓' : ''));
    return `<tr class="${ok4 ? 'enex4' : ''}"><td dir="ltr"><b>${esc(s.etf)}</b></td><td>${s.stage}</td><td>${esc(SLOPE_HE[s.slope_cls] ?? s.slope_cls)}</td><td>${s.above ? 'מעל' : 'מתחת'}</td>
    <td dir="ltr">${esc(rs)}</td>
    <td class="${s.long_ok ? 'pos' : 'neg'}" title="${esc(s.long_he)}">${s.long_ok ? '✓' : '✗'}${ok4 ? ' <span class="small">חריג</span>' : ''}</td><td class="${s.short_ok ? 'pos' : 'neg'}" title="${esc(s.short_he)}">${s.short_ok ? '✓' : '✗'}${s.clear4 ? ' <span class="small">4!</span>' : ''}</td></tr>`;
  }).join('');
  const excLine = !g.long_on && exc.length
    ? `<div class="small enexcept">חריג בשלב ${g.majority}: לונג מותר ב־${exc.map((x) => `<b dir="ltr">${esc(x.etf)}</b>${x.rs != null ? ` (RS ${(x.rs > 0 ? '+' : '') + Number(x.rs).toFixed(1)}${x.rs_up ? '↑' : ''})` : ''}`).join(' · ')} — שלב 2, RS עולה</div>`
    : '';
  return `<section class="enbanner" aria-label="מצב השוק">
    <div class="enreg">${Object.entries(g.indices).map(([t, x]) => stChip(t, x)).join('')}${onOff(g.long_on, 'Long')}${onOff(g.short_on, 'Short')}</div>
    <div class="small muted enreg-he">${esc(g.he)} (רוב SPY/QQQ/IWM = שלב ${g.majority ?? '?'})</div>
    ${excLine}
    <details class="ensec"><summary class="small">סקטורים (SPDR) — לונג ${d.sectors.filter((s) => s.long_ok).length}/${d.sectors.length} · שורט ${d.sectors.filter((s) => s.short_ok).length}/${d.sectors.length}${exc.length ? ` · חריג שלב 4: ${exc.map((x) => x.etf).join(', ')}` : ''}</summary>
      <table class="entbl small"><thead><tr><th>ETF</th><th>שלב</th><th>150D</th><th>מחיר</th><th>RS</th><th>לונג</th><th>שורט</th></tr></thead><tbody>${sec}</tbody></table>
      <p class="small muted">לונג: מעל SMA 150 עולה (שלב 2) או שטוח/מתעגל (סוף שלב 1). בשלב 4 (או 3) של השוק לונג כבוי, אלא אם הסקטור בשלב 2 (מעל ממוצע עולה) ו-Mansfield RS שלו מול S&amp;P 500 עולה. שורט: מתחת ל-SMA 150 שטוח/יורד (סוף 3 / 4). «4!» = שלב 4 מובהק (פותח שורט גם כשהשוק בשלב 2).</p>
    </details>
  </section>`;
}

const TABS: [EnTab, string][] = [['long', 'לונג מוכנות'], ['short', 'שורט מוכנות'], ['missed', 'כניסה הוחמצה'], ['near', 'קרובות / חסומות']];

export function rowHtml(r: EnRow, sel: boolean): string {
  const failed = r.fails.filter((x) => x.k !== 'prox' && x.k !== 'chase');
  const gateOnly = r.gate_only && r.status === 'near';
  const ex4 = r.except4 ? `<span class="badge b-except4" title="${esc(r.mkt_en || r.mkt_he || '')}">${esc(r.mkt_he || 'חריג שוק 4')}</span>` : '';
  const badge = (r.status === 'ready' ? (r.hot ? '<span class="badge b-hot">🔥 חמה</span>' : '<span class="badge b-ok">מוכנה</span>')
    : r.status === 'missed' ? '<span class="badge b-fail">Missed Entry - Wait for Pullback</span>'
      : gateOnly ? `<span class="badge b-warn">חסומה — ${r.side === 'long' ? 'שער השוק' : 'שער שוק/סקטור'} בלבד</span>` : '<span class="badge b-warn">קרובה</span>') + ex4;
  const n = (lab: string, v: string, cls = '') => `<span class="ennum ${cls}"><i>${lab}</i><b dir="ltr">${v}</b></span>`;
  return `<li class="row enrow ${sel ? 'sel' : ''}" data-en="${esc(r.t)}">
    <div class="r1"><span class="entk"><b dir="ltr">${esc(r.t)}</b><button class="ghost cpy" data-copy="${esc(tvSym(r))}" aria-label="העתק ל-TradingView" title="${esc(tvSym(r))}">📋</button></span>
      <span class="badge ${r.side === 'long' ? 'b-long' : 'b-short'}">${r.side === 'long' ? 'לונג' : 'שורט'} · סוג ${r.type}</span>${badge}
      <span class="px muted small" dir="ltr">$${f(r.close)}</span></div>
    <div class="small muted enname">${esc(r.n)} · <span dir="ltr">${esc(r.sec_etf ?? '')}</span> · ${esc(VAR_HE[r.variant] ?? r.variant)}</div>
    <div class="ennums">
      ${n(r.side === 'long' ? 'Buy-Stop' : 'Sell-Stop', '$' + f(r.entry))}${n('SL', '$' + f(r.sl))}${n('SL%', f(r.sl_pct, 1) + '%', r.fails.some((x) => x.k === 'stop') ? 'neg' : '')}
      ${n('יעד', r.target != null ? '$' + f(r.target) + (r.target_src === 'open_sky' ? '*' : '') : '—')}${n('R:R', f(r.rr, 2), r.fails.some((x) => x.k === 'rr') ? 'neg' : '')}
      ${n('לטריגר', sg(r.dist_pct) + '%', r.status === 'missed' ? 'neg' : r.hot ? 'pos' : '')}${n('$Vol', '$' + f(r.dvol_m, 0) + 'M')}${n('RS', f(r.rs, 1) + (r.rs_up ? '↑' : r.rs_up === false ? '↓' : ''), r.fails.some((x) => x.k === 'rs') ? 'neg' : '')}
      ${n('דוח', r.earn_td != null ? r.earn_td + ' ימ״ס' : '?', r.fails.some((x) => x.k === 'earn') ? 'neg' : r.earn_td == null ? 'warn' : '')}${n('מניות ($55)', String(r.shares))}
    </div>
    ${failed.length ? `<div class="enfails small">${failed.map((x) => `<span class="enfail ${x.gate ? 'gate' : ''}">✗ ${esc(x.he)}</span>`).join('')}</div>` : ''}
    ${r.warns.length ? `<div class="enwarns small">${r.warns.map((x) => `<span>⚠ ${esc(x.he)}</span>`).join('')}</div>` : ''}
  </li>`;
}

export function listHtml(d: EntriesDoc, ui: EnUi, rows: EnRow[], selT: string | null, filt?: EnFilt | null): string {
  const cnt = (t: EnTab) => d.rows.filter((r) => tabOf(r) === t).length;
  const sideChips = ui.tab === 'near' ? `<div class="chips ensides">${(['all', 'long', 'short'] as const).map((s) => `<button class="chip ${(ui.side ?? 'all') === s ? 'on' : ''}" data-enside="${s}">${s === 'all' ? 'הכל' : s === 'long' ? 'לונג' : 'שורט'}</button>`).join('')}</div>` : '';
  const exN = (d.regime.long_except_sectors || []).map((x) => x.etf).join(', ');
  const empty = ui.tab === 'long' ? (d.regime.long_on ? 'אין השבוע לונג שעובר את כל הכללים'
    : ('לונג כבוי — השוק בשלב ' + (d.regime.majority ?? '?') + (exN ? `, אלא בסקטור שלב 2 עם RS עולה (${exN})` : '') + '. מניות שעוברות הכל חוץ משער השוק: לשונית «קרובות / חסומות»'))
    : ui.tab === 'short' ? 'אין השבוע שורט שעובר את כל הכללים — ראה «קרובות / חסומות» לכללים שנכשלו'
      : ui.tab === 'missed' ? 'אין כניסות שהוחמצו' : 'אין מועמדות קרובות';
  const collapsed = !!filt?.collapsed;
  const sum = filt?.summary || 'מצב השוק';
  return `<header class="top"><a id="enHome" class="ghost btnlike small" href="#/">→ Retest</a><div class="title">כניסות לפי כללי סטף <span class="muted small">${ddmm(d.week)}</span></div>
    <div class="hbtns"><a class="ghost small btnlike" href="#/stages">שלבים</a><button id="enRulesBtn" class="ghost small">כללים</button></div></header>
  <div class="stfilt enfilt ${collapsed ? 'is-collapsed' : 'is-open'}" id="enFilt">
    <div class="stfilt-sum"${collapsed ? '' : ' hidden'}>
      <button type="button" id="enFiltTog" class="stfilt-tog" aria-expanded="${!collapsed}">${esc(sum)} <span class="stfilt-chev">▾</span></button>
    </div>
    <div class="stfilt-body"${collapsed ? ' hidden' : ''}>
      <div class="stfilt-toolbar"><button type="button" id="enFiltFold" class="ghost small">צמצם ▴</button></div>
  ${bannerHtml(d)}
    </div>
  </div>
  <div class="sttabs entabs"><div class="chips" role="tablist">${TABS.map(([t, he]) => `<button class="chip ${ui.tab === t ? 'on' : ''}" data-entab="${t}" role="tab" aria-selected="${ui.tab === t}">${he} <span class="cnt">${cnt(t)}</span></button>`).join('')}</div>${sideChips}
    <div class="small muted ensort">ממוין לפי מרחק לטריגר · <button class="ghost small" id="enCopyAll">📋 העתק ${rows.length}</button></div></div>
  <div class="stresults enresults">${rows.length ? `<ul class="list">${rows.map((r) => rowHtml(r, r.t === selT)).join('')}</ul>` : `<div class="center muted enempty">${esc(empty)}</div>`}
    <p class="small muted enfoot">המלצה בלבד — הדף לא מציב פקודות. * יעד = 2.5R (שמיים פתוחים). חושב ${esc((d.generated_at || '').slice(0, 16).replace('T', ' '))} UTC · ${d.stats?.evaluated ?? 0} מניות נבדקו.</p></div>`;
}

export function detailHtml(r: EnRow, toolsHtml: string, hasBack: boolean): string {
  const ck = (x: EnCheck) => `<li class="${x.ok === true ? 'pos' : x.ok === false ? 'neg' : 'muted'}">${x.ok === true ? '✓' : x.ok === false ? '✗' : '•'} ${esc(x.he)}${x.gate ? ' <span class="small muted">(שער)</span>' : ''}</li>`;
  const verdict = r.status === 'ready' ? (r.hot ? '🔥 מוכנה וחמה — מרחק ≤ 3% לטריגר' : 'מוכנה — מרחק ≤ 5% לטריגר') : r.status === 'missed'
    ? `Missed Entry - Wait for Pullback — ${f(r.beyond_pct, 1)}% מעבר לקו, אין המלצה במחיר שוק`
    : r.gate_only ? `חסומה ע״י שער ${r.side === 'long' ? 'השוק' : 'השוק / הסקטור'} בלבד — שאר הכללים עוברים` : 'קרובה — חסרים כללים (ראה ✗)';
  const ex4 = r.except4 ? `<div class="enexcept">${esc(r.mkt_he || 'חריג שוק 4')}</div>` : '';
  return `<div class="stbig-daily enbig" id="stBigDaily">
    <header class="stbig-hd">
      ${hasBack ? '<a class="ghost btnlike small" href="#/entries" id="enBack">→ לרשימה</a>' : ''}
      <div class="tk"><b dir="ltr">${esc(r.t)}</b><button class="ghost cpy" data-copy="${esc(tvSym(r))}" aria-label="העתק ל-TradingView" title="${esc(tvSym(r))}">📋</button>
        <span class="badge ${r.side === 'long' ? 'b-long' : 'b-short'}">${esc(r.type_he)}</span> <span class="muted small" dir="ltr">$${f(r.close)} (${ddmm(r.asof)})</span>
        <div class="small muted stname">${esc(r.n)} · ${esc(r.sec ?? '')} · <span dir="ltr">${esc(r.sec_etf ?? '')}</span> · ${esc(r.ind ?? '')} · שלב ${r.stage} (${esc(r.sub ?? '')})</div>
      </div>
    </header>
    <div class="enverdict ${r.status}">${esc(verdict)}</div>
    ${ex4}
    <div class="stbig stbig-d" id="stbigd" role="img" aria-label="גרף יומי ${esc(r.t)}"></div>
    <p class="stnodata muted" id="stnodata-d" hidden>אין נתונים יומיים ל-${esc(r.t)}</p>
    ${toolsHtml}
    <div class="enplan">
      <div><i>${r.side === 'long' ? 'Buy-Stop' : 'Sell-Stop'}</i><b dir="ltr">$${f(r.entry)}</b><span class="small muted">קו ${r.side === 'long' ? 'תקרה' : 'רצפה'} $${f(r.line)} ${r.side === 'long' ? '+' : '−'}0.5%</span></div>
      <div><i>SL</i><b dir="ltr">$${f(r.sl)}</b><span class="small muted">${f(r.sl_pct, 1)}% · ${r.side === 'long' ? 'מתחת לנמוך מבין' : 'מעל לגבוה מבין'} SMA 150 ($${f(r.ma150)}) ו${r.side === 'long' ? 'שפל' : 'שיא'} אחרון ($${f(r.anchor)}) ${r.side === 'long' ? '−' : '+'}0.75%</span></div>
      <div><i>יעד</i><b dir="ltr">${r.target != null ? '$' + f(r.target) : '—'}</b><span class="small muted">${r.target_src === 'open_sky' ? 'שמיים פתוחים = 2.5R' : r.side === 'long' ? 'ההתנגדות המשמעותית הבאה' : 'התמיכה המשמעותית הבאה'}</span></div>
      <div><i>R:R</i><b dir="ltr">${f(r.rr, 2)}</b><span class="small muted">מינ׳ 2.5</span></div>
      <div><i>מרחק לטריגר</i><b dir="ltr">${sg(r.dist_pct)}%</b><span class="small muted">${r.beyond_pct > 0 ? `${f(r.beyond_pct, 1)}% מעבר לקו` : 'עוד לא עבר את הקו'}</span></div>
      <div><i>מניות לסיכון $55</i><b dir="ltr">${r.shares}</b><span class="small muted" dir="ltr">≈ $${f(r.pos_usd, 0)}</span></div>
    </div>
    <section class="stpanel enpanel">
      <h4>הכללים</h4><ul class="enchecks">${r.checks.map(ck).join('')}</ul>
      ${r.warns.length ? `<h4>אזהרות</h4><ul class="enchecks">${r.warns.map((x) => `<li class="warn">⚠ ${esc(x.he)}</li>`).join('')}</ul>` : ''}
      <h4>הבסיס</h4><p class="small">תקרה $${f(r.base.top)} · רצפה $${f(r.base.low)} · ${r.base.days} ימי מסחר (מ-${ddmm(r.base.start)})${r.bo_date ? ` · ${r.side === 'long' ? 'פריצה' : 'שבירה'} ב-${ddmm(r.bo_date)}` : ''}${r.vol_d != null ? ` · ווליום יומי ${f(r.vol_d, 1)}×` : ''}${r.vol_w != null ? ` · שבועי ${f(r.vol_w, 1)}× ממוצע 50 שבועות` : ''}</p>
      <p class="small">SMA 150: $${f(r.ma150)} (${esc(SLOPE_HE[r.ma_slope ?? ''] ?? '')}) · Mansfield RS ${f(r.rs, 1)} ${r.rs_up ? 'עולה' : r.rs_up === false ? 'יורד' : ''} · $Vol ${f(r.dvol_m, 0)}M · דוח ${r.earn ? ddmm(r.earn) + (r.earn_est ? ' (משוער)' : '') : 'לא ידוע'}${r.earn_td != null ? ` · בעוד ${r.earn_td} ימ״ס` : ''}</p>
      <p class="small muted">כתום = SMA 150 · כחול = ${r.side === 'long' ? 'תקרת הבסיס' : 'רצפת הבסיס'} · אדום = ${r.side === 'long' ? 'שפל הבסיס (עוגן SL)' : 'שיא אחרון (עוגן SL)'} · סרגל = כניסה / SL / יעד · ▲ דוחות. גרף יומי, שנתיים. המלצה בלבד — לא מציבה פקודות.</p>
    </section>
  </div>`;
}

export function rulesHtml(d: EntriesDoc): string {
  const R = d.rules;
  return `<ol class="small enrules">
    <li><b>שער מלמעלה למטה:</b> רוב השלבים של SPY/QQQ/IWM. שלב 4 (או 3) = לונג כבוי, שורט מותר — <b>חריג:</b> לונג עדיין מותר אם סקטור ה-SPDR של המניה בשלב 2 (מחיר מעל SMA 150 עולה) ו-Mansfield RS של הסקטור מול S&amp;P 500 עולה (הסימן מדווח; התנאי הקשיח הוא שה-RS עולה). שלב 2 (או 1) = לונג פעיל, שורט כבוי אלא אם הסקטור בשלב 4 מובהק; אז כלל הסקטור הרגיל לא משתנה (מעל SMA 150 עולה / שטוח-מתעגל). שורט: מתחת ל-SMA 150 שטוח/יורד.</li>
    <li><b>מניה:</b> לונג מחיר ≥ $${R.long_min_price} ו-$Vol ≥ $${R.long_min_dvol_m}M; שורט ≥ $${R.short_min_price} ו-≥ $${R.short_min_dvol_m}M. אין פקודה אם הדוח בעוד ≤ ${R.earn_td} ימי מסחר. Mansfield RS מול S&P 500: לונג > 0 ועולה, שורט < 0 ויורד.</li>
    <li><b>טריגרים:</b> סוג 1 — פריצת בסיס אופקי שלב 1 (≥ ${R.t1_min_base_d} ימ״ס, SMA 150 שטוח/מתעגל), ווליום ≥ ${R.t1_vol_w_mult}× ממוצע ${R.t1_vol_w_avg} שבועות (או יומי ≥ ${R.t1_vol_d_mult}×). סוג 2 — בסיס המשך בשלב 2 (≥ ${R.t2_min_base_d} ימ״ס, עומק ≤ ${R.t2_max_depth_pct}%, SMA 150 עד ${R.t2_ma_gap_pct}% מתחת לשפל הבסיס, ווליום ≥ ${R.t2_vol_mult}×, Buy-Stop ≤ ${R.t2_max_ext_pct}% מעל SMA 150). סוג 3 — שבירת פסגה רחבה (SMA 150 הפסיק לעלות; ווליום לא חובה). סוג 4 — המשך שלב 4: שבירת רצפת בסיס ביניים או פולבק כושל ל-SMA 150 / תמיכה שנשברה על ווליום מתכווץ. פקודה = הקו ±${R.order_buf_pct}%. מוכנה ≤ ${R.ready_pct}% מהטריגר, חמה ≤ ${R.hot_pct}%.</li>
    <li><b>סיכון:</b> SL לונג מתחת לנמוך מבין SMA 150 והשפל המשמעותי האחרון −${R.stop_margin_pct}%; שורט מעל לגבוה מבין SMA 150 והשיא הנמוך האחרון +${R.stop_margin_pct}%. פסילה: לונג SL > ${R.long_max_stop_pct}% (${R.long_max_stop_tech_pct}% טכנולוגיה), שורט > ${R.short_max_stop_pct}% (אזהרה > ${R.short_warn_stop_pct}%), R:R < ${R.min_rr} עד הרמה המשמעותית הבאה. מעל ${R.chase_pct}% מעבר לקו = Missed Entry (אזהרה מ-${R.chase_warn_pct}%). גודל פוזיציה = $${R.risk_usd} סיכון.</li>
  </ol>`;
}

/** StageRow for the shared drawing tools: the entries' entry / SL / target ride as the computed 'c-long' trade bar. */
export function asStageRow(r: EnRow): StageRow {
  const long = r.side === 'long';
  const risk = Math.abs(r.entry - r.sl);
  const row = boardAsRow({ t: r.t, n: r.n, stage: r.stage, sub: r.sub, close: r.close, ma30: r.ma150, res: r.base.top, sup: r.base.low, etf: r.sec_etf,
    rec: { kind: 'trigger', entry: r.entry, stop: r.sl, side: r.side, res: r.base.top, sup: r.base.low } } as any);
  row.ex = r.ex; row.sec = r.sec ?? ''; row.ind = r.ind ?? '';
  row.range = { ceil: r.base.top, floor: r.base.low, since_w: 0, since: r.base.start };
  if (row.base) (row.base as any).top_week = r.base.start;
  if (long && row.plan) Object.assign(row.plan, { target: r.target, rr: r.rr, target_src: r.target_src === 'open_sky' ? 'open_sky' : 'overhead', open_sky: r.target_src === 'open_sky',
    overhead: r.target_src === 'level' ? r.target : null, ov_levels: r.levels, swing_low: r.anchor, shares: r.shares, risk_pct: r.sl_pct, level: r.line, stop_basis: r.sl_basis === 'ma' ? 'ma' : 'low' });
  if (!long && row.short_plan) Object.assign(row.short_plan, { target: r.target, rr: r.rr, target_src: r.target_src === 'open_sky' ? 'open_sky' : 'support', open_sky: r.target_src === 'open_sky',
    support: r.target_src === 'level' ? r.target : null, sup_levels: r.levels, swing_high: r.anchor, shares: r.shares, risk_pct: r.sl_pct, level: r.line, stop_basis: r.sl_basis === 'ma' ? 'ma' : 'high' });
  void risk;
  return row;
}

const dailyCache = new Map<string, Promise<Bar[]>>();
export function loadEntryDaily(t: string): Promise<Bar[]> {
  if (!dailyCache.has(t)) {
    dailyCache.set(t, fetchData('entries_daily/' + encodeURIComponent(t) + '.json').then(async (r) => {
      if (!r.ok) return [];
      const j = await r.json() as { d?: [string, number, number, number, number, number][] };
      return (j.d || []).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
    }).catch(() => []));
  }
  return dailyCache.get(t)!;
}
