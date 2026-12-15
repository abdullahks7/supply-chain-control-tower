# Keelson ML — Python reference pipeline

The web app runs every model in TypeScript, in the browser, so a prospect can poke at it with no backend. This folder holds the same methods in Python (pandas / numpy / scipy / statsmodels / scikit-learn). It's what runs in production as a scheduled batch job against a client's own data, and it's the version a data team can audit, extend and test.

```
ml/
├── requirements.txt
├── run_pipeline.py          # end-to-end run: segments, forecasts, policies, Monte Carlo, anomalies → CSV
└── keelson_ml/
    ├── io.py                # canonical data contracts, CSV loader, synthetic generator
    ├── classify.py          # ADI / CV² (Syntetos–Boylan) and ABC–XYZ
    ├── forecast.py          # Croston / SBA, damped Holt–Winters, auto-selection, holdout MASE
    ├── inventory.py         # EOQ, safety stock (demand + lead-time variance), reorder point
    ├── simulate.py          # vectorised (s, Q) Monte Carlo and cost trade-off curve
    └── anomalies.py         # robust z (median/MAD), Isolation Forest, carrier lift, throughput outliers
```

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python run_pipeline.py                    # synthetic demo data
python run_pipeline.py --data ./exports   # your canonical CSV extracts
```

## Methods

### 1. Demand classification
- **ADI** is the average number of periods between non-zero demands. **CV²** is the squared coefficient of variation of the non-zero demand sizes.
- Syntetos–Boylan–Croston cut-offs: ADI 1.32 and CV² 0.49. These split items into **smooth**, **erratic**, **intermittent** and **lumpy**.
- **ABC** ranks items by cumulative share of annual consumption value (80 / 95 %). **XYZ** uses the CV of weekly demand (< 0.5 X, < 1.0 Y, otherwise Z).

### 2. Forecasting
| Class | Model | Why |
|---|---|---|
| smooth, erratic | Damped additive Holt–Winters, weekly seasonality (period 7) | Captures level, trend and day-of-week patterns. The damped trend keeps long horizons from over-extrapolating. |
| intermittent, lumpy | Croston with the Syntetos–Boylan Approximation (× (1 − α/2)) | Smooths demand size and inter-demand interval separately. SBA removes Croston's known positive bias. |

- **Validation:** a 28-day holdout gives MAE, bias and **MASE** against a seasonal-naive baseline. MASE < 1 means the model beats the naive forecast.
- **Intervals:** in-sample RMSE with √h-style widening. For lumpy items in production, swap in an empirical / bootstrapped interval or a quantile model.
- **At scale:** `statsforecast` (AutoETS, CrostonSBA, ADIDA, IMAPA) is a drop-in replacement and runs 100k+ series in minutes.

### 3. Inventory policy
- `EOQ = √(2·D·S / H)`, where D is annual demand, S the cost per order and H the holding cost per unit per year (holding rate × unit cost).
- `SS = z · √(L·σd² + d̄²·σL²)`. Demand variance accrues over the lead time, and lead-time variance is scaled by mean demand. Long or unreliable suppliers raise safety stock even for stable items.
- `ROP = d̄·L + SS`, with `z = Φ⁻¹(target cycle service level)`.

### 4. Monte Carlo
- **Policy:** (s, Q) continuous review with lost sales. Daily demand is drawn from a gamma distribution matched to the mean and variance. Intermittent items use Bernoulli occurrence × gamma size. Lead times are drawn per order from N(L, σL), rounded and floored at 1 day.
- **Defaults:** 500 runs × 180 days, starting from today's on-hand.
- **Outputs:** P5–P95 inventory bands, P(any stock-out within the horizon), fill rate, and holding / ordering / stock-out cost.
- **Cost curve:** the full simulation is re-run at each service level with **common random numbers** (same seed), so the curve reflects policy differences rather than simulation noise. The minimum is the cost-optimal service level. It depends on the stock-out penalty you set, which is a business input.

### 5. Anomaly detection
- **Transit:** robust z-score per transport mode, `(x − median) / (1.4826·MAD)`, on two signals: relative slip (actual ÷ planned) and absolute slip in days. The stronger one wins and the flag threshold is z ≥ 3. Median and MAD are not distorted by the outliers they are looking for; a mean and standard deviation would be.
- **Isolation Forest:** 120 trees, ψ = 256, on [slip ratio, slip days, log cost per unit, shortfall]. It acts as a second, multivariate signal and promotes borderline cases (z > 2.2 and score > 0.6).
- **Throughput:** `log(actual / same-weekday trailing 8-week median)`, then a robust z-score per warehouse. This removes weekly seasonality without fitting a model.
- **Root-cause evidence**, ranked by confidence:
  - carrier anomaly-rate lift in a ±15-day window vs that carrier's baseline
  - several anomalies sharing a port
  - trade-lane clusters
  - weather index
  - a match against an external event calendar (port notices, weather, carrier advisories)
- **Evaluation:** the synthetic generator injects labelled disruptions (port congestion, a carrier slowdown, typhoons, a winter storm, the Red Sea diversion, customs holds). The app reports detector recall and precision against those labels.

## Assumptions and limits
- Demand is treated as stationary within the 180-day estimation window. For highly seasonal SKUs, feed the forecast distribution (not the history) into the policy.
- Lost sales, not backorders. Switch `simulate.py` to backorder accounting for B2B or contract customers.
- Lead-time draws are independent per order. Correlated disruptions (a port closure hits every order) are better modelled as regime scenarios.
- The stock-out cost is a business input (lost margin + penalty + expediting). The "optimal" service level is only as good as that number.

## Connecting a client's systems

Each source maps onto four canonical tables (`io.py`): `demand`, `inventory`, `shipments`, `throughput`.

| Source | Typical extraction | Maps to |
|---|---|---|
| **SAP S/4HANA / ECC** | CDS views or OData: `I_MaterialDocumentItem` (MSEG/MKPF) for goods issues, `I_MaterialStock` (MARD), `EKKO/EKPO` + `EKBE` for PO lead times. Also SAP Datasphere / BW extracts. | demand, inventory, lead times |
| **Oracle NetSuite** | SuiteQL / Saved Searches via REST (`transaction`, `transactionLine`, `inventoryBalance`, `itemFulfillment`) | demand, inventory, fulfilment |
| **Microsoft Dynamics 365 / Odoo / Sage** | OData / REST entities or a nightly SQL replica | all |
| **WMS** (Manhattan, Blue Yonder, SAP EWM, Körber) | Pick/pack/ship confirmations, dock events, labour data | throughput |
| **TMS / visibility** (Oracle OTM, MercuryGate, project44, FourKites) | Shipment milestones API / webhooks | shipments, live feed |
| **EDI feeds** | X12 **856** ASN, **214** shipment status, **940/945** warehouse orders; EDIFACT **DESADV**, **IFTSTA** | shipments, live feed |
| **Spreadsheets / SFTP** | Nightly CSV drops validated against the canonical schema | any |

Production pattern:
1. Extract incrementally into a warehouse (Snowflake, BigQuery, Postgres or Databricks), using dbt models to produce the canonical tables.
2. This pipeline runs nightly (Airflow, Dagster or cron) and writes policies, forecasts and anomalies back to the warehouse.
3. The Keelson UI reads those tables through a thin API. Live milestones from the TMS or EDI 214 stream replace the simulated feed.
4. Recommended reorder points and transfers can be pushed back to the ERP (SAP MRP parameters, NetSuite reorder points) after review.
