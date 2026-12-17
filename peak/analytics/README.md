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
