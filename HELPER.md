# HELPER.md — Unaite × Deezer hackathon starter

A local starter kit for building on the Deezer API: OAuth login, GraphQL queries through Pipe, and an optional in-browser audio player. Everything runs on `localhost:3000` in a single process.

> Note: a live, voice-driven Culture Guide (Gradium speech + Gemini) is built into the home page's Conversation section; you bring your own Gradium and Gemini keys (see "Adding voice with Gradium" below). This kit gives you the Deezer data + playback foundation to plug them into.

---

## 1. What you get

| Capability | Where | Notes |
|---|---|---|
| Deezer OAuth 2.0 + PKCE login | `app.py` (`/login`, `/callback`) | No client secret needed. Redirect URI must be exactly `http://localhost:3000/callback` |
| GraphQL API access (Pipe) | `POST /api/pipe` | Your browser sends `{"query": "...", "variables": {}}`; the server relays it to `https://pipe.deezer.com/api` with your session token |
| GraphQL Playground | `http://localhost:3000/playground` | Editor + variables + ready-made examples (profile, artist search, permissions, introspection). No token copy-pasting |
| Full audio player | `public/app.js` + `@deezer/sdk-player` | Play/Pause, volume, progress, queue. Requires Player SDK install + `DEEZER_APP_ID` + a Premium account with full rights |
| Audio relay | `POST /api/media` + `media.py` | Streams signed MP3s from `cdnt-stream.dzcdn.net` through the local server (Range requests supported) |
| Session management | `app.py` | Auto token refresh 30s before expiry, CSRF protection, 12h sessions, all in server memory |

Key files:

```
app.py               Flask server: OAuth, sessions, token refresh, /api/pipe, /api/media
media.py             Restricted relay for signed CDN MP3 files
public/index.html    Main UI (login → search → play)
public/app.js        Frontend logic: fetch interception, player wiring, search
public/playground.*  GraphQL Playground page
scripts/install-sdk.mjs  Installs the private @deezer/sdk-player from JFrog
tests/               Offline test suites (Python + Node)
```

---

## 2. Setup

Requirements: **Python 3.10+** (server) and **Node.js 22.18+** (only for the Player SDK install and playground tests).

### 2.1 Credentials

Get your team's IDs at [Mes accès équipe](https://unaite.deezer.events/redeem) using the private code from staff. You can download a ready-made `.env` there, or copy the template:

```sh
cd unaite-deezer-sample-python
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
cp .env.example .env
```

Fill in `.env`:

- `DEEZER_CLIENT_ID` — your team's OAuth client ID (required).
- `DEEZER_APP_ID` — application ID for the Player SDK (required only for audio playback).

Register the OAuth redirect `http://localhost:3000/callback` with Deezer. Hostname and port are **mandatory** — don't change them.

### 2.2 Run

```sh
python app.py
```

