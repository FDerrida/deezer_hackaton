# DeezerDig, by team Flowzy

*Français : [README.fr.md](README.fr.md)*

Deezer × Unaite hackathon, Paris, 28–29 November 2026. Track 1: GenAI and hyper-personalisation.

**Don't just listen. Dig.**

## What it is

A song is playing on Deezer. The listener taps **Dig**. They get short story cards about the song and the culture around it. They swipe from one card to the next while the music plays.

Each card is written from a live web search, and each card shows its source. The stories start from the song that is playing and from the listener's favourite artists. The listener can also talk to a guide by voice and ask questions.

## 2-minute demo path

1. Open `http://localhost:3000/dig` in a desktop browser. The page is designed at phone size.
2. Click **Connect Deezer** and sign in with the team Deezer account.
3. On the home page, tap a song tile. The song plays, and a small player appears at the bottom.
4. Tap the small player to open the full player. Tap **Dig**, next to **Lyrics**. (The small player also has a **Dig** button.)
5. Swipe up through the cards. You can also scroll with two fingers, or press the down arrow. Each card has a headline, a short story and a link to its source.
6. Press and hold the heart to react to a card.
7. Tap **Another song**. The guide moves to a song that has a documented link to the first one.
8. Tap **Talk to your guide** and allow the microphone. Ask a question out loud, or type it. You can also say "next", "back", "pause" or "play" and a song name.
9. Tap **✕** at the top right. You see **Your dig playlist**. You can tap **Save as Deezer playlist**, or the share icon at the top right.
10. Other ways in: on the home page, tap the **Dig** tile to choose an artist, a scene or an era from your taste, or to say what you want to explore. The **Daily Dig** card opens one story a day.

To see the pitch and the app side by side, open `http://localhost:3000/pitch`.

## How to run it

You need Python 3.10 or newer. Node.js 22.18 or newer is needed only for the optional Deezer web player.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

On Windows, activate the environment with `.venv\Scripts\activate`.

Fill in `.env`. Never put this file in git.

| Variable | What it is |
|---|---|
| `DEEZER_CLIENT_ID` | OAuth client ID for the team, from the hackathon portal |
| `DEEZER_APP_ID` | Application ID for the web player, from the hackathon portal |
| `GEMINI_API_KEY` | Gemini key (Google AI Studio). Sourced cards need billing on this key |
| `GRADIUM_API_KEY` | Gradium key for voice. The Dig routes also need this key to be set |
| `GRADIUM_VOICE_ID` | Optional. A default voice is used if it is empty |
| `GEMINI_MODEL` | Optional. The default is `gemini-3.5-flash-lite` |

Optional: full songs with the Deezer web player. Use the JFrog token from the portal. Keep the token in the terminal only.

```sh
export JFROG_TOKEN=[your token]
npm run sdk:install
```

Without this step, songs play as 30-second previews.

Start the server:

```sh
python app.py
```

Then:

- Open `http://localhost:3000/dig` or `http://localhost:3000/pitch`.
- The address must be exactly `localhost:3000`. `127.0.0.1` or another port does not work with the Deezer login.
- Click **Connect Deezer** and sign in with the team account.
- If you restart the server, you are signed out. Sign in again.
- Run only one starter app on port 3000 at a time.

Tests:

```sh
python -m unittest discover -s tests
```

The tests use simulated Deezer answers. They do not use the network. A real login, real playback, real search and real voice must be checked by hand.

## The pages

| Page | What it is |
|---|---|
| `/dig` | The product. A Deezer-style home page, a player with a **Dig** button next to **Lyrics**, the dig cards and a recap |
| `/pitch` | The presentation page. The pitch script is on one side and the live app is in a phone frame on the other side |
| `/` | The team's first prototype: the Culture Guide voice page |
| `/playground` | The GraphQL editor from the original starter kit |

The `/pitch` page has **Start pitch** and **Rehearse** buttons, a 6-minute timer, a friend's phone, **Questions** and **Checklist** panels, and an FR/EN switch. It also has a "recorded cards" mode: **Record this dig** saves the cards on screen in the browser, and the same song can replay them later. This is a backup if the network is slow.

## How it works

