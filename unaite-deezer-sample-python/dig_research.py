"""Sourced story cards for DeezerDig.

One Gemini request with Google Search grounding returns several short stories about a song and the world
around it, each tied to the web pages it was drawn from. Nothing here comes from the model's memory alone:
a card without a source is dropped.
"""
import re

LENSES = ('SONG', 'SCENE', 'ERA', 'SOUND', 'LOOK', 'RIPPLE', 'WORDS')
WEAK_SOURCES = ('youtube.', 'youtu.be', 'genius.', 'paroles', 'lyrics', 'musixmatch', 'azlyrics', 'amazon.', 'fnac.', 'apple.com',
                'spotify.', 'deezer.', 'tiktok.', 'shazam.', 'instagram.', 'facebook.')


def weak(source):
    title = (source.get('title') or '').lower()
    return any(word in title for word in WEAK_SOURCES)

PROMPT = """You research music culture for a listener of the song {subject}.
Search the web, then write {count} short story cards. Each card looks through ONE lens, in this order of preference:
SONG (the story of this recording), SCENE (the city, crews and rivals around it), ERA (what was changing in music and
society then), SOUND (the production idea or sample and where it came from), LOOK (fashion, artwork, video, dance),
RIPPLE (who it influenced, what it changed), WORDS (what the artist has publicly said, paraphrased, never a made-up quote).
Widen the story beyond the artist's biography: this is about the culture around the music.

Rules:
- Every card must rest on ONE concrete fact: a name, a number, a date, a place or an event. A card that only describes
  how the music sounds or feels, in adjectives, is not allowed: leave that lens out and write fewer cards.
- Prefer what the press, encyclopedias, official charts and the artist's own interviews say. Avoid video pages,
  lyrics sites and shops as your basis.
- Only facts you found in the search results. No invented sessions, lawsuits, feuds, dates or quotes. Nothing about
  private life, health or relationships.
- Tone: a friend with a juicy, true tidbit. Punchy, a little cheeky, never a history lesson.
- Write in {language}.
{avoid}
Output exactly one card per line, nothing else, in this form:
LENS | HEADLINE (at most five words, no full stop) | TEXT (one or two short sentences, at most 34 words) | IMAGE | SAY
IMAGE is the ONE real person, band, city or place this card is most about, as a plain name. Always fill it.
SAY is the same card as you would SAY it out loud to a friend: the same facts, nothing added, in two to four very short
sentences, with contractions and a natural lead-in (vary it: "Okay, so...", "Get this.", "So here's the thing.").
In SAY only, write numbers as words. In TEXT and HEADLINE keep digits (2020, 39 days). Never translate or change names
of artists, songs, albums or groups, in any field.
Example line:
SCENE | Marseille united its crews | In 2020, eight rappers from rival districts recorded one track together. | Marseille | Okay, so get this. In twenty-twenty, eight rappers from rival parts of Marseille got on one track. Together. That just didn't happen before."""


def research(client, model, subject, language='English', count=6, avoid=()):
    """Returns a list of {'lens', 'headline', 'text', 'sources': [{'title', 'url'}]} with at least one source each."""
    from google.genai import types
    avoid_line = ('- Do not repeat these stories: ' + '; '.join(avoid) + '\n') if avoid else ''
    prompt = PROMPT.format(subject=subject, count=count, language=language, avoid=avoid_line)
    response = client.models.generate_content(
        model=model, contents=prompt,
        config=types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())], max_output_tokens=2048))
    text = response.text or ''
    meta = getattr(response.candidates[0], 'grounding_metadata', None) if response.candidates else None
    chunks = [getattr(c, 'web', None) for c in (getattr(meta, 'grounding_chunks', None) or [])]
    sources = [{'title': (w.title or '').strip(), 'url': w.uri} if w and w.uri else None for w in chunks]
    supports = []
    for support in getattr(meta, 'grounding_supports', None) or []:
        segment = getattr(support, 'segment', None)
        if segment is not None:
            supports.append((segment.start_index or 0, segment.end_index or 0, list(support.grounding_chunk_indices or [])))
    raw, cards, offset = text.encode('utf-8'), [], 0   # the API gives positions in bytes
    for line in text.split('\n'):
        start, end = offset, offset + len(line.encode('utf-8'))
        offset = end + 1
        parts = [re.sub(r'^[\s*#>\-\d.)]+|[\s*]+$', '', p) for p in line.split('|')]
        if len(parts) < 3 or parts[0].upper() not in LENSES or not parts[1] or not parts[2]:
            continue
        found = []
        for s_start, s_end, indices in supports:
            if s_start < end and s_end > start:
                for i in indices:
                    if 0 <= i < len(sources) and sources[i] and sources[i] not in found:
                        found.append(sources[i])
        clean = re.sub(r'\s*\[\d+(?:,\s*\d+)*\]', '', parts[2]).strip()
        found.sort(key=weak)                     # the press and encyclopedias first, video and lyrics pages last
        image = parts[3] if len(parts) > 3 and 1 < len(parts[3]) <= 60 else ''
        say = re.sub(r'\s*\[\d+(?:,\s*\d+)*\]', '', parts[4]).strip() if len(parts) > 4 and len(parts[4]) > 20 else ''
        cards.append({'lens': parts[0].upper(), 'headline': parts[1].rstrip('.'), 'text': clean, 'sources': found[:3],
                      'image': image, 'say': say})
    del raw
    known = [s for s in sources if s]
    if cards and known and not any(card['sources'] for card in cards):
        for card in cards:                      # the API did not say which page backs which line: cite the pages used
            card['sources'] = known[:2]
    cards = [card for card in cards if card['sources']]
    strong = [card for card in cards if not weak(card['sources'][0])]
    return strong if len(strong) >= 3 else cards    # keep well-sourced cards only, when there are enough of them
