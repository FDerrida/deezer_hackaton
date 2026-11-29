"""Local OAuth + Pipe sample. Run a single process on localhost:3000."""
import base64
import hashlib
import json
import logging
import math
import os
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from media import fetch_media, valid_media
from tls import https_handler
from voice import VoiceBackend, VoiceError, build_system_prompt
from culture_guide import JOIN_CUE, MUSIC_CUES, RESUME_CUE, agent_persona, build_guide_prompt, design_persona, persona_voice, context_profile, save_export, to_home_format
from deezer_catalog import public_transport as deezer_public, resolve as resolve_tracks
from summary import label as summary_label, load_constraints, load_persona, playlist_from_conversation
from summary import summarize as summarize_conversation
from dig_research import research as dig_research, answer as dig_answer, next_song as dig_next_song, interpret as dig_interpret
from flask import Response, Flask, g, jsonify, redirect, request, send_file
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge

ORIGIN = 'http://localhost:3000'
CALLBACK = ORIGIN + '/callback'
# Pages a login may return to (the form's `next` field); anything else goes home. A fixed list, so the
# login can't be used to send someone to another site.
RETURN_PAGES = ('/', '/dig', '/pitch', '/playground')
TOKEN_URL = 'https://oauth.deezer.com/token'
PIPE_URL = 'https://pipe.deezer.com/api'
COOKIE = 'unaite_sample'
SESSION_TTL = 12 * 3600
MAX_RESPONSE = 1024 * 1024
MAX_SESSIONS = 1000
log = logging.getLogger('app')
MAX_NOTES = 1500
MAX_UTTERANCE = 2000
MAX_TALK_MESSAGES = 120
LIVE_EXAMPLE = 'example_1'  # The home page's example folder that /talk reads context from and writes to.
DIG_CACHE = {}  # first cards per song and language, kept in memory for an hour
LANGUAGES = {'en': 'English', 'fr': 'French', 'es': 'Spanish', 'pt': 'Portuguese', 'de': 'German'}
VOICE_ID = re.compile(r'[A-Za-z0-9_-]{4,64}')
# Best-effort personalization. These field names are guesses at the Pipe schema: any query that
# errors is skipped. Check the real schema in the Playground (introspection) and adjust.
PROFILE_QUERIES = [
    ('Favourite artists', 'query VoiceFavArtists { me { user { favorites { artists(first: 15) '
                          '{ edges { node { name } } } } } } }'),
    ('Favourite tracks', 'query VoiceFavTracks { me { user { favorites { tracks(first: 15) '
                         '{ edges { node { title } } } } } } }'),
]
SEARCH_QUERIES = {
    'artists': 'query VoiceArtists($q: String!) { search(query: $q) { results { artists(first: 5) '
               '{ edges { node { id name } } } } } }',
    'tracks': 'query VoiceTracks($q: String!) { search(query: $q) { results { tracks(first: 5) '
              '{ edges { node { id title duration } } } } } }',
}


class UpstreamError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def upstream_transport(url, payload, headers):
    """Fixed HTTPS destinations, no redirects, bounded reads and a timeout."""
    if url not in (TOKEN_URL, PIPE_URL):
        raise UpstreamError()
    req = Request(url, data=json.dumps(payload).encode(), method='POST',
                  headers={'Content-Type': 'application/json', 'Accept': 'application/json', **headers})
    try:
        with build_opener(NoRedirect(), https_handler()).open(req, timeout=20) as response:
            return response.status, response.read(MAX_RESPONSE + 1)
    except HTTPError as exc:
        # Log only the status and Deezer's error name/description; never codes or tokens.
        detail = ''
        try:
            body = json.loads(exc.read(4096) or b'{}')
            err = body.get('error') if isinstance(body, dict) else None
            if isinstance(err, dict):
                detail = f"{err.get('type', '')} {err.get('message', '')}".strip()
            elif isinstance(body, dict):
                detail = f"{err or ''} {body.get('error_description', '')}".strip()
        except Exception:
            pass
        log.warning('Deezer %s returned HTTP %s %s', 'token' if url == TOKEN_URL else 'Pipe', exc.code, detail[:200])
        exc.close()
        raise UpstreamError() from None
    except Exception as exc:
        log.warning('Deezer %s request failed: %s', 'token' if url == TOKEN_URL else 'Pipe', type(exc).__name__)
        raise UpstreamError() from None


def load_env(path):
    """Read simple KEY=VALUE lines. Existing process variables take precedence."""
    if not path.is_file():
        return
    for line in path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        key, value = key.strip(), value.strip()
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key):
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if value:  # An empty template line must not shadow credentials found elsewhere.
            os.environ.setdefault(key, value)


@dataclass
class Session:
    expires: float
    generation: int = 0
    csrf: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    access: str = ''
    refresh: str = ''
    token_expires: float = 0
    pending: dict | None = None
    lock: threading.RLock = field(default_factory=threading.RLock)
    talk_system: str = ''
    talk_voice: str = ''
    talk_language: str = 'en'
    talk_mode: str = ''
    talk_messages: list = field(default_factory=list)
    talk_history: list = field(default_factory=list)  # The last finished guide conversation, for Continuer.
    talk_lock: threading.Lock = field(default_factory=threading.Lock)


def collect_strings(value, out, limit=15):
    """Gather name/title strings from an arbitrarily shaped GraphQL result."""
    if len(out) >= limit:
        return out
    if isinstance(value, dict):
        for key, item in value.items():
            if key in ('name', 'title') and isinstance(item, str) and item.strip() and item not in out:
                out.append(item.strip()[:80])
            else:
                collect_strings(item, out, limit)
    elif isinstance(value, list):
        for item in value:
            collect_strings(item, out, limit)
    return out[:limit]


