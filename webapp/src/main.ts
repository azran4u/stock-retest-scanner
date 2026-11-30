import './styles.css';
import { calcPosition, fetchQuotes, quoteLabel, totals, type Position, type Quote } from './positions';
import { makeApi, OWNER_EMAIL, type Table, type AlertStatus } from './api';
import { ChartView, LONG_W_BARS, type ChartView2 } from './chart';
import { atr, decodeSpark, fetchData, setDataFetcher, loadDaily, loadEarnings, loadIndex, loadRevc, loadSpark, loadTv, loadExpert, loadExpertWatch, loadConfirm, type ExpertWatchDoc, type ExpertWatchItem, rr, toWeekly, weekStart, type Spark, type ExpertDoc, type ExpertZone } from './data';
import { botLongFromZone } from './botlong';
import { maxRiskUsd, sizeLong } from './sizing';
import { FIB_KEY, SMA_COLORS, SMA_PERIODS, fibAnchor, fibConfluence, fibPrice, smaDaily, smaWeekly, type Fib } from './indicators';
import { researchHtml, type Research } from './research';
import { tvSymbol, tvList, copyText } from './tvsym';
import { BY_ID, DEF_KINDS, FILTERS, REV_HE, REV_KINDS, activeCount, isActive, matches, type Facts, type Filters, type RevKind } from './filters';
import { renderRulesHtml } from './rules';
import { BUILTIN_LISTS, effectiveFilters, loadLocalLists, parseTickers, saveLocalLists, sortLists, type StockList } from './lists';
import { CAL_LABEL, calPageHtml, drawCalChart, progress, type CalRow } from './calibrate';
import { CONF_HE, confOnLevel, confRank, confWithin, type ConfDoc, type ConfHit, type ConfLevel } from './confirm';
import { UI_DEF, TABS, isShortSide, stResearch, etfDetailHtml, etfAsRow, boardAsRow, stageToolsHtml, detailHtml as stDetailHtml, drawStChart, effPlan, filterRows, listHtml as stListHtml, rowHtml as stRowHtml, rulesHtml as stRulesHtml, levelsOf as stLevelsOf, zoneOf, type StDraw, type StLevel, type StEdits, type StSpark, type StageRow, type StagesDoc, type UiState as StUi } from './stages';
import { parseStagesHash, boardHref, sectorStripHtml, boardStocks, minisHtml, largeChartHtml, loadBoardDaily, smaPoints, srDrawings, BOARD_FILTERS, type BoardDoc, type BoardStock, type StagesRoute } from './sectorBoard';
import { LIVES_UI_DEF, filterLives, livesTableHtml, livesToolbarHtml, mentorsOf, type Live as LiveRow, type LivesFilters } from './lives';
import { EN_UI_DEF, asStageRow as enAsStageRow, detailHtml as enDetailHtml, listHtml as enListHtml, loadEntryDaily, rowsOf, rulesHtml as enRulesHtml, tvSym as enTvSym, type EnTab, type EnUi, type EntriesDoc } from './entries';
import { ROI_RECS, roiBadgeHtml, roiPanelHtml, type RoiAnalysis } from './roi';
import type { Bar, Command, Drawing, FeedbackCategory, Label, Row, Watch } from './types';

