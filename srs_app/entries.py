"""Stef's entry filter (Eyal t457u, 2026-11-28): '#/entries' page = stocks that fit an entry by Stan Weinstein's
entry & risk rules as Eyal wrote them ("מפרט לוגי למסנן כניסות").

A SEPARATE evaluation on top of the daily stage engine (srs_app/stages.classify: daily bars, 150d SMA, Mansfield RS).
It never changes stages.json, the stages board filters, the Buy-Stop / Sell-Stop alerts or the retest PASS logic.
Output: app/data/entries.json + app/data/entries_daily/<T>.json (2 years of daily candles for the listed stocks).

Hooked into `python -m srs_app.stages` (build() -> write_entries) so the weekly Weinstein refresh and any rebuild keep
it current. Standalone recompute from the caches: `python -m srs_app.entries --offline [--publish]`.

Rules (defaults where Eyal gave a range are in ENTRY_RULES and printed on the page):
 1. Top-down: market regime = majority stage of SPY / QQQ / IWM. 4 (or 3) -> Long OFF, shorts only, EXCEPT a long is
    still allowed when the stock's SPDR sector is in stage 2 (above a rising 150d SMA) AND the sector's Mansfield RS
    vs SPY (^GSPC) is rising (sign is reported; rising is the hard condition). 2 (or 1) -> Long ON, Short OFF unless
    the stock's SPDR sector is in clear stage 4; in that case the existing sector rule is unchanged (above the 150d
    with the SMA rising (stage 2) or flat (late stage 1 / curling up)). Short: below a flat or falling 150d (stage 3 / 4).
 2. Stock: long price >= $10 and avg $vol >= $15M; short price >= $20 and >= $20M. Earnings <= 10 trading days -> no new
    order. Mansfield RS: long > 0 and rising, short < 0 and falling.
 3. Triggers: type 1 = stage-1 base breakout (flat / up 150d, base >= 50 sessions), type 2 = stage-2 continuation base
    (rising 150d, >= 20 sessions, <= 25% deep, 150d caught up <= 10% under the base, Buy-Stop <= 12% over the 150d),
    type 3 = stage-3 top breakdown (150d stopped rising), type 4 = stage-4 continuation base / failed pullback (falling
    150d; pullback to the 150d / broken support on shrinking volume). Order = line +/- 0.5%. Ready = within 5% of the
    trigger (hot <= 3%).
 4. Stop under the LOWER of (150d, last significant low of the base) - 0.75% (short: above the HIGHER of 150d / last
    lower high + 0.75%). Reject long SL > 12% (15% tech), short > 12% (warn > 10%), R:R < 2.5 to the next significant
    level, and > 4% past the line = 'Missed Entry - Wait for Pullback' (warn > 3%).
UI only + data: never places orders.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from srs_app import stages as S

REPO = S.REPO
OUT = REPO / "app" / "data" / "entries.json"
OUT_DAILY = REPO / "app" / "data" / "entries_daily"

ENTRY_RULES: Dict[str, Any] = {
    "long_min_price": 10.0, "long_min_dvol_m": 15.0,
    "short_min_price": 20.0, "short_min_dvol_m": 20.0,
    "earn_td": 10,
    "order_buf_pct": 0.5,            # Buy-Stop +0.5% over the highest wick of the line / Sell-Stop -0.5% under it
    "ready_pct": 5.0, "hot_pct": 3.0, "near_pct": 10.0,
    "t1_min_base_d": 50,             # type 1: a clear stage-1 base (>= ~10 weeks of sessions)
    "t1_vol_w_mult": 2.0, "t1_vol_w_avg": 50,   # breakout week volume >= 2x the 50-week average (or the daily surge)
    "t1_vol_d_mult": 2.0,
    "t2_min_base_d": 20,             # type 2: consolidation >= 4 weeks (20 sessions)
    "t2_vol_mult": 1.5,              # breakout volume >= 1.5x (ideal 2x)
    "t2_max_ext_pct": 12.0,          # Buy-Stop no more than 12% above the 150d
    "t2_max_depth_pct": 25.0,        # 'tight' consolidation: base depth <= 25% (judgement call, not in the spec)
    "t2_ma_gap_pct": 10.0,           # 150d 'caught up': at most 10% under the base low (and under the ceiling)
    "t3_min_base_d": 50,             # type 3: a broad stage-3 top (>= ~10 weeks of sessions)
    "t4_min_base_d": 20,             # type 4: intermediate base >= 4 weeks
    "t4_pb_days": 15, "t4_pb_touch_pct": 2.0,   # failed pullback: high within 2% of the 150d / broken support in 15 sessions
    "bo_max_days": 15,               # a breakout / breakdown of the last 16 sessions is still 'fresh'
    "pivot_d": 10,                   # 'significant' low / high = daily swing, 10 sessions each side
    "stop_margin_pct": 0.75,
    "long_max_stop_pct": 12.0, "long_max_stop_tech_pct": 15.0,
    "short_max_stop_pct": 12.0, "short_warn_stop_pct": 10.0,
    "min_rr": 2.5,
    "chase_pct": 4.0, "chase_warn_pct": 3.0,
    "near_max_fails": 3,
    "risk_usd": 55.0,
    "daily_sessions": 504,           # large chart: 2 years of daily candles
}
TECH_SEC = {"XLK", "XLC"}
TECH_IND = re.compile(r"semiconductor|software|computer|internet|electronic|communication equipment|information technology", re.I)
TYPE_HE = {1: "סוג 1 · פריצת בסיס שלב 1", 2: "סוג 2 · בסיס המשך בשלב 2", 3: "סוג 3 · שבירת פסגת שלב 3", 4: "סוג 4 · המשך שלב 4 / פולבק כושל"}


def _f(x, d=2):
    return S._f(x, d)


def _clean(df: pd.DataFrame) -> pd.DataFrame:
    d = df.copy()
    d.index = pd.to_datetime(d.index)
    if getattr(d.index, "tz", None) is not None:
        d.index = d.index.tz_localize(None)
    return d.dropna(subset=["Close"])


# ---------------------------------------------------------------- top-down
def regime(market: Dict[str, Any]) -> Dict[str, Any]:
    """Majority stage of SPY / QQQ / IWM (no majority -> SPY). 3/4 -> Long OFF, shorts only; 1/2 -> Long ON, Short OFF
    except in a stock whose sector is in clear stage 4."""
    st = {k: (market.get(k) or {}).get("stage") for k in S.MARKET}
    vals = [v for v in st.values() if v]
    maj = None
    for s in (1, 2, 3, 4):
        if sum(1 for v in vals if v == s) >= 2:
            maj = s
    if maj is None:
        maj = st.get("SPY")
    long_on = maj in (1, 2)
    short_on = maj in (3, 4)
    he = {4: "מדדי השוק בשלב 4 — לונג כבוי, אלא בסקטור בשלב 2 (מעל ממוצע 150 עולה) עם RS עולה; שורט מותר",
          3: "מדדי השוק בשלב 3 — לונג כבוי (פסגה), אלא בסקטור בשלב 2 עם RS עולה; שורט מותר",
          2: "מדדי השוק בשלב 2 — לונג פעיל, שורט כבוי (אלא בסקטור בשלב 4 מובהק)",
          1: "מדדי השוק בשלב 1 — לונג פעיל (מובילות), שורט כבוי (אלא בסקטור בשלב 4 מובהק)"}.get(maj, "שלב השוק לא ידוע")
    return {"indices": {k: {"stage": (market.get(k) or {}).get("stage"), "sub": (market.get(k) or {}).get("sub"),
                            "slope_cls": (market.get(k) or {}).get("slope_cls"), "close": (market.get(k) or {}).get("close"),
                            "ma150": (market.get(k) or {}).get("ma30")} for k in S.MARKET},
            "majority": maj, "long_on": long_on, "short_on": short_on, "he": he}


def sector_side(e: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not e:
        return {"long_ok": None, "long_he": "אין נתוני סקטור", "short_ok": None, "short_he": "אין נתוני סקטור",
                "clear4": False, "stage": None, "slope_cls": None, "above": None, "rs": None, "rs_up": None, "stage2": False}
    above = (e.get("close") or 0) > (e.get("ma30") or 0)
    sc, st = e.get("slope_cls"), e.get("stage")
    rs, rs_up = e.get("rs"), e.get("rs_up")
    # clear stage 2 per the engine: price above a rising 150d SMA and the official stage is 2 (Eyal 2026-11-30)
    stage2 = bool(st == 2 and sc == "up" and above)
    long_ok = bool(above and (sc == "up" and st == 2 or sc == "flat" and st in (1, 2)))
    short_ok = bool((not above) and sc in ("flat", "down") and st in (3, 4))
    clear4 = bool(st == 4 and sc == "down" and not above)
    pos = "מעל" if above else "מתחת"
    sl = {"up": "עולה", "flat": "שטוח", "down": "יורד"}.get(sc, sc or "?")
    base = f"שלב {st}, {pos} ל-150 יום, שיפוע {sl}"
    return {"long_ok": long_ok, "long_he": base + (" ✓" if long_ok else " — לונג דורש מעל ממוצע עולה (2) או שטוח/מתעגל (סוף 1)"),
            "short_ok": short_ok, "short_he": base + (" ✓" if short_ok else " — שורט דורש מתחת לממוצע שטוח/יורד (3/4)"),
            "clear4": clear4, "stage": st, "slope_cls": sc, "above": above, "rs": rs, "rs_up": rs_up, "stage2": stage2}


def long_mkt_gate(reg: Dict[str, Any], sec: Optional[Dict[str, Any]], etf: Optional[str] = None) -> Dict[str, Any]:
    """Long market gate (Eyal 2026-11-30): when the regime is 1/2, longs are on. When it is 3/4 (Long OFF), a long is
    still allowed only if the SPDR sector is in stage 2 (above a rising 150d) AND its Mansfield RS vs SPY is rising.
    The RS sign is reported; rising is the hard condition. Short side is unchanged."""
    maj = reg.get("majority")
    etf = etf or "?"
    if reg.get("long_on"):
        return {"ok": True, "except4": False, "he": f"שוק: {reg['he']}", "en": f"market stage {maj}, longs on"}
    sec = sec or {}
    st, rs, rs_up = sec.get("stage"), sec.get("rs"), sec.get("rs_up")
    stage2 = bool(sec.get("stage2"))
    rs_s = f"{rs:+.1f}" if isinstance(rs, (int, float)) else "—"
    rs_dir = "rising" if rs_up else ("falling" if rs_up is False else "unknown")
    rs_dir_he = "עולה" if rs_up else ("יורד" if rs_up is False else "לא ידוע")
    if stage2 and rs_up is True:
        return {"ok": True, "except4": True,
                "he": f"שוק בשלב {maj}, מותר: סקטור {etf} שלב 2, RS עולה ({rs_s})",
                "en": f"market stage {maj}, allowed: sector {etf} stage 2, RS rising ({rs_s})"}
    why_he, why_en = [], []
    if not stage2:
        why_he.append(f"סקטור {etf} שלב {st if st is not None else '?'} (נדרש שלב 2, מעל ממוצע 150 עולה)")
        why_en.append(f"sector {etf} stage {st if st is not None else '?'} (need stage 2, above a rising 150D)")
    if rs_up is not True:
        why_he.append(f"RS {rs_dir_he} ({rs_s})")
        why_en.append(f"sector RS {rs_dir} ({rs_s})")
    return {"ok": False, "except4": False,
            "he": f"שוק בשלב {maj} — לונג כבוי" + (": " + ", ".join(why_he) if why_he else ""),
            "en": f"market stage {maj}, blocked: " + ", ".join(why_en)}


# ---------------------------------------------------------------- anchors / levels
def last_low(l: np.ndarray, start: int, k: int) -> Optional[float]:
    """Last significant (swing) low of the base from index `start`; if a later bar undercut it, that lower low."""
    n = len(l)
    start = max(0, start)
    piv = [i for i in S.pivots(l, k, False) if i >= start]
    if piv:
        p = piv[-1]
        return float(min(l[p], l[p:].min()))
    return float(l[start:].min()) if start < n else None


def last_high(h: np.ndarray, start: int, k: int) -> Optional[float]:
    n = len(h)
    start = max(0, start)
    piv = [i for i in S.pivots(h, k, True) if i >= start]
    if piv:
        p = piv[-1]
        return float(max(h[p], h[p:].max()))
    return float(h[start:].max()) if start < n else None


def weekly_vol_ratio(d: pd.DataFrame, at: pd.Timestamp, avg_w: int) -> Optional[float]:
    w = d["Volume"].resample("W-FRI").sum()
    w = w[w.index >= at.normalize() - pd.Timedelta(days=400 * 7)]
    pos = w.index.searchsorted(at.normalize())
    if pos >= len(w):
        pos = len(w) - 1
    if pos < avg_w:
        return None
    avg = float(w.iloc[pos - avg_w:pos].mean())
    return float(w.iloc[pos]) / avg if avg > 0 else None


# ---------------------------------------------------------------- setups
def find_setups(d: pd.DataFrame, r: Dict[str, Any], R=ENTRY_RULES) -> List[Dict[str, Any]]:
    """Structural setups (types 1-4) from the daily bars + the stage engine's classification. No filters here."""
    c, h, l, v = (d[k].values.astype(float) for k in ("Close", "High", "Low", "Volume"))
    n = len(d)
    ma = d["Close"].rolling(150).mean().values
    ER = S._entry_R(S.RULES)
    stage, sc = r["stage"], r.get("slope_cls")
    out: List[Dict[str, Any]] = []
    R20 = dict(S.RULES, min_base_d=R["t2_min_base_d"], bo_max_days_ago=R["bo_max_days"])

    # ---- long
    bo = S.find_breakout(d, ma, R20) if stage in (1, 2) else None
    if bo:
        b = bo["idx"]
        sc_b, _, _ = S.sma_slope(ma, b - 1, ER)
        typ = 2 if sc_b == "up" else 1
        if typ == 1 and bo["base_days"] < R["t1_min_base_d"]:
            typ = None
        if typ:
            out.append({"side": "long", "type": typ, "variant": "breakout" if c[-1] > bo["level"] else "rearm",
                        "line": float(bo["level"]), "base_top": float(bo["level"]), "base_low": float(bo["base_low"]),
                        "base_days": int(bo["base_days"]), "base_start": int(b - bo["base_days"]), "bo_idx": b,
                        "bo_date": bo["week"], "vol_d": bo.get("vol_ratio"),
                        "vol_w": weekly_vol_ratio(d, d.index[b], R["t1_vol_w_avg"])})
    if not any(s["side"] == "long" for s in out):
        rg = r.get("range") or {}
        if stage == 1 and sc in ("flat", "up") and rg.get("ceil") and (rg.get("since_d") or 0) >= R["t1_min_base_d"] and c[-1] <= rg["ceil"]:
            since = int(rg.get("since_d") or 0)
            out.append({"side": "long", "type": 1, "variant": "pre", "line": float(rg["ceil"]), "base_top": float(rg["ceil"]),
                        "base_low": float(rg.get("floor") or l[-since:].min()), "base_days": since, "base_start": n - 1 - since})
        elif stage == 2 and sc == "up" and c[-1] > ma[-1]:
            bn = S.base_now(d, R20)
            if bn and bn["mature"] and c[-1] <= bn["top"]:
                top_i = n - 1 - bn["since_top_w"]
                out.append({"side": "long", "type": 2, "variant": "pre", "line": float(bn["top"]), "base_top": float(bn["top"]),
                            "base_low": float(bn["stop_low"]), "base_days": int(bn["since_top_w"]), "base_start": top_i})

    # ---- short
    bd = S.find_breakdown(d, ma, R20) if stage in (3, 4) else None
    if bd:
        b = bd["idx"]
        sc_b, _, _ = S.sma_slope(ma, b - 1, ER)
        typ = 4 if sc_b == "down" else 3
        if typ == 3 and bd["base_days"] < R["t3_min_base_d"]:
            typ = None
        if typ:
            out.append({"side": "short", "type": typ, "variant": "breakdown" if c[-1] < bd["level"] else "rearm",
                        "line": float(bd["level"]), "base_low": float(bd["level"]), "base_top": float(bd["base_high"]),
                        "base_days": int(bd["base_days"]), "base_start": int(b - bd["base_days"]), "bo_idx": b,
                        "bo_date": bd["week"], "vol_d": bd.get("vol_ratio"),
                        "vol_w": weekly_vol_ratio(d, d.index[b], R["t1_vol_w_avg"])})
    if not any(s["side"] == "short" for s in out):
        rg = r.get("range") or {}
        if stage == 3 and sc in ("flat", "down") and rg.get("floor") and (rg.get("since_d") or 0) >= R["t3_min_base_d"] and c[-1] >= rg["floor"]:
            since = int(rg.get("since_d") or 0)
            out.append({"side": "short", "type": 3, "variant": "pre", "line": float(rg["floor"]), "base_low": float(rg["floor"]),
                        "base_top": float(rg.get("ceil") or h[-since:].max()), "base_days": since, "base_start": n - 1 - since})
        elif stage == 4 and sc == "down":
            # the failed pullback (rally to the 150d / broken support on shrinking volume, rolling over) is the tighter
            # type-4 entry, so it wins over a wider intermediate-base floor when both exist
            pb = failed_pullback(d, ma, r, R)
            R4 = dict(S.RULES, min_base_d=R["t4_min_base_d"])
            sbn = None if pb else S.short_base_now(d, R4)
            if pb:
                out.append(pb)
            elif sbn and sbn["mature"] and c[-1] >= sbn["floor"]:
                bot_i = n - 1 - sbn["since_bot_w"]
                out.append({"side": "short", "type": 4, "variant": "pre", "line": float(sbn["floor"]), "base_low": float(sbn["floor"]),
                            "base_top": float(sbn["stop_high"]), "base_days": int(sbn["since_bot_w"]), "base_start": bot_i})
    return out


