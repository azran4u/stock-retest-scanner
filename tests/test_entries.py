"""Entry filter (#/entries, Eyal t457u): top-down gate, sector rule, setups, stops / R:R / chase."""
import numpy as np
import pandas as pd

from srs_app import entries as E


def _idx(s):
    return {"stage": s, "sub": str(s), "slope_cls": "down" if s == 4 else "up", "close": 1, "ma30": 1}


def test_regime_majority():
    r = E.regime({"SPY": _idx(4), "QQQ": _idx(4), "IWM": _idx(2)})
    assert r["majority"] == 4 and not r["long_on"] and r["short_on"]
    r = E.regime({"SPY": _idx(2), "QQQ": _idx(2), "IWM": _idx(4)})
    assert r["majority"] == 2 and r["long_on"] and not r["short_on"]
    r = E.regime({"SPY": _idx(1), "QQQ": _idx(2), "IWM": _idx(3)})  # no majority -> SPY
    assert r["majority"] == 1 and r["long_on"]


def test_sector_side():
    up2 = {"stage": 2, "slope_cls": "up", "close": 110, "ma30": 100}
    s = E.sector_side(up2)
    assert s["long_ok"] and not s["short_ok"] and not s["clear4"]
    late1 = {"stage": 1, "slope_cls": "flat", "close": 101, "ma30": 100}
    assert E.sector_side(late1)["long_ok"]
    dn4 = {"stage": 4, "slope_cls": "down", "close": 90, "ma30": 100}
    s = E.sector_side(dn4)
    assert s["short_ok"] and s["clear4"] and not s["long_ok"]
    above3 = {"stage": 3, "slope_cls": "flat", "close": 101, "ma30": 100}
    assert not E.sector_side(above3)["short_ok"]  # short needs price BELOW the 150d


def _bars(close, vol=None):
    n = len(close)
    ix = pd.bdate_range("2024-01-01", periods=n)
    c = np.asarray(close, float)
    return pd.DataFrame({"Open": c, "High": c * 1.01, "Low": c * 0.99, "Close": c,
                         "Volume": np.asarray(vol if vol is not None else [1e6] * n, float)}, index=ix)


def _ctx(long_on=True, sec_long=True, sec_short=False, earn_td=30):
    reg = {"long_on": long_on, "short_on": not long_on, "he": "x", "majority": 2 if long_on else 4}
    return {"dvol": 100.0, "ei": {"td": earn_td, "next": "2027-01-01", "est": False}, "regime": reg, "sec_etf": "XLI",
            "sector": {"long_ok": sec_long, "long_he": "", "short_ok": sec_short, "short_he": "", "clear4": False}}


def test_type2_pre_breakout_ready_and_gate_block():
    # 300 sessions of a steady rise (stage 2), then a tight 40-session base just above the rising 150d
    up = list(np.linspace(40, 60, 300))
    base = [60 + (i % 5) * 0.4 for i in range(40)]
    d = _bars(up + base)
    r = {"stage": 2, "slope_cls": "up", "rs": 5.0, "rs_up": True, "range": {}}
    rows = E.evaluate("TST", {"company": "Test", "exchange": "NYSE", "industry": "Railroads", "sector": "Industrials"}, d, r, _ctx())
    assert rows, "expected a type-2 setup"
    x = rows[0]
    assert x["side"] == "long" and x["type"] == 2
    assert abs(x["entry"] - x["line"] * 1.005) < 0.02
    assert x["sl"] < min(x["ma150"], x["anchor"]) + 1e-6
    keys = {f["k"] for f in x["fails"]}
    assert "mkt" not in keys
    rows2 = E.evaluate("TST", {"company": "Test", "exchange": "NYSE"}, d, r, _ctx(long_on=False))
    assert rows2 and any(f["k"] == "mkt" and f.get("gate") for f in rows2[0]["fails"])


def test_earnings_blackout_and_rs():
    up = list(np.linspace(40, 60, 300))
    base = [60 + (i % 5) * 0.4 for i in range(40)]
    d = _bars(up + base)
    r = {"stage": 2, "slope_cls": "up", "rs": -1.0, "rs_up": False, "range": {}}
    rows = E.evaluate("TST", {"company": "Test", "exchange": "NYSE"}, d, r, _ctx(earn_td=5))
    keys = {f["k"] for f in rows[0]["fails"]}
    assert "earn" in keys and "rs" in keys


def test_chase_is_missed_entry():
    up = list(np.linspace(40, 60, 300))
    base = [58 + (i % 5) * 0.4 for i in range(60)]
    jump = [64, 66, 67]  # > 4% past the ceiling on the breakout
    d = _bars(up + base + jump, [1e6] * 360 + [3e6, 3e6, 3e6])
    r = {"stage": 2, "slope_cls": "up", "rs": 5.0, "rs_up": True, "range": {}}
    rows = E.evaluate("TST", {"company": "Test", "exchange": "NYSE"}, d, r, _ctx())
    assert rows
    x = rows[0]
    assert x["beyond_pct"] > 4
    assert x["status"] == "missed" and [f["k"] for f in x["fails"]] == ["chase"]