// OAuth error coming back from Google / Supabase (e.g. a non-owner account rejected by the server), read before the
// Supabase client clears the URL
const authErr = (() => { const q = new URLSearchParams(location.hash.replace(/^#/, '') + '&' + location.search.replace(/^\?/, '')); return q.get('error_description') || q.get('error') || ''; })();
const api = makeApi();
if (api.dataFetch) setDataFetcher((p) => api.dataFetch!(p));
const app = document.getElementById('app')!;
const LS = 'srs-app-v1';

// ---------------- state ----------------
const S = {
  email: null as string | null,
  rows: [] as Row[],
  byT: new Map<string, Row>(),
  reportDate: null as string | null,
  watch: new Map<string, Watch>(),
  drawings: new Map<string, Drawing>(),
  labels: [] as Label[],
  commands: [] as Command[],
  ui: { q: '', f: {} as Filters, list: 'all' as string, lastT: null as string | null, fOpen: false as boolean, sort: 'default', tf: 'W' as 'W' | 'D', niWeeks: 8 as number, researchOpen: true as boolean, ma: [] as number[], fib: false, earn: true as boolean, expert: true as boolean, ...JSON.parse(localStorage.getItem(LS) || '{}') },
  ticker: null as string | null,
  selected: null as string | null,
  tap: null as null | { kind: 'zone' | 'long'; pts: number[]; date: string | null },
  loaded: false,
  positions: [] as Position[],
  quotes: new Map<string, Quote>(),
  research: new Map<string, Research>(),
  roi: new Map<string, RoiAnalysis>(),
  lists: [] as StockList[],
};
// old single-select chip (before 2026-10-26) -> the equivalent independent filter
{ const c = (S.ui as any).chip as string | undefined; delete (S.ui as any).chip; if (c && c !== 'all') applyChip(S.ui.f, c); }
function applyChip(f: Filters, c: string) {
  const m: Record<string, string> = { pass: 'st_pass', waiting: 'st_pass', review: 'st_review', obsolete: 'st_obsolete', hammer: 'hammer', position: 'position', watch: 'starred', mine: 'mine', commands: 'commands' };
  if (c === 'ni') f.unfit = { on: true, mode: 'only' }; else if (m[c]) f[m[c]] = { ...(f[m[c]] || {}), on: true };
  if (c === 'watch') f.unfit = { on: true, mode: 'all' }; // the old ★ chip listed starred tickers even when marked unfit
}
const saveUi = () => localStorage.setItem(LS, JSON.stringify(S.ui));

// ---------------- helpers ----------------
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fmt = (x: unknown, d = 2) => (x == null || x === '' || Number.isNaN(+x!) ? '—' : (+x!).toFixed(d));
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
let toastT = 0;
function toast(msg: string, err = false) {
  const t = document.getElementById('toast')!;
  t.textContent = msg; t.hidden = false; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = window.setTimeout(() => (t.hidden = true), 2600);
}
async function guard<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try { const r = await p; if (ok) toast(ok); return r; } catch (e: any) { toast('שגיאה: ' + (e?.message || e), true); return undefined; }
}

const BADGES: Record<string, [string, string]> = {
  pass: ['PASS', 'b-pass'], redvol: ['נר אדום עם מחזור גבוה · נסגר מתחת לאזור', 'b-wait'], redvolok: ['נר אדום עם מחזור גבוה · האזור נשמר', 'b-off'], invh: ['פטיש הפוך', 'b-wait'], review: ['לבדיקה', 'b-review'],
  obsolete: ['לא עדכני', 'b-obs'], hammer: ['פטיש', 'b-hammer'], position: ['פוזיציה', 'b-pos'], off_screen: ['מחוץ לסריקה', 'b-off'],
  trend_up: ['מגמה: עלייה', 'b-tup'], trend_down: ['מגמת ירידה', 'b-tdown'], trend_sideways: ['מגמה: דשדוש', 'b-tside'],
  watch: ['מעקב', 'b-watch'], ni: ['לא מתאימה לשיטה', 'b-ni'], nodata: ['אין נתונים עדיין', 'b-off'],
};
/** Last-week candles (Eyal 2026-10-23 / 2026-10-24): inverted hammer (BFH) = information only since 2026-10-26;
 *  red high-volume last week (healthy red bar on above-average volume): a PASS / entry gate since 2026-11-09, and since
 *  2026-11-16 ONLY when that week closed below the zone in use = the planned SL of the Long that counts (zone bottom
 *  without a Long). Eyal: "there is no separate falling-knife criterion - if the zone held, the stock is legitimate". */
const RED_VOL_HE = 'נר אדום עם מחזור גבוה בשבוע האחרון';
const KNIFE_HE = RED_VOL_HE + ' — נסגר מתחת לאזור';
/** 'below' = the loud red week closed under the planned SL (blocks), 'held' = the zone held (info), null = no such week.
 *  Live: against the Long / zone that count now; older exports without red_vol_loud: the exported flag. */
function redVolOf(r: Row): 'below' | 'held' | null {
  if (r.red_vol_loud == null) return r.f_no_red_vol_week === false ? 'below' : null;
  if (!r.red_vol_loud) return null;
  const lg = countedOf(r.ticker, 'long'), z = countedOf(r.ticker, 'zone');
  const n = (x: unknown) => (x == null || (x as any) === '' || !isFinite(+(x as any)) ? null : +(x as any));
  const ref = lg ? n(lg.stop) : z ? n(z.zone_bottom) : n(r.red_vol_ref);
  const c = n(r.red_vol_close);
  if (ref == null || c == null) return r.f_no_red_vol_week === false ? 'below' : 'held';
  return c < ref ? 'below' : 'held';
}
const ddmm = (iso: unknown) => (typeof iso === 'string' && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
function waitShort(r: Row): string {
  const parts: string[] = [];
  if (r.f_no_inv_hammer === false) parts.push(`פטיש הפוך ${ddmm(r.inv_hammer_week_date)}`);
  const rv = redVolOf(r);
  if (rv) parts.push(`${RED_VOL_HE} ${ddmm(r.red_vol_week_date)} · מחזור ${fmt(r.red_vol_ratio, 2)}× ממוצע 30 יום · ${rv === 'below' ? 'נסגר מתחת לאזור' : 'האזור נשמר'}`);
  return parts.join(' · ');
}
function waitLong(r: Row): string {
  const parts: string[] = [];
  if (r.f_no_inv_hammer === false) parts.push(`הנר השבועי של השבוע שהסתיים ב-${ddmm(r.inv_hammer_week_date)} הוא פטיש הפוך — הקונים נדחו למעלה, סימן שלילי. מידע בלבד, לא משנה את ה-PASS.`);
  const rv = redVolOf(r);
  if (rv) parts.push(`${RED_VOL_HE}: נר שבועי אדום בריא בשבוע שהסתיים ב-${ddmm(r.red_vol_week_date)} (גוף ${fmt(r.red_vol_body_pct, 0)}% מהטווח), עם מחזור יומי ממוצע פי ${fmt(r.red_vol_ratio, 2)} מממוצע 30 ימי המסחר שלפניו. ` +
    (rv === 'below' ? 'הנר נסגר מתחת לאזור (מתחת ל-SL המתוכנן), כלומר הרמה נשברה — לא ב-PASS. מחפשים את רמת התמיכה הבאה שלא נשברה.' : 'האזור נשמר (הסגירה מעל ה-SL המתוכנן), ולכן המניה לגיטימית — מידע בלבד, לא חוסם PASS.'));
  return parts.join(' ');
}
const badgeHtml = (b: string) => (BADGES[b] ? `<span class="badge ${BADGES[b][1]}">${BADGES[b][0]}</span>`
  : b.startsWith('rrfail:') ? `<span class="badge b-obs" dir="rtl">FAIL · ${esc(b.slice(7))}</span>` : '');

// ---------------- live PASS (Eyal 2026-10-23: re-check R:R whenever a drawing changes) ----------------
// PASS = exported gates ($vol, no earnings <= 14d, 3y history) AND from above AND the R:R of the ticker's
// CURRENT Long in the app >= 2. The Long that counts = newest active / approved long row (same pick as
// srs_app/app_drawings.build_store, which the nightly export uses). No Long -> R:R unknown -> not PASS.
const RR_MIN = 2;
const GATES = ['f_dollar_vol', 'f_no_earnings_14d', 'f_history'] as const;
const stamp = (d: Drawing) => String(d.updated_at || d.created_at || '');
function countedOf(t: string, kind: 'zone' | 'long'): Drawing | null {
  let best: Drawing | null = null;
  for (const d of S.drawings.values()) {
    if (d.ticker !== t || d.kind !== kind || (d.status !== 'active' && d.status !== 'approved')) continue;
    if (!best || stamp(d) > stamp(best)) best = d;
  }
  return best;
}
interface Live { status: 'PASS' | 'FAIL'; rr: number | null; gatesOk: boolean; why: string; fromBelow: boolean; knife?: boolean }
/** Mirror of report_filters.zone_approach: trailing closes under the zone = pullback in progress (skipped); then the
 * most recent weekly close outside [zb - tol, zt] decides (tol = 0.25 weekly ATR). */
function zoneApproach(closes: number[], zb: number, zt: number, tol: number): 'above' | 'below' | 'inside' {
  const lo = Math.min(zb, zt), hi = Math.max(zb, zt);
  let k = closes.length;
  while (k > 0 && closes[k - 1] < lo) k--;
  for (let i = k - 1; i >= 0; i--) {
    if (closes[i] > hi) return 'above';
    if (closes[i] < lo - tol) return 'below';
  }
  return 'inside';
}
const FROM_ABOVE_TOL_ATR = 0.25;
/** f_from_above live (Eyal 2026-10-24, USB): re-checked against the zone that counts now; no zone / closes -> export. */
function fromBelowOf(r: Row): boolean {
  const z = countedOf(r.ticker, 'zone');
  const cl = r.wk_closes;
  if (z && z.zone_top != null && z.zone_bottom != null && cl && cl.length) return zoneApproach(cl, +z.zone_bottom, +z.zone_top, FROM_ABOVE_TOL_ATR * (Number(r.weekly_atr) || 0)) === 'below';
  return r.f_from_above === false;
}
/** Dow trend label of the row (tech_trend); his manual verdict (f_technical true) counts as an uptrend */
function trendOf(r: Row): 'up' | 'down' | 'sideways' | null {
  const t = r.tech_trend;
  if (r.f_technical === true) return 'up';
  return t === 'up' || t === 'down' || t === 'sideways' ? t : null;
}
const TREND_WHY: Record<string, string> = { down: 'מגמת ירידה', sideways: 'מגמה: דשדוש' };
function liveOf(r: Row): Live | null {
  if (GATES.some((g) => r[g] === undefined)) return null; // no gate data exported for this row -> keep the export
  const gatesOk = GATES.every((g) => r[g] === true);
  const lg = countedOf(r.ticker, 'long');
  const q = lg ? rr(lg.entry, lg.stop, lg.target) : null;
  const rrOk = q != null && q >= RR_MIN;
  const fromBelow = fromBelowOf(r);
  // earnings week (Eyal 2026-10-31, CHRW): the last completed week (or the running one) traded a report -> not PASS
  // until the following week closes. Only an explicit false blocks (older exports lack the column).
  const earnWeek = r.f_after_earnings_week === false;
  // red high-volume last week (Eyal 2026-11-09 / 2026-11-16): blocks only when it closed below the planned SL of the
  // Long that counts now (the zone broke); the zone held -> legitimate (info badge only).
  const knife = redVolOf(r) === 'below';
  // primary uptrend (Dow, Eyal 2026-11-16) is a PASS condition: sideways / downtrend -> FAIL (an older export without
  // the column does not block)
  const trendOk = r.f_technical !== false;
  const status = !gatesOk || !trendOk || !rrOk || fromBelow || earnWeek || knife ? 'FAIL' : 'PASS'; // WAIT cancelled 2026-10-26 (inverted hammer = info)
  const tr = trendOf(r);
  const why = gatesOk && !trendOk ? (tr && TREND_WHY[tr]) || 'אין מגמת עליה'
    : fromBelow ? 'חזרה לאזור מלמטה'
    : earnWeek ? 'שבוע דוחות — ממתינים לסגירת השבוע הבא'
    : knife ? KNIFE_HE
    : rrOk ? '' : q == null ? (lg ? 'R:R לא תקין' : 'אין לונג') : `R:R ${q.toFixed(2)} < ${RR_MIN}`;
  return { status, rr: q, gatesOk, why, fromBelow, knife };
}
const liveRR = (r: Row) => { const l = liveOf(r); return l ? l.rr : (r.tv_rr ?? null); };
/** Levels of the Long that counts for the row (same pick as liveOf; rows without exported gates fall back to the export). */
function longLevels(r: Row): { entry: number | null; stop: number | null; target: number | null } | null {
  const lg = countedOf(r.ticker, 'long');
  if (lg) return { entry: lg.entry, stop: lg.stop, target: lg.target };
  if (liveOf(r)) return null;
  const n = (x: unknown) => (x == null || x === '' ? null : +x);
  return r.tv_entry != null ? { entry: n(r.tv_entry), stop: n(r.tv_sl), target: n(r.tv_tp) } : null;
}
/** List card line (Eyal 2026-10-24): R:R + shares / $ risk / $ reward at up to maxRisk per position (sizing.ts). */
const usd = (x: number) => '$' + (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(x % 1 ? 2 : 0));
function sizingHtml(r: Row): string {
  const L = longLevels(r), mr = maxRiskUsd();
  const z = L ? sizeLong(L.entry, L.stop, L.target, mr) : null;
  const q = liveRR(r);
  const rrS = `<span class="sz-rr" dir="ltr">R:R ${q == null ? "—" : q.toFixed(2)}</span>`;
  if (!z) return `<div class="r5 small" data-sizing="none">${rrS}<span class="muted">${L ? 'לונג לא תקין' : 'אין לונג'}</span></div>`;
  if (!z.shares) return `<div class="r5 small" data-sizing="wide" data-shares="0">${rrS}<span class="sz-wide">סטופ רחב מ-<bdi dir="ltr">${usd(mr)}</bdi> למניה (<bdi dir="ltr">${usd(z.perShare)}</bdi>)</span></div>`;
  return `<div class="r5 small" data-sizing="ok" data-shares="${z.shares}" data-risk="${z.risk}" data-reward="${z.reward}">${rrS}`
    + `<span><bdi dir="ltr">${z.shares}</bdi> מניות</span>`
    + `<span>סיכון <b class="sz-risk"><bdi dir="ltr">${usd(z.risk)}</bdi></b></span>`
    + `<span>רווח <b class="sz-rew"><bdi dir="ltr">${usd(z.reward)}</bdi></b></span></div>`;
}
// institutional ownership % + short float % next to every ticker (Eyal 2026-10-31); funds have none on FinViz -> '—'
const pctTxt = (v: unknown, big: boolean) => { const n = numOrNull(v); return n == null ? '—' : `${big && n >= 10 ? Math.round(n) : n.toFixed(1)}%`; };
const ownTitle = (r: Row) => `FinViz${r.own_date ? ' · ' + r.own_date : ''}: Inst Own ${pctTxt(r.inst_own_pct, false)}, Short Float ${pctTxt(r.short_float_pct, false)}`;
const ownInner = (r: Row) => `מוסדיים <bdi dir="ltr" class="own-i">${pctTxt(r.inst_own_pct, true)}</bdi> · SF <bdi dir="ltr" class="own-s">${pctTxt(r.short_float_pct, false)}</bdi>`;
const ownHtml = (r: Row) => `<div class="own small muted" data-own="${esc(r.ticker)}" title="${esc(ownTitle(r))}">${ownInner(r)}</div>`;
const secHtml = (r: Row) => {
  const sec = r.sector as string | null | undefined, ind = r.industry as string | null | undefined;
  return `<div class="r4 small muted" data-sector="${esc(sec || '')}"><span>תחום:</span> <bdi dir="ltr">${sec || ind ? esc([sec || '—', ind || '—'].join(' · ')) : '—'}</bdi></div>`;
};

/** What the chart / spark / stock page render (Eyal 2026-11-02 23:13 "תשאיר רק את המומחים"): only the zone and the Long
 *  that count (newest active / approved row per kind = the expert pair, or a drawing he makes from now on). Obsolete,
 *  retired, rejected and older rows are never drawn. */
function shownDrawings(t: string): Drawing[] { return [countedOf(t, 'zone'), countedOf(t, 'long')].filter((d): d is Drawing => !!d); }
/** chart drawings = the counted ones + his BROKEN drawings (Eyal 2026-11-16: a weekly close under his planned SL): kept
 *  visible, dashed grey 'שלך · נשבר', read-only copies (id 'broken:<id>', never saved); the next lower expert zone is
 *  the plan that counts. His rows are never deleted / changed. */
function chartDrawings(t: string): Drawing[] {
  const out = shownDrawings(t);
  const ids = new Set((expertOf(t)?.his_broken?.ids || []).map(String));
  if (ids.size) for (const d of S.drawings.values())
    if (d.ticker === t && ids.has(String(d.id)) && d.status !== 'deleted' && !out.some((o) => o.id === d.id))
      out.push({ ...d, id: 'broken:' + d.id, broken: true } as Drawing);
  return out;
}
/** his own live drawings (app / TV), for the ✎ badge and the 'my drawings' chip */
function hisDrawings(t: string) { return userDrawings(t).filter((d) => d.source === 'user' || d.source === 'tv'); }
function userDrawings(t: string) { return [...S.drawings.values()].filter((d) => d.ticker === t && d.status !== 'obsolete' && d.status !== 'deleted'); }
function isNi(t: string): boolean {
  const l = latestLabel(t, 'not_interesting');
  return !!l && l.value === 'yes' && (!l.until || l.until >= today());
}
const isWatched = (t: string) => S.watch.has(t);
function allRows(): Row[] {
  const out = [...S.rows];
  for (const t of S.watch.keys()) if (!S.byT.has(t)) out.push({ ticker: t, status: 'WATCH', badges: ['nodata'], has_candles: false });
  return out;
}
function badgesOf(r: Row): string[] {
  const live = liveOf(r);
  // 'waiting' (WAIT) and 'needs_drawing' are gone (Eyal 2026-10-26): never shown even from an older export
  const b = (live ? r.badges.filter((x) => x !== 'pass') : [...r.badges]).filter((x) => x !== 'waiting' && x !== 'needs_drawing');
  if (live?.status === 'PASS') b.unshift('pass');
  else if (live && live.gatesOk && live.why) b.unshift('rrfail:' + live.why); // would pass except the R:R

  if (r.f_no_inv_hammer === false) b.push('invh');
  // Dow trend on weekly swings (Eyal 2026-11-16): עלייה / ירידה / דשדוש on the card and the stock page
  const tr = trendOf(r); if (tr) b.push('trend_' + tr);
  const rv = redVolOf(r);
  if (rv === 'below') b.push('redvol'); else if (rv === 'held') b.push('redvolok');
  if (isWatched(r.ticker)) b.unshift('watch');
  if (isNi(r.ticker)) b.unshift('ni');
  return b;
}
const normT = (q: string) => q.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
async function toggleWatch(t: string) {
  if (isWatched(t)) { S.watch.delete(t); refreshViews(); await guard(api.removeWatch(t), 'הוסר מהמעקב'); }
  else { S.watch.set(t, { ticker: t, note: null }); refreshViews(); await guard(api.addWatch(t), 'נוסף למעקב ★'); }
}
/** 'לא מתאימה לשיטה' (Eyal 2026-10-24: merges 'לא מעניינת' + 'לא טכנית'). Stored as the existing label
 *  `not_interesting` (value yes, until = return date) so the nightly exclusions keep working; note = 'unfit' or
 *  'unfit: <reason>' marks the merged kind (sync.unfit_marks reads it as a "doesn't fit / not technical" verdict too). */
const UNFIT_WEEKS = [4, 8, 12, 26];
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function setNi(t: string, weeks: number | null, on: boolean, untilDate?: string | null, reason?: string) {
  const until = on ? (untilDate || addDays(today(), 7 * (weeks || 8))) : null;
  const note = on ? (reason?.trim() ? `unfit: ${reason.trim()}` : 'unfit') : null;
  const l: Label = { ticker: t, label: 'not_interesting', value: on ? 'yes' : 'no', note, asof: today(), until, created_at: new Date().toISOString() };
  S.labels = S.labels.filter((x) => !(x.ticker === t && x.label === l.label && x.asof === l.asof)); S.labels.push(l);
  unfitOpen = false;
  refreshViews();
  await guard(api.upsertLabel(l), on ? `לא מתאימה לשיטה · חוזרת ב-${ddmm(until)}` : 'חזרה לרשימה');
}
let unfitOpen = false;
/** status line + undo when marked; else duration picks (default 8 weeks) + custom date + optional reason */
function unfitHtml(t: string): string {
  const l = latestLabel(t, 'not_interesting');
  if (isNi(t)) {
    const days = l?.until ? Math.round((Date.parse(l.until) - Date.parse(today())) / 864e5) : null;
    const why = l?.note && l.note.startsWith('unfit: ') ? l.note.slice(7) : '';
    return `<div class="unfit on"><span class="badge b-ni" id="unfitState">לא מתאימה לשיטה${l?.until ? ` · חוזרת ב-${ddmm(l.until)}${days != null ? ` (עוד ${days} ימים)` : ''}` : ' · ללא תאריך חזרה'}</span>
      ${why ? `<span class="muted small">${esc(why)}</span>` : ''}<button id="niOff" class="ok small">החזר עכשיו</button></div>`;
  }
  const w = UNFIT_WEEKS.includes(S.ui.niWeeks) ? S.ui.niWeeks : 8;
  return `<div class="unfit"><div class="row2 wk">${UNFIT_WEEKS.map((n) => `<button class="wkb ${n === w ? 'on' : ''}" data-w="${n}">${n} ש׳</button>`).join('')}
      <label class="small muted">או עד <input id="unfitDate" type="date" dir="ltr" min="${addDays(today(), 1)}"/></label></div>
    <div class="row2"><input id="unfitWhy" class="grow" placeholder="סיבה (לא חובה)"/><button id="niOn" class="bad">לא מתאימה לשיטה</button></div>
    <div class="muted small" id="unfitWhen">תחזור לרשימה ב-${ddmm(addDays(today(), 7 * w))}</div></div>`;
}
function bindUnfit(root: ParentNode, t: string) {
  const sel = () => +(($('.wkb.on', root) as HTMLElement | null)?.dataset.w || 8);
  const when = () => { const d = ($('#unfitDate', root) as HTMLInputElement | null)?.value; const e = $('#unfitWhen', root); if (e) e.textContent = `תחזור לרשימה ב-${ddmm(d || addDays(today(), 7 * sel()))}`; };
  root.querySelectorAll<HTMLButtonElement>('.wkb').forEach((b) => (b.onclick = () => {
    root.querySelectorAll('.wkb').forEach((x) => x.classList.toggle('on', x === b));
    const di = $('#unfitDate', root) as HTMLInputElement | null; if (di) di.value = '';
    S.ui.niWeeks = +b.dataset.w!; saveUi(); when();
  }));
  const di = $('#unfitDate', root) as HTMLInputElement | null; if (di) di.onchange = when;
  const on = $('#niOn', root); if (on) on.onclick = () => setNi(t, sel(), true, di?.value || null, ($('#unfitWhy', root) as HTMLInputElement | null)?.value);
  const off = $('#niOff', root); if (off) off.onclick = () => setNi(t, null, false);
}
function refreshViews() {
  if (location.hash.startsWith('#/stages')) { stSyncWatch(); return; }
  if (cv && S.ticker) { renderHeader(); syncChart(); renderPanel(); }
  if ($('.list')) updateListBody();
}
function latestLabel(t: string, label: string): Label | undefined {
  let best: Label | undefined;
  for (const l of S.labels) if (l.ticker === t && l.label === label) {
    if (!best || l.asof > best.asof || (l.asof === best.asof && (l.created_at || '') > (best.created_at || ''))) best = l;
  }
  return best;
}

// ---------------- distance to the zone (Eyal 2026-10-24: sort by proximity instead of a near-zone PASS gate) ----------------
// Live zone = the zone that counts now (countedOf, same pick as the stock page); no app zone -> exported TV zone.
// dist = 0 inside [bottom, top], else |price - nearest edge| / weekly ATR (= report_filters.compute_near_zone).
interface ZoneDist { atr: number; side: 'inside' | 'above' | 'below' }
const numOrNull = (x: unknown) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x);
/** Zone that counts now for a ticker: newest active / approved app zone, else the exported TV zone. */
function liveZoneOf(t: string, r?: Row): { top: number; bottom: number } | null {
  const z = countedOf(t, 'zone');
  const top = z ? numOrNull(z.zone_top) : numOrNull(r?.tv_zone_top), bot = z ? numOrNull(z.zone_bottom) : numOrNull(r?.tv_zone_bottom);
  return top == null || bot == null ? null : { top: Math.max(top, bot), bottom: Math.min(top, bot) };
}
function zoneDistOf(r: Row): ZoneDist | null {
  const z = countedOf(r.ticker, 'zone');
  const n = numOrNull;
  let top = z ? n(z.zone_top) : n(r.tv_zone_top), bot = z ? n(z.zone_bottom) : n(r.tv_zone_bottom);
  const px = n(r.current_price), a = n(r.weekly_atr);
  if (top == null || bot == null || px == null) return null;
  if (bot > top) [top, bot] = [bot, top];
  const side = px > top ? 'above' : px < bot ? 'below' : 'inside';
  const d = side === 'inside' ? 0 : side === 'above' ? px - top : bot - px;
  if (!a || a <= 0) return !z && r.tv_zone_dist_atr != null ? { atr: +r.tv_zone_dist_atr, side } : null;
  return { atr: d / a, side };
}
function zoneDistHtml(r: Row): string {
  const z = zoneDistOf(r);
  if (!z) return `<div class="r6 small muted" data-zdist="">מרחק מהאזור: אין אזור</div>`;
  const where = z.side === 'inside' ? ' (בתוך האזור)' : z.side === 'below' ? ' (מתחת לאזור)' : '';
  return `<div class="r6 small" data-zdist="${z.atr.toFixed(4)}">מרחק מהאזור: <b dir="ltr">${z.atr.toFixed(1)} ATR</b>${where}</div>`;
}

// ---------------- Fibonacci confluence (Eyal 2026-10-24; informational, NOT a PASS gate) ----------------
// Anchor = last confirmed weekly swing low -> highest high after it (indicators.ts = srs_app/fib.py, RULES.md §Fib).
// Price near a key level: within 0.25 weekly ATR; zone coincides: key level inside the live zone ± 0.1 weekly ATR.
function fibText(f: { low: number; high: number }, atrW: number | null | undefined, price: number | null | undefined, z: { top: number; bottom: number } | null): string {
  const c = fibConfluence(f, atrW, price, z?.top, z?.bottom);
  const parts: string[] = [];
  if (c.priceLevel != null) parts.push(`המחיר ליד פיבו <b dir="ltr">${c.priceLevel}</b>`);
  if (c.zoneLevels.length) parts.push(`האזור מתלכד עם פיבו <b dir="ltr">${c.zoneLevels.join(' / ')}</b>`);
  return parts.join(' · ');
}
function rowFib(r: Row): { low: number; high: number } | null {
  const m = fibManual(r.ticker); if (m) return m; // his own anchors win everywhere
  const lo = numOrNull(r.fib_low), hi = numOrNull(r.fib_high);
  return lo == null || hi == null ? null : { low: lo, high: hi };
}
function fibRowHtml(r: Row): string {
  const f = rowFib(r); if (!f) return '';
  const txt = fibText(f, numOrNull(r.fib_atr) ?? numOrNull(r.weekly_atr), numOrNull(r.current_price), liveZoneOf(r.ticker, r));
  return txt ? `<div class="r7 small fibline">פיבונאצי${fibManual(r.ticker) ? ' (ידני)' : ''}: ${txt}</div>` : '';
}

// reversal candles (revc.json) are loaded only once a 'reversal candle touching the level' filter is on
let revc: Awaited<ReturnType<typeof loadRevc>> | null = null, revcLoading = false;
function needRevc(fs: Filters) {
  if (revc || revcLoading || !(fs.revWZ?.on || fs.revDZ?.on)) return;
  revcLoading = true;
  loadRevc().then((m) => { revc = m; revcLoading = false; if ($('.list')) updateListBody(); });
}
function filtered(): Row[] {
  const q = S.ui.q.trim().toUpperCase();
  const list = curList(), fs = effectiveFilters(list, S.ui.f);
  needRevc(fs);
  let base = allRows();
  if (list.kind === 'static') {
    const want = new Set(list.tickers);
    base = base.filter((r) => want.has(r.ticker));
    for (const t of list.tickers) if (!base.some((r) => r.ticker === t)) base.push({ ticker: t, status: 'LIST', badges: ['nodata'], has_candles: false });
  }
  let rows = base.filter((r) => {
    if (q && !r.ticker.includes(q)) return false;
    return matches(factsOf(r), fs); // list criteria + independent filters, logical AND (filters.ts, lists.ts)
  });
  const num = (x: unknown) => (x == null ? -Infinity : +x);
  const s = S.ui.sort;
  if (s === 'ticker') rows = [...rows].sort((a, b) => a.ticker.localeCompare(b.ticker));
  else if (s === 'rr') rows = [...rows].sort((a, b) => num(liveRR(b)) - num(liveRR(a)));
  else if (list.id === 'expertwatch' && s === 'default') {   // the watchlist's own ranking (ready first)
    rows = [...rows].sort((a, b) => (watchOf(a.ticker)?.rank ?? 1e9) - (watchOf(b.ticker)?.rank ?? 1e9));
  }
  else if (s === 'zone') {
    const zd = new Map(rows.map((r) => [r.ticker, zoneDistOf(r)?.atr ?? Infinity]));
    const pz = new Map(rows.map((r) => [r.ticker, badgesOf(r).includes('pass') ? 0 : 1]));
    rows = [...rows].sort((a, b) => zd.get(a.ticker)! - zd.get(b.ticker)! || pz.get(a.ticker)! - pz.get(b.ticker)! || a.ticker.localeCompare(b.ticker)); // no zone -> last; ties: PASS first
  }
  else if (s === 'expertnear') {   // closest to the expert zone first (weekly ATRs); no expert level -> last; ties: higher score first
    const ed = new Map(rows.map((r) => [r.ticker, expertDistOf(r.ticker)?.atr ?? Infinity]));
    rows = [...rows].sort((a, b) => ed.get(a.ticker)! - ed.get(b.ticker)! || num(expertScoreOf(b.ticker)) - num(expertScoreOf(a.ticker)) || a.ticker.localeCompare(b.ticker));
  }
  else if (s === 'expert') {   // expert-zone score, highest first; no expert level -> last (Eyal 2026-11-01)
    rows = [...rows].sort((a, b) => num(expertScoreOf(b.ticker)) - num(expertScoreOf(a.ticker)) || a.ticker.localeCompare(b.ticker));
  }
  else if (s === 'confirm') {   // confirmation pattern on the level: entry signal first, then weekly, then daily (Eyal 2026-11-16)
    const ck = new Map(rows.map((r) => { const l = confOf(r.ticker, r); return [r.ticker, l ? confRank(l) : 9] as const; }));
    rows = [...rows].sort((a, b) => ck.get(a.ticker)! - ck.get(b.ticker)! || num(liveRR(b)) - num(liveRR(a)) || a.ticker.localeCompare(b.ticker));
  }
  else if (s === 'hammer') {
    // only gated hammers (badge from export_data.hammer_ok) rank by hammer score
    const hs = (r: Row) => num(r.badges.includes('hammer') ? r.hammer_score : null);
    rows = [...rows].sort((a, b) => hs(b) - hs(a) || a.ticker.localeCompare(b.ticker));
  }
  else {
    const rank = (r: Row) => { const bs = badgesOf(r); return bs.includes('position') ? 0 : isWatched(r.ticker) ? 0.5 : bs.includes('pass') ? 1 : bs.includes('review') ? 2 : r.badges.includes('hammer') ? 3 : 5; };
    const rk = new Map(rows.map((r) => [r.ticker, [rank(r), num(liveRR(r))] as const]));
    rows = [...rows].sort((a, b) => rk.get(a.ticker)![0] - rk.get(b.ticker)![0] || rk.get(b.ticker)![1] - rk.get(a.ticker)![1] || a.ticker.localeCompare(b.ticker));
  }
  return rows;
}

/** Days to the next earnings, live from earnings_date (Israel today); null = no date. Eyal 2026-10-26:
 *  earnings_none = no date in TradingView / Yahoo / Nasdaq (ETFs...) -> 'אין דוחות', passes the 14-day gate;
 *  earnings_estimated = last report + 91 days (no next date published yet). */
function daysToEarn(r: Row): number | null {
  const ed = typeof r.earnings_date === 'string' ? r.earnings_date.slice(0, 10) : null;
  return ed ? daysBetween(today(), ed) : null;
}
function earnShort(r: Row): string {
  if (r.earnings_none) return '';
  const d = daysToEarn(r);
  return d == null ? '' : r.earnings_estimated ? `earn ~${d}d (est.)` : `earn ${d}d`;
}
// ---------------- per-row facts for the filters (export values + live app values) ----------------
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const bool = (x: unknown) => (x === true ? true : x === false ? false : null);
function factsOf(r: Row): Facts {
  const bs = badgesOf(r), live = liveOf(r), td = today();
  const ed = typeof r.earnings_date === 'string' ? r.earnings_date.slice(0, 10) : null;
  const zd = zoneDistOf(r);
  const f = rowFib(r);
  const fc = f ? fibConfluence(f, numOrNull(r.fib_atr) ?? numOrNull(r.weekly_atr), numOrNull(r.current_price), liveZoneOf(r.ticker, r)?.top, liveZoneOf(r.ticker, r)?.bottom) : null;
  const wa = numOrNull(r.weekly_atr);
  return {
    technical: bool(r.f_technical),
    rr: liveRR(r),
    revD: (r.rev_d as Facts['revD']) || {}, revW: (r.rev_w as Facts['revW']) || {},
    revDC: revc?.[r.ticker]?.d || [], revWC: revc?.[r.ticker]?.w || [], zone: liveZoneOf(r.ticker, r),
    daysToEarn: ed ? daysBetween(td, ed) : null, earnNone: r.earnings_none === true,
    unfit: isNi(r.ticker),
    status: live ? live.status : bs.includes('pass') ? 'PASS' : String(r.status || ''),
    needsDrawing: bs.includes('needs_drawing'), review: bs.includes('review'), obsolete: bs.includes('obsolete'), hammer: bs.includes('hammer'),
    position: bs.includes('position') || S.positions.some((p) => p.ticker === r.ticker),
    starred: isWatched(r.ticker), mine: hisDrawings(r.ticker).length > 0, commands: S.commands.some((x) => x.ticker === r.ticker),
    zoneDist: zd ? zd.atr : null,
    dollarVol: numOrNull(r.dollar_vol_30d),
    history: bool(r.f_history),
    tradable: wa == null ? null : wa < maxRiskUsd(),
    fromAbove: live ? !live.fromBelow : bool(r.f_from_above),
    noInvHammer: bool(r.f_no_inv_hammer), noRedVol: redVolOf(r) === 'below' ? false : bool(r.f_no_red_vol_week) == null ? null : true, // live: closed below the zone that counts now
    smoothWeeks: numOrNull(r.smooth_streak_weeks),
    sector: (r.sector as string) || null,
    instOwn: numOrNull(r.inst_own_pct), shortFloat: numOrNull(r.short_float_pct),
    fib: !!fc && (fc.priceLevel != null || fc.zoneLevels.length > 0),
    expertScore: expertScoreOf(r.ticker),
    expertDist: expertDistOf(r.ticker)?.atr ?? null,
    expertWatch: (() => { const w = watchOf(r.ticker); return w ? { tier: w.tier, rank: w.rank } : null; })(),
    expertHam: (() => { const e = expertOf(r.ticker); return e?.ok ? (e.hammers || []).map((h) => ({ k: h.k, s: h.s })) : null; })(),
    expertBelowK: expertOf(r.ticker)?.closes_below_k ?? null,
    conf: (() => { const l = confOf(r.ticker, r); return l ? { w: l.w.map((p) => p.k), d: l.d.map((p) => p.k), entry: l.entry } : null; })(),
    roiRec: S.roi.get(r.ticker)?.rec_key ?? null,
    today: td,
  };
}

// ---------------- filter panel (Eyal 2026-10-26: each filter on its own, several = AND) ----------------
function fpanelHtml(): string {
  const fs = S.ui.f, sectors = [...new Set(S.rows.map((r) => r.sector).filter(Boolean) as string[])].sort();
  const item = (id: string) => {
    const d = BY_ID.get(id)!, st = fs[id] || { on: false };
    if (d.tri) {
      const m = st.mode || 'hide';
      return `<div class="fi fi-tri" data-f="${id}"><span class="fl">${d.label}:</span>${(['hide', 'only', 'all'] as const).map((k) => `<button class="seg ${m === k ? 'on' : ''}" data-mode="${k}">${{ hide: 'הסתר', only: 'רק הן', all: 'הצג גם' }[k]}</button>`).join('')}</div>`;
    }
    let extra = '';
    if (d.param) { const x = st.x ?? d.param.def; extra += `<input class="fx" type="number" inputmode="decimal" dir="ltr" min="${d.param.min}" max="${d.param.max}" step="${d.param.step}" value="${x}" aria-label="${esc(d.label)}" />${d.param.unit ? `<span class="fu muted">${d.param.unit}</span>` : ''}`; }
    if (d.param2) { const p2 = d.param2, y = st.y ?? p2.def; extra += `${p2.pre ? `<span class="fu muted">${p2.pre}</span>` : ''}<input class="fx2" type="number" inputmode="decimal" dir="ltr" min="${p2.min}" max="${p2.max}" step="${p2.step}" value="${y}" aria-label="${esc(d.label)} ${esc(p2.unit || '')}" />${p2.unit ? `<span class="fu muted">${p2.unit}</span>` : ''}`; }
    if (d.select === 'sector') extra += `<select class="fsel" aria-label="תחום"><option value="">בחר…</option>${sectors.map((x) => `<option ${st.v === x ? 'selected' : ''} value="${esc(x)}">${esc(x)}</option>`).join('')}</select>`;
    if (d.select === 'roiRec') extra += `<select class="fsel" aria-label="המלצת רועי"><option value="">בחר…</option>${ROI_RECS.map((x) => `<option ${st.v === x.key ? 'selected' : ''} value="${x.key}">${esc(x.label)}</option>`).join('')}</select>`;
    let kinds = '';
    if (d.kinds) { const ks = st.kinds?.length ? st.kinds : DEF_KINDS; kinds = `<div class="fk">${REV_KINDS.map((k) => `<button class="kd ${ks.includes(k) ? 'on' : ''}" data-k="${k}">${REV_HE[k]}</button>`).join('')}</div>`; }
    return `<div class="fi ${isActive(id, st) ? 'act' : ''}" data-f="${id}"><label class="ft"><input type="checkbox" ${st.on ? 'checked' : ''} /><span class="fl">${d.label}</span></label>${extra}${kinds}</div>`;
  };
  const grp = (g: string, title: string) => `<div class="fg"><div class="fgt">${title}</div>${FILTERS.filter((d) => d.group === g).map((d) => item(d.id)).join('')}</div>`;
  return grp('main', 'עיקריים') + grp('status', 'סטטוס ואפליקציה') + grp('setup', 'סטאפ ונתונים');
}
function bindFpanel() {
  const fs = S.ui.f, p = $('#fpanel'); if (!p) return;
  const upd = () => { saveUi(); updateListBody(); updateFHead(); };
  p.querySelectorAll<HTMLElement>('.fi').forEach((el) => {
    const id = el.dataset.f!, d = BY_ID.get(id)!;
    const st = () => (fs[id] ||= { on: false });
    el.querySelectorAll<HTMLButtonElement>('.seg').forEach((b) => (b.onclick = () => { st().mode = b.dataset.mode as any; st().on = true; el.querySelectorAll('.seg').forEach((x) => x.classList.toggle('on', x === b)); upd(); }));
    const cb = el.querySelector<HTMLInputElement>('input[type=checkbox]');
    if (cb) cb.onchange = () => { st().on = cb.checked; el.classList.toggle('act', isActive(id, st())); upd(); };
    const nx = el.querySelector<HTMLInputElement>('.fx');
    if (nx) nx.oninput = () => { const v = parseFloat(nx.value); if (!Number.isFinite(v)) return; st().x = v; st().on = true; if (cb) cb.checked = true; el.classList.add('act'); upd(); };
    const ny = el.querySelector<HTMLInputElement>('.fx2');
    if (ny) ny.oninput = () => { const v = parseFloat(ny.value); if (!Number.isFinite(v)) return; st().y = v; st().on = true; if (cb) cb.checked = true; el.classList.add('act'); upd(); };
    const sel = el.querySelector<HTMLSelectElement>('.fsel');
    if (sel) sel.onchange = () => { st().v = sel.value; st().on = !!sel.value; if (cb) cb.checked = st().on; el.classList.toggle('act', isActive(id, st())); upd(); };
    el.querySelectorAll<HTMLButtonElement>('.kd').forEach((b) => (b.onclick = () => {
      const cur = new Set<RevKind>(st().kinds?.length ? st().kinds : DEF_KINDS), k = b.dataset.k as RevKind;
      if (cur.has(k)) { if (cur.size > 1) cur.delete(k); } else cur.add(k);
      st().kinds = REV_KINDS.filter((x) => cur.has(x)); st().on = true; if (cb) cb.checked = true; el.classList.add('act');
      el.querySelectorAll<HTMLElement>('.kd').forEach((x) => x.classList.toggle('on', cur.has(x.dataset.k as RevKind))); upd();
    }));
    void d;
  });
}
function updateFHead() {
  const n = activeCount(S.ui.f), b = $('#ftog'); if (b) b.innerHTML = `סינון${n ? ` <span class="fcount">${n}</span>` : ''} ${S.ui.fOpen ? '▴' : '▾'}`;
  const c = $('#fclear') as HTMLButtonElement | null; if (c) c.hidden = !n;
  const c2 = $('#fclear2') as HTMLButtonElement | null; if (c2) c2.hidden = !n;
}

// ---------------- stock lists (Eyal 2026-10-30): built-in + his own static / dynamic lists, switchable ----------------
const allLists = (): StockList[] => [...BUILTIN_LISTS, ...sortLists(S.lists)];
function curList(): StockList { return allLists().find((l) => l.id === S.ui.list) || BUILTIN_LISTS[0]; }
function listBarHtml(): string {
  const opt = (l: StockList) => `<option value="${esc(l.id)}" ${l.id === curList().id ? 'selected' : ''}>${esc(l.name)}${l.builtin ? '' : l.kind === 'static' ? ` (${l.tickers.length})` : ' 🔎'}</option>`;
  const mine = sortLists(S.lists);
  return `<div class="listbar"><label class="sortlab grow"><span>רשימה:</span><select id="listSel" aria-label="רשימה">
      <optgroup label="קבועות">${BUILTIN_LISTS.map(opt).join('')}</optgroup>
      ${mine.length ? `<optgroup label="הרשימות שלי">${mine.map(opt).join('')}</optgroup>` : ''}
    </select></label><button id="listMgr" class="ghost small btnlike" aria-label="ניהול רשימות">רשימות ✎</button></div>`;
}
function bindListBar() {
  const sel = $('#listSel') as HTMLSelectElement | null;
  if (sel) sel.onchange = () => switchList(sel.value);
  const mg = $('#listMgr'); if (mg) mg.onclick = () => openListSheet();
}
function switchList(id: string) {
  S.ui.list = id; saveUi();
  const sel = $('#listSel') as HTMLSelectElement | null; if (sel && sel.value !== id) sel.value = id;
  updateListBody();
  if (layout === 'split' && S.ticker && !navList().includes(S.ticker)) { const f = navList()[0]; if (f) location.replace('#/t/' + encodeURIComponent(f)); }
}
/** Supabase table (owner-only RLS) is the source of truth; localStorage keeps a copy. Lists made while the table was
 *  unreachable (local only) are pushed up on the next load (migration). */
async function loadLists() {
  const local = loadLocalLists();
  try {
    const remote = await api.loadLists();
    const missing = local.filter((l) => !remote.some((r) => r.id === l.id));
    for (const l of missing) { try { await api.saveList(l); remote.push(l); } catch { /* keep local */ } }
    S.lists = remote;
  } catch { S.lists = local; }
  saveLocalLists(S.lists);
}
async function persistList(l: StockList, ok?: string) {
  const i = S.lists.findIndex((x) => x.id === l.id); if (i >= 0) S.lists[i] = l; else S.lists.push(l);
  saveLocalLists(S.lists);
  await guard(api.saveList(l), ok);
}
async function removeList(id: string) {
  S.lists = S.lists.filter((l) => l.id !== id); saveLocalLists(S.lists);
  if (S.ui.list === id) S.ui.list = 'all';
  saveUi();
  await guard(api.deleteList(id), 'הרשימה נמחקה');
}
function newList(name: string, kind: 'static' | 'dynamic', tickers: string[] = [], f: Filters | null = null): StockList {
  const pos = S.lists.reduce((m, l) => Math.max(m, l.pos), 0) + 1;
  return { id: crypto.randomUUID(), name: name.trim() || (kind === 'static' ? 'רשימה חדשה' : 'חיפוש שמור'), kind, tickers, criteria: kind === 'dynamic' ? { f: f || {} } : null, pos, created_at: new Date().toISOString() };
}
const activeOnly = (fs: Filters): Filters => Object.fromEntries(Object.entries(fs).filter(([id, s]) => isActive(id, s)));
function onListChange(ev: string, row: any, old: any) {
  if (ev === 'DELETE') S.lists = S.lists.filter((l) => l.id !== old?.id);
  else if (row?.id) {
    const l: StockList = { id: row.id, name: row.name, kind: row.kind === 'dynamic' ? 'dynamic' : 'static', tickers: row.tickers || [], criteria: row.criteria || null, pos: +row.pos || 0, created_at: row.created_at, updated_at: row.updated_at };
    const i = S.lists.findIndex((x) => x.id === l.id); if (i >= 0) S.lists[i] = l; else S.lists.push(l);
  }
  saveLocalLists(S.lists);
  afterListsChanged();
}
function afterListsChanged() {
  if (!allLists().some((l) => l.id === S.ui.list)) { S.ui.list = 'all'; saveUi(); }
  const bar = $('.listbar'); if (bar) { bar.outerHTML = listBarHtml(); bindListBar(); }
  if ($('.list')) updateListBody();
  if (cv && S.ticker) renderHeader();
  if (!listSheet.hidden) renderListSheet();
}
const fsummary = (fs: Filters) => {
  const ids = Object.keys(activeOnly(fs));
  return ids.length ? ids.map((id) => { const d = BY_ID.get(id); const s = fs[id]; return d ? `${d.label}${d.param ? ' ' + (s.x ?? d.param.def) : ''}${d.param2 ? ' ' + (d.param2.pre || '') + (s.y ?? d.param2.def) : ''}${d.select ? ' ' + (s.v || '') : ''}${d.tri ? ' (' + ({ hide: 'הסתר', only: 'רק הן', all: 'הצג גם' } as any)[s.mode || 'hide'] + ')' : ''}` : id; }).join(' · ') : 'ללא תנאים';
};
// manager sheet: switch, create (static / from the current filters), rename, delete, add / remove tickers
const listSheet = document.createElement('div');
listSheet.id = 'listSheet'; listSheet.className = 'sheet listsheet'; listSheet.hidden = true;
document.body.append(listSheet);
function openListSheet() { renderListSheet(); listSheet.hidden = false; }
function renderListSheet() {
  const cur = curList(), panel = activeOnly(S.ui.f), np = Object.keys(panel).length;
  const item = (l: StockList) => `<li class="lsi ${l.id === cur.id ? 'cur' : ''}" data-lid="${esc(l.id)}">
      <div class="row2"><button class="ghost lsgo" data-go="${esc(l.id)}">${l.id === cur.id ? '●' : '○'}</button>
        ${l.builtin ? `<b class="grow">${esc(l.name)}</b><span class="badge">קבועה</span>`
          : `<input class="grow lsname" value="${esc(l.name)}" aria-label="שם הרשימה" /><span class="badge ${l.kind === 'static' ? 'b-mine' : 'b-review'}">${l.kind === 'static' ? 'סטטית' : 'חיפוש'}</span><button class="ghost small lsdel" aria-label="מחק רשימה" title="מחק רשימה">🗑</button>`}</div>
      ${l.kind === 'dynamic' && !l.builtin ? `<div class="muted small">${esc(fsummary(l.criteria?.f || {}))}</div>` : ''}
      ${l.kind === 'static' ? `<div class="lstk">${l.tickers.map((t) => `<span class="badge tkb2"><bdi dir="ltr">${esc(t)}</bdi><button class="ghost lsrm" data-rm="${esc(t)}" aria-label="הסר ${esc(t)}">✕</button></span>`).join('') || '<span class="muted small">ריקה</span>'}</div>
        <div class="row2"><input class="grow lsadd" dir="ltr" placeholder="הוסף טיקרים: AAPL, MSFT" autocapitalize="characters" /><button class="small lsaddb">הוסף</button></div>` : ''}
      ${l.kind === 'dynamic' && !l.builtin && l.id === cur.id && np ? `<button class="small lsupd">עדכן את התנאים לפי הסינון הנוכחי (${np})</button>` : ''}
    </li>`;
  listSheet.innerHTML = `<div class="sh-head"><b>רשימות</b><button id="lsClose" class="ghost small" aria-label="סגור">✕</button></div>
    <ul class="lslist">${allLists().map(item).join('')}</ul>
    <div class="lsnew">
      <div class="row2"><input id="lsNewName" class="grow" placeholder="שם לרשימה חדשה" /></div>
      <div class="row2"><button id="lsNewStatic" class="primary small grow">+ רשימה סטטית</button>
        <button id="lsNewDyn" class="small grow" ${np ? '' : 'disabled'} title="שמירת הסינון הפעיל כחיפוש">+ חיפוש מהסינון הנוכחי${np ? ` (${np})` : ''}</button></div>
      ${np ? `<div class="muted small">הסינון הנוכחי: ${esc(fsummary(panel))}${cur.kind === 'dynamic' && !cur.builtin ? '' : cur.id !== 'all' ? ` · בתוך "${esc(cur.name)}"` : ''}</div>` : '<div class="muted small">לחיפוש שמור: הפעל סינון ברשימה, ואז "חיפוש מהסינון הנוכחי".</div>'}
    </div>`;
  $('#lsClose', listSheet)!.onclick = () => { listSheet.hidden = true; };
  listSheet.querySelectorAll<HTMLElement>('.lsi').forEach((li) => {
    const id = li.dataset.lid!, l = () => S.lists.find((x) => x.id === id);
    $('.lsgo', li)!.onclick = () => { switchList(id); renderListSheet(); };
    const nm = $('.lsname', li) as HTMLInputElement | null;
    if (nm) nm.onchange = () => { const x = l(); const v = nm.value.trim(); if (!x || !v || v === x.name) return; persistList({ ...x, name: v }, 'השם עודכן').then(afterListsChanged); };
    const del = $('.lsdel', li); if (del) del.onclick = () => { const x = l(); if (!x || !confirm(`למחוק את הרשימה "${x.name}"?`)) return; removeList(id).then(afterListsChanged); afterListsChanged(); };
    li.querySelectorAll<HTMLButtonElement>('.lsrm').forEach((b) => (b.onclick = () => { const x = l(); if (!x) return; persistList({ ...x, tickers: x.tickers.filter((t) => t !== b.dataset.rm) }).then(afterListsChanged); afterListsChanged(); }));
    const add = $('.lsadd', li) as HTMLInputElement | null, addB = $('.lsaddb', li);
    const doAdd = () => { const x = l(); const ts = parseTickers(add?.value || ''); if (!x || !ts.length) return; persistList({ ...x, tickers: [...x.tickers, ...ts.filter((t) => !x.tickers.includes(t))] }, `נוספו ${ts.length}`).then(afterListsChanged); afterListsChanged(); };
    if (addB) addB.onclick = doAdd;
    if (add) add.onkeydown = (e) => { if (e.key === 'Enter') doAdd(); };
    const upd = $('.lsupd', li); if (upd) upd.onclick = () => { const x = l(); if (!x) return; const f = effectiveFilters(x, S.ui.f); S.ui.f = {}; saveUi(); persistList({ ...x, criteria: { f } }, 'התנאים עודכנו').then(afterListsChanged); refreshFilterPanel(); afterListsChanged(); };
  });
  const nameOf = () => ($('#lsNewName', listSheet) as HTMLInputElement).value;
  $('#lsNewStatic', listSheet)!.onclick = () => { const l = newList(nameOf(), 'static'); persistList(l, 'נוצרה רשימה').then(afterListsChanged); S.ui.list = l.id; saveUi(); afterListsChanged(); };
  $('#lsNewDyn', listSheet)!.onclick = () => {
    // the saved search = the current list's criteria + the active filters, then the panel is cleared (no double filter)
    const l = newList(nameOf(), 'dynamic', [], effectiveFilters(curList(), S.ui.f));
    S.ui.f = {}; S.ui.list = l.id; saveUi(); persistList(l, 'החיפוש נשמר').then(afterListsChanged); refreshFilterPanel(); afterListsChanged();
  };
}
function refreshFilterPanel() { const fb = $('#fbody'); if (fb) { fb.innerHTML = fpanelHtml(); bindFpanel(); } updateFHead(); }
// stock page: add / remove the open stock in his static lists
let listsPopOpen = false;
function renderListsPop() {
  const p = $('#listsPop'); if (!p) return;
  p.hidden = !listsPopOpen || !S.ticker;
  if (p.hidden) return;
  const t = S.ticker!, st = sortLists(S.lists).filter((l) => l.kind === 'static');
  p.innerHTML = `<div class="row2"><b>רשימות של <bdi dir="ltr">${esc(t)}</bdi></b><button id="lpClose" class="ghost small" aria-label="סגור">✕</button></div>
    ${st.map((l) => `<label class="ft lpi"><input type="checkbox" data-lid="${esc(l.id)}" ${l.tickers.includes(t) ? 'checked' : ''}/><span>${esc(l.name)}</span> <span class="muted small">(${l.tickers.length})</span></label>`).join('') || '<div class="muted small">אין עדיין רשימות סטטיות.</div>'}
    <div class="row2"><input id="lpNew" class="grow" placeholder="רשימה חדשה עם ${esc(t)}" /><button id="lpNewB" class="small">צור</button></div>`;
  $('#lpClose', p)!.onclick = () => { listsPopOpen = false; renderListsPop(); };
  p.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((cb) => (cb.onchange = () => {
    const x = S.lists.find((l) => l.id === cb.dataset.lid); if (!x) return;
    const tickers = cb.checked ? [...x.tickers.filter((y) => y !== t), t] : x.tickers.filter((y) => y !== t);
    persistList({ ...x, tickers }, cb.checked ? `נוספה ל-${x.name}` : `הוסרה מ-${x.name}`).then(afterListsChanged); afterListsChanged();
  }));
  $('#lpNewB', p)!.onclick = () => { const l = newList(($('#lpNew', p) as HTMLInputElement).value, 'static', [t]); persistList(l, `נוצרה "${l.name}"`).then(afterListsChanged); afterListsChanged(); };
}

// ---------------- copy TradingView symbol (Eyal 2026-10-27) ----------------
let copyBox: HTMLElement | null = null;
async function doCopy(text: string, okMsg?: string) {
  if (!text) return;
  if (await copyText(text)) { toast(okMsg || `הועתק: ${text}`); return; }
  // clipboard blocked: show the text selected so a long-press / Ctrl+C copies it
  copyBox?.remove();
  copyBox = document.createElement('div'); copyBox.className = 'sheet copybox';
  copyBox.innerHTML = `<div class="sh-head"><b>העתק ידנית</b><button class="ghost small" aria-label="סגור">✕</button></div><textarea readonly dir="ltr" rows="3"></textarea>`;
  document.body.appendChild(copyBox);
  const ta = copyBox.querySelector('textarea')!; ta.value = text; ta.focus(); ta.select();
  copyBox.querySelector('button')!.onclick = () => { copyBox?.remove(); copyBox = null; };
}

// ---------------- routing ----------------
function route() {
  syncBotFab();
  if (!location.hash.startsWith('#/entries')) enDestroy();
  if (!S.email) return renderLogin();
  if (S.email.toLowerCase() !== OWNER_EMAIL) return renderDenied();
  if (location.hash.startsWith('#/lives')) { layout = null; renderLives(); return; }
  if (!S.loaded) { app.innerHTML = '<div class="center muted">טוען…</div>'; return; }
  const m = location.hash.match(/^#\/t\/([^/?]+)/);
  if (location.hash.startsWith('#/rules')) { layout = null; renderRules(); return; }
  if (location.hash.startsWith('#/calibrate')) { layout = null; renderCalibrate(); return; }
  if (location.hash.startsWith('#/course')) { layout = null; renderCourse(); return; }
  if (location.hash.startsWith('#/stages')) { layout = null; renderStages(); return; }
  if (location.hash.startsWith('#/entries')) { layout = null; renderEntries(); return; }
  if (stShell) stDestroy();
  if (isWide()) {
    splitShell();
    if (m) openTicker(decodeURIComponent(m[1]).toUpperCase());
    else {
      const l = navList(), pick = S.ui.lastT && l.includes(S.ui.lastT) ? S.ui.lastT : l[0];
      if (pick) { location.replace('#/t/' + encodeURIComponent(pick)); return; }
      destroyChart(); S.ticker = null;
      $('#main')!.innerHTML = '<div class="center muted">בחר מניה מהרשימה</div>';
    }
    markSel();
    return;
  }
  if (layout === 'split') { destroyChart(); layout = null; }
  if (m) openTicker(decodeURIComponent(m[1]).toUpperCase());
  else renderList();
}
window.addEventListener('hashchange', route);

// ---------------- wide screens: list on the right + selected stock (Eyal 2026-10-30, iPad / laptop) ----------------
// >= 740px (iPad mini portrait and up): master-detail. The side list is the same list as on the phone (search, filters,
// lists, sort, star, copy to TV); the main area is the full stock page. Phones keep the list -> stock page flow.
const WIDE_MQ = window.matchMedia('(min-width: 740px)');
const isWide = () => WIDE_MQ.matches && !new URLSearchParams(location.search).has('nosplit');
let layout: 'split' | 'single' | null = null;
function splitShell() {
  if (layout === 'split' && $('#side') && $('#main')) return;
  destroyChart();
  app.innerHTML = '<div class="split"><aside id="side" class="side" aria-label="רשימת מניות"></aside><main id="main" class="smain"></main></div>';
  layout = 'split';
  renderList($<HTMLElement>('#side')!);
}
/** highlight the open stock in the side list and keep it in view */
function markSel() {
  const side = $('#side'); if (!side) return;
  let hit: HTMLElement | null = null;
  side.querySelectorAll<HTMLElement>('.row').forEach((li) => { const on = li.dataset.t === S.ticker; li.classList.toggle('sel', on); if (on) hit = li; });
  if (hit) {
    const lst = $('.list', side) as HTMLElement | null, h = hit as HTMLElement;
    if (lst) { const a = h.offsetTop - lst.offsetTop, b = a + h.offsetHeight; if (a < lst.scrollTop || b > lst.scrollTop + lst.clientHeight) lst.scrollTop = Math.max(0, a - 40); }
  }
}
WIDE_MQ.addEventListener('change', () => { if (!S.loaded) return; destroyChart(); stDestroy(); enDestroy(); layout = null; route(); });

// ---------------- login ----------------
function renderLogin() {
  destroyChart();
  app.innerHTML = `
  <div class="login">
    <div class="logo">📈</div>
    <h1>Retest Scanner</h1>
    <button id="google" class="big gbtn"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg><span>התחבר עם Google</span></button>
    <p class="muted small" id="gnote">רק החשבון <bdi dir="ltr">${esc(OWNER_EMAIL)}</bdi> מורשה.</p>
    ${authErr ? `<p class="autherr small" id="authErr">הכניסה נכשלה: ${esc(/restricted|database error/i.test(authErr) ? 'החשבון הזה לא מורשה' : authErr)}</p>` : ''}
  </div>`;
  // Google is the only login (Eyal 2026-10-30): the email link / code was removed
  $('#google')!.onclick = () => guard(api.signInGoogle());
}
function renderDenied() {
  app.innerHTML = `<div class="login"><h1>אין הרשאה</h1><p class="muted" dir="ltr">${esc(S.email)}</p><button id="out" class="big">התנתק</button></div>`;
  $('#out')!.onclick = () => api.signOut();
}

// ---------------- list ----------------
function renderList(root?: HTMLElement) {
  const split = layout === 'split' && !!$('#side');
  const host = root || (split ? $('#side')! : app);
  if (!split) { destroyChart(); layout = 'single'; }
  const rows = filtered();
  host.innerHTML = `
  <header class="top">
    <div class="title">Retest <span class="muted small">${esc(S.reportDate || '')}</span></div>
    ${alertStatHtml()}
    <div class="hbtns"><a id="calLink" class="ghost small btnlike" href="#/calibrate">כיול מגמה</a><a id="stagesLink" class="ghost small btnlike" href="#/stages">שלבים</a><a id="entriesLink" class="ghost small btnlike" href="#/entries">כניסות</a><a id="livesLink" class="ghost small btnlike" href="#/lives">לייבים</a><a id="courseLink" class="ghost small btnlike" href="#/course">קורס</a><a id="rulesLink" class="ghost small btnlike" href="#/rules">כללים</a><button id="logout" class="ghost small">יציאה</button></div>
  </header>
  <div class="filters">
    ${listBarHtml()}
    <input id="q" type="search" dir="ltr" placeholder="חיפוש טיקר" value="${esc(S.ui.q)}" autocapitalize="characters" />
    <div class="fhead"><button id="ftog" class="chip ${S.ui.fOpen ? 'on' : ''}" aria-expanded="${!!S.ui.fOpen}"></button><button id="fclear" class="ghost small" hidden>ניקוי הכל</button></div>
    <div id="fpanel" class="fpanel" ${S.ui.fOpen ? '' : 'hidden'}>
      <div class="fsh-head"><b>סינון</b><button id="fclear2" class="ghost small">ניקוי הכל</button><button id="fdone" class="primary small">הצג <span id="fdn">${rows.length}</span> מניות</button></div>
      <div id="fbody" class="fbody">${fpanelHtml()}</div>
    </div>
    <div class="sortrow"><span class="muted small">${rows.length} מניות</span><button id="copyList" class="ghost small cpyall" title="העתק את הרשימה המסוננת כסימולים של TradingView">📋 העתק ל-TV</button>
      <label class="sortlab"><span>מיון:</span><select id="sort" aria-label="מיון">
        ${[['default', 'עדיפות'], ['zone', 'קרבה לאזור'], ['rr', 'R:R'], ['hammer', 'ציון פטיש'], ['expert', 'ציון מומחים (גבוה תחילה)'], ['expertnear', 'קרוב לאזור המומחים'], ['confirm', 'תבנית אישור'], ['ticker', 'א-ב']].map(([v, t]) => `<option value="${v}" ${S.ui.sort === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label></div>
  </div>
  <ul class="list">${listInner(rows)}</ul>`;
  const q = $('#q') as HTMLInputElement;
  q.oninput = () => { S.ui.q = q.value; saveUi(); updateListBody(); };
  const setFOpen = (o: boolean) => { S.ui.fOpen = o; saveUi(); $('#fpanel')!.hidden = !o; $('#ftog')!.classList.toggle('on', o); document.body.classList.toggle('fsheet-open', o); updateFHead(); };
  $('#ftog')!.onclick = () => setFOpen(!S.ui.fOpen);
  $('#fdone')!.onclick = () => setFOpen(false);
  const clearF = () => { S.ui.f = {}; saveUi(); $('#fbody')!.innerHTML = fpanelHtml(); bindFpanel(); updateListBody(); updateFHead(); };
  $('#fclear')!.onclick = clearF; $('#fclear2')!.onclick = clearF;
  document.body.classList.toggle('fsheet-open', !!S.ui.fOpen);
  bindFpanel(); updateFHead();
  ($('#sort') as HTMLSelectElement).onchange = (e) => { S.ui.sort = (e.target as HTMLSelectElement).value; saveUi(); renderList(); markSel(); };
  bindListBar();
  $('#logout')!.onclick = () => api.signOut();
  $('#copyList')!.onclick = () => { const rs = filtered(); if (rs.length) doCopy(tvList(rs), `הועתקו ${rs.length} סימולים ל-TradingView`); };
  bindRows();
  if (split) { markSel(); return; }
  const y = sessionStorage.getItem('srs-scroll'); if (y) window.scrollTo(0, +y);
}
// ---------------- lives archive (#/lives, לייבים, 2026-11-23) ----------------
// Source of truth: public.lives (owner-only RLS). Never ship the CSV/JSON under app/ or dist/:
// those folders are publicly reachable without login.
const LV_LS = 'srs-lives-ui';
let lvRows: LiveRow[] = [];
let lvLoaded = false;
let lvP: Promise<LiveRow[]> | null = null;
let lvUi: LivesFilters = { ...LIVES_UI_DEF, ...(() => { try { return JSON.parse(localStorage.getItem(LV_LS) || '{}'); } catch { return {}; } })() };
const saveLvUi = () => localStorage.setItem(LV_LS, JSON.stringify(lvUi));

async function loadLivesRows(): Promise<LiveRow[]> {
  if (lvLoaded) return lvRows;
  lvP ??= api.loadLives().then((rows) => { lvRows = rows; lvLoaded = true; return rows; })
    .catch((e) => { lvP = null; throw e; });
  return lvP;
}

function paintLivesBody() {
  if (!location.hash.startsWith('#/lives') || !$('#lvHost')) return;
  const shown = filterLives(lvRows, lvUi);
  const count = $('#lvCount');
  if (count) count.textContent = `${shown.length} מתוך ${lvRows.length} לייבים`;
  const body = $('#lvBody');
  const html = livesTableHtml(shown);
  if (body) {
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const next = tmp.firstElementChild;
    if (next) body.replaceWith(next);
  }
}

function bindLivesFilters() {
  const q = $('#lvQ') as HTMLInputElement | null;
  if (q) q.oninput = () => { lvUi.q = q.value; saveLvUi(); paintLivesBody(); };
  const bind = (id: string, apply: (v: string) => void) => {
    const el = $(id) as HTMLSelectElement | null;
    if (el) el.onchange = () => { apply(el.value); saveLvUi(); paintLivesBody(); };
  };
  bind('#lvMentor', (v) => { lvUi.mentor = v; });
  bind('#lvArchive', (v) => { lvUi.archive = v as LivesFilters['archive']; });
  bind('#lvSum', (v) => { lvUi.hasSummary = v as LivesFilters['hasSummary']; });
  bind('#lvSort', (v) => { lvUi.sort = (v === 'mentor' ? 'mentor' : 'date'); });
  $('#lvBack')!.onclick = () => { location.hash = '#/'; };
}

async function renderLives() {
  destroyChart();
  const shown = lvLoaded ? filterLives(lvRows, lvUi) : [];
  app.innerHTML = `<header class="top"><button id="lvBack" class="ghost">→ רשימה</button><div class="title">לייבים</div><span></span></header>
    <div id="lvHost">${lvLoaded ? livesToolbarHtml(lvUi, shown.length, lvRows.length, mentorsOf(lvRows)) + livesTableHtml(shown) : '<div class="center muted">טוען…</div>'}</div>`;
  bindLivesFilters();
  try {
    const rows = await loadLivesRows();
    if (!location.hash.startsWith('#/lives')) return;
    const now = filterLives(rows, lvUi);
    $('#lvHost')!.innerHTML = livesToolbarHtml(lvUi, now.length, rows.length, mentorsOf(rows)) + livesTableHtml(now);
    bindLivesFilters();
    window.scrollTo(0, 0);
  } catch (e: any) {
    if (!location.hash.startsWith('#/lives')) return;
    $('#lvHost')!.innerHTML = `<div class="center muted">הלייבים לא נטענו${e?.message ? ': ' + esc(e.message) : ''}</div>`;
    $('#lvBack')!.onclick = () => { location.hash = '#/'; };
  }
}

// ---------------- rules page (#/rules) ----------------
let rulesP: Promise<any> | null = null;
async function renderRules() {
  destroyChart();
  app.innerHTML = `<header class="top"><button id="back" class="ghost">→ רשימה</button><div class="title">כללים</div><span></span></header><div class="rules center muted">טוען…</div>`;
  $('#back')!.onclick = () => { location.hash = '#/'; };
  rulesP ??= fetchData('rules.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const j = await rulesP;
  if (!location.hash.startsWith('#/rules')) return;
  const el = $('.rules')!; el.className = 'rules';
  el.innerHTML = `<p class="small"><a href="#/calibrate">כיול מגמה →</a> (סימון 60 מניות לכיול כלל המגמה)</p>` + renderRulesHtml(j, { maxRisk: maxRiskUsd() });
}
// ---------------- experts-method course (#/course, Eyal 2026-11-03) ----------------
// course.json (private bucket, built by tools/course/build_course.py) = {css, html}: teaching material only.
// The TOC uses data-goto (not #anchors: the hash is the router), opening the module and scrolling to it.
let courseP: Promise<{ css: string; html: string } | null> | null = null;
async function renderCourse() {
  destroyChart();
  app.innerHTML = `<header class="top"><button id="back" class="ghost">→ רשימה</button><div class="title">קורס שיטת המומחים</div><span></span></header><div id="courseHost" class="center muted">טוען…</div>`;
  $('#back')!.onclick = () => { location.hash = '#/'; };
  courseP ??= fetchData('course.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const j = await courseP;
  if (!location.hash.startsWith('#/course')) return;
  const host = $('#courseHost')!;
  if (!j || !j.html) { courseP = null; host.textContent = 'הקורס לא נטען'; return; }
  host.className = '';
  host.innerHTML = `<style>${j.css}</style>${j.html}`;
  host.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-goto]');
    if (!a) return;
    e.preventDefault();
    const m = document.getElementById(a.dataset.goto!) as HTMLDetailsElement | null;
    if (m) { m.open = true; m.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  };
  window.scrollTo(0, 0);
}
// ---------------- Weinstein stage analysis (#/stages, stages.ts, Eyal 2026-11-13; layout 2026-11-14) ----------------
// Same layout as the retest page (Eyal 2026-11-14): stock list on the right (mini chart + stage, tags, R:R, SL%, shares,
// rules passed) and the selected stock's big weekly chart (#/stages/T). On the big chart he drags the base ceiling /
// floor (zone) and the trade bar (Buy-Stop / SL / target); his edits go to public.stage_drawings (source 'user', NOT the
// retest drawings table: the retest zones and its Telegram alerts never see them), override the computed levels and
// R:R / SL% / shares are recomputed. Phones: list -> stock page, like the retest page. Tabs = per-stage watchlists +
// Buy-Stop candidates.
const ST_LS = 'srs-stages-ui';
let stP: Promise<StagesDoc | null> | null = null;
let stSpP: Promise<Record<string, StSpark>> | null = null;
let stEdP: Promise<void> | null = null;
let stRsP: Promise<void> | null = null;
const stEdits: StEdits = new Map();
let stIO: IntersectionObserver | null = null;
let stCv: ChartView | null = null;
let stCvT: string | null = null;
let stShell: 'split' | 'list' | 'detail' | null = null;
let stSelDraw: string | null = null;
let stLimit = 80;
let stTap: { pts: number[]; date: string | null } | null = null;
let stTapSide: 'long' | 'short' = 'long';
let stTool: null | 'long' | 'short' | 'hline' = null;
let stPrefSide: 'long' | 'short' | null = null;
let stDoc: StagesDoc | null = null;
let stLineTap = false; // horizontal-line tool: the next tap on the big chart adds a support / resistance line
const stUi = (): StUi => ({ ...UI_DEF, ...JSON.parse(localStorage.getItem(ST_LS) || '{}') });
const stSaveUi = (ui: StUi) => localStorage.setItem(ST_LS, JSON.stringify(ui));
let stBoard: BoardDoc | null = null;
let stBoardP: Promise<BoardDoc | null> | null = null;
let stBoardErr: string | null = null;
let stMinis: ChartView[] = [];
function stDestroyMinis() {
  for (const c of stMinis) { try { c.destroy(); } catch { /* */ } }
  stMinis = [];
}
function stDestroy() { stDestroyMinis(); if (stCv) { stCv.destroy(); stCv = null; stCvT = null; } stIO?.disconnect(); stShell = null; }
const stMaxStop = (d: StagesDoc) => +(d.rules.max_stop_pct ?? 10);
async function stLoadEdits() {
  try { const rows = await api.loadStageDrawings(); stEdits.clear(); for (const x of rows) { const e = stEdits.get(x.ticker) || {}; if (x.kind === 'line') (e.lines ??= []).push(x); else e[x.kind] = x; stEdits.set(x.ticker, e); } }
  catch (e) { console.warn('stage_drawings', e); }
}
async function renderStages() {
  destroyChart();
  const route = parseStagesHash();
  const t = route.mode === 'board' ? null : route.t;
  stP ??= fetchData('stages.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  stSpP ??= fetchData('stages_spark.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  stBoardP ??= fetchData('sector_board.json').then(async (r) => {
    if (!r.ok) {
      stBoardErr = `לוח הסקטורים לא נטען (${r.status})`;
      console.warn('sector_board.json', r.status, r.url);
      return null;
    }
    stBoardErr = null;
    return r.json();
  }).catch((e) => { stBoardErr = 'לוח הסקטורים לא נטען'; console.warn('sector_board.json', e); return null; });
  stEdP ??= stLoadEdits();
  stRsP ??= api.loadResearch().then((rs) => { stResearch.clear(); for (const x of rs) stResearch.set(x.ticker, x); }).catch((e) => console.warn('ticker_research', e));
  if (!stShell) app.innerHTML = '<div class="stages center muted">טוען…</div>';
  const d = await stP; await stEdP; await stRsP; stBoard = await stBoardP; stDoc = d;
  if (!location.hash.startsWith('#/stages')) return;
  if (!d || !d.rows) { stP = null; app.innerHTML = '<header class="top"><a class="ghost btnlike small" href="#/">→ Retest</a><div class="title">שלבי ויינשטיין</div></header><div class="center muted">נתוני השלבים לא נטענו</div>'; return; }
  const ui = stUi();
  if (route.mode === 'board') {
    if (isWide()) {
      if (stShell !== 'split') {
        stDestroy();
        app.innerHTML = '<div class="split stsplit"><aside id="stSide" class="side" aria-label="רשימת מניות"></aside><main id="stMain" class="smain"></main></div>';
        stShell = 'split';
      }
      stRenderList(d);
      await stShowBoard(stBoard, route, $('#stMain')!);
    } else if (route.t && stBoard?.stocks[route.t]) {
      if (stShell !== 'detail') { stDestroy(); app.innerHTML = '<div id="stMain" class="stmain1"></div>'; stShell = 'detail'; }
      await stShowBoard(stBoard, route, $('#stMain')!);
    } else {
      stDestroy(); app.innerHTML = '<div id="stSide" class="stside1"></div>'; stShell = 'list';
      stRenderList(d);
    }
    return;
  }
  if (isWide()) {
    if (stShell !== 'split') {
      stDestroy();
      app.innerHTML = '<div class="split stsplit"><aside id="stSide" class="side" aria-label="רשימת מניות"></aside><main id="stMain" class="smain"></main></div>';
      stShell = 'split'; stRenderList(d);
    }
    if (!t) {
      const rows = filterRows(d.rows, ui, stEdits, maxRiskUsd(), stMaxStop(d), S.watch);
      const srows = ui.tab === 'bs' ? filterRows(d.rows, { ...ui, tab: 'ss' }, stEdits, maxRiskUsd(), stMaxStop(d), S.watch) : [];
      const allPick = rows.length ? rows : srows;
      const pick = ui.lastT && allPick.some((r) => r.t === ui.lastT) ? ui.lastT : allPick[0]?.t;
      if (pick) { location.replace('#/stages/' + encodeURIComponent(pick)); return; }
      if (stCv) { stCv.destroy(); stCv = null; stCvT = null; }
      $('#stMain')!.innerHTML = `<div class="center muted">${ui.tab === 'bs' ? 'אין השבוע מועמדות ל-Buy-Stop או ל-Sell-Stop — בחר לשונית אחרת' : ui.tab === 'ss' ? 'אין השבוע מועמדות לשורט (Sell-Stop) — בחר לשונית אחרת' : 'בחר מניה מהרשימה'}</div>`;
      return;
    }
    stMarkSel(t); stRenderDetail(d, t);
    return;
  }
  if (t) {
    if (stShell !== 'detail') { stDestroy(); app.innerHTML = '<div id="stMain" class="stmain1"></div>'; stShell = 'detail'; }
    stRenderDetail(d, t); window.scrollTo(0, 0);
  } else {
    stDestroy(); app.innerHTML = '<div id="stSide" class="stside1"></div>'; stShell = 'list';
    stRenderList(d);
    const y = sessionStorage.getItem('srs-st-scroll'); if (y) window.scrollTo(0, +y);
  }
}
// Sector-board mini chart: open the large daily chart (#/stages/board/SEC/T)
document.addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement)?.closest?.('[data-stmini-open]') as HTMLElement | null;
  if (!b || !location.hash.startsWith('#/stages')) return;
  ev.preventDefault(); ev.stopPropagation();
  const tk = b.dataset.stminiOpen; if (!tk) return;
  const route = parseStagesHash();
  location.hash = boardHref(route.sec, tk, route.f);
}, true);
// sector / market ETF links (cards, stock page, sector table, market chips): open #/stages/ETF, back returns to the stock
document.addEventListener('click', (ev) => {
  const a = (ev.target as HTMLElement)?.closest?.('.etfl') as HTMLElement | null;
  if (!a || !location.hash.startsWith('#/stages')) return;
  ev.preventDefault(); ev.stopPropagation();
  const cur = (location.hash.match(/^#\/stages\/([^/?]+)/) || [])[1];
  const li = a.closest('li[data-st]') as HTMLElement | null;
  const from = li?.dataset.st || (cur ? decodeURIComponent(cur).toUpperCase() : null);
  if (from && from !== a.dataset.etf) sessionStorage.setItem('srs-st-from', from); else if (!from) sessionStorage.removeItem('srs-st-from');
  location.hash = '#/stages/' + encodeURIComponent(a.dataset.etf!);
}, true);
function stMarkSel(t: string | null) {
  const side = $('#stSide'); if (!side) return;
  let hit: HTMLElement | null = null;
  side.querySelectorAll<HTMLElement>('li[data-st], [data-stshort]').forEach((li) => { const on = (li.dataset.st || li.dataset.stshort) === t; li.classList.toggle('sel', on); if (on) hit = li; });
  const lst = $('.list', side) as HTMLElement | null, h = hit as HTMLElement | null;
  if (h && lst) { const a = h.offsetTop - lst.offsetTop, b2 = a + h.offsetHeight; if (a < lst.scrollTop || b2 > lst.scrollTop + lst.clientHeight) lst.scrollTop = Math.max(0, a - 40); }
}
function stObserveSparks(root: ParentNode, d: StagesDoc) {
  const byT = new Map(d.rows.map((r) => [r.t, r]));
  stSpP!.then((sp) => {
    stIO?.disconnect();
    stIO = new IntersectionObserver((ents) => ents.forEach((e) => {
      if (!e.isIntersecting) return;
      const c = e.target as HTMLCanvasElement, r = byT.get(c.dataset.stchart!);
      if (r) stDrawSpark(c, sp, r, d);
      stIO?.unobserve(c);
    }), { rootMargin: '400px 0px' });
    root.querySelectorAll<HTMLCanvasElement>('canvas.stchart').forEach((c) => stIO!.observe(c));
  });
}
function stDrawSpark(c: HTMLCanvasElement, sp: Record<string, StSpark>, r: StageRow, d: StagesDoc) {
  const ed = stEdits.get(r.t);
  const lvl = isShortSide(r) ? (ed?.zone?.zone_bottom ?? zoneOf(r)?.bottom ?? null) : (ed?.zone?.zone_top ?? zoneOf(r)?.top ?? null);
  drawStChart(c, sp[r.t], r, effPlan(r, ed, maxRiskUsd(), stMaxStop(d), d.rules), lvl);
}
function stBindStar(el: HTMLElement) {
  el.querySelectorAll<HTMLButtonElement>('.star[data-star]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); toggleWatch(b.dataset.star!); }));
}
function stSyncWatch() {
  if (!stDoc || !location.hash.startsWith('#/stages')) return;
  if (stUi().starred && $('#stSide')) stRenderList(stDoc);
  document.querySelectorAll<HTMLButtonElement>('#stSide .star[data-star], #ststar').forEach((b) => {
    const raw = b.dataset.star || (location.hash.match(/^#\/stages\/([^/?]+)/) || [])[1];
    const on = !!(raw && isWatched(decodeURIComponent(raw).toUpperCase()));
    b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
  });
}
const ST_FILT_LS = 'srs-stages-filt-collapsed';
const stFiltGet = (): '0' | '1' | null => {
  const v = localStorage.getItem(ST_FILT_LS);
  return v === '0' || v === '1' ? v : null;
};
const stFiltSet = (on: boolean) => localStorage.setItem(ST_FILT_LS, on ? '1' : '0');
function stFiltHas(ui: StUi, route: StagesRoute): boolean {
  return !!(route.sec || route.f || ui.tab !== 'bs' || ui.q || ui.pre || ui.ready || ui.starred || ui.conf !== 'all' || ui.near);
}
function stFiltCollapsed(ui: StUi, route: StagesRoute): boolean {
  const ls = stFiltGet();
  if (ls === '0') return false;
  if (ls === '1') return true;
  return stFiltHas(ui, route);
}
function stFiltSummary(d: StagesDoc, ui: StUi, rows: StageRow[], route: StagesRoute): string {
  const parts: string[] = [];
  if (route.sec && stBoard) {
    const sec = stBoard.sectors.find((x) => x.etf === route.sec);
    parts.push(sec?.name || route.sec);
  }
  if (route.f) parts.push(BOARD_FILTERS.find(([k]) => k === route.f)?.[1] || route.f);
  const tabHe = TABS.find(([k]) => k === ui.tab)?.[1];
  if (tabHe && (ui.tab !== 'bs' || (!route.sec && !route.f))) parts.push(tabHe);
  if (ui.q.trim()) parts.push('“' + ui.q.trim() + '”');
  if (ui.starred) parts.push('במעקב');
  if (ui.pre) parts.push('סינון מקדים');
  if (ui.ready) parts.push('כל תנאי הכניסה');
  if (ui.conf === 'high') parts.push('ודאות 4/4');
  else if (ui.conf === 'med') parts.push('ודאות ≥3/4');
  if (ui.near) parts.push('קרוב לבסיס');
  const n = route.mode === 'board' && stBoard ? boardStocks(stBoard, route).length : rows.length;
  parts.push(n + ' מניות');
  return parts.join(' · ') || 'פילטרים';
}
function stBindFilt(host: HTMLElement, d: StagesDoc) {
  const fold = () => { stFiltSet(true); stRenderList(d); };
  const open = () => { stFiltSet(false); stRenderList(d); };
  const tog = $('#stFiltTog', host);
  if (tog) tog.onclick = () => (host.querySelector('.stfilt')?.classList.contains('is-collapsed') ? open() : fold());
  const foldBtn = $('#stFiltFold', host);
  if (foldBtn) foldBtn.onclick = fold;
  const clr = $('#stFiltClear', host);
  if (clr) clr.onclick = () => {
    stFiltSet(false);
    stSaveUi({ ...UI_DEF });
    stLimit = 80;
    if (location.hash !== '#/stages') location.hash = '#/stages';
    stRenderList(d);
  };
  host.querySelectorAll<HTMLElement>('a.stsec, a[data-bf]').forEach((a) => {
    a.addEventListener('click', () => stFiltSet(true));
  });
}
function stRenderList(d: StagesDoc) {

  const host = $('#stSide'); if (!host) return;
  const ui = stUi();
  const rows = filterRows(d.rows, ui, stEdits, maxRiskUsd(), stMaxStop(d), S.watch);
  const route = parseStagesHash();
  const selT = route.mode === 'stock' ? route.t : null;
  const boardHtml = stBoard ? sectorStripHtml(stBoard, route) : (stBoardErr ? `<section class="stsectors" id="stBoardErr"><div class="stsec-note warn">${stBoardErr.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))}</div></section>` : '');
  const filt = { collapsed: stFiltCollapsed(ui, route), summary: stFiltSummary(d, ui, rows, route) };
  host.innerHTML = stListHtml(d, ui, rows, stEdits, maxRiskUsd(), stLimit, selT, S.watch, boardHtml, filt);
  stBindFilt(host, d);
  const redo = () => { stFiltSet(true); stSaveUi(ui); stRenderList(d); };
  host.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => {
    ui.tab = b.dataset.tab as StUi['tab']; stLimit = 80; stFiltSet(true); stSaveUi(ui); stRenderList(d);
    if (stShell !== 'split') return;
    const next = filterRows(d.rows, ui, stEdits, maxRiskUsd(), stMaxStop(d), S.watch);
    const short = ui.tab === 'bs' ? filterRows(d.rows, { ...ui, tab: 'ss' }, stEdits, maxRiskUsd(), stMaxStop(d), S.watch) : [];
    const all = next.length ? next : short;
    const pick = ui.lastT && all.some((r) => r.t === ui.lastT) ? ui.lastT : all[0]?.t;
    const dest = pick ? '#/stages/' + encodeURIComponent(pick) : '#/stages';
    if (location.hash !== dest) { location.replace(dest); return; }
    if (!pick) {
      if (stCv) { stCv.destroy(); stCv = null; stCvT = null; }
      const main = $('#stMain');
      if (main) main.innerHTML = `<div class="center muted">${ui.tab === 'bs' ? 'אין השבוע מועמדות ל-Buy-Stop או ל-Sell-Stop — בחר לשונית אחרת' : ui.tab === 'ss' ? 'אין השבוע מועמדות לשורט (Sell-Stop) — בחר לשונית אחרת' : 'בחר מניה מהרשימה'}</div>`;
    }
  }));
  host.querySelectorAll<HTMLElement>('[data-tg]').forEach((b) => (b.onclick = () => { const k = b.dataset.tg as 'pre' | 'ready' | 'near' | 'starred'; (ui as any)[k] = !ui[k]; redo(); }));
  host.querySelectorAll<HTMLElement>('[data-conf]').forEach((b) => (b.onclick = () => { const c = b.dataset.conf as 'med' | 'high'; ui.conf = ui.conf === c ? 'all' : c; redo(); }));
  const q = $<HTMLInputElement>('#stq', host)!;
  let qt = 0;
  q.oninput = () => { clearTimeout(qt); qt = window.setTimeout(() => { ui.q = q.value; redo(); const n = $<HTMLInputElement>('#stq', host)!; n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $<HTMLSelectElement>('#stsort', host)!.onchange = (e) => { ui.sort = (e.target as HTMLSelectElement).value; redo(); };
  const more = $('#stmore', host); if (more) more.onclick = () => { stLimit += 160; stRenderList(d); };
  $('#stcopy', host)!.onclick = () => { copyText(rows.map((r) => `${r.ex}:${r.t.replace('-', '.')}`).join(',')).then(() => toast(`הועתקו ${rows.length} סימולים`)); };
  $('#strulesBtn', host)!.onclick = () => stRulesSheet(d);
  host.querySelectorAll<HTMLElement>('li[data-st], [data-stshort]').forEach((li) => (li.onclick = () => {
    const tk = li.dataset.st || li.dataset.stshort; if (!tk) return;
    if (stShell === 'list') sessionStorage.setItem('srs-st-scroll', String(window.scrollY));
    const u = stUi(); u.lastT = tk; stSaveUi(u);
    location.hash = '#/stages/' + encodeURIComponent(tk);
  }));
  stBindStar(host);
  stObserveSparks(host, d);
  if (stBoard && route.mode === 'board' && stShell !== 'split') {
    const box = host.querySelector('.stresults') as HTMLElement | null;
    if (box) {
      stDestroyMinis();
      const stocks = boardStocks(stBoard, route);
      box.innerHTML = minisHtml(stBoard, route, stocks);
      stocks.forEach((s) => {
        const el = box.querySelector(`[data-stmini="${CSS.escape(s.t)}"]`) as HTMLElement | null;
        if (el) void stPaintMini(el, s);
      });
    }
  }
}
async function stShowBoard(board: BoardDoc | null, route: StagesRoute, host: HTMLElement) {
  stDestroyMinis();
  if (stCv) { stCv.destroy(); stCv = null; stCvT = null; }
  if (!board) { host.innerHTML = '<div class="center muted">נתוני לוח הסקטורים לא נטענו</div>'; return; }
  if (route.t && board.stocks[route.t]) { await stRenderBoardLarge(board, route, host); return; }
  const stocks = boardStocks(board, route);
  host.innerHTML = minisHtml(board, route, stocks);
  stocks.forEach((s) => {
    const el = host.querySelector(`[data-stmini="${CSS.escape(s.t)}"]`) as HTMLElement | null;
    if (el) void stPaintMini(el, s);
  });
}
async function stPaintMini(el: HTMLElement, s: BoardStock) {
  const host = el.querySelector('.stmini-chart') as HTMLElement | null;
  if (!host) return;
  const cv = new ChartView(host, { onSelect: () => {}, onDragMove: () => {}, onDragEnd: () => {}, onTap: () => {} });
  cv.editable = false;
  cv.centerClose = false;
  cv.chart.applyOptions({
    handleScroll: false, handleScale: false,
    timeScale: { visible: false, borderVisible: false },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.06, bottom: 0.24 } },
    crosshair: { vertLine: { visible: false }, horzLine: { visible: false } },
    layout: { attributionLogo: false },
  });
  stMinis.push(cv);
  const bars = await loadBoardDaily(s.t);
  if (!el.isConnected) return;
  if (!bars.length) { host.classList.add('nodata'); return; }
  cv.setBars(bars, Math.min(180, bars.length), false);
  cv.setAtr(s.atr_w ?? null);
  cv.setMAs([{ n: 150, color: '#ff9800', data: smaPoints(bars, 150) }]);
  cv.setDrawings(srDrawings(s.t, s.res, s.sup) as Drawing[], null);
  cv.fitLevels();
}
async function stRenderBoardLarge(board: BoardDoc, route: StagesRoute, host: HTMLElement) {
  const s = board.stocks[route.t!];
  if (!s) { host.innerHTML = `<div class="center muted">אין כרטיס לוח ל-${route.t}</div>`; return; }
  if (stCv) { stCv.destroy(); stCv = null; }
  host.innerHTML = largeChartHtml(s, route, stEdits.get(s.t));
  const box = $('#stbigd', host);
  if (!box) return;
  const r = stRowOf(s.t, s);
  const d = stDoc;
  const cv = new ChartView(box, {
    onSelect: (id) => { stSelDraw = id; if (d && r) { stSyncTools(host); stCv?.setDrawings(stDrawingsOf(r), stSelDraw); } },
    onDragMove: () => {},
    onDragEnd: (id, patch) => { if (d && r) void stSaveEdit(d, r, id, patch); },
    onTap: (price, date) => { if (d && r) void stOnTap(d, r, price, date); },
  });
  cv.editable = !!r;
  cv.riskUsd = d?.rules?.risk_usd ?? 55;
  cv.centerClose = false;
  stCv = cv; stCvT = s.t;
  if (d && r) stBindTools(host, d, r);
  const bars = await loadBoardDaily(s.t);
  if (stCv !== cv) return;
  if (!bars.length) { const nd = $('#stnodata-d', host); if (nd) nd.hidden = false; return; }
  cv.setBars(bars, Math.min(260, bars.length), false);
  cv.setAtr(s.atr_w ?? null);
  cv.setMAs([{ n: 150, color: '#ff9800', data: smaPoints(bars, 150) }]);
  cv.setDrawings(r ? stDrawingsOf(r) : srDrawings(s.t, s.res, s.sup) as Drawing[], stSelDraw);
  cv.fitLevels();
}
// ---------------- entry filter (#/entries, 'כניסות', entries.ts, Eyal t457u 2026-11-28) ----------------
// Stocks that fit an entry by Stef's entry & risk rules (srs_app/entries.py). Same shell as the stages page: list on
// the right, the selected stock's large daily chart on the left (desktop / iPad); phones: list -> stock page. The large
// chart reuses the stages drawing tools (long / short / horizontal line / delete / reset; public.stage_drawings) on a
// synthetic StageRow whose computed trade bar = the entry / SL / target of this page.
const EN_LS = 'srs-entries-ui';
const EN_FILT_LS = 'srs-entries-filt-collapsed';
let enP: Promise<EntriesDoc | null> | null = null;
let enShell: 'split' | 'list' | 'detail' | null = null;
let enCv: ChartView | null = null;
const enUi = (): EnUi => ({ ...EN_UI_DEF, ...JSON.parse(localStorage.getItem(EN_LS) || '{}') });
const enSaveUi = (ui: EnUi) => localStorage.setItem(EN_LS, JSON.stringify(ui));
function enDestroy() {
  if (enCv) { try { enCv.destroy(); } catch { /* */ } if (stCv === enCv) { stCv = null; stCvT = null; } enCv = null; }
  enShell = null;
}
async function renderEntries() {
  destroyChart();
  if (stShell) stDestroy();
  const t = (() => { const m = location.hash.match(/^#\/entries\/([^/?]+)/); return m ? decodeURIComponent(m[1]).toUpperCase() : null; })();
  enP ??= fetchData('entries.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  stP ??= fetchData('stages.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  stEdP ??= stLoadEdits();
  if (!enShell) app.innerHTML = '<div class="center muted">טוען…</div>';
  const d = await enP; stDoc = await stP; await stEdP;
  if (!location.hash.startsWith('#/entries')) return;
  if (!d || !d.rows) { enP = null; app.innerHTML = '<header class="top"><a class="ghost btnlike small" href="#/">→ Retest</a><div class="title">כניסות לפי כללי סטף</div></header><div class="center muted">נתוני הכניסות לא נטענו</div>'; return; }
  const ui = enUi();
  if (isWide()) {
    if (enShell !== 'split') {
      enDestroy();
      app.innerHTML = '<div class="split ensplit"><aside id="enSide" class="side enside" aria-label="רשימת מניות"></aside><main id="enMain" class="smain"></main></div>';
      enShell = 'split';
    }
    if (!t) {
      const rows = rowsOf(d, ui);
      const pick = ui.lastT && rows.some((r) => r.t === ui.lastT) ? ui.lastT : rows[0]?.t;
      if (pick) { location.replace('#/entries/' + encodeURIComponent(pick)); return; }
      enRenderList(d, null);
      if (enCv) { enDestroyChart(); }
      $('#enMain')!.innerHTML = '<div class="center muted">אין מניות בלשונית הזו — בחר לשונית אחרת</div>';
      return;
    }
    enRenderList(d, t);
    await enRenderDetail(d, t, false);
    return;
  }
  if (t) {
    if (enShell !== 'detail') { enDestroy(); app.innerHTML = '<div id="enMain" class="stmain1"></div>'; enShell = 'detail'; }
    await enRenderDetail(d, t, true); window.scrollTo(0, 0);
  } else {
    enDestroy(); app.innerHTML = '<div id="enSide" class="enside1"></div>'; enShell = 'list';
    enRenderList(d, null);
    const y = sessionStorage.getItem('srs-en-scroll'); if (y) { const box = $('#enSide'); if (box) box.scrollTop = +y; }
  }
}
function enDestroyChart() { if (enCv) { try { enCv.destroy(); } catch { /* */ } if (stCv === enCv) { stCv = null; stCvT = null; } enCv = null; } }
function enRenderList(d: EntriesDoc, selT: string | null) {
  const host = $('#enSide'); if (!host) return;
  const ui = enUi();
  const rows = rowsOf(d, ui);
  const keep = host.scrollTop;
  const enFiltLs = localStorage.getItem(EN_FILT_LS);
  const enCollapsed = enFiltLs === '0' ? false : enFiltLs === '1' ? true : ui.tab !== 'long';
  const enSumParts = [
    d.regime.long_on ? 'Long ON' : 'Long OFF',
    d.regime.short_on ? 'Short ON' : 'Short OFF',
    (d.regime.long_except_sectors || []).length ? 'חריג ' + (d.regime.long_except_sectors || []).map((x) => x.etf).join(', ') : '',
    (ui.tab === 'long' ? 'לונג מוכנות' : ui.tab === 'short' ? 'שורט מוכנות' : ui.tab === 'missed' ? 'כניסה שהוחמצה' : 'קרובות / חסומות') + ' · ' + rows.length + ' מניות',
  ].filter(Boolean);
  host.innerHTML = enListHtml(d, ui, rows, selT, { collapsed: enCollapsed, summary: enSumParts.join(' · ') });
  if (keep) host.scrollTop = keep;
  const enFiltSet = (on: boolean) => localStorage.setItem(EN_FILT_LS, on ? '1' : '0');
  const enTog = $('#enFiltTog', host); if (enTog) enTog.onclick = () => { enFiltSet(!enCollapsed); enRenderList(d, selT); };
  const enFold = $('#enFiltFold', host); if (enFold) enFold.onclick = () => { enFiltSet(true); enRenderList(d, selT); };
  host.querySelectorAll<HTMLButtonElement>('[data-entab]').forEach((b) => (b.onclick = () => {
    const u = enUi(); u.tab = b.dataset.entab as EnTab; enSaveUi(u); enFiltSet(true);
    const first = rowsOf(d, u)[0]?.t;
    if (isWide()) { location.hash = first ? '#/entries/' + encodeURIComponent(first) : '#/entries'; if (!first || first === selT) { enRenderList(d, selT); if (!first) void renderEntries(); } }
    else enRenderList(d, null);
    const bx = $('#enSide'); if (bx) bx.scrollTop = 0;
  }));
  host.querySelectorAll<HTMLButtonElement>('[data-enside]').forEach((b) => (b.onclick = () => { const u = enUi(); u.side = b.dataset.enside as EnUi['side']; enSaveUi(u); enRenderList(d, selT); }));
  host.querySelectorAll<HTMLButtonElement>('.cpy').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); void doCopy(b.dataset.copy!); }));
  const ca = $('#enCopyAll', host); if (ca) ca.onclick = () => { void doCopy(rows.map(enTvSym).join(','), `הועתקו ${rows.length} סימולים`); };
  const rb = $('#enRulesBtn', host); if (rb) rb.onclick = () => {
    document.querySelector('.strulesheet')?.remove();
    const el = document.createElement('div'); el.className = 'sheet strulesheet';
    el.innerHTML = `<div class="sh-head"><b>כללי הכניסה של סטף</b><button class="ghost small" id="enRulesClose">✕</button></div><div class="strulesbody">${enRulesHtml(d)}</div>`;
    document.body.appendChild(el); $('#enRulesClose', el)!.onclick = () => el.remove();
  };
  host.querySelectorAll<HTMLElement>('li[data-en]').forEach((li) => (li.onclick = () => {
    const tk = li.dataset.en!; const u = enUi(); u.lastT = tk; enSaveUi(u);
    if (enShell === 'list') sessionStorage.setItem('srs-en-scroll', String($('#enSide')?.scrollTop ?? 0));
    location.hash = '#/entries/' + encodeURIComponent(tk);
  }));
}
async function enRenderDetail(d: EntriesDoc, t: string, phone: boolean) {
  const host = $('#enMain'); if (!host) return;
  const r = d.rows.find((x) => x.t === t);
  if (!r) { enDestroyChart(); host.innerHTML = `<div class="center muted">${esc(t)} לא ברשימת הכניסות השבוע${phone ? '<br><a href="#/entries">→ לרשימה</a>' : ''}</div>`; return; }
  enDestroyChart();
  if (stCv) { stCv.destroy(); stCv = null; stCvT = null; }
  stSelDraw = null; stTool = null; stTap = null; stLineTap = false; stPrefSide = null;
  const sr = enAsStageRow(r);
  host.innerHTML = enDetailHtml(r, stageToolsHtml(stEdits.get(t)), phone);
  host.scrollTop = 0;
  host.querySelectorAll<HTMLButtonElement>('.cpy').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); void doCopy(b.dataset.copy!); }));
  const box = $('#stbigd', host); if (!box) return;
  const sd = stDoc;
  const cv = new ChartView(box, {
    onSelect: (id) => { stSelDraw = id; if (sd) { const root = stToolsRoot(); if (root) stSyncTools(root); } stCv?.setDrawings(stDrawingsOf(sr), stSelDraw); },
    onDragMove: () => {},
    onDragEnd: (id, patch) => { if (sd) void stSaveEdit(sd, sr, id, patch); },
    onTap: (price, date) => { if (sd) void stOnTap(sd, sr, price, date); },
  });
  cv.editable = !!sd;
  cv.riskUsd = d.rules?.risk_usd ?? 55;
  cv.centerClose = false;
  enCv = cv; stCv = cv; stCvT = t;
  if (sd) stBindTools($('#stBigDaily', host)!, sd, sr);
  const bars = await loadEntryDaily(t);
  if (enCv !== cv) return;
  if (!bars.length) { const nd = $('#stnodata-d', host); if (nd) nd.hidden = false; return; }
  cv.setBars(bars, Math.min(260, bars.length), false);
  cv.setMAs([{ n: 150, color: '#ff9800', data: smaPoints(bars, 150) }]);
  cv.setDrawings(stDrawingsOf(sr), stSelDraw);
  cv.fitLevels();
  // earnings markers: past reports (earnings.json, when the retest universe has the ticker) + the next report
  const marks: { d: string; t: 'bmo' | 'amc' | null; e: number | null; a: number | null; s: number | null; future?: boolean; est?: boolean }[] = [];
  try { const all = await loadEarnings(); const m = all[t]; if (m) marks.push(...m.p.map((x) => ({ ...x, future: false }))); } catch { /* */ }
  if (r.earn && !marks.some((x) => x.d === r.earn)) marks.push({ d: r.earn, t: null, e: null, a: null, s: null, future: r.earn >= (bars[bars.length - 1]?.time ?? ''), est: r.earn_est });
  if (enCv === cv) cv.setEarnings(marks);
}
function stRulesSheet(d: StagesDoc) {

  document.querySelector('.strulesheet')?.remove();
  const el = document.createElement('div');
  el.className = 'sheet strulesheet';
  el.innerHTML = `<div class="sh-head"><b>הכללים והספים</b><button class="ghost small" id="strulesClose">✕</button></div><div class="strulesbody">${stRulesHtml(d, maxRiskUsd())}</div>`;
  document.body.appendChild(el);
  $('#strulesClose', el)!.onclick = () => el.remove();
}
function stRowOf(t: string, fallback?: { t: string; n?: string | null; stage: number; sub?: string | null; close: number; close_d?: number | null; ma30?: number | null; res?: number | null; sup?: number | null; etf?: string | null; atr_w?: number | null; rec?: { kind?: string; entry?: number | null; stop?: number | null; side?: string | null; res?: number | null; sup?: number | null } } | null): StageRow | null {
  const r = stDoc?.rows.find((x) => x.t === t);
  if (r) return r;
  const e = stDoc && (stDoc.market[t] || stDoc.sectors[t] || stDoc.industries?.[t]);
  if (e) return etfAsRow(t, e);
  const s = fallback ?? stBoard?.stocks[t];
  if (s) return boardAsRow({ ...s, close: (s as any).close_d ?? s.close });
  return null;
}
function stDrawingsOf(r: StageRow): Drawing[] {
  const ed = stEdits.get(r.t), out: Drawing[] = [];
  const base = { ticker: r.t, note: null, status: 'active' as const, entry: null, stop: null, target: null, zone_top: null, zone_bottom: null, t_start: null, t_end: null };
  const z = zoneOf(r);
  const L = ed?.long;
  const shortSide = L?.entry != null && L?.stop != null ? (+L.stop > +L.entry) : (stPrefSide === 'short' ? true : stPrefSide === 'long' ? false : isShortSide(r));
  if (shortSide) {
    const bot = ed?.zone?.zone_bottom ?? z?.bottom;
    if (bot != null) out.push({ ...base, id: ed?.zone ? ed.zone.id : 'c-floor', kind: 'line', entry: +bot, source: ed?.zone ? 'user' : 'bot', meta: { nolabel: true, color: '#2962ff', dash: '', role: 'floor' } });
    const res = stLevelsOf(r, ed).find((x) => x.role === 'res' && (x.id === 'c-res' || x.ref === 'c-res'));
    if (res) out.push({ ...base, id: res.id, kind: 'line', entry: res.price, source: res.his ? 'user' : 'bot', meta: { nolabel: true, color: '#ef5350', dash: '', role: 'res' } });
  } else {
    const top = ed?.zone?.zone_top ?? z?.top;
    if (top != null) out.push({ ...base, id: ed?.zone ? ed.zone.id : 'c-res', kind: 'line', entry: +top, source: ed?.zone ? 'user' : 'bot', meta: { nolabel: true, color: '#2962ff', dash: '', role: 'ceil' } });
    const sup = stLevelsOf(r, ed).find((x) => x.role === 'sup' && (x.id === 'c-sup' || x.ref === 'c-sup'));
    if (sup) out.push({ ...base, id: sup.id, kind: 'line', entry: sup.price, source: sup.his ? 'user' : 'bot', meta: { nolabel: true, color: '#ef5350', dash: '', role: 'sup' } });
  }
  const taken = new Set(out.map((d) => d.id));
  for (const lv of stLevelsOf(r, ed)) {
    if (taken.has(lv.id) || (lv.ref && taken.has(lv.ref))) continue;
    if (!lv.his && lv.id !== 'c-res' && lv.id !== 'c-sup' && lv.id !== 'c-floor' && lv.id !== 'c-ceil') continue;
    if (lv.id === 'c-res' || lv.id === 'c-sup' || lv.id === 'c-floor' || lv.id === 'c-ceil') continue;
    const col = lv.his ? '#f7c948' : (lv.role === 'sup' ? '#ef5350' : '#2962ff');
    out.push({ ...base, id: lv.id, kind: 'line', entry: lv.price, source: lv.his ? 'user' : 'bot', meta: { color: col, dash: '', role: lv.role, label: lv.label, ref: lv.ref } });
    taken.add(lv.id);
  }
  if (L && L.entry != null && L.stop != null) out.push({ ...base, ...(L as any), source: 'user' });
  else {
    const p = shortSide ? r.short_plan : r.plan;
    if (p) {
      const e = effPlan(r, ed, maxRiskUsd(), stDoc ? stMaxStop(stDoc) : 10, stDoc?.rules ?? {});
      out.push({ ...base, id: 'c-long', kind: 'long', entry: e?.entry ?? p.entry, stop: e?.stop ?? p.stop, target: e?.target ?? p.target, source: 'bot' });
    }
  }
  return out;
}
function stNeighbor(d: StagesDoc, t: string, dir: 1 | -1): string | null {
  const l = filterRows(d.rows, stUi(), stEdits, maxRiskUsd(), stMaxStop(d), S.watch).map((r) => r.t), i = l.indexOf(t);
  return i < 0 ? l[0] ?? null : l[i + dir] ?? null;
}
/** big weekly chart of a sector / market ETF: candles + 30W SMA + S/R + the same drawing tools as the stock chart */
async function stRenderEtf(d: StagesDoc, t: string, e: StagesDoc['sectors'][string]) {
  const host = $('#stMain'); if (!host) return;
  const r = etfAsRow(t, e);
  if (stCv && stCvT === t) { stNotifyEdit(d, r); return; }
  if (stCv) { stCv.destroy(); stCv = null; }
  stSelDraw = null; stTap = null; stTool = null; stLineTap = false; stPrefSide = null;
  host.innerHTML = etfDetailHtml(d, t, e, sessionStorage.getItem('srs-st-from'), stEdits.get(t));
  stCvT = t;
  const cv = new ChartView($('#stbig', host)!, {
    onSelect: (id) => { stSelDraw = id; stNotifyEdit(d, r); },
    onDragMove: () => {},
    onDragEnd: (id, patch) => { void stSaveEdit(d, r, id, patch); },
    onTap: (price, date) => void stOnTap(d, r, price, date),
  });
  cv.editable = true;
  cv.riskUsd = d.rules?.risk_usd ?? 55;
  stCv = cv;
  stBindTools(host, d, r);
  try {
    const res = await fetchData('stages_candles/' + encodeURIComponent(t) + '.json');
    if (!res.ok) throw new Error('no candles');
    const j: { w: [string, number, number, number, number, number][] } = await res.json();
    if (stCvT !== t || stCv !== cv) return;
    const bars: Bar[] = j.w.map(([time, open, high, low, close, volume]) => ({ time: weekStart(time), open, high, low, close, volume }));
    cv.centerClose = false; (window as any).__stCv = cv;
    cv.setBars(bars, 110, true);
    cv.setAtr(atr(bars));
    const ma: { time: string; value: number }[] = [];
    let sum = 0;
    for (let i = 0; i < bars.length; i++) { sum += bars[i].close; if (i >= 30) sum -= bars[i - 30].close; if (i >= 29) ma.push({ time: bars[i].time, value: sum / 30 }); }
    cv.setMAs([{ n: 30, color: '#ff9800', data: ma }]);
    cv.setDrawings(stDrawingsOf(r), stSelDraw);
    cv.fitLevels();
  } catch {
    const nd = $('#stnodata', host); if (nd) nd.hidden = false;
  }
}
async function stRenderDetail(d: StagesDoc, t: string) {
  const host = $('#stMain'); if (!host) return;
  const r = d.rows.find((x) => x.t === t);
  if (!r) {
    const etf = d.market[t] || d.sectors[t] || d.industries?.[t];
    if (etf) { stRenderEtf(d, t, etf); return; }
    if (stCv) { stCv.destroy(); stCv = null; stCvT = null; } host.innerHTML = `<div class="center muted">${esc(t)} לא ברשימת השלבים</div>`; return;
  }
  if (stCvT !== t) { stSelDraw = null; stTap = null; stLineTap = false; stTool = null; stPrefSide = null; }
  if (stCv && stCvT === t) { stRefreshDetail(d, r); return; }
  if (stCv) { stCv.destroy(); stCv = null; }
  const ed = stEdits.get(t);
  host.innerHTML = stDetailHtml(d, r, effPlan(r, ed, maxRiskUsd(), stMaxStop(d), d.rules), ed, maxRiskUsd(), stSelLine(r), isWatched(r.t));
  stBindDetail(d, r);
  stCvT = t;
  stCv = new ChartView($('#stbig', host)!, {
    onSelect: (id) => { stSelDraw = id; stRefreshDetail(d, r); },
    onDragMove: () => {},
    onDragEnd: (id, patch) => { stSaveEdit(d, r, id, patch); },
    onTap: (price, date) => stOnTap(d, r, price, date),
  });
  stCv.riskUsd = d.rules?.risk_usd ?? 55;
  try {
    const res = await fetchData('stages_candles/' + encodeURIComponent(t) + '.json');
    if (!res.ok) throw new Error('no candles');
    const j: { w: [string, number, number, number, number, number][] } = await res.json();
    if (stCvT !== t || !stCv) return;
    const bars: Bar[] = j.w.map(([time, open, high, low, close, volume]) => ({ time: weekStart(time), open, high, low, close, volume }));
    stCv.centerClose = false; (window as any).__stCv = stCv; // fit candles + levels only (no axis stretched below 0)
    stCv.setBars(bars, 110, true);
    stCv.setAtr(atr(bars));
    const ma: { time: string; value: number }[] = [];
    let sum = 0;
    for (let i = 0; i < bars.length; i++) { sum += bars[i].close; if (i >= 30) sum -= bars[i - 30].close; if (i >= 29) ma.push({ time: bars[i].time, value: sum / 30 }); }
    stCv.setMAs([{ n: 30, color: '#ff9800', data: ma }]);
    stCv.setDrawings(stDrawingsOf(r), stSelDraw);
    stCv.fitLevels();
  } catch {
    const nd = $('#stnodata', host); if (nd) nd.hidden = false;
  }
}
function stBindDetail(d: StagesDoc, r: StageRow) {
  const host = $('#stMain')!;
  const go = (dir: 1 | -1) => { const n = stNeighbor(d, r.t, dir); if (n) location.replace('#/stages/' + encodeURIComponent(n)); else toast(dir > 0 ? 'סוף הרשימה' : 'תחילת הרשימה'); };
  const prev = $('#stprev', host), next = $('#stnext', host);
  if (prev) prev.onclick = () => go(-1);
  if (next) next.onclick = () => go(1);
  const star = $('#ststar', host) as HTMLButtonElement | null;
  if (star) star.onclick = (e) => { e.stopPropagation(); toggleWatch(r.t); };
  stBindTools(host, d, r);
}
function stIsStockDetail(): boolean {
  return !!document.querySelector('#stMain .stcv:not(.stetf)') && !document.getElementById('stBigDaily');
}
function stToolsRoot(): HTMLElement | null {
  return (document.getElementById('stBigDaily') as HTMLElement | null)
    || (document.querySelector('#stMain .stetf') as HTMLElement | null)
    || (document.getElementById('stMain') as HTMLElement | null);
}
function stSyncTools(host: HTMLElement) {
  const set = (id: string, on: boolean) => {
    const b = host.querySelector('#' + id) as HTMLButtonElement | null;
    if (!b) return;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  };
  set('sttool-long', stTool === 'long');
  set('sttool-short', stTool === 'short');
  set('sttool-hline', stTool === 'hline' || stLineTap);
  const del = host.querySelector('#stdelline') as HTMLButtonElement | null;
  if (del) del.hidden = !stSelDraw;
  const wrap = host.querySelector('#stbig, #stbigd') as HTMLElement | null;
  wrap?.classList.toggle('stplacing', !!(stTool || stLineTap || stTap));
}
function stBindTools(host: HTMLElement, d: StagesDoc, r: StageRow) {
  const longB = $('#sttool-long', host); if (longB) longB.onclick = () => { void stArmTrade(d, r, 'long'); };
  const shortB = $('#sttool-short', host); if (shortB) shortB.onclick = () => { void stArmTrade(d, r, 'short'); };
  const hl = $('#sttool-hline', host);
  if (hl) hl.onclick = () => {
    stLineTap = !stLineTap; stTap = null; stTool = stLineTap ? 'hline' : null;
    toast(stLineTap ? 'הקש על הגרף במחיר של הקו (מעל המחיר = התנגדות, מתחת = תמיכה)' : 'בוטל');
    stSyncTools(host);
  };
  const dl = $('#stdelline', host); if (dl) dl.onclick = () => { void stDelSelected(d, r); };
  const rs = $('#streset', host); if (rs) rs.onclick = () => { void stReset(d, r); };
  stSyncTools(host);
}
async function stArmTrade(d: StagesDoc, r: StageRow, side: 'long' | 'short') {
  const p = side === 'short' ? r.short_plan : r.plan;
  stPrefSide = side;
  stLineTap = false;
  const L = stEdits.get(r.t)?.long;
  if (L && L.entry != null && L.stop != null) {
    const isShort = +L.stop > +L.entry;
    if ((side === 'short') === isShort) {
      stTool = null; stTap = null; stSelDraw = L.id;
      toast(side === 'short' ? 'עסקה קצרה — גרור כניסה / SL / יעד' : 'עסקה ארוכה — גרור כניסה / SL / יעד');
      stNotifyEdit(d, r); return;
    }
  }
  if (p && !L) {
    stTool = null; stTap = null; stSelDraw = 'c-long';
    toast(side === 'short' ? 'עסקה קצרה לפי Sell-Stop של הבוט — גרור כניסה / SL / יעד' : 'עסקה ארוכה לפי Buy-Stop של הבוט — גרור כניסה / SL / יעד');
    stNotifyEdit(d, r); return;
  }
  stTool = side; stTap = { pts: [], date: null }; stTapSide = side; stSelDraw = null;
  toast(side === 'short' ? 'הקש על מחיר ה-Sell-Stop ואז על ה-SL' : 'הקש על מחיר ה-Buy-Stop ואז על ה-SL');
  stNotifyEdit(d, r);
}
function stNotifyEdit(d: StagesDoc, r: StageRow) {
  if (stIsStockDetail()) { stRefreshDetail(d, r); return; }
  stCv?.setDrawings(stDrawingsOf(r), stSelDraw);
  stCv?.fitLevels();
  const root = stToolsRoot();
  if (!root) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = stageToolsHtml(stEdits.get(r.t));
  const a = root.querySelector('.sttools, .tools');
  const b = tmp.querySelector('.tools');
  if (a && b) a.replaceWith(b);
  stBindTools(root, d, r);
}
async function stDelSelected(d: StagesDoc, r: StageRow) {
  if (!stSelDraw) return;
  const ed = stEdits.get(r.t);
  const isLong = stSelDraw === 'c-long' || stSelDraw === ed?.long?.id;
  if (isLong) {
    if (ed?.long) {
      await guard(api.updateStageDrawing(ed.long.id, { status: 'deleted' }));
      delete ed.long; if (!ed.zone && !ed.lines?.length) stEdits.delete(r.t); else stEdits.set(r.t, ed);
      stSelDraw = null; toast('העסקה נמחקה'); stNotifyEdit(d, r);
    } else toast('זו עסקת הבוט — גרור ידיות כדי לשמור כשלך, או לחץ «חזרה לרמות המחושבות» אחרי שינוי');
    return;
  }
  await stDelLine(d, r);
}
/** after an edit: swap the tags / tools / panel, redraw the overlay and the list row (the chart keeps its view) */
function stRefreshDetail(d: StagesDoc, r: StageRow) {
  const host = $('#stMain'); if (!host) return;
  const ed = stEdits.get(r.t), e = effPlan(r, ed, maxRiskUsd(), stMaxStop(d), d.rules);
  const tmp = document.createElement('div');
  tmp.innerHTML = stDetailHtml(d, r, e, ed, maxRiskUsd(), stSelLine(r), isWatched(r.t));
  for (const sel of ['.sttags.pad', '.tools', '.stpanel']) { const a = $(sel, host), b2 = $(sel, tmp); if (a && b2) a.replaceWith(b2); }
  const hd = $('#ststar', host) as HTMLButtonElement | null, hd2 = $('#ststar', tmp) as HTMLButtonElement | null;
  if (hd && hd2) { hd.className = hd2.className; hd.textContent = hd2.textContent; }
  stBindDetail(d, r);
  stCv?.setDrawings(stDrawingsOf(r), stSelDraw); stCv?.fitLevels();
  const li = document.querySelector<HTMLElement>(`#stSide li[data-st="${CSS.escape(r.t)}"]`);
  if (li) {
    const t2 = document.createElement('div'); t2.innerHTML = stRowHtml(r, e, true, !!ed?.zone || !!ed?.lines?.length, isWatched(r.t));
    const nli = t2.firstElementChild as HTMLElement; li.replaceWith(nli);
    nli.onclick = () => { location.hash = '#/stages/' + encodeURIComponent(r.t); };
    stBindStar(nli);
    stSpP!.then((sp) => { const c = $<HTMLCanvasElement>('canvas.stchart', nli); if (c) stDrawSpark(c, sp, r, d); });
  }
}
async function stSaveEdit(d: StagesDoc, r: StageRow, id: string, patch: Partial<Drawing>) {
  const cur = stDrawingsOf(r).find((x) => x.id === id); if (!cur) return;
  const m = { ...cur, ...patch };
  const lv = { zone_top: m.zone_top, zone_bottom: m.zone_bottom, entry: m.entry, stop: m.stop, target: m.target, t_start: m.t_start, t_end: m.t_end };
  const ed = stEdits.get(r.t) || {};
  if (cur.kind === 'line' && (cur.meta?.role === 'ceil' || cur.meta?.role === 'floor')) { // the blue line = the base ceiling (long) or floor (short)
    const isFloor = cur.meta?.role === 'floor';
    const price = Math.round(+(m.entry ?? 0) * 100) / 100, z = zoneOf(r);
    if (ed.zone) {
      if (isFloor) { ed.zone.zone_bottom = price; await guard(api.updateStageDrawing(ed.zone.id, { zone_bottom: price })); }
      else { ed.zone.zone_top = price; await guard(api.updateStageDrawing(ed.zone.id, { zone_top: price })); }
    } else {
      const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: 'zone', zone_top: isFloor ? (z?.top ?? null) : price, zone_bottom: isFloor ? price : (z?.bottom ?? null), t_start: z?.start ?? null, source: 'user', status: 'active', meta: { computed: { zone_top: z?.top, zone_bottom: z?.bottom }, week: d.week } }), 'נשמר כרמות שלך');
      if (!row) { stCv?.setDrawings(stDrawingsOf(r), stSelDraw); return; }
      ed.zone = row; stEdits.set(r.t, ed); stSelDraw = row.id;
    }
    stNotifyEdit(d, r); return;
  }
  if (cur.kind === 'line') {
    const price = Math.round(+(m.entry ?? 0) * 100) / 100;
    if (id.startsWith('c-')) {
      const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: 'line', entry: price, source: 'user', status: 'active', meta: { ref: id, role: cur.meta?.role, computed: cur.entry, week: d.week } }), 'הקו נשמר כשלך');
      if (!row) { stCv?.setDrawings(stDrawingsOf(r), stSelDraw); return; }
      (ed.lines ??= []).push(row); stEdits.set(r.t, ed); stSelDraw = row.id;
    } else {
      const mine = ed.lines?.find((x) => x.id === id); if (mine) mine.entry = price;
      await guard(api.updateStageDrawing(id, { entry: price }));
    }
    stNotifyEdit(d, r); return;
  }
  if (id.startsWith('c-')) {
    const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: cur.kind as 'zone' | 'long', ...lv, source: 'user', status: 'active',
      meta: { computed: { zone_top: cur.zone_top, zone_bottom: cur.zone_bottom, entry: cur.entry, stop: cur.stop, target: cur.target }, week: d.week } }), 'נשמר כרמות שלך');
    if (!row) { stCv?.setDrawings(stDrawingsOf(r), stSelDraw); return; }
    ed[row.kind as 'zone' | 'long'] = row; stEdits.set(r.t, ed); stSelDraw = row.id;
  } else {
    const k = cur.kind as 'zone' | 'long', mine = ed[k];
    if (mine) Object.assign(mine, lv);
    await guard(api.updateStageDrawing(id, lv as Partial<StDraw>));
  }
  stNotifyEdit(d, r);
}
async function stReset(d: StagesDoc, r: StageRow) {
  const ed = stEdits.get(r.t); if (!ed) return;
  for (const x of [ed.zone, ed.long, ...(ed.lines || [])]) if (x) await guard(api.updateStageDrawing(x.id, { status: 'deleted' }));
  stEdits.delete(r.t); stSelDraw = null;
  toast('חזרה לרמות המחושבות');
  stNotifyEdit(d, r);
}
function stSelLine(r: StageRow): StLevel | null {
  return stSelDraw ? stLevelsOf(r, stEdits.get(r.t)).find((x) => x.id === stSelDraw) ?? null : null;
}
/** delete the selected line: his added line -> deleted; a computed one (or his move of it) -> hidden by his row */
async function stDelLine(d: StagesDoc, r: StageRow) {
  const lv = stSelLine(r); if (!lv) return;
  const ed = stEdits.get(r.t) || {};
  if (lv.his) {
    const mine = ed.lines?.find((x) => x.id === lv.id); if (!mine) return;
    if (lv.ref) { mine.meta = { ...(mine.meta || {}), hidden: true }; await guard(api.updateStageDrawing(mine.id, { meta: mine.meta })); }
    else { await guard(api.updateStageDrawing(mine.id, { status: 'deleted' })); ed.lines = ed.lines!.filter((x) => x.id !== mine.id); }
  } else {
    const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: 'line', entry: lv.price, source: 'user', status: 'active', meta: { ref: lv.id, role: lv.role, hidden: true, week: d.week } }));
    if (!row) return;
    (ed.lines ??= []).push(row);
  }
  stEdits.set(r.t, ed); stSelDraw = null; toast('הקו נמחק');
  stNotifyEdit(d, r);
}
async function stOnTap(d: StagesDoc, r: StageRow, price: number, date: string) {
  if (stLineTap || stTool === 'hline') {
    stLineTap = false; stTool = null;
    const role = price >= r.close ? 'res' : 'sup', px = Math.round(price * 100) / 100;
    const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: 'line', entry: px, t_start: date, source: 'user', status: 'active', meta: { role, week: d.week } }), role === 'res' ? 'נוסף קו התנגדות' : 'נוסף קו תמיכה');
    if (row) { const ed = stEdits.get(r.t) || {}; (ed.lines ??= []).push(row); stEdits.set(r.t, ed); stSelDraw = row.id; stNotifyEdit(d, r); }
    else stNotifyEdit(d, r);
    return;
  }
  if (!stTap) { if (stSelDraw) { stSelDraw = null; stCv?.setDrawings(stDrawingsOf(r), null); stSyncTools(stToolsRoot() || document.body); } return; }
  stTap.pts.push(price);
  const shortSide = stTapSide === 'short';
  if (stTap.pts.length === 1) { stTap.date = date; toast(`${shortSide ? 'Sell-Stop' : 'Buy-Stop'} ${price.toFixed(2)} — הקש על ה-SL`); return; }
  const [a, b2] = stTap.pts; stTap = null; stTool = null;
  if (shortSide ? (b2 <= a) : (b2 >= a)) { toast(shortSide ? 'ה-SL בשורט חייב להיות מעל ה-Sell-Stop' : 'ה-SL חייב להיות מתחת ל-Buy-Stop', true); stNotifyEdit(d, r); return; }
  const tgt = shortSide ? Math.max(0.01, Math.round((a - 2.5 * (b2 - a)) * 100) / 100) : Math.round((a + 2.5 * (a - b2)) * 100) / 100;
  const prev = stEdits.get(r.t)?.long;
  if (prev) await guard(api.updateStageDrawing(prev.id, { status: 'deleted' }));
  const row = await guard(api.insertStageDrawing({ ticker: r.t, kind: 'long', entry: a, stop: b2, target: tgt, source: 'user', status: 'active', meta: { week: d.week, side: stTapSide } }), 'נשמר');
  if (row) { const ed = stEdits.get(r.t) || {}; ed.long = row; stEdits.set(r.t, ed); stSelDraw = row.id; }
  stNotifyEdit(d, r);
}
// ---------------- trend calibration page (#/calibrate, calibrate.ts) ----------------
let calP: Promise<CalRow[]> | null = null;
let calIO: IntersectionObserver | null = null;
async function renderCalibrate() {
  destroyChart();
  app.innerHTML = `<header class="top"><button id="back" class="ghost">→ רשימה</button><div class="title">כיול מגמה</div><span></span></header><div class="cal center muted">טוען…</div>`;
  $('#back')!.onclick = () => { location.hash = '#/'; };
  calP ??= fetchData('calibration.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const [rows, sp] = await Promise.all([calP, loadSpark()]);
  if (!location.hash.startsWith('#/calibrate')) return;
  const el = $('.cal')!; el.className = 'cal';
  if (!rows.length) { el.innerHTML = '<p class="center muted">אין נתוני כיול</p>'; return; }
  el.innerHTML = calPageHtml(rows, S.labels);
  calIO?.disconnect();
  calIO = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) { const c = e.target as HTMLCanvasElement; drawCalChart(c, (sp as any)[c.dataset.calchart!]); calIO?.unobserve(c); }
  }), { rootMargin: '400px 0px' });
  el.querySelectorAll<HTMLCanvasElement>('canvas.calchart').forEach((c) => calIO!.observe(c));
  el.querySelectorAll<HTMLElement>('.calcard').forEach((card) => {
    const t = card.dataset.cal!;
    card.querySelectorAll<HTMLButtonElement>('[data-mark]').forEach((b) => (b.onclick = async () => {
      const note = (card.querySelector('.calnote') as HTMLInputElement).value.trim() || null;
      const l: Label = { ticker: t, label: CAL_LABEL, value: b.dataset.mark!, note, asof: today(), until: null, created_at: new Date().toISOString() };
      S.labels = S.labels.filter((x) => !(x.ticker === t && x.label === l.label && x.asof === l.asof)); S.labels.push(l);
      card.querySelectorAll<HTMLButtonElement>('[data-mark]').forEach((x) => x.classList.toggle('on', x === b));
      const p = progress(rows, S.labels); $('#calprog')!.textContent = `סומנו ${p.done}/${p.total}`;
      let mk = card.querySelector('.calmarked'); if (!mk) { mk = document.createElement('span'); mk.className = 'badge b-pass calmarked'; card.querySelector('.r1')!.appendChild(mk); }
      mk.textContent = 'סומן: ' + b.textContent;
      await guard(api.upsertLabel(l), `${t}: ${b.textContent}`);
    }));
    // a note typed after the mark re-saves the current mark with it
    (card.querySelector('.calnote') as HTMLInputElement).onchange = () => (card.querySelector<HTMLButtonElement>('[data-mark].on'))?.click();
  });
}
function updateListBody() {
  if (location.hash.startsWith('#/stages') || !$('.sortrow')) return;
  const rows = filtered();
  $('.list')!.innerHTML = listInner(rows);
  $('.sortrow .small')!.textContent = `${rows.length} מניות`;
  const fdn = $('#fdn'); if (fdn) fdn.textContent = String(rows.length);
  bindRows();
  markSel();
}
function listInner(rows: Row[]) {
  const q = normT(S.ui.q);
  const add = q && !allRows().some((r) => r.ticker === q)
    ? `<li class="addrow"><button class="primary" id="addWatch" data-t="${esc(q)}">★ הוסף ${esc(q)} למעקב</button><div class="muted small">לא ברשימת המועמדים. נרות יתווספו בריצה הלילית.</div></li>` : '';
  if (curList().id === 'expertwatch') {
    let body = '', prev = '';
    for (const r of rows) {
      const tier = watchOf(r.ticker)?.tier || '';
      if (S.ui.sort === 'default' && tier && tier !== prev) { body += `<li class="ewtier small" data-tier="${tier === EW_READY ? 'ready' : 'wait'}">${esc(tier)}</li>`; prev = tier; }
      body += rowHtml(r);
    }
    return add + watchHeadHtml() + (body || '<li class="muted center">אין מניות ברשימה הלילה</li>');
  }
  return add + (rows.map(rowHtml).join('') || (add ? '' : '<li class="muted center">אין תוצאות</li>'));
}
// ---------------- list mini charts (3y weekly closes, drawn lazily when a row scrolls into view) ----------------
let sparks: Record<string, Spark> | null = null;
let sparkIO: IntersectionObserver | null = null;
function drawSpark(cv: HTMLCanvasElement) {
  if (!sparks) return;
  const t = cv.dataset.spark!, sp = sparks[t];
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!sp || !W || !H) { cv.classList.toggle('empty', !sp); return; }
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  cv.dataset.drawn = '1';
  const B = decodeSpark(sp), n = B.c.length;
  // zone band + entry line of the ticker's drawings (zone / long), scale stretched to include them
  const ds = shownDrawings(t);
  const zone = ds.find((d) => d.kind === 'zone' && d.zone_top != null && d.zone_bottom != null);
  const long = ds.find((d) => d.kind === 'long' && d.entry != null);
  const lv = [B.lo, B.hi];
  if (zone) lv.push(+zone.zone_top!, +zone.zone_bottom!);
  if (long) lv.push(+long.entry!);
  let lo = Math.min(...lv), hi = Math.max(...lv);
  const pad = (hi - lo) * 0.04 || 1; lo -= pad; hi += pad;
  const top = 2, bot = H - 2, padL = 1, padR = 1;
  const step = (W - padL - padR) / n;             // ~2.3px per week at 390px
  const bw = Math.max(1, step - 0.5);              // body width, ~0.5px gap
  const Y = (p: number) => bot - ((p - lo) / (hi - lo)) * (bot - top);
  if (zone) {
    const y1 = Y(+zone.zone_top!), y2 = Y(+zone.zone_bottom!);
    g.fillStyle = zone.source === 'bot' ? 'rgba(255,152,0,.22)' : 'rgba(41,98,255,.26)';
    g.fillRect(0, Math.min(y1, y2), W, Math.max(1.5, Math.abs(y2 - y1)));
  }
  for (let i = 0; i < n; i++) {
    const up = B.c[i] >= B.o[i];
    g.fillStyle = up ? '#26a69a' : '#ef5350';
    const x = padL + i * step, cx = Math.round((x + bw / 2) * 2) / 2;
    const yh = Y(B.h[i]), yl = Y(B.l[i]);
    g.fillRect(cx - 0.25, yh, 0.5, Math.max(0.5, yl - yh));                 // wick
    const yo = Y(B.o[i]), yc = Y(B.c[i]);
    g.fillRect(x, Math.min(yo, yc), bw, Math.max(0.8, Math.abs(yc - yo)));  // body
  }
  // daily SMAs (sampled weekly, export_data.spark_ma) + Fib key levels, following the chart toggles
  const mas: number[] = S.ui.ma || [];
  if (mas.length && sp.ma) {
    const q = atob(sp.ma.q), k = (sp.ma.hi - sp.ma.lo) / 254;
    g.lineWidth = 1.2;
    SMA_PERIODS.forEach((p, s) => {
      if (!mas.includes(p)) return;
      g.strokeStyle = SMA_COLORS[p]; g.beginPath(); let pen = false;
      for (let i = 0; i < n; i++) {
        const c = q.charCodeAt(i * 4 + s); if (c === 255 || Number.isNaN(c)) { pen = false; continue; }
        const x = padL + i * step + bw / 2, y = Y(sp.ma!.lo + c * k);
        if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
      }
      g.stroke();
    });
  }
  const rf = S.ui.fib && S.byT.get(t) ? rowFib(S.byT.get(t)!) : null;
  if (rf) {
    g.setLineDash([2, 2]); g.lineWidth = 1;
    for (const [x, col] of [[0.382, '#4dd0e1'], [0.5, '#ffca28'], [0.618, '#ff7043']] as const) {
      const y = Y(fibPrice(rf, x)); g.strokeStyle = col; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    g.setLineDash([]);
  }
  if (long) {
    const y = Y(+long.entry!); g.setLineDash([4, 3]); g.strokeStyle = 'rgba(209,212,220,.8)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]);
  }
  // min / max labels (3y weekly range)
  const f = (x: number) => (x >= 100 ? x.toFixed(0) : x.toFixed(2));
  g.direction = 'ltr'; g.textAlign = 'left'; g.font = '9px -apple-system, Arial, sans-serif';
  g.fillStyle = 'rgba(19,23,34,.7)'; g.fillRect(1, 1, f(B.hi).length * 5.4 + 4, 11); g.fillRect(1, H - 12, f(B.lo).length * 5.4 + 4, 11);
  g.fillStyle = 'rgba(178,181,190,.9)'; g.textBaseline = 'top'; g.fillText(f(B.hi), 3, 2);
  g.textBaseline = 'bottom'; g.fillText(f(B.lo), 3, H - 2);
}
function observeSparks() {
  const els = app.querySelectorAll<HTMLCanvasElement>('canvas.spark');
  if (!els.length) return;
  if (!sparks) { loadSpark().then((s) => { sparks = s; observeSparks(); }); return; }
  sparkIO?.disconnect();
  sparkIO = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) { drawSpark(e.target as HTMLCanvasElement); sparkIO?.unobserve(e.target); }
  }), { rootMargin: '300px 0px' });
  els.forEach((c) => sparkIO!.observe(c));
}

