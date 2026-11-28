import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import summary  # noqa: E402

PLAYLIST = [
    {'artist': 'The Beatles', 'track': 'She Loves You', 'deezer_track_id': '1', 'reason': 'Early energy.'},
    {'artist': 'The Beatles', 'track': 'Something', 'deezer_track_id': '2', 'reason': 'George at his best.'},
]
RECORD = {'conversation': {'title': 'Discovering The Beatles', 'messages': [
    {'role': 'user', 'content': 'I just discovered Here Comes The Sun.'},
    {'role': 'assistant', 'content': 'Their story…', 'recommendations': [
        {'artist': 'The Beatles', 'track': 'She Loves You', 'action': 'play', 'playlist_eligible': True}]}]},
    'playlist': PLAYLIST, 'context_tracks': [{'artist': 'Daft Punk', 'track': 'One More Time'}]}
CONSTRAINTS = json.loads((Path(__file__).resolve().parents[1] / 'make_summary' / 'summary_constraints.json')
                         .read_text(encoding='utf-8'))


class FakeResponse:
    def __init__(self, text):
        self.text = text


class FakeModels:
    def __init__(self, texts):
        self.texts, self.calls = list(texts), []

    def generate_content(self, model, contents, config):
        self.calls.append((contents, config))
        return FakeResponse(json.dumps({'text': self.texts.pop(0)}))


class FakeClient:
    def __init__(self, *texts):
        self.models = FakeModels(texts)


def run(client, variant='story', language='en'):
    return summary.summarize(client, 'model', RECORD, CONSTRAINTS, {'name': 'Music DJ', 'style': 'Energetic'},
                             variant, language, 'English')


class SummaryTests(unittest.TestCase):
    def test_valid_llm_text_is_used_and_near_miss_checkpoints_are_made_exact(self):
        text = ('The listener started with the sun and rewound to [Beatles — She Loves You], '
                'then slowed down with [The Beatles — Something].')
        result = run(FakeClient(text))
        self.assertEqual(result['source'], 'llm')
        self.assertIn('[The Beatles — She Loves You]', result['text'])
        self.assertEqual([c['track'] for c in result['checkpoints']], ['She Loves You', 'Something'])

    def test_similar_titles_are_not_confused(self):
        playlist = [{'artist': 'Jonas Blue', 'track': 'Mama'}, {'artist': 'The Jackson 5', 'track': "Mama's Pearl"}]
        text, order = summary.canonical_checkpoints("[Jonas Blue — Mama] then [Jackson 5 — Mama's Pearl]", playlist)
        self.assertEqual((order, text), ([0, 1], "[Jonas Blue — Mama] then [The Jackson 5 — Mama's Pearl]"))

    def test_broken_text_gets_one_correction_round(self):
        bad = 'You discovered [The Beatles — Something].'  # Second person, missing a checkpoint, wrong order.
        good = 'The listener went from [The Beatles — She Loves You] to [The Beatles — Something].'
        client = FakeClient(bad, good)
        result = run(client)
        self.assertEqual((result['source'], result['text']), ('llm', good))
        retry = client.models.calls[1][0]
        self.assertIn('Missing checkpoints: [The Beatles — She Loves You]', retry)
        self.assertIn('third person', retry)

    def test_story_over_the_word_limit_falls_back_to_the_template(self):
        long = 'The listener ' + 'wandered ' * 100 + '[The Beatles — She Loves You] [The Beatles — Something]'
        result = run(FakeClient(long, long))
        self.assertEqual(result['source'], 'draft')
        self.assertLess(summary.word_count(result['text']), summary.STORY_MAX_WORDS)

    def test_templates_follow_the_constraints(self):
        story = run(None)
        self.assertEqual(story['source'], 'draft')
        self.assertEqual([c['track'] for c in story['checkpoints']], ['She Loves You', 'Something'])
        self.assertEqual(summary.problems(story['text'], [0, 1], PLAYLIST, 'story', 'en'), [])
        friends = run(None, 'friends', 'fr')
        self.assertIn('George at his best.', friends['text'])  # Friends keep the reasons and the context.
        self.assertIn('Daft Punk — One More Time', friends['text'])
        self.assertEqual(friends['text'].splitlines()[-1], 'Partagé uniquement avec les amis Deezer.')

    def test_prompt_carries_constraints_persona_and_variant(self):
        prompt = summary.build_prompt(CONSTRAINTS, 'story', {'name': 'Music DJ', 'style': 'Energetic'}, 'French')
        for needle in ('Music DJ', 'Energetic', 'Instagram story', '[Artist — Track]', 'Write in French',
                       'background', 'third person'):
            self.assertIn(needle, prompt)
        self.assertNotIn('Deezer friends only', summary.build_prompt(CONSTRAINTS, 'story', {}, 'English'))

    def test_playlist_from_conversation_dedupes_eligible_recommendations(self):
        conversation = {'messages': [{'recommendations': [
            {'artist': 'A', 'track': 'X', 'playlist_eligible': True}, {'artist': 'A', 'track': 'X'},
            {'artist': 'B', 'track': 'Y', 'playlist_eligible': False}]}]}
        self.assertEqual([t['track'] for t in summary.playlist_from_conversation(conversation)], ['X'])


if __name__ == '__main__':
    unittest.main()
