#!/usr/bin/env python3
import json
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parent


def load_baked_records():
    lines = (BASE / 'app' / 'data.js').read_text().splitlines()
    return json.loads(lines[1].removeprefix('window.RECORDS=').removesuffix(';'))


class BakedSpotifyDataTests(unittest.TestCase):
    def test_every_record_has_safe_spotify_url(self):
        records = load_baked_records()
        self.assertTrue(records)
        for record in records:
            self.assertIn('spotify_url', record)
            self.assertTrue(record['spotify_url'].startswith(('https://open.spotify.com/album/', 'https://open.spotify.com/search/')))
            self.assertNotIn(' ', record['spotify_url'])

    def test_spotify_match_flag_agrees_with_url_type(self):
        for record in load_baked_records():
            self.assertEqual(record['spotify_match'], '/album/' in record['spotify_url'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
