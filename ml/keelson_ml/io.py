"""Data contracts + loaders.

Every source system (SAP, NetSuite, Oracle, Manhattan, Blue Yonder, flat CSV/EDI drops) is mapped
onto four canonical tables. Adapters only need to produce these columns.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

DEMAND_COLS = ["date", "sku", "warehouse", "qty"]
INVENTORY_COLS = ["sku", "warehouse", "on_hand", "unit_cost", "lead_time_days", "lead_time_sd_days"]
SHIPMENT_COLS = [
    "shipment_id", "origin", "destination", "carrier", "mode", "ship_date",
    "planned_transit_days", "actual_transit_days", "units_ordered", "units_delivered", "freight_cost",
]
THROUGHPUT_COLS = ["date", "warehouse", "units"]


@dataclass
class Tables:
    demand: pd.DataFrame
    inventory: pd.DataFrame
    shipments: pd.DataFrame
    throughput: pd.DataFrame


def _require(df: pd.DataFrame, cols: list[str], name: str) -> pd.DataFrame:
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise ValueError(f"{name}: missing columns {missing}")
    return df


def load_csv_dir(path: str | Path) -> Tables:
    """Load canonical CSV exports (e.g. nightly ERP/WMS/TMS extracts) from a directory."""
    p = Path(path)
    demand = _require(pd.read_csv(p / "demand.csv", parse_dates=["date"]), DEMAND_COLS, "demand")
    inventory = _require(pd.read_csv(p / "inventory.csv"), INVENTORY_COLS, "inventory")
    shipments = _require(pd.read_csv(p / "shipments.csv", parse_dates=["ship_date"]), SHIPMENT_COLS, "shipments")
    throughput = _require(pd.read_csv(p / "throughput.csv", parse_dates=["date"]), THROUGHPUT_COLS, "throughput")
    return Tables(demand, inventory, shipments, throughput)


def synthetic(seed: int = 20261214, n_skus: int = 60, days: int = 540) -> Tables:
    """Small synthetic dataset with smooth / erratic / intermittent / lumpy SKUs and injected anomalies."""
    rng = np.random.default_rng(seed)
    dates = pd.date_range(end="2026-12-13", periods=days, freq="D")
    weekly = np.array([1.1, 1.15, 1.12, 1.1, 1.05, 0.5, 0.35])[dates.dayofweek]
    rows, inv = [], []
    for i in range(n_skus):
        sku = f"SKU-{10001 + i:05d}"
        pattern = rng.choice(["smooth", "erratic", "intermittent", "lumpy"], p=[0.45, 0.2, 0.25, 0.1])
        base = float(np.exp(rng.normal(np.log(20), 0.8)))
        if pattern == "smooth":
            q = np.maximum(0, base * weekly * np.exp(rng.normal(0, 0.12, days)))
        elif pattern == "erratic":
            q = base * weekly * rng.gamma(1.4, 1 / 1.4, days)
        else:
            p = rng.uniform(0.08, 0.4)
            cv = 1.3 if pattern == "lumpy" else 0.35
            k = 1 / cv**2
            q = (rng.random(days) < p) * rng.gamma(k, base * 0.5 / p / k, days)
        q = np.round(q)
        rows.append(pd.DataFrame({"date": dates, "sku": sku, "warehouse": "WH-CHI", "qty": q}))
        lt = float(rng.choice([7, 14, 35]))
        inv.append({"sku": sku, "warehouse": "WH-CHI", "on_hand": float(q[-28:].mean() * rng.uniform(5, 60)),
                    "unit_cost": round(float(np.exp(rng.uniform(np.log(2), np.log(300)))), 2),
                    "lead_time_days": lt, "lead_time_sd_days": lt * 0.2})
    demand = pd.concat(rows, ignore_index=True)

    n = 2000
    modes = rng.choice(["ocean", "road", "rail", "air"], size=n, p=[0.45, 0.35, 0.1, 0.1])
    planned = np.where(modes == "ocean", rng.uniform(20, 40, n), np.where(modes == "air", rng.uniform(2, 5, n), rng.uniform(1, 6, n)))
    noise = np.exp(rng.normal(0, 0.1, n))
    actual = planned * noise
    carriers = rng.choice(["CR-BWL", "CR-PCS", "CR-CBF", "CR-RWH", "CR-SKB"], size=n)
    ship_dates = dates[rng.integers(0, days - 45, n)]
    congested = (modes == "ocean") & (ship_dates >= dates[228]) & (ship_dates <= dates[262])
    actual = actual + congested * rng.uniform(5, 10, n)
    shipments = pd.DataFrame({
        "shipment_id": [f"SH-{240000 + i}" for i in range(n)], "origin": "SUP-SHA", "destination": "WH-CHI",
        "carrier": carriers, "mode": modes, "ship_date": ship_dates, "planned_transit_days": planned.round(1),
        "actual_transit_days": actual.round(1), "units_ordered": rng.integers(50, 2000, n),
    })
    shipments["units_delivered"] = (shipments["units_ordered"] * np.where(rng.random(n) < 0.05, 0.9, 1.0)).round()
    shipments["freight_cost"] = (shipments["units_ordered"] * rng.uniform(0.5, 4, n)).round(2)

    tp = 12000 * np.array([1.05, 1.1, 1.08, 1.06, 1.02, 0.55, 0.42])[dates.dayofweek] * np.exp(rng.normal(0, 0.05, days))
    tp[488] *= 0.18  # injected outage
    throughput = pd.DataFrame({"date": dates, "warehouse": "WH-DUI", "units": tp.round()})
    return Tables(demand, pd.DataFrame(inv), shipments, throughput)