// list mini charts keep their proportions when the window is resized (desktop grid): redraw the painted ones
let sparkRT = 0, sparkW = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === sparkW) return; // iOS fires resize on toolbar show/hide (height only)
  sparkW = window.innerWidth; clearTimeout(sparkRT);
  sparkRT = window.setTimeout(() => app.querySelectorAll<HTMLCanvasElement>('canvas.spark[data-drawn]').forEach(drawSpark), 150);
});
function bindRows() {
  observeSparks();
  const aw = $('#addWatch') as HTMLButtonElement | null;
  if (aw) aw.onclick = async () => { const t = aw.dataset.t!; await toggleWatch(t); S.ui.q = ''; saveUi(); location.hash = '#/t/' + t; };
  app.querySelectorAll<HTMLButtonElement>('.row .star').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); toggleWatch(b.dataset.star!); }));
  app.querySelectorAll<HTMLButtonElement>('.row .cpy').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); doCopy(b.dataset.copy!); }));
  app.querySelectorAll<HTMLElement>('.row').forEach((li) => (li.onclick = () => {
    sessionStorage.setItem('srs-scroll', String(window.scrollY));
    location.hash = '#/t/' + li.dataset.t;
  }));
}
function rowHtml(r: Row) {
  const mine = hisDrawings(r.ticker);
  const tech = latestLabel(r.ticker, 'technical');
  const pend = S.commands.filter((c) => c.ticker === r.ticker && c.status === 'pending').length;
  const extra = [
    mine.length ? `<span class="badge b-mine">✎ ${mine.length}</span>` : '',
    expertBadgeHtml(r.ticker),
    roiBadgeHtml(S.roi.get(r.ticker)),
    tech ? `<span class="badge ${tech.value === 'yes' ? 'b-pass' : 'b-obs'}">${tech.value === 'yes' ? 'טכנית' : 'לא טכנית'}</span>` : '',
    pend ? `<span class="badge b-review">⌛ ${pend}</span>` : '',
    isNi(r.ticker) && latestLabel(r.ticker, 'not_interesting')?.until ? `<span class="muted small">חוזרת ב-${ddmm(latestLabel(r.ticker, 'not_interesting')!.until)}</span>` : '',
  ].join('');
  return `<li class="row" data-t="${esc(r.ticker)}">
    <div class="r1"><span><button class="star ${isWatched(r.ticker) ? 'on' : ''}" data-star="${esc(r.ticker)}" aria-label="מעקב">${isWatched(r.ticker) ? '★' : '☆'}</button><b dir="ltr">${esc(r.ticker)}</b><button class="ghost cpy" data-copy="${esc(tvSymbol(r))}" aria-label="העתק ל-TradingView" title="${esc(tvSymbol(r))}">📋</button></span><span class="px" dir="ltr">${fmt(r.current_price)}</span></div>
    ${ownHtml(r)}
    <div class="r2">${badgesOf(r).map(badgeHtml).join('')}${extra}</div>
    <canvas class="spark" data-spark="${esc(r.ticker)}" aria-hidden="true"></canvas>
    ${secHtml(r)}
    ${sizingHtml(r)}
    ${watchLineHtml(r.ticker)}
    ${confLineHtml(r)}
    ${zoneDistHtml(r)}
    ${fibRowHtml(r)}
    <div class="r3 muted small" dir="ltr">${[r.badges.includes('hammer') ? `hammer R:R ${fmt(r.hammer_rr)}` : '', earnShort(r)].filter(Boolean).join(' · ')}</div>
    ${r.earnings_none ? '<div class="r3 small muted earn-none">אין דוחות</div>' : ''}
    ${r.data_dup_of ? `<div class="r3 small wait-why dupwarn">⚠ נתוני המחיר זהים ל-<bdi>${esc(r.data_dup_of)}</bdi>, ייתכן שהגרף שגוי</div>` : ''}
    ${waitShort(r) ? `<div class="r3 small wait-why">${esc(waitShort(r))}</div>` : ''}
  </li>`;
}

