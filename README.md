# Gridline • India day-ahead power monitor

Gridline forecasts the national IEX conventional day-ahead clearing price for all 96 quarter-hours of tomorrow in Indian Standard Time. Open **Forecast** to inspect a curve or export CSV. **Performance** keeps on-time runs, late previews and retrospective tests separate. **Data sources** shows availability, offers a local model import, and exports the browser's forecast log.

## Run the site

Serve only the static directory from this repository.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open [the local site](http://127.0.0.1:8000/). It has no build step, analytics, API keys, external scripts or server-side inference. On a fresh browser, the reference curve is the median price at the same time one, two and seven days earlier. It has no uncertainty estimates. This is a research tool. Verify market rules, provider access terms and forecast reliability before relying on it.

If you have a trusted Gridline model file, choose **Data sources → Import model** and select `model.json`. This activates local LightGBM predictions, P10–P90 estimates, ceiling risk and the historical model archive. Imported weights are stored in IndexedDB. Forecasts are stored in localStorage. These are origin-specific, readable by code on that origin, and may be cleared. A different browser or device starts a separate record. Export the log periodically. Use a dedicated trusted origin or the private offline file for sensitive data. Clearing site data removes the browser copy.

## GitHub Pages

1. Review `git ls-files` and the history before pushing to a repository you control. Keep all private files out of Git. The public root is **docs/**. Relative asset URLs support project subpaths.
2. In **Settings → Pages**, select **Deploy from a branch**, choose **main** and **/docs**, then save. See the [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
3. Open the resulting website in a clean browser. Check the reference curve and the input status. Test from the deployed origin because providers can change cross-origin access. Keep the private model local.

Treat the site as public unless you have verified access restrictions. A private source repository alone does not guarantee a private site. GitHub project paths on the same host share browser storage. Never put keys, exports, embedded private HTML, model weights or snapshots under `docs/`. The private directory is ignored by Git. Anyone who receives the self-contained HTML can read its model and history. The page contacts the feed operators directly with dates, locations and ordinary network metadata. Its code never posts model weights, forecasts or history.

## What updates at runtime

| Request | Input used | Handling |
|---|---|---|
| [IEX DAM](https://www.iexindia.com/market-data/day-ahead-market/market-snapshot) | 28 complete auctions ending D−1, including price, buy and sell bids, and cleared quantity | A missing or duplicate block prevents a new curve. Previously saved curves remain available. |
| [IEX RTM](https://www.iexindia.com/market-data/real-time-market/market-snapshot) | D−2 plus D−1 blocks ending by 08:00 IST | Later D−1 blocks are excluded. |
| [Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) | GFS at a nominal 72-hour lead, six cities and four renewable sites | Three UTC dates provide two IST days. Temperature, humidity, 80 m wind and shortwave radiation are combined into block features. |
| IEX DAM for delivery day D | Separate check for publication | Any published block prevents issuance. All 96 prices are required to score a day. |

With the model imported, missing weather or RTM invokes the 54-input DAM-only preview. The full model uses 97 inputs. Each model has a ceiling classifier and nine quantile regressors for prices below the ceiling. A numerical JavaScript tree evaluator combines these into unconditional percentiles bounded by ₹0–10/kWh. The chart uses the median. The range is an estimate and coverage can fall below 80%. Price fields are ₹/MWh internally, ₹/kWh in CSV and paise/kWh for errors.

Refresh runs on opening, manually and every 15 minutes while visible. Keep the browser awake in the foreground between **08:00 and 10:00 IST on D−1**. The first fresh full-model run in that window with a successful unpublished-result check is frozen. Fresh refreshes reconcile subsequent actuals, including recent missed results from the 28-day history. Cached snapshots, partial models, replays and late previews cannot enter the on-time score. Device time and local storage are user-controlled. These logs are for personal evaluation. Static hosting cannot run this page on a schedule when the browser is closed.

## Verification and optional private build

Run the public tests with a current Node.js installation.

```sh
node --test tests/engine.test.cjs
```

For the private workflow use an independent working copy. Rebuilding replaces generated private artifacts. With an existing model and snapshot, run `node tools/pack.cjs` to build `private/Gridline.html`. The single file opens directly in a browser, carries an offline snapshot and attempts live refresh. To replace the snapshot, run `node tools/grab.cjs` with curl and network access when all inputs are available.

Training is optional. It needs the separate local research files `../forecasting/data/dam.csv`, `../forecasting/extension/rtm/iex_rtm.csv` and `../forecasting/extension/weather/features.csv`. These are excluded from the source distribution. The builder expects the original frozen dates and schemas. Update the split checks and model version before extending them. Use a little-endian machine, Node.js and an isolated Python environment with NumPy and LightGBM.

```sh
node tools/prepare.cjs
python3 tools/train.py
node tests/parity.cjs
```

The parity test also requires a complete `private/snapshot.json`. It checks both model variants against native predictions and exercises the issue rules. Recreate the private HTML after changing site code or weights. No retraining takes place in the browser.

Market data comes from Indian Energy Exchange. Weather data comes from [Open-Meteo](https://open-meteo.com/) using GFS forecasts, interpolated and aggregated under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Review [provider usage plans](https://open-meteo.com/en/pricing) and IEX terms before broader use or redistribution.
