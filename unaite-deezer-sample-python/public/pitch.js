'use strict';
// The pitch, beat by beat: what to say on the left, the live app in a phone frame on the right.
const $ = id => document.getElementById(id);
const BEATS = [
  { at: '0:00', name: 'Cold open', title: 'You have heard this song a hundred times.', demo: true,
    say: 'You have heard this song a hundred times. Here is something you did not know about it.',
    act: 'The song is already playing when you start. Say the line, tap Dig on the cover, and let the jury read the first card. Do not read it for them.',
    note: 'No hello, no team name yet (it comes in the next beat). Five seconds of music before you speak. The first card must be true and checked.' },
  { at: '0:30', name: 'Belief', title: 'Music is art. Art is culture.',
    say: 'Music is art. Art is culture. But we stream it like water: it plays, and we learn nothing. We are Flowzy, and we built Dig so you can enjoy a song and step into its world at the same time.',
    act: '', note: 'Look at the jury. Slow down on “step into its world”. This is the sentence they should remember.' },
  { at: '0:55', name: 'Swipe', title: 'The story continues. The music follows.', demo: true,
    say: 'I swipe, like a reel. Each card is one piece of the story, written for this song, right now. And when the story moves to another artist, the music moves with it.',
    act: 'Swipe up twice. Then tap “Another song” and let the new song start.',
    note: 'Say less here. Let the song change be heard for two seconds before you speak again.' },
  { at: '1:40', name: 'Talk', title: 'And I can ask. Out loud.', demo: true,
    say: 'When I am curious, I just ask. My guide answers in its own voice, and I can interrupt it, like a person.',
    act: 'Tap “Talk to your guide”. Ask one short question out loud. Interrupt the answer once.',
    note: 'Prepare the question in advance. If the room is loud or the microphone fails, type it and keep going. Never apologise on stage.' },
  { at: '2:40', name: 'Made for you', title: 'It knows what I love.', demo: true,
    say: 'The guide knows my favourites. So the story is not the same for everyone: it connects this song to the artists I already love.',
    act: 'Show a card that names one of your favourite artists. If none is on screen, ask: “How does this connect to my favourites?”',
    note: 'This is the personalisation proof for the track. Point at the artist name on the card.' },
  { at: '3:10', name: 'Share', title: 'My friend gets the story too.', demo: true,
    say: 'I share my dig. My friend does not get a link to a song. They get the story, with the music playing, and one tap to start their own.',
    act: 'Tap “Share”. Swipe once on the friend’s card. Point at “Dig further from here”.',
    note: 'Hold the friend’s card on screen for three full seconds. It is your best-looking screen.' },
  { at: '3:40', name: 'Come back', title: 'Tomorrow, the dig continues.', demo: true,
    say: 'And tomorrow, Deezer has something waiting for me: my dig, where I stopped.',
    act: 'Close the card, go back to the Deezer home, and point at “Continue your dig”.',
    note: 'One sentence, one gesture. Then leave the phone alone for the rest of the pitch.' },
  { at: '4:00', name: 'Why Deezer', title: 'A reason to open the app.',
    say: 'About four in ten Deezer subscribers did not open the app this week. They do not lack music. Nothing is calling them back. Dig gives them a reason to return, a reason to share, and a path to artists they did not know.',
    act: '', note: 'The figure is from the hackathon brief: say “about”. Count the three reasons on your fingers: return, share, discover.' },
  { at: '4:40', name: 'How', title: 'Three pieces, working live.',
    say: 'Everything you saw was live. Deezer gives the listener’s music and the player. Gemini writes the story. Gradium gives the guide its voice and its ears. For artists, this is a new stage: tomorrow they add their own photos and their own words.',
    act: '', note: 'Twenty seconds. Do not explain code. The artist sentence is the vision: say “tomorrow”, because it is not built.' },
  { at: '5:05', name: 'Close', title: 'Don’t just listen. Dig.',
    say: 'Deezer already tells you what to play next. Dig tells you where it comes from. Music is art, art is culture, and now you can live it while you listen. Don’t just listen. Dig.',
    act: '', note: 'Stop talking after “Dig”. Do not add “thank you, any questions”. Let the silence work, then smile.' },
  { at: '5:20', name: 'Questions', title: 'If they ask…',
    say: 'Is it true? Today the guide is told to use documented facts and to say when it is unsure, and we checked the stories in this demo ourselves. The next step is to ground every story in trusted sources and in what artists provide.',
    act: '', note: 'Also ready. Different from an AI DJ: you can ask it, it plays the proof, and you can share the story. Cost: one short text per card. Artists: they gain a place to tell their story; nothing is said in their name. Privacy: your questions are shared only if you choose.' },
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
