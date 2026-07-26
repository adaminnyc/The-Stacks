#!/usr/bin/env bash
# Report The Stacks freshness and the scheduled nightly-refresh status.
# Set STACKS_REFRESH_JOB_ID when using Hermes.
set -euo pipefail

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$REPO_ROOT"

echo "=== The Stacks Status Check $(date -u) ==="
echo

if command -v hermes >/dev/null 2>&1; then
    cron_listing=$(hermes cron list)
    if [[ -n "${STACKS_REFRESH_JOB_ID:-}" ]]; then
        job_id="$STACKS_REFRESH_JOB_ID"
        echo "--- Hermes job $job_id ---"
        # Print only the first live job block, not IDs embedded in old errors.
        printf '%s\n' "$cron_listing" | awk -v job_id="$job_id" '
            index($0, job_id) { found = 1 }
            found { print }
            found && /^$/ { exit }
            END { if (!found) exit 1 }
        ' || echo "  (job not found)"
        echo "  Recent execution attempts:"
        hermes cron runs "$job_id" --limit 2 || true
        echo
    fi
else
    echo "Hermes CLI unavailable; skipping cron job history."
    echo
fi

echo "=== Data Freshness ==="
if [[ ! -f app/data.js ]]; then
    echo "WARNING: app/data.js is missing"
else
    stat -c "app/data.js modified: %y" app/data.js
    python3 - <<'PY'
from pathlib import Path
import json

for line in Path("app/data.js").read_text(encoding="utf-8").splitlines():
    if line.startswith("window.META=") and line.endswith(";"):
        try:
            meta = json.loads(line[len("window.META="):-1])
        except json.JSONDecodeError as exc:
            print(f"WARNING: window.META is invalid JSON: {exc}")
        else:
            print("Generated:", meta.get("generated", "unknown"))
            print("Collection:", meta.get("total", "unknown"), "records;",
                  meta.get("enriched", "unknown"), "enriched;",
                  meta.get("priced", "unknown"), "priced")
        break
else:
    print("WARNING: window.META assignment not found in app/data.js")
PY
fi


echo
echo "=== Server Health ==="
curl --noproxy '*' -sS -o /dev/null -w "HTTP %{http_code} -- %{time_total}s\n" "${STACKS_HEALTH_URL:-http://127.0.0.1:8412/}" --connect-timeout 5 || echo "Server not responding"
