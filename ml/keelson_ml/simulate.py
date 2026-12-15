"""Vectorised Monte Carlo of an (s, Q) continuous-review policy with lost sales."""
from __future__ import annotations

import numpy as np

from .inventory import reorder_point_for


def _demand(rng: np.random.Generator, size: tuple[int, int], mean: float, sd: float, p_demand: float) -> np.ndarray:
    if mean <= 0:
        return np.zeros(size)
    if p_demand < 1:
        ms = mean / p_demand
        vs = max((0.25 * ms) ** 2, (sd**2 - p_demand * (1 - p_demand) * ms**2) / p_demand)
        return (rng.random(size) < p_demand) * rng.gamma(ms**2 / vs, vs / ms, size)
    v = max(sd**2, 1e-6)
    return rng.gamma(mean**2 / v, v / mean, size)


def simulate(mean_daily: float, sd_daily: float, lead_time: float, lead_time_sd: float, order_qty: float, rop: float,
             unit_cost: float, holding_rate: float, order_cost: float, stockout_cost: float, days: int = 180,
             runs: int = 500, p_demand: float = 1.0, initial_on_hand: float | None = None, seed: int = 2024) -> dict:
    rng = np.random.default_rng(seed)
    d = _demand(rng, (runs, days), mean_daily, sd_daily, p_demand)
    on_hand = np.full(runs, rop + order_qty / 2 if initial_on_hand is None else initial_on_hand, dtype=float)
    pipeline = np.zeros((runs, days + 200))
    traj = np.zeros((runs, days))
    short = np.zeros(runs)
    orders = np.zeros(runs)
    stockout_any = np.zeros(runs, dtype=bool)
    for t in range(days):
        on_hand += pipeline[:, t]
        served = np.minimum(on_hand, d[:, t])
        short += d[:, t] - served
        stockout_any |= d[:, t] - served > 1e-9
        on_hand -= served
        position = on_hand + pipeline[:, t + 1:].sum(axis=1)
        need = position <= rop
        while need.any():
            lt = np.maximum(1, np.round(rng.normal(lead_time, lead_time_sd, need.sum()))).astype(int)
            idx = np.flatnonzero(need)
            pipeline[idx, np.minimum(t + lt, pipeline.shape[1] - 1)] += order_qty
            orders[idx] += 1
            position[idx] += order_qty
            need = position <= rop
        traj[:, t] = on_hand
    h = unit_cost * holding_rate / 365
    holding = traj.sum(axis=1).mean() * h
    return {
        "bands": {q: np.percentile(traj, q, axis=0) for q in (5, 25, 50, 75, 95)},
        "stockout_probability": float(stockout_any.mean()),
        "fill_rate": float(1 - short.sum() / max(d.sum(), 1e-9)),
        "holding_cost": float(holding),
        "ordering_cost": float(orders.mean() * order_cost),
        "stockout_cost": float(short.mean() * stockout_cost),
    }


def cost_curve(levels: list[float], **kw) -> list[dict]:
    """Common random numbers (same seed per level) so differences reflect the policy."""
    out = []
    for sl in levels:
        rop = reorder_point_for(sl, kw["mean_daily"], kw["sd_daily"], kw["lead_time"], kw["lead_time_sd"])
        r = simulate(rop=rop, **kw)
        out.append({"service_level": sl, **{k: r[k] for k in ("holding_cost", "ordering_cost", "stockout_cost")},
                    "total": r["holding_cost"] + r["ordering_cost"] + r["stockout_cost"]})
    return out
