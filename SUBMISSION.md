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
