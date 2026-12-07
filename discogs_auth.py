#!/usr/bin/env python3
"""Shared Discogs API authentication for The Stacks pipeline.

Discogs began rejecting unauthenticated API requests with HTTP 401 on
2026-12-02 -- including public lookups such as /releases/{id} and
/masters/{id}. Being logged in on discogs.com does not help; a personal
access token must be sent with every request.

The token travels in an Authorization header rather than a `?token=` query
parameter, so it cannot leak into Discogs' server logs, shell history, or
local command traces.
"""
import os

UA = "TheStacks/1.0"

# Discogs permits 60 requests/minute for authenticated clients, up from 25
# unauthenticated. Leave headroom so a retry burst never trips the limit.
RATE_PER_MIN = 50
INTERVAL = 60.0 / RATE_PER_MIN

_MISSING_TOKEN = (
    "DISCOGS_TOKEN is not set.\n"
    "  1. Generate a personal access token: Discogs -> Settings -> Developers\n"
    "     -> Generate token.\n"
    "  2. Add it to .stacks.env (see .stacks.env.example):\n"
    "       DISCOGS_TOKEN=your-token\n"
    "Discogs rejects unauthenticated API requests with HTTP 401 -- even public\n"
    "lookups -- so every pipeline stage requires this."
)


def token() -> str:
    """Return the configured personal access token, or exit with guidance."""
    value = os.environ.get("DISCOGS_TOKEN", "").strip()
    if not value:
        raise SystemExit(_MISSING_TOKEN)
    return value


def headers() -> dict:
    """Request headers for any api.discogs.com call.

    Discogs requires both a unique User-Agent and authentication.
    """
    return {"User-Agent": UA, "Authorization": f"Discogs token={token()}"}
