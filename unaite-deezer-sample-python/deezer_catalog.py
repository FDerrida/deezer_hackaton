"""Find a recommended song in the Deezer catalog (public search API, no login needed).

Returns the Deezer track id, link and a 30-second preview MP3, so a recommendation becomes a
playable Deezer track. Full-length playback needs the Player SDK and a Premium account (see app.js).
"""
import json
import re
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from tls import https_handler

SEARCH_URL = 'https://api.deezer.com/search'
MAX_RESPONSE = 512 * 1024
PREVIEW_HOST = re.compile(r'https://cdnt?-preview\.dzcdn\.net/')


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def public_transport(query):
    """GET the fixed Deezer search endpoint: no redirects, bounded read, timeout. Returns parsed JSON."""
    url = SEARCH_URL + '?' + urlencode({'q': query, 'limit': 10})
    req = Request(url, headers={'Accept': 'application/json'})
    try:
        with build_opener(_NoRedirect(), https_handler()).open(req, timeout=10) as response:
            raw = response.read(MAX_RESPONSE + 1)
    except HTTPError as exc:
        exc.close()
        return None
    except Exception:
        return None
    if len(raw) > MAX_RESPONSE:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return None


def normalize(text):
    """Lowercase, drop bracketed qualifiers ("(Remastered 2009)") and " - Live" style suffixes."""
    text = re.sub(r'[\(\[].*?[\)\]]', ' ', str(text).casefold())
    text = re.split(r'\s+-\s+', text)[0]
    return re.sub(r'[^\w]+', ' ', text).strip()


def score(item, title, artist):
    got_title, got_artist = normalize(item.get('title', '')), normalize((item.get('artist') or {}).get('name', ''))
    want_title, want_artist = normalize(title), normalize(artist)
    points = 0
    if got_artist == want_artist:
        points += 2
    elif want_artist and (want_artist in got_artist or got_artist in want_artist):
        points += 1
    if got_title == want_title:
        points += 2
    elif want_title and got_title.startswith(want_title):
        points += 1
    return points


def find_track(title, artist, transport=public_transport):
    """Best Deezer match for title + artist, or None. Requires the artist to match at least partly."""
    data = transport(f'{title} {artist}')
    items = data.get('data') if isinstance(data, dict) else None
    if not isinstance(items, list):
        return None
    best, best_points = None, 0
    for item in items:
        if not isinstance(item, dict) or not item.get('readable', True):
            continue
        points = score(item, title, artist)
        if points > best_points:  # Ties keep Deezer's own ranking.
            best, best_points = item, points
    if best is None or best_points < 3:  # Needs the artist and at least part of the title to line up.
        return None
    preview = best.get('preview') or ''
    album = best.get('album') or {}
    return {
        'id': best.get('id'),
        'title': best.get('title', ''),
        'artist': (best.get('artist') or {}).get('name', ''),
        'album': album.get('title', ''),
        'duration': best.get('duration'),
        'link': best.get('link') or f'https://www.deezer.com/track/{best.get("id")}',
        'preview': preview if PREVIEW_HOST.match(preview) else '',
        'cover': album.get('cover_medium', ''),
    }


def resolve(tracks, transport=public_transport):
    """Attach a `deezer` entry (or None) to each {'title', 'artist', ...} recommendation, in place.
    Several songs are looked up in parallel (a list of ten would otherwise take ~3 s)."""
    pending = [track for track in tracks if 'deezer' not in track]
    if len(pending) <= 1:
        for track in pending:
            track['deezer'] = find_track(track['title'], track['artist'], transport)
        return tracks
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=min(6, len(pending))) as pool:
        found = list(pool.map(lambda t: find_track(t['title'], t['artist'], transport), pending))
    for track, match in zip(pending, found):
        track['deezer'] = match
    return tracks
