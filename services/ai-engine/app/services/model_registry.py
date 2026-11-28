from __future__ import annotations

from datetime import datetime, timezone
from pydantic import BaseModel, Field


class ModelMetadata(BaseModel):
    model_name: str
    version: str
    algorithm: str
    trained_at: str
    is_synthetic: bool = True
    metrics: dict[str, float | str] = Field(default_factory=dict)


class ModelRegistry:
    def __init__(self) -> None:
        self._models: dict[str, ModelMetadata] = {
            "charger_recommender": ModelMetadata(
                model_name="charger_recommender",
                version="1.0.0",
                algorithm="Normalized Multi-Criteria Weighted Ranker",
                trained_at=datetime.now(timezone.utc).isoformat(),
                is_synthetic=False,
                metrics={"criteria": 5.0}
            )
        }

    def register(self, meta: ModelMetadata) -> None:
        self._models[meta.model_name] = meta

    def list_models(self) -> list[ModelMetadata]:
        return list(self._models.values())


registry = ModelRegistry()
