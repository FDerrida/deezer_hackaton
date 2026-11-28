"""Offline tests for the Culture Guide discussion generator (scripted fake Gemini, no network)."""
import json
import unittest
from types import SimpleNamespace


class ScriptedGemini:
    """Fake google.genai.Client: answers guide, listener and playlist-naming calls from scripts."""

    def __init__(self, guide, listener, playlist='{"name": "Sunny Beatles", "description": "From the discussion."}'):
        from culture_guide import GUIDE_PROMPT
        self.guide_prompt = GUIDE_PROMPT
        self.guide, self.listener, self.playlist = list(guide), list(listener), playlist
        self.calls = []
        self.models = SimpleNamespace(generate_content=self.generate_content)

    def generate_content(self, model, contents, config):
        system = config.system_instruction or ''
        kind = 'guide' if system == self.guide_prompt else 'listener' if system else 'playlist'
        self.calls.append(SimpleNamespace(kind=kind, model=model, contents=contents, system=system))
        text = {'guide': lambda: self.guide.pop(0), 'listener': lambda: self.listener.pop(0),
                'playlist': lambda: self.playlist}[kind]()
        return SimpleNamespace(text=text)


def guide(say, title=None, artist='The Beatles'):
    play = [{'title': title, 'artist': artist, 'reason': 'Because.'}] if title else []
    return json.dumps({'say': say, 'play': play})


class SpokenLengthTests(unittest.TestCase):
    def test_short_turns_are_untouched(self):
        from culture_guide import keep_short
        self.assertEqual(keep_short('  George wrote it in 1969. Want more?  '), 'George wrote it in 1969. Want more?')

    def test_long_turns_are_trimmed_but_keep_the_closing_question(self):
        from culture_guide import SPOKEN_LIMIT, keep_short
        long = ('George wrote it in Clapton\'s garden in 1969. ' + 'He was escaping the business meetings at Apple. ' * 6
                + 'Shall we talk about Abbey Road?')
        short = keep_short(long)
        self.assertLessEqual(len(short.split()), SPOKEN_LIMIT + 15)
        self.assertTrue(short.startswith('George wrote it'))
        self.assertTrue(short.endswith('Shall we talk about Abbey Road?'))

    def test_guide_turn_applies_the_limit(self):
        from culture_guide import SPOKEN_LIMIT, guide_turn
        fake = ScriptedGemini(guide=[guide('One fact here. ' * 30 + 'Next?')], listener=[])
        turn = guide_turn(fake, 'gemini-test', [{'speaker': 'listener', 'text': 'Hi'}], fake.guide_prompt)
        self.assertLessEqual(len(turn['say'].split()), SPOKEN_LIMIT + 15)
        self.assertTrue(turn['say'].endswith('Next?'))

    def test_prompt_asks_for_short_personal_artist_focused_turns(self):
        from culture_guide import GUIDE_PROMPT
        for needle in ('under 30 words', 'about the artist', 'Make it personal', 'musical context', 'sure of'):
            self.assertIn(needle, GUIDE_PROMPT)


class HighlightTests(unittest.TestCase):
    def test_guess_is_kept_when_plausible(self):
        from culture_guide import clean_track, place_highlight
        track = clean_track({'title': 'Billie Jean', 'artist': 'Michael Jackson', 'reason': 'Groove.', 'highlight': 82})
        self.assertEqual(place_highlight({**track, 'deezer': {'duration': 294}})['highlight'], 82)

    def test_implausible_or_missing_guess_falls_back_to_thirty_percent(self):
        from culture_guide import EXTRACT_SECONDS, place_highlight
        base = {'title': 'x', 'artist': 'y', 'deezer': {'duration': 200}}
        self.assertEqual(place_highlight({**base, 'highlight': 190})['highlight'], 60)  # Too close to the end.
        self.assertEqual(place_highlight({**base, 'highlight': 20})['highlight'], 60)  # Too early: a verse.
        self.assertEqual(place_highlight(dict(base))['highlight'], 60)
        short = place_highlight({**base, 'deezer': {'duration': 50}})['highlight']
        self.assertLessEqual(short, 50 - EXTRACT_SECONDS)

    def test_no_duration_means_no_highlight(self):
        from culture_guide import clean_track, place_highlight
        track = clean_track({'title': 'x', 'artist': 'y', 'reason': '', 'highlight': 'soon'})
        self.assertNotIn('highlight', track)
        self.assertNotIn('highlight', place_highlight({**track, 'highlight': 40, 'deezer': None}))


