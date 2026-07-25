#!/usr/bin/env python3
"""Resolve Discogs collection entries to Spotify albums and cache the results."""
import difflib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent
ENV_FILE = BASE / ".spotify.env"
COLLECTION_FILE = BASE / "raw_collection.json"
MASTERS_FILE = BASE / "masters.json"
CACHE_FILE = BASE / "spotify.json"
REQUEST_INTERVAL = float(os.environ.get("SPOTIFY_INTERVAL_SECONDS", "2.1"))


class SpotifyRateLimited(RuntimeError):
    def __init__(self, retry_after):
        self.retry_after = retry_after
        super().__init__(f"Spotify rate limit; retry after {retry_after} seconds")


def clean_artist(value):
    value = (value or "").split(" / ", 1)[0]
    value = re.sub(r"\s*\(\d+\)$", "", value)
    value = re.sub(r"\s+&\s+His\b.*$", "", value, flags=re.I)
    return value.strip()


def clean_title(value):
    value = (value or "").strip()
    noisy = r"edition|anniversary|remaster|deluxe|soundtrack|original motion picture|expanded|reissue|mono|stereo|\b\d{4}\b"
    value = re.sub(rf"\s*[\[(][^\])]*(?:{noisy})[^\])]*[\])]", "", value, flags=re.I)
    return re.sub(r"\s+", " ", value).strip()


def spotify_search_url(title, artist):
    query = " ".join(x for x in (clean_artist(artist), clean_title(title)) if x)
    return "https://open.spotify.com/search/" + urllib.parse.quote(query, safe="")


def _norm(value):
    value = clean_title(value).casefold()
    value = re.sub(r"[^\w]+", " ", value, flags=re.UNICODE)
    return " ".join(value.split())


def _similarity(a, b):
    return difflib.SequenceMatcher(None, _norm(a), _norm(b)).ratio()


def choose_album(items, title, artist):
    """Return the best credible Spotify album match, otherwise None."""
    artist = clean_artist(artist)
    title = clean_title(title)
    ranked = []
    for item in items or []:
        names = [a.get("name", "") for a in item.get("artists", [])]
        artist_score = max((_similarity(artist, name) for name in names), default=0)
        title_score = _similarity(title, item.get("name", ""))
        score = title_score * 0.65 + artist_score * 0.35
        ranked.append((score, title_score, artist_score, item))
    if not ranked:
        return None
    score, title_score, artist_score, item = max(ranked, key=lambda row: row[0])
    if score < 0.72 or title_score < 0.62 or artist_score < 0.58:
        return None
    result = dict(item)
    result["match_score"] = round(score, 3)
    return result


def load_env(path=ENV_FILE):
    values = {}
    for raw in Path(path).read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip("'\"")
    return values


class SpotifyClient:
    def __init__(self, client_id, client_secret):
        self.client_id = client_id
        self.client_secret = client_secret
        self.token = None
        self.expires_at = 0

    def authenticate(self):
        body = urllib.parse.urlencode({
            "grant_type": "client_credentials",
            "client_id": self.client_id,
            "client_secret": self.client_secret,
        }).encode()
        req = urllib.request.Request(
            "https://accounts.spotify.com/api/token", data=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=30) as response:
            data = json.load(response)
        self.token = data["access_token"]
        self.expires_at = time.time() + int(data.get("expires_in", 3600)) - 60

    def search_albums(self, title, artist, limit=10):
        if not self.token or time.time() >= self.expires_at:
            self.authenticate()
        query = f'album:"{clean_title(title)}" artist:"{clean_artist(artist)}"'
        url = "https://api.spotify.com/v1/search?" + urllib.parse.urlencode({
            "q": query, "type": "album", "limit": limit,
        })
        for attempt in range(5):
            req = urllib.request.Request(url, headers={"Authorization": "Bearer " + self.token})
            try:
                with urllib.request.urlopen(req, timeout=30) as response:
                    return json.load(response).get("albums", {}).get("items", [])
            except urllib.error.HTTPError as exc:
                if exc.code == 401 and attempt == 0:
                    self.authenticate()
                    continue
                if exc.code == 429:
                    wait = int(exc.headers.get("Retry-After", "2"))
                    if wait > 60:
                        raise SpotifyRateLimited(wait) from exc
                    time.sleep(wait)
                    continue
                if 500 <= exc.code < 600:
                    time.sleep(2 ** attempt)
                    continue
                raise
        return []


