#!/usr/bin/env python3
import io
import time
import unittest
import urllib.error
from unittest.mock import patch

from spotify import SpotifyClient, SpotifyRateLimited, clean_artist, clean_title, spotify_search_url, choose_album


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


class SpotifyMatchingTests(unittest.TestCase):
    def test_discogs_artist_suffix_and_group_credit_are_cleaned(self):
        self.assertEqual(clean_artist("Cream (2)"), "Cream")
        self.assertEqual(clean_artist("André Previn & His Pals"), "André Previn")
        self.assertEqual(clean_artist("John Coltrane / Paul Quinichette"), "John Coltrane")

    def test_edition_noise_is_removed_from_title(self):
        self.assertEqual(clean_title("Zappa In New York (40th Anniversary Edition)"), "Zappa In New York")
        self.assertEqual(clean_title("Super Fly (The Original Motion Picture Soundtrack)"), "Super Fly")
        self.assertEqual(clean_title("Tales: Live In Copenhagen (1964)"), "Tales: Live In Copenhagen")

    def test_search_fallback_is_encoded_and_well_formed(self):
        url = spotify_search_url('Kind of Blue', 'Miles Davis')
        self.assertTrue(url.startswith('https://open.spotify.com/search/'))
        self.assertNotIn(' ', url)
        self.assertIn('Miles%20Davis', url)

    def test_choose_album_selects_strong_artist_and_title_match(self):
        items = [
            {'id': 'wrong', 'name': 'Blue', 'artists': [{'name': 'Various Artists'}], 'external_urls': {'spotify': 'https://open.spotify.com/album/wrong'}},
            {'id': 'right', 'name': 'Kind of Blue (Legacy Edition)', 'artists': [{'name': 'Miles Davis'}], 'external_urls': {'spotify': 'https://open.spotify.com/album/right'}},
        ]
        match = choose_album(items, 'Kind of Blue', 'Miles Davis')
        self.assertEqual(match['id'], 'right')

    def test_choose_album_rejects_unrelated_results(self):
        items = [{'id': 'wrong', 'name': 'Blue Train', 'artists': [{'name': 'John Coltrane'}], 'external_urls': {'spotify': 'https://open.spotify.com/album/wrong'}}]
        self.assertIsNone(choose_album(items, 'A Love Supreme', 'Miles Davis'))

    def test_search_retries_transient_server_error(self):
        client = SpotifyClient('id', 'secret')
        client.token = 'token'
        client.expires_at = time.time() + 3600
        unavailable = urllib.error.HTTPError('https://api.spotify.com/v1/search', 503, 'unavailable', {}, None)
        success = FakeResponse(b'{"albums":{"items":[{"id":"ok"}]}}')
        with patch('spotify.urllib.request.urlopen', side_effect=[unavailable, success]) as urlopen, \
             patch('spotify.time.sleep'):
            self.assertEqual(client.search_albums('Kind of Blue', 'Miles Davis'), [{'id': 'ok'}])
        self.assertEqual(urlopen.call_count, 2)

    def test_search_stops_on_long_rate_limit_without_sleeping(self):
        client = SpotifyClient('id', 'secret')
        client.token = 'token'
        client.expires_at = time.time() + 3600
        limited = urllib.error.HTTPError(
            'https://api.spotify.com/v1/search', 429, 'limited', {'Retry-After': '85420'}, None)
        with patch('spotify.urllib.request.urlopen', side_effect=limited), \
             patch('spotify.time.sleep') as sleep:
            with self.assertRaises(SpotifyRateLimited) as raised:
                client.search_albums('Blue Train', 'John Coltrane')
        self.assertEqual(raised.exception.retry_after, 85420)
        sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
