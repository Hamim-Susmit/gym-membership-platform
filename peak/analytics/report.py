"""Offline operational evaluation. Never queries meals, workout logs or wearable data."""
import argparse
import json
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from collections import Counter, defaultdict

import numpy as np
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import mean_absolute_error, roc_auc_score, brier_score_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

DAY = 86_400_000
EPOCH = date(1970, 1, 1)


def load(path):
    """Read just opaque IDs, UTC days, visit hours and recorded receipt amounts."""
    with sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True) as db:
        visits = [(uid, at // DAY, at // 3_600_000 % 24)
                  for uid, at in db.execute('SELECT uid,arrival FROM visits')]
        receipts = [(uid, at // DAY, cents) for uid, at, cents in
                    db.execute('SELECT uid,paid,cents FROM ledger')]
        demo=False
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings'").fetchone():
            row=db.execute('SELECT demo FROM settings').fetchone()
            demo=bool(row and row[0])
    return visits, receipts, 'Peak demo' if demo else 'Local database'


def synthetic(seed=37):
    """Deterministic engineering fixture. No real gym outcomes are represented."""
    rng = np.random.default_rng(seed)
    visits, receipts = [], []
    for uid in range(600):
        start = int(rng.integers(0, 160))
        until = start + int(rng.exponential(230)) + 7
        frequency = rng.uniform(.03, .55)
        price = int(rng.choice([3900, 6900, 8500]))
        for d in range(start, min(until, 365)):
            if (d-start) % 30 == 0:
                receipts.append((uid, d, price))
            if rng.random() < frequency * (.65 if d % 7 in (2, 3) else 1):
                visits.append((uid, d, int(rng.choice([7, 8, 12, 16, 17, 18, 18, 19]))))
    return visits, receipts, 'Synthetic fixture · simulated days 0–364'


def features(visits, receipts, cutoff):
    """Population = members with a visit or receipt in the last 90 completed days."""
    history = defaultdict(lambda: [91, 0, 0, 0, 0, 91])
    for uid, d, _ in visits:
        age = cutoff - d
        if 1 <= age <= 90:
            h = history[uid]
            h[0] = min(h[0], age)
            h[1] += age <= 14
            h[2] += 14 < age <= 28
            h[3] += 1
    for uid, d, cents in receipts:
        age = cutoff - d
        if 1 <= age <= 90:
            h = history[uid]
            h[4] += cents / 100
            h[5] = min(h[5], age)
    return history


def samples(visits, receipts, cutoff, horizon):
    h = features(visits, receipts, cutoff)
    seen = {u for u, d, _ in visits if cutoff <= d < cutoff+horizon}
    paid = Counter()
    for u, d, cents in receipts:
        if cutoff <= d < cutoff+horizon:
            paid[u] += cents / 100
    return (np.array(list(h.values()), dtype=float),
            np.array([int(u not in seen) for u in h]),
            np.array([paid[u] for u in h]))


def evaluate(visits, receipts, end, horizon):
    # Training targets end before the holdout window begins. No user IDs enter X.
    if end - min([d for _, d, _ in visits] or [end]) < 90 + 2*horizon:
        return {'status': 'Insufficient history'}
    x, y, value = samples(visits, receipts, end-2*horizon, horizon)
    test, actual, revenue = samples(visits, receipts, end-horizon, horizon)
    if min(len(x), len(test)) < 50:
        return {'status': 'Fewer than 50 eligible records per snapshot'}
    if horizon == 28:
        if len(set(y)) < 2 or len(set(actual)) < 2:
            return {'status': 'One outcome class only'}
        model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500))
        probs = model.fit(x, y).predict_proba(test)[:, 1]
        return {'status': 'Evaluated', 'train_n': len(x), 'test_n': len(test),
                'no_visit_rate': round(float(actual.mean()), 4),
                'roc_auc': round(float(roc_auc_score(actual, probs)), 4),
                'recency_only_auc': round(float(roc_auc_score(actual, test[:, 0])), 4),
                'brier_score': round(float(brier_score_loss(actual, probs)), 4)}
    model = make_pipeline(StandardScaler(), Ridge(alpha=10))
    pred = np.maximum(0, model.fit(x, value).predict(test))
    return {'status': 'Evaluated', 'train_n': len(x), 'test_n': len(test),
            'gross_receipts_mae_usd': round(float(mean_absolute_error(revenue, pred)), 2),
            'training_mean_mae_usd': round(float(np.abs(revenue-value.mean()).mean()), 2)}


def forecast(visits, end):
    counts = Counter(d for _, d, _ in visits if d < end)
    if not counts or end - min(counts) < 56:
        return {'status': 'Need 56 completed days'}
    def weekly(d):
        return sum(counts[d-7*k] for k in range(1, 5)) / 4
    days = list(range(end-28, end))
    mae = lambda predict: float(np.mean([abs(predict(d)-counts[d]) for d in days]))
    smooth, simple = mae(weekly), mae(lambda d: counts[d-7])
    return {'four_week_mae': round(smooth, 2), 'previous_week_mae': round(simple, 2),
            'selected': 'four_week_mean' if smooth < simple else 'previous_week',
            'next_seven_daily_arrivals': [round(weekly(d) if smooth < simple else counts[d-7])
                                          for d in range(end, end+7)]}


def report(visits, receipts, end, source):
    visits = [x for x in visits if x[1] < end]
    receipts = [x for x in receipts if x[1] < end]
    groups = Counter()
    for gap, recent, previous, count, amount, _ in features(visits, receipts, end).values():
        segment = ('No recent visit' if gap > 28 else 'Frequent' if recent >= 6
                   else 'Slowing' if recent < previous else 'Occasional')
        groups[segment] += 1
    cohorts, seen = defaultdict(set), defaultdict(set)
    for uid, d, _ in sorted(visits, key=lambda x: x[1]):
        seen[uid].add(d)
    for uid, days in seen.items():
        first = min(days)
        if first+56 <= end:
            cohorts[first//28].add(uid)
    rates = []
    for k, members in sorted(cohorts.items()):
        if len(members) < 5:
            continue
        returning = sum(any(28 <= d-min(seen[u]) < 56 for d in seen[u]) for u in members)
        rates.append({'first_visit_period': k, 'eligible': len(members),
                      'return_days_28_to_55': round(returning/len(members), 3)})
    return {'source': source, 'completed_days_before_utc_day': end,
            'observations': {'visits':len(visits),'sales':len(receipts)},
            'segments': dict(groups), 'retention_by_28_day_period': rates,
            'no_visit_next_28_days': evaluate(visits, receipts, end, 28),
            'gross_sales_next_90_days': evaluate(visits, receipts, end, 90),
            'arrival_forecast': forecast(visits, end)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--database', type=Path)
    parser.add_argument('--as-of', type=date.fromisoformat)
    args = parser.parse_args()
    if args.database and not args.as_of:
        parser.error('Pass the first excluded UTC day using --as-of YYYY-MM-DD')
    visits, receipts, source = load(args.database) if args.database else synthetic()
    end = (args.as_of - EPOCH).days if args.database else 365
    print(json.dumps(report(visits, receipts, end, source), indent=2))