def save_cache(cache, path=CACHE_FILE):
    tmp = Path(str(path) + ".tmp")
    tmp.write_text(json.dumps(cache, indent=2, sort_keys=True) + "\n")
    os.replace(tmp, path)


def resolve_collection():
    creds = load_env()
    client_id = creds.get("SPOTIFY_CLIENT_ID", "")
    secret = creds.get("SPOTIFY_CLIENT_SECRET", "")
    if not client_id or not secret or client_id.startswith("YOUR_") or secret.startswith("YOUR_"):
        raise SystemExit("Spotify credentials are missing from .spotify.env")

    rows = json.loads(COLLECTION_FILE.read_text())
    unique = {}
    for row in rows:
        bi = row["basic_information"]
        unique[str(bi["id"])] = bi
    masters = json.loads(MASTERS_FILE.read_text()) if MASTERS_FILE.exists() else {}
    cache = json.loads(CACHE_FILE.read_text()) if CACHE_FILE.exists() else {}
    todo = [(rid, bi) for rid, bi in unique.items() if rid not in cache]
    print(f"{len(cache)} cached, {len(todo)} Spotify lookups to run", file=sys.stderr, flush=True)

    client = SpotifyClient(client_id, secret)
    client.authenticate()
    for index, (rid, bi) in enumerate(todo, 1):
        artists = bi.get("artists") or []
        artist = artists[0].get("name", "") if artists else ""
        title = bi.get("title", "")
        mid = str(bi.get("master_id") or 0)
        master = masters.get(mid, {}) if mid != "0" else {}

        try:
            # Pass 1: strict search with release title/artist
            items = client.search_albums(title, artist)
            match = choose_album(items, title, artist)

            # Pass 2: canonical Discogs master title with the release's credited artist.
            # Spotify does not expose a Discogs master-id lookup endpoint; the master
            # title is the cleaner cross-service identifier.
            if not match and master.get("title"):
                master_title = master["title"]
                if master_title != title:
                    items2 = client.search_albums(master_title, artist)
                    match2 = choose_album(items2, master_title, artist)
                    if match2 and (not match or match2.get("match_score", 0) > match.get("match_score", 0)):
                        match = match2

            # Pass 3: very loose - drop edition words, try artist-only
            if not match:
                loose_title = re.sub(r"\s*[\[(][^\]\)]*(?:edition|anniversary|remaster|deluxe|soundtrack|original motion picture|expanded|reissue|mono|stereo|\b\d{4}\b)[^\]\)]*[\])]", "", title, flags=re.I)
                loose_title = re.sub(r"\s+", " ", loose_title).strip()
                if loose_title != title:
                    items3 = client.search_albums(loose_title, artist)
                    match3 = choose_album(items3, loose_title, artist)
                    if match3:
                        match = match3

            cache[rid] = {
                "spotify_id": match.get("id") if match else None,
                "url": (match.get("external_urls") or {}).get("spotify") if match else None,
                "matched_title": match.get("name") if match else None,
                "matched_artist": ((match.get("artists") or [{}])[0]).get("name") if match else None,
                "score": match.get("match_score") if match else None,
                "searched": True,
            }
        except SpotifyRateLimited as exc:
            save_cache(cache)
            hours = exc.retry_after / 3600
            raise SystemExit(f"Spotify rate-limited this app. Cache saved; retry in about {hours:.1f} hours.")
        except urllib.error.HTTPError as exc:
            print(f"release {rid}: Spotify HTTP {exc.code}; stopping with cache preserved", file=sys.stderr)
            save_cache(cache)
            raise
        if index % 25 == 0:
            save_cache(cache)
            print(f"progress {index}/{len(todo)}", file=sys.stderr, flush=True)
        time.sleep(REQUEST_INTERVAL)
    save_cache(cache)
    matched = sum(1 for entry in cache.values() if entry.get("url"))
    print(f"DONE: {len(cache)} searched, {matched} direct album matches, {len(cache)-matched} fallbacks", file=sys.stderr)


if __name__ == "__main__":
    resolve_collection()
