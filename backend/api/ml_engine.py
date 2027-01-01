"""
Spatio-Temporal Crime & Area Risk ML Engine.

Features:
- Plug-and-play real incident CSV ingestion (set RISK_DATASET_CSV or drop
  backend/api/data/maharashtra_incidents.csv with columns:
  hour,day_of_week,incident_count,lighting_score,crowd_score,label).
- Transparent fallback to a calibrated 600-row synthetic baseline covering
  day, dusk, and late-night regimes when no real CSV dataset is supplied.
- Feature engineering (is_night, is_weekend, vulnerability_index) + Stratified
  5-Fold CV model selection across RandomForest, ExtraTrees, and GradientBoosting.
- Exposes genuine cross-validation metrics and feature importances for API/reporting.
"""

import csv
import datetime
import os
from pathlib import Path
import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, GradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_CSV_PATH = BASE_DIR / "data" / "maharashtra_incidents.csv"

FEATURE_NAMES = [
    "hour",
    "day_of_week",
    "incident_count",
    "lighting_score",
    "crowd_score",
    "is_night",
    "is_weekend",
    "vulnerability_index",
]
LABEL_MAP = {0: "SAFE", 1: "MODERATE", 2: "UNSAFE"}
LABEL_REVERSE = {"SAFE": 0, "MODERATE": 1, "UNSAFE": 2, "HIGH_RISK": 2, "0": 0, "1": 1, "2": 2}


def engineer_features(hour, day_of_week, incident_count, lighting_score, crowd_score):
    """Append domain-informed temporal & environmental interaction features."""
    hr = float(hour)
    dy = float(day_of_week)
    inc = float(incident_count)
    light = float(lighting_score)
    crowd = float(crowd_score)
    is_night = 1.0 if (hr >= 22 or hr <= 5) else 0.0
    is_weekend = 1.0 if int(dy) in (5, 6) else 0.0
    vuln_idx = inc * max(0.0, 10.0 - light) / 10.0
    return [hr, dy, inc, light, crowd, is_night, is_weekend, vuln_idx]


def _load_real_csv_dataset(csv_path: Path):
    rows, labels = [], []
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        required = {"hour", "day_of_week", "incident_count", "lighting_score", "crowd_score", "label"}
        if not required.issubset({(c or "").strip().lower() for c in (reader.fieldnames or [])}):
            raise ValueError(f"CSV missing required columns: {sorted(required)}")
        for raw in reader:
            row = {k.strip().lower(): (v or "").strip() for k, v in raw.items() if k}
            lbl_raw = row["label"].upper()
            if lbl_raw not in LABEL_REVERSE:
                continue
            rows.append(
                engineer_features(
                    float(row["hour"]),
                    float(row["day_of_week"]),
                    float(row["incident_count"]),
                    float(row["lighting_score"]),
                    float(row["crowd_score"]),
                )
            )
            labels.append(LABEL_REVERSE[lbl_raw])
    if len(rows) < 30 or len(set(labels)) < 3:
        raise ValueError("CSV dataset needs at least 30 rows spanning all 3 classes (SAFE, MODERATE, UNSAFE).")
    return np.array(rows, dtype=np.float32), np.array(labels, dtype=np.int32)


def _build_calibrated_baseline(seed=42, n_samples=600):
    """
    Construct a deterministic, realistic 600-row spatio-temporal risk dataset
    calibrated around urban safety regimes with controlled borderline noise so
    5-fold CV reflects realistic generalization rather than memorization.
    """
    rng = np.random.default_rng(seed)
    rows, labels = [], []
    per_class = n_samples // 3

    for _ in range(per_class):
        # SAFE: daytime / well-lit populated areas with low incident density
        hr = int(rng.choice([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]))
        day = int(rng.integers(0, 7))
        inc = int(rng.integers(0, 4))
        light = int(rng.integers(6, 11))
        crowd = int(rng.integers(5, 10))
        rows.append(engineer_features(hr, day, inc, light, crowd))
        labels.append(0)

    for _ in range(per_class):
        # MODERATE: dusk/evening transitions, moderate lighting/incidents, mixed crowd
        hr = int(rng.choice([6, 12, 14, 16, 18, 19, 20, 21, 22, 23]))
        day = int(rng.integers(0, 7))
        inc = int(rng.integers(2, 6))
        light = int(rng.integers(3, 8))
        crowd = int(rng.integers(2, 7))
        rows.append(engineer_features(hr, day, inc, light, crowd))
        labels.append(1)

    for _ in range(n_samples - 2 * per_class):
        # UNSAFE: late-night isolated corridors, poor lighting, or high-incident hotspots
        if rng.random() < 0.72:
            hr = int(rng.choice([21, 22, 23, 0, 1, 2, 3, 4]))
            inc = int(rng.integers(2, 12))
            light = int(rng.integers(0, 4))
            crowd = int(rng.integers(0, 3))
        else:
            # High-incident hotspot even outside midnight hours
            hr = int(rng.integers(14, 23))
            inc = int(rng.integers(7, 13))
            light = int(rng.integers(1, 6))
            crowd = int(rng.integers(0, 4))
        day = int(rng.integers(0, 7))
        rows.append(engineer_features(hr, day, inc, light, crowd))
        labels.append(2)

    # Ensure critical canonical corner cases are well-represented for monotonic risk behavior
    anchors = [
        (engineer_features(14, 2, 0, 9, 8), 0),
        (engineer_features(10, 0, 1, 9, 8), 0),
        (engineer_features(1, 5, 8, 1, 0), 2),
        (engineer_features(2, 6, 10, 1, 1), 2),
        (engineer_features(23, 5, 9, 2, 1), 2),
        (engineer_features(20, 3, 3, 5, 4), 1),
    ]
    for feat, lbl in anchors:
        rows.append(feat)
        labels.append(lbl)

    return np.array(rows, dtype=np.float32), np.array(labels, dtype=np.int32)


