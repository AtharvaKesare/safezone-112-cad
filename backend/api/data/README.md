# Maharashtra NCRB Crime Dataset & ML Pipeline

## Active Dataset (`maharashtra_incidents.csv`)
SafeZone's spatio-temporal risk classifier (`api/ml_engine.py`) now trains on **`maharashtra_incidents.csv`**, derived reproducibly via **`build_ncrb_dataset.py`** from the real unmodified **NCRB Crime in India 2014** district-wise data stored in **`ncrb_maharashtra_2014_raw.csv`** (46 Maharashtra police commissionerates & rural units, sourced from `navneet-nmk/Indian-Crime-Data`).

### Transparency Note
- **Observed NCRB columns:** annual district totals for crimes against women (`Rape`, `Attempt to commit Rape`, `Kidnapping & Abduction of Women`, `Assault on Women with intent to outrage her Modesty`, `Insult to the Modesty of Women`, `Cruelty by Husband or his Relatives`), `Stalking`, `Sexual Harassment`, `Robbery`, and `Total Cognizable IPC crimes`.
- **Modeled contextual columns:** Because NCRB publishes annual aggregates (not hourly street-light logs), `build_ncrb_dataset.py` pairs each real district's log-normalized incident intensity with daytime/dusk/night temporal, lighting, and crowd scenarios (`46 × 15 = 690` rows).

## Updating with Newer NCRB / Local Police CSVs
1. Replace `maharashtra_incidents.csv` (or set `RISK_DATASET_CSV`) with any CSV containing:
   `hour,day_of_week,incident_count,lighting_score,crowd_score,label`
2. Run:
   ```bash
   python manage.py train_risk_model
   ```
   Metrics publish live at `GET /api/ml/metrics/`.
