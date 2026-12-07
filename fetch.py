#!/usr/bin/env python3
"""Fetch full Discogs collection for a user into raw JSON."""
import json, os, time, urllib.request, sys
from pathlib import Path

import discogs_auth

BASE = Path(__file__).resolve().parent
USER = os.environ.get("DISCOGS_USERNAME", "").strip()
if not USER:
    raise SystemExit("Set DISCOGS_USERNAME in .stacks.env or the environment.")
# Fail fast before any network call if the token is missing.
HEADERS = discogs_auth.headers()
OUT = BASE / "raw_collection.json"


def get(url, tries=5):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read().decode())
        except Exception as e:
            wait = 5 * (attempt + 1)
            print(f"  retry {attempt+1} after {e} (sleep {wait}s)", file=sys.stderr)
            time.sleep(wait)
    raise SystemExit(f"failed: {url}")


releases, page, pages = [], 1, 1
while page <= pages:
    url = (f"https://api.discogs.com/users/{USER}/collection/folders/0/releases"
           f"?page={page}&per_page=100&sort=added&sort_order=desc")
    data = get(url)
    pages = data["pagination"]["pages"]
    releases.extend(data["releases"])
    print(f"page {page}/{pages} -> {len(releases)} items", file=sys.stderr)
    page += 1
    time.sleep(2.5)

json.dump(releases, open(OUT, "w"))
print(f"wrote {len(releases)} releases to {OUT}", file=sys.stderr)
