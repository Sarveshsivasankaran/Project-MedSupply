"""Thread-safe bounded SHA-256 LRU cache for optimization snapshots and AI briefings."""

from __future__ import annotations

import hashlib
import json
import threading
from collections import OrderedDict
from typing import Any


def payload_digest(payload: Any) -> str:
    """Return deterministic 16-char SHA-256 digest of a JSON-serializable payload."""
    serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()[:16]


class LruPayloadCache:
    """Thread-safe bounded OrderedDict cache with hit/miss counters."""

    def __init__(self, max_entries: int = 100) -> None:
        self._max_entries = max(1, max_entries)
        self._entries: OrderedDict[str, Any] = OrderedDict()
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key: str) -> Any | None:
        """Retrieve cached item and promote recency, or return None on miss."""
        with self._lock:
            if key not in self._entries:
                self.misses += 1
                return None
            self._entries.move_to_end(key)
            self.hits += 1
            return self._entries[key]

    def set(self, key: str, value: Any) -> None:
        """Insert or refresh cached value while evicting the least-recently-used key."""
        with self._lock:
            if key in self._entries:
                self._entries.move_to_end(key)
            elif len(self._entries) >= self._max_entries:
                self._entries.popitem(last=False)
            self._entries[key] = value

    def clear(self) -> None:
        """Reset cached entries and performance counters."""
        with self._lock:
            self._entries.clear()
            self.hits = 0
            self.misses = 0


AI_COPILOT_CACHE = LruPayloadCache(max_entries=100)


def reset_ai_cache() -> None:
    """Clear shared AI response cache cleanly between scenario switches or tests."""
    AI_COPILOT_CACHE.clear()
