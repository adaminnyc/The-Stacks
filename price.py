#!/usr/bin/env python3
"""Price every record at RELEASE level — the exact pressing the user owns.

Why not master level: a master's `lowest_price` is the cheapest copy of ANY
pressing of that album. For an audiophile collection (Analogue Productions,
Tone Poet, MoFi, 45 RPM) that systematically understates value — e.g.
Soundgarden 'Louder Than Love' master=$2.76 vs the owned 2016 180g release=$24.

Also captures community have/want, which master data doesn't give per-pressing.
Resumable; authenticated requests get 60 req/min.
"""
import json, os, time, urllib.request, urllib.error, sys

import discogs_auth

BASE = os.path.dirname(os.path.abspath(__file__))
# Fail fast before any network call if the token is missing.
HEADERS = discogs_auth.headers()
OUT = os.path.join(BASE, "releases.json")

rel = json.load(open(os.path.join(BASE, "raw_collection.json")))
want = sorted({r["basic_information"]["id"] for r in rel})

cache = json.load(open(OUT)) if os.path.exists(OUT) else {}
todo = [i for i in want if str(i) not in cache]
print(f"{len(cache)} cached, {len(todo)} to fetch "
      f"(~{len(todo)/discogs_auth.RATE_PER_MIN:.0f} min)",
      file=sys.stderr, flush=True)

INTERVAL = discogs_auth.INTERVAL


def save():
    tmp = OUT + ".tmp"
    json.dump(cache, open(tmp, "w"))
    os.replace(tmp, OUT)


for i, rid in enumerate(todo, 1):
    url = f"https://api.discogs.com/releases/{rid}"
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=45) as r:
                d = json.loads(r.read().decode())
            com = d.get("community") or {}
            rating = com.get("rating") or {}
            cache[str(rid)] = {
                "lowest_price": d.get("lowest_price"),
                "num_for_sale": d.get("num_for_sale"),
                "have": com.get("have"),
                "want": com.get("want"),
                "rating_avg": rating.get("average"),
                "rating_count": rating.get("count"),
                "released": d.get("released") or d.get("year"),
                "country": d.get("country"),
                "notes": (d.get("notes") or "")[:400],
                "tracklist": [{"position": t.get("position"), "title": t.get("title"),
                               "duration": t.get("duration")}
                              for t in d.get("tracklist", [])],
            }
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                cache[str(rid)] = {"missing": True}
                break
            wait = 20 * (attempt + 1) if e.code == 429 else 5 * (attempt + 1)
            print(f"  {rid} HTTP {e.code}, sleep {wait}", file=sys.stderr, flush=True)
            time.sleep(wait)
        except Exception as e:
            print(f"  {rid} {e}", file=sys.stderr, flush=True)
            time.sleep(5 * (attempt + 1))
    if i % 25 == 0:
        save()
        print(f"progress {i}/{len(todo)}", file=sys.stderr, flush=True)
    time.sleep(INTERVAL)

save()
priced = sum(1 for v in cache.values() if v.get("lowest_price") is not None)
print(f"DONE. {len(cache)} releases cached, {priced} priced.", file=sys.stderr, flush=True)