// ---------------- chart view ----------------
let cv: ChartView | null = null;
let curBars: { daily: Bar[]; weekly: Bar[] } | null = null;
let loadSeq = 0;
function destroyChart() { if (cv) { saveView(); cv.destroy(); cv = null; viewKey = null; } }

// ---- per-stock chart view (Eyal 2026-10-31): time range + price axis remembered per ticker and timeframe ----
const VIEWS_LS = 'srs-views-v1', VIEWS_MAX = 400;
let viewKey: string | null = null;     // ticker|tf of the bars on the chart now
function loadViews(): Record<string, ChartView2 & { at: number }> { try { return JSON.parse(localStorage.getItem(VIEWS_LS) || '{}'); } catch { return {}; } }
function saveView() {
  if (!cv || !viewKey) return;
  const v = cv.getView(); if (!v) return;
  const all = loadViews(); all[viewKey] = { ...v, at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > VIEWS_MAX) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - VIEWS_MAX).forEach((k) => delete all[k]);
  try { localStorage.setItem(VIEWS_LS, JSON.stringify(all)); } catch { /* quota: not critical */ }
}
addEventListener('pagehide', () => saveView());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveView(); });

function navList(): string[] { return filtered().map((r) => r.ticker); }
function neighbor(dir: 1 | -1): string | null {
  const l = navList(); if (!S.ticker) return null;
  let i = l.indexOf(S.ticker);
  if (i < 0) i = dir > 0 ? -1 : l.length;
  return l[i + dir] ?? null;
}
function go(dir: 1 | -1) { const t = neighbor(dir); if (t) location.replace('#/t/' + t); else toast(dir > 0 ? 'סוף הרשימה' : 'תחילת הרשימה'); }

