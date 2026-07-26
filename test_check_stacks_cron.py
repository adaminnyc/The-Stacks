"""Behavior tests for the The Stacks cron-status script."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent
SCRIPT = ROOT / "scripts" / "check_stacks_cron.sh"
REFRESH_JOB_ID = "fc684e195c50"


class CheckStacksCronTests(unittest.TestCase):
    def test_reports_only_the_active_refresh_job(self) -> None:
        """The retired Spotify job must not be queried or reported."""
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            calls = tmp_path / "hermes-calls.txt"
            fake_hermes = tmp_path / "hermes"
            fake_hermes.write_text(
                "#!/usr/bin/env bash\n"
                "set -euo pipefail\n"
                "printf '%s\\n' \"$*\" >> \"$HERMES_CALL_LOG\"\n"
                "if [[ \"$1 $2\" == 'cron list' ]]; then\n"
                f"  printf 'job_id: {REFRESH_JOB_ID}\\nname: Nightly The Stacks refresh\\n\\n'\n"
                "elif [[ \"$1 $2\" == 'cron runs' ]]; then\n"
                "  printf 'completed\\n'\n"
                "fi\n"
            )
            fake_hermes.chmod(0o755)
            env = os.environ | {
                "PATH": f"{tmp}:{os.environ['PATH']}",
                "HERMES_CALL_LOG": str(calls),
                # The wrapper used by the scheduled job currently exports this;
                # the implementation must still ignore a retired ID.
                "STACKS_SPOTIFY_JOB_ID": "3b3fbf4619be",
                "STACKS_REFRESH_JOB_ID": REFRESH_JOB_ID,
            }
            result = subprocess.run(
                ["bash", str(SCRIPT)], cwd=ROOT, env=env,
                capture_output=True, text=True, check=False,
            )

            self.assertEqual(result.returncode, 0, result.stderr)
            recorded_calls = calls.read_text().splitlines()
            self.assertEqual(
                recorded_calls,
                ["cron list", f"cron runs {REFRESH_JOB_ID} --limit 2"],
            )
            self.assertNotIn("3b3fbf4619be", result.stdout)
            self.assertIn(f"Hermes job {REFRESH_JOB_ID}", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
