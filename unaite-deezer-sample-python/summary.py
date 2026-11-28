"""Shareable summary of a Culture Guide conversation (make_summary/).

Two variants, described in make_summary/summary_constraints.json:
  - "story": public (Instagram story), readable in under 30 seconds, strictly under 90 words;
  - "friends": for Deezer friends only, more detailed, keeps the recommendation reasons.

Both are third-person journeys in the selected persona's style, with every playlist track written inline
as a music checkpoint "[Artist — Track]". A vocal agent reads the text aloud and switches the background
music at each checkpoint (the music never stops). Gemini writes the text; the result is checked against
the constraints and corrected once, and a fixed template is used when Gemini is unavailable.
"""
import json
import re
from pathlib import Path

from voice import VoiceError, generate

VARIANTS = ('story', 'friends')
STORY_MAX_WORDS = 90   # Hard limit (summary_constraints.json: reading_time.max_words).
STORY_TARGET_WORDS = 65  # What the model aims for: Gradium voices read ~2.3 words/s, so 65 words fit in 30 s.
SUMMARY_SCHEMA = {
    'type': 'object',
    'properties': {'text': {'type': 'string', 'description': 'The summary, with every checkpoint as [Artist — Track].'}},
    'required': ['text'],
}
CHECKPOINT = re.compile(r'\[([^\[\]]{1,200})\]')
# First/second person, which the third-person journey rule forbids (checked for the common languages).
PERSONAL = {
    'en': r"\b(I|I'm|I've|me|my|you|your|you're|we|our)\b",
    'fr': r"\b(je|j'|moi|tu|toi|vous|votre|vos|nous|notre)\b",
    'es': r'\b(yo|tú|tu|usted|vosotros|nosotros|mi|me)\b',
    'pt': r'\b(eu|você|vocês|tu|nós|meu|minha)\b',
    'de': r'\b(ich|du|dich|dir|Sie|wir|mein|meine|dein)\b',
}


def label(item):
    return f"{item['artist']} — {item['track']}" if item.get('artist') else item['track']


def checkpoint(item):
    return f'[{label(item)}]'


def normalize(text):
    return re.sub(r'[^\w]+', ' ', str(text).lower()).strip()


