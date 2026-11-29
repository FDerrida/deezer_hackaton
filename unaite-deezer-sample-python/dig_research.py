"""Sourced story cards for DeezerDig.

One Gemini request with Google Search grounding returns several short stories about a song and the world
around it, each tied to the web pages it was drawn from. Nothing here comes from the model's memory alone:
a card without a source is dropped.
"""
import json
import random
import re
from pathlib import Path

# The team's calibration set: what "juicy" means, how to research it, how to tell it, and example stories.
# It teaches flavour. The examples are patterns to learn from, never facts to repeat.
CALIBRATION = Path(__file__).parent / 'deezer_music_agent' / 'AGENTS_juicy_stories.json'


HISTORY = Path(__file__).parent / 'deezer_music_agent' / 'AGENTS_history_context.json'


def _load(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def flavour(examples=3, guide=''):
    """Prompt text built from the team's two calibration sets ('' if neither can be read).

    The "juicy stories" set gives the voice and the kinds of story worth telling. The "music history" set gives the
    rigour: what to verify, which angles to look through, which questions to ask, what to avoid. A historian-like
    guide (professor, journalist) leans on the history set; the others lean on the juicy set.
    """
    juicy, history = _load(CALIBRATION), _load(HISTORY)
    if not juicy and not history:
        return ''
    historian = bool(re.search(r'professor|journalist|historian|educat', guide or '', re.I))
    lines = ["House style (from the team's calibration sets). Examples show the flavour only: never reuse their stories."]
    try:
        if juicy:
            intuition = juicy.get('agent_intuition') or {}
            lines += ['- Voice: ' + str(intuition.get('voice', '')),
                      '- What makes a story worth telling: ' + '; '.join(intuition.get('what_counts_as_juicy') or []) + '.',
                      '- Shape of a story: ' + ' '.join(intuition.get('storytelling_shape') or []),
                      '- Avoid: ' + ' '.join(juicy.get('anti_patterns') or [])]
        if history:
            profile, discovery = history.get('agent_profile') or {}, history.get('dynamic_discovery_instructions') or {}
            if historian:
                lines.append('- For this guide, lead with the historian: ' + str(profile.get('voice', '')))
            lines += ['- Historical rigour: ' + ' '.join(profile.get('research_principles') or []),
                      '- Angles to look through: ' + '; '.join(profile.get('historical_lenses') or []) + '.',
                      '- Questions to research for this subject: ' + ' '.join(discovery.get('questions_to_generate') or []),
                      '- Also avoid: ' + ' '.join(profile.get('avoid') or [])]
        share = (1, 2) if historian else (2, 1)   # how many examples from each set
        pool = juicy.get('examples') or []
        for example in random.sample(pool, k=min(share[0] if examples >= 3 else 1, len(pool))):
            lines.append(f"  * {example.get('subject', '')}: {example.get('fact', '')} (Lesson: {example.get('agent_takeaway', '')})")
        pool = history.get('examples') or []
        for example in random.sample(pool, k=min(share[1] if examples >= 3 else 1, len(pool))):
            lines.append(f"  * {example.get('subject', '')}: {example.get('historical_fact', '')} (Lesson: {example.get('historical_lesson', '')})")
    except (TypeError, AttributeError, ValueError):
        pass
    return '\n'.join(lines) + '\n'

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
- Write HEADLINE, TEXT, SAY and TAG in {language}, lead-ins included (any example in another language only shows the tone).
{avoid}
Output exactly one card per line, nothing else, in this form:
LENS | HEADLINE (at most five words, no full stop) | TEXT (one or two short sentences, at most 34 words) | IMAGE | SAY | TAG
TAG is ONE lowercase word for what this card is really about (for example: album, rivalry, sample, record, fashion, tour, love).
IMAGE is the ONE real person, band, city or place this card is most about, as a plain name. Always fill it.
SAY is the same card as you would SAY it out loud to a friend: the same facts, nothing added, in two to four very short
sentences, with contractions and a natural lead-in (vary it: "Okay, so...", "Get this.", "So here's the thing.").
In SAY only, write numbers as words. In TEXT and HEADLINE keep digits (2020, 39 days). Never translate or change names
of artists, songs, albums or groups, in any field.
Example line:
SCENE | Marseille united its crews | In 2020, eight rappers from rival districts recorded one track together. | Marseille | Okay, so get this. In twenty-twenty, eight rappers from rival parts of Marseille got on one track. Together. That just didn't happen before. | unity"""


def translate(client, model, cards, language):
    """The same cards in another language. The search itself runs in English, where it is most reliable; the facts,
    names, digits and sources are kept exactly, only the wording changes."""
    from google.genai import types
    fields = [{'headline': c.get('headline', ''), 'text': c.get('text', ''), 'say': c.get('say', ''), 'tag': c.get('tag', '')} for c in cards]
    schema = {'type': 'array', 'items': {'type': 'object', 'properties': {k: {'type': 'string'} for k in ('headline', 'text', 'say', 'tag')},
                                         'required': ['headline', 'text', 'say', 'tag']}}
    prompt = (f'Translate EVERY field of EVERY one of these music story cards (headline, text, say and tag) into natural, everyday {language}, as a friend would say them. Keep every fact, '
              'date and digit. Never translate the names of artists, songs, albums or groups. "headline": at most five words. '
              f'"say" is spoken aloud: translate its lead-in too (no English words left), numbers stay written as words. "tag": one lowercase {language} word. '
              'Return the cards in the same order.\n' + json.dumps(fields, ensure_ascii=False))
    out = None
    for _ in range(3):   # a cut-off or malformed answer is asked again: a card must never stay in the wrong language
        try:
            response = client.models.generate_content(model=model, contents=prompt, config=types.GenerateContentConfig(
                response_mime_type='application/json', response_json_schema=schema, max_output_tokens=8000))
            out = json.loads(response.text or '[]')
        except Exception:
            out = None
        if (isinstance(out, list) and len(out) == len(cards) and all(isinstance(t, dict) for t in out)
                and not any((t.get('text') or '').strip() == f['text'].strip() for t, f in zip(out, fields))):   # really translated
            break
        out = None
    if out is None:
        return []        # better no card (the search is tried again) than an English card in a French session
    for card, t in zip(cards, out):
        for key in ('headline', 'text', 'say', 'tag'):
            if isinstance(t.get(key), str) and t[key].strip():
                card[key] = t[key].strip()[:14].lower() if key == 'tag' else t[key].strip()
    return cards


def research(client, model, subject, language='English', count=6, avoid=(), listener='', seen=(), guide=''):
    if language != 'English':   # search and write in English (the search is far more reliable there), then translate
        cards = research(client, model, subject, 'English', count, avoid, listener, seen, guide)
        return translate(client, model, cards, language) if cards else cards
    """Returns a list of {'lens', 'headline', 'text', 'sources': [{'title', 'url'}]} with at least one source each."""
    from google.genai import types
    avoid_line = ('- Do not repeat these stories: ' + '; '.join(avoid) + '\n') if avoid else ''
    if listener:  # what Deezer knows about this listener (favourites, history, Flow), when the app provides it
        avoid_line += ('- About this listener: ' + listener + '\n  Choose the angles they would care about, and name one of their'
                       ' artists only where a real, documented link exists.\n')
    if seen:      # the dig came here from another song: carry on along the trail instead of starting over
        avoid_line += ('- The listener has already been through these lenses on the way here: ' + ', '.join(seen)
                       + '. Start with the lenses they have NOT seen yet, and do not write a SONG card.\n')
    if guide:     # the guide the listener chose: it changes the voice of the writing, never the facts
        avoid_line += '- Write TEXT and especially SAY in the voice of this guide: ' + guide + '\n'
    avoid_line += flavour(guide=guide)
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
                      'image': image, 'say': say,
                      'tag': (re.sub(r'[^\w\- ]', '', parts[5]).strip().lower()[:14] if len(parts) > 5 else '')})
    del raw
    known = [s for s in sources if s]
    if cards and known and not any(card['sources'] for card in cards):
        for card in cards:                      # the API did not say which page backs which line: cite the pages used
            card['sources'] = known[:2]
    cards = [card for card in cards if card['sources']]
    strong = [card for card in cards if not weak(card['sources'][0])]
    return strong if len(strong) >= 3 else cards    # keep well-sourced cards only, when there are enough of them


