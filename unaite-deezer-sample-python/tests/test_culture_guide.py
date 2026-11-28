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
