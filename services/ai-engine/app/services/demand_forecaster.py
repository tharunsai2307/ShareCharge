from __future__ import annotations

from datetime import datetime, timedelta, timezone
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from xgboost import XGBRegressor

from app.services.model_registry import ModelMetadata, registry

ZONES = [
    {"zoneId": "BLR-IND", "zoneName": "Indiranagar", "city": "Bengaluru", "lat": 12.9718, "lng": 77.6412, "capacity": 18, "bias": 1.15},
    {"zoneId": "BLR-KOR", "zoneName": "Koramangala", "city": "Bengaluru", "lat": 12.9352, "lng": 77.6245, "capacity": 24, "bias": 1.35},
    {"zoneId": "BLR-WFD", "zoneName": "Whitefield ITPL", "city": "Bengaluru", "lat": 12.9855, "lng": 77.7365, "capacity": 30, "bias": 1.40},
    {"zoneId": "BLR-JAY", "zoneName": "Jayanagar", "city": "Bengaluru", "lat": 12.9279, "lng": 77.5838, "capacity": 14, "bias": 0.85},
    {"zoneId": "BLR-ELC", "zoneName": "Electronic City", "city": "Bengaluru", "lat": 12.8452, "lng": 77.6602, "capacity": 22, "bias": 1.05},
]


def generate_synthetic_demand_dataset(days: int = 45, seed: int = 42) -> pd.DataFrame:
    """
    Reproducible synthetic historical EV charging demand dataset.
    Explicitly marked synthetic for model training and demonstration.
    """
    rng = np.random.default_rng(seed)
    start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) - timedelta(days=days)
    rows: list[dict] = []

    for day_idx in range(days):
        for hour in range(24):
            ts = start + timedelta(days=day_idx, hours=hour)
            dow = ts.weekday()
            is_weekend = 1 if dow >= 5 else 0
            # Commuter morning (8-11) & evening (18-22) peaks
            commute_wave = (
                np.exp(-((hour - 9.5) ** 2) / 6.0) * (1.2 if not is_weekend else 0.7)
                + np.exp(-((hour - 19.5) ** 2) / 7.5) * 1.45
            )
            for z_idx, z in enumerate(ZONES):
                base_demand = 2.0 + 7.5 * commute_wave * z["bias"]
                if is_weekend and z["zoneId"] in ("BLR-IND", "BLR-KOR"):
                    base_demand *= 1.18
                noise = rng.normal(0.0, 0.85)
                bookings = max(0.0, round(float(base_demand + noise), 2))
                rows.append(
                    {
                        "timestamp": ts,
                        "zone_idx": z_idx,
                        "zone_id": z["zoneId"],
                        "zone_name": z["zoneName"],
                        "city": z["city"],
                        "hour_of_day": hour,
                        "day_of_week": dow,
                        "is_weekend": is_weekend,
                        "capacity": z["capacity"],
                        "bookings": bookings,
                    }
                )
    return pd.DataFrame(rows)


class DemandForecaster:
    def __init__(self) -> None:
        self.model = XGBRegressor(
            n_estimators=90,
            max_depth=4,
            learning_rate=0.08,
            subsample=0.9,
            random_state=42,
        )
        self.baseline_table: dict[tuple[int, int], float] = {}
        self.metrics: dict[str, float | str] = {}
        self.train()

    def train(self) -> None:
        df = generate_synthetic_demand_dataset(days=45, seed=42)
        feature_cols = ["zone_idx", "hour_of_day", "day_of_week", "is_weekend", "capacity"]

        split_idx = int(len(df) * 0.8)
        train_df = df.iloc[:split_idx]
        test_df = df.iloc[split_idx:]

        # Seasonal hourly baseline
        self.baseline_table = (
            train_df.groupby(["zone_idx", "hour_of_day"])["bookings"].mean().to_dict()
        )
        baseline_preds = [
            self.baseline_table.get((int(r.zone_idx), int(r.hour_of_day)), 3.0)
            for r in test_df.itertuples()
        ]

        self.model.fit(train_df[feature_cols], train_df["bookings"])
        xgb_preds = np.clip(self.model.predict(test_df[feature_cols]), 0, None)

        mae_xgb = float(mean_absolute_error(test_df["bookings"], xgb_preds))
        rmse_xgb = float(root_mean_squared_error(test_df["bookings"], xgb_preds))
        mae_base = float(mean_absolute_error(test_df["bookings"], baseline_preds))
        rmse_base = float(root_mean_squared_error(test_df["bookings"], baseline_preds))

        self.metrics = {
            "xgboostMae": round(mae_xgb, 3),
            "xgboostRmse": round(rmse_xgb, 3),
            "baselineMae": round(mae_base, 3),
            "baselineRmse": round(rmse_base, 3),
            "trainingRows": float(len(train_df)),
            "validationRows": float(len(test_df)),
            "datasetSource": "synthetic_reproducible_seed_42",
        }

        registry.register(
            ModelMetadata(
                model_name="demand_xgboost",
                version="1.0.0",
                algorithm="XGBRegressor + Seasonal Baseline",
                trained_at=datetime.now(timezone.utc).isoformat(),
                is_synthetic=True,
                metrics=self.metrics,
            )
        )

    def forecast(self, city: str = "Bengaluru", horizon_hours: int = 24) -> dict:
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        horizon = max(1, min(72, horizon_hours))
        points: list[dict] = []

        for h in range(horizon):
            ts = now + timedelta(hours=h)
            hour = ts.hour
            dow = ts.weekday()
            is_weekend = 1 if dow >= 5 else 0

            X = pd.DataFrame(
                [
                    {
                        "zone_idx": idx,
                        "hour_of_day": hour,
                        "day_of_week": dow,
                        "is_weekend": is_weekend,
                        "capacity": z["capacity"],
                    }
                    for idx, z in enumerate(ZONES)
                ]
            )
            preds = np.clip(self.model.predict(X), 0.1, None)

            for idx, z in enumerate(ZONES):
                pred_bookings = round(float(preds[idx]), 2)
                utilization = min(1.0, round(pred_bookings / max(1, z["capacity"]), 2))
                demand_level = (
                    "PEAK"
                    if utilization >= 0.78
                    else "HIGH"
                    if utilization >= 0.55
                    else "MODERATE"
                    if utilization >= 0.30
                    else "LOW"
                )
                points.append(
                    {
                        "timestamp": ts.isoformat(),
                        "hourOfDay": hour,
                        "dayOfWeek": dow,
                        "zoneId": z["zoneId"],
                        "zoneName": z["zoneName"],
                        "city": city,
                        "latitude": z["lat"],
                        "longitude": z["lng"],
                        "predictedBookings": pred_bookings,
                        "predictedEnergyKwh": round(pred_bookings * 16.5, 1),
                        "utilizationRatio": utilization,
                        "demandLevel": demand_level,
                        "isSyntheticBaseline": True,
                    }
                )

        return {
            "points": points,
            "metrics": {
                **self.metrics,
                "isSyntheticBaseline": True,
            },
        }


forecaster = DemandForecaster()