function shell() {
  const host = layout === 'split' && $('#main') ? $('#main')! : app;
  if (host === app) layout = 'single';
  host.innerHTML = `
  <div class="cv">
    <header class="top ch" id="chhead">
      <button id="back" class="ghost icon" aria-label="חזרה">→</button>
      <div class="tk"><b id="tk" dir="ltr"></b><button id="tkCopy" class="ghost cpy" aria-label="העתק ל-TradingView">📋</button> <span id="tkpx" class="muted small" dir="ltr"></span><span id="tkown" class="own small muted"></span><div id="tkb" class="tkb"></div></div>
      <button id="star" class="ghost icon star" aria-label="מעקב">☆</button>
      <button id="niBtn" class="ghost small nib" aria-label="לא מעניינת">🚫</button>
      <button id="listsBtn" class="ghost small lsb" aria-label="הוסף לרשימה" title="הוסף לרשימה">📂</button>
      <button id="prev" class="ghost icon" aria-label="הקודם">‹</button>
      <button id="next" class="ghost icon" aria-label="הבא">›</button>
    </header>
    <div id="unfitPop" class="unfitpop" hidden></div>
    <div id="listsPop" class="unfitpop listspop" hidden></div>
    <div id="chart" class="chartwrap" dir="ltr"><div id="nodata" class="nodata" hidden>אין עדיין נתוני נרות למניה הזו.<br/>הם יתווספו בריצה הלילית הבאה.</div></div>
    <div class="tools" id="tools">
      <div class="seg"><button data-tf="W">שבועי</button><button data-tf="D">יומי</button></div>
      <button id="addZone">+ אזור</button>
      <button id="addLong">+ לונג</button>
      <button id="addFib" title="פיבונאצי: לחץ על השפל וגרור עד היעד">+ פיבו</button>
    </div>
    <div class="indbar" id="indbar">${indChipsHtml()}</div>
    <nav class="jump" id="jump" aria-label="מעבר לחלק בעמוד">${JUMPS.map(([k, l]) => `<button class="chip jmp" data-jump="${k}">${l}</button>`).join('')}</nav>
    <div id="hint" class="hint" hidden></div>
    <div class="panel" id="panel"></div>
  </div>`;
  cv = new ChartView($('#chart')!, {
    onSelect: (id) => { S.selected = id; syncChart(); renderPanel(); },
    onDragMove: (d) => updateCardValues(d),
    onDragEnd: async (id, patch) => {
      const d = S.drawings.get(id);
      if (d) { Object.assign(patch, ownEdit(d)); Object.assign(d, patch, { updated_at: new Date().toISOString() }); }
      renderHeader(); renderPanel();
      await guard(api.updateDrawing(id, patch));
      if (d?.kind === 'zone') await followZone(d);
    },
    onTap: (price, date) => onChartTap(price, date),
    onFibDrop: (which, time, price) => onFibPick(which, time, price),
    onFibMove: (which, time, price) => {    // lines follow the handle while dragging (saved on release)
      const f = fibOfCur(); if (!f || !cv) return;
      const lo = which === 'low' ? { d: time, v: price } : { d: f.low_date, v: f.low };
      const hi = which === 'high' ? { d: time, v: price } : { d: f.high_date, v: f.high };
      if (hi.v <= lo.v) return;
      const tm = (d: string) => (S.ui.tf === 'W' ? mondayOfIso(d) : d);
      cv.setFib({ low: lo.v, high: hi.v, lowTime: tm(lo.d), highTime: tm(hi.d) }, false);
    },
    onFibDraft: (a, b) => {                 // drawing tool: live preview from the pressed point to the pointer
      if (!cv || a.price === b.price) return;
      const [lo, hi] = a.price < b.price ? [a, b] : [b, a];
      cv.setFib({ low: lo.price, high: hi.price, lowTime: lo.time, highTime: hi.time }, false);
    },
  });
  $('#back')!.onclick = () => { location.hash = '#/'; };
  $('#star')!.onclick = () => S.ticker && toggleWatch(S.ticker);
  $('#tkCopy')!.onclick = (e) => { e.stopPropagation(); doCopy(($('#tkCopy') as HTMLElement).dataset.copy || ''); };
  $('#niBtn')!.onclick = () => { if (!S.ticker) return; unfitOpen = !unfitOpen; renderUnfitPop(); };
  $('#listsBtn')!.onclick = () => { if (!S.ticker) return; listsPopOpen = !listsPopOpen; renderListsPop(); };
  $('#prev')!.onclick = () => go(-1);
  $('#next')!.onclick = () => go(1);
  app.querySelectorAll<HTMLButtonElement>('[data-tf]').forEach((b) => (b.onclick = () => { S.ui.tf = b.dataset.tf as 'W' | 'D'; saveUi(); applyBars(); }));
  $('#addZone')!.onclick = () => startTap('zone');
  $('#addLong')!.onclick = () => startTap('long');
  $('#addFib')!.onclick = () => startFibTool();
  bindIndChips();
  app.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((b) => (b.onclick = () => jumpTo(b.dataset.jump!)));
  swipe($('#chhead')!); swipe($('#panel')!); swipe($('#tools')!);
}

