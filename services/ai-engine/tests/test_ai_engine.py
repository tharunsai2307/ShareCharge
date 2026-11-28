from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_models():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "UP"
    assert len(body["models"]) >= 2


def test_recommend_filters_and_ranks():
    res = client.post(
        "/api/ai/recommend",
        json={
            "driverLat": 12.9716,
            "driverLng": 77.5946,
            "connectorType": "CCS2",
            "batteryCapacityKwh": 40.5,
            "currentSocPercent": 25,
            "targetSocPercent": 80,
            "candidates": [
                {
                    "chargerId": "c1",
                    "latitude": 12.9352,
                    "longitude": 77.6245,
                    "distanceMeters": 4500,
                    "maxPowerKw": 60,
                    "pricePerKwhPaise": 2100,
                    "isAvailable": True,
                    "connectorTypes": ["CCS2"],
                },
                {
                    "chargerId": "c2",
                    "latitude": 12.9718,
                    "longitude": 77.6412,
                    "distanceMeters": 3000,
                    "maxPowerKw": 7.4,
                    "pricePerKwhPaise": 1400,
                    "isAvailable": True,
                    "connectorTypes": ["TYPE_2"],  # Incompatible
                },
            ],
        },
    )
    assert res.status_code == 200
    recs = res.json()["recommendations"]
    assert len(recs) == 1
    assert recs[0]["chargerId"] == "c1"
    assert recs[0]["rank"] == 1


def test_demand_forecast_and_pricing():
    f_res = client.post("/api/ai/demand/forecast", json={"city": "Bengaluru", "horizonHours": 6})
    assert f_res.status_code == 200
    f_data = f_res.json()
    assert len(f_data["points"]) == 30
    assert f_data["metrics"]["isSyntheticBaseline"] is True

    p_res = client.post(
        "/api/ai/pricing/suggest",
        json={
            "chargerId": "c1",
            "city": "Bengaluru",
            "currentPricePaise": 2000,
            "minPriceLimitPaise": 1600,
            "maxPriceLimitPaise": 2600,
            "utilizationRatio": 0.85,
            "hourOfDay": 19,
        },
    )
    assert p_res.status_code == 200
    p_data = p_res.json()
    assert 1600 <= p_data["suggestedPricePaise"] <= 2600
    assert p_data["requiresHostApproval"] is True
