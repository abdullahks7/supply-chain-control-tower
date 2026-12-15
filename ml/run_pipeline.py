"""End-to-end reference run.

    python run_pipeline.py                     # synthetic demo data
    python run_pipeline.py --data ./exports    # canonical CSVs from your ERP / WMS / TMS
"""
from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

from keelson_ml import anomalies, classify, forecast, inventory, simulate
from keelson_ml.io import load_csv_dir, synthetic


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, help="directory with demand/inventory/shipments/throughput CSVs")
    ap.add_argument("--out", type=Path, default=Path("out"))
    ap.add_argument("--service-level", type=float, default=0.95)
    args = ap.parse_args()

    t = load_csv_dir(args.data) if args.data else synthetic()
    args.out.mkdir(parents=True, exist_ok=True)

    seg = classify.abc_xyz(t.demand, t.inventory)
    seg.to_csv(args.out / "segments.csv")
    print("demand classes:\n", seg["demand_class"].value_counts().to_string())

    rows = []
    for (sku, wh), g in t.demand.groupby(["sku", "warehouse"]):
        y = g.sort_values("date")["qty"].to_numpy()
        fc = forecast.auto_forecast(y)
        inv = t.inventory.query("sku == @sku and warehouse == @wh").iloc[0]
        recent = y[-180:]
        pol = inventory.policy(recent.mean(), recent.std(ddof=1), inv.lead_time_days, inv.lead_time_sd_days,
                               args.service_level, inv.unit_cost)
        mc = simulate.simulate(recent.mean(), recent.std(ddof=1), inv.lead_time_days, inv.lead_time_sd_days, pol.eoq,
                               pol.reorder_point, inv.unit_cost, 0.25, 150.0, inv.unit_cost * 0.6, runs=300,
                               p_demand=float((recent > 0).mean()) if fc.demand_class in ("intermittent", "lumpy") else 1.0,
                               initial_on_hand=inv.on_hand)
        rows.append({"sku": sku, "warehouse": wh, "class": fc.demand_class, "method": fc.method, "mase": round(fc.mase, 3),
                     "forecast_56d": round(float(fc.point.sum()), 1), "eoq": round(pol.eoq), "safety_stock": round(pol.safety_stock),
                     "reorder_point": round(pol.reorder_point), "p_stockout_180d": round(mc["stockout_probability"], 3),
                     "fill_rate": round(mc["fill_rate"], 4)})
    pd.DataFrame(rows).to_csv(args.out / "policies.csv", index=False)

    tr = anomalies.transit_anomalies(t.shipments)
    tr[tr["is_anomaly"]].to_csv(args.out / "transit_anomalies.csv", index=False)
    tp = anomalies.throughput_anomalies(t.throughput)
    tp[tp["is_anomaly"]].to_csv(args.out / "throughput_anomalies.csv", index=False)
    print(f"{int(tr['is_anomaly'].sum())} transit anomalies, {int(tp['is_anomaly'].sum())} throughput anomalies -> {args.out}/")


if __name__ == "__main__":
    main()