def failed_pullback(d: pd.DataFrame, ma: np.ndarray, r: Dict[str, Any], R=ENTRY_RULES) -> Optional[Dict[str, Any]]:
    """Type 4 failed pullback: within the last t4_pb_days sessions the high came within t4_pb_touch_pct of the 150d (or a
    broken support), the rally leg's volume was below the 50-day average (shrinking), and price is rolling over (close
    under the prior close). Sell-Stop under the low of the last 3 sessions; base top = the pullback high."""
    c, h, l, v = (d[k].values.astype(float) for k in ("Close", "High", "Low", "Volume"))
    n, k = len(d), int(R["t4_pb_days"])
    if n < 220:
        return None
    lv = [ma[-1]]
    if (r.get("bd") or {}).get("level"):
        lv.append(float(r["bd"]["level"]))
    seg_h = h[n - k:]
    pi = n - k + int(np.argmax(seg_h))
    ph = float(seg_h.max())
    touch = [x for x in lv if x and abs(ph / x - 1) * 100 <= R["t4_pb_touch_pct"]]
    if not touch or pi >= n - 1 or c[-1] >= ma[-1]:
        return None
    leg_lo_i = max(0, pi - k) + int(np.argmin(l[max(0, pi - k):pi + 1]))
    up_days = [j for j in range(leg_lo_i + 1, pi + 1) if c[j] > c[j - 1]]
    avg50 = float(v[n - 50:].mean())
    leg_vol = float(np.mean([v[j] for j in up_days])) if up_days else None
    if leg_vol is None or avg50 <= 0 or leg_vol >= avg50:
        return None
    if not (c[-1] < c[pi] and c[-1] < c[-2]):   # rolling over: lower close than the pullback peak and than yesterday
        return None
    trig = float(l[n - 3:].min())
    return {"side": "short", "type": 4, "variant": "pullback", "line": trig, "base_low": trig, "base_top": ph,
            "base_days": int(n - 1 - leg_lo_i), "base_start": int(leg_lo_i), "pb_touch": _f(touch[0]),
            "pb_vol_ratio": _f(leg_vol / avg50, 2)}


