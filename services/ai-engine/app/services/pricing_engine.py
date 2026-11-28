from __future__ import annotations

from pydantic import BaseModel
from app.services.demand_forecaster import forecaster


class PricingRequest(BaseModel):
    chargerId: str
    city: str = "Bengaluru"
    currentPricePaise: int
    minPriceLimitPaise: int
    maxPriceLimitPaise: int
    utilizationRatio: float = 0.5
    hourOfDay: int = 18


def suggest_dynamic_price(req: PricingRequest) -> dict:
    forecast_data = forecaster.forecast(city=req.city, horizon_hours=2)
    matching = [p for p in forecast_data["points"] if p["hourOfDay"] == req.hourOfDay]
    regional_util = (
        sum(p["utilizationRatio"] for p in matching) / len(matching)
        if matching
        else req.utilizationRatio
    )
    blended_util = round(0.6 * req.utilizationRatio + 0.4 * regional_util, 2)

    reasons: list[str] = []
    if blended_util >= 0.75:
        multiplier = 1.18
        demand_level = "PEAK"
        reasons.append(f"Peak zone & charger utilization ({blended_util:.0%}) predicted for hour {req.hourOfDay}:00")
    elif blended_util >= 0.55:
        multiplier = 1.08
        demand_level = "HIGH"
        reasons.append(f"High regional demand ({blended_util:.0%}); modest +8% uplift recommended")
    elif blended_util >= 0.30:
        multiplier = 1.00
        demand_level = "MODERATE"
        reasons.append(f"Balanced utilization ({blended_util:.0%}); maintain current tariff")
    else:
        multiplier = 0.90
        demand_level = "LOW"
        reasons.append(f"Underutilized window ({blended_util:.0%}); 10% off-peak discount attracts drivers")

    raw_suggested = int(round(req.currentPricePaise * multiplier))
    clamped = max(req.minPriceLimitPaise, min(req.maxPriceLimitPaise, raw_suggested))
    delta_pct = round(((clamped - req.currentPricePaise) / max(1, req.currentPricePaise)) * 100, 1)

    reasons.append(
        f"Clamped strictly within host bounds (₹{req.minPriceLimitPaise / 100:.2f} – ₹{req.maxPriceLimitPaise / 100:.2f}/kWh)"
    )
    reasons.append("Applies only after host approval; confirmed bookings keep agreed tariff")

    return {
        "chargerId": req.chargerId,
        "currentPricePaise": req.currentPricePaise,
        "suggestedPricePaise": clamped,
        "minPriceLimitPaise": req.minPriceLimitPaise,
        "maxPriceLimitPaise": req.maxPriceLimitPaise,
        "deltaPercent": delta_pct,
        "demandLevel": demand_level,
        "utilizationRatio": blended_util,
        "reasons": reasons,
        "requiresHostApproval": True,
    }