def create_app(config=None, *, transport=upstream_transport, media_transport=fetch_media, now=time.time, root=None,
               voice=None, catalog=deezer_public):
    root = Path(root) if root is not None else Path(__file__).resolve().parent
    settings = os.environ if config is None else config
    client_id = settings.get('DEEZER_CLIENT_ID', '').strip()
    app_id = settings.get('DEEZER_APP_ID', '').strip()
    if client_id.startswith('YOUR_'):
        client_id = ''
    if app_id.startswith('YOUR_'):
        app_id = ''
    app = Flask(__name__, static_folder=None)
    app.config['MAX_CONTENT_LENGTH'] = 65536
    sessions = {}
    guard = threading.RLock()
    sdk = root / 'node_modules/@deezer/sdk-player/build/umd/index.js'
    agent_dir = root / 'deezer_music_agent'  # Persona/behaviour/recommendation config (AGENTS_*.json).
    # Data folders live next to the kit or inside it: prefer the kit-local copy.
    def data_dir(name):
        inside, outside = root / name, root.parent / name
        return inside if inside.is_dir() else outside
    # Example data (pre-written discussion, chosen musical context).
    def examples_dir():
        return data_dir('examples')
    if voice is None:
        voice = VoiceBackend(settings.get('GRADIUM_API_KEY', '').strip(),
                             settings.get('GRADIUM_VOICE_ID', '').strip(),
                             gemini_key=settings.get('GEMINI_API_KEY', '').strip(),
                             model=settings.get('GEMINI_MODEL', '').strip())

    def error(name, status):
        return jsonify(error=name), status

    def new_session():
        sid = secrets.token_urlsafe(32)
        session = Session(expires=now() + SESSION_TTL)
        with guard:
            if len(sessions) >= MAX_SESSIONS:
                return None
            sessions[sid] = session
        g.sid, g.session, g.cookie = sid, session, sid
        return session

    def active(session):
        with guard:
            return sessions.get(g.sid) is session and session.expires > now()

    def call(url, payload, headers=None):
        try:
            status, raw = transport(url, payload, headers or {})
            if not 200 <= status < 300 or len(raw) > MAX_RESPONSE:
                raise UpstreamError()
            result = json.loads(raw)
            if not isinstance(result, dict):
                raise UpstreamError()
            return result
        except Exception:
            raise UpstreamError() from None

    def set_tokens(session, data):
        # OAuth refresh responses may omit a replacement refresh token.
        # Initial code exchange has no prior token, so omission still fails.
        access, refresh, expiry = data.get('access_token'), data.get('refresh_token', session.refresh), data.get('expires_in')
        if (not isinstance(access, str) or not access or not isinstance(refresh, str) or not refresh
                or isinstance(expiry, bool) or not isinstance(expiry, (int, float))
                or not math.isfinite(expiry) or expiry <= 0):
            # Name what's missing (never the values) so a failed login can be diagnosed.
            log.warning('Deezer token response rejected: fields present=%s, access=%s, refresh=%s, expires_in=%r',
                        sorted(data), bool(access), bool(refresh), type(expiry).__name__)
            raise UpstreamError()
        session.access, session.refresh = access, refresh
        session.token_expires = now() + expiry

    def ensure_token(session, force=False):
        if not active(session) or not session.access:
            return error('login_required', 401)
        if force or session.token_expires <= now() + 30:
            generation = session.generation
            try:
                data = call(TOKEN_URL, {'grant_type': 'refresh_token', 'client_id': client_id,
                                        'refresh_token': session.refresh})
                with guard:
                    if not active(session) or session.generation != generation:
                        return error('login_required', 401)
                    set_tokens(session, data)
            except UpstreamError:
                with guard:
                    if not active(session) or session.generation != generation:
                        return error('login_required', 401)
                    session.access = session.refresh = ''
                    session.token_expires = 0
                return error('refresh_failed', 401)
        return None

    @app.before_request
    def protect():
        if request.host != 'localhost:3000':
            return error('forbidden', 403)
        g.cookie = None
        g.sid = request.cookies.get(COOKIE, '')
        with guard:
            for sid in list(sessions):
                if sessions[sid].expires <= now():
                    del sessions[sid]
            g.session = sessions.get(g.sid)
        if request.method == 'POST':
            if request.headers.get('Origin') != ORIGIN or g.session is None:
                return error('forbidden', 403)
            if request.path == '/api/summary':
                request.max_content_length = 512 * 1024  # Carries a whole conversation; other routes keep 64 KiB.
            request.get_data()  # Enforce the size cap even for bodyless endpoints.
            csrf = request.headers.get('X-CSRF-Token', '')
            if not csrf and request.mimetype == 'application/x-www-form-urlencoded':
                csrf = request.form.get('csrf', '')
            if not secrets.compare_digest(csrf.encode(), g.session.csrf.encode()):
                return error('forbidden', 403)
            # Cancel in-flight work before waiting for the session's network lock.
            # A new login supersedes both an older exchange and a pending refresh.
            if request.path in ('/login', '/logout'):
                with guard:
                    if not active(g.session):
                        return error('forbidden', 403)
                    g.session.generation += 1
                    g.generation = g.session.generation
                    g.session.pending = None
                    g.session.access = g.session.refresh = ''
                    g.session.token_expires = 0
                    if request.path == '/logout':
                        sessions.pop(g.sid, None)

    @app.after_request
    def response_headers(response):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['Referrer-Policy'] = 'no-referrer' if request.path == '/callback' else 'same-origin'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'SAMEORIGIN'  # the pitch page shows Dig in a phone frame
        response.headers['Content-Security-Policy'] = (
            "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
            "connect-src 'self' https://*.deezer.com https://*.dzcdn.net wss://live.deezer.com "
            "wss://api.gradium.ai wss://*.api.gradium.ai; "
            "media-src 'self' blob: https://*.deezer.com https://*.dzcdn.net; img-src 'self' data: https://*.dzcdn.net https://upload.wikimedia.org https://thumb.wikimedia.org; "
            "worker-src 'self' blob:; form-action 'self' https://oauth.deezer.com https://account.deezer.com; "
            "frame-ancestors 'self'; base-uri 'none'; object-src 'none'"
        )
        if getattr(g, 'cookie', None):
            response.set_cookie(COOKIE, g.cookie, httponly=True, samesite='Lax',
                                path='/', max_age=SESSION_TTL)
        return response

    @app.errorhandler(RequestEntityTooLarge)
    def body_too_large(_exc):
        return error('body_too_large', 413)

    @app.errorhandler(BadRequest)
    def bad_request(_exc):
        return error('invalid_request', 400)

    @app.get('/')
    def index():
        return send_file(root / 'public/index.html')

    @app.get('/playground')
    def playground():
        return send_file(root / 'public/playground.html')

    @app.get('/playground.mjs')
    def playground_js():
        return send_file(root / 'public/playground.mjs', mimetype='text/javascript')

    @app.get('/playground.css')
    def playground_css():
        return send_file(root / 'public/playground.css', mimetype='text/css')

    @app.get('/examples/<path:name>')
    def example(name):
        parts = name.split('/')
        if len(parts) != 2 or not all(re.fullmatch(r'[a-z0-9_-]+', part) for part in parts):
            return error('invalid_request', 400)
        path = examples_dir() / parts[0] / f'{parts[1]}.json'
        if not path.is_file():
            return error('not_found', 404)
        return send_file(path)

    def read_agent_json(name):
        try:
            data = json.loads((agent_dir / name).read_text(encoding='utf-8'))
            return data if isinstance(data, dict) else None
        except (OSError, ValueError):
            return None

    @app.get('/api/persona')
    def get_persona():
        personas = read_agent_json('AGENTS_personas.json')
        if personas is None:
            return error('not_found', 404)
        listed = personas.get('personas') if isinstance(personas.get('personas'), dict) else {}
        public = {key: {k: p.get(k) for k in ('name', 'role', 'mission', 'tone', 'style', 'ideal_for', 'custom')}
                         | {'voices': {lang: v.get('name', '') for lang, v in (p.get('voices') or {}).items() if isinstance(v, dict)}}
                         # Voice ids let a page play a short sample of each guide before it is chosen.
                         | {'voiceIds': {lang: v.get('voice_id', '') for lang, v in (p.get('voices') or {}).items() if isinstance(v, dict)}}
                  for key, p in listed.items() if isinstance(p, dict)}
        return jsonify(selected=personas.get('selected_persona') or '', personas=public)

    @app.post('/api/persona')
    def set_persona():
        """Persist the chosen persona into the agent's JSON files (the live Culture Guide reads it)."""
        body = request.get_json(silent=True)
        personas = read_agent_json('AGENTS_personas.json')
        if personas is None:
            return error('not_found', 404)
        key = body.get('persona') if isinstance(body, dict) and set(body) == {'persona'} else None
        if not isinstance(key, str) or key not in (personas.get('personas') or {}):
            return error('invalid_request', 400)
        personas['selected_persona'] = key
        (agent_dir / 'AGENTS_personas.json').write_text(json.dumps(personas, indent=2, ensure_ascii=False) + '\n',
                                                        encoding='utf-8')
        config = read_agent_json('AGENTS_config.json')
        if config is not None:
            config['default_persona'] = key
            (agent_dir / 'AGENTS_config.json').write_text(json.dumps(config, indent=2, ensure_ascii=False) + '\n',
                                                          encoding='utf-8')
        return jsonify(selected=key)

    @app.post('/api/persona/custom')
    def create_persona():
        """Create a guide from a free description, with a matching Gradium voice per language, and select it."""
        body = request.get_json(silent=True)
        description = body.get('description') if isinstance(body, dict) and set(body) == {'description'} else None
        if not isinstance(description, str) or not 3 <= len(description.strip()) <= 500:
            return error('invalid_request', 400)
        personas = read_agent_json('AGENTS_personas.json')
        if personas is None:
            return error('not_found', 404)
        if not voice.available:
            return error('voice_not_configured', 400)
        try:
            persona = design_persona(voice.llm, voice.model, description.strip(), voice.catalog())
        except VoiceError:
            return error('llm_failed', 502)
        listed = personas.setdefault('personas', {})
        slug = re.sub(r'[^a-z0-9]+', '_', persona['name'].lower()).strip('_')[:30] or 'guide'
        key, n = 'custom_' + slug, 2
        while key in listed:
            key, n = f'custom_{slug}_{n}', n + 1
        listed[key] = persona
        personas['selected_persona'] = key
        (agent_dir / 'AGENTS_personas.json').write_text(json.dumps(personas, indent=2, ensure_ascii=False) + '\n',
                                                        encoding='utf-8')
        return jsonify(selected=key, persona={k: persona[k] for k in ('name', 'role', 'mission', 'style', 'ideal_for')}
                       | {'voices': {lang: v['name'] for lang, v in persona['voices'].items()}})

    @app.post('/api/context')
    def save_context():
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or set(body) - {'example', 'tracks'}:
            return error('invalid_request', 400)
        name, tracks = body.get('example'), body.get('tracks')
        if (not isinstance(name, str) or not re.fullmatch(r'[a-z0-9_-]+', name)
                or not isinstance(tracks, list) or len(tracks) > 200):
            return error('invalid_request', 400)
        cleaned = []
        for item in tracks:
            if not isinstance(item, dict) or set(item) - {'artist', 'track', 'deezer_track_id'}:
                return error('invalid_request', 400)
            entry = {}
            for key in ('artist', 'track', 'deezer_track_id'):
                value = item.get(key) or ''
                if not isinstance(value, str) or len(value) > 200:
                    return error('invalid_request', 400)
                entry[key] = value
            cleaned.append(entry)
        directory = examples_dir() / name
        if not directory.is_dir():
            return error('not_found', 404)
        payload = {'description': "Contexte musical choisi par l'utilisateur (Culture Guide).",
                   'tracks': cleaned}
        (directory / 'liked_songs.json').write_text(
            json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        return jsonify(saved=True, count=len(cleaned))

    @app.get('/api/summary-constraints')
    def summary_constraints():
        path = data_dir('make_summary') / 'summary_constraints.json'
        if not path.is_file():
            return error('not_found', 404)
        return send_file(path)

    @app.post('/api/summary')
    def save_summary():
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or set(body) - {'example', 'request'}:
            return error('invalid_request', 400)
        name, payload = body.get('example'), body.get('request')
        if (not isinstance(name, str) or not re.fullmatch(r'[a-z0-9_-]+', name)
                or not isinstance(payload, dict)
                or set(payload) - {'persona', 'conversation', 'playlist', 'context_tracks', 'variant', 'language'}):
            return error('invalid_request', 400)
        persona = payload.get('persona')
        if not isinstance(persona, str) or len(persona) > 100:
            return error('invalid_request', 400)
        variant = payload.get('variant', 'story')
        if not isinstance(variant, str) or variant not in ('story', 'friends'):
            return error('invalid_request', 400)
        playlist = payload.get('playlist')
        if not isinstance(playlist, list) or len(playlist) > 100:
            return error('invalid_request', 400)
        for item in playlist:
            if not isinstance(item, dict) or set(item) - {'artist', 'track', 'deezer_track_id', 'reason'}:
                return error('invalid_request', 400)
            if any(not isinstance(value, str) or len(value) > 300 for value in item.values()):
                return error('invalid_request', 400)
        context_tracks = payload.get('context_tracks')
        if not isinstance(context_tracks, list) or len(context_tracks) > 200:
            return error('invalid_request', 400)
        for item in context_tracks:
            if not isinstance(item, dict) or set(item) - {'artist', 'track', 'deezer_track_id'}:
                return error('invalid_request', 400)
            if any(not isinstance(value, str) or len(value) > 200 for value in item.values()):
                return error('invalid_request', 400)
        conversation = payload.get('conversation')
        if not isinstance(conversation, dict):
            return error('invalid_request', 400)
        raw = json.dumps(payload, ensure_ascii=False)
        if len(raw) > 256 * 1024:
            return error('invalid_request', 400)
        directory = data_dir('make_summary')
        if not directory.is_dir():
            return error('not_found', 404)
        language = payload.get('language') or conversation.get('language') or 'en'
        if language not in LANGUAGES:
            return error('invalid_request', 400)
        record = {'example': name, **payload, 'variant': variant, 'language': language}
        (directory / 'summary_request.json').write_text(
            json.dumps(record, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        # Write the summary itself (Gemini, checked against summary_constraints.json; template otherwise).
        playlist = [{'artist': item.get('artist', ''), 'track': item['track'],
                     'deezer_track_id': item.get('deezer_track_id', ''), 'reason': item.get('reason', '')}
                    for item in playlist if item.get('track', '').strip()]
        if not playlist:  # Not matched on Deezer yet: the conversation's own recommendations.
            playlist = playlist_from_conversation(conversation)
        persona_data, persona_key = load_persona(agent_dir, persona)
        constraints = load_constraints(directory / 'summary_constraints.json')
        source = {**record, 'playlist': playlist}
        args = (source, constraints, persona_data, variant, language, LANGUAGES[language])
        try:
            result = voice.summarize(*args) if hasattr(voice, 'summarize') else summarize_conversation(None, '', *args)
        except VoiceError:
            result = summarize_conversation(None, '', *args)
        # A 30-second preview per checkpoint, for the narration's background music without a Deezer login.
        lookups = [{'title': c['track'], 'artist': c['artist']} for c in result['checkpoints']]
        try:
            resolve_tracks(lookups, catalog)
        except Exception:  # The catalogue is optional here: the summary is still valid without previews.
            lookups = [{} for _ in lookups]
        checkpoints = []
        for item, found in zip(result['checkpoints'], lookups):
            deezer = found.get('deezer') or {}
            checkpoints.append({'artist': item['artist'], 'track': item['track'], 'label': summary_label(item),
                                'deezer_track_id': item.get('deezer_track_id') or str(deezer.get('id') or ''),
                                'preview': deezer.get('preview', '')})
        voice_id = persona_voice(agent_dir, language, persona_key) or getattr(voice, 'voice_id', '')
        output = {'example': name, 'variant': variant, 'language': language, 'persona': persona_key,
                  'source': result['source'], 'summary': result['text'], 'checkpoints': checkpoints}
        (directory / 'summary_result.json').write_text(
            json.dumps(output, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        return jsonify(saved=True, playlist_size=len(playlist), variant=variant, language=language,
                       persona=persona_key, personaName=persona_data.get('name', ''), source=result['source'],
                       summary=result['text'], checkpoints=checkpoints, voiceId=voice_id)

    @app.get('/app.js')
    def javascript():
        return send_file(root / 'public/app.js', mimetype='text/javascript')

    @app.get('/styles.css')
    def styles():
        return send_file(root / 'public/styles.css', mimetype='text/css')

    @app.get('/talk')
    def talk_page():
        # The live Culture Guide now lives in the home page's Conversation section.
        return redirect('/#conversation-title', code=302)

    @app.get('/voice-engine.js')
    def voice_engine_js():
        return send_file(root / 'public/voice-engine.js', mimetype='text/javascript')

    @app.get('/guide-live.js')
    def guide_live_js():
        return send_file(root / 'public/guide-live.js', mimetype='text/javascript')

    @app.get('/summary-voice.js')
    def summary_voice_js():
        return send_file(root / 'public/summary-voice.js', mimetype='text/javascript')

    @app.get('/talk-worklet.js')
    def talk_worklet():
        return send_file(root / 'public/talk-worklet.js', mimetype='text/javascript')

    # DeezerDig interface.
    @app.get('/dig')
    def dig_page():
        return send_file(root / 'public/dig.html')

    @app.get('/pitch')
    def pitch_page():
        return send_file(root / 'public/pitch.html')

    @app.get('/<name>.<ext>')
    def dig_asset(name, ext):
        if name not in ('dig', 'pitch') or ext not in ('js', 'css'):
            return error('not_found', 404)
        return send_file(root / f'public/{name}.{ext}', mimetype='text/javascript' if ext == 'js' else 'text/css')

    @app.get('/api/preview/<track_id>')
    def preview(track_id):
        # Deezer's public 30-second preview clip, used for the summary blend and as a playback fallback.
        import json as _json
        import urllib.request as _request
        from urllib.parse import urlparse as _urlparse
        if g.session is None or not g.session.access or not track_id.isdigit() or len(track_id) > 20:
            return error('forbidden', 403)
        try:
            with _request.urlopen('https://api.deezer.com/track/' + track_id, timeout=10) as reply:
                data = _json.loads(reply.read(200000))
        except Exception:
            return error('upstream_failed', 502)
        url = data.get('preview') if isinstance(data, dict) else None
        host = _urlparse(url).hostname if isinstance(url, str) else None
        if not host or not url.startswith('https://') or not host.endswith('.dzcdn.net'):
            return error('no_preview', 404)
        return jsonify(preview=url)

    @app.get('/sdk-player.js')
    def player_sdk():
        if not sdk.is_file():
            return error('sdk_not_installed', 404)
        return send_file(sdk, mimetype='text/javascript')

    @app.get('/api/session')
    def session_info():
        session = g.session or new_session()
        if session is None:
            return error('session_capacity', 503)
        with session.lock:
            return jsonify(authenticated=bool(session.access), csrf=session.csrf, appId=app_id,
                           sdkAvailable=sdk.is_file(), configured=bool(client_id), voiceAvailable=voice.available,
                           expiresAt=int(session.token_expires * 1000) if session.access else None)

    @app.post('/login')
    def login():
        if not client_id:
            return error('not_configured', 400)
        from urllib.parse import urlencode
        session = g.session
        with session.lock:
            if not active(session) or session.generation != g.generation:
                return error('forbidden', 403)
            verifier = secrets.token_urlsafe(64)
            state = secrets.token_urlsafe(32)
            back = request.form.get('next', '/') if request.mimetype == 'application/x-www-form-urlencoded' else '/'
            session.pending = {'state': state, 'verifier': verifier, 'expires': now() + 600,
                               'next': back if back in RETURN_PAGES else '/'}
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
            return redirect('https://oauth.deezer.com/authorize?' + urlencode({
                'response_type': 'code', 'client_id': client_id, 'redirect_uri': CALLBACK, 'scope': 'all',
                'state': state, 'code_challenge': challenge, 'code_challenge_method': 'S256'}), code=303)

    @app.get('/callback')
    def callback():
        session = g.session
        if session is None or any(len(request.args.getlist(k)) != 1 or not request.args[k] for k in ('state', 'code')):
            return error('invalid_callback', 400)
        with session.lock:
            pending = session.pending
            if (not active(session) or not pending or pending['expires'] <= now()
                    or not secrets.compare_digest(pending['state'].encode(), request.args['state'].encode())):
                return error('invalid_callback', 400)
            session.pending = None  # Consume before the network call, including on failure.
            generation = session.generation
            try:
                data = call(TOKEN_URL, {'grant_type': 'authorization_code', 'client_id': client_id,
                                       'redirect_uri': CALLBACK, 'code': request.args['code'],
                                       'code_verifier': pending['verifier']})
                replacement = Session(expires=now() + SESSION_TTL)
                set_tokens(replacement, data)
            except UpstreamError:
                return error('upstream_failed', 502)
            with guard:
                if not active(session) or session.generation != generation:
                    return error('invalid_callback', 400)
                sessions.pop(g.sid, None)
                sid = secrets.token_urlsafe(32)
                sessions[sid] = replacement
                g.sid, g.session, g.cookie = sid, replacement, sid
            return redirect(pending.get('next') or '/', code=303)  # Back to the page the login started from.

    @app.post('/api/token')
    @app.post('/api/refresh')
    @app.post('/api/pipe')
    def api():
        session = g.session
        with session.lock:
            failure = ensure_token(session, force=request.path == '/api/refresh')
            if failure is not None:
                return failure
            if request.path == '/api/refresh':
                return jsonify(refreshed=True)
            if request.path == '/api/token':
                return jsonify(access_token=session.access)
            body = request.get_json(silent=True)
            if (not isinstance(body, dict) or set(body) - {'query', 'variables'}
                    or not isinstance(body.get('query'), str) or not body['query'].strip()
                    or ('variables' in body and not isinstance(body['variables'], dict))):
                return error('invalid_request', 400)
            try:
                return jsonify(call(PIPE_URL, body, {'Authorization': 'Bearer ' + session.access}))
            except UpstreamError:
                return error('upstream_failed', 502)

    @app.post('/api/media')
    def media():
        session = g.session
        with session.lock:
            failure = ensure_token(session)
            if failure is not None:
                return failure
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or not valid_media(body.get('url'), body.get('range', '')):
            return error('invalid_media', 400)
        try:
            status, data, headers = media_transport(body['url'], body.get('range', ''))
            if not active(session):
                return error('login_required', 401)
            return Response(data, status=status, headers=headers)
        except Exception:
            return error('media_failed', 502)

    def pipe(session, query, variables=None):
        """Run one GraphQL query as the session's Deezer user; None when logged out or on failure."""
        with session.lock:
            if not session.access or ensure_token(session) is not None:
                return None
            try:
                return call(PIPE_URL, {'query': query, 'variables': variables or {}},
                            {'Authorization': 'Bearer ' + session.access})
            except UpstreamError:
                return None

    def deezer_profile(session):
        lines = []
        for label, query in PROFILE_QUERIES:
            result = pipe(session, query)
            if result and not result.get('errors'):
                names = collect_strings(result.get('data'), [])
                if names:
                    lines.append(label + ': ' + ', '.join(names))
        return lines

    def search_tool(session):
        def run(query, kind):
            result = pipe(session, SEARCH_QUERIES[kind], {'q': query})
            if result is None:
                return 'Deezer search is unavailable: the listener is not logged in to Deezer.'
            if result.get('errors'):
                return 'Deezer search failed for that query.'
            return json.dumps(result.get('data'), separators=(',', ':'))[:4000]
        return run

    def voice_body(*fields):
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or set(body) - set(fields):
            return None
        return body

    def converse(session, text, hidden=False):
        """One conversational turn under the session's talk lock; returns a Flask response.
        `hidden` marks a cue the listener didn't say (left out of the Culture Guide export)."""
        if not session.talk_lock.acquire(blocking=False):
            return error('voice_busy', 409)
        try:
            if not session.talk_system:
                return error('voice_not_started', 409)
            if len(session.talk_messages) >= MAX_TALK_MESSAGES:
                return error('conversation_full', 409)
            pending = list(session.talk_messages)  # Committed only if the turn succeeds.
            try:
                if session.talk_mode == 'guide':
                    pending.append({'speaker': 'listener', 'text': text, **({'hidden': True} if hidden else {})})
                    turn = voice.guide_reply(session.talk_system, pending)
                    resolve_tracks(turn['play'], catalog)  # Make the recommendation a playable Deezer track.
                    pending.append(turn)
                    reply, play, end = turn['say'], turn['play'], turn.get('end', False)
                    playlist = turn.get('create_playlist')
                else:
                    reply, play, end = voice.reply(session.talk_system, pending, text, search_tool(session)), [], False
                    playlist = None
            except VoiceError:
                return error('llm_failed', 502)
            if not active(session):
                return error('forbidden', 403)
            session.talk_messages = pending
            return jsonify(reply=reply, play=play, end=end, playlist=playlist)
        finally:
            session.talk_lock.release()

    @app.post('/api/voice/finish')
    def voice_finish():
        """Save the Culture Guide conversation and its playlist to discussions/ and return them."""
        session = g.session
        if not session.talk_lock.acquire(blocking=False):
            return error('voice_busy', 409)
        try:
            turns = session.talk_messages
            if session.talk_mode != 'guide' or not any(
                    t['speaker'] == 'listener' and not t.get('hidden') for t in turns):
                return error('nothing_to_save', 409)
            try:
                result = voice.export(turns)
                path = save_export(result, root / 'discussions', 'live')
                # Also publish it in the home page's format, so its Conversation section shows it.
                if (examples_dir() / LIVE_EXAMPLE).is_dir():
                    (examples_dir() / LIVE_EXAMPLE / 'live_culture_guide_discussion.json').write_text(
                        json.dumps(to_home_format(result, session.talk_language), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            except (VoiceError, OSError):
                return error('save_failed', 502)
            session.talk_history = list(turns)  # Kept so the listener can continue it later.
            session.talk_system, session.talk_messages = '', []  # The conversation is over.
            return jsonify(file='discussions/' + path.name, playlist=result['playlist'])
        finally:
            session.talk_lock.release()

    @app.post('/api/voice/start')
    def voice_start():
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('mode', 'notes', 'voiceId', 'language', 'resume')
        if body is None:
            return error('invalid_request', 400)
        mode, notes = body.get('mode', 'casual'), body.get('notes', '')
        voice_id, language = body.get('voiceId', ''), body.get('language', 'en')
        resume = body.get('resume', False)
        if (mode not in ('guide', 'interview', 'casual') or not isinstance(notes, str) or len(notes) > MAX_NOTES
                or not isinstance(voice_id, str) or (voice_id and not VOICE_ID.fullmatch(voice_id))
                or language not in LANGUAGES or not isinstance(resume, bool) or (resume and mode != 'guide')):
            return error('invalid_request', 400)
        session = g.session
        previous = []
        if resume:
            previous = list(session.talk_history) or last_saved_turns()
            if not previous:
                return error('nothing_to_resume', 409)
        if mode == 'guide':
            profile = deezer_profile(session) + context_profile(examples_dir() / LIVE_EXAMPLE / 'liked_songs.json')
            system = build_guide_prompt(notes.strip(), profile, LANGUAGES[language], agent_persona(agent_dir))
            voice_id = voice_id or persona_voice(agent_dir, language)  # Each persona has its own voice.
            cue = RESUME_CUE if resume else JOIN_CUE
        else:
            system = build_system_prompt(mode, notes.strip(), deezer_profile(session))
            system += f'\n\nConverse in {LANGUAGES[language]}.'
            cue = '(The listener just joined. Start the conversation.)'
        with session.talk_lock:
            session.talk_system, session.talk_voice, session.talk_messages = system, voice_id, previous
            session.talk_mode, session.talk_language = mode, language
        return converse(session, cue, hidden=True)

    def last_saved_turns(limit=40):
        """Turns of the most recent saved live discussion (used to continue after a server restart)."""
        for path in sorted((root / 'discussions').glob('*-live.json'), reverse=True):
            try:
                data = json.loads(path.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                continue
            turns = []
            for turn in data.get('turns') or []:
                if not isinstance(turn, dict):
                    continue
                if turn.get('speaker') == 'guide' and isinstance(turn.get('say'), str):
                    turns.append({'speaker': 'guide', 'say': turn['say'],
                                  'play': [t for t in turn.get('play') or [] if isinstance(t, dict)
                                           and isinstance(t.get('title'), str) and isinstance(t.get('artist'), str)]})
                elif turn.get('speaker') == 'listener' and isinstance(turn.get('text'), str):
                    turns.append({'speaker': 'listener', 'text': turn['text']})
            if turns:
                return turns[-limit:]
        return []

    @app.post('/api/voice/reply')
    def voice_reply():
        body = voice_body('text', 'event')
        if body and 'event' in body:
            # A song ended or was stopped: a fixed hidden cue (never free text) lets the guide continue.
            if set(body) != {'event'} or body['event'] not in MUSIC_CUES:
                return error('invalid_request', 400)
            return converse(g.session, MUSIC_CUES[body['event']], hidden=True)
        text = body.get('text') if body else None
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_UTTERANCE:
            return error('invalid_request', 400)
        return converse(g.session, text.strip())

    @app.post('/api/voice/token')
    def voice_token():
        if not voice.available:
            return error('voice_not_configured', 400)
        try:
            # The same short-lived token opens either Gradium socket: STT (mic) or streaming TTS (voice).
            return jsonify(token=voice.stt_token(),
                           voiceId=g.session.talk_voice or getattr(voice, 'voice_id', ''))
        except VoiceError:
            return error('voice_failed', 502)

    def dig_sourced(make):
        """Runs one search-grounded request, asking the fast model up to three times before giving up."""
        for attempt in range(3):
            try:
                result = make(voice.model)
                if result:
                    return result
            except Exception as exc:
                log.warning('Dig search failed (%s): %s', type(exc).__name__, str(exc)[:160])
        return None

    @app.post('/api/dig/ask')
    def dig_ask():
        """A sourced answer to a listener's question about the song they are exploring."""
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('subject', 'question', 'language', 'guide') or {}
        guide = body.get('guide', '')
        guide = guide.strip()[:300] if isinstance(guide, str) else ''
        subject, question, language = body.get('subject'), body.get('question'), body.get('language', 'en')
        if (not isinstance(subject, str) or not 2 <= len(subject.strip()) <= 200 or not isinstance(question, str)
                or not 2 <= len(question.strip()) <= 300 or language not in LANGUAGES):
            return error('invalid_request', 400)
        card = dig_sourced(lambda model: dig_answer(voice.llm, model, subject.strip(), question.strip(), LANGUAGES[language], guide=guide))
        return jsonify(card) if card else error('research_failed', 502)

    @app.post('/api/dig/next')
    def dig_next():
        """One song with a documented link to the current one, with the pages that confirm it."""
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('subject', 'language', 'avoid') or {}
        subject, language, avoid = body.get('subject'), body.get('language', 'en'), body.get('avoid', [])
        if (not isinstance(subject, str) or not 2 <= len(subject.strip()) <= 200 or language not in LANGUAGES
                or not isinstance(avoid, list) or len(avoid) > 30 or not all(isinstance(a, str) and len(a) <= 160 for a in avoid)):
            return error('invalid_request', 400)
        song = dig_sourced(lambda model: dig_next_song(voice.llm, model, subject.strip(), LANGUAGES[language], avoid=avoid))
        return jsonify(song) if song else error('research_failed', 502)

    @app.post('/api/dig/command')
    def dig_command():
        """Turns one spoken sentence into the list of things to do in the dig session (play, queue, volume, ask…)."""
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('text', 'context') or {}
        text, context = body.get('text'), body.get('context', '')
        if not isinstance(text, str) or not 1 <= len(text.strip()) <= 400 or not isinstance(context, str) or len(context) > 1500:
            return error('invalid_request', 400)
        try:
            return jsonify(actions=dig_interpret(voice.llm, voice.model, text.strip(), context.strip()))
        except Exception as exc:
            log.warning('Dig command failed (%s): %s', type(exc).__name__, str(exc)[:160])
            return error('command_failed', 502)

    @app.get('/api/dig/image')
    def dig_image():
        """A freely licensed picture of a person or place named on a card, from Wikipedia, with its page for credit."""
        if g.session is None or not g.session.access:
            return error('not_authenticated', 401)
        name, lang = request.args.get('q', '').strip(), request.args.get('lang', 'en')
        if not 2 <= len(name) <= 60 or lang not in ('en', 'fr'):
            return error('invalid_request', 400)
        from urllib.parse import quote
        url = (f'https://{lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages|info&inprop=url'
               f'&piprop=thumbnail&pithumbsize=1200&titles={quote(name)}')  # the exact page only, never a search guess
        try:
            with build_opener(https_handler()).open(Request(url, headers={'User-Agent': 'hackathon-demo/1.0'}), timeout=6) as reply:
                pages = (json.loads(reply.read(MAX_RESPONSE)).get('query') or {}).get('pages') or {}
        except Exception:
            return error('image_failed', 502)
        page = next(iter(pages.values()), {})
        thumb = page.get('thumbnail') or {}
        image = thumb.get('source', '')
        # A small original stretched over a whole phone screen looks blurred: only pictures that are big enough.
        if int(thumb.get('width') or 0) < 800 or int(thumb.get('height') or 0) < 600:
            image = ''
        if not image.startswith(('https://upload.wikimedia.org/', 'https://thumb.wikimedia.org/')):
            return jsonify(image='', page='')
        return jsonify(image=image, page=page.get('fullurl', ''), title=page.get('title', ''))

    @app.post('/api/dig/research')
    def dig_research_route():
        """Story cards for DeezerDig, written from a live Google search, each with the pages it came from."""
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('subject', 'language', 'avoid', 'listener', 'seen', 'guide')
        subject = body.get('subject') if body else None
        language, avoid = (body or {}).get('language', 'en'), (body or {}).get('avoid', [])
        listener = (body or {}).get('listener', '')
        listener = listener.strip()[:800] if isinstance(listener, str) else ''
        seen = [x for x in ((body or {}).get('seen') or []) if x in ('SONG', 'SCENE', 'ERA', 'SOUND', 'LOOK', 'RIPPLE', 'WORDS')][:7]
        guide = (body or {}).get('guide', '')
        guide = guide.strip()[:300] if isinstance(guide, str) else ''
        if (not isinstance(subject, str) or not 2 <= len(subject.strip()) <= 200 or language not in LANGUAGES
                or not isinstance(avoid, list) or len(avoid) > 30 or not all(isinstance(a, str) and len(a) <= 120 for a in avoid)):
            return error('invalid_request', 400)
        # The fast model answers in about two seconds, but now and then it skips the search and returns nothing usable.
        # So two requests go out together and the first one with sourced cards wins; if both miss, one more pair.
        from concurrent.futures import ThreadPoolExecutor, as_completed

        def attempt():
            try:
                return dig_research(voice.llm, voice.model, subject.strip(), LANGUAGES[language], avoid=avoid,
                                    listener=listener, seen=seen, guide=guide)
            except Exception as exc:  # no billing for search, a usage limit, a network error
                log.warning('Dig research failed (%s): %s', type(exc).__name__, str(exc)[:160])
                return None

        # The first set of cards for a song is kept for an hour: opening the same song again is instant and does not
        # depend on the search answering a second time.
        import time as _time
        key = (subject.strip(), language, guide, listener, tuple(seen)) if not avoid else None
        kept = DIG_CACHE.get(key) if key else None
        if kept and _time.time() - kept[0] < 3600:
            return jsonify(cards=kept[1])
        cards = None
        for round_number in range(3):
            pool = ThreadPoolExecutor(max_workers=3)
            try:
                for done in as_completed([pool.submit(attempt) for _ in range(3)]):
                    if done.result():
                        cards = done.result()
                        break
            finally:
                pool.shutdown(wait=False)
            if cards:
                break
            log.warning('Dig research: no sourced card in round %s', round_number + 1)
        if not cards:
            return error('research_failed', 502)
        if key:
            if len(DIG_CACHE) > 200:
                DIG_CACHE.clear()
            DIG_CACHE[key] = (_time.time(), cards)
        return jsonify(cards=cards)

    @app.post('/api/voice/speak')
    def voice_speak():
        if not voice.available:
            return error('voice_not_configured', 400)
        body = voice_body('text', 'voiceId')
        text = body.get('text') if body else None
        voice_id = body.get('voiceId', '') if body else ''
        if (not isinstance(text, str) or not text.strip() or len(text) > MAX_UTTERANCE
                or not isinstance(voice_id, str) or (voice_id and not VOICE_ID.fullmatch(voice_id))):
            return error('invalid_request', 400)
        try:
            audio = voice.speak(text.strip(), voice_id or g.session.talk_voice or None)
        except VoiceError:
            return error('voice_failed', 502)
        return Response(audio, mimetype='audio/wav')

    @app.post('/logout')
    def logout():
        # protect() has already revoked this session, even if a network call is pending.
        response = jsonify(loggedOut=True)
        response.delete_cookie(COOKIE, path='/', httponly=True, samesite='Lax')
        return response

    return app


if __name__ == '__main__':
    load_env(Path(__file__).resolve().parent / '.env')
    # Werkzeug access logs include the OAuth callback query; never log it.
    logging.getLogger('werkzeug').disabled = True
    create_app().run(host='127.0.0.1', port=3000, debug=False, use_reloader=False, threaded=True, load_dotenv=False)