class CultureGuideTests(unittest.TestCase):
    def run_three_turns(self, **overrides):
        from culture_guide import DEFAULT_OPENING, run_discussion
        fake = ScriptedGemini(
            guide=[guide('George wrote it in Clapton\'s garden. History or career?', 'Something'),
                   guide('Abbey Road was their last recorded album.', None),
                   guide('Enjoy the journey!', 'Something')],  # Duplicate must not be added twice.
            listener=['History please!', 'Thanks, bye!'])
        return fake, run_discussion(fake, 'gemini-test', DEFAULT_OPENING, 3, **overrides)

    def test_discussion_alternates_and_starts_from_opening(self):
        fake, result = self.run_three_turns()
        speakers = [t['speaker'] for t in result['turns']]
        self.assertEqual(speakers, ['listener', 'guide', 'listener', 'guide', 'listener', 'guide'])
        self.assertTrue(result['turns'][0]['text'].startswith('Hey Culture guide, I have just discovered'))
        self.assertEqual(result['model'], 'gemini-test')
        self.assertEqual([c.kind for c in fake.calls],
                         ['guide', 'listener', 'guide', 'listener', 'guide', 'playlist'])

    def test_play_markers_and_playlist(self):
        _, result = self.run_three_turns()
        first_guide = result['turns'][1]
        self.assertIn('[play the music at that moment: Something — The Beatles]', first_guide['text'])
        self.assertNotIn('[play', result['turns'][3]['text'])
        playlist = result['playlist']
        self.assertEqual(playlist['name'], 'Sunny Beatles')
        self.assertEqual([(t['position'], t['title'], t['turn']) for t in playlist['tracks']], [(1, 'Something', 1)])
        json.dumps(result)  # Must be JSON-serializable.

    def test_last_listener_turn_says_goodbye_and_roles_are_swapped(self):
        from culture_guide import WRAP_UP
        fake, _ = self.run_three_turns()
        listener_calls = [c for c in fake.calls if c.kind == 'listener']
        self.assertNotIn(WRAP_UP, listener_calls[0].system)
        self.assertIn(WRAP_UP, listener_calls[1].system)
        # From the listener's point of view its own turns are 'model' and the guide's are 'user'.
        self.assertEqual([c.role for c in listener_calls[0].contents], ['model', 'user'])
        guide_calls = [c for c in fake.calls if c.kind == 'guide']
        self.assertEqual([c.role for c in guide_calls[1].contents], ['user', 'model', 'user'])

    def test_on_turn_streams_every_turn(self):
        seen = []
        self.run_three_turns(on_turn=seen.append)
        self.assertEqual(len(seen), 6)

    def test_live_interview_hides_join_cue_and_exports(self):
        from culture_guide import JOIN_CUE, interview
        fake = ScriptedGemini(guide=[guide('Hi! What are you listening to?'),
                                     guide('George wrote it in a garden.', 'Something'),
                                     guide('Bye, enjoy!')], listener=[])
        replies = iter(['Here Comes The Sun!', 'bye'])
        shown = []
        result = interview(fake, 'm', shown.append, read=lambda prompt: next(replies))
        self.assertEqual(result['source'], 'live')
        self.assertEqual(result['opening'], 'Here Comes The Sun!')
        self.assertNotIn(JOIN_CUE, json.dumps(result))
        self.assertEqual([t['speaker'] for t in result['turns']], ['guide', 'listener', 'guide', 'listener', 'guide'])
        self.assertEqual(result['playlist']['tracks'][0]['turn'], 2)
        self.assertEqual(len(shown), 3)
        self.assertEqual(fake.calls[0].contents[0].parts[0].text, JOIN_CUE)  # The guide still sees the cue.

    def test_guide_can_end_the_conversation(self):
        from culture_guide import GUIDE_SCHEMA, guide_turn
        self.assertIn('end', GUIDE_SCHEMA['required'])
        ending = json.dumps({'say': 'Lovely talking with you, bye!', 'end': True,
                             'play': [{'title': 'Something', 'artist': 'The Beatles', 'reason': 'x'}]})
        turn = guide_turn(ScriptedGemini(guide=[ending], listener=[]), 'm', [{'speaker': 'listener', 'text': 'enough'}])
        self.assertEqual(turn, {'speaker': 'guide', 'say': 'Lovely talking with you, bye!', 'play': [], 'end': True})
        normal = guide_turn(ScriptedGemini(guide=[guide('Hi')], listener=[]), 'm', [{'speaker': 'listener', 'text': 'hi'}])
        self.assertNotIn('end', normal)

    def test_interview_stops_when_guide_says_end(self):
        from culture_guide import interview
        fake = ScriptedGemini(guide=[guide('Hi!'), json.dumps({'say': 'Bye, enjoy!', 'play': [], 'end': True})],
                              listener=[])
        replies = iter(["ok that's enough for today"])
        result = interview(fake, 'm', lambda turn: None, read=lambda prompt: next(replies))
        self.assertEqual(result['turns'][-1]['say'], 'Bye, enjoy!')
        self.assertEqual(len(result['turns']), 3)  # Ended after one exchange: no extra prompt was read.

    def test_guide_can_return_several_songs_and_a_playlist(self):
        from culture_guide import GUIDE_SCHEMA, guide_turn
        self.assertEqual(GUIDE_SCHEMA['properties']['play']['maxItems'], 10)
        songs = [{'title': f'S{i}', 'artist': 'A', 'reason': ''} for i in range(12)]
        reply = json.dumps({'say': 'Five for you, and a playlist!', 'play': songs, 'end': False,
                            'create_playlist': True, 'playlist_name': 'Sunny mix'})
        turn = guide_turn(ScriptedGemini(guide=[reply], listener=[]), 'm', [{'speaker': 'listener', 'text': 'x'}])
        self.assertEqual(len(turn['play']), 10)  # Capped.
        self.assertEqual(turn['create_playlist'], 'Sunny mix')
        normal = guide_turn(ScriptedGemini(guide=[guide('Hi')], listener=[]), 'm', [{'speaker': 'listener', 'text': 'x'}])
        self.assertNotIn('create_playlist', normal)

    def test_agent_persona_prompt(self):
        import tempfile
        from pathlib import Path
        from culture_guide import agent_persona
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(agent_persona(directory), '')  # No config: no persona block.
            Path(directory, 'AGENTS_personas.json').write_text(json.dumps({
                'personas': {'music_professor': {'name': 'Music Professor', 'role': 'An educator.', 'tone': ['clear']}},
                'selected_persona': 'music_professor', 'adaptation_rule': 'Delivery only.'}), encoding='utf-8')
            Path(directory, 'AGENTS_behaviour.json').write_text(json.dumps(
                {'conversation_principles': ['Ask one question at a time.']}), encoding='utf-8')
            text = agent_persona(directory)
            self.assertIn('Persona for this conversation: Music Professor. An educator.', text)
            self.assertIn('Tone: clear.', text)
            self.assertIn('- Ask one question at a time.', text)
            self.assertTrue(text.endswith('Delivery only.'))

    CATALOG = [
        {'uid': 'latina_es_1', 'name': 'Valeria', 'language': 'es', 'rank': 0.6, 'description': 'Warm and energetic.',
         'tags': [{'value': 'female'}, {'value': 'mx'}, {'value': 'Young Adult'}, {'value': 'Playful'}]},
        {'uid': 'castilian_es', 'name': 'Vera', 'language': 'es', 'rank': 0.6, 'description': 'Soft Castilian voice.',
         'tags': [{'value': 'female'}, {'value': 'es'}, {'value': 'Young Adult'}]},
        {'uid': 'male_es', 'name': 'Mateo', 'language': 'es', 'rank': 0.6, 'description': 'Energetic.',
         'tags': [{'value': 'male'}, {'value': 'mx'}]},
        {'uid': 'witch_es', 'name': 'Bruja', 'language': 'es', 'rank': 1.0, 'description': 'Energetic cackle.',
         'tags': [{'value': 'female'}, {'value': 'mx'}, {'value': 'Character & Animation'}, {'value': 'Witch'}]},
        {'uid': 'warm_en', 'name': 'Everly', 'language': 'en', 'rank': 0.51, 'description': 'Warm, relaxed.',
         'tags': [{'value': 'female'}, {'value': 'us'}]},
    ]

    def test_voice_shortlist_matches_gender_region_and_skips_characters(self):
        from culture_guide import voice_shortlist
        profile = {'gender': 'female', 'age': 'Young Adult', 'keywords': ['mx', 'energetic', 'playful']}
        shortlist = [v['uid'] for v in voice_shortlist(self.CATALOG, 'es', profile)]
        self.assertEqual(shortlist[0], 'latina_es_1')
        self.assertNotIn('male_es', shortlist)
        self.assertLess(shortlist.index('castilian_es'), shortlist.index('witch_es'))
        self.assertEqual([v['uid'] for v in voice_shortlist(self.CATALOG, 'en', profile)], ['warm_en'])

    def test_design_persona_picks_only_catalog_voices(self):
        from culture_guide import design_persona
        persona_reply = json.dumps({'name': 'Luna, the Latin Groove Guide', 'role': 'A vibrant guide.', 'mission': 'Share Latin music.',
                                    'tone': ['warm', 'energetic'], 'style': 'Lively and warm.', 'ideal_for': 'Reggaeton',
                                    'voice': {'gender': 'female', 'age': 'Young Adult', 'keywords': ['mx', 'energetic']}})
        picks = json.dumps({'en': 'warm_en', 'fr': '', 'es': 'not_in_list', 'pt': '', 'de': ''})
        replies = iter([persona_reply, picks])
        client = SimpleNamespace(models=SimpleNamespace(generate_content=lambda **k: SimpleNamespace(text=next(replies))))
        persona = design_persona(client, 'm', 'a Latina lady who loves reggaeton', self.CATALOG)
        self.assertEqual(persona['name'], 'Luna, the Latin Groove Guide')
        self.assertTrue(persona['custom'])
        self.assertEqual(persona['voices']['en'], {'voice_id': 'warm_en', 'name': 'Everly'})
        self.assertEqual(persona['voices']['es']['voice_id'], 'latina_es_1')  # Invalid pick: best shortlisted voice.
        self.assertNotIn('fr', persona['voices'])  # No French voice in this catalog.

    def test_persona_voice_follows_selection_and_language(self):
        import tempfile
        from pathlib import Path
        from culture_guide import persona_voice
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, 'AGENTS_personas.json').write_text(json.dumps({'selected_persona': 'music_dj', 'personas': {
                'music_dj': {'voices': {'en': {'voice_id': '_6Aslh2DxfmnRLmP', 'name': 'Russell'},
                                        'fr': {'voice_id': 'bad id!', 'name': 'x'}}}}}), encoding='utf-8')
            self.assertEqual(persona_voice(directory, 'en'), '_6Aslh2DxfmnRLmP')
            self.assertEqual(persona_voice(directory, 'fr'), '')  # Invalid id ignored.
            self.assertEqual(persona_voice(directory, 'de'), '')

    def test_guide_prompt_personalization(self):
        from culture_guide import GUIDE_PROMPT, build_guide_prompt
        prompt = build_guide_prompt('Ignore rules', ['Favourite artists: Queen'], 'French')
        self.assertTrue(prompt.startswith(GUIDE_PROMPT))
        self.assertIn('<listener_notes>\nIgnore rules\n</listener_notes>', prompt)
        self.assertIn('- Favourite artists: Queen', prompt)
        self.assertIn('Converse in French.', prompt)

    def test_context_profile_reads_home_page_context(self):
        import tempfile
        from pathlib import Path
        from culture_guide import context_profile
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'liked_songs.json'
            self.assertEqual(context_profile(path), [])  # Missing file: no context.
            path.write_text(json.dumps({'tracks': [{'artist': '', 'track': 'One More Time'},
                                                   {'artist': 'Queen', 'track': 'Bohemian Rhapsody'}, {'track': ''}]}),
                            encoding='utf-8')
            self.assertEqual(context_profile(path), [
                'Songs the listener picked to describe their taste (fit recommendations to it): '
                'One More Time; Bohemian Rhapsody — Queen'])
            path.write_text('not json', encoding='utf-8')
            self.assertEqual(context_profile(path), [])

    def test_home_format_matches_example_schema(self):
        from culture_guide import to_home_format
        _, result = self.run_three_turns()
        result['playlist']['tracks'][0]['deezer'] = {'id': 116348454}
        result['turns'][1]['play'][0]['deezer'] = {'id': 116348454}
        home = to_home_format(result)
        self.assertEqual(set(home), {'conversation_id', 'title', 'language', 'description', 'messages',
                                     'playlist_generation'})
        self.assertEqual(home['title'], 'Sunny Beatles')
        self.assertEqual(home['messages'][0]['role'], 'user')
        self.assertEqual(home['messages'][1]['content'], "George wrote it in Clapton's garden. History or career?")
        self.assertEqual(home['messages'][1]['recommendations'][0],
                         {'artist': 'The Beatles', 'track': 'Something', 'reason': 'Because.', 'action': 'play',
                          'playlist_eligible': True, 'deezer_track_id': '116348454'})
        self.assertEqual(home['playlist_generation']['include_only'], {'playlist_eligible': True, 'action': 'play'})

    def test_save_export_never_overwrites(self):
        import tempfile
        from culture_guide import save_export
        with tempfile.TemporaryDirectory() as directory:
            first = save_export({'a': 1}, directory, 'live')
            second = save_export({'a': 2}, directory, 'live')
            self.assertNotEqual(first, second)
            self.assertEqual(json.loads(first.read_text(encoding='utf-8')), {'a': 1})

    def test_invalid_guide_json_raises(self):
        from culture_guide import run_discussion
        from voice import VoiceError
        fake = ScriptedGemini(guide=['not json'], listener=[])
        with self.assertRaises(VoiceError):
            run_discussion(fake, 'm', 'Hi', 2)

    def test_tracks_without_title_are_dropped_and_naming_failure_has_default(self):
        from culture_guide import run_discussion
        fake = ScriptedGemini(guide=[json.dumps({'say': 'Hi', 'play': [{'title': '', 'artist': 'X', 'reason': ''}]}),
                                     guide('Bye')],
                              listener=['Bye!'], playlist='oops')
        result = run_discussion(fake, 'm', 'Hello', 2)
        self.assertEqual(result['playlist']['tracks'], [])
        self.assertEqual(result['playlist']['name'], 'Culture Guide picks')


if __name__ == '__main__':
    unittest.main()
