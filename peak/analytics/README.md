# Offline operations analysis

Run inside peak/analytics with Python 3.11+ in an isolated environment.

```sh
python -m pip install -r requirements.txt
python -m unittest
python report.py
# To analyze an authorized SQLite copy, provide the first excluded UTC date.
python report.py --database ../demo.sqlite --as-of 2026-12-17
```

The default run simulates 600 membership histories over 365 days. The checked-in fixture.json is a reproducibility example only. It measures performance on generated observations and cannot support real-world claims. No private dataset is included. The SQLite mode opens the file read-only and selects IDs, visit times and gross payment amounts. It does not use names, body weight, meals, workout journals or device data. Never commit output derived from real customers.

## How to read the report

- Use the 90-day segments for descriptive review. They classify recent frequency and slowing attendance. A missing visit does not prove cancellation.
- Return rates count a visit from day 28 through 55 after the first observed visit. Only customers with a complete follow-up window are eligible. First-visit periods are 28-day blocks since the Unix epoch. Small groups below five are omitted.
- Logistic regression estimates no visit over 28 days. The synthetic example's recency-only ranking beats the fitted model. Keep the baseline until a model validates on representative history. No one is automatically targeted.
- Ridge regression estimates the next 90 days of gross payments. This excludes refund adjustments and does not estimate lifetime value. Compare error against using the training mean.
- Daily check-ins use the lower-error weekday baseline on a rolling 28-day comparison. The seven numbers begin on the cutoff date. Days without records count as zero, so missing data can distort the estimate. The results predict arrivals, not concurrent occupancy.
- Predictors use only days before each cutoff. Training labels end before holdout scoring starts. Members can appear at both dates, but identifiers are excluded from the model. A single holdout and simulated behavior cannot establish generalization. Require complete historical coverage and repeated temporal evaluation before using scores in operations.

The app's two-week starter dataset is intentionally too short for model evaluation. Inadequate samples produce explicit status messages.

## Synthetic benchmark suite

Run `python benchmarks.py` for deterministic, offline experiments. No customer data is read. The data-generating process is deliberately simple and the models can learn its assumptions. Results below are engineering checks for seed 2026. They provide no evidence of performance at an operating gym.

| Holdout target | Model | Baseline | Metric |
| --- | ---: | ---: | --- |
| Cancellation next month | 0.738 | 0.729 | Logistic AUC vs recency |
| Remaining gross receipts, capped at 24 months | $425.05 | $543.67 | Ridge MAE vs training mean |
| Peak simultaneous visitors | 5.48 | 8.32 | Daily MAE vs prior week |
| Machine claims | 5.84 | 8.04 | Daily MAE vs prior week |
| Gross revenue | $85.43 | $121.33 | Daily MAE vs prior week |

The first 4,000 synthetic accounts train the models. The last 2,000 evaluate them. Simulated membership cancellations are explicit outcomes, independent of the inactivity model in report.py. Remaining receipts exclude costs, discounting and margin. RFM K-means uses training-standardized recency, frequency and spending. The one-centroid comparison is descriptive because extra clusters can mechanically reduce distance.

Operational models use ridge with a trend and weekday indicators, refit for each of four successive weekly holdouts. Each baseline repeats the previous week. A separate simulated retention trial randomizes 16,000 contacts with equal assignment probability. Two logistic regressions fit the first 10,000 outcomes by treatment group. The highest estimated uplift quarter of the remaining 6,000 is evaluated with inverse propensity weighting. Random selection is represented by the whole holdout average effect. The reported standard error covers the selected sample only. Selection and campaign performance require validation on an independent, consented trial before use. No messages are sent.
