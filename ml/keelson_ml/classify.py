"""Demand classification: Syntetos–Boylan (ADI / CV²) and ABC–XYZ."""
from __future__ import annotations

import numpy as np
import pandas as pd

ADI_CUTOFF = 1.32
CV2_CUTOFF = 0.49


def adi_cv2(series: np.ndarray) -> tuple[float, float]:
    nz = series[series > 0]
    if nz.size == 0:
        return float("inf"), 0.0
    adi = series.size / nz.size
    cv2 = float((nz.std(ddof=0) / nz.mean()) ** 2) if nz.size > 1 else 0.0
    return float(adi), cv2


def sbc_class(adi: float, cv2: float) -> str:
    if adi < ADI_CUTOFF:
        return "smooth" if cv2 < CV2_CUTOFF else "erratic"
    return "intermittent" if cv2 < CV2_CUTOFF else "lumpy"


def abc_xyz(demand: pd.DataFrame, inventory: pd.DataFrame, a_cut: float = 0.8, b_cut: float = 0.95) -> pd.DataFrame:
    """ABC by cumulative share of annual value; XYZ by CV of weekly demand (<0.5 X, <1.0 Y, else Z)."""
    last = demand[demand["date"] > demand["date"].max() - pd.Timedelta(days=364)]
    units = last.groupby("sku")["qty"].sum()
    cost = inventory.groupby("sku")["unit_cost"].first()
    value = (units * cost).fillna(0).sort_values(ascending=False)
    share_before = value.cumsum().shift(fill_value=0) / value.sum()
    abc = pd.cut(share_before, [-np.inf, a_cut, b_cut, np.inf], labels=["A", "B", "C"], right=False)
    weekly = last.set_index("date").groupby("sku")["qty"].resample("W").sum()
    cv = weekly.groupby(level=0).agg(lambda s: s.std() / s.mean() if s.mean() > 0 else np.inf)
    xyz = pd.cut(cv, [-np.inf, 0.5, 1.0, np.inf], labels=["X", "Y", "Z"], right=False)
    out = pd.DataFrame({"annual_value": value, "abc": abc, "weekly_cv": cv, "xyz": xyz})
    daily = demand.groupby("sku")["qty"].apply(lambda s: adi_cv2(s.to_numpy()[-365:]))
    out["adi"] = daily.map(lambda t: t[0])
    out["cv2"] = daily.map(lambda t: t[1])
    out["demand_class"] = [sbc_class(a, c) for a, c in zip(out["adi"], out["cv2"])]
    return out
