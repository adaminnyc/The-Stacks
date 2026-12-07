#!/usr/bin/env python3
"""Enrich collection with Discogs master data: original year, tracklist, market price.
Resumable — writes incrementally to masters.json. Authenticated: 60 req/min cap."""
import json, os, time, urllib.request, urllib.error, sys

import discogs_auth

BASE = os.path.dirname(os.path.abspath(__file__))
# Fail fast before any network call if the token is missing.
HEADERS = discogs_auth.headers()
OUT = os.path.join(BASE, "masters.json")

rel = json.load(open(os.path.join(BASE, "raw_collection.json")))
want = sorted({r["basic_information"]["master_id"] for r in rel
               if r["basic_information"].get("master_id")})

cache = json.load(open(OUT)) if os.path.exists(OUT) else {}
todo = [m for m in want if str(m) not in cache]
print(f"{len(cache)} cached, {len(todo)} to fetch", file=sys.stderr, flush=True)

INTERVAL = discogs_auth.INTERVAL


def save():
    tmp = OUT + ".tmp"
    json.dump(cache, open(tmp, "w"))
    os.replace(tmp, OUT)


for i, mid in enumerate(todo, 1):
    url = f"https://api.discogs.com/masters/{mid}"
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=45) as r:
                d = json.loads(r.read().decode())
            cache[str(mid)] = {
                "year": d.get("year"),
                "title": d.get("title"),
                "num_for_sale": d.get("num_for_sale"),
                "lowest_price": d.get("lowest_price"),
                "tracklist": [{"position": t.get("position"), "title": t.get("title"),
                               "duration": t.get("duration")} for t in d.get("tracklist", [])],
                "styles": d.get("styles", []),
                "genres": d.get("genres", []),
            }
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                cache[str(mid)] = {"year": None, "missing": True}
                break
            wait = 20 * (attempt + 1) if e.code == 429 else 5 * (attempt + 1)
            print(f"  {mid} HTTP {e.code}, sleep {wait}", file=sys.stderr, flush=True)
            time.sleep(wait)
        except Exception as e:
            print(f"  {mid} {e}", file=sys.stderr, flush=True)
            time.sleep(5 * (attempt + 1))
    if i % 25 == 0:
        save()
        print(f"progress {i}/{len(todo)}", file=sys.stderr, flush=True)
    time.sleep(INTERVAL)

save()
print(f"DONE. {len(cache)} masters cached.", file=sys.stderr, flush=True)
