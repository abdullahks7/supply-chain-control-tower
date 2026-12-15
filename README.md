# Keelson — Supply Chain Control Tower

**Real-time operations and inventory optimisation for logistics, distribution and manufacturing teams.**
One screen shows where every shipment is and which ones are going to be late. It shows what stock you will run out of and what it will cost. It also recommends what to do next: expedite, rebalance or switch carrier.

![Control tower](docs/screenshots/01-control-tower.png)

> **Demo build.** Every figure is synthetic, generated from a fixed seed: 12 warehouses, 25 suppliers, 300 SKUs, 18 months of daily demand and ~2,000 historical shipments, with injected disruptions. Your ERP / WMS / TMS data plugs into the same pipeline (see [Connecting your data](#connecting-your-data)).

---

## For operations and supply chain leaders

### Problems it solves
| Pain | What Keelson does |
|---|---|
| "We find out a container is late when the customer calls." | A live network map plus an event feed flag at-risk and delayed shipments as they slip, with ETA impact. |
| Stock-outs on A-items while slow movers fill the warehouse | Safety stock and reorder points per SKU × site that account for both demand *and* supplier lead-time variability. |
| Service-level targets set by gut feel | A Monte Carlo cost curve shows the service level where holding + ordering + stock-out cost is lowest. |
| Firefighting without priorities | An exceptions inbox ranks every risk by cost ÷ time-to-impact and attaches a costed recommended action. |
| Supplier reviews once a year | A live risk scorecard (delivery, quality, lead-time variance, concentration, geography) with weights you control. |
| Disruptions explained after the fact | Anomaly detection on transit times and warehouse throughput, with root-cause hints (carrier, port, lane, weather, event). |

### What you can do in the demo
1. **Control Tower**
   - Watch shipments move on a live world map, coloured on-time / at-risk / delayed.
   - Pause the feed or speed it up to 10×.
   - Click a warehouse, supplier, port or shipment for details. A delayed shipment shows its recommended action, which you can apply from there.
2. **KPI header**
   - Shows OTIF, fill rate, inventory turns, days of supply, freight cost per unit and open exceptions, each with a delta and a 12-week sparkline.
   - The region / warehouse / product family / carrier filters apply to every view.
3. **Inventory Optimizer**
   - Pick a SKU and site, then move the sliders for service level, lead time and its variability, holding cost, ordering cost and stock-out cost.
   - See EOQ, safety stock and reorder point recalculate, with a 500-run × 180-day Monte Carlo fan chart.
   - The cost trade-off curve has an **Apply optimum** button.
4. **Demand Forecast**
   - A clickable ABC–XYZ matrix and an ADI / CV² classification scatter.
   - Per-SKU forecasts with 80 / 95 % intervals. The model is chosen automatically: Croston (SBA) or Holt–Winters.
   - A holdout backtest reports MASE.
5. **Anomalies**
   - A timeline of transit-time and throughput anomalies, shaded with known disruption windows.
   - Root-cause hints with confidence, plus a context chart.
   - Detector recall and precision measured against the injected ground truth.
6. **Supplier Risk**
   - Weight sliders and presets re-rank 25 suppliers live, with animated rows.
   - A radar chart compares each supplier with the network median, plus a spend-vs-risk exposure matrix.
7. **Exceptions**
   - A prioritised inbox of stock-out and shipment risks with cost at risk, recommended action and alternatives.
   - Apply, resolve or bulk-resolve. Applying an action to a live shipment actually recovers its delay in the simulation.
8. **Everywhere**
   - **⌘K / Ctrl+K** command palette: jump to any warehouse, SKU, shipment or supplier, or run an action.
   - **Export CSV** of the current view.
   - **Share**: the full state (view, filters, parameters, weights) lives in the URL.
   - Dark and light themes.

| | |
|---|---|
| ![Inventory optimizer](docs/screenshots/04-inventory-optimizer.png) | ![Demand forecast](docs/screenshots/05-demand-forecast.png) |
| ![Anomalies](docs/screenshots/06-anomalies.png) | ![Supplier risk](docs/screenshots/07-supplier-risk.png) |
| ![Exceptions](docs/screenshots/08-exceptions.png) | ![Command palette](docs/screenshots/09-command-palette.png) |
| ![Light mode](docs/screenshots/10-light-mode.png) | ![Tablet](docs/screenshots/11-tablet.png) |

---

## For technical reviewers

### Architecture

```mermaid
flowchart LR
  subgraph Sources["Client systems"]
    ERP["ERP<br/>SAP · NetSuite · D365"]
    WMS["WMS<br/>picks · dock events"]
    TMS["TMS / visibility<br/>EDI 214 · 856 · APIs"]
  end
  subgraph Batch["Python pipeline (ml/)"]
    ETL["Canonical tables<br/>demand · inventory · shipments · throughput"]
    SEG["ADI/CV² + ABC–XYZ"]
    FC["Croston-SBA / Holt–Winters"]
    POL["EOQ · SS · ROP"]
    MC["Monte Carlo (s,Q)"]
    AN["Robust z + Isolation Forest"]
  end
  subgraph App["Keelson web app (this repo)"]
    DATA["src/lib/data<br/>seeded generator · routing (d3-geo)"]
    ML["src/lib/ml<br/>forecast · anomaly · segmentation"]
    OPS["src/lib/ops<br/>inventory · KPIs · exceptions · live feed · supplier risk"]
    W["Web Worker<br/>Monte Carlo + cost curve"]
    UI["React views<br/>ECharts · SVG map · framer-motion"]
    URL["URL state · ⌘K · CSV"]
  end
  ERP --> ETL
  WMS --> ETL
  TMS --> ETL
  ETL --> SEG --> FC --> POL --> MC
  ETL --> AN
  DATA --> ML --> OPS --> UI
  OPS --> W --> UI
  UI <--> URL
  Batch -. "nightly tables / API (production)" .-> App
  TMS -. "live milestones replace simulated feed" .-> OPS
```

### Stack
Vite + React 18 + TypeScript (strict) · Tailwind CSS · Apache ECharts (tree-shaken, via `echarts-for-react/lib/core`) · d3-geo + d3-zoom (custom SVG world map, bundled `world-atlas` TopoJSON, so no tile server or API key) · framer-motion · lucide-react · fonts bundled with `@fontsource` (no runtime CDN) · Vitest · Playwright smoke test.

```
src/
  lib/
    data/      places, types, seeded generator, ocean-lane routing (great-circle legs + sea waypoints)
    ml/        stats, Croston/SBA + Holt–Winters + auto-select, ABC–XYZ, robust z, Isolation Forest, detection pipeline
    ops/       EOQ / safety stock / ROP, Monte Carlo + cost curve, KPIs, exceptions engine, live feed, supplier risk
    state/     store (context), filters, URL (de)serialisation
  workers/     montecarlo.worker.ts
  components/  shell, KPI strip, map, command palette, controls, charts
  views/       Tower · Inventory · Forecast · Anomalies · Suppliers · Exceptions
ml/            Python reference pipeline (see ml/README.md)
scripts/       smoke.mjs — headless browser check of every view + screenshots
```

### Methodology (summary — details in [ml/README.md](ml/README.md))
- **Safety stock:** `z·√(L·σd² + d̄²·σL²)`, which combines demand and lead-time variance. Reorder point `= d̄·L + SS`; EOQ `= √(2DS/H)`.
- **Monte Carlo:** an (s, Q) continuous-review policy with lost sales. Demand is gamma-distributed (Bernoulli × gamma for intermittent items) and lead times are stochastic. It runs 500 × 180 days in a Web Worker (about 90 ms). The cost curve uses common random numbers across service levels.
- **Forecasting:** demand is classified by ADI / CV² (Syntetos–Boylan cut-offs 1.32 / 0.49). Smooth and erratic items get damped Holt–Winters with grid-searched parameters. Intermittent and lumpy items get Croston with SBA bias correction. A 28-day holdout reports MASE against seasonal naive.
- **Anomalies:**
  - Transit: robust z per mode on slip ratio and slip days.
  - Throughput: robust z on log(actual ÷ same-weekday 8-week median).
  - An Isolation Forest (120 trees, ψ = 256) over a 5-feature shipment vector is the secondary signal.
  - Root-cause hints come from carrier lift, port and lane co-occurrence, weather and an event calendar.
- **Supplier risk:** five sub-scores, each min–max normalised to 0–100. Composite `= Σwᵢsᵢ / Σwᵢ`.
- **Determinism:** every random draw comes from a seeded mulberry32 PRNG. The dataset is generated once and memoised (about 100 ms).

### Run locally
```bash
npm install
npm run dev          # http://localhost:5175
npm run build        # tsc -b && vite build
npx vitest run       # 34 unit tests: EOQ / SS / ROP, Monte Carlo, Croston, Holt–Winters, robust z, Isolation Forest, URL state, data
node scripts/smoke.mjs http://localhost:5175/   # headless check of every view; writes docs/screenshots/
```
If Playwright's browser build isn't downloaded, run `npx playwright install chromium`, or set `PW_CHROMIUM=/path/to/chrome-headless-shell`.

Python reference pipeline:
```bash
cd ml && pip install -r requirements.txt && python run_pipeline.py
```

### Deploy
It's a static SPA, so no server is needed.
- **Vercel:** import the repo. `vercel.json` sets the build command (`npm run build`), output directory (`dist`) and SPA rewrites.
- **Netlify:** `netlify.toml` sets the same build, publish directory and SPA redirect.
- **Anywhere else:** `npm run build` and serve `dist/` from any static host or CDN (S3 + CloudFront, Cloudflare Pages, nginx).

### Connecting your data
The web app reads one typed `Dataset` object (`src/lib/data/types.ts`). In production, the seeded generator is replaced by an adapter that fills that object from four canonical tables. Those tables are produced from your systems:

| System | How it connects |
|---|---|
| **SAP S/4HANA / ECC** | OData / CDS views (material documents, stock, purchase-order history for lead times), or SAP Datasphere / BW extracts |
| **Oracle NetSuite** | SuiteQL / Saved Search REST exports (transactions, inventory balances, fulfilments) |
| **WMS** | Pick / ship confirmations and dock events → warehouse throughput |
| **TMS / visibility providers** | Milestone APIs or webhooks → in-transit shipments, replacing the simulated live feed |
| **EDI** | X12 856 (ASN), 214 (shipment status), 940/945; EDIFACT DESADV / IFTSTA |
| **Spreadsheets / SFTP** | Nightly CSV drops validated against the canonical schema (`ml/keelson_ml/io.py`) |

A typical rollout:
1. Extract incrementally into a warehouse (Snowflake, BigQuery or Postgres).
2. Build the canonical tables with dbt.
3. Run the Python pipeline nightly.
4. Serve its outputs through a thin API to this UI.

The models, views and interactions stay the same; only the data source changes.

---

<sub>Keelson is a fictional product name used for this demo. All companies, suppliers, carriers and figures shown are synthetic.</sub>
