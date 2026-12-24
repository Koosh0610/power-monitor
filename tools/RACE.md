# Gridline DAM comparison, version dam-01

All three forecasts target the same 96 national IEX DAM blocks. The existing daily job records v1 first, so a checkpoint outage leaves v1 running. It attempts the challengers using the same pre-auction inputs. If retried, the job first checks that v1 matches the earlier issued curve to within 0.000001 INR/MWh per output. The job rechecks IEX and the 10:00 IST deadline before locking v2 and v3. Only complete scheduled triples count in the matched comparison.

* **v1** is the existing regional ceiling-aware tree and three-transformer ensemble.
* **v2** is the regional configuration of trial 434, a 160-round, 64-leaf LightGBM with 367 extra training days and feature sampling seed 93.
* **v3** is the ordinary-input version of the daily-corrected research blend. It assigns 40% each to two trial 200 trees with different training histories and 20% to Kumo Large. Starting at 10:00 IST delivery, seven matching auctions supply 10% of the final price. The rolling correction uses each of the prior 56 days' median raw errors by time and forecast-price group. It requires 48 matching blocks, adjusts by half the median across days and limits the change to ±200 INR/MWh. It starts with an empty live record.

The exports freeze all fits, the monthly Kumo context and auction lookup at the last development cutoff, 30 June 2025. Training starts 1 May 2023 for the short model and 29 April 2022 for the long models. Monthly and quarterly refits were part of development. They are not automated for this fixed comparison. Only incoming features and the rolling error summaries update. A retrained model requires a new comparison ID.

## Inference and data

The page uses the v1 input builder. JavaScript evaluates v2, both v3 trees, auction matches and the correction. Python runs [NVIDIA Kumo-Tabular Large](https://huggingface.co/nvidia/Kumo-Tabular/tree/42d43f72723557a6efef7c52318a3833a8c99452) with [Structured Data Models](https://github.com/NVIDIA/structured-data-models) in Actions, using a pinned revision and SHA-256. The page uses the issued 96 Kumo values. Missing Kumo predictions leave the comparison pending. The browser does not download the 863 MB checkpoint. The issue history records model outputs and daily grouped error summaries.

The additional model files include the numerical 42-day, 40-feature Kumo reference context with residual targets and a nearest-neighbour index of lag price, bid imbalance and price changes. They are derived from the public market and regional inputs listed in the repository README. The research database, raw response files and held-out evaluation panel are excluded. To refit from the original local project, use the research Python environment and run `python tools/fit_race.py ../forecasting /path/to/ongoing`. This is a one-off export. The script checks the last archived development folds before fitting through the cutoff.