// ---------------- stock page section jumps (Eyal 2026-10-27, mobile: the overview / bot box were below the fold) ----------------
const JUMPS: [string, string][] = [['research', 'סקירה'], ['secDraw', 'שרטוטים'], ['secCmd', '💬 פקודה לבוט'], ['secConfirm', 'אישור'], ['secExpert', 'מומחים'], ['secFib', 'פיבונאצי'], ['secUnfit', 'לא מתאימה'], ['secNote', 'הערה'], ['secData', 'נתונים']];
function jumpTo(id: string) {
  const el = document.getElementById(id); if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (id === 'secCmd') setTimeout(() => ($('#cmd') as HTMLTextAreaElement | null)?.focus({ preventScroll: true }), 350);
}
function syncJumps() {
  app.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((b) => { b.hidden = !document.getElementById(b.dataset.jump!); });
}

// ---------------- indicators on the chart (Eyal 2026-10-24): daily SMA 50/100/150/200 + Fibonacci ----------------
// Toggles under the chart tools, saved in localStorage (S.ui.ma, S.ui.fib); the list mini charts follow the same toggles.
function indChipsHtml(): string {
  const ma: number[] = S.ui.ma || [];
  const all = SMA_PERIODS.every((n) => ma.includes(n));
  return `<button class="chip ind earnchip ${S.ui.earn ? 'on' : ''}" data-earn="1" title="תאריכי דוחות על הגרף"><i class="eico">E</i>דוחות</button>`
    + SMA_PERIODS.map((n) => `<button class="chip ind ${ma.includes(n) ? 'on' : ''}" data-ma="${n}"><i style="background:${SMA_COLORS[n]}"></i><span dir="ltr">MA${n}</span></button>`).join('')
    + `<button class="chip ind ${all ? 'on' : ''}" data-ma="all">כל הממוצעים</button>`
    + `<button class="chip ind fibchip ${S.ui.fib ? 'on' : ''}" data-fib="1">פיבונאצי</button>`
    + `<button class="chip ind expchip ${S.ui.expert !== false ? 'on' : ''}" data-expert="1" title="אזור לפי כללי המומחים (שכבה נפרדת, לא משנה את האזור)"><i class="xico"></i>אזור מומחים</button>`;
}
function bindIndChips() {
  const bar = $('#indbar'); if (!bar) return;
  bar.innerHTML = indChipsHtml();
  bar.querySelectorAll<HTMLButtonElement>('[data-ma]').forEach((b) => (b.onclick = () => {
    const ma: number[] = [...(S.ui.ma || [])], k = b.dataset.ma!;
    if (k === 'all') S.ui.ma = SMA_PERIODS.every((n) => ma.includes(n)) ? [] : [...SMA_PERIODS];
    else { const n = +k; S.ui.ma = ma.includes(n) ? ma.filter((x) => x !== n) : [...ma, n].sort((a, c) => a - c); }
    saveUi(); bindIndChips(); applyIndicators();
  }));
  const fb = bar.querySelector<HTMLButtonElement>('[data-fib]');
  if (fb) fb.onclick = () => {
    S.ui.fib = !S.ui.fib; saveUi(); bindIndChips(); applyIndicators(); renderPanel();
    if (S.ui.fib && S.ticker && !fibManual(S.ticker)) startFibTool(); // nothing drawn yet: straight into the drawing tool
    else if (!S.ui.fib && cv?.fibDrawing) { cv.cancelFibDraw(); renderHint(); }
  };
  const eb = bar.querySelector<HTMLButtonElement>('[data-earn]');
  if (eb) eb.onclick = () => { S.ui.earn = !S.ui.earn; saveUi(); bindIndChips(); applyEarnings(); };
  const xb = bar.querySelector<HTMLButtonElement>('[data-expert]');
  if (xb) xb.onclick = () => { S.ui.expert = S.ui.expert === false; saveUi(); bindIndChips(); applyExpert(); cv?.fitLevels(); };
}
let curFib: { t: string; f: Fib | null } | null = null;
function fibAuto(): Fib | null {
  if (!curBars || !S.ticker) return null;
  if (curFib?.t !== S.ticker) curFib = { t: S.ticker, f: fibAnchor(curBars.daily) };
  return curFib.f;
}
/** Fib on the chart = the one he drew (Eyal 2026-10-30: no automatic placement on the chart any more). */
function fibOfCur(): (Fib & { manual: boolean }) | null {
  const t = S.ticker; if (!t) return null;
  const m = fibManual(t); if (!m) return null;
  const atrW = fibAuto()?.atr_w ?? numOrNull(S.byT.get(t)?.fib_atr) ?? numOrNull(S.byT.get(t)?.weekly_atr);
  return { ...m, atr_w: atrW, manual: true } as Fib & { manual: boolean };
}
// ---------------- Fib drawing tool (Eyal 2026-10-30, like TradingView) ----------------
// '+ פיבו' (or the 'פיבונאצי' chip with no Fib yet): press on the chart = first anchor (the low), drag, release = second
// anchor (the target); or click, then click. Anchors exactly where pressed / released (raw price + bar time, no snapping).
function startFibTool() {
  if (!cv || !S.ticker) return;
  if (cv.fibDrawing) { cv.cancelFibDraw(); renderHint(); applyIndicators(); return; }
  S.tap = null; if (S.selected) { S.selected = null; syncChart(); renderPanel(); }
  const t = S.ticker;
  cv.setFibEdit(null);
  cv.startFibDraw(async (a, b) => {
    renderHint();
    if (S.ticker !== t) return;
    const [lo, hi] = a.price < b.price ? [a, b] : [b, a];
    if (!S.ui.fib) { S.ui.fib = true; saveUi(); bindIndChips(); }
    await saveFibManual(t, { low: lo.price, low_date: lo.time, high: hi.price, high_date: hi.time });
  });
  renderHint();
}

// ---------------- manual Fib anchors (Eyal 2026-10-24: "start at the beginning of the up-wave, end at the top; take the wick") ----------------
// Stored per ticker as label 'fib_anchor' (value = JSON {low, low_date, high, high_date, at} or 'auto' = back to automatic),
// so it syncs between his iPhone and desktop via Supabase; localStorage keeps a copy (fallback / offline). Newest wins.
type FibAnchor = { low: number; low_date: string; high: number; high_date: string; at: string };
const FIB_LS = 'srs-fib-anchors-v1';
const fibLocal = (): Record<string, FibAnchor | { auto: true; at: string }> => { try { return JSON.parse(localStorage.getItem(FIB_LS) || '{}'); } catch { return {}; } };
function fibManual(t: string): FibAnchor | null {
  const l = latestLabel(t, 'fib_anchor');
  let fromLabel: any = null;
  if (l) { if (l.value === 'auto') fromLabel = { auto: true, at: l.created_at || l.asof }; else { try { fromLabel = JSON.parse(l.value); } catch { fromLabel = null; } } }
  const loc: any = fibLocal()[t] || null;
  const pick = !fromLabel ? loc : !loc ? fromLabel : String(loc.at || '') > String(fromLabel.at || '') ? loc : fromLabel;
  if (!pick || pick.auto || pick.low == null || pick.high == null || !(+pick.high > +pick.low)) return null;
  return { low: +pick.low, low_date: String(pick.low_date), high: +pick.high, high_date: String(pick.high_date), at: String(pick.at || '') };
}
async function saveFibManual(t: string, a: Omit<FibAnchor, 'at'> | null) {
  const at = new Date().toISOString();
  const loc = fibLocal(); loc[t] = a ? { ...a, at } : { auto: true, at };
  try { localStorage.setItem(FIB_LS, JSON.stringify(loc)); } catch { /* full */ }
  const l: Label = { ticker: t, label: 'fib_anchor', value: a ? JSON.stringify({ ...a, at }) : 'auto', note: null, asof: today(), created_at: at };
  S.labels = S.labels.filter((x) => !(x.ticker === t && x.label === l.label && x.asof === l.asof)); S.labels.push(l);
  refreshFib();
  await guard(api.upsertLabel(l), a ? 'פיבונאצי ידני נשמר' : 'פיבונאצי חזר לאוטומטי');
}
/** The candle at bar time `time` of the current timeframe, snapped to its wick: low -> its low, high -> its high, with the
 *  daily date of that extreme (a weekly candle -> the day inside the week where the low / high was made). */
function snapWick(time: string, which: 'low' | 'high'): { date: string; price: number } | null {
  if (!curBars) return null;
  const days = S.ui.tf === 'W' ? curBars.daily.filter((b) => mondayOfIso(b.time) === time) : curBars.daily.filter((b) => b.time === time);
  if (!days.length) return null;
  let best = days[0];
  for (const b of days) if (which === 'low' ? b.low < best.low : b.high > best.high) best = b;
  return { date: best.time, price: which === 'low' ? best.low : best.high };
}
function refreshFib() {
  applyIndicators(); renderPanel();
}
/** A Fib end (line or dot) was dropped at bar time `time` / price `price`, exactly where released (no snapping since
 *  2026-10-30), then save. */
async function onFibPick(which: 'low' | 'high', time: string, price: number) {
  const t = S.ticker; if (!t) return;
  const cur = fibOfCur();
  const p = { date: time, price };
  const low = which === 'low' ? p : cur ? { date: cur.low_date, price: cur.low } : null;
  const high = which === 'high' ? p : cur ? { date: cur.high_date, price: cur.high } : null;
  if (!low || !high) { refreshFib(); return; }
  if (high.price <= low.price) { toast('השיא חייב להיות גבוה מהשפל', true); refreshFib(); return; }
  await saveFibManual(t, { low: low.price, low_date: low.date, high: high.price, high_date: high.date });
}
const mondayOfIso = (d: string) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
// ---------------- earnings report markers (Eyal 2026-10-28: "add markers on the chart with the past report dates") ----------------
// 'E' badge at the bottom of the chart on the candle (daily) / week (weekly) of each past report, hollow badge on the next
// known date in the future area; hover / tap shows the date, BMO / AMC and EPS vs estimate. Toggle "דוחות" (on by default).
async function applyEarnings() {
  const t = S.ticker; if (!cv || !t) return;
  if (!S.ui.earn) { cv.setEarnings([]); return; }
  const all = await loadEarnings();
  if (!cv || S.ticker !== t) return;
  const m = all[t];
  if (!m) { cv.setEarnings([]); return; }
  cv.setEarnings([...m.p.map((x) => ({ ...x, future: false })),
    ...(m.n ? [{ d: m.n, t: m.nt ?? null, e: m.nest ?? null, a: null, s: null, future: true, est: !!m.ne }] : [])]);
}
function applyIndicators() {
  if (!cv || !curBars) return;
  const weekly = S.ui.tf === 'W', daily = curBars.daily;
  cv.setMAs(((S.ui.ma || []) as number[]).filter((n) => SMA_PERIODS.includes(n as any)).map((n) => ({
    n, color: SMA_COLORS[n],
    data: weekly ? smaWeekly(daily, n) : smaDaily(daily, n).map((v, i) => (v == null ? null : { time: daily[i].time, value: v })).filter((x): x is { time: string; value: number } => !!x),
  })));
  const f = S.ui.fib ? fibOfCur() : null;
  const tm = (d: string) => (weekly ? mondayOfIso(d) : d);
  cv.setFib(f ? { low: f.low, high: f.high, lowTime: tm(f.low_date), highTime: tm(f.high_date) } : null);
  // Eyal 2026-10-24: no edit button - whenever the Fib is shown its two end lines (and end dots) are grabbed directly
  cv.setFibEdit(f ? { low: { time: tm(f.low_date), price: f.low }, high: { time: tm(f.high_date), price: f.high } } : null);
  void applyEarnings();
  applyExpert();
}
function fibPanelHtml(r: Row | undefined): string {
  const t = S.ticker; if (!t) return '';
  const m = fibManual(t);
  const f = fibOfCur() ?? (m ? { ...m, atr_w: numOrNull(r?.fib_atr), manual: true }
    : r && rowFib(r) ? { ...rowFib(r)!, low_date: String(r.fib_low_date || ''), high_date: String(r.fib_high_date || ''), atr_w: numOrNull(r.fib_atr), manual: false } : null);
  const btns = `<div class="muted small fibhow">${m ? (S.ui.fib ? 'לשינוי: גרור על הגרף את הקו העליון או התחתון (גם מהצד, ליד המחיר) או את הנקודות. הנקודה נשארת בדיוק איפה ששחררת.' : '') : 'לשרטוט: "+ פיבו" מתחת לגרף, לחץ על השפל וגרור עד היעד.'}</div><div class="acts fibacts"><button id="fibDraw" class="ghost">${m ? 'שרטט מחדש' : '+ שרטט פיבונאצי'}</button>${m ? '<button id="fibAuto" class="ghost">מחק</button>' : ''}</div>`;
  if (!f) return `<section class="fibbox" id="secFib"><h3>פיבונאצי</h3><div class="muted small">אין פיבונאצי על המניה הזו.</div>${btns}</section>`;
  const px = curBars ? curBars.daily[curBars.daily.length - 1]?.close : numOrNull(r?.current_price);
  const txt = fibText(f, f.atr_w, px, liveZoneOf(t, r));
  const lv = FIB_KEY.map((x) => `<span><b dir="ltr">${x}</b> <span dir="ltr">${fibPrice(f, x).toFixed(2)}</span></span>`).join('');
  return `<section class="fibbox" id="secFib" data-fib-low="${f.low}" data-fib-high="${f.high}" data-fib-manual="${f.manual ? 1 : 0}"><h3>פיבונאצי <span class="badge ${f.manual ? 'b-fibm' : ''}">${f.manual ? 'ידני' : 'אוטומטי'}</span></h3>
    <div class="small">מהשפל <bdi dir="ltr">${f.low.toFixed(2)}</bdi> (${ddmm(f.low_date)}/${f.low_date.slice(2, 4)}) לשיא <bdi dir="ltr">${f.high.toFixed(2)}</bdi> (${ddmm(f.high_date)}/${f.high_date.slice(2, 4)})</div>
    <div class="fiblv small">${lv}</div>
    <div class="small fibconf">${txt || '<span class="muted">המחיר והאזור לא מתלכדים עם 0.382 / 0.5 / 0.618.</span>'}</div>
    <div class="muted small">מידע בלבד, לא תנאי ל-PASS.${!f.manual ? ' חישוב אוטומטי (לסינון בלבד), לא מוצג על הגרף.' : S.ui.fib ? '' : ' להצגה על הגרף: כפתור "פיבונאצי" מתחת לגרף.'}</div>${btns}</section>`;
}

function swipe(el: HTMLElement) {
  let x0 = 0, y0 = 0, t0 = 0;
  el.addEventListener('touchstart', (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  el.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0]; const dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 < 600 && Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
  }, { passive: true });
}

async function openTicker(t: string) {
  const first = !cv;
  if (first) shell();
  if (S.ticker !== t) { S.selected = null; S.tap = null; listsPopOpen = false; }
  S.ticker = t;
  if (S.ui.lastT !== t) { S.ui.lastT = t; saveUi(); }
  markSel();
  renderHeader(); renderHint(); renderPanel();
  ($('#nodata') as HTMLElement).hidden = true;
  const seq = ++loadSeq;
  try {
    const daily = await loadDaily(t);
    if (seq !== loadSeq) return;
    curBars = { daily, weekly: toWeekly(daily) };
    applyBars();
    renderPanel();
  } catch (e: any) {
    if (seq !== loadSeq) return;
    curBars = null; saveView(); viewKey = null; cv?.setBars([], 0); cv?.setAtr(null); ($('#nodata') as HTMLElement).hidden = false;
  }
  // prefetch neighbours for fast swipes
  for (const d of [1, -1] as const) { const n = neighbor(d); if (n) loadDaily(n).catch(() => {}); }
}

function renderUnfitPop() {
  const p = $('#unfitPop'); if (!p) return;
  p.hidden = !unfitOpen || !S.ticker;
  if (p.hidden) return;
  p.innerHTML = `<div class="row2"><b>לא מתאימה לשיטה</b><button id="unfitClose" class="ghost small" aria-label="סגור">✕</button></div>${unfitHtml(S.ticker!)}`;
  bindUnfit(p, S.ticker!);
  $('#unfitClose', p)!.onclick = () => { unfitOpen = false; renderUnfitPop(); };
}
function renderHeader() {
  const t = S.ticker; if (!t) return;
  const r = S.byT.get(t) || allRows().find((x) => x.ticker === t) || { ticker: t, status: '', badges: [] };
  $('#tk')!.textContent = t;
  const cp = $('#tkCopy')!; cp.dataset.copy = tvSymbol(r as Row); cp.title = cp.dataset.copy;
  $('#tkpx')!.textContent = r.current_price != null ? fmt(r.current_price) : '';
  const ow = $('#tkown')!; ow.innerHTML = ownInner(r as Row); ow.title = ownTitle(r as Row); ow.dataset.own = t;
  $('#tkb')!.innerHTML = badgesOf(r as Row).filter((b) => b !== 'watch').map(badgeHtml).join('');
  const st = $('#star')!; st.textContent = isWatched(t) ? '★' : '☆'; st.classList.toggle('on', isWatched(t));
  $('#niBtn')!.classList.toggle('on', isNi(t));
  $('#listsBtn')?.classList.toggle('on', S.lists.some((l) => l.kind === 'static' && l.tickers.includes(t)));
  renderUnfitPop(); renderListsPop();
}

function applyBars() {
  app.querySelectorAll<HTMLButtonElement>('[data-tf]').forEach((b) => b.classList.toggle('on', b.dataset.tf === S.ui.tf));
  if (!cv || !curBars) return;
  const bars = S.ui.tf === 'W' ? curBars.weekly : curBars.daily;
  syncChart();
  saveView();                                         // the view being left (previous stock / timeframe)
  const vis = S.ui.tf === 'W' ? 110 : 160;
  cv.setBars(bars, vis, S.ui.tf === 'W');
  viewKey = `${S.ticker}|${S.ui.tf}`;
  cv.setView(loadViews()[viewKey] || null, vis);       // saved view, else default (auto-fit, last close centred)
  cv.onViewChange = saveView;
  // weekly ATR (Wilder 14) from the weekly candles, whatever timeframe is shown; scanner value as fallback
  const wAtr = atr(curBars.weekly) ?? (S.ticker ? S.byT.get(S.ticker)?.weekly_atr ?? null : null);
  cv.setAtr(wAtr == null ? null : +wAtr);
  applyIndicators();
  cv.fitLevels();
}

function syncChart() {
  if (!cv || !S.ticker) return;
  cv.setDrawings(chartDrawings(S.ticker), S.selected);
  applyExpert();   // the dashed expert copy hides / shows with the counted pair
  cv.fitLevels();
}

function startTap(kind: 'zone' | 'long') {
  if (!curBars) return;
  if (cv?.fibDrawing) cv.cancelFibDraw();
  S.tap = S.tap?.kind === kind ? null : { kind, pts: [], date: null };
  if (S.tap && S.selected) { S.selected = null; syncChart(); renderPanel(); } // hide handles so taps hit the chart
  renderHint();
}
function renderHint() {
  const h = $('#hint'); if (!h) return;
  const t = S.tap;
  ['addZone', 'addLong'].forEach((id) => $('#' + id)?.classList.toggle('on', !!t && (id === 'addZone') === (t.kind === 'zone')));
  const fd = !!cv?.fibDrawing;
  $('#addFib')?.classList.toggle('on', fd);
  if (fd) {
    h.hidden = false;
    h.innerHTML = 'פיבונאצי: לחץ על השפל וגרור עד היעד (או לחץ על השפל ואז על היעד) <button id="cancelTap" class="ghost small">ביטול</button>';
    $('#cancelTap')!.onclick = () => { cv?.cancelFibDraw(); renderHint(); applyIndicators(); };
    return;
  }
  if (!t) { h.hidden = true; return; }
  h.hidden = false;
  h.innerHTML = (t.kind === 'zone'
    ? (t.pts.length === 0 ? 'הקש על הגרף בגבול הראשון של האזור (גם תאריך ההתחלה)' : `גבול ראשון ${t.pts[0]} — הקש על הגבול השני`)
    : (t.pts.length === 0 ? 'הקש על מחיר הכניסה (גם תאריך ההתחלה)' : `כניסה ${t.pts[0]} — הקש על הסטופ (היעד יוצב על 2R, אפשר לגרור)`))
    + ' <button id="cancelTap" class="ghost small">ביטול</button>';
  $('#cancelTap')!.onclick = () => { S.tap = null; renderHint(); };
}

async function onChartTap(price: number, date: string) {
  const t = S.tap;
  if (!t || !S.ticker) { if (S.selected) { S.selected = null; syncChart(); renderPanel(); } return; }
  t.pts.push(price);
  if (t.pts.length === 1) { t.date = date; renderHint(); return; }
  const [a, b] = t.pts;
  let row: Partial<Drawing>;
  if (t.kind === 'zone') {
    if (a === b) { t.pts.pop(); toast('הגבולות זהים', true); return; }
    row = { ticker: S.ticker, kind: 'zone', zone_top: Math.max(a, b), zone_bottom: Math.min(a, b), t_start: t.date, source: 'user', status: 'active' };
  } else {
    if (b >= a) { t.pts.pop(); toast('הסטופ חייב להיות מתחת לכניסה', true); return; }
    // anchored in time: t_start = tapped candle, t_end = LONG_W_BARS bars later (moves with pan / zoom)
    const tEnd = t.date && cv ? cv.shiftDate(t.date, LONG_W_BARS) : null;
    row = { ticker: S.ticker, kind: 'long', entry: a, stop: b, target: Math.round((a + 2 * (a - b)) * 100) / 100, t_start: t.date, t_end: tEnd, source: 'user', status: 'active' };
  }
  S.tap = null; renderHint();
  const d = await guard(api.insertDrawing(row), 'נשמר');
  if (d) { S.drawings.set(d.id, d); S.selected = d.id; renderHeader(); syncChart(); renderPanel(); if (d.kind === 'zone') await followZone(d); }
}

// ---------------- bot drawings: edits + feedback ----------------
const LEVELS = ['zone_top', 'zone_bottom', 'entry', 'stop', 'target', 't_start', 't_end'] as const;
const levelsOf = (d: Drawing) => Object.fromEntries(LEVELS.map((k) => [k, d[k] ?? null]));
const FB: [FeedbackCategory, string, string][] = [
  // 'structure' (מבנה לא מתאים לשיטה) removed 2026-10-26 (Eyal): the 'לא מתאימה לשיטה' mark covers it
  ['zone', 'אזור לא נכון', 'bad'], ['position', 'פוזיציה לא נכונה', 'bad'], ['approved', 'מאושר', 'ok'],
];
const botSnap = new Map<string, Record<string, any>>(); // levels of a bot row before his first edit
/** First edit of a bot drawing: it becomes his (source user, counts as his drawing), the bot's levels are kept in meta.bot_before. */
function ownEdit(d: Drawing): Partial<Drawing> {
  if (d.source !== 'bot') return {};
  const before = botSnap.get(d.id) ?? levelsOf(d);
  return { source: 'user', meta: { ...(d.meta || {}), bot_before: before, edited_at: new Date().toISOString() } };
}
const isBotOrigin = (d: Drawing) => d.source === 'bot' || !!d.meta?.bot_before;
function fbCommands(d: Drawing) {
  return S.commands.filter((c) => c.kind === 'feedback' && Array.isArray(c.payload?.drawing_ids) && c.payload!.drawing_ids.includes(d.id));
}
async function sendFeedback(d: Drawing, cat: FeedbackCategory, note: string) {
  const t = d.ticker;
  const bots = userDrawings(t).filter(isBotOrigin);
  // which rows the feedback is about: structure = all of the ticker's bot rows, zone / position = that kind, approved = this row
  const target = cat === 'structure' ? bots : cat === 'zone' ? bots.filter((x) => x.kind === 'zone')
    : cat === 'position' ? bots.filter((x) => x.kind === 'long') : [d];
  const rows = target.length ? target : [d];
  const before: Record<string, any> = {}, after: Record<string, any> = {};
  let edited = false;
  for (const x of rows) {
    before[x.kind] = x.meta?.bot_before ?? levelsOf(x);
    if (x.meta?.bot_before) { after[x.kind] = levelsOf(x); edited = true; }
  }
  const label = FB.find((f) => f[0] === cat)?.[1] ?? cat;
  const payload = {
    ticker: t, drawing_ids: rows.map((x) => x.id), category: cat, category_he: label, note: note || null,
    before, after: edited ? after : null, rule_version: d.meta?.rule_version ?? null, why: d.meta?.why ?? null,
  };
  // negative feedback: stops counting toward PASS now (rejected) until the bot redraws under a fixed rule
  const status = cat === 'approved' ? 'approved' : 'rejected';
  for (const x of rows) { if (x.source === 'bot') x.status = status; }
  renderHeader(); syncChart(); renderPanel();
  for (const x of rows) if (x.source === 'bot') await guard(api.updateDrawing(x.id, { status }));
  const c = await guard(api.addCommand(t, `[feedback] ${cat}: ${note || label}`, 'feedback', payload), 'המשוב נשלח לבוט');
  if (c) {
    if (!S.commands.some((x) => x.id === c.id)) S.commands.unshift(c);
    await guard(api.addFeedback({ ticker: t, drawing_ids: payload.drawing_ids, category: cat, note: note || null, before,
      after: payload.after, rule_version: payload.rule_version, why: payload.why, command_id: c.id }));
    renderPanel();
  }
}
function feedbackHtml(d: Drawing) {
  if (!isBotOrigin(d)) return '';
  const cs = fbCommands(d);
  const hist = cs.slice(0, 3).map((c) => `<li><span class="badge ${c.status === 'done' ? 'b-pass' : c.status === 'error' ? 'b-obs' : 'b-review'}">${{ pending: 'ממתין', done: 'בוצע', error: 'שגיאה' }[c.status]}</span> ${esc(c.payload?.category_he || c.payload?.category || '')}${c.payload?.note ? ': ' + esc(c.payload.note) : ''}${c.reply ? `<div class="reply">🤖 ${esc(c.reply)}</div>` : ''}</li>`).join('');
  return `<div class="fb">
    ${d.meta?.rule_version ? `<div class="muted small" dir="ltr">${esc(d.meta.rule_version)}${d.meta?.why?.branch ? ' · ' + esc(d.meta.why.branch) + ' ' + esc(d.meta.why.pivot_date || '') : ''}${d.meta?.bot_before ? ' · edited' : ''}</div>` : ''}
    <div class="fbbtns">${FB.map(([k, l, cls]) => `<button class="${cls} fbb" data-fb="${k}">${l}</button>`).join('')}</div>
    <textarea class="fbnote" rows="1" placeholder="הערה למשוב (לא חובה)"></textarea>
    ${hist ? `<ul class="cmds fbh">${hist}</ul>` : ''}
  </div>`;
}