# ---------------------------------------------------------------- evaluation
def evaluate(t: str, u: Dict[str, Any], d: pd.DataFrame, r: Dict[str, Any], ctx: Dict[str, Any], R=ENTRY_RULES) -> List[Dict[str, Any]]:
    setups = find_setups(d, r, R)
    if not setups:
        return []
    c, h, l = (d[k].values.astype(float) for k in ("Close", "High", "Low"))
    n = len(d)
    close = float(c[-1])
    ma_now = float(d["Close"].rolling(150).mean().values[-1])
    dvol = ctx["dvol"]
    ei = ctx["ei"]
    sec = ctx["sector"]  # sector_side() of the SPDR sector
    reg = ctx["regime"]
    sec_etf, ind = ctx.get("sec_etf"), u.get("industry") or ""
    tech = bool(sec_etf in TECH_SEC or TECH_IND.search(ind))
    rows = []
    for s in setups:
        side, typ = s["side"], s["type"]
        long = side == "long"
        buf = R["order_buf_pct"] / 100
        line = s["line"]
        entry = line * (1 + buf) if long else max(0.01, line * (1 - buf))
        k = R["pivot_d"]
        m = R["stop_margin_pct"] / 100
        if long:
            anchor = last_low(l, s["base_start"], k)
            if anchor is None or anchor >= entry:
                anchor = s["base_low"]
            a_lo = min(ma_now, anchor)
            sl = a_lo * (1 - m)
            basis = "ma" if ma_now <= anchor else "low"
            risk = entry - sl
        else:
            anchor = last_high(h, s["base_start"], k)
            if anchor is None or anchor <= entry:
                anchor = s["base_top"]
            a_hi = max(ma_now, anchor)
            sl = a_hi * (1 + m)
            basis = "ma" if ma_now >= anchor else "high"
            risk = sl - entry
        if risk <= 0:
            continue
        sl_pct = risk / entry * 100
        if long:
            ov = S.overhead_scan(d, entry)
            target, tsrc = (ov["overhead"], "level") if ov["overhead"] else (entry + R["min_rr"] * risk, "open_sky")
            rr = (target - entry) / risk
            levels = ov["levels"]
        else:
            sp = S.support_scan(d, entry)
            target, tsrc = (sp["support"], "level") if sp["support"] else (entry - R["min_rr"] * risk, "open_sky")
            if target <= 0:
                target, tsrc = None, None
            rr = (entry - target) / risk if target else None
            levels = sp["levels"]
        dist = (entry / close - 1) * 100 if long else (close / entry - 1) * 100   # > 0 = still to go to the trigger
        beyond = (close / line - 1) * 100 if long else (1 - close / line) * 100   # > 0 = already past the line
        fails: List[Dict[str, str]] = []
        warns: List[Dict[str, str]] = []
        checks: List[Dict[str, Any]] = []

        def chk(key, ok, he, gate=False, warn=False):
            checks.append({"k": key, "ok": ok, "he": he, **({"gate": True} if gate else {})})
            if ok is False:
                (warns if warn else fails).append({"k": key, "he": he, **({"gate": True} if gate else {})})

        # 1. top-down
        mkt = None
        if long:
            mkt = long_mkt_gate(reg, sec, sec_etf)
            chk("mkt", bool(mkt["ok"]), mkt["he"], gate=True)
            chk("sector", sec["long_ok"], f"סקטור {sec_etf or '?'}: {sec['long_he']}", gate=True)
        else:
            mk_ok = bool(reg["short_on"] or sec.get("clear4"))
            chk("mkt", mk_ok, f"שוק: {reg['he']}" + (" · הסקטור בשלב 4 מובהק — שורט מותר" if (not reg["short_on"] and sec.get("clear4")) else ""), gate=True)
            chk("sector", sec["short_ok"], f"סקטור {sec_etf or '?'}: {sec['short_he']}", gate=True)
        # 2. stock qualification
        mp, mv = (R["long_min_price"], R["long_min_dvol_m"]) if long else (R["short_min_price"], R["short_min_dvol_m"])
        chk("price", close >= mp, f"מחיר ${close:.2f} ≥ ${mp:g}")
        chk("dvol", (dvol or 0) >= mv, f"מחזור דולרי ממוצע (50 יום) ${dvol or 0:.0f}M ≥ ${mv:g}M")
        if ei.get("td") is None:
            checks.append({"k": "earn", "ok": None, "he": "תאריך הדוח הבא לא ידוע — לבדוק לפני הצבת פקודה"})
            warns.append({"k": "earn", "he": "תאריך הדוח הבא לא ידוע — לבדוק"})
        else:
            chk("earn", ei["td"] > R["earn_td"], f"דוח בעוד {ei['td']} ימי מסחר ({ei['next']}{' משוער' if ei.get('est') else ''}) — חסימה ≤{R['earn_td']}")
        rs, rs_up = r.get("rs"), r.get("rs_up")
        if long:
            chk("rs", rs is not None and rs > 0 and bool(rs_up), f"Mansfield RS {rs if rs is not None else '—'} {'עולה' if rs_up else 'לא עולה'} (נדרש > 0 ועולה)")
        else:
            chk("rs", rs is not None and rs < 0 and rs_up is False, f"Mansfield RS {rs if rs is not None else '—'} {'יורד' if rs_up is False else 'לא יורד'} (נדרש < 0 ויורד)")
        # 3. trigger specifics
        if typ == 1:
            vol_he = f"ווליום בפריצה ≥{R['t1_vol_w_mult']:g}× ממוצע {R['t1_vol_w_avg']} שבועות (או זינוק יומי ≥{R['t1_vol_d_mult']:g}× ממוצע 50 יום)"
            if s["variant"] == "breakout":
                ok = bool((s.get("vol_w") or 0) >= R["t1_vol_w_mult"] or (s.get("vol_d") or 0) >= R["t1_vol_d_mult"])
                chk("vol", ok, vol_he + f" — שבועי {_f(s.get('vol_w'), 1)}×, יומי {_f(s.get('vol_d'), 1)}×")
            else:
                checks.append({"k": "vol", "ok": None, "he": vol_he + " — תנאי אישור ברגע הפריצה"})
            checks.append({"k": "base", "ok": True, "he": f"בסיס אופקי שלב 1: {s['base_days']} ימי מסחר, SMA 150 שטוח/מתעגל מעלה"})
        elif typ == 2:
            vol_he = f"ווליום בפריצה ≥{R['t2_vol_mult']:g}× ממוצע (אידיאלי 2×)"
            if s["variant"] == "breakout":
                ok = bool((s.get("vol_d") or 0) >= R["t2_vol_mult"] or (s.get("vol_w") or 0) >= R["t2_vol_mult"])
                chk("vol", ok, vol_he + f" — יומי {_f(s.get('vol_d'), 1)}×, שבועי {_f(s.get('vol_w'), 1)}×")
            else:
                checks.append({"k": "vol", "ok": None, "he": vol_he + " — תנאי אישור ברגע הפריצה"})
            ext = (entry / ma_now - 1) * 100
            chk("ext", ext <= R["t2_max_ext_pct"], f"ללא מתיחת יתר: Buy-Stop {ext:+.1f}% מעל SMA 150 (מקס׳ {R['t2_max_ext_pct']:g}%)")
            depth = (s["base_top"] / s["base_low"] - 1) * 100 if s["base_low"] else 99
            chk("tight", depth <= R["t2_max_depth_pct"], f"התכנסות צרה: עומק {depth:.1f}% (מקס׳ {R['t2_max_depth_pct']:g}%), {s['base_days']} ימי מסחר (≥{R['t2_min_base_d']})")
            gap = (s["base_low"] / ma_now - 1) * 100
            chk("catch", ma_now < s["base_top"] and gap <= R["t2_ma_gap_pct"], f"הממוצע הדביק את הבסיס: שפל הבסיס {gap:+.1f}% מעל SMA 150 (מקס׳ {R['t2_ma_gap_pct']:g}%)")
        elif typ == 3:
            vr = s.get("vol_d")
            checks.append({"k": "vol", "ok": None, "he": "ווליום לא חובה בשבירה" + (f" — יומי {vr:.1f}× ממוצע{' (חיזוק)' if vr and vr >= 1 else ''}" if vr else " (גבוה מהממוצע = חיזוק)")})
            checks.append({"k": "base", "ok": True, "he": f"פסגה רחבה שלב 3: {s['base_days']} ימי מסחר, SMA 150 הפסיק לעלות"})
        else:
            if s["variant"] == "pullback":
                checks.append({"k": "pb", "ok": True, "he": f"פולבק כושל: נגיעה ב-${s.get('pb_touch')} (SMA 150 / תמיכה שנשברה) על ווליום מתכווץ ({s.get('pb_vol_ratio')}× ממוצע 50 יום) והיפוך מטה"})
            else:
                checks.append({"k": "base", "ok": True, "he": f"בסיס ביניים בשלב 4: {s['base_days']} ימי מסחר, SMA 150 יורד"})
            vr = s.get("vol_d")
            if vr:
                checks.append({"k": "vol", "ok": None, "he": f"ווליום בשבירה {vr:.1f}× ממוצע (לא חובה)"})
        # 4. risk
        if long:
            mx = R["long_max_stop_tech_pct"] if tech else R["long_max_stop_pct"]
            chk("stop", sl_pct <= mx, f"SL {sl_pct:.1f}% (מקס׳ {mx:g}%{' — טכנולוגיה' if tech else ''})")
        else:
            chk("stop", sl_pct <= R["short_max_stop_pct"], f"SL {sl_pct:.1f}% (מקס׳ {R['short_max_stop_pct']:g}%)")
            if R["short_warn_stop_pct"] < sl_pct <= R["short_max_stop_pct"]:
                warns.append({"k": "stop", "he": f"SL {sl_pct:.1f}% מעל {R['short_warn_stop_pct']:g}% — אזהרה"})
        chk("rr", rr is not None and rr >= R["min_rr"] - 1e-9,
            f"R:R {rr:.2f} עד {'ההתנגדות' if long else 'התמיכה'} המשמעותית הבאה" if rr is not None and tsrc == "level" else
            (f"R:R {rr:.2f} — שמיים פתוחים (יעד = {R['min_rr']:g}× סיכון)" if rr is not None else "אין יעד"))
        chase = beyond > R["chase_pct"]
        chk("chase", not chase, f"לא רודפים: {beyond:+.1f}% מעבר לקו (מקס׳ {R['chase_pct']:g}%)" if beyond > 0 else "המחיר עוד לא עבר את קו הפריצה")
        if R["chase_warn_pct"] < beyond <= R["chase_pct"]:
            warns.append({"k": "chase", "he": f"{beyond:.1f}% מעבר לקו — קרוב לאיסור מרדף"})
        prox_ok = dist <= R["ready_pct"]
        if not chase:
            chk("prox", prox_ok, f"מרחק לטריגר {dist:+.1f}% (מוכנה לפקודה ≤{R['ready_pct']:g}%, חמה ≤{R['hot_pct']:g}%)")
        # status
        other = [f for f in fails if f["k"] not in ("chase", "prox")]
        if chase:
            # 'Missed Entry - Wait for Pullback': a fresh setup that passes every stock / risk rule but is already more
            # than chase_pct past its line (top-down gate fails stay listed and labelled). Chased setups that also fail a
            # stock / risk rule are not entries at all and are dropped.
            if [f for f in other if not f.get("gate")]:
                continue
            status = "missed"
        elif not fails:
            status = "ready"
        elif dist <= R["near_pct"] and len(fails) <= R["near_max_fails"]:
            status = "near"
        else:
            continue
        gate_only = bool(fails) and all(f.get("gate") for f in fails)
        shares = int(R["risk_usd"] // risk) if risk > 0 else 0
        rows.append({
            "t": t, "n": u.get("company") or t, "ex": u.get("exchange") or "", "sec": u.get("sector"), "ind": u.get("industry"),
            "sec_etf": sec_etf, "side": side, "type": typ, "type_he": TYPE_HE[typ], "variant": s["variant"], "status": status,
            "hot": bool(status == "ready" and dist <= R["hot_pct"]), "gate_only": gate_only, "tech": tech,
            "except4": bool(mkt and mkt.get("except4")), "mkt_he": (mkt or {}).get("he"), "mkt_en": (mkt or {}).get("en"),
            "line": _f(line), "entry": _f(entry), "sl": _f(sl), "sl_pct": _f(sl_pct, 1), "sl_basis": basis, "anchor": _f(anchor),
            "target": _f(target), "target_src": tsrc, "rr": _f(rr), "levels": [_f(x) for x in levels],
            "dist_pct": _f(dist, 1), "beyond_pct": _f(beyond, 1),
            "close": _f(close), "asof": d.index[-1].strftime("%Y-%m-%d"), "ma150": _f(ma_now), "ma_slope": r.get("slope_cls"),
            "stage": r["stage"], "sub": r.get("sub"), "dvol_m": _f(dvol, 1), "rs": r.get("rs"), "rs_up": r.get("rs_up"),
            "earn": ei.get("next"), "earn_td": ei.get("td"), "earn_est": bool(ei.get("est")),
            "shares": shares, "pos_usd": _f(shares * entry, 0),
            "base": {"top": _f(s["base_top"]), "low": _f(s["base_low"]), "days": s["base_days"],
                     "start": d.index[max(0, s["base_start"])].strftime("%Y-%m-%d")},
            "bo_date": s.get("bo_date"), "vol_d": _f(s.get("vol_d"), 2), "vol_w": _f(s.get("vol_w"), 2),
            "fails": fails, "warns": warns, "checks": checks,
        })
    return rows


def _payload(t: str, d: pd.DataFrame, sessions: int) -> str:
    rows = []
    for ix, row in d.iloc[-sessions:][["Open", "High", "Low", "Close", "Volume"]].iterrows():
        vals = [row[k] for k in ("Open", "High", "Low", "Close")]
        if any(pd.isna(x) for x in vals):
            continue
        rows.append([ix.strftime("%Y-%m-%d"), *[round(float(x), 4) for x in vals], int(row["Volume"]) if pd.notna(row["Volume"]) else 0])
    return json.dumps({"t": t, "d": rows}, separators=(",", ":"))


def write_daily(keep: Dict[str, pd.DataFrame], sessions: int) -> int:
    OUT_DAILY.mkdir(parents=True, exist_ok=True)
    for t, d in keep.items():
        p = OUT_DAILY / f"{t}.json"
        pl = _payload(t, d, sessions)
        if not p.exists() or p.read_text() != pl:
            p.write_text(pl)
    gone = 0
    for p in OUT_DAILY.glob("*.json"):
        if p.stem not in keep:
            p.unlink(); gone += 1
    return gone


def compute(doc: Dict[str, Any], hm: Dict[str, pd.DataFrame], uni_rows: Dict[str, Any], today: Optional[date] = None,
            R=ENTRY_RULES) -> Tuple[Dict[str, Any], Dict[str, pd.DataFrame]]:
    import stock_screen as ss
    today = today or datetime.now().date()
    reg = regime(doc.get("market") or {})
    secs = doc.get("sectors") or {}
    sec_side = {k: sector_side(v) for k, v in secs.items()}
    bw = None
    if S.BENCH in hm:
        last = pd.Timestamp(_clean(hm[S.BENCH]).index.max()).normalize()
        bw = S.weekly(_clean(hm[S.BENCH]), last)["Close"]
    stage_rows = {x["t"]: x for x in doc.get("rows") or []}
    rows, keep = [], {}
    stats = {"universe": len(uni_rows), "evaluated": 0, "liquid": 0, "setups": 0}
    for t in sorted(uni_rows):
        u = uni_rows[t]
        df = hm.get(t)
        if df is None or getattr(df, "empty", True):
            continue
        d = _clean(df)
        if len(d) < 300:
            continue
        close = float(d["Close"].iloc[-1])
        dvol = S.avg_dollar_vol_m(d)
        if close < R["long_min_price"] or (dvol or 0) < R["long_min_dvol_m"]:
            continue
        stats["liquid"] += 1
        w = S.weekly(d, pd.Timestamp(d.index.max()).normalize())
        if not S.cash_etf_ok(t, w, close):
            continue
        r = stage_rows.get(t) if t in stage_rows and stage_rows[t].get("range", {}).get("since_d") is not None else None
        if r is None:
            r = S.classify(d, bw)
        if r is None:
            continue
        stats["evaluated"] += 1
        _ind, sec_etf, _g = S.etf_gate(u.get("industry"), u.get("sector"))
        fv_earn = S.parse_earn(u.get("earn_raw", ""), today)
        _state, cd = ss.earn_cache_lookup(t, today)
        ei = S.earnings_info(fv_earn, S.earn_timing(u.get("earn_raw", "")), cd.isoformat() if cd else None, today)
        ctx = {"dvol": dvol, "ei": ei, "regime": reg, "sec_etf": sec_etf,
               "sector": sec_side.get(sec_etf) or sector_side(None)}
        out = evaluate(t, u, d, r, ctx, R)
        if out:
            stats["setups"] += len(out)
            rows.extend(out)
            keep[t] = d
    rows.sort(key=lambda x: (x["dist_pct"] if x["dist_pct"] is not None else 99))
    cnt = lambda f: sum(1 for x in rows if f(x))
    counts = {
        "long_ready": cnt(lambda x: x["status"] == "ready" and x["side"] == "long"),
        "long_t1": cnt(lambda x: x["status"] == "ready" and x["type"] == 1),
        "long_t2": cnt(lambda x: x["status"] == "ready" and x["type"] == 2),
        "short_ready": cnt(lambda x: x["status"] == "ready" and x["side"] == "short"),
        "short_t3": cnt(lambda x: x["status"] == "ready" and x["type"] == 3),
        "short_t4": cnt(lambda x: x["status"] == "ready" and x["type"] == 4),
        "hot": cnt(lambda x: x["hot"]),
        "missed": cnt(lambda x: x["status"] == "missed"),
        "near": cnt(lambda x: x["status"] == "near"),
        "near_long": cnt(lambda x: x["status"] == "near" and x["side"] == "long"),
        "near_short": cnt(lambda x: x["status"] == "near" and x["side"] == "short"),
        "blocked_gate_only": cnt(lambda x: x["status"] == "near" and x["gate_only"]),
        "blocked_long_mkt_only": cnt(lambda x: x["status"] == "near" and x["side"] == "long" and [f["k"] for f in x["fails"]] == ["mkt"]),
        "long_except4": cnt(lambda x: x.get("except4") and x["side"] == "long"),
        "long_except4_ready": cnt(lambda x: x.get("except4") and x["status"] == "ready"),
    }
    sector_tbl = []
    for e, v in secs.items():
        ssd = sec_side[e]
        sector_tbl.append({"etf": e, "name": v.get("name"), "stage": v.get("stage"), "slope_cls": v.get("slope_cls"),
                           "close": v.get("close"), "ma150": v.get("ma30"), "above": (v.get("close") or 0) > (v.get("ma30") or 0),
                           "rs": v.get("rs"), "rs_up": v.get("rs_up"),
                           **{k2: ssd[k2] for k2 in ("long_ok", "long_he", "short_ok", "short_he", "clear4", "stage2")}})
    sector_tbl.sort(key=lambda x: x["etf"])
    except_secs = []
    if not reg["long_on"]:
        for row in sector_tbl:
            g = long_mkt_gate(reg, sec_side.get(row["etf"]) or sector_side(None), row["etf"])
            if g["except4"]:
                except_secs.append({"etf": row["etf"], "name": row.get("name"), "stage": row.get("stage"),
                                    "rs": row.get("rs"), "rs_up": row.get("rs_up"), "he": g["he"], "en": g["en"]})
    reg = {**reg, "long_except_sectors": except_secs}
    out = {"version": 1, "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "week": doc.get("week"), "today": today.isoformat(), "rules": R, "regime": reg, "sectors": sector_tbl,
           "stats": stats, "counts": counts, "rows": rows}
    return out, keep


def write_entries(doc: Dict[str, Any], hm: Dict[str, pd.DataFrame], uni_rows: Dict[str, Any], R=ENTRY_RULES) -> Dict[str, Any]:
    out, keep = compute(doc, hm, uni_rows, R=R)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    gone = write_daily(keep, int(R["daily_sessions"]))
    print(f"[entries] {len(out['rows'])} rows {out['counts']} (stats {out['stats']}, daily files {len(keep)}, pruned {gone}) -> {OUT}")
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="recompute from the stages caches (no FinViz / downloads)")
    ap.add_argument("--publish", action="store_true")
    a = ap.parse_args()
    sys.path.insert(0, str(REPO))
    doc = json.loads(S.OUT.read_text())
    uni = json.loads(S.UNIVERSE_CACHE.read_text()) if (a.offline and S.UNIVERSE_CACHE.exists()) else S.fetch_universe()
    U = uni["rows"]
    hm = S.load_history(sorted(U) + [S.BENCH], a.offline)
    write_entries(doc, hm, U)
    if a.publish:
        from srs_app.publish_data import publish
        r = publish(REPO / "app" / "data")
        print(json.dumps(r, ensure_ascii=False))
        if r.get("failed"):
            sys.exit(1)


if __name__ == "__main__":
    main()