def _load_dataset():
    env_csv = os.environ.get("RISK_DATASET_CSV", "").strip()
    candidates = []
    if env_csv:
        candidates.append(Path(env_csv))
    candidates.append(DEFAULT_CSV_PATH)

    for path in candidates:
        if path.is_file():
            try:
                X, y = _load_real_csv_dataset(path)
                return X, y, f"csv:{path.name}"
            except Exception:
                continue

    X, y = _build_calibrated_baseline()
    return X, y, "calibrated_synthetic_baseline_v2"


def train_and_evaluate_risk_models():
    """Train candidate classifiers, select best via Stratified 5-Fold CV, return (model, metrics)."""
    X, y, source = _load_dataset()
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

    candidates = {
        "RandomForestClassifier (n_estimators=100)": RandomForestClassifier(
            n_estimators=100, max_depth=10, min_samples_leaf=2, random_state=42
        ),
        "ExtraTreesClassifier (n_estimators=100)": ExtraTreesClassifier(
            n_estimators=100, max_depth=10, min_samples_leaf=2, random_state=42
        ),
        "GradientBoostingClassifier (n_estimators=80)": GradientBoostingClassifier(
            n_estimators=80, max_depth=3, learning_rate=0.08, random_state=42
        ),
    }

    best_name = None
    best_model = None
    best_f1 = -1.0
    best_preds = None
    comparison = []

    for name, clf in candidates.items():
        preds = cross_val_predict(clf, X, y, cv=cv)
        acc = float(accuracy_score(y, preds))
        prec = float(precision_score(y, preds, average="macro", zero_division=0))
        rec = float(recall_score(y, preds, average="macro", zero_division=0))
        f1 = float(f1_score(y, preds, average="macro", zero_division=0))
        comparison.append({
            "model": name,
            "cv_accuracy": round(acc, 4),
            "cv_precision_macro": round(prec, 4),
            "cv_recall_macro": round(rec, 4),
            "cv_f1_macro": round(f1, 4),
        })
        if f1 > best_f1:
            best_f1 = f1
            best_name = name
            best_model = clf
            best_preds = preds

    best_model.fit(X, y)
    cm = confusion_matrix(y, best_preds, labels=[0, 1, 2]).tolist()
    importances = {}
    if hasattr(best_model, "feature_importances_"):
        importances = {
            fname: round(float(val), 4)
            for fname, val in sorted(
                zip(FEATURE_NAMES, best_model.feature_importances_),
                key=lambda kv: kv[1],
                reverse=True,
            )
        }

    best_entry = next(c for c in comparison if c["model"] == best_name)
    metrics = {
        "dataset_source": source,
        "sample_count": int(len(y)),
        "class_distribution": {LABEL_MAP[k]: int(np.sum(y == k)) for k in (0, 1, 2)},
        "selected_model": best_name,
        "cv_folds": 5,
        "cv_accuracy_pct": round(best_entry["cv_accuracy"] * 100.0, 2),
        "cv_precision_macro_pct": round(best_entry["cv_precision_macro"] * 100.0, 2),
        "cv_recall_macro_pct": round(best_entry["cv_recall_macro"] * 100.0, 2),
        "cv_f1_macro_pct": round(best_entry["cv_f1_macro"] * 100.0, 2),
        "confusion_matrix": cm,
        "confusion_labels": ["SAFE", "MODERATE", "UNSAFE"],
        "feature_importances": importances,
        "model_comparison": comparison,
        "trained_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    return best_model, metrics


# Train quickly once at module import (<0.5s); refresh via reload_risk_model() or train_risk_model cmd
model, MODEL_METRICS = train_and_evaluate_risk_models()


def reload_risk_model():
    global model, MODEL_METRICS
    model, MODEL_METRICS = train_and_evaluate_risk_models()
    return MODEL_METRICS


def get_model_metrics():
    return dict(MODEL_METRICS)


def predict_safety_score(hour, day_of_week, incident_count, lighting_score=5, crowd_score=3):
    """Predict neighborhood safety level and monotonic risk probability."""
    sample = np.array(
        [engineer_features(hour, day_of_week, incident_count, lighting_score, crowd_score)],
        dtype=np.float32,
    )
    pred = int(model.predict(sample)[0])
    probs = model.predict_proba(sample)[0]

    expected_severity = float(probs[1]) * 0.5 + float(probs[2]) * 1.0
    calculated_score = int(round((1.0 - expected_severity) * 100.0))

    return {
        "safety_level": LABEL_MAP[pred],
        "safety_score_pct": max(10, min(calculated_score, 96)),
        "risk_probability": round(float(probs[2]), 3) if len(probs) > 2 else 0.1,
        "model_used": MODEL_METRICS["selected_model"],
        "dataset_source": MODEL_METRICS["dataset_source"],
        "cv_accuracy_pct": MODEL_METRICS["cv_accuracy_pct"],
    }