// ---------------- zone -> Long (Eyal 2026-10-23) ----------------
// When a zone is saved (new or edited) the ticker's Long follows it if it is the BOT's Long (source 'bot'):
// entry / SL are rebuilt from the new zone with the bot rule (botlong.ts = srs_app.bot_drawings.long_from_zone),
// TP stays. His own Long (user / TV / a bot Long he edited) is never moved: only its R:R is re-checked (live PASS).
function liveBoxHtml(r: Row): string {
  const l = liveOf(r); if (!l || !l.gatesOk) return '';
  if (l.status === 'FAIL' && r.f_after_earnings_week === false && !l.fromBelow) return `<section class="wait-box rr-box"><h3>לא ב-PASS · <bdi>${esc(l.why)}</bdi></h3><div class="small">המניה פרסמה דוחות${r.earn_week_report ? ` ב-${ddmm(r.earn_week_report)}` : ''}, ולכן המחזור ותנועת המחיר בשבוע הדוחות מושפעים מהם. נחליט אם היא עומדת בכללים רק אחרי הסגירה של השבוע שאחרי.</div></section>`;
  if (l.status === 'FAIL' && l.knife && !l.fromBelow) return `<section class="wait-box rr-box" data-knife="1"><h3>לא ב-PASS · <bdi>${esc(KNIFE_HE)}</bdi></h3><div class="small">הנר השבועי שנסגר ב-${ddmm(r.red_vol_week_date)} אדום ובריא (גוף ${fmt(r.red_vol_body_pct, 0)}% מהטווח) במחזור פי ${fmt(r.red_vol_ratio, 2)} מהממוצע, ונסגר מתחת לאזור (מתחת ל-SL המתוכנן) — הרמה נשברה. הבוט מחפש את רמת התמיכה הבאה שלא נשברה ומתכנן עליה לונג חדש.</div></section>`;
  if (l.status === 'FAIL' && l.fromBelow) return `<section class="wait-box rr-box"><h3>לא ב-PASS · <bdi>${esc(l.why)}</bdi></h3><div class="small">הסגירה השבועית האחרונה מחוץ לאזור הייתה מתחתיו, כלומר המניה חזרה לאזור מלמטה. היא תחזור להיות מעניינת רק אחרי סגירה שבועית מעל האזור וחזרה אליו מלמעלה.</div></section>`;
  if (l.status === 'FAIL') return `<section class="wait-box rr-box"><h3>לא ב-PASS · <bdi>${esc(l.why)}</bdi></h3><div class="small">${l.rr == null ? 'אין לונג פעיל, ולכן ה-R:R לא ידוע.' : 'ה-R:R של הלונג הנוכחי מתחת ל-2.'} הסטטוס מתעדכן מיד כשמשנים אזור או לונג.</div></section>`;
  return '';
}
async function followZone(z: Drawing) {
  if (z.kind !== 'zone' || z.zone_top == null || z.zone_bottom == null) return;
  const t = z.ticker;
  const lg = countedOf(t, 'long');
  if (!lg) { toast('אין לונג — R:R לא ידוע, המניה לא ב-PASS'); refreshLive(); return; }
  if (lg.source !== 'bot' || isExpertRow(lg)) {   // his Long, or the expert Long (expert method 2026-11-02): never moved
    const q = rr(lg.entry, lg.stop, lg.target);
    toast(`${lg.source === 'bot' ? 'לונג המומחים' : 'הלונג שלך'} לא זז · R:R ${q == null ? '—' : q.toFixed(2)}${q != null && q < RR_MIN ? ' < 2 → לא PASS' : ''}`);
    refreshLive(); return;
  }
  let daily: Bar[] | null = null;
  try { daily = await loadDaily(t); } catch { daily = null; }
  const b = daily ? botLongFromZone(daily, +z.zone_bottom, +z.zone_top) : null;
  if (!b) { toast('אין נתוני נרות לחישוב הלונג מחדש', true); return; }
  if (b.entry === lg.entry && b.stop === lg.stop) { refreshLive(); return; }
  const now = new Date().toISOString();
  const patch: Partial<Drawing> = {
    entry: b.entry, stop: b.stop,
    meta: { ...(lg.meta || {}), zone_follow: { zone_top: +z.zone_top, zone_bottom: +z.zone_bottom, entry_before: lg.entry,
      stop_before: lg.stop, sl_src: b.sl_src, at: now, rule: 'botlong.ts = srs_app.bot_drawings.long_from_zone' } },
  };
  Object.assign(lg, patch, { updated_at: now });
  const q = rr(lg.entry, lg.stop, lg.target);
  refreshLive();
  await guard(api.updateDrawing(lg.id, patch),
    `לונג הבוט עודכן לפי האזור · R:R ${q == null ? '—' : q.toFixed(2)}${q != null && q < RR_MIN ? ' < 2 → לא PASS' : ''}`);
}
/** Re-render whatever shows status / R:R after a drawing change. */
function refreshLive() {
  if (cv && S.ticker) { renderHeader(); syncChart(); renderPanel(); }
  if ($('.list')) updateListBody();
}

// ---------------- panel ----------------
function rrText(d: Pick<Drawing, 'entry' | 'stop' | 'target'>) {
  const q = rr(d.entry, d.stop, d.target);
  return q == null ? 'R:R —' : `R:R ${q.toFixed(2)}`;
}
/** Eyal 2026-10-24: "you can remove the zone and Long section, I edit them from the chart" - no level / date inputs any
 *  more; each drawing is one compact read-only line (tap = select it on the chart for dragging) + its remaining actions
 *  (approve / reject / reopen, delete, bot feedback behind 'משוב'). */
function levelsText(d: Drawing): string {
  if (d.kind === 'zone') return `${fmt(d.zone_bottom)}–${fmt(d.zone_top)}`;
  if (d.kind === 'long') return `E ${fmt(d.entry)} · SL ${fmt(d.stop)} · TP ${fmt(d.target)}`;
  return fmt(d.entry);
}
const isExpertRow = (d: Drawing) => d.source === 'bot' && (!!d.meta?.expert || String(d.meta?.rule_version || '').startsWith('expert'));
/** Eyal 2026-11-02: the expert zone / Long is THE zone of every stock; his own drawings (app / TV) override it. */
const srcBadge = (d: Drawing) => isExpertRow(d) ? ['b-expert', 'מומחים'] : d.source === 'bot' ? ['b-review', 'בוט (ישן)']
  : d.source === 'tv' ? ['b-tv', 'שלך (TV)'] : ['b-mine', d.meta?.bot_before ? 'שלך (נערך)' : 'שלך'];
function cardHtml(d: Drawing) {
  const bot = d.source === 'bot';
  const st = { active: 'פעיל', review: 'לבדיקה', approved: 'אושר', rejected: 'נדחה', obsolete: 'ישן', deleted: 'נמחק' }[d.status];
  const kind = { zone: 'אזור', long: 'לונג', line: 'קו', note: 'הערה' }[d.kind];
  const fb = feedbackHtml(d);
  return `<div class="card dline ${d.id === S.selected ? 'sel' : ''} ${bot ? 'bot' : ''}" data-id="${d.id}">
    <div class="ch1">
      <button class="ghost selbtn dsum" title="${d.id === S.selected ? 'בטל בחירה' : 'בחר על הגרף לגרירה'}"><b>${kind}</b> <bdi class="lv" dir="ltr">${levelsText(d)}</bdi>${d.kind === 'long' ? ` <b class="rr" dir="ltr">${rrText(d)}</b>` : ''}</button>
      <span class="badge ${srcBadge(d)[0]}">${srcBadge(d)[1]}</span> <span class="badge">${st}</span>
      <span class="acts">
        ${d.status === 'review' ? '<button class="ok small act" data-act="approve">אשר</button><button class="bad small act" data-act="reject">דחה</button>' : ''}
        ${d.status === 'rejected' ? '<button class="small act" data-act="reopen">החזר לבדיקה</button>' : ''}
        ${fb ? '<button class="ghost small fbtog">משוב</button>' : ''}
        ${!bot ? '<button class="ghost small act del" data-act="delete" aria-label="מחק" title="מחק">🗑</button>' : ''}
      </span></div>
    ${d.note ? `<div class="muted small">${esc(d.note)}</div>` : ''}
    ${fb ? `<div class="fbwrap" ${fbOpen.has(d.id) ? '' : 'hidden'}>${fb}</div>` : ''}
  </div>`;
}
/** Which levels count now: "מומחים" or "שלך" (his override), + reset to the expert levels (Eyal 2026-11-02). */
function sourceLineHtml(t: string): string {
  const z = countedOf(t, 'zone'), lg = countedOf(t, 'long'), ez = expertOf(t);
  const lab = (d: Drawing | null) => (!d ? 'אין' : isExpertRow(d) ? 'מומחים' : d.source === 'bot' ? 'בוט (ישן)' : 'שלך');
  const mine = [...S.drawings.values()].some((d) => d.ticker === t && (d.source === 'user' || d.source === 'tv') && (d.kind === 'zone' || d.kind === 'long') && (d.status === 'active' || d.status === 'approved'));
  const canReset = mine && !!(ez?.ok && ez.trade);
  const none = !z && !lg ? ' · אין ריטסט ברור → אין אזור מומחים ואין לונג' : '';
  return `<div class="srcline small" id="srcLine" data-zone="${lab(z)}" data-long="${lab(lg)}">פעיל: אזור <b>${lab(z)}</b> · לונג <b>${lab(lg)}</b>${none}
    ${canReset ? '<button id="resetExpert" class="ghost small">↺ חזרה לרמות המומחים</button>' : ''}</div>`;
}
async function resetToExpert(t: string) {
  const ez = expertOf(t); if (!ez?.ok || !ez.trade || ez.top == null || ez.bottom == null) return;
  if (!confirm('להחליף את האזור והלונג שלך ברמות המומחים? השרטוטים שלך יישמרו כ"ישן" (ניתן לשחזר).')) return;
  const now = new Date().toISOString();
  const mine = [...S.drawings.values()].filter((d) => d.ticker === t && (d.source === 'user' || d.source === 'tv') && (d.kind === 'zone' || d.kind === 'long') && (d.status === 'active' || d.status === 'approved'));
  for (const d of mine) {
    const meta = { ...(d.meta || {}), reset_to_expert: { at: now } };
    d.status = 'obsolete'; d.meta = meta;
    await guard(api.updateDrawing(d.id, { status: 'obsolete', meta }));
  }
  const have = (k: string) => [...S.drawings.values()].some((d) => d.ticker === t && d.kind === k && isExpertRow(d) && (d.status === 'active' || d.status === 'approved'));
  const meta = { rule_version: expertDoc?.rule_version || 'expert', expert: true, why: { reset_by_user: now } };
  const lw = ez.last_week ? new Date(ez.last_week + 'T00:00:00Z') : new Date();
  const ts = new Date(lw.getTime() + 7 * 86400000).toISOString().slice(0, 10), te = new Date(lw.getTime() + 7 * 21 * 86400000).toISOString().slice(0, 10);
  const note = `EXPERT ${meta.rule_version}: reset by Eyal`;
  if (!have('zone')) { const d = await guard(api.insertDrawing({ ticker: t, kind: 'zone', zone_top: ez.top, zone_bottom: ez.bottom, t_start: ez.pivot_week || ez.base_start || null, source: 'bot', status: 'active', note, meta })); if (d) S.drawings.set(d.id, d); }
  if (!have('long')) { const d = await guard(api.insertDrawing({ ticker: t, kind: 'long', entry: ez.trade.entry, stop: ez.trade.sl, target: ez.trade.tp, t_start: ts, t_end: te, source: 'bot', status: 'active', note, meta })); if (d) S.drawings.set(d.id, d); }
  toast('חזרה לרמות המומחים'); refreshLive();
}
const fbOpen = new Set<string>();
function updateCardValues(d: Drawing) {
  const c = $(`.card[data-id="${d.id}"]`); if (!c) return;
  const lv = $('.lv', c); if (lv) lv.textContent = levelsText(d);
  const r = $('.rr', c); if (r) r.textContent = rrText(d);
  const t = S.ticker && S.byT.get(S.ticker); const sz = $('#statusLine'); if (t && sz) sz.outerHTML = statusLineHtml(t);
}
/** Compact read-only status line (was only in the zone / Long cards): live status + reason, R:R and sizing. */
function statusLineHtml(r: Row): string {
  const l = liveOf(r), st = l?.status ?? r.status;
  return `<div id="statusLine" class="statusline small"><span class="badge ${st === 'PASS' ? 'b-pass' : 'b-obs'}">${esc(st || '—')}</span>${l?.why ? ` <bdi>${esc(l.why)}</bdi>` : ''}${sizingHtml(r)}</div>`;
}

let panelDirty = false;
function renderPanel() {
  const p = $('#panel'); if (!p || !S.ticker) return;
  if (p.contains(document.activeElement) && (document.activeElement as HTMLElement).matches('input,textarea')) { panelDirty = true; return; }
  panelDirty = false;
  const t = S.ticker, r = S.byT.get(t);
  const ds = shownDrawings(t);
  const note = latestLabel(t, 'note');
  const cmds = S.commands.filter((c) => c.ticker === t).slice(0, 8);
  p.innerHTML = `
    ${r?.data_dup_of ? `<section class="wait-box dupwarn"><div class="small">⚠ נתוני המחיר של המניה זהים ל-<bdi>${esc(r.data_dup_of)}</bdi>, ייתכן שהגרף והשרטוט מחושבים על נתונים שגויים. הבוט יבדוק.</div></section>` : ''}
    ${r ? liveBoxHtml(r) : ''}
    ${r && waitLong(r) ? `<section class="wait-box"><h3>הנר השבועי האחרון</h3><div class="small">${esc(waitLong(r))}</div></section>` : ''}
    <section class="drawsec" id="secDraw">
      ${r ? statusLineHtml(r) : ''}
      ${sourceLineHtml(t)}
      ${ds.map(cardHtml).join('') || '<div class="muted small">אין שרטוטים באפליקציה. "+ אזור" / "+ לונג" והקש על הגרף.</div>'}
      ${ds.length ? '<div class="muted small">עריכה: בחר שרטוט (הקשה עליו בגרף או בשורה) וגרור את הקווים.</div>' : ''}
    </section>
    ${researchHtml(S.research.get(t), S.ui.researchOpen !== false)}
    ${roiPanelHtml(S.roi.get(t), true)}
    ${confPanelHtml(t)}
    ${expertPanelHtml(t)}
    ${fibPanelHtml(r)}
    <section class="unfitsec" id="secUnfit">
      <h3>לא מתאימה לשיטה</h3>
      ${unfitHtml(t)}
    </section>
    <section id="secNote">
      <h3>הערה</h3>
      <textarea id="note" rows="2" placeholder="הערה חופשית">${esc(note?.value || '')}</textarea>
    </section>
    <section id="secCmd">
      <h3>פקודה לבוט <span class="muted small">(${esc(t)})</span></h3>
      <div class="cmd"><textarea id="cmd" rows="2" placeholder="למשל: תשרטט אזור חדש, תבדוק דוחות…"></textarea><button id="sendCmd" class="primary">שלח</button></div>
      <ul class="cmds">${cmds.map((c) => `<li><span class="badge ${c.status === 'done' ? 'b-pass' : c.status === 'error' ? 'b-obs' : 'b-review'}">${{ pending: 'ממתין', done: 'בוצע', error: 'שגיאה' }[c.status]}</span> ${esc(c.text)}${c.reply ? `<div class="reply">${esc(c.reply)}</div>` : ''}</li>`).join('')}</ul>
    </section>
    ${r ? `<section id="secData"><h3>נתוני סריקה</h3><div class="kv small" dir="ltr">
      status ${esc(liveOf(r)?.status ?? r.status)}${liveOf(r) && liveOf(r)!.status !== r.status ? ` (export ${esc(r.status)})` : ''} · R:R ${fmt(liveRR(r))} · zone dist ${fmt(r.tv_zone_dist_atr, 1)} ATR · wATR ${fmt(r.weekly_atr)}<br/>
      ${r.earnings_none ? '<span dir="rtl">אין דוחות</span>' : `earnings ${earnShort(r).replace(/^earn /, '') || '?'}`} ${r.tv_stale ? `· stale: ${esc(r.tv_stale)}` : ''}<br/>
      ${r.badges.includes('hammer') ? `${esc(r.last_week_reversal_kind)} E ${fmt(r.hammer_entry)} SL ${fmt(r.hammer_sl)} TP ${fmt(r.hammer_tp)} R:R ${fmt(r.hammer_rr)} calm ${r.hammer_calm_weeks ?? '?'}w` : ''}
      ${r.tradingview_url ? `<br/><a href="${esc(r.tradingview_url)}" target="_blank" rel="noopener">TradingView ↗</a>` : ''}</div></section>` : ''}
    <div class="spacer"></div>`;
  syncJumps();
  const rs = $('#research', p) as HTMLDetailsElement | null; if (rs) rs.ontoggle = () => { S.ui.researchOpen = rs.open; saveUi(); };
  const fa = $('#fibAuto', p); if (fa) fa.onclick = () => { if (S.ticker) saveFibManual(S.ticker, null); };
  const fdw = $('#fibDraw', p); if (fdw) fdw.onclick = () => { if (!S.ui.fib) { S.ui.fib = true; saveUi(); bindIndChips(); } startFibTool(); };

  p.querySelectorAll<HTMLElement>('.card[data-id]').forEach((c) => {
    const id = c.dataset.id!;
    $('.selbtn', c)?.addEventListener('click', () => { S.selected = S.selected === id ? null : id; syncChart(); renderPanel(); });
    $('.fbtog', c)?.addEventListener('click', () => { fbOpen.has(id) ? fbOpen.delete(id) : fbOpen.add(id); const w = $('.fbwrap', c); if (w) w.hidden = !fbOpen.has(id); });
    c.querySelectorAll<HTMLButtonElement>('.fbb').forEach((b) => (b.onclick = () => {
      const d = S.drawings.get(id); if (!d) return;
      const note = (c.querySelector('.fbnote') as HTMLTextAreaElement | null)?.value.trim() || '';
      sendFeedback(d, b.dataset.fb as FeedbackCategory, note);
    }));
    c.querySelectorAll<HTMLButtonElement>('.act').forEach((b) => (b.onclick = async () => {
      const a = b.dataset.act!;
      if (a === 'delete') {
        if (!confirm('למחוק את השרטוט?')) return;
        S.drawings.delete(id); if (S.selected === id) S.selected = null; renderHeader(); syncChart(); renderPanel();
        await guard(api.deleteDrawing(id), 'נמחק');
      } else {
        const status = a === 'approve' ? 'approved' : a === 'reject' ? 'rejected' : 'review';
        const d = S.drawings.get(id); if (d) d.status = status; renderHeader(); syncChart(); renderPanel();
        await guard(api.updateDrawing(id, { status }), status === 'approved' ? 'אושר' : status === 'rejected' ? 'נדחה' : 'הוחזר');
      }
    }));
  });
  const rb = $('#resetExpert', p) as HTMLButtonElement | null; if (rb) rb.onclick = () => resetToExpert(t);
  bindUnfit($('.unfitsec', p)!, t);
  const noteEl = $('#note') as HTMLTextAreaElement;
  noteEl.addEventListener('change', async () => {
    const l: Label = { ticker: t, label: 'note', value: noteEl.value, note: null, asof: today(), created_at: new Date().toISOString() };
    S.labels = S.labels.filter((x) => !(x.ticker === t && x.label === 'note' && x.asof === l.asof)); S.labels.push(l);
    await guard(api.upsertLabel(l), 'ההערה נשמרה');
  });
  noteEl.addEventListener('blur', () => setTimeout(() => { if (panelDirty) renderPanel(); }, 0));
  $('#sendCmd')!.onclick = async () => {
    const el = $('#cmd') as HTMLTextAreaElement; const txt = el.value.trim(); if (!txt) return;
    const c = await guard(api.addCommand(t, txt), 'נשלח לבוט');
    if (c) { el.value = ''; if (!S.commands.some((x) => x.id === c.id)) S.commands.unshift(c); el.blur(); renderPanel(); }
  };
}

// ---------------- message to the bot from any page (Eyal 2026-10-27: "can't send a message to the bot" on mobile) ----------------
// Floating 💬 button on every page. On a stock page it jumps to that stock's 'פקודה לבוט' box; elsewhere it opens a sheet
// for a general message (commands row with ticker = null, same table / trigger as the per-stock box).
const botFab = document.createElement('button');
botFab.id = 'botFab'; botFab.className = 'fab primary'; botFab.setAttribute('aria-label', 'הודעה לבוט'); botFab.textContent = '💬'; botFab.hidden = true;
const botSheet = document.createElement('div');
botSheet.id = 'botSheet'; botSheet.className = 'sheet'; botSheet.hidden = true;
document.body.append(botFab, botSheet);
function syncBotFab() {
  const ok = !!S.email && S.email.toLowerCase() === OWNER_EMAIL && S.loaded;
  const onLives = location.hash.startsWith('#/lives');
  botFab.hidden = !ok || onLives; if (!ok || onLives || location.hash.startsWith('#/t/')) botSheet.hidden = true;
}
function botListHtml() {
  const cs = S.commands.filter((c) => !c.ticker).slice(0, 8);
  return cs.map((c) => `<li><span class="badge ${c.status === 'done' ? 'b-pass' : c.status === 'error' ? 'b-obs' : 'b-review'}">${{ pending: 'ממתין', done: 'בוצע', error: 'שגיאה' }[c.status]}</span> ${esc(c.text)}${c.reply ? `<div class="reply">${esc(c.reply)}</div>` : ''}</li>`).join('')
    || '<li class="muted small">אין עדיין הודעות כלליות. הודעה על מניה מסוימת: מעמוד המניה.</li>';
}
function openBotSheet() {
  botSheet.innerHTML = `<div class="sh-head"><b>הודעה לבוט</b><button id="botClose" class="ghost small" aria-label="סגור">✕</button></div>
    <div class="cmd"><textarea id="gcmd" rows="3" placeholder="למשל: תעדכן את הכללים, תבדוק את כל המניות שבמעקב…"></textarea><button id="gsend" class="primary">שלח</button></div>
    <ul class="cmds" id="gcmds">${botListHtml()}</ul>`;
  botSheet.hidden = false;
  $('#botClose', botSheet)!.onclick = () => { botSheet.hidden = true; };
  $('#gsend', botSheet)!.onclick = async () => {
    const el = $('#gcmd', botSheet) as HTMLTextAreaElement; const txt = el.value.trim(); if (!txt) return;
    const c = await guard(api.addCommand(null, txt), 'נשלח לבוט');
    if (c) { el.value = ''; if (!S.commands.some((x) => x.id === c.id)) S.commands.unshift(c); $('#gcmds', botSheet)!.innerHTML = botListHtml(); }
  };
}
botFab.onclick = () => {
  if (cv && S.ticker && document.getElementById('secCmd')) { jumpTo('secCmd'); return; }
  if (botSheet.hidden) openBotSheet(); else botSheet.hidden = true;
};

// ---------------- realtime ----------------
function onChange(table: Table, ev: string, row: any, old: any) {
  if (table === 'positions') { loadPositions(); return; }
  if (table === 'drawings') {
    if (ev === 'DELETE' || row?.status === 'deleted') S.drawings.delete(old?.id ?? row?.id); else if (row) S.drawings.set(row.id, row);
  } else if (table === 'labels') {
    if (ev === 'DELETE') S.labels = S.labels.filter((l) => !(l.ticker === old?.ticker && l.label === old?.label && l.asof === old?.asof));
    else if (row) { S.labels = S.labels.filter((l) => !(l.ticker === row.ticker && l.label === row.label && l.asof === row.asof)); S.labels.push(row); }
  } else if (table === 'watchlist') {
    if (ev === 'DELETE') S.watch.delete(old?.ticker); else if (row) S.watch.set(row.ticker, row);
  } else if (table === 'commands') {
    if (ev === 'DELETE') S.commands = S.commands.filter((c) => c.id !== old?.id);
    else if (row) { const i = S.commands.findIndex((c) => c.id === row.id); if (i >= 0) S.commands[i] = row; else S.commands.unshift(row); }
  }
  if (table === 'commands' && !botSheet.hidden) { const g = $('#gcmds', botSheet); if (g) g.innerHTML = botListHtml(); }
  if (table === 'stock_lists') { onListChange(ev, row, old); return; }
  if (cv && S.ticker) { renderHeader(); syncChart(); if (table === 'labels') applyIndicators(); renderPanel(); }
  if ($('.list')) updateListBody();
}

// ---------------- boot ----------------
async function loadAll() {
  if (api.demo && !(window as any).__seeded) { (window as any).__seeded = true; (api as any).seedTv(await loadTv()); }
  const [idx, ds, ls, cs, ws] = await Promise.all([
    loadIndex(), api.loadDrawings(), api.loadLabels(), api.loadCommands(), api.loadWatch(),
  ]);
  S.rows = idx.rows; S.byT = new Map(idx.rows.map((r) => [r.ticker, r])); S.reportDate = idx.report_date;
  S.watch = new Map(ws.map((w) => [w.ticker, w])); S.drawings = new Map(ds.map((d) => [d.id, d])); S.labels = ls; S.commands = cs;
  S.loaded = true;
  await loadLists();
  loadPositions();
  await Promise.all([loadResearch(), loadRoi(), loadExpertZones()]);
}
// ---------------- expert zone (Eyal 2026-11-01): separate overlay for the starred stocks, never a drawing / PASS input ----------------
let expertDoc: ExpertDoc | null = null;
// real-time Telegram price alerts status (Eyal 2026-11-02): public.alert_runs, refreshed every 5 minutes
let alertStat: AlertStatus | null = null;
function alertStatHtml(): string {
  const a = alertStat; if (!a || !a.last_run) return '<span id="alertStat" hidden></span>';
  const at = new Date(a.last_run), ago = Math.round((Date.now() - at.getTime()) / 60000);
  const t = at.toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
  const live = a.mode === 'live', err = !!a.error;
  const label = err ? '⚠️ התראות: שגיאה' : live ? '🔔 התראות פעילות' : a.mode?.includes('/start') ? '🔕 התראות: ממתין ל-/start בטלגרם' : '🔕 התראות: מצב בדיקה';
  const title = `התראות מחיר לטלגרם (מניות במועדפים) · בדיקה אחרונה ${t} (שעון ישראל, לפני ${ago} דק׳) · ${a.note || ''} · שוק: ${a.market || ''}${err ? ' · ' + a.error : ''}`;
  return `<span id="alertStat" class="alstat small ${live && !err ? 'on' : err ? 'err' : 'dry'}" data-mode="${esc(a.mode || '')}" title="${esc(title)}">${label}</span>`;
}
async function loadAlertStat() {
  try { alertStat = await api.loadAlertStatus(); } catch { alertStat = null; }
  const el = document.getElementById('alertStat'); if (el) el.outerHTML = alertStatHtml();
}
setInterval(() => { if (document.visibilityState === 'visible') loadAlertStat(); }, 5 * 60000);
let expertWatch: ExpertWatchDoc | null = null;
let watchBy = new Map<string, ExpertWatchItem>();
const watchOf = (t: string) => watchBy.get(t) || null;
async function loadExpertWatchList() {
  expertWatch = await loadExpertWatch();
  watchBy = new Map((expertWatch?.items || []).map((x) => [x.t, x]));
  if ($('.list')) updateListBody();
}
const EW_READY = 'מוכנה';
function watchLineHtml(t: string): string {
  const w = watchOf(t); if (!w) return '';
  return `<div class="r6 small ewl ${w.tier === EW_READY ? 'ready' : 'wait'}" data-ew="${w.tier === EW_READY ? 'ready' : 'wait'}"><b>מעקב מומחים #${w.rank} · ${esc(w.tier)}</b>: ${esc(w.reason_he)}</div>`;
}
function watchHeadHtml(): string {
  const c = expertWatch?.criteria || {};
  const n = expertWatch?.items.length ?? 0, nr = expertWatch?.items.filter((x) => x.tier === EW_READY).length ?? 0;
  return `<li class="ewhead small" id="ewHead"><b>רשימת מעקב מומחים</b> · ${n} מניות (${nr} מוכנות, ${n - nr} ממתינות לאישור) · מחושבת כל לילה${expertWatch?.asof ? ` (<bdi dir="ltr">${esc(expertWatch.asof)}</bdi>)` : ''}
    <div class="muted">תנאים: אזור מומחים תקף (רמת התנגדות שנפרצה, ממוצע 30 שבועות לא יורד); המחיר בתוך האזור או עד ${c.max_dist_atr ?? 1} ATR שבועי מעליו; R:R מומחים ≥ ${c.min_rr ?? 2}; אין דוחות ב-${c.earn_days ?? 14} הימים הקרובים והשבוע האחרון לא שבוע דוחות; סיכון למניה ≤ $${c.max_risk_usd ?? 55} וסיכון ≤ ${c.max_risk_pct ?? 10}%.
    <b>מוכנה</b> = סגירה שבועית מעל האזור אחרי נגיעה בו, או פטיש / נר היפוך שבועי על האזור ב-${c.ready_weeks ?? 2} השבועות האחרונים. <b>ממתינה לאישור</b> = קרובה לאזור בלי סימן כזה (נר היפוך יומי לבד מעלה בדירוג), או שהיה נר אדום עם מחזור גבוה בשבוע האחרון שנסגר מתחת לאזור. דירוג: מוכנות, ציון, R:R, מרחק. מידע בלבד, לא PASS ולא פקודה.</div></li>`;
}
// ---------------- confirmation candlestick patterns on the level (Eyal 2026-11-16): evidence / entry signal, never PASS ----------------
let confDoc: ConfDoc | null = null;
async function loadConfirmDoc() {
  confDoc = await loadConfirm();
  if (!confDoc) return;
  if ($('.list')) updateListBody();
  if (cv && S.ticker) { applyExpert(); renderPanel(); }
}
/** the zones the patterns are checked on: the zone that counts now (his drawing / the expert drawing) AND the expert
 *  zone (a pattern on either counts; usually they are the same) */