- **Cards.** The browser calls `POST /api/dig/research`. The server sends one request to Gemini with Google Search grounding. Gemini returns several short stories. Each story is tied to the web pages it came from. A card without a source is dropped. Weak sources such as lyrics sites, shops and social networks do not count.
- **Lenses.** Each card looks at the subject through one lens: the song, the scene, the era, the sound, the look, the ripple, or the words.
- **Questions and next song.** `POST /api/dig/ask` gives a sourced answer to a question. `POST /api/dig/next` finds another song with a documented link to the current one. Both use the same web search.
- **Fallback.** If search grounding is not available (for example, no billing on the Gemini key), the app falls back to a conversational guide. In that case the text has no sources.
- **Style.** Two calibration files guide the writing: `deezer_music_agent/AGENTS_juicy_stories.json` and `deezer_music_agent/AGENTS_history_context.json`. Their examples teach the style only. They are not used as facts.
- **Guides.** The listener chooses a guide from `deezer_music_agent/AGENTS_personas.json`: Culture Guide, Music Professor, Host or Music Journalist. The listener can also create a custom guide from one sentence.
- **Voice.** Gradium does speech-to-text and text-to-speech. In **Talk to your guide** mode, the listener speaks, the guide answers out loud, and the listener can interrupt. Voice commands work in English and French: next, back, another song, pause, louder, quieter, "play …". Each guide has a voice sample. There is also a microphone on the dig start page.
- **Pictures.** Card pictures come from Wikipedia (`GET /api/dig/image`), with a link to the page for credit.
- **Deezer.** Login uses OAuth with PKCE. The listener's data comes from the Deezer GraphQL API through the local server (`POST /api/pipe`). Music plays with the Deezer web player SDK, or as a 30-second preview.

### How it is personalised

- A dig starts from the song that is playing and from the listener's favourite artists.
- The start page offers artists, scenes and eras from the listener's taste.
- The listener chooses a Flow mood (Love, Workout, Happy, Chill, Party, Discovery, Focus). The mood shapes the stories.
- The listener chooses the guide and its voice, or creates their own guide.
- The home page shows a **Daily Dig** card, built from the listener's earlier digs and favourites.
- The interface and the guide work in English and French.

## What is real and what is vision