Open [http://localhost:3000](http://localhost:3000), click "Se connecter à Deezer", authorize, then search. Full playback requires a Premium account with full rights (the app checks `permissions { access { hasLimitedPermissions } }`).

### 2.3 Optional: the audio player SDK

Login and GraphQL work without it. For playback:

```sh
export JFROG_TOKEN=<token from staff>   # never put this in .env or code
npm run sdk:install
```

This installs `@deezer/sdk-player@8.8.6` and `@deezer/sdk-auth@3.0.2` locally; the server serves it at `/sdk-player.js`. Reload the page afterwards.

### 2.4 Verify
```sh
python -m unittest discover -s tests -v   # Python tests, no network or credentials needed
npm run test:playground                    # Playground tests (Node 22.18+)
```

---

## 3. Using the API from your code

Everything goes through your local server — no tokens in your frontend code.

### GraphQL (read/write Deezer data)

```js
const res = await fetch('/api/pipe', {
  method: 'POST',
  credentials: 'same-origin',
  headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
  body: JSON.stringify({query: `query { search(query: "Daft Punk") { results { artists(first: 5) { edges { node { id name } } } } } }`, variables: {}})
});
```

- Get `session.csrf` from `GET /api/session`.
- One operation per request; body capped at 64 KiB; responses at 1 MiB.
- GraphQL errors are returned as-is (great for iterating); transport errors come back as a fixed `upstream_failed` code.
- Discover the schema with introspection in the Playground (may be blocked depending on API rights).
- Careful: **mutations can modify the logged-in account.**

Useful starter queries (also in the Playground examples):

```graphql
query Profile { me { user { id } } }
query Search($q: String!) { search(query: $q) { results { artists(first: 3) { edges { node { id name } } } } } }
query Permissions { permissions { access { hasLimitedPermissions } } }
```

The player also demonstrates deeper queries: `me { tokens { mediaServiceLicenseToken ... } }` for licenses and `track(trackId) { media { ... } }` for stream tokens.

### Endpoints reference

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/session` | GET | Session info: `authenticated`, `csrf`, `appId`, `sdkAvailable` |
| `/login`, `/logout` | POST | OAuth flow start / session teardown |
| `/api/pipe` | POST | GraphQL relay to Deezer Pipe |
| `/api/token` | POST | Access token for the Player SDK (kept in browser memory only) |
| `/api/refresh` | POST | Force token refresh |
| `/api/media` | POST | Signed-MP3 relay (only `cdnt-stream.dzcdn.net/media/*.mp3`, 32 MiB max) |

---

## 4. Hard limits to design around

- **localhost:3000 only** — the server rejects any other host. Don't run the TypeScript starter on the same port at the same time.
- Sessions live in server memory: 12h max, gone on restart, 1000 concurrent max.
- Track playback needs Premium rights; non-subscribable tracks show as unavailable.
- The media relay only accepts exactly one `hdnea` query param on `cdnt-stream.dzcdn.net` HTTPS MP3 URLs.
- macOS TLS error: run `Install Certificates.command` for your Python version.
- This is a dev server (single process, no HTTPS). Don't ship it as-is, and never commit `.env`, `.npmrc`, or tokens.

---

## 5. Hackathon angles (new-gen audio experience)

The kit gives you: catalog search, artist/track/user data via GraphQL, real playback, and a blank frontend. Ideas matched to the theme:

1. **New playlist creation approaches**
   - Voice-first playlist building: "create a playlist for my Sunday run" → Gradium turns speech into intent → GraphQL search/track queries build the queue.
   - Mood/moment seeding: describe a vibe, sample 10-second previews, swipe to accept/reject, generate the playlist.
   - Collaborative live playlists: multiple browsers (each with its own login) voting on the same queue.

2. **New ways to interact with music**
   - Conversational player: talk to control playback ("skip", "play something calmer") — Gradium for ASR/TTS, the existing player controls for the rest.
   - Hum-to-search: hum a melody, match against search results.
   - Reactive visuals / gesture controls layered on the progress + playback state events the SDK already emits.

3. **User & artist experience**
   - Artist "voice personality": a TTS artist persona that introduces tracks, tells the story behind an album, answers fan questions (grounded on artist metadata from GraphQL).
   - Fan-artist proximity: voice notes, live listening rooms, AI moderator translating shout-outs.
   - Smart artist discovery: "interview mode" where the app narrates an artist's catalog and lets you jump in with questions.

## 6. Adding voice with Gradium

### 6.1 Live Culture Guide (home page → Conversation)

The home page is one flow: **Contexte musical** (pick songs that describe your taste) → **Conversation** (talk with the Culture Guide) → **Lecteur** (the songs it recommends) → **Créer la playlist Deezer**.

In the Conversation section, press **🎙 Parler au Culture Guide**, then talk (or type). The guide shares cultural insight one step at a time, asks what you want to explore next, and recommends real songs fitted to your Contexte musical. Each recommendation appears as a card in the chat and plays in the Lecteur right after the guide talks about it (full track with Premium; 30-second preview otherwise; **⏭ Passer la musique** to talk sooner). Say "stop", "that's enough", "au revoir"… or press **Terminer & enregistrer** to finish: the discussion is saved and the recommendations are ready for **Créer la playlist Deezer**.

```
mic → AudioWorklet (24 kHz PCM) → Gradium STT WebSocket (short-lived token from /api/voice/token)
    → semantic VAD says you stopped talking → /api/voice/reply (Gemini + liked_songs.json context)
    → reply text + recommendation → Gradium TTS WebSocket (streamed, ~0.1 s to first sound)
    → recommendation card (Pipe search with your login) → Deezer player → resolvedTracks → playlist
```

Setup: `GRADIUM_API_KEY` and `GEMINI_API_KEY` in `.env` (optional `GRADIUM_VOICE_ID`; `GEMINI_MODEL`, default `gemini-3.5-flash-lite`), `pip install -r requirements.txt`, restart. Full-track playback needs the Player SDK, `DEEZER_APP_ID`, a login and Premium.

| File | Role |
|---|---|
| `public/guide-live.js` | The live conversation in the Conversation section, wired to app.js (context, cards, player, playlist) |
| `public/voice-engine.js`, `public/talk-worklet.js` | Mic, STT turn-taking, streaming TTS, mic resampling |
| `culture_guide.py` | Guide persona, structured turns (`say` / `play` / `end`), playlist export |
| `deezer_catalog.py` | Public catalogue match (track id, link, preview) for each recommendation |
| `voice.py`, `tls.py` | Gradium + Gemini calls (model fallback, timeouts), certifi-based TLS |
| `app.py` | `/api/voice/start`, `/reply`, `/token`, `/speak`, `/finish` (CSRF-protected; keys stay server-side) |

Tuning: `END_PROB` / `END_STEPS` in `voice-engine.js` control how quickly it decides you've finished talking. `/talk` now redirects to the Conversation section.

### 6.2 Culture Guide → playlist JSON

Every finished conversation is saved twice:

- `discussions/<timestamp>-live.json`: the full discussion (turns with `say`, `play`, `text` including the `[play the music at that moment: Title — Artist]` marker) and `playlist.tracks` with Deezer ids, links and previews.
- `examples/example_1/live_culture_guide_discussion.json`: the same conversation in the home page's format (`messages[].recommendations[]`), which the Conversation section shows after a reload.

Other ways to run it:

- **Terminal interview:** `python culture_guide.py --interactive` (type `bye`, or just say you're done).
- **Simulated:** `python culture_guide.py` generates a discussion where Gemini also plays the listener, starting from "I have just discovered Here Comes The Sun…". Options: `--turns`, `--opening`, `--model`, `--out`.

### 6.3 Building your own

A pragmatic layout:

```
gradio/ or gradium/        your voice module (client or small server)
  - ASR:  mic → transcript ("intent, entities")
  - Brain: map transcript → GraphQL queries via /api/pipe (playlist create, search, play)
  - TTS:  response text → audio → play in browser
```

- The browser already has a session with full GraphQL access; your voice layer just needs to call `/api/pipe` with the same CSRF token (see `public/app.js`'s `post()` helper) or a backend route you add to `app.py`.
- Keep API keys (Gradium, JFrog) in environment variables, never in the repo.
- For playback after "play X", reuse the existing player: build a queue with `Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, id), ...)` as `selectTrack()` does.

## 7. Quick troubleshooting

| Symptom | Fix |
|---|---|
| `configure_client_id` message | Fill `DEEZER_CLIENT_ID` in `.env`, restart |
| `sdk_missing` | `npm run sdk:install` with `JFROG_TOKEN` set, reload |
| `app_id_missing` | Fill `DEEZER_APP_ID` in `.env`, restart |
| `login_required` / `refresh_failed` | Session expired — log in again |
| `graphql_failed` | Check `scope=all` and account rights; try the query in the Playground |
| `playback_failed` | Needs Premium rights on the track; check `hasLimitedPermissions` |
| `invalid_media` | Only signed `cdnt-stream.dzcdn.net` MP3 URLs are relayed |
| OAuth `invalid_callback` | State is single-use and expires in 10 min — restart the login |