function confZonesOf(t: string, r?: Row): { top: number; bottom: number; src: 'live' | 'expert' }[] {
  const out: { top: number; bottom: number; src: 'live' | 'expert' }[] = [];
  const z = liveZoneOf(t, r); if (z) out.push({ ...z, src: 'live' });
  const e = expertOf(t);
  if (e?.ok && e.top != null && e.bottom != null && !(z && Math.abs(z.top - e.top) < 1e-6 && Math.abs(z.bottom - e.bottom) < 1e-6)) out.push({ top: e.top, bottom: e.bottom, src: 'expert' });
  return out;
}
function confOf(t: string, r?: Row): ConfLevel | null {
  const c = confDoc?.tickers?.[t]; if (!c) return null;
  const zs = confZonesOf(t, r); if (!zs.length) return null;
  const px = S.quotes?.get(t)?.price ?? numOrNull(r?.current_price);
  const res: ConfLevel = { w: [], d: [], entry: false };
  const seen = new Set<string>();
  for (const z of zs) {
    const l = confOnLevel(c, z, px, confDoc!.consts);
    for (const tf of ['w', 'd'] as const) for (const p of l[tf]) { const k = p.tf + p.p + p.e; if (!seen.has(k)) { seen.add(k); res[tf].push({ ...p, zsrc: z.src } as ConfHit); } }
  }
  res.w.sort((a, b) => a.k - b.k); res.d.sort((a, b) => a.k - b.k);
  res.entry = res.w.some((p) => p.entry) || res.d.some((p) => p.entry);
  return res.w.length || res.d.length ? res : null;
}
const confDateOf = (p: ConfHit) => (p.tf === 'W' ? `שבוע ${ddmm(p.e)}` : ddmm(p.e));
/** list card line: the strongest recent pattern (entry signal > weekly > daily) within the last 2 weeks */
function confLineHtml(r: Row): string {
  const l = confOf(r.ticker, r); if (!l) return '';
  const rec = confWithin(l, 2); if (!rec.length) return '';
  const best = rec.find((p) => p.entry) || rec.find((p) => p.tf === 'W') || rec[0];
  const more = rec.length - 1;
  return `<div class="rc small conf ${best.entry ? 'entry' : ''}" data-conf="${rec.map((p) => p.tf + ':' + p.p + ':' + p.e).join(',')}">${best.entry ? `<b>✅ אות כניסה (${best.tf === 'W' ? 'שבועי' : 'יומי'})</b>` : `<b>תבנית אישור (${best.tf === 'W' ? 'שבועי' : 'יומי'})</b>`}: ${esc(CONF_HE[best.p])} · <bdi dir="ltr">${confDateOf(best)}</bdi>${more > 0 ? ` <span class="muted">(+${more})</span>` : ''}</div>`;
}
function confPanelHtml(t: string): string {
  if (!confDoc) return '';
  const r = S.byT.get(t), zs = confZonesOf(t, r), l = confOf(t, r);
  const cs = confDoc.consts || {};
  const all = l ? [...l.w, ...l.d] : [];
  const zl = (src: string) => (src === 'live' ? 'האזור הנוכחי' : 'אזור המומחים');
  const items = all.map((p) => `<li data-cp="${p.tf}:${p.p}:${p.e}">${p.entry ? `<b class="ok">✅ אות כניסה (${p.tf === 'W' ? 'שבועי' : 'יומי'})</b> · ` : ''}<b>${esc(CONF_HE[p.p])}</b> · ${p.tf === 'W' ? 'שבועי' : 'יומי'} · <bdi dir="ltr">${p.s === p.e ? confDateOf(p) : `${ddmm(p.s)}–${ddmm(p.e)}`}</bdi> · שפל <bdi dir="ltr">${p.lo.toFixed(2)}</bdi>${zs.length > 1 ? ` · על ${zl(p.zsrc || 'live')}` : ''} <span class="muted small" dir="ltr">${esc(confDoc!.sources?.[p.p] || '')}</span></li>`).join('');
  return `<section class="confbox" id="secConfirm"><h3>תבניות אישור על הרמה ${l?.entry ? '<span class="badge b-pass">אות כניסה</span>' : ''}</h3>
    ${zs.length ? `<div class="small muted">נבדק על ${zs.map((z) => `${zl(z.src)} <bdi dir="ltr">${z.bottom.toFixed(2)}–${z.top.toFixed(2)}</bdi>`).join(' ועל ')} · נרות שבועיים (${cs.keep_weeks ?? 8} שבועות אחרונים) ויומיים (${cs.keep_days ?? 20} ימי מסחר)</div>` : '<div class="small muted">אין אזור לבדיקה</div>'}
    ${items ? `<ul class="conflist small">${items}</ul>` : `<div class="small">${zs.length ? 'אין תבנית אישור על האזור' : ''}</div>`}
    <div class="muted small">תבניות היפוך שוריות סטנדרטיות (TA-Lib / Nison): בליעה שורית, כוכב בוקר (ודוג'י), קו חודר, שלושה מבפנים למעלה, פטיש + נר אישור (נר ירוק שנסגר מעל השיא של הפטיש), תחתית פינצטה (הנר הירוק עם גוף אמיתי שנסגר מעל אמצע הנר האדום). נספרות רק אחרי מגמת ירידה אל התבנית (באותו טווח זמן: הסגירה של הנר שלפניה מתחת לממוצע נע ${cs.trend_sma ?? 10} נרות שיורד ביחס ל-${cs.trend_slope_bars ?? 3} נרות קודם, והשפל שלה הנמוך ב-${cs.low_lookback ?? 10} הנרות שלפניה; דשדוש צדדי לא נחשב) וכשהשפל נוגע באזור עצמו (סטייה של עד ${cs.zone_tol_atr ?? 0.1} ATR או ${(100 * (cs.zone_tol_pct ?? 0.01)).toFixed(0)}%, הקטן מביניהם). <b>אות כניסה</b> = תבנית שבועית שהסתיימה ב-${cs.entry_weeks ?? 2} השבועות האחרונים, או תבנית יומית אחרי ירידה יומית שהשפל שלה על האזור השבועי (הסטייה לפי ATR יומי) והסתיימה ב-${cs.entry_days ?? 5} ימי המסחר האחרונים; בשני המקרים המחיר לא נסגר מאז מתחת לשפל התבנית. תבנית יומית ישנה יותר = אישור בלבד. ראיה חיובית בלבד: לא משנה PASS, נר אדום עם מחזור גבוה או שבוע דוחות.</div></section>`;
}
function applyConfirm() {
  if (!cv) return;
  const l = S.ticker ? confOf(S.ticker, S.byT.get(S.ticker)) : null;
  cv.setConfirm(l ? [...l.w, ...l.d].map((p) => ({ tf: p.tf, s: p.s, e: p.e, lo: p.lo, hi: p.hi, label: p.p, entry: p.entry })) : []);
}
async function loadExpertZones() {
  loadExpertWatchList();
  loadConfirmDoc();
  loadAlertStat();
  expertDoc = await loadExpert();
  if (!expertDoc) return;
  if ($('.list')) updateListBody();
  if (cv && S.ticker) { applyExpert(); renderPanel(); }
}
const expertOf = (t: string | null): ExpertZone | null => (t && expertDoc?.tickers?.[t]) || null;
const expertScoreOf = (t: string): number | null => { const e = expertOf(t); return e?.ok && e.score != null ? e.score : null; };
/** Distance of the price from the expert zone in weekly ATRs (Eyal 2026-11-01), same convention as zoneDistOf:
 *  0 inside, (price - top)/A above, (bottom - price)/A below. Price = live quote when there is one, else the latest close. */
function expertDistOf(t: string): ZoneDist | null {
  const e = expertOf(t); if (!e?.ok || e.top == null || e.bottom == null) return null;
  const r = S.byT.get(t);
  const px = S.quotes?.get(t)?.price ?? numOrNull(r?.current_price) ?? numOrNull(e.price);
  const a = numOrNull(e.atr_w) ?? numOrNull(r?.weekly_atr);
  if (px == null || !a || a <= 0) return null;
  const side = px > e.top ? 'above' : px < e.bottom ? 'below' : 'inside';
  return { atr: side === 'inside' ? 0 : side === 'above' ? (px - e.top) / a : (e.bottom - px) / a, side };
}
const expertDistText = (z: ZoneDist) => z.side === 'inside' ? '0 ATR (בתוך האזור)' : `<bdi dir="ltr">${z.side === 'above' ? '+' : '−'}${z.atr.toFixed(2)} ATR</bdi> (${z.side === 'above' ? 'מעל לאזור' : 'מתחת לאזור'})`;
function applyExpert() {
  if (!cv) return;
  const e = expertOf(S.ticker);
  cv.setExpert(S.ui.expert !== false && e?.ok && e.top != null && e.bottom != null && e.base_start
    ? { top: e.top, bottom: e.bottom, start: e.base_start, score: e.score ?? null,
        trade: e.trade && !(() => { const l = countedOf(S.ticker!, 'long'); return !!l && isExpertRow(l); })() ? { entry: e.trade.entry, sl: e.trade.sl, tp: e.trade.tp, rr: e.trade.rr } : null,
        hammers: (e.hammers || []).map((h) => ({ w: h.w, s: h.s })),
        // the expert pair is now the real drawing -> no second dashed copy of it (Eyal 2026-11-02 23:13)
        noBox: (() => { const z = countedOf(S.ticker!, 'zone'); return !!z && isExpertRow(z); })() } : null);
  applyConfirm();
}
function expertBadgeHtml(t: string): string {
  const e = expertOf(t); if (!e?.ok) return '';   // badge only where there is an expert zone
  const warn = e.ok && e.warnings?.length ? ` ⚠` : '';
  const d = expertDistOf(t);
  const ds = d ? (d.side === 'inside' ? ' · בתוך' : ` · <bdi dir="ltr">${d.side === 'above' ? '+' : '−'}${d.atr.toFixed(1)}</bdi>`) : '';
  return e.ok ? `<span class="badge b-expert" data-edist="${d ? (d.side === 'below' ? -d.atr : d.atr).toFixed(4) : ''}" title="אזור מומחים ${e.bottom}–${e.top}, ציון ${e.score}/100, מרחק ${d ? (d.side === 'below' ? '−' : '+') + d.atr.toFixed(2) + ' ATR' : '—'} (מידע בלבד)${warn ? ' · ' + e.warnings!.map((w) => w.he).join(', ') : ''}">מומחים ${e.score}${ds}${warn}</span>`
    : '<span class="badge b-expert off" title="אין רמת מומחים">מומחים —</span>';
}
const EXPERT_REASON_HE: [RegExp, string][] = [
  [/two consecutive/, 'הרמה נשברה (שתי סגירות שבועיות רצופות מתחת לאזור)'], [/^broken/, 'הרמה נשברה (סגירה שבועית יותר מ-3% מתחת לאזור)'], [/^never moved away/, 'המחיר לא התרחק מהרמה אחרי הפריצה (פחות מ-2 ATR)'], [/^too soon/, 'פחות מ-4 שבועות מאז הפריצה: עוד אין Retest'],
  [/^no pullback/, 'עדיין אין פולבק (המחיר בטווח 1 ATR מהשיא שאחרי הפריצה)'], [/ATR above/, 'המחיר רחוק מעל גג הבסיס (יותר מ-2 ATR)'],
  [/^no breakout/, 'אין פריצה מעל בסיס של 26 שבועות ב-3 השנים האחרונות'], [/^30-week MA falling/, 'ממוצע 30 שבועות יורד: שלב 3/4, לא Retest (Weinstein)'], [/^short history|^no candles/, 'אין מספיק היסטוריה'],
];
function tradeHtml(e: ExpertZone): string {
  const tr = e.trade; if (!tr) return '';
  const src = expertDoc?.sources || {};
  const notes = { 'widened to 1 weekly ATR': 'הורחב ל-ATR שבועי אחד (Bulkowski: סטופ צמוד נפגע, מנורמל לתנודתיות)', 'risk > 8% (IBD max 7-8%)': 'סיכון מעל 8% (IBD: עד 7-8%)' } as Record<string, string>;
  return `<div class="exptrade small">
    <div class="extt"><b>עסקת מומחים</b> <span class="badge b-expert">R:R <bdi dir="ltr">${tr.rr != null ? tr.rr.toFixed(2) : '—'}</bdi></span>${tr.confirmed ? ' <span class="muted">(השבוע האחרון נסגר מעל גג האזור)</span>' : ''}</div>
    <div class="exrow"><span>כניסה</span><b dir="ltr">${tr.entry.toFixed(2)}</b><span class="muted">גג האזור: קונים אחרי סגירה שבועית חזרה מעליו</span></div>
    <div class="exrow"><span>SL</span><b dir="ltr">${tr.sl.toFixed(2)}</b><span class="muted">מתחת לשפל ה-Retest (<bdi dir="ltr">${tr.retest_low.toFixed(2)}</bdi>) ולתחתית האזור, <bdi dir="ltr">${tr.risk_pct}%</bdi>${tr.notes.length ? ' · ' + tr.notes.map((n) => esc(notes[n] || n)).join(' · ') : ''}</span></div>
    <div class="exrow"><span>TP</span><b dir="ltr">${tr.tp.toFixed(2)}</b><span class="muted">השיא שאחרי הפריצה (ההתנגדות הבאה) · מהלך מדוד <bdi dir="ltr">${tr.tp_mm.toFixed(2)}</bdi></span></div>
    <div class="muted exsrc" dir="ltr">${['trade_entry', 'trade_sl', 'trade_tp'].map((k) => esc(src[k] || '')).filter(Boolean).join('<br/>')}</div>
    <div class="muted">מוצג על הגרף כקופסה סגולה מקווקוות "מומחים". לא לונג, לא נכנס ל-PASS, ל-R:R, לסינון או לגודל הפוזיציה.</div></div>`;
}
function expertPanelHtml(t: string): string {
  const e = expertOf(t); if (!e) return '';
  const head = `<h3>אזור מומחים <span class="badge b-expert">${e.ok ? `ציון ${e.score}/100` : 'אין רמה'}</span></h3>`;
  const foot = `<div class="muted small">שכבה נפרדת לקריאה בלבד: לא משנה את האזור הנוכחי ולא נכנסת ל-PASS, ל-R:R, לגודל הפוזיציה או לסינון. ${expertDoc?.rule_version ? `<bdi dir="ltr">${esc(expertDoc.rule_version)}</bdi>` : ''}</div>`;
  if (!e.ok) {
    const he = e.reason_he || EXPERT_REASON_HE.find(([re]) => re.test(e.reason || ''))?.[1] || '';
    return `<section class="expertbox" id="secExpert">${head}<div class="small">אין רמת מומחים: ${esc(he)}</div><div class="muted small" dir="ltr">${esc(e.reason || '')}</div>${foot}</section>`;
  }
  const z = liveZoneOf(t, S.byT.get(t));
  const ov = z ? Math.min(e.top!, z.top) >= Math.max(e.bottom!, z.bottom) : null;
  const rows = (e.factors || []).map((f) => `<tr><td>${esc(f.he)}</td><td dir="ltr" class="num">${+f.pts.toFixed(1)}/${f.max}</td><td dir="ltr" class="val">${esc(f.val)}</td><td class="src" dir="ltr">${esc(f.src)}</td></tr>`).join('');
  return `<section class="expertbox" id="secExpert">${head}
    <div class="small">אזור <bdi dir="ltr">${e.bottom!.toFixed(2)}–${e.top!.toFixed(2)}</bdi> · גג הבסיס שנפרץ בשבוע <bdi dir="ltr">${esc(e.breakout_week || '')}</bdi> (סגירה <bdi dir="ltr">${e.breakout_close}</bdi>) · מחיר <bdi dir="ltr">${e.price}</bdi></div>
    ${(() => { const d = expertDistOf(t); return d ? `<div class="small" data-expdist="${(d.side === 'below' ? -d.atr : d.atr).toFixed(4)}">מרחק מאזור המומחים: <b>${expertDistText(d)}</b></div>` : ''; })()}
    ${(() => { const hs = (e.hammers || []).filter((h) => h.k <= 12); return `<div class="small exham" data-ham="${hs.map((h) => h.w + ':' + h.s).join(',')}">פטישים על האזור ב-12 השבועות האחרונים: ${hs.length ? hs.map((h) => `<bdi dir="ltr">${ddmm(h.w)} ${h.s}</bdi>`).join(', ') + ' <span class="muted">(H = פטיש קלאסי, h = כמעט פטיש)</span>' : 'אין'}</div>`; })()}
    ${e.fallback ? `<div class="small">גג הבסיס <bdi dir="ltr">${e.fallback.from_top.toFixed(2)}</bdi> לא עמד בכלל ההתרחקות (2 ATR), לכן האזור הוא ההתנגדות הנמוכה יותר שנפרצה (שיא <bdi dir="ltr">${esc(e.pivot_week || '')}</bdi>)</div>` : ''}
    ${e.kind === 'nearest' ? `<div class="small exnote" data-exkind="nearest">רמת התמיכה הקרובה שלא נשברה (התנגדות שנפרצה והפכה לתמיכה), כי אין רמה שעומדת בכל כללי הריטסט${(e.soft || []).length ? `: <span class="muted" dir="ltr">${esc((e.soft || []).join('; '))}</span>` : ''}</div>` : ''}
    ${e.his_broken ? `<div class="small exnote" data-hisbroken="${esc(e.his_broken.week)}">השרטוט שלך נשבר: סגירה שבועית <bdi dir="ltr">${e.his_broken.close}</bdi> מתחת ל-${e.his_broken.kind === 'sl' ? 'SL' : 'אזור'} <bdi dir="ltr">${e.his_broken.level}</bdi> (שבוע <bdi dir="ltr">${esc(e.his_broken.week)}</bdi>). הוא נשאר בגרף באפור מקווקו ("שלך · נשבר"), והעסקה המתוכננת היא ברמה הבאה למטה.</div>` : ''}
    ${(e.warnings || []).map((w) => `<div class="small expwarn">⚠ ${esc(w.he)}</div>`).join('')}
    ${z ? `<div class="small">האזור הנוכחי <bdi dir="ltr">${z.bottom.toFixed(2)}–${z.top.toFixed(2)}</bdi>: ${ov ? '<b class="ok">חופף</b>' : '<b class="warn">לא חופף</b>'}</div>` : ''}
    ${tradeHtml(e)}
    <div class="exptbl"><table class="small"><thead><tr><th>גורם</th><th>נק׳</th><th>נמדד</th><th>מקור</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="muted small">הכלל: גג הבסיס (השיא הגבוה) שהמחיר נסגר מעליו בשבועי, מהזנב ועד הגוף הגבוה, רוחב 0.25–0.5 ATR; תקף אם המחיר התרחק ≥2 ATR (ולפחות 4 שבועות) וחזר אליו מלמעלה (עד 2 ATR מעליו). אם המחיר לא התרחק 2 ATR מגג הבסיס, נבדקת התנגדות נמוכה יותר באותו בסיס שאותה פריצה חצתה (שיא סווינג שבועי, יותר מ-0.5 ATR מתחת לגג), עם אותם כללים. נשבר בסגירה שבועית יותר מ-3% מתחת לאזור או בשתי סגירות שבועיות רצופות מתחתיו; סגירה בודדת מתחת = אזהרה ו-10 נקודות פחות. רק רמת התנגדות שנפרצה נחשבת; אם אין כזו, אין רמת מומחים.</div>
    ${foot}</section>`;
}
/** overviews: any ticker with a ticker_research row (PASS overviews + starred research); failure = no section */
async function loadResearch() {
  try { S.research = new Map((await api.loadResearch()).map((x) => [x.ticker, x])); } catch { return; }
  if (cv && S.ticker) renderPanel();
}
async function loadRoi() {
  try { S.roi = new Map((await api.loadRoi()).map((x) => [x.ticker, x])); } catch { return; }
  if ($('.list')) updateListBody();
  if (cv && S.ticker) renderPanel();
}

// ---------------- open positions bar (Eyal 2026-10-24): always on top of every page ----------------
const PB_LS = 'srs_posbar_collapsed';
const posbar = document.getElementById('posbar')!;
const sgn = (x: number, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d);
const usdS = (x: number) => (x >= 0 ? '+' : '−') + '$' + Math.abs(x).toFixed(2);
const ud = (x: number | null) => (x == null ? '' : x >= 0 ? 'up' : 'dn');
let quoteBusy = false;
async function loadPositions() {
  try { S.positions = await api.loadPositions(); } catch { S.positions = []; }
  renderPosBar();
  await refreshQuotes();
}
async function refreshQuotes() {
  if (!S.positions.length || quoteBusy) return;
  quoteBusy = true; posbar.classList.add('busy');
  try { S.quotes = await fetchQuotes(S.positions); } finally { quoteBusy = false; posbar.classList.remove('busy'); }
  renderPosBar();
}
function renderPosBar() {
  const show = !!S.email && S.email.toLowerCase() === OWNER_EMAIL && S.loaded && S.positions.length > 0;
  posbar.hidden = !show;
  document.body.classList.toggle('has-pb', show);
  if (!show) { document.documentElement.style.setProperty('--pb', '0px'); return; }
  const collapsed = localStorage.getItem(PB_LS) === '1';
  const cs = S.positions.map((p) => calcPosition(p, S.quotes.get(p.ticker)?.price ?? null));
  const tot = totals(cs);
  const labels = [...new Set(S.positions.map((p) => quoteLabel(S.quotes.get(p.ticker))))];
  const rows = S.positions.map((p, i) => {
    const c = cs[i], q = S.quotes.get(p.ticker), lab = quoteLabel(q);
    return `<a class="pb-row" href="#/t/${encodeURIComponent(p.ticker)}" data-t="${esc(p.ticker)}" title="${esc(lab)}">
      <b class="pb-tk" dir="ltr">${esc(p.ticker)}</b>
      <span class="pb-q" dir="ltr">${fmt(p.qty, p.qty % 1 ? 2 : 0)} × ${fmt(p.entry_price)}</span>
      <span class="pb-px" dir="ltr" data-v="${c.price ?? ''}">${c.price == null ? '—' : fmt(c.price)}${q && q.src !== 'cnbc' ? `<small>${q.src === 'tv' ? ' מושהה' : ' סגירה'}</small>` : ''}${q?.ext ? `<small> ${q.ext.kind === 'PRE_MKT' ? 'pre' : 'AH'} ${fmt(q.ext.price)}</small>` : ''}</span>
      <span class="pb-pl ${ud(c.pl)}" dir="ltr" data-v="${c.pl ?? ''}">${c.pl == null ? '—' : `${usdS(c.pl)} (${sgn(c.plPct!)}%)`}</span>
      <span class="pb-r ${ud(c.r)}" dir="ltr" data-v="${c.r ?? ''}">${c.r == null ? '' : sgn(c.r) + 'R'}</span>
      <span class="pb-sl" dir="ltr" data-v="${c.toStopPct ?? ''}">${p.stop == null ? '' : `SL ${fmt(p.stop)}${c.toStopPct == null ? '' : ` (${sgn(c.toStopPct, 1)}%)`}`}</span>
      <span class="pb-tp" dir="ltr" data-v="${c.toTgtPct ?? ''}">${p.target == null ? '' : `TP ${fmt(p.target)}${c.toTgtPct == null ? '' : ` (${sgn(c.toTgtPct, 1)}%)`}`}</span>
    </a>`;
  }).join('');
  posbar.innerHTML = `<div class="pb-head">
      <button class="pb-tog ghost small" id="pbTog" aria-expanded="${!collapsed}">${collapsed ? '▸' : '▾'} פוזיציות (${S.positions.length})</button>
      <span class="pb-tot ${ud(tot.pl)}" dir="ltr" data-pl="${tot.pl ?? ''}">${tot.pl == null ? '—' : `${usdS(tot.pl)} (${sgn(tot.plPct!)}%)${tot.r != null ? ` · ${sgn(tot.r)}R` : ''}`}</span>
      <span class="pb-src muted">${esc(labels.join(' / '))}</span>
      <button class="ghost small pb-ref" id="pbRef" aria-label="רענן מחיר">↻</button>
    </div>
    <div class="pb-rows" ${collapsed ? 'hidden' : ''}>${rows}</div>`;
  $('#pbTog', posbar)!.onclick = () => { localStorage.setItem(PB_LS, collapsed ? '0' : '1'); renderPosBar(); };
  $('#pbRef', posbar)!.onclick = () => refreshQuotes();
  document.documentElement.style.setProperty('--pb', posbar.offsetHeight + 'px');
}
new ResizeObserver(() => { if (!posbar.hidden) document.documentElement.style.setProperty('--pb', posbar.offsetHeight + 'px'); }).observe(posbar);
setInterval(() => { if (document.visibilityState === 'visible') refreshQuotes(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshQuotes(); });

let subscribed = false;
let loading: Promise<void> | null = null;
async function onLogin(email: string | null) {
  S.email = email;
  if (email && email.toLowerCase() === OWNER_EMAIL && !S.loaded) {
    route();
    loading ??= loadAll().finally(() => { loading = null; });
    try { await loading; } catch (e: any) {
      // #/lives does not need the stock dump; keep the page if app data failed to load
      if (!location.hash.startsWith('#/lives')) {
        app.innerHTML = `<div class="center">שגיאה בטעינה: ${esc(e?.message || e)}</div>`;
        return;
      }
    }
    if (S.loaded && !subscribed) { api.subscribe(onChange); subscribed = true; }
  }
  if (!email) { S.loaded = false; destroyChart(); S.ticker = null; }
  route();
  renderPosBar();
}

api.onAuth((e) => { if (e !== S.email || (e && !S.loaded)) onLogin(e); });
api.session().then((s) => onLogin(s.email));

function offerReload(why: string) {
  if (document.getElementById('newBuild')) return;
  const b = document.createElement('button');
  b.id = 'newBuild'; b.className = 'newbuild primary'; b.textContent = 'יש גרסה חדשה · רענן';
  b.onclick = () => location.reload();
  document.body.appendChild(b);
  console.info('new build available', why);
}
if ('serviceWorker' in navigator && import.meta.env.PROD && !api.demo) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) offerReload('sw');
      });
    });
    const poke = () => { reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poke(); });
    setInterval(poke, 5 * 60 * 1000);
    return reg.update();
  }).catch(() => {});
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    swRefreshing = true;
    location.reload();
  });
}
// expose for tests / debugging
(window as any).__srs = { S, api, factsOf, setChip: (c: string) => { S.ui.f = {}; if (c !== "all") applyChip(S.ui.f, c); saveUi(); if ($(".list")) renderList(); }, refreshQuotes, renderPosBar, atr, botLongFromZone, loadDaily, liveOf, zoneDistOf, fibOfCur, fibManual, snapWick, applyIndicators, filtered, badgesOf, longLevels, sizeLong, maxRiskUsd, refreshLive, get cv() { return cv; }, get revc() { return revc; }, liveZoneOf, expertDistOf, get alertStat() { return alertStat; }, get expertWatch() { return expertWatch; }, get expertDoc() { return expertDoc; }, confOf, get confDoc() { return confDoc; } };

// ---------------- new build available (2026-10-24): an open tab / home-screen app picks up a new deploy ----------------
// index.html is cached up to 10 min by GitHub Pages and a tab can stay open for days: compare the bundle name in a fresh
// index.html with the running one (on focus and every 5 min) and offer a reload.
const myBundle = (document.querySelector('script[type="module"][src*="/assets/index-"]') as HTMLScriptElement | null)?.src.split('/').pop() || '';
async function checkNewBuild() {
  if (!myBundle || !import.meta.env.PROD) return;
  try {
    const html = await (await fetch(import.meta.env.BASE_URL + 'index.html?v=' + Date.now(), { cache: 'no-store' })).text();
    const m = html.match(/assets\/(index-[\w-]+\.js)/);
    if (m && m[1] !== myBundle) offerReload('index ' + m[1]);
  } catch { /* offline */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkNewBuild(); });
setInterval(checkNewBuild, 5 * 60 * 1000);
setTimeout(checkNewBuild, 4000);
