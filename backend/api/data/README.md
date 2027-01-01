# Real Incident Dataset Drop-In Folder

To switch SafeZone's spatio-temporal risk classifier from the built-in **606-row calibrated synthetic baseline** to real historical police/NCRB incident data:

1. Place your CSV file here as `maharashtra_incidents.csv` (or set the `RISK_DATASET_CSV` environment variable to any file path).
2. Required columns:
   `hour,day_of_week,incident_count,lighting_score,crowd_score,label`
   - `hour`: integer `0`–`23`
   - `day_of_week`: integer `0` (Monday) – `6` (Sunday)
   - `incident_count`: nearby historical incident count (numeric)
   - `lighting_score`: `0` (unlit) – `10` (well-lit)
   - `crowd_score`: `0` (deserted) – `10` (crowded)
   - `label`: `SAFE`, `MODERATE`, or `UNSAFE` (or `0`, `1`, `2`)
3. Run:
   ```bash
   python manage.py train_risk_model
   ```
   The engine automatically engineers `is_night`, `is_weekend`, and `vulnerability_index`, runs Stratified 5-Fold Cross-Validation across `RandomForest`, `ExtraTrees`, and `GradientBoosting`, selects the best macro-F1 model, and publishes metrics at `GET /api/ml/metrics/`.
