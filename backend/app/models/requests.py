"""Validated request and AI gateway response schemas with extra-field prohibition."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.simulation import DashboardSnapshot


class StockAdjustRequest(BaseModel):
    """Validated manual stock receipt or drawdown request."""

    model_config = ConfigDict(extra="forbid")

    facility_id: str = Field(..., min_length=1, max_length=64)
    medicine_id: str = Field(..., min_length=1, max_length=64)
    delta_units: int = Field(..., ge=-100_000, le=100_000)
    expiry_days: int = Field(default=90, ge=1, le=1095)
    reason: str = Field(default="Manual inventory adjustment", max_length=240)


class ActionDecisionRequest(BaseModel):
    """Decision payload for approving or dismissing a transfer or procurement recommendation."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["approve", "dismiss"]


class AdvanceDayRequest(BaseModel):
    """Request to step the simulation twin forward by 1–30 days."""

    model_config = ConfigDict(extra="forbid")

    days: int = Field(default=1, ge=1, le=30)


class InduceRow(BaseModel):
    """Normalized hospital inventory telemetry record ingested via CSV or AI extraction."""

    model_config = ConfigDict(extra="forbid")

    facility_code: str = Field(..., min_length=1, max_length=32)
    facility_name: str | None = Field(default=None, max_length=120)
    medicine_name: str = Field(..., min_length=1, max_length=120)
    current_stock: int = Field(..., ge=0, le=1_000_000)
    daily_consumption: float = Field(..., gt=0.0, le=100_000.0)
    expiry_days: int = Field(default=60, ge=1, le=1095)
    lead_time_days: int = Field(default=4, ge=1, le=30)
    unit_cost: float = Field(default=20.0, gt=0.0, le=100_000.0)
    cold_chain_required: bool = False


class InduceDataRequest(BaseModel):
    """Batch CSV or structured JSON hospital telemetry ingestion request."""

    model_config = ConfigDict(extra="forbid")

    dataset_name: str = Field(
        default="Induced Real-World Hospital Telemetry", min_length=1, max_length=120
    )
    csv_text: str | None = Field(default=None, max_length=250_000)
    rows: list[InduceRow] | None = Field(default=None, max_length=500)


class AiChatTurn(BaseModel):
    """Single historical user or assistant turn passed to the multi-turn Supply Copilot."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class AiSuggestedAction(BaseModel):
    """Grounded, ID-validated action button suggested by the Supply Copilot."""

    action_type: Literal["approve_transfer", "approve_po", "navigate", "advance_day"]
    target_id: str = Field(..., max_length=80)
    label: str = Field(..., max_length=100)


class AiCopilotRequest(BaseModel):
    """Context-aware AI Supply Copilot query payload."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(..., min_length=2, max_length=1200)
    active_tab: str = Field(default="dashboard", max_length=32)
    history: list[AiChatTurn] = Field(default_factory=list, max_length=10)


class AiCopilotResponse(BaseModel):
    """Response from the AI Supply Copilot with mode indicator and grounded actions."""

    answer: str
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None
    suggested_actions: list[AiSuggestedAction] = Field(default_factory=list)


class AiTransferBriefResponse(BaseModel):
    """Audit-ready authorization briefing generated for a proposed transfer."""

    transfer_id: str
    brief: str
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None


class AiUnstructuredParseRequest(BaseModel):
    """Unstructured clinical text payload for LLM or regex telemetry extraction."""

    model_config = ConfigDict(extra="forbid")

    raw_text: str = Field(..., min_length=4, max_length=12000)
    dataset_name: str = Field(
        default="AI-Extracted Clinical Supply Telemetry", min_length=1, max_length=120
    )
    induce_immediately: bool = True


class AiUnstructuredParseResponse(BaseModel):
    """Parsed telemetry rows and optional updated engine snapshot."""

    parsed_rows: list[InduceRow]
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None
    snapshot: DashboardSnapshot | None = None
