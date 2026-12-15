"""EOQ, safety stock (demand + lead-time variance) and reorder point."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.stats import norm


def eoq(annual_demand: float, order_cost: float, holding_cost_unit_year: float) -> float:
    if min(annual_demand, order_cost, holding_cost_unit_year) <= 0:
        return 0.0
    return float(np.sqrt(2 * annual_demand * order_cost / holding_cost_unit_year))


def safety_stock(service_level: float, mean_daily: float, sd_daily: float, lead_time: float, lead_time_sd: float) -> float:
    """SS = z · sqrt(L·σd² + d̄²·σL²)."""
    z = norm.ppf(service_level)
    return float(max(0.0, z * np.sqrt(lead_time * sd_daily**2 + mean_daily**2 * lead_time_sd**2)))


@dataclass
class Policy:
    eoq: float
    safety_stock: float
    reorder_point: float
    z: float


def policy(mean_daily: float, sd_daily: float, lead_time: float, lead_time_sd: float, service_level: float,
           unit_cost: float, holding_rate: float = 0.25, order_cost: float = 150.0) -> Policy:
    ss = safety_stock(service_level, mean_daily, sd_daily, lead_time, lead_time_sd)
    q = max(1.0, eoq(mean_daily * 365, order_cost, unit_cost * holding_rate))
    return Policy(q, ss, mean_daily * lead_time + ss, float(norm.ppf(service_level)))


def reorder_point_for(service_level: float, mean_daily: float, sd_daily: float, lead_time: float, lead_time_sd: float) -> float:
    return mean_daily * lead_time + safety_stock(service_level, mean_daily, sd_daily, lead_time, lead_time_sd)