def load_constraints(path):
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def load_persona(agent_dir, key):
    """(persona dict, its key) for `key`, or the selected persona when `key` is unknown."""
    try:
        data = json.loads((Path(agent_dir) / 'AGENTS_personas.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}, ''
    listed = data.get('personas') if isinstance(data, dict) and isinstance(data.get('personas'), dict) else {}
    for candidate in (key, data.get('selected_persona'), 'culture_guide_interviewer'):
        if isinstance(candidate, str) and isinstance(listed.get(candidate), dict):
            return listed[candidate], candidate
    return {}, ''


def persona_text(persona):
    if not persona:
        return 'Narrator: the Culture Guide, warm and curious.'
    lines = [f"Narrator persona: {persona.get('name', 'Culture Guide')}. {persona.get('role', '')}".strip()]
    if persona.get('style'):
        lines.append(f"Style: {persona['style']}")
    if isinstance(persona.get('tone'), list) and persona['tone']:
        lines.append('Tone: ' + ', '.join(map(str, persona['tone'])) + '.')
    return '\n'.join(lines)


def playlist_from_conversation(conversation):
    """Playlist-eligible recommendations of the conversation, in order, without duplicates."""
    tracks, seen = [], set()
    for message in conversation.get('messages') or []:
        if not isinstance(message, dict):
            continue
        for rec in message.get('recommendations') or []:
            if not isinstance(rec, dict) or rec.get('playlist_eligible') is False or rec.get('action', 'play') != 'play':
                continue
            artist, track = str(rec.get('artist') or '').strip(), str(rec.get('track') or '').strip()
            key = normalize(artist + ' ' + track)
            if track and key not in seen:
                seen.add(key)
                tracks.append({'artist': artist, 'track': track, 'deezer_track_id': str(rec.get('deezer_track_id') or ''),
                               'reason': str(rec.get('reason') or '')})
    return tracks


def transcript(conversation, limit=12000):
    lines = []
    for message in conversation.get('messages') or []:
        if not isinstance(message, dict) or not isinstance(message.get('content'), str):
            continue
        who = 'Listener' if message.get('role') == 'user' else 'Culture Guide'
        line = f'{who}: {message["content"].strip()}'
        recs = [r for r in message.get('recommendations') or [] if isinstance(r, dict) and r.get('track')]
        if recs:
            line += '\n  (recommended here: ' + '; '.join(checkpoint({'artist': str(r.get('artist') or ''),
                                                                      'track': str(r['track'])}) for r in recs) + ')'
        lines.append(line)
    text = '\n'.join(lines)
    return text if len(text) <= limit else text[:limit] + '\n…'


def build_prompt(constraints, variant, persona, language):
    spec = (constraints.get('variants') or {}).get(variant) or {}
    rules = [c.get('rule') for c in constraints.get('constraints') or []
             if isinstance(c, dict) and c.get('rule') and c.get('applies_to', variant) == variant]
    checkpoint_rule = next((c for c in constraints.get('constraints') or []
                            if isinstance(c, dict) and c.get('id') == 'music_checkpoints'), {})
    lines = [
        'You write the shareable summary of a conversation between a Deezer listener and the Culture Guide. '
        'A vocal agent will read it aloud while the music plays in the background.',
        persona_text(persona),
        f"Variant: {variant}. Audience: {spec.get('audience', '')} Limits: {spec.get('limits', '')} "
        f"Detail: {spec.get('detail', '')}",
        'Rules:\n' + '\n'.join(f'- {rule}' for rule in rules),
        '- ' + (checkpoint_rule.get('format') or "Each track appears as '[Artist — Track]' (square brackets)."),
        '- Copy every checkpoint exactly as given in the playlist, in the order of the playlist, each once. '
        'No other square brackets.',
        '- Write it as one flowing spoken text the narrator can read; the checkpoint itself is read aloud, so the '
        'sentence must still read naturally with it.',
        "- Never ask the listener to stop, pause or change the music.",
        "- Third person only: 'the listener…', never 'I', 'you' or 'we'.",
    ]
    if variant == 'story':
        lines.append(f'- About {STORY_TARGET_WORDS} words in total (never more than {STORY_MAX_WORDS - 10}), checkpoints included (they are read aloud too). '
                     'Punchy, no recommendation reasons.')
    else:
        lines.append("- Mention the listener's musical context when it is given: songs the listener picked to describe "
                     "their taste before the conversation (not songs playing now, not checkpoints). Keep each "
                     "checkpoint's reason short.")
        lines.append('- End with one short last line saying this summary is shared with Deezer friends only.')
    lines.append(f'Write in {language}. Keep song titles and artist names as officially released.')
    return '\n'.join(lines)


def request_text(record, variant):
    conversation = record.get('conversation') or {}
    parts = [f"Conversation title: {conversation.get('title', '')}", 'Conversation:\n' + transcript(conversation)]
    playlist = record.get('playlist') or []
    parts.append('Playlist (checkpoints, in order):\n' + '\n'.join(
        f'{n}. {checkpoint(item)}' + (f" — reason: {item['reason']}" if variant == 'friends' and item.get('reason') else '')
        for n, item in enumerate(playlist, 1)))
    context = record.get('context_tracks') or []
    if variant == 'friends' and context:
        parts.append("Listener's musical context (songs they picked to describe their taste): "
                     + '; '.join(label(t) for t in context[:20]))
    return '\n\n'.join(parts)


def word_count(text):
    """Words read aloud, checkpoints included (the narrator reads "Artist — Track" too)."""
    return len(re.findall(r"[\w'’-]+", text))


def canonical_checkpoints(text, playlist):
    """Rewrite near-miss checkpoints to the exact playlist label; drop brackets that match nothing.
    Returns (text, indices of the playlist items in text order)."""
    wanted = [(normalize(label(item)), normalize(item['track']), normalize(item.get('artist', '')), index)
              for index, item in enumerate(playlist)]
    order = []

    def contains(text, part):
        return bool(part) and f' {part} ' in f' {text} '  # Whole words: "mama" is not in "mama s pearl".

    def best(inner):
        # Exact label, then artist + title, then title alone (longest title wins); unused tracks first.
        tiers = ([w for w in wanted if inner == w[0]],
                 [w for w in wanted if contains(inner, w[1]) and (not w[2] or contains(inner, w[2]))],
                 [w for w in wanted if contains(inner, w[1]) or (len(inner) >= 4 and contains(w[0], inner))])
        for tier in tiers:
            if tier:
                tier.sort(key=lambda w: (w[3] in order, -len(w[1])))
                return tier[0][3]
        return None

    def replace(match):
        index = best(normalize(match.group(1)))
        if index is None:
            return match.group(1)  # Not a playlist track: keep the words, without brackets.
        order.append(index)
        return checkpoint(playlist[index])

    return CHECKPOINT.sub(replace, text), order


def problems(text, order, playlist, variant, language):
    found = []
    missing = [checkpoint(item) for index, item in enumerate(playlist) if index not in order]
    if missing:
        found.append('Missing checkpoints: ' + ', '.join(missing))
    if len(order) != len(set(order)):
        found.append('Each checkpoint must appear exactly once.')
    if order != sorted(order):
        found.append('Checkpoints must follow the playlist order.')
    if variant == 'story' and word_count(text) >= STORY_MAX_WORDS:
        found.append(f'Too long ({word_count(text)} words): keep it to about {STORY_TARGET_WORDS} words in total, '
                     'checkpoints included.')
    pattern = PERSONAL.get(language)
    if pattern and re.search(pattern, CHECKPOINT.sub(' ', text), re.IGNORECASE if language != 'de' else 0):
        found.append("Write in the third person only (no 'I', 'you' or 'we').")
    return found


DRAFT = {
    'en': {'start': '{name} recap: the listener set off on "{opening}".', 'then': 'The journey moved through {tracks}.',
           'end': 'A journey worth replaying.', 'and': 'and', 'context': 'It started from a taste for {songs}.',
           'step': 'Then {checkpoint}: {reason}', 'private': 'Shared with Deezer friends only.'},
    'fr': {'start': 'Le récit de {name} : l’auditeur s’est lancé dans « {opening} ».', 'then': 'Le voyage est passé par {tracks}.',
           'end': 'Un voyage à rejouer.', 'and': 'et', 'context': 'Tout est parti d’un goût pour {songs}.',
           'step': 'Puis {checkpoint} : {reason}', 'private': 'Partagé uniquement avec les amis Deezer.'},
}


def draft_summary(record, variant, persona, language):
    """The template summary, used when Gemini is unavailable or doesn't meet the constraints."""
    words = DRAFT.get(language, DRAFT['en'])
    conversation = record.get('conversation') or {}
    playlist = record.get('playlist') or []
    # The title, not the listener's own (first-person) words: the summary is a third-person journey.
    opening = str(conversation.get('title') or 'Culture Guide').strip()
    intro = words['start'].format(name=(persona or {}).get('name') or 'Culture Guide', opening=opening)
    if variant == 'story':
        lines = [intro]
        if playlist:
            marks = [checkpoint(item) for item in playlist]
            joined = marks[0] if len(marks) == 1 else ', '.join(marks[:-1]) + f" {words['and']} " + marks[-1]
            lines.append(words['then'].format(tracks=joined))
        lines.append(words['end'])
        return ' '.join(lines)
    context = record.get('context_tracks') or []
    if context:
        intro += ' ' + words['context'].format(songs=', '.join(label(t) for t in context[:3]))
    steps = [words['step'].format(checkpoint=checkpoint(item), reason=(item.get('reason') or '').strip() or '…')
             for item in playlist]
    return '\n'.join([intro, *steps, words['end'], words['private']])


def summarize(client, model, record, constraints, persona, variant, language, language_name, rate_limit_wait=0):
    """{'text', 'checkpoints': [playlist items in text order], 'source': 'llm'|'draft'}."""
    playlist = record.get('playlist') or []

    def finish(text, source):
        text, order = canonical_checkpoints(text, playlist)
        return {'text': text.strip(), 'checkpoints': [playlist[i] for i in order], 'source': source}

    if client is not None:
        from google.genai import types
        config = types.GenerateContentConfig(
            system_instruction=build_prompt(constraints, variant, persona, language_name),
            response_mime_type='application/json', response_json_schema=SUMMARY_SCHEMA,
            thinking_config=types.ThinkingConfig(thinking_level='low'), max_output_tokens=2048)
        contents = request_text(record, variant)
        for _ in range(2):  # One correction round when the text breaks a constraint.
            try:
                data = json.loads(generate(client, model, contents, config, rate_limit_wait=rate_limit_wait).text or '')
                text = str(data.get('text') or '').strip() if isinstance(data, dict) else ''
            except (VoiceError, ValueError):
                break
            if not text:
                break
            fixed, order = canonical_checkpoints(text, playlist)
            issues = problems(fixed, order, playlist, variant, language)
            if not issues:
                return finish(text, 'llm')
            contents = (request_text(record, variant) + '\n\nYour previous draft:\n' + text
                        + '\n\nFix these problems and rewrite it:\n' + '\n'.join(f'- {p}' for p in issues))
    return finish(draft_summary(record, variant, persona, language), 'draft')
