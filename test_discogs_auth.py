"""Tests for shared Discogs authentication across the pipeline.

Discogs began rejecting unauthenticated API requests with HTTP 401 on
2026-12-02, including public lookups such as /releases/{id}. Every pipeline
stage must therefore send an Authorization header.
"""
from __future__ import annotations

import importlib
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

PIPELINE_SCRIPTS = ("fetch.py", "enrich.py", "price.py")


class DiscogsAuthHelperTests(unittest.TestCase):
    def setUp(self) -> None:
        self._saved = os.environ.get("DISCOGS_TOKEN")

    def tearDown(self) -> None:
        if self._saved is None:
            os.environ.pop("DISCOGS_TOKEN", None)
        else:
            os.environ["DISCOGS_TOKEN"] = self._saved

    def _module(self):
        import discogs_auth

        return importlib.reload(discogs_auth)

    def test_headers_carry_token_and_user_agent(self) -> None:
        os.environ["DISCOGS_TOKEN"] = "unit-test-token"
        headers = self._module().headers()

        self.assertEqual(headers["Authorization"], "Discogs token=unit-test-token")
        self.assertTrue(headers["User-Agent"], "a User-Agent is still required")

    def test_whitespace_only_token_is_treated_as_missing(self) -> None:
        os.environ["DISCOGS_TOKEN"] = "   \n"
        with self.assertRaises(SystemExit):
            self._module().headers()

    def test_missing_token_exits_with_actionable_guidance(self) -> None:
        os.environ.pop("DISCOGS_TOKEN", None)
        with self.assertRaises(SystemExit) as ctx:
            self._module().headers()

        message = str(ctx.exception)
        self.assertIn("DISCOGS_TOKEN", message)
        self.assertIn(".stacks.env", message)

    def test_token_is_not_exposed_in_repr_or_url_helpers(self) -> None:
        os.environ["DISCOGS_TOKEN"] = "secret-value-123"
        mod = self._module()
        # The token must travel as a header, never as a query parameter, so it
        # cannot leak into server logs or local command traces.
        self.assertNotIn("token=", getattr(mod, "UA", ""))
        self.assertFalse(
            hasattr(mod, "token_query_string"),
            "query-string auth would leak the token into request logs",
        )

    def test_authenticated_rate_is_faster_but_under_the_cap(self) -> None:
        os.environ["DISCOGS_TOKEN"] = "unit-test-token"
        rate = self._module().RATE_PER_MIN

        self.assertGreater(rate, 22, "authenticated tier should beat the old 22/min")
        self.assertLessEqual(rate, 60, "Discogs authenticated cap is 60/min")


class PipelineUsesSharedAuthTests(unittest.TestCase):
    def test_no_stage_sends_an_unauthenticated_request(self) -> None:
        for name in PIPELINE_SCRIPTS:
            source = (ROOT / name).read_text(encoding="utf-8")
            with self.subTest(script=name):
                self.assertNotRegex(
                    source,
                    re.compile(r"headers\s*=\s*\{\s*[\"']User-Agent[\"']\s*:[^}]*\}"),
                    "stage still builds a User-Agent-only header dict",
                )
                self.assertIn("discogs_auth", source, "stage must use shared auth")

    def test_each_stage_fails_fast_without_a_token(self) -> None:
        env = dict(os.environ)
        env.pop("DISCOGS_TOKEN", None)
        env["DISCOGS_USERNAME"] = "someone"
        for name in PIPELINE_SCRIPTS:
            with self.subTest(script=name):
                result = subprocess.run(
                    [sys.executable, name], cwd=ROOT, env=env,
                    capture_output=True, text=True, timeout=60,
                )
                self.assertNotEqual(result.returncode, 0)
                combined = result.stdout + result.stderr
                self.assertIn("DISCOGS_TOKEN", combined)


if __name__ == "__main__":
    unittest.main(verbosity=2)
