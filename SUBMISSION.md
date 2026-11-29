# Submission text: DeezerDig

*Français : [SUBMISSION.fr.md](SUBMISSION.fr.md)*

Ready-to-paste text for the Discord channel #soumissions. The organisers had not posted an exact format when this was written. Check with the staff, then replace everything in square brackets.

---

**Project:** DeezerDig ("Dig")
**Team:** Flowzy
**Team members:** [names]
**Track:** 1, GenAI and hyper-personalisation

**One-line pitch:** Don't just listen. Dig. Tap one button on the song that is playing and get the sourced stories behind it, told by your own guide.

**Description**

Streaming gives you every song, but not the story behind it. With DeezerDig, a song is playing on Deezer and you tap **Dig**, next to **Lyrics**. You get short, swipeable story cards about the song and the culture around it: the scene, the era, the sound, the look, and what came after. Each card is written from a live web search and shows its source. A card without a source is dropped. You can ask questions by text or by voice, and the guide answers out loud. At the end you get a dig playlist that you can save to Deezer, and you can share the dig with a friend.

**How it is personalised**

- A dig starts from the song you are playing and from your favourite artists on Deezer.
- The start page offers artists, scenes and eras from your own taste.
- You choose a Flow mood (Love, Workout, Chill…) and it shapes the stories.
- You choose your guide and its voice (Culture Guide, Music Professor, Host, Music Journalist), or you create your own guide from one sentence.
- A Daily Dig card on the home page comes from your earlier digs and favourites.
- It works in English and French.

**Tech used**

- Deezer: OAuth login (PKCE), GraphQL API for the listener's favourites and playlists, web player SDK for playback.
- Google Gemini with Google Search grounding for the sourced cards, the answers and the next song.
- Gradium for voice: speech-to-text and text-to-speech, with interruption and voice commands.
- Python and Flask on the server. Plain HTML, CSS and JavaScript in the browser.

**How to run**

1. `cd unaite-deezer-sample-python`
2. `python3 -m venv .venv && source .venv/bin/activate && python -m pip install -r requirements.txt`
3. Copy `.env.example` to `.env` and fill in the Deezer IDs from the hackathon portal, `GEMINI_API_KEY` and `GRADIUM_API_KEY`.
4. `python app.py`
5. Open `http://localhost:3000/dig` (it must be exactly `localhost:3000`) and click **Connect Deezer**.

Full instructions are in `unaite-deezer-sample-python/README.md`.

**Limits, stated honestly:** this is a web app at phone size that runs on a laptop. Facts depend on web sources and can still be wrong, which is why every card shows its source. The artist and label studio, partner-verified sources and a native mobile app are the vision, not built.

**Links**

- Repository (private): https://github.com/FDerrida/deezer_hackaton [how the jury gets access]
- Backup demo video: [link]
- Pitch deck: [link, or "presented live from the /pitch page"]

---

## Submission form: what to have ready

| The form asks for | Our answer |
|---|---|
| Team name | Flowzy |
| Each member: full name, email, school (3 required, 4th optional) | [fill in: name, email, school, for each member] |
| Project name | DeezerDig |
| Pitch (2 sentences max) | Streaming gives you every song, but not the story behind it. DeezerDig turns the song you are playing into swipeable, sourced story cards about its culture, with a guide you can talk to. |
| GitHub repository link | https://github.com/FDerrida/deezer_hackaton [must be public, see the note below] |
| Setup instructions | `unaite-deezer-sample-python/README.md` (French: `README.fr.md`) |
| Live demo or demo video link | [fill in: video link, set to "anyone with the link"] |
| Pitch deck link | [fill in: link to the slides, set to "anyone with the link"] |

Note on "public": the organisers ask for every link to be public. The repository is private today, and the starter kit says
the Deezer SDK, API and dataset are for the hackathon only. Ask the staff which they want (public repository, or an
invitation for the judges) before changing the visibility. Test every link in a private browser window.

Pitch format (staff message): one session from 14:00 in the cafeteria. 4 minutes to present, 2 minutes of questions.

## Slide text (for the pitch deck)

1. **Culture** — Every song carries a culture. We rarely hear it.
2. **Belief** — Music is art. Art is culture.
3. **Swipe** — The story continues. The music follows. *(live demo)*
4. **Talk** — And I can ask. Out loud. *(live demo)*
5. **Made for you** — It knows what I love. *(live demo)*
6. **Share** — My friend gets the story too. *(live demo)*
7. **Come back** — Tomorrow, the dig continues. *(live demo)*
8. **Why Deezer** — A reason to open the app.
9. **How** — Three pieces, working live: Deezer, Gemini with Google Search, Gradium voice.
10. **Close** — Don't just listen. Dig.
11. **Questions** — If they ask…