def _grounded(client, model, prompt):
    """One search-grounded request. Returns (text, sources) with the press and encyclopedias first."""
    from google.genai import types
    response = client.models.generate_content(
        model=model, contents=prompt,
        config=types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())], max_output_tokens=1024))
    meta = getattr(response.candidates[0], 'grounding_metadata', None) if response.candidates else None
    sources = []
    for chunk in getattr(meta, 'grounding_chunks', None) or []:
        web = getattr(chunk, 'web', None)
        if web and web.uri and not any(s['url'] == web.uri for s in sources):
            sources.append({'title': (web.title or '').strip(), 'url': web.uri})
    sources.sort(key=weak)
    return (response.text or '').strip(), sources


def _fields(text, minimum):
    """The first line of `text` that has at least `minimum` parts separated by |."""
    for line in text.split('\n'):
        parts = [re.sub(r'^[\s*#>\-\d.)]+|[\s*]+$', '', p) for p in line.split('|')]
        if len(parts) >= minimum and all(parts[:minimum]):
            return [re.sub(r'\s*\[\d+(?:,\s*\d+)*\]', '', p).strip() for p in parts]
    return None


def answer(client, model, subject, question, language='English', guide=''):
    if language != 'English':
        card = answer(client, model, subject, question + f' (the question is asked in {language})', 'English', guide)
        return translate(client, model, [card], language)[0] if card else card
    """A sourced answer to a listener's question, as one card. None when nothing reliable was found."""
    text, sources = _grounded(client, model, f"""A listener is exploring the culture around the song {subject}. They ask: "{question}"
Search the web and answer from what you find. If the search finds nothing reliable, say so plainly in TEXT instead of guessing.
No invented events, dates or quotes. Nothing about private life. Write in {language}.
{('Answer in the voice of this guide: ' + guide) if guide else ''}
{flavour(2, guide)}Output exactly one line, nothing else:
HEADLINE (at most five words) | TEXT (one or two short sentences, at most 34 words, built on a concrete fact; keep digits such as 2020) | IMAGE (the one real person, band or place this is about) | SAY (the same answer said out loud to a friend: very short sentences, contractions; in SAY only, numbers as words)
Never change the names of artists, songs or groups.
LANGUAGE: write HEADLINE, TEXT and SAY in {language}, in natural everyday {language}. Any example or style note above is in English only to show the tone.""")
    parts = _fields(text, 2)
    if not parts or not sources:
        return None
    return {'headline': parts[0].rstrip('.'), 'text': parts[1], 'image': parts[2] if len(parts) > 2 else '',
            'say': parts[3] if len(parts) > 3 and len(parts[3]) > 20 else '', 'sources': sources[:3]}


