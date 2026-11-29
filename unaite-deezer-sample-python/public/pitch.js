'use strict';
// The pitch, beat by beat: what to say on the left, the live app in a phone frame on the right.
const $ = id => document.getElementById(id);
const BEATS = [
  { at: '0:00', name: 'Hook', title: 'Do you know why you love your favourite song?',
    say: 'Music apps give us every song ever made. They never tell us the story behind one of them.',
    act: '', note: 'Look at the jury, not the screen. Pause after the question.' },
  { at: '0:20', name: 'Problem', title: 'Music has no guide.',
    say: 'Museums have guides. Cities have guides. Music, the biggest culture we share, has none. And about four in ten Deezer subscribers have not opened the app in a week.',
    act: '', note: 'The four-in-ten figure is from the hackathon brief. Say “about”.' },
  { at: '0:45', name: 'Play, then Dig', title: 'A song is playing. I tap Dig.', demo: true,
    say: 'This is Deezer. I am listening to a song I like. I tap Dig, the artist fills the screen, and my guide tells me something I did not know.',
    act: 'Tap a song on the home screen. Tap the mini player to open the full player. Then tap Dig on the cover, next to Lyrics.',
    note: 'The song must keep playing when the story opens. Wait for the first card before you speak.' },
  { at: '1:30', name: 'Swipe', title: 'I swipe, like a reel.', demo: true,
    say: 'No talking, no waiting. I swipe up for the next piece of the story, and the music follows it to another song.',
    act: 'Swipe up twice. Then tap “Another song”.',
    note: 'Cards are loaded ahead, so the swipe is instant. Let one song change happen.' },
  { at: '2:15', name: 'Talk', title: 'And I can stop and ask. Out loud.', demo: true,
    say: 'When I am curious, I talk to my guide. It answers with its own voice, and I can interrupt it, like a person.',
    act: 'Tap “Talk to your guide”. Ask one question out loud. Interrupt the answer once.',
    note: 'Allow the microphone before the pitch. If the room is loud, type the question instead.' },
  { at: '3:15', name: 'Share and return', title: 'My friend gets the same reel.', demo: true,
    say: 'I end the dig and share it. My friend swipes the same story, and starts their own. Tomorrow, Deezer has a reason for me to come back.',
    act: 'Tap “End dig”, then “See what a friend receives”. Close it, go back to Deezer, and point at “Welcome back”.',
    note: 'This is the answer to retention and referrals. Say it slowly.' },
  { at: '4:00', name: 'How it works', title: 'Three pieces, one experience.',
    say: 'Deezer gives us the listener’s music and the player. Gemini is the guide’s mind. Gradium is its voice and its ears.',
    act: '', note: 'One sentence each. Do not explain the code unless they ask.' },
  { at: '4:30', name: 'Why it matters', title: 'A reason to open Deezer.',
    say: 'Dig turns listening into curiosity. People come back for the next story, they share it with friends, and every dig sends them to artists they did not know.',
    act: '', note: 'Three words to land: retention, referrals, artists.' },
  { at: '5:15', name: 'Close', title: 'Don’t just listen. Dig.',
    say: 'Flow knows what you want to hear. Dig knows what you are curious about, and it remembers.',
    act: '', note: 'Stop here. Leave forty-five seconds for questions.' },
  { at: '5:30', name: 'Questions', title: 'If they ask…',
    say: 'Is it true? The guide is told to use documented facts and to say when it is unsure. Next step: check every story against trusted sources.',
    act: '', note: 'Also ready: how it differs from an AI DJ (you can ask it, and it plays the proof), and privacy (your questions are shared only if you choose).' },
];
let index = 0, left = 360, ticking = 0;

function render() {
  const beat = BEATS[index];
  $('when').textContent = `${beat.at} · ${index + 1} of ${BEATS.length} · ${beat.name}`;
  $('title').textContent = beat.title; $('say').textContent = beat.say; $('do').textContent = beat.act; $('note').textContent = beat.note;
  $('bar').replaceChildren(...BEATS.map((b, i) => { const s = document.createElement('i'); s.className = (b.demo ? 'demo ' : '') + (i <= index ? 'on' : ''); return s; }));
  for (const [i, li] of [...$('list').children].entries()) li.firstChild.classList.toggle('on', i === index);
  $('list').children[index]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  $('prev').disabled = index === 0; $('next').disabled = index === BEATS.length - 1;
}
function go(to) { index = Math.max(0, Math.min(BEATS.length - 1, to)); render(); }
$('list').replaceChildren(...BEATS.map((beat, i) => { const li = document.createElement('li'), b = document.createElement('button'); b.textContent = beat.name; b.onclick = () => go(i); li.append(b); return li; }));
$('prev').onclick = () => go(index - 1);
$('next').onclick = () => go(index + 1);
document.addEventListener('keydown', event => { if (event.key === 'ArrowRight') go(index + 1); if (event.key === 'ArrowLeft') go(index - 1); });

function showTime() { const m = Math.floor(Math.abs(left) / 60), s = Math.abs(left) % 60; $('time').textContent = (left < 0 ? '+' : '') + m + ':' + String(s).padStart(2, '0'); $('time').classList.toggle('late', left < 30); }
$('timer').onclick = () => {
  if (ticking) { clearInterval(ticking); ticking = 0; $('timer').textContent = 'Resume'; return; }
  ticking = setInterval(() => { left -= 1; showTime(); }, 1000); $('timer').textContent = 'Pause';
};
$('reset').onclick = () => { clearInterval(ticking); ticking = 0; left = 360; showTime(); $('timer').textContent = 'Start timer'; go(0); };
$('reload').onclick = () => { $('app').src = '/dig'; };
render(); showTime();
