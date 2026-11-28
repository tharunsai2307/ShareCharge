from __future__ import annotations

from datetime import datetime, timezone
from fastapi import FastAPI
from pydantic import BaseModel

from app.services.demand_forecaster import forecaster
from app.services.model_registry import registry
from app.services.pricing_engine import PricingRequest, suggest_dynamic_price
from app.services.recommender import RecommendPayload, recommend_chargers

app = FastAPI(
    title="ChargeShare AI Engine",
    version="1.0.0",
    description="Intelligent EV charger recommendation, XGBoost demand forecasting, and dynamic pricing.",
)


class ForecastRequest(BaseModel):
    city: str = "Bengaluru"
    horizonHours: int = 24


@app.get("/health")
def health() -> dict:
    return {
        "status": "UP",
        "service": "chargeshare-ai-engine",
        "models": [m.model_dump() for m in registry.list_models()],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/ai/models")
def list_models() -> dict:
    return {"models": [m.model_dump() for m in registry.list_models()]}


@app.post("/api/ai/recommend")
def recommend(payload: RecommendPayload) -> dict:
    recs = recommend_chargers(payload)
    return {"recommendations": recs}


@app.post("/api/ai/demand/forecast")
def demand_forecast(req: ForecastRequest) -> dict:
    return forecaster.forecast(city=req.city, horizon_hours=req.horizonHours)


@app.post("/api/ai/pricing/suggest")
def pricing_suggest(req: PricingRequest) -> dict:
    return suggest_dynamic_price(req)