| Real: in the code today | Vision: not built |
|---|---|
| Sourced story cards from a live web search | A studio where artists and labels add their own stories and photos |
| Questions and "Another song", with sources | Verified sources provided by partners |
| Voice guide with interruption and voice commands | A native mobile app (today there is only the web app at phone size) |
| Four guides, plus custom guides | Stories based on listening history |
| Reactions on cards | |
| A dig playlist at the end, which can be saved to Deezer | |
| Sharing a dig as a link card to a friend (shown on the friend's phone on `/pitch`) | |
| English and French | |

About listening history: the browser asks for `GET /api/listener/profile`, but the server does not have this route. It is a hook for later. Today the app uses favourite artists and tracks only.

## Known limits

- **Facts can still be wrong.** The cards depend on web sources and on a language model. A source can be wrong, and the model can read a source badly. Every card shows its source so that the listener can check.
- **Sourced cards need billing on the Gemini key.** Without it, or when the key reaches its usage limit, the app shows unsourced text from the fallback guide, or an error.
- **The Dig routes need `GRADIUM_API_KEY`.** If the key is missing, the server answers `voice_not_configured`, even for text cards.
- **One full stream per Deezer account.** A second device or the friend's phone plays the 30-second preview.
- **Voice needs microphone permission** in the browser. A noisy room makes speech recognition worse.
- **Search can be slow or return nothing.** The server tries again, and then shows an error with a **Try again** button.
- **Sessions are in memory.** Restarting the server signs everyone out.
- **Local only.** The app runs on `localhost:3000` on one laptop. It is not deployed.
- **Browser storage.** The Flow mood, the Daily Dig, recorded cards and shared digs are kept in the browser's local storage. They are not saved on a server.
- **Saving a playlist changes the team Deezer account.**

## Team

Team **Flowzy**.

## Credits and usage restrictions

- The Deezer SDK, the Deezer APIs and the Deezer dataset are provided for this hackathon only. Do not redistribute or publish them. The private package `@deezer/sdk-player` is not in this repository.
- The Deezer Premium account is for the team only.
- Do not put secrets in git or in shared channels: `.env`, `.npmrc`, the JFrog token, the Gradium key, the Gemini key, the account password.
- This project starts from the Unaite × Deezer Python starter kit. The kit's licence is in [LICENSE](LICENSE) (MIT).
- Voice: Gradium. Text and web search: Google Gemini with Google Search grounding. Card pictures: Wikipedia and Wikimedia Commons.
- Deezer is a trademark of Deezer. The `/dig` page imitates the Deezer look for the demo only. This is a hackathon prototype and not a Deezer product.

---

## The first prototype: Culture Guide (page `/`)

The page at `/` is the team's first idea. It is a voice conversation with a Culture Guide. The guide talks about the culture behind the listener's music, and the recommended songs play during the conversation.

- **Agent.** Choose a guide persona. The personas and rules are in `deezer_music_agent/` (see its [README](deezer_music_agent/README.md)).
- **Music context.** The guide uses the listener's liked songs as context.
- **Conversation.** Talk live with the guide (Gradium for voice, Gemini for the answers).
- **Shareable summary.** The page can write a short summary of the conversation and read it out loud (`summary.py`, `make_summary/`).
- **Command line.** `python culture_guide.py` writes a sample discussion to `discussions/`. Use `--interactive` to type your own answers.

The old address `/talk` now redirects to the Conversation section of this page.

## Notes from the original starter kit

These notes come from the Unaite × Deezer Python starter kit. They are still valid.

### Login

- Get your credentials on the team access page of the hackathon portal, with the private code from the staff.
- This PKCE flow does not need a client secret.
- The OAuth redirect address registered with Deezer must be exactly `http://localhost:3000/callback`.
- The account's rights and the permissions given to the application decide which data and playback are available.

### Optional audio player

Login and GraphQL requests work without the SDK. The private package `@deezer/sdk-player` is installed separately from the official Deezer registry, with the JFrog access given during the event. Put the token in the `JFROG_TOKEN` variable of your terminal, then run `npm run sdk:install`.

The `.env` file holds only the client and application IDs and the API keys. The JFrog token stays in the terminal. Never copy it into code, a README or a repository. The server only serves the installed player file at `/sdk-player.js`. The private package is not redistributed in this repository.

### Main files

- `app.py`: session, OAuth, token refresh, GraphQL relay, and the Dig and voice routes.
- `dig_research.py`: sourced story cards.
- `voice.py`, `culture_guide.py`, `summary.py`: voice, guide and summary.
- `public/dig.*`, `public/pitch.*`: the DeezerDig and pitch pages.
- `public/index.html`, `public/app.js`, `public/styles.css`: the Culture Guide page.
- `tests/`: tests with simulated Deezer answers.

### GraphQL relay

The browser calls `POST /api/pipe` with `{ "query": "…", "variables": {} }`. The server sends the request only to `https://pipe.deezer.com/api`, with the session token. An HTTP 200 answer can still contain GraphQL errors. These errors are kept to help development.

Every POST request checks the origin `http://localhost:3000` and the CSRF token from `GET /api/session`. The browser sends this token in the `X-CSRF-Token` header.

### Sessions and limits

- Tokens are kept in the server's memory, with an HttpOnly, SameSite=Lax session cookie.
- A session lasts 12 hours at most. It is lost when the server restarts.
- The server renews the access token 30 seconds before it expires. If the renewal fails, sign in again.
- For the player SDK, `/api/token` gives the access token to the browser. The page keeps it in memory only. The refresh token is never sent to the browser.
- Request bodies are limited to 64 KiB. Deezer JSON answers are limited to 1 MiB. Outgoing calls have a 20-second limit and refuse redirects.
- Access logs are off, so the OAuth code is never written to a log.
- This development server listens on the local machine only and uses one process. Public hosting would need HTTPS, other cookie settings, shared session storage and a production HTTP server.
- Do not publish `.env`, `.npmrc`, `node_modules` or tokens.

### Local audio relay

The audio relay (`POST /api/media`) needs a signed-in session and the CSRF token. It accepts only signed HTTPS addresses of MP3 files under `cdnt-stream.dzcdn.net/media/`. It keeps `Range` requests, refuses redirects, and sends no cookie and no OAuth token to the CDN. Each answer is limited to 32 MiB.

### TLS error on macOS

If Python shows `CERTIFICATE_VERIFY_FAILED`, check the certificates of your Python installation. With the official python.org installer, run `Install Certificates.command` in the `/Applications/Python 3.x/` folder, then restart the server. Keep TLS verification on.

### GraphQL playground

After login, open `http://localhost:3000/playground`. The editor uses the same session, so there is no token to copy. Choose an example, change the query, and click **Exécuter**. Mutations can change the signed-in account. No history is saved. Editor tests: `npm run test:playground` (Node 22.18+).
