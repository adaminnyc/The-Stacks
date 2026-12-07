#!/usr/bin/env bash
# Refresh The Stacks without starting a long-lived HTTP server.
# Suitable for cron, systemd timers, or Hermes no-agent cron jobs.
set -euo pipefail

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$REPO_ROOT"

echo "=== Nightly refresh started at $(date -Is) ==="

# refresh.sh handles Spotify rate limits internally while preserving its cache.
# Do not pass --serve here: cron must be able to exit when the work is done.
./refresh.sh

echo "=== Running test suite ==="
python3 -m unittest -v test_discogs_auth.py test_check_stacks_cron.py test_spotify.py test_data_spotify.py
node smoke.js
node smoke_toggle.js
node smoke_spotify.js
node smoke_keyboard.js

echo "=== Nightly refresh completed at $(date -Is) ==="
