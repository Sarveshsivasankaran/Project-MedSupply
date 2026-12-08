"""Short-lived, browser-scoped simulation workspaces for the synthetic demo."""

import os
import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Literal

from fastapi import HTTPException, Request, Response

from app.cache import LruPayloadCache
from app.data_seed import get_challenge_dataset, get_regional_dataset
from app.engine import SupplyIntelligenceEngine
from app.models import SimulationConfig

_COOKIE = "medsupply_workspace"
_IDLE_SECONDS = 1800
_MAX_WORKSPACES = 32


def create_engine(
    scenario_id: Literal["challenge", "regional"], config: SimulationConfig | None = None
) -> SupplyIntelligenceEngine:
    """Instantiate a seeded SupplyIntelligenceEngine for either benchmark or regional scenarios."""
    if scenario_id == "regional":
        facs, meds, batches, cons = get_regional_dataset()
        name = "Metro Regional Health Network (6 Facilities • 8 WHO EML Drugs)"
    else:
        facs, meds, batches, cons = get_challenge_dataset()
        name = "Challenge Benchmark Network (Facilities A, B, C • Medicines X, Y, Z)"
    return SupplyIntelligenceEngine(
        scenario_id,
        name,
        facs,
        meds,
        batches,
        cons,
        config or SimulationConfig(scenario_id=scenario_id),
    )


@dataclass
class Workspace:
    """Browser-scoped simulation workspace with engine, lock, and brief cache."""

    engine: SupplyIntelligenceEngine = field(default_factory=lambda: create_engine("challenge"))
    lock: threading.RLock = field(default_factory=threading.RLock)
    briefs: LruPayloadCache = field(default_factory=lambda: LruPayloadCache(max_entries=8))
    last_seen: float = field(default_factory=time.monotonic)


_registry: OrderedDict[str, Workspace] = OrderedDict()
_registry_lock = threading.Lock()


def peek_workspace(request: Request) -> Workspace | None:
    """Health probes may read the active scenario without starting a session."""
    key = request.cookies.get(_COOKIE, "")
    with _registry_lock:
        workspace = _registry.get(key)
        if workspace and time.monotonic() - workspace.last_seen < _IDLE_SECONDS:
            return workspace
    return None


def current_workspace(request: Request, response: Response) -> Workspace:
    """Mint opaque identifiers and serialize mutations only within a workspace."""
    key = request.cookies.get(_COOKIE, "")
    with _registry_lock:
        now = time.monotonic()
        while _registry and now - next(iter(_registry.values())).last_seen >= _IDLE_SECONDS:
            _registry.popitem(last=False)
        if key in _registry:
            workspace = _registry[key]
            workspace.last_seen = now
            _registry.move_to_end(key)
            return workspace
        if key and request.url.path not in ("/api/snapshot", "/api/reset"):
            raise HTTPException(
                409, "Workspace expired. Reload the workspace to start a new simulation."
            )
        workspace = Workspace()
        key = secrets.token_urlsafe(32)
        if len(_registry) >= _MAX_WORKSPACES:
            _registry.popitem(last=False)
        _registry[key] = workspace
    response.set_cookie(
        _COOKIE,
        key,
        httponly=True,
        samesite="strict",
        path="/api",
        secure=request.url.scheme == "https" or bool(os.environ.get("VERCEL")),
    )
    return workspace
