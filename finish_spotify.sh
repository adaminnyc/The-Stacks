#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ -f .stacks.env ]]; then
  set -a
  source .stacks.env
  set +a
fi
: "${DISCOGS_USERNAME:?Create .stacks.env from .stacks.env.example and set DISCOGS_USERNAME.}"
python3 spotify.py
python3 build_data.py
python3 -m unittest -v test_spotify.py test_data_spotify.py
node smoke.js
node smoke_toggle.js
node smoke_spotify.js
printf '\nSpotify resolution and app rebuild completed successfully.\n'
