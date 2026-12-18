"""Deterministic synthetic experiments. No access to member records."""
import json

import numpy as np
from sklearn.cluster import KMeans
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import mean_absolute_error, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def value_error(y, estimate, reference):
    return {'mae': float(mean_absolute_error(y, estimate)),
            'baseline_mae': float(mean_absolute_error(y, reference))}


def member_experiment(rng):
    # Separate members in chronological acquisition cohorts. Each row is a
    # snapshot before any outcome or assignment. Labels are fully observed.
    n, cut = 6000, 4000
    recency = rng.exponential(10, n).clip(0, 60)
    frequency = rng.poisson(10 * np.exp(-recency / 24))
    price = rng.choice([39, 69, 99], n)
    past_spend = price * rng.integers(1, 7, n)
    x = np.column_stack([recency, frequency, past_spend, price])
    monthly_hazard = 1 / (1 + np.exp(2.8 - .06 * recency + .12 * frequency - .008 * price))
    # Target is remaining receipts before cancellation or the 24-month cap.
    remaining = rng.geometric(monthly_hazard) - 1
    cancels = remaining == 0
    value = price * remaining.clip(max=24)
    model = make_pipeline(StandardScaler(), LogisticRegression()).fit(x[:cut], cancels[:cut])
    probability = model.predict_proba(x[cut:])[:, 1]
    regression = make_pipeline(StandardScaler(), Ridge()).fit(x[:cut], value[:cut])
    pred = regression.predict(x[cut:]).clip(0, 24 * price[cut:])
    rfm = StandardScaler().fit(x[:cut, :3])
    groups = KMeans(n_clusters=4, n_init=10, random_state=9).fit(rfm.transform(x[:cut, :3]))
    holdout = rfm.transform(x[cut:, :3])
    distances = groups.transform(holdout)
    return {
        'cancellation_next_month': {
            'auc': float(roc_auc_score(cancels[cut:], probability)),
            'recency_auc': float(roc_auc_score(cancels[cut:], recency[cut:]))},
        'remaining_24_month_gross_usd': value_error(
            value[cut:], pred, np.full(n-cut, value[:cut].mean())),
        'rfm': {'sizes': np.bincount(groups.predict(holdout), minlength=4).tolist(),
                'mean_squared_distance': float(np.mean(distances.min(axis=1)**2)),
                'one_centroid_distance': float(np.mean(np.sum(holdout**2, axis=1)))}
    }


def operations(rng):
    # Four weekly disjoint test blocks. Each forecast uses only preceding weeks.
    days = np.arange(364)
    weekday = (days % 7 < 5).astype(float)
    peak = rng.poisson(26 + 12 * weekday + days / 30)
    claims = rng.poisson(peak * .6)
    receipts = rng.gamma(4, 45, len(days)) + 28 * weekday + days * .6
    result = {}
    for key, y in [('peak_concurrent_people', peak), ('equipment_claims', claims),
                   ('daily_gross_usd', receipts)]:
        x = np.column_stack([days, np.eye(7)[days % 7]])
        forecasts, naive = [], []
        for start in range(len(y)-28, len(y), 7):
            fit = Ridge().fit(x[:start], y[:start])
            forecasts.extend(fit.predict(x[start:start+7]).clip(min=0))
            naive.extend(y[start-7:start])
        result[key] = value_error(y[-28:], forecasts, naive)
    return result


def campaign(rng):
    # Separate randomized trial. Both groups have known propensity 0.5.
    n, cut = 16000, 10000
    x = rng.normal(size=(n, 2))
    treatment = rng.integers(0, 2, n)
    log_odds = .3 + x[:, 0] + treatment * (.1 + .9 * x[:, 1])
    returned = rng.random(n) < 1 / (1 + np.exp(-log_odds))
    def score(group):
        mask = treatment[:cut] == group
        fit = LogisticRegression().fit(x[:cut][mask], returned[:cut][mask])
        return fit.predict_proba(x[cut:])[:, 1]
    uplift = score(1) - score(0)
    selected = uplift.argsort()[-(n-cut)//4:]
    effect = 2 * (2*treatment[cut:]-1) * returned[cut:]
    return {'targeted_quarter_itt': float(effect[selected].mean()),
            'targeted_standard_error': float(effect[selected].std(ddof=1)/np.sqrt(len(selected))),
            'random_quarter_expected_itt': float(effect.mean())}


def run(seed=2026):
    rng = np.random.default_rng(seed)
    return {'source': 'Synthetic only', 'seed': seed, **member_experiment(rng),
            'weekly_backtests': operations(rng), 'retention_experiment': campaign(rng)}


if __name__ == '__main__':
    print(json.dumps(run(), indent=2))
