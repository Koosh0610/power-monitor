# Gridline • India day-ahead power monitor

Gridline forecasts the national IEX conventional day-ahead clearing price for all 96 quarter-hours of tomorrow in Indian Standard Time. Open **Forecast** to inspect a curve or export CSV. **Performance** keeps on-time runs, late previews and retrospective tests separate. **Data sources** shows availability, links to the public ensemble, and exports the browser's forecast log.

## Run the site

Serve only the static directory from this repository.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open [the local site](http://127.0.0.1:8000/) or [the live monitor](https://koosh0610.github.io/power-monitor/). The browser automatically loads the [regional model](docs/model/regional-v1.json.gz) and computes all 96 prices from the available inputs. The compressed file is about 10 MB. It contains the selected LightGBM and transformer weights, upstream coefficients, normalization and calendar data, 305 days of derived matching inputs, and aggregate backtest scores. Raw snapshots, personal browser logs and the full historical forecast archive are excluded.

## Live model comparison

[Performance → Scheduled forecasts](https://koosh0610.github.io/power-monitor/#performance) opens with the comparison. **Gridline v1** is the regional ensemble, **v2** the regional trial 434 LightGBM, and **v3** the ordinary-input Kumo Large blend with two tree fits, similar auctions and daily correction. Choose the delivery date on Forecast to compare quarter-hour curves. Use the switches above the chart to control each line and its block price. The browser remembers your settings.

The [additional models](docs/model/challengers-v1.json.gz) add about 1.4 MB compressed to the page. JavaScript runs v1, the three new tree fits, matching, blending and correction. The scheduled workflow fetches the pinned NVIDIA checkpoint from Hugging Face and computes the Kumo component on CPU. The browser uses those 96 Kumo values to reproduce the v3 calculation. There is no client installation. [Model definitions and export instructions](tools/RACE.md)

**Export comparison** downloads one row per matched delivery date, including timestamps, errors, bias and RMSE. A pending row has blank scores. A matched date requires all three on-time versions and 96 published clearing prices to enter the ranking. The daily winner has the lowest MAE, with no wins assigned on ties. Performance also shows separate v1 history. The three versions remain fixed during the experiment. The correction learns only from past matched days. Historical v1 backtests and development scores for the two challengers cover different periods and cannot be ranked together.

## Daily forecast and errors

[Scheduled performance](https://koosh0610.github.io/power-monitor/#performance) · [Data sources](https://koosh0610.github.io/power-monitor/#sources) · [Workflow runs](https://github.com/Koosh0610/power-monitor/actions/workflows/daily.yml)

| IST on the day before delivery | Operation |
|---|---|
| 08:15, 08:45, 09:15, 09:35 | Save the first complete on-time ensemble forecast before results are available. The deadline is 10:00. |
| 15:45, 17:45, 20:45 | Check IEX for all 96 actuals, score the locked forecast and reconcile pending dates. |

These are scheduled starts. GitHub queues, publication timing and the public feed cache can delay results. Look around 10:00 for the next-day forecast and 16:00 for the first error check. The browser can be closed. GitHub Actions publishes new forecast curves, derived matching state and summary errors on a separate daily branch. The page prioritizes those locked curves. The job uses the built-in repository token. It does not need a personal access token. As with any scheduled job, monitor failures and periods of inactivity.

The **Scheduled forecasts** view reports MAE, RMSE and signed bias in paise/kWh. Choose a date for its forecast and available actuals. Raw actuals are queried from IEX in the browser for recent days. Use **Historical backtest** to see separate retrospective results. The main 488-day MAE was 41.16, followed by 40.41 on 53 later days. Neither value measures live accuracy. Missing forecasts, delayed previews and reconstructions never enter the scheduled series.

### Recovery for delayed jobs

[Check scheduled updates](https://github.com/Koosh0610/power-monitor/actions/workflows/watch.yml) runs on GitHub-hosted runners. It uses the current IST clock and the published data to decide whether to start the daily forecast or the Pages build. The check can start up to five minutes early and wait for a slot. Later checks catch up on missing work. Active and recent runs suppress duplicate requests. The workflow uses GitHub’s temporary repository token and needs no computer or browser left running.

Morning recovery stops at 09:58 IST. Each forecast still has to finish before 10:00 IST to qualify. The watcher checks for a fresh Pages build from 10:12 and again from 11:42. If tomorrow’s 96 Arborum prices are missing after 10:35, it can retry until 13:00. Pending auction scores get additional checks until 23:15. A visible dashboard polls for updates once a minute during release windows. The time under the chart shows when the build checked Arborum, separately from Arborum’s own issue time.

Both workflows share [GitHub’s scheduler](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), which can delay or drop jobs. To check immediately, select **Run workflow** on **main** in the backup workflow. It checks only the active windows. To refresh the comparison directly at any time, run **Publish market monitor**.

### Independent morning trigger (optional)

A free [cron-job.org](https://cron-job.org/en/) job can dispatch the existing GitHub check without migrating Pages or model inference. This is a setup guide. A scheduler account and a dedicated secret are required.

1. In the external scheduler choose Asia/Kolkata. Run at minutes 15, 30 and 45 of hours 08 and 09 every day. Those six attempts give the 10:00 deadline a buffer. The equivalent cron expression in IST is `15,30,45 8,9 * * *`.
2. POST to `https://api.github.com/repos/Koosh0610/power-monitor/actions/workflows/watch.yml/dispatches` with JSON body `{"ref":"main"}`.
3. Set `Content-Type` to `application/json`, `Accept` to `application/vnd.github+json` and `Authorization` to `Bearer <dedicated-token>`. Use a new expiring fine-grained token scoped to this repository with [Actions write access](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event). Keep it only in the scheduler's private configuration. Never include a token in a URL, a public file, or a run log.
4. Enable failure notifications. Verify that the backup workflow started and that the **daily** branch has a complete triple. A successful POST confirms dispatch only. GitHub runner availability and upstream data can still delay completion.

## DAM display

Gridline forecasts conventional DAM only. The market view shows 96 quarters of an IST delivery day. The chart, block readout and price CSV show point forecasts. The line switches have no effect on scoring.

### Day accuracy

Select a delivery date on Forecast to see accuracy and MAE for each available Gridline forecast and Arborum. The same 96 IEX clearing prices are used for every model. Day accuracy equals 100% minus mean absolute percentage error (MAPE). Each quarter-hour has equal weight. The percentage is calculated before display rounding. MAE is in paise/kWh.

This calculation reproduced [Arborum’s public DAM scores](https://power.arborum.ai/markets/) for all six settled dates from 19 to 24 December 2026. The comparison feed rounds forecasts to ₹0.01/MWh, so the last digit can differ. The observed days had positive prices. Gridline leaves accuracy blank for any day with a zero clearing price and still reports MAE. Large relative errors can produce negative accuracy. Low prices have a strong influence, so scheduled model rankings continue to use MAE.

Pending means the complete result is unavailable. No forecast means there is no corresponding prediction to score. Preview and replay rows are labeled and excluded from live rankings. Performance and its CSV exports retain the daily accuracy for scheduled Gridline models. Arborum is only compared on the recent Forecast view.

## Market overlays

Select **Today** or **Tomorrow** in Forecast. Green is v1, dotted blue is v2, solid violet is v3, navy is the IEX clearing price and dashed orange with diamond markers is the public [Arborum Labs DAM forecast](https://power.arborum.ai/markets/). All curves use the same 96 IST intervals. Hover over a series in the legend or use Tab to highlight it. Click to toggle visibility. The slider selects a block. Daily MAE uses paise/kWh regardless of display units. A Gridline **Replay** is reconstructed with currently available inputs and can contain revisions. Use Scheduled forecasts for prospective evaluation.

[Publish market monitor](https://github.com/Koosh0610/power-monitor/actions/workflows/monitor.yml) runs on main pushes and at approximately 00:12, 10:12, 11:42 and 16:12 IST. It reads only dates listed as open, today or next on Arborum’s public dashboard. This optional third-party comparison has no role in training, inference or scheduled scoring. It can disappear if access, availability or format changes. The page drops comparisons older than 30 hours. No redistribution license was located. Check with Arborum before further reuse.

The Pages build checks the last seven displayed dates. After each delivery’s cutoff it fills missing v2 and v3 curves using the same LightGBM fits and verified Kumo Large checkpoint. The correction uses only matched errors recorded by the original cutoff. The first available comparison is retained across builds while it remains in the rolling feed. Issued forecasts always take priority. A late preview means the build saw no IEX prices at generation time. A replay may use revised inputs. Neither enters the daily issue record, training history or scheduled rankings.

The build generates comparison.json and recent.json under docs. For local previews run `node tools/compare.cjs` and `node tools/recent.cjs` for v1. The two-stage workflow in monitor.yml adds the challengers. Intermediate model inputs stay in temporary runner storage.

## GitHub Pages

1. Review `git ls-files` and the history before pushing to a repository you control. Keep all private files out of Git. The public root is **docs/**. Relative asset URLs support project subpaths.
2. In **Settings → Pages**, select **GitHub Actions** and run **Publish market monitor** on **main**. See the [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
3. Open the resulting website in a clean browser. Check the regional ensemble curve and the input status. Test from the deployed origin because providers can change cross-origin access. Keep personal logs local.

Treat the site as public unless you have verified access restrictions. A private source repository alone does not guarantee a private site. GitHub project paths on the same host share browser storage. Never put keys, exports, embedded private HTML or raw snapshots under `docs/`. The private directory is ignored by Git. Anyone who receives the self-contained HTML can read its model and history. The page contacts the feed operators directly with dates, locations and ordinary network metadata. Its code never posts model weights, forecasts or history.

## Regional ensemble

The browser runs the selected research models entirely on the device. The point forecast averages the LightGBM ceiling model and a three-seed mean of transformer prices. Each network has two residual convolutions followed by four attention layers. The 12 conditional quantiles and networks use 146 features. The ceiling classifier uses the first 113. The chart band and ceiling probability are specific to LightGBM. The saved CSV shows both component prices for new full runs. Private historical archive entries retain the ensemble point and ceiling probability.

The feature builder uses 300 prior days of same-block comparisons and up to 180 earlier daily shapes. It reconstructs demand for 32 reporting groups, five regional evening peaks, wind and solar profiles and regional net load. Three additional weather requests use archived forecasts at nominal 48 and 72 hour leads. These are cached by delivery day in the tab. Grid inputs include the daily, state and SCADA CSVs from [Grid-Sentinel](https://github.com/Deducinnamoroll/Grid-Sentinel/tree/main/Dataset). The page fetches them when its local history lacks the required D−3 date. It excludes newer reports from features. Each grid refresh can transfer about 19 MB before compression. GRID-INDIA data via Deducinnamoroll is normalized, aggregated and transformed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

The hosted model starts with a frozen set of matching vectors. The public daily record extends it as new data arrives. The browser also saves new inputs in IndexedDB and can recover up to 14 missed days. Longer gaps or dates beyond the included calendar require refreshing the historical inputs. A missing report triggers a warning and the public site can show a same-block reference from one, two and seven days earlier. Only complete regional forecasts count. The separate offline build also contains smaller portable fallback models.

## Scheduled market data

GitHub Actions uses the public IEX feeds first. If they are unavailable, the collection steps can use the free [GridMap API](https://gridmap.in/docs/iex-dam-list) with the repository secret `GRIDMAP_API_KEY`. The browser continues to use public feeds. No key is included in Pages.

The fallback reads seven complete DAM days and two RTM dates. For lags 8–28 the model only needs prices, recovered from the existing matching history. Missing inputs prevent issuance. The issue and lock steps check that the target auction is still uncleared. Delayed results are scored on a later run. The separate `daily/recent.json` recovery file can supply labeled replays and never enters scheduled scoring.

## What updates at runtime

| Request | Input used | Handling |
|---|---|---|
| [IEX DAM](https://www.iexindia.com/market-data/day-ahead-market/market-snapshot) | 28 complete auctions ending D−1, including price, buy and sell bids, and cleared quantity | A missing or duplicate block prevents a new curve. Previously saved curves remain available. |
| [IEX RTM](https://www.iexindia.com/market-data/real-time-market/market-snapshot) | D−2 plus D−1 blocks ending by 08:00 IST | Later D−1 blocks are excluded. |
| [Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) | GFS at a nominal 72-hour lead, six cities and four renewable sites | Three UTC dates provide two IST days. Temperature, humidity, 80 m wind and shortwave radiation are combined into block features. |
| IEX DAM for delivery day D | Separate check for publication | Any published block prevents issuance. All 96 prices are required to score a day. |

The optional private portable fallback uses 97 inputs. Missing base weather or RTM invokes the 54-input DAM-only preview. Each portable model has a ceiling classifier and nine quantile regressors for prices below the ceiling. A numerical JavaScript tree evaluator combines these into unconditional percentiles bounded by ₹0–10/kWh. The chart uses the median. Price fields are ₹/MWh internally, ₹/kWh in CSV and paise/kWh for errors.

The page refreshes every 15 minutes while visible, on opening and on demand. Browser records are local and separate from the shared daily job. Model predictions use an assumed ₹10/kWh ceiling. Verify market rules, data rights and accuracy before operational use.

## Verification and optional private build

Run the public tests with a current Node.js installation.

```sh
node --test tests/engine.test.cjs tests/published.cjs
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


### Rebuilding the regional model bundle

Keep the original research tree alongside this repository. The export script uses the saved discovery checkpoints, classifier, quantile files, research CSVs and upstream training recipes. Use the original research Python environment including pandas, holidays, LightGBM, scikit-learn and safetensors. If present, the portable model is embedded as a fallback. The dated market and regional snapshot must have matching coverage. The online browser can extend recent history beyond the offline snapshot.

```sh
python3 tools/ensemble.py
node tests/pair.cjs
node tools/grab.cjs
node --test tests/engine.test.cjs tests/published.cjs tests/live-pair.cjs
node tools/pack.cjs
```

The parity test needs the two temporary binary arrays generated by the exporter. The snapshot step needs public feeds and locally available grid history for that date. Rebuild only in a working copy. Preserve historical issue files. The scripts are scoped to the frozen research panel. They do not install a scheduler.

To regenerate the compressed public model from an authorized copy of the selected private model, run `node tools/public-model.cjs`. Verify the allowlisted fields and benchmark before release. The public release omits the private fallback and raw grid extracts.
