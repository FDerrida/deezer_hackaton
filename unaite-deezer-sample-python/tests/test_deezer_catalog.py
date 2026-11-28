"""Offline tests for matching recommendations to Deezer catalog tracks."""
import unittest


def item(track_id, title, artist, preview='https://cdnt-preview.dzcdn.net/api/x.mp3?hdnea=1', readable=True):
    return {'id': track_id, 'title': title, 'readable': readable, 'artist': {'name': artist},
            'album': {'title': 'Album', 'cover_medium': 'https://e-cdns-images.dzcdn.net/c.jpg'},
            'link': f'https://www.deezer.com/track/{track_id}', 'preview': preview, 'duration': 180}


class CatalogTests(unittest.TestCase):
    def test_prefers_matching_artist_and_title_over_ranking(self):
        from deezer_catalog import find_track
        results = {'data': [item(1, 'Something', 'Some Cover Band'), item(2, 'Something (Remastered 2009)', 'The Beatles')]}
        found = find_track('Something', 'The Beatles', lambda q: results)
        self.assertEqual(found['id'], 2)
        self.assertEqual(found['link'], 'https://www.deezer.com/track/2')

    def test_requires_artist_match(self):
        from deezer_catalog import find_track
        results = {'data': [item(1, 'Something', 'Shirley Bassey')]}
        self.assertIsNone(find_track('Something', 'The Beatles', lambda q: results))

    def test_skips_unreadable_and_bad_previews(self):
        from deezer_catalog import find_track
        results = {'data': [item(1, 'My Sweet Lord', 'George Harrison', readable=False),
                            item(2, 'My Sweet Lord - 2014 Remaster', 'George Harrison', preview='https://evil.test/x.mp3')]}
        found = find_track('My Sweet Lord', 'George Harrison', lambda q: results)
        self.assertEqual(found['id'], 2)
        self.assertEqual(found['preview'], '')  # Only Deezer preview hosts are passed to the browser.

    def test_failed_search_returns_none_and_resolve_marks_tracks(self):
        from deezer_catalog import find_track, resolve
        self.assertIsNone(find_track('x', 'y', lambda q: None))
        tracks = [{'title': 'x', 'artist': 'y'}, {'title': 'a', 'artist': 'b', 'deezer': {'id': 9}}]
        calls = []
        resolve(tracks, lambda q: calls.append(q) or {'data': []})
        self.assertEqual(tracks[0]['deezer'], None)
        self.assertEqual(tracks[1]['deezer'], {'id': 9})  # Already resolved: not searched again.
        self.assertEqual(calls, ['x y'])


if __name__ == '__main__':
    unittest.main()
