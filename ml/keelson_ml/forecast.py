"""Forecasting: Croston/SBA for intermittent demand, damped Holt–Winters for smooth/erratic demand."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .classify import adi_cv2, sbc_class


def croston(y: np.ndarray, alpha: float = 0.1, sba: bool = True) -> tuple[np.ndarray, float]:
    """Returns (one-step fitted values, flat per-period forecast). SBA multiplies by (1 - alpha/2)."""
    n = y.size
    fitted = np.zeros(n)
    nz = np.flatnonzero(y > 0)
    if nz.size == 0:
        return fitted, 0.0
    first = nz[0]
    z, p, q = float(y[first]), float(first + 1), 1.0
    k = 1 - alpha / 2 if sba else 1.0
    for t in range(n):
        fitted[t] = z / p * k
        if t <= first:
            continue
        if y[t] > 0:
            z += alpha * (y[t] - z)
            p += alpha * (q - p)
            q = 1.0
        else:
            q += 1.0
    return fitted, z / p * k


def holt_winters(y: np.ndarray, horizon: int, period: int = 7) -> tuple[np.ndarray, np.ndarray]:
    """Damped additive Holt–Winters via statsmodels (statsforecast's AutoETS is a drop-in at scale)."""
    from statsmodels.tsa.holtwinters import ExponentialSmoothing

    model = ExponentialSmoothing(y.astype(float), trend="add", damped_trend=True, seasonal="add", seasonal_periods=period,
                                 initialization_method="estimated").fit(optimized=True)
    return np.maximum(model.fittedvalues, 0), np.maximum(model.forecast(horizon), 0)


@dataclass
class Forecast:
    method: str
    demand_class: str
    point: np.ndarray
    lo95: np.ndarray
    hi95: np.ndarray
    mase: float


def auto_forecast(y: np.ndarray, horizon: int = 56, holdout: int = 28) -> Forecast:
    adi, cv2 = adi_cv2(y[-365:])
    cls = sbc_class(adi, cv2)

    def fit(series: np.ndarray, h: int) -> tuple[np.ndarray, np.ndarray, str]:
        if cls in ("smooth", "erratic"):
            f, p = holt_winters(series, h)
            return f, p, "Holt-Winters (damped, weekly)"
        best = min((croston(series, a) + (a,) for a in (0.05, 0.1, 0.15, 0.2, 0.3)),
                   key=lambda r: float(np.mean((series[1:] - r[0][1:]) ** 2)))
        return best[0], np.full(h, best[1]), "Croston (SBA)"

    _, bt, _ = fit(y[:-holdout], holdout)
    mae = float(np.mean(np.abs(y[-holdout:] - bt)))
    naive = float(np.mean(np.abs(np.diff(y[:-holdout], n=1)[6:]))) or 1.0
    fitted, point, method = fit(y, horizon)
    rmse = float(np.sqrt(np.mean((y[14:] - fitted[14:]) ** 2)))
    se = rmse * np.sqrt(1 + np.arange(horizon) * 0.01)
    return Forecast(method, cls, point, np.maximum(point - 1.96 * se, 0), point + 1.96 * se, mae / naive)
