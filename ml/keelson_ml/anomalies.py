"""Anomaly detection: robust z-scores (median / MAD) + Isolation Forest, with simple root-cause evidence."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

MAD_SCALE = 1.4826


def robust_z(x: np.ndarray) -> np.ndarray:
    med = np.median(x)
    mad = np.median(np.abs(x - med)) * MAD_SCALE
    if mad == 0:
        mad = np.mean(np.abs(x - med)) * 1.2533 or 1.0
    return (x - med) / mad


def transit_anomalies(shipments: pd.DataFrame, threshold: float = 3.0, seed: int = 7) -> pd.DataFrame:
    df = shipments.copy()
    df["ratio"] = df["actual_transit_days"] / df["planned_transit_days"]
    df["slip_days"] = df["actual_transit_days"] - df["planned_transit_days"]
    df["z"] = df.groupby("mode")["ratio"].transform(lambda s: robust_z(s.to_numpy()))
    df["z_days"] = df.groupby("mode")["slip_days"].transform(lambda s: robust_z(s.to_numpy()))
    df["z"] = df[["z", "z_days"]].max(axis=1)
    feats = np.column_stack([
        df["ratio"], df["slip_days"], np.log(df["freight_cost"] / df["units_delivered"].clip(lower=1) + 1e-6),
        1 - df["units_delivered"] / df["units_ordered"],
    ])
    forest = IsolationForest(n_estimators=120, max_samples=256, random_state=seed).fit(feats)
    df["if_score"] = -forest.score_samples(feats)  # sklearn returns the negated paper score
    df["is_anomaly"] = (df["z"] >= threshold) | ((df["z"] > 2.2) & (df["if_score"] > 0.6))
    df["severity"] = pd.cut(df["z"].abs(), [-np.inf, threshold, 4.5, 6, np.inf], labels=["none", "medium", "high", "critical"], right=False)
    return df


def carrier_lift(flags: pd.DataFrame, window_days: int = 15) -> pd.DataFrame:
    """Root-cause evidence: anomaly rate per carrier in a rolling window vs that carrier's baseline."""
    f = flags.assign(delivered=flags["ship_date"] + pd.to_timedelta(flags["actual_transit_days"], unit="D"))
    base = f.groupby("carrier")["is_anomaly"].mean().rename("baseline")
    win = (f.set_index("delivered").sort_index().groupby("carrier")["is_anomaly"]
             .rolling(f"{window_days}D").mean().rename("window_rate").reset_index())
    out = win.merge(base, on="carrier")
    out["lift"] = out["window_rate"] / out["baseline"].replace(0, np.nan)
    return out


def throughput_anomalies(tp: pd.DataFrame, threshold: float = 3.5) -> pd.DataFrame:
    """log(actual / same-weekday trailing 8-week median), then robust z per warehouse."""
    out = []
    for wh, g in tp.sort_values("date").groupby("warehouse"):
        g = g.copy()
        g["dow"] = g["date"].dt.dayofweek
        g["expected"] = g.groupby("dow")["units"].transform(lambda s: s.shift(1).rolling(8, min_periods=3).median())
        g = g.dropna(subset=["expected"])
        g["z"] = robust_z(np.log((g["units"] + 1) / (g["expected"] + 1)).to_numpy())
        g["is_anomaly"] = g["z"].abs() >= threshold
        out.append(g)
    return pd.concat(out, ignore_index=True)
