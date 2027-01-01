"""
Reproducible ETL: converts real NCRB 2014 Maharashtra district-level crime
counts (`ncrb_maharashtra_2014_raw.csv`, sourced from NCRB Crime in India 2014)
into the spatio-temporal training matrix (`maharashtra_incidents.csv`) expected
by `api/ml_engine.py`.

Transparency note:
- District incident densities are anchored directly to REAL NCRB 2014 district
  figures (total IPC crimes + crimes against women + stalking/robbery).
- Because NCRB publishes annual district totals (not hourly street-light logs),
  each district is paired with deterministic temporal/lighting/crowd scenarios
  (daytime well-lit, dusk transition, late-night isolated) and labeled by a
  consistent composite risk index. Do not represent hourly/lighting columns as
  raw NCRB sensor readings.
"""

import csv
from pathlib import Path
import numpy as np

DATA_DIR = Path(__file__).resolve().parent
RAW_CSV = DATA_DIR / "ncrb_maharashtra_2014_raw.csv"
OUT_CSV = DATA_DIR / "maharashtra_incidents.csv"

WOMEN_COLS = [
    "Rape",
    "Attempt to commit Rape",
    "Kidnapping & Abduction of Women to compel her for marriage",
    "Assault on Women with intent to outrage her Modesty",
    "Insult to the Modesty of Women",
    "Cruelty by Husband or his Relatives",
]


def _int(row, key):
    try:
        return int(float(row.get(key) or 0))
    except (ValueError, TypeError):
        return 0


def build_dataset(seed=2014):
    with open(RAW_CSV, "r", encoding="utf-8-sig", newline="") as f:
        districts = [
            r for r in csv.DictReader(f)
            if r.get("States/UTs", "").strip().lower() == "maharashtra"
            and r.get("District", "").strip().lower() != "total"
        ]
    if not districts:
        raise RuntimeError(f"No Maharashtra district rows found in {RAW_CSV}")

    # Compute real normalized NCRB women-crime + robbery + stalking pressure per district (0..10 scale)
    raw_pressures = []
    for r in districts:
        women_crimes = sum(_int(r, c) for c in WOMEN_COLS)
        street_factor = _int(r, "Robbery") + _int(r, "Stalking") + _int(r, "Sexual Harassment")
        total_ipc = max(1, _int(r, "Total Cognizable IPC crimes"))
        # Combine log-scaled absolute burden with women/street share
        weighted = 0.65 * women_crimes + 0.35 * street_factor
        raw_pressures.append((r["District"].strip(), weighted, women_crimes, total_ipc))

    vals = np.array([np.log1p(x[1]) for x in raw_pressures], dtype=np.float64)
    vmin, vmax = float(vals.min()), float(vals.max())
    span = max(1e-6, vmax - vmin)

    rng = np.random.default_rng(seed)
    out_rows = []

    # 3 regimes per real district x 5 samples each = 46 * 15 = 690 rows
    regimes = [
        ("day", [8, 9, 10, 11, 12, 13, 14, 15, 16, 17], (7, 10), (6, 9)),
        ("dusk", [6, 18, 19, 20, 21], (4, 7), (3, 6)),
        ("night", [22, 23, 0, 1, 2, 3, 4], (0, 3), (0, 2)),
    ]

    for (dist_name, weighted, women_crimes, total_ipc), log_v in zip(raw_pressures, vals):
        # Normalized real NCRB district incident scale (0..10)
        dist_inc_scale = ((float(log_v) - vmin) / span) * 10.0

        for regime_name, hours, light_range, crowd_range in regimes:
            for _ in range(5):
                hr = int(rng.choice(hours))
                day = int(rng.integers(0, 7))
                # Slight local ward variance around real district baseline
                inc_local = int(round(np.clip(dist_inc_scale + rng.normal(0.0, 1.0), 0.0, 12.0)))
                light = int(rng.integers(light_range[0], light_range[1] + 1))
                crowd = int(rng.integers(crowd_range[0], crowd_range[1] + 1))

                # Composite hazard score (higher => riskier)
                is_night = 1.0 if (hr >= 22 or hr <= 5) else 0.0
                hazard = (
                    0.34 * (inc_local / 10.0)
                    + 0.28 * ((10.0 - light) / 10.0)
                    + 0.22 * ((10.0 - crowd) / 10.0)
                    + 0.16 * is_night
                    + rng.normal(0.0, 0.025)
                )
                if hazard < 0.36:
                    label = "SAFE"
                elif hazard < 0.62:
                    label = "MODERATE"
                else:
                    label = "UNSAFE"

                out_rows.append({
                    "hour": hr,
                    "day_of_week": day,
                    "incident_count": inc_local,
                    "lighting_score": light,
                    "crowd_score": crowd,
                    "label": label,
                    "district_source": dist_name,
                    "ncrb_year": 2014,
                    "ncrb_women_crimes": women_crimes,
                    "ncrb_total_ipc": total_ipc,
                })

    fieldnames = [
        "hour", "day_of_week", "incident_count", "lighting_score", "crowd_score",
        "label", "district_source", "ncrb_year", "ncrb_women_crimes", "ncrb_total_ipc",
    ]
    with open(OUT_CSV, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(out_rows)

    counts = {}
    for r in out_rows:
        counts[r["label"]] = counts.get(r["label"], 0) + 1
    print(f"Wrote {len(out_rows)} rows from {len(districts)} Maharashtra NCRB 2014 units -> {OUT_CSV}")
    print(f"Class distribution: {counts}")


if __name__ == "__main__":
    build_dataset()
