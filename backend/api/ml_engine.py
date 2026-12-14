import numpy as np
from sklearn.ensemble import RandomForestClassifier

# Spatio-Temporal Risk Training Dataset
# Features: [hour_of_day (0-23), day_of_week (0-6), past_incident_density (0-12), street_lighting_level (0-10), crowd_density (0-10)]
# Labels: 0 (SAFE), 1 (MODERATE), 2 (UNSAFE / HIGH_RISK)


def _build_training_data():
    """Construct a calibrated spatio-temporal dataset covering day, evening, and night risk regimes."""
    rows = []
    labels = []

    # 0 = SAFE: Daytime / well-lit populated areas with low incident counts
    for hr in [8, 10, 12, 14, 16, 17, 18]:
        for inc in [0, 1, 2]:
            for light in [7, 9]:
                for crowd in [6, 8]:
                    rows.append([hr, (hr + inc) % 7, inc, light, crowd])
                    labels.append(0)

    # 1 = MODERATE: Evening transition, moderate incident density, or low crowd at dusk
    moderate_samples = [
        [19, 1, 2, 6, 5], [20, 2, 3, 5, 4], [21, 4, 3, 5, 4], [21, 5, 4, 4, 3],
        [22, 0, 2, 5, 4], [22, 1, 3, 5, 2], [20, 6, 4, 5, 5], [18, 3, 5, 6, 4],
        [15, 2, 5, 7, 5], [13, 4, 4, 8, 4], [6, 1, 3, 4, 3], [5, 5, 2, 4, 3],
        [22, 4, 2, 5, 3], [21, 0, 4, 4, 4], [19, 5, 4, 5, 3], [23, 2, 2, 5, 3],
    ]
    for r in moderate_samples:
        rows.append(r)
        labels.append(1)

    # 2 = UNSAFE: Late night deserted areas, dark corridors, or high incident hotspots
    unsafe_samples = [
        [23, 5, 5, 3, 1], [23, 6, 7, 2, 1], [0, 4, 4, 2, 1], [0, 6, 6, 2, 0],
        [1, 5, 9, 1, 0], [1, 2, 4, 2, 1], [2, 3, 8, 2, 0], [2, 5, 3, 2, 1],
        [3, 1, 6, 1, 0], [3, 6, 5, 2, 1], [4, 4, 4, 2, 1], [22, 5, 7, 3, 2],
        [21, 6, 8, 2, 2], [19, 4, 9, 3, 2], [14, 3, 8, 6, 2], [16, 5, 9, 5, 3],
        [2, 4, 2, 2, 1], [1, 0, 2, 2, 1], [0, 3, 3, 2, 1], [23, 4, 4, 3, 2],
    ]
    for r in unsafe_samples:
        rows.append(r)
        labels.append(2)

    return np.array(rows, dtype=np.float32), np.array(labels, dtype=np.int32)


X_train, y_train = _build_training_data()
model = RandomForestClassifier(n_estimators=50, max_depth=8, random_state=42)
model.fit(X_train, y_train)


def predict_safety_score(hour, day_of_week, incident_count, lighting_score=5, crowd_score=3):
    """Predict neighborhood safety level and monotonic risk probability."""
    sample = np.array([[hour, day_of_week, incident_count, lighting_score, crowd_score]], dtype=np.float32)
    pred = int(model.predict(sample)[0])
    probs = model.predict_proba(sample)[0]

    levels = {0: 'SAFE', 1: 'MODERATE', 2: 'UNSAFE'}
    # Expected severity across classes [0, 1, 2] -> smooth score from 10 to 96
    expected_severity = float(probs[1]) * 0.5 + float(probs[2]) * 1.0
    calculated_score = int(round((1.0 - expected_severity) * 100.0))

    return {
        "safety_level": levels[pred],
        "safety_score_pct": max(10, min(calculated_score, 96)),
        "risk_probability": round(float(probs[2]), 3) if len(probs) > 2 else 0.1,
        "model_used": "RandomForestClassifier (n_estimators=50)",
    }