def next_song(client, model, subject, language='English', avoid=()):
    """One real song with a documented link to `subject` (sample, influence, collaborator, rival, same scene)."""
    skip = ('Not one of these: ' + '; '.join(avoid) + '.\n') if avoid else ''
    text, sources = _grounded(client, model, f"""Find ONE real, released song with a documented link to the song {subject}:
a sample, an influence, a collaborator, a rival, an answer song, or the same scene. A different song, by a different lead artist if possible.
{skip}Search the web to confirm the link. Write REASON in {language}.
The reason is one short sentence stating the concrete, documented link. Output exactly one line with three parts
separated by |, with no labels and no brackets, like this:
Bande organisée 2 | Jul | It is the sequel, recorded by the same Marseille collective one year later.""")
    parts = _fields(text, 3)
    if parts:  # the model sometimes writes the field names: drop "REASON (" … ")" and the like
        parts = [re.sub(r'^(?:TITLE|MAIN ARTIST|ARTIST|REASON)\s*[:(]\s*(.*?)\)?$', r'\1', p, flags=re.I).strip() for p in parts]
    if not parts or not sources:
        return None
    return {'title': parts[0].strip('"“”'), 'artist': parts[1], 'reason': parts[2], 'sources': sources[:3]}


# ---- voice control: one spoken sentence -> a list of things to do in the dig session ----
ACTIONS = ('play', 'queue', 'next_song', 'previous_song', 'next_card', 'previous_card', 'pause', 'resume', 'music_volume',
           'voice_volume', 'mute_mic', 'repeat', 'react', 'share', 'end', 'ask')
COMMAND_SCHEMA = {
    'type': 'object',
    'properties': {'actions': {'type': 'array', 'maxItems': 6, 'items': {
        'type': 'object',
        'properties': {
            'action': {'type': 'string', 'enum': list(ACTIONS)},
            'query': {'type': 'string', 'description': 'For play/queue: song title and artist, or artist, or album, as a Deezer search. For ask: the question.'},
            'value': {'type': 'string', 'description': 'For volumes: "up", "down", "max", "mute" or a percentage like "30". For react: one emoji.'},
        },
        'required': ['action'],
    }}},
    'required': ['actions'],
}


def interpret(client, model, utterance, context=''):
    """What the listener wants done, in order. A real question about the music comes back as one `ask` action."""
    from google.genai import types
    prompt = f"""A listener is in a voice session inside a music app. They are looking at a story card about a song while it plays.
{context}
They said: "{utterance}"

Turn this into the ordered list of actions they want. Actions:
- play: play something now (query = the exact song and artist if you can tell; resolve "it", "that song", "the one you mentioned",
  "the first one" from the card text and the songs listed above). - queue: play something after the current song (use it for the
  second and later songs when they ask for several: "play X then Y" = play X, queue Y).
- next_song: a different, connected song, when they name none. - previous_song. - next_card / previous_card: move through the story.
- pause / resume the music. - music_volume / voice_volume: value "up", "down", "max", "mute" or a percentage ("lower the music a
  bit" = down; "music at thirty percent" = 30; "I can't hear you" = voice_volume up; "the music is too loud" = music_volume down).
- mute_mic. - repeat: say the current card again. - react: value is one emoji. - share. - end: finish the session.
- ask: a question or request for information about the music (query = the question). Use ask alone when it is not a command.
Several actions are fine ("pause and go back" = pause, previous_card). Never invent a song they did not ask for."""
    response = client.models.generate_content(model=model, contents=prompt, config=types.GenerateContentConfig(
        response_mime_type='application/json', response_json_schema=COMMAND_SCHEMA, max_output_tokens=500))
    try:
        data = json.loads(response.text or '{}')
    except ValueError:
        return []
    actions = []
    for item in (data.get('actions') or [])[:6]:
        if isinstance(item, dict) and item.get('action') in ACTIONS:
            actions.append({'action': item['action'], 'query': str(item.get('query') or '')[:160], 'value': str(item.get('value') or '')[:12]})
    return actions
