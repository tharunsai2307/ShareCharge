from __future__ import annotations

import math
from typing import Optional
from pydantic import BaseModel, Field


class CandidateCharger(BaseModel):
    chargerId: str
    latitude: float
    longitude: float
    distanceMeters: float
    maxPowerKw: float
    pricePerKwhPaise: int
    isAvailable: bool
    connectorTypes: list[str]
    ratingAvg: float = 4.5
    stationType: str = "RESIDENTIAL"


class PreferenceWeights(BaseModel):
    weightDistance: float = 0.30
    weightPrice: float = 0.25
    weightSpeed: float = 0.20
    weightAvailability: float = 0.15
    weightRoute: float = 0.10


class RecommendPayload(BaseModel):
    driverLat: float
    driverLng: float
    destinationLat: Optional[float] = None
    destinationLng: Optional[float] = None
    connectorType: Optional[str] = None
    batteryCapacityKwh: float = 40.5
    currentSocPercent: float = 30.0
    targetSocPercent: float = 80.0
    maxPricePaisePerKwh: Optional[int] = None
    minPowerKw: Optional[float] = None
    preferences: Optional[PreferenceWeights] = None
    candidates: list[CandidateCharger] = Field(default_factory=list)


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def recommend_chargers(payload: RecommendPayload) -> list[dict]:
    weights = payload.preferences or PreferenceWeights()
    total_w = (
        weights.weightDistance
        + weights.weightPrice
        + weights.weightSpeed
        + weights.weightAvailability
        + weights.weightRoute
    ) or 1.0

    # Step 1: Hard compatibility and availability pre-filtering
    filtered: list[CandidateCharger] = []
    for c in payload.candidates:
        if not c.isAvailable:
            continue
        if payload.connectorType and payload.connectorType not in c.connectorTypes:
            continue
        if payload.maxPricePaisePerKwh and c.pricePerKwhPaise > payload.maxPricePaisePerKwh:
            continue
        if payload.minPowerKw and c.maxPowerKw < payload.minPowerKw:
            continue
        filtered.append(c)

    if not filtered:
        return []

    max_dist = max(c.distanceMeters for c in filtered) or 1.0
    min_dist = min(c.distanceMeters for c in filtered)
    max_price = max(c.pricePerKwhPaise for c in filtered) or 1
    min_price = min(c.pricePerKwhPaise for c in filtered)
    max_power = max(c.maxPowerKw for c in filtered) or 1.0

    energy_needed_kwh = max(
        2.0,
        ((max(payload.targetSocPercent - payload.currentSocPercent, 5.0)) / 100.0)
        * payload.batteryCapacityKwh,
    )

    direct_km = (
        _haversine_km(
            payload.driverLat,
            payload.driverLng,
            payload.destinationLat,
            payload.destinationLng,
        )
        if payload.destinationLat is not None and payload.destinationLng is not None
        else None
    )

    scored = []
    for c in filtered:
        dist_score = (
            1.0
            if max_dist == min_dist
            else 1.0 - (c.distanceMeters - min_dist) / (max_dist - min_dist)
        )
        price_score = (
            1.0
            if max_price == min_price
            else 1.0 - (c.pricePerKwhPaise - min_price) / (max_price - min_price)
        )
        speed_score = min(1.0, c.maxPowerKw / max_power)
        avail_score = 1.0 if c.isAvailable else 0.0

        detour_km = 0.0
        route_score = 1.0
        if direct_km is not None and payload.destinationLat is not None and payload.destinationLng is not None:
            via_km = (c.distanceMeters / 1000.0) + _haversine_km(
                c.latitude, c.longitude, payload.destinationLat, payload.destinationLng
            )
            detour_km = max(0.0, via_km - direct_km)
            route_score = max(0.0, 1.0 - detour_km / 15.0)

        weighted_score = (
            dist_score * weights.weightDistance
            + price_score * weights.weightPrice
            + speed_score * weights.weightSpeed
            + avail_score * weights.weightAvailability
            + route_score * weights.weightRoute
        ) / total_w

        est_cost_paise = int(round(energy_needed_kwh * c.pricePerKwhPaise))
        est_duration_min = int(round((energy_needed_kwh / max(3.3, c.maxPowerKw)) * 60))

        explanations = [
            f"{c.distanceMeters / 1000:.1f} km away (distance suitability {dist_score:.0%})",
            f"₹{c.pricePerKwhPaise / 100:.2f}/kWh · est. ₹{est_cost_paise / 100:.0f} for {energy_needed_kwh:.1f} kWh",
            f"{c.maxPowerKw:.1f} kW output (~{est_duration_min} mins to {payload.targetSocPercent:.0f}% SoC)",
        ]
        if direct_km is not None:
            explanations.append(f"Route detour: +{detour_km:.1f} km")

        scored.append(
            {
                "chargerId": c.chargerId,
                "score": round(weighted_score, 4),
                "estimatedEnergyKwh": round(energy_needed_kwh, 2),
                "estimatedCostPaise": est_cost_paise,
                "estimatedDurationMinutes": est_duration_min,
                "detourKm": round(detour_km, 2),
                "explanation": explanations,
                "breakdown": {
                    "distanceScore": round(dist_score, 3),
                    "priceScore": round(price_score, 3),
                    "speedScore": round(speed_score, 3),
                    "availabilityScore": round(avail_score, 3),
                    "routeScore": round(route_score, 3),
                },
            }
        )

    scored.sort(key=lambda x: x["score"], reverse=True)
    for idx, item in enumerate(scored, start=1):
        item["rank"] = idx
    return scored
