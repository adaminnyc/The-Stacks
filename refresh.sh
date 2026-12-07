#!/usr/bin/env bash
# Refresh the collection from Discogs and rebuild the app data.
#   ./refresh.sh          -> re-fetch collection, enrich only NEW masters, rebuild
#   ./refresh.sh --serve  -> also (re)start the local server on :8412
# Run from the repository root and load private local configuration if present.
set -euo pipefail
cd "$(dirname "$0")"
if [[ -f .stacks.env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .stacks.env
  set +a
fi
: "${DISCOGS_USERNAME:?Create .stacks.env from .stacks.env.example and set DISCOGS_USERNAME.}"
: "${DISCOGS_TOKEN:?Create .stacks.env from .stacks.env.example and set DISCOGS_TOKEN. Discogs rejects unauthenticated API requests with HTTP 401.}"

echo "==> fetching collection…"
python3 fetch.py

echo "==> enriching new masters (resumable, authenticated 50 req/min)…"
python3 enrich.py

echo "==> pricing releases (resumable, authenticated 50 req/min)…"
python3 price.py

if [[ -f .spotify.env ]]; then
  echo "==> resolving Spotify albums (resumable)…"
  if ! python3 spotify.py; then
    echo "==> Spotify resolution did not complete; preserving cached direct links and rebuilding with search fallbacks."
  fi
else
  echo "==> Spotify credentials not configured; using search links"
fi

echo "==> rebuilding app data…"
python3 build_data.py

echo "==> smoke test…"
if command -v node >/dev/null 2>&1; then
  node smoke.js | tail -3
  node smoke_spotify.js
else
  echo "(node not found, skipped)"
fi

if [[ "${1:-}" == "--serve" ]]; then
  pkill -f "http.server 8412" 2>/dev/null || true
  sleep 1
  (cd app && nohup python3 -m http.server 8412 --bind "${BIND:-0.0.0.0}" >/dev/null 2>&1 &)
  echo "==> serving on ${BIND:-0.0.0.0}:8412"
  hostname -I 2>/dev/null | tr ' ' '\n' | grep -v '^$' | sed 's|^|    http://|;s|$|:8412|'
  echo "    (set BIND=127.0.0.1 to restrict to localhost)"
fi
echo "done."
