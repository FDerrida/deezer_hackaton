'use strict';
// The pitch, beat by beat: what to say on the left, the live app in a phone frame on the right.
const $ = id => document.getElementById(id);
const BEATS = [
  { at: '0:00', name: 'Culture', title: 'Every song carries a culture. We rarely hear it.', demo: true,
    say: 'Everyone in this room knows this song. Nobody in this room knows this.',
    act: 'The song is already playing when you start. Say the line, tap Dig on the cover, and let the jury read the first card. Do not read it for them.',
    note: 'No hello, no team name yet (it comes in the next beat). Five seconds of music before you speak. The first card must be true and checked.' },
  { at: '0:20', name: 'Belief', title: 'Music is art. Art is culture.',
    say: 'Music is art. Art is culture. But we stream it like water: it plays, and we learn nothing. We are Flowzy, and we built Dig so you can enjoy a song and step into its world at the same time.',
    act: '', note: 'Look at the jury. Slow down on “step into its world”. This is the sentence they should remember.' },
  { at: '0:40', name: 'Swipe', title: 'The story continues. The music follows.', demo: true,
    say: 'I swipe, like a reel. Each card is one piece of the story, written for this song, right now. And when the story moves to another artist, the music moves with it.',
    act: 'Swipe up twice. Then tap “Another song” and let the new song start.',
    note: 'Say less here. Let the song change be heard for two seconds before you speak again.' },
  { at: '1:15', name: 'Talk', title: 'And I can ask. Out loud.', demo: true,
    say: 'When I am curious, I just ask. My guide answers in its own voice, and I can interrupt it, like a person.',
    act: 'Tap “Talk to your guide”. Ask one short question out loud. Interrupt the answer once.',
    note: 'Prepare the question in advance. If the room is loud or the microphone fails, type it and keep going. Never apologise on stage.' },
  { at: '2:00', name: 'Made for you', title: 'It knows what I love.', demo: true,
    say: 'The guide knows my favourites. So the story is not the same for everyone: it connects this song to the artists I already love.',
    act: 'Show a card that names one of your favourite artists. If none is on screen, ask: “How does this connect to my favourites?”',
    note: 'This is the personalisation proof for the track. Point at the artist name on the card.' },
  { at: '2:25', name: 'Share', title: 'My friend gets the story too.', demo: true,
    say: 'I share my dig. My friend does not get a link to a song. They get the story, with the music playing, and one tap to start their own.',
    act: 'Close the dig with ✕: your dig playlist appears. Tap “See what a friend receives”: the friend’s phone gets your message. Tap the card: Deezer opens on their phone with the story.',
    note: 'Hold the friend’s card on screen for three full seconds. It is your best-looking screen.' },
  { at: '2:50', name: 'Come back', title: 'Tomorrow, the dig continues.', demo: true,
    say: 'And tomorrow, Deezer has something waiting for me: my dig, where I stopped.',
    act: 'Close the card, go back to the Deezer home, and point at “Continue your dig”.',
    note: 'One sentence, one gesture. Then leave the phone alone for the rest of the pitch.' },
  { at: '3:05', name: 'Why Deezer', title: 'A reason to open the app.',
    say: 'About four in ten Deezer subscribers did not open the app this week. They do not lack music. Nothing is calling them back. Dig gives them a reason to return, a reason to share, and a path to artists they did not know.',
    act: '', note: 'The figure is from the hackathon brief: say “about”. Count the three reasons on your fingers: return, share, discover.' },
  { at: '3:30', name: 'How', title: 'Three pieces, working live.',
    say: 'What you saw is the real product, and we can run any part of it live for you. Deezer gives the listener’s music and the player. Gemini writes the story. Gradium gives the guide its voice and its ears. For artists, this is a new stage: tomorrow they add their own stories, about their albums and their tracks, and sell the story with the music. And every source on a card is a door: tomorrow, media, labels and festivals provide verified stories, and one tap on the source takes the listener to them.',
    act: '', note: 'Twenty seconds. Do not explain code. The artist sentence is the vision: say “tomorrow”, because it is not built.' },
  { at: '3:45', name: 'Close', title: 'Don’t just listen. Dig.',
    say: 'Deezer already tells you what to play next. Dig tells you where it comes from. Music is art, art is culture, and now you can live it while you listen. Don’t just listen. Dig.',
    act: '', note: 'Stop talking after “Dig”. Do not add “thank you, any questions”. Let the silence work, then smile.' },
  { at: '4:00', name: 'Questions', title: 'If they ask…',
    say: 'Is it true? Today the guide is told to use documented facts and to say when it is unsure, and we checked the stories in this demo ourselves. The next step is to ground every story in trusted sources and in what artists provide.',
    act: '', note: 'Also ready. Different from an AI DJ: you can ask it, it plays the proof, and you can share the story. Cost: one short text per card. Artists: they gain a place to tell their story; nothing is said in their name. Privacy: your questions are shared only if you choose.' },
];
const BEATS_FR = [
  ['Culture', 'Chaque titre porte une culture. On l’entend rarement.', 'Tout le monde dans cette salle connaît ce titre. Personne dans cette salle ne connaît ça.'],
  ['Conviction', 'La musique est un art. L’art, c’est la culture.', 'La musique est un art. L’art, c’est la culture. Mais on l’écoute comme on boit de l’eau : ça passe, et on n’apprend rien. Nous sommes Flowzy, et nous avons créé Dig pour profiter d’un titre et entrer dans son univers en même temps.'],
  ['Swipe', 'L’histoire continue. La musique suit.', 'Je glisse, comme sur un reel. Chaque carte est un morceau de l’histoire, écrit pour ce titre, maintenant. Et quand l’histoire change d’artiste, la musique change avec elle.'],
  ['Voix', 'Et je peux demander. À voix haute.', 'Quand je suis curieux, je demande. Mon guide répond avec sa voix, et je peux l’interrompre, comme une personne.'],
  ['Pour moi', 'Il sait ce que j’aime.', 'Le guide connaît mes favoris. L’histoire n’est donc pas la même pour tout le monde : elle relie ce titre aux artistes que j’aime déjà.'],
  ['Partage', 'Mon ami reçoit l’histoire aussi.', 'Je partage mon dig. Mon ami ne reçoit pas un lien vers un titre. Il reçoit l’histoire, avec la musique, et un geste pour lancer la sienne.'],
  ['Retour', 'Demain, le dig continue.', 'Et demain, Deezer m’attend avec quelque chose : mon dig, là où je me suis arrêté.'],
  ['Pourquoi Deezer', 'Une raison d’ouvrir l’appli.', 'Environ quatre abonnés Deezer sur dix n’ont pas ouvert l’appli cette semaine. Ils ne manquent pas de musique. Rien ne les rappelle. Dig leur donne une raison de revenir, une raison de partager, et un chemin vers des artistes qu’ils ne connaissaient pas.'],
  ['Comment', 'Trois briques, en direct.', 'Ce que vous avez vu est le vrai produit, et nous pouvons en lancer n’importe quelle partie en direct. Deezer donne la musique de l’auditeur et le lecteur. Gemini écrit l’histoire. Gradium donne au guide sa voix et ses oreilles. Pour les artistes, c’est une nouvelle scène : demain, ils ajoutent leurs propres histoires, sur leurs albums et leurs titres, et vendent l’histoire avec la musique. Et chaque source sur une carte est une porte : demain, médias, labels et festivals fournissent des histoires vérifiées, et un geste sur la source amène l’auditeur chez eux.'],
  ['Conclusion', 'N’écoute pas seulement. Creuse.', 'Deezer te dit déjà quoi écouter ensuite. Dig te dit d’où ça vient. La musique est un art, l’art c’est la culture, et maintenant tu peux la vivre en écoutant. N’écoute pas seulement. Creuse.'],
  ['Questions', 'Si on nous demande…', 'Est-ce vrai ? Aujourd’hui le guide doit s’appuyer sur des faits documentés et dire quand il n’est pas sûr, et nous avons vérifié nous-mêmes les histoires de cette démo. La suite : appuyer chaque histoire sur des sources fiables et sur ce que fournissent les artistes.'],
];
let index = 0, left = 240, ticking = 0;
// The presenter's own wording, typed on the page with "Edit text". Kept in this browser, per language and per slide.
let edits = {}; try { edits = JSON.parse(localStorage.getItem('pitch-edits') || '{}'); } catch { edits = {}; }
const editKey = () => (typeof LANG !== 'undefined' ? LANG : 'en') + ':' + index;

function render() {
  const beat = BEATS[index];
  const fr = typeof LANG !== 'undefined' && LANG === 'fr' ? BEATS_FR[index] : null, name = fr ? fr[0] : beat.name;
  $('when').textContent = document.body.classList.contains('cinema') ? name : `${beat.at} · ${index + 1} of ${BEATS.length} · ${name}`;
  const own = edits[editKey()] || {};
  if (own.name) $('when').textContent = own.name;
  const title = $('title'); title.textContent = own.title || (fr ? fr[1] : beat.title); title.style.animation = 'none'; void title.offsetWidth; title.style.animation = '';
  $('say').textContent = fr ? fr[2] : beat.say; $('do').textContent = beat.act; $('note').textContent = beat.note;
  $('bar').replaceChildren(...BEATS.map((b, i) => { const s = document.createElement('i'); s.className = (b.demo ? 'demo ' : '') + (i <= index ? 'on' : ''); return s; }));
  for (const [i, li] of [...$('list').children].entries()) li.firstChild.classList.toggle('on', i === index);
  $('list').children[index]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (typeof deck !== 'undefined' && deck) { soloNow(); paintTitle(); paintMore(); }
  $('beat-count').textContent = `${index + 1} / ${BEATS.length}`; $('beat-prev').disabled = index === 0; $('beat-next').disabled = index === BEATS.length - 1;
  $('prev').disabled = index === 0; $('next').disabled = index === BEATS.length - 1;
  $('dir-fill').style.transform = `scaleX(${(index + 1) / BEATS.length})`; // the thin progress line in director mode
  showHint();
}
function go(to) { const from = index; index = Math.max(0, Math.min(BEATS.length - 1, to)); if (directing && index !== from) applyBeat(index < from); render(); }
$('list').replaceChildren(...BEATS.map((beat, i) => { const li = document.createElement('li'), b = document.createElement('button'); b.textContent = beat.name; b.onclick = () => go(i); li.append(b); return li; }));
$('prev').onclick = () => directing ? dirBack() : go(index - 1);
$('next').onclick = () => directing ? dirNext() : go(index + 1);
document.addEventListener('keydown', onKey); // arrows, Escape and the director keys: see onKey below

function showTime() { const m = Math.floor(Math.abs(left) / 60), s = Math.abs(left) % 60; $('time').textContent = (left < 0 ? '+' : '') + m + ':' + String(s).padStart(2, '0'); $('time').classList.toggle('late', left < 30); $('dir-time').textContent = $('time').textContent; $('dir-time').classList.toggle('late', left < 30); }
function startTimer() { if (ticking) return; ticking = setInterval(() => { left -= 1; showTime(); }, 1000); $('timer').textContent = 'Pause'; }
function stopTimer() { clearInterval(ticking); ticking = 0; }
$('timer').onclick = () => { if (ticking) { stopTimer(); $('timer').textContent = 'Resume'; } else startTimer(); };
$('reset').onclick = () => { clearInterval(ticking); ticking = 0; left = 240; showTime(); $('timer').textContent = 'Start timer'; go(0); };
$('reload').onclick = () => { $('app').src = '/dig'; };
// ---- checklist: what must be true before presenting. Ticks are remembered in this browser. ----
const CHECKS = [
  ['The night before', [
    ['gemini', 'Gemini key has usage left', 'The key reached its limit during testing. Check the usage page of the account that made the key, turn on billing or prepare a second key. Without it, Dig cannot start.', true],
    ['song', 'Demo song chosen', 'One song with a true story that surprises people. Everyone on the team knows which one.'],
    ['facts', 'Every card in the demo is checked', 'The guide can invent facts. Run the demo, read each card, and confirm it with a real source. Do not show a card you have not checked.', true],
    ['mic', 'Microphone tested in talk mode', 'Nobody has tested it yet. Tap “Talk to your guide”, allow the microphone, ask a question, interrupt the answer.', true],
    ['video', 'Backup video of a perfect run recorded', 'Record the screen during one clean run of the demo, with sound. If anything fails on stage, say “let me show you the run from this morning” and play it.', true],
    ['roles', 'One person speaks, one person drives the phone', 'Decide who. No handoffs in the middle. The driver knows every tap in the script.'],
    ['moment', 'The one moment to remember is chosen', 'Either interrupting the guide by voice, or the friend’s card. Give it room: slow down and stay on it.'],
    ['rehearse', 'Two full runs timed out loud', 'Under 5:45 with the real demo. If it runs over, drop the “Made for you” beat.'],
    ['honest', 'Every claim in the script is true today', 'Say “everything you saw was live” and “we checked the stories” only if they are true. Say “tomorrow” for what is not built.'],
  ]],
  ['One hour before', [
    ['pull', 'Latest code pulled and server restarted', 'git pull, then stop and start python app.py. A restart logs Deezer out: click “Connect Deezer” again.'],
    ['account', 'Nobody else is playing on the Deezer account', 'The Premium account plays one stream at a time. If a teammate is listening, your song will not start.', true],
    ['wifi', 'Connection checked on the pitch network', 'The guide, the voice and the music all need the internet. Have a phone hotspot ready.'],
    ['power', 'Laptop plugged in, notifications off', 'Do Not Disturb on. Close WhatsApp, Discord and other tabs.'],
    ['sound', 'Sound comes out of the room speakers', 'Play ten seconds of the demo song through the real output.'],
    ['videoready', 'Backup video open in another tab, paused at the start', 'Ready to play with one click, with sound.'],
  ]],
  ['Just before you start', [
    ['fresh', 'One practice dig done, then “Restart the app”', 'This warms everything up and shows that Gemini answers right now.'],
    ['playing', 'The demo song is already playing', 'The pitch opens on the music. Do not start from silence.'],
    ['perm', 'Microphone permission already allowed', 'So no permission pop-up appears in front of the jury.'],
    ['question', 'Your spoken question is ready, and typed as a backup', 'If the room is loud or the microphone fails, type it and keep going.'],
    ['timer', 'Timer reset to 4:00, script on the first beat', 'A teammate starts the timer when you say your first word.'],
    ['rules', 'Three rules for the stage', 'Do not read the screen to the jury. Do not explain the code unless asked. End on “Dig” and stop: no “thank you, any questions?”.'],
  ]],
];
const SAVED = 'flowzy-pitch-checks';
let ticks = {}; try { ticks = JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { ticks = {}; }
function countChecks() {
  const all = CHECKS.flatMap(([, items]) => items), done = all.filter(([id]) => ticks[id]).length;
  const must = all.filter(([id, , , critical]) => critical && !ticks[id]).length;
  $('check-count').textContent = `${done}/${all.length}`;
  $('check-progress').textContent = done === all.length ? 'Everything is ticked. You are ready.' : `${done} of ${all.length} done` + (must ? ` · ${must} “must” item${must === 1 ? '' : 's'} left` : '');
  $('check-progress').classList.toggle('done', done === all.length);
}
function renderChecks() {
  const list = $('check-list'); list.replaceChildren();
  for (const [group, items] of CHECKS) {
    const title = document.createElement('p'); title.className = 'group'; title.textContent = group; list.append(title);
    for (const [id, name, detail, critical] of items) {
      const row = document.createElement('label'), box = document.createElement('input'), text = document.createElement('div'), b = document.createElement('b'), span = document.createElement('span');
      row.className = 'item' + (critical ? ' critical' : ''); box.type = 'checkbox'; box.checked = !!ticks[id]; b.textContent = name; span.textContent = detail;
      box.onchange = () => { ticks[id] = box.checked; try { localStorage.setItem(SAVED, JSON.stringify(ticks)); } catch { /* not saved */ } countChecks(); };
      text.append(b, span); row.append(box, text); list.append(row);
    }
  }
  countChecks();
}
function toggleChecks(open) { $('check').hidden = !open; $('check-veil').hidden = !open; if (open) $('check-close').focus(); }
$('check-open').onclick = () => toggleChecks($('check').hidden);
$('check-close').onclick = () => toggleChecks(false);
$('check-veil').onclick = () => toggleChecks(false);
$('check-reset').onclick = () => { ticks = {}; try { localStorage.removeItem(SAVED); } catch { /* nothing saved */ } renderChecks(); };
renderChecks();
// ---- language: English or French, for this page and for both phones ----
let LANG = 'en'; try { LANG = localStorage.getItem('dig-lang') === 'fr' ? 'fr' : 'en'; } catch { /* English */ }
$('lang').textContent = LANG === 'fr' ? 'EN' : 'FR';
$('lang').onclick = () => { try { localStorage.setItem('dig-lang', LANG === 'fr' ? 'en' : 'fr'); } catch { return; } location.reload(); };
const SAY = LANG === 'fr'
  ? { typing: '• • •', know: who => `ahh tu savais ça sur ${who} ?? 👀`, stories: n => n > 1 ? `${n} histoires, avec les titres qui vont avec` : 'L’histoire, avec le titre qui joue', empty: 'Pas encore de message', today: 'Aujourd’hui', friend: 'Téléphone de l’ami', hide: 'Fermer le téléphone', notes: 'Notes' }
  : { typing: '• • •', know: who => `ahh did you know this about ${who}?? 👀`, stories: n => n > 1 ? `${n} stories and the songs behind them` : 'The story, with the song playing', empty: 'No messages yet', today: 'Today', friend: 'Friend’s phone', hide: 'Close friend’s phone', notes: 'Notes' };

// ---- stage mode: the left side shows only the key phrase. "Notes" shows the full script for rehearsal. ----
let stageMode = true; // the left side always shows only the key phrase; the presenter moves it by hand
function applyStage() { document.body.classList.toggle('cinema', stageMode || directing); $('notes-toggle').classList.toggle('on', !stageMode); render(); }
$('notes-toggle').onclick = () => { stageMode = true; // notes are switched off for the live pitch
  try { localStorage.setItem('pitch-notes', stageMode ? '0' : '1'); } catch { /* not saved */ } applyStage(); };
document.addEventListener('keydown', event => { if (event.key === 'n' && !event.target.closest?.('input')) $('notes-toggle').click(); });

// ---- the friend's phone ----
// A second phone that can be opened at any time. It has a home screen with Deezer and a messaging app.
// When the presenter shares a dig, a notification arrives. The message is ONE message, as on a real phone:
// the sender's words, a link, and the preview card that chat apps build from a link. Tapping it opens Deezer.
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const firstLine = text => String(text || '').split(/(?<=[.!?])\s+/)[0];
function tag(name, text, className) { const e = document.createElement(name); if (text) e.textContent = text; if (className) e.className = className; return e; }
let sharedDig = null, shareRun = 0;
const chatLog = []; // what was typed on the friend's phone, kept for this session
function friendScreen(name) {
  $('f-home').hidden = name !== 'home'; $('chat').hidden = name !== 'chat'; $('app2').hidden = name !== 'app';
  if (name !== 'app') { try { $('app2').contentWindow.stopMusic(); $('app2').contentWindow.stopVoice(); } catch { /* not loaded */ } }
  if (name === 'chat') { $('f-badge').hidden = true; $('f-note').hidden = true; renderChat(); }
}
function friendPhone(open) {
  $('phone2').hidden = !open; document.querySelector('.device').classList.toggle('duo', open); $('friend-close').hidden = !open;
  $('friend-open').classList.toggle('on', open); $('friend-open').textContent = open ? SAY.hide : SAY.friend;
  if (open) { const now = new Date(); $('f-time').textContent = now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0'); friendScreen('home'); }
  else { shareRun += 1; $('f-note').hidden = true; $('app2').removeAttribute('src'); }
  render();
}
function openDeezer(withDig) {
  if (withDig) { try { $('app').contentWindow.stopMusic(); } catch { /* the presenter's phone keeps playing */ } }
  friendScreen('app'); $('app2').src = '/dig?phone=' + Date.now() + (withDig ? '#friend' : '#friend-home');
}
// The message a friend gets: the fact that makes them want to open it, not just a name.
function hook(card) { return (LANG === 'fr' ? 'Tu savais ? ' : 'Did you know? ') + firstLine(card.text) + ' 👀'; }
function renderChat() {
  const body = $('chat-body'); body.replaceChildren(tag('span', SAY.today, 'chat-time'));
  if (!sharedDig) { if (!chatLog.length) body.append(tag('p', SAY.empty, 'chat-empty')); renderTyped(); return; }
  const { card, count } = sharedDig, headline = card.headline || card.title;
  const message = tag('div', '', 'bubble msg'), link = tag('a', 'deezer.com/dig/' + String(card.song?.id || 'story')), preview = tag('button', '', 'preview');
  const image = document.createElement('img'); image.alt = ''; if (card.photo) image.src = card.photo;
  // Like a music share card: a decorative picture, a title, a subtitle and the site. The story itself is behind the tap.
  const art = tag('span', '', 'preview-art'), mark = tag('i', 'DeezerDig'), teaser = tag('em', (card.reaction ? card.reaction + ' ' : '') + headline);
  art.append(image, mark, teaser);
  const song = card.song ? `${card.song.title} · ${card.song.artist}` : (card.artist || headline);
  const text = tag('div'); text.append(tag('b', song), tag('span', SAY.stories(count)), tag('small', 'deezer.com'));
  preview.append(art, text); preview.onclick = () => openDeezer(true);
  message.append(tag('span', sharedDig.text || hook(card)), link, preview); body.append(message);
  renderTyped();
}
function renderTyped() { // the friend's own messages: blue, on the right, with "Delivered" under the last one
  const body = $('chat-body'); body.querySelectorAll('.me, .delivered').forEach(node => node.remove());
  for (const text of chatLog) body.append(tag('p', text, 'bubble me'));
  if (chatLog.length) body.append(tag('span', LANG === 'fr' ? 'Distribué' : 'Delivered', 'delivered'));
  body.scrollTop = body.scrollHeight;
}
$('chat-input').oninput = () => { $('chat-send').disabled = !$('chat-input').value.trim(); };
$('chat-form').onsubmit = event => {
  event.preventDefault(); const text = $('chat-input').value.trim(); if (!text) return;
  chatLog.push(text); $('chat-input').value = ''; $('chat-send').disabled = true;
  $('chat-body').querySelector('.chat-empty')?.remove(); renderTyped();
};
$('chat-back').onclick = () => friendScreen('home');
function showTyping() { // "…" in the friend's chat while the message is being written
  if ($('phone2').hidden || $('chat').hidden || $('chat-body').querySelector('.typing')) return;
  const dots = tag('p', '• • •', 'bubble typing'); $('chat-body').append(dots); $('chat-body').scrollTop = $('chat-body').scrollHeight;
  setTimeout(() => dots.remove(), 2600);
}
async function friendReceives(card, count, text) {
  const run = ++shareRun; sharedDig = { card, count, text: text || '' };
  $('f-badge').hidden = false;
  if ($('phone2').hidden) return;                              // phone closed: the message waits in Messages
  if (!$('chat').hidden) { showTyping(); await wait(1100); if (run === shareRun) renderChat(); return; } // chat open: typing, then the message
  await wait(900); if (run !== shareRun) return;
  $('f-note-text').textContent = text || hook(card); $('f-note').hidden = false; // a notification, on any screen
}
window.addEventListener('message', event => {
  if (event.origin === location.origin && event.source === $('app').contentWindow && event.data?.type === 'dig-typing') { showTyping(); return; }
  if (event.origin !== location.origin || event.source !== $('app').contentWindow || event.data?.type !== 'dig-share' || !event.data.card) return;
  friendReceives(event.data.card, event.data.count || 1, event.data.text);
});
$('f-note').onclick = () => friendScreen('chat');
$('f-chat').onclick = () => friendScreen('chat');
$('f-deezer').onclick = () => openDeezer(false);
$('f-bar').onclick = () => friendScreen('home');
$('friend-open').onclick = () => friendPhone($('phone2').hidden);
$('friend-close').onclick = () => friendPhone(false);
$('friend-open').textContent = SAY.friend;
// ---- questions the jury may ask: a side panel like the checklist, each answer opens on click ----
const L = (en, fr) => LANG === 'fr' ? fr : en;
// [heading EN, heading FR, [[question EN, answer EN, question FR, answer FR], ...]]
const QA = [
  ['The product', 'Le produit', [
    ['What is Dig, in one sentence?',
      'Dig turns the song you are playing on Deezer into a story. You tap Dig and swipe through short cards about the song and the culture around it: the song, the scene, the era, the sound, the look, the ripple, the artist’s words. You can ask the guide questions out loud, react, and share the story with a friend.',
      'Dig, en une phrase ?',
      'Dig transforme le titre que tu écoutes sur Deezer en histoire. Tu touches Dig et tu fais défiler des cartes courtes sur le titre et la culture autour : le titre, la scène, l’époque, le son, le style, l’influence, les mots de l’artiste. Tu peux poser des questions au guide à voix haute, réagir, et partager l’histoire avec un ami.'],
    ['How is this different from an AI DJ?',
      'An AI DJ tells you what plays next. Dig tells the story behind the song. You can ask it questions and interrupt it, it shows its sources, and the story can be shared with a friend.',
      'Quelle différence avec un DJ IA ?',
      'Un DJ IA te dit ce qui passe ensuite. Dig raconte l’histoire derrière le titre. Tu peux lui poser des questions et l’interrompre, il montre ses sources, et l’histoire se partage avec un ami.'],
    ['How is it personal?',
      'It starts from the listener’s own favourites and the song they are playing. The start page offers artists, scenes and eras from their taste.',
      'En quoi est-ce personnalisé ?',
      'Tout part des favoris de l’auditeur et du titre qu’il écoute. La page de départ propose des artistes, des scènes et des époques tirés de ses goûts.'],
    ['What brings people back?',
      '“Continue your dig” on the home screen takes the listener back into their story. Sharing brings friends in: they receive a link card that opens the dig in Deezer.',
      'Qu’est-ce qui fait revenir les gens ?',
      '« Continue ton dig », sur l’accueil, ramène l’auditeur dans son histoire. Le partage fait venir les amis : ils reçoivent une carte avec un lien qui ouvre le dig dans Deezer.'],
  ]],
  ['Trust', 'Confiance', [
    ['Is it true? How do you know?',
      'Cards are written from a live Google search (Gemini with Google Search grounding). Each card shows its source link, and a card without a source is not shown. A model can still misread a source, so the next step is licensed editorial sources and content supplied by artists.',
      'Est-ce vrai ? Comment le savez-vous ?',
      'Les cartes sont écrites à partir d’une recherche Google en direct (Gemini avec l’ancrage Google Search). Chaque carte affiche le lien de sa source, et une carte sans source n’est pas affichée. Un modèle peut encore mal lire une source : la suite, ce sont des sources éditoriales sous licence et des contenus fournis par les artistes.'],
    ['Do you speak for the artists?',
      'No. Nothing is said in an artist’s name: no invented quotes and no rumours about private life. Tomorrow, artists and labels add their own stories and photos, and see which stories fans react to and share. That studio is not built yet.',
      'Parlez-vous à la place des artistes ?',
      'Non. Rien n’est dit au nom d’un artiste : pas de citation inventée, pas de rumeur sur la vie privée. Demain, les artistes et les labels ajoutent leurs propres histoires et photos, et voient quelles histoires font réagir et se partagent. Ce studio n’est pas encore construit.'],
    ['What about privacy?',
      'Questions and reactions are shared only when the listener chooses to share.',
      'Et la vie privée ?',
      'Les questions et les réactions ne sont partagées que si l’auditeur choisit de partager.'],
  ]],
  ['How it works', 'Comment ça marche', [
    ['What is behind it? Was the demo live?',
      'Everything in the demo is live. The Deezer API and SDK give the listener’s music and the playback. Gemini writes the cards. Gradium is the guide’s voice and ears: speech in, speech out, and interruption.',
      'Qu’y a-t-il derrière ? La démo était-elle en direct ?',
      'Tout est en direct dans la démo. L’API et le SDK Deezer donnent la musique de l’auditeur et la lecture. Gemini écrit les cartes. Gradium est la voix et les oreilles du guide : il écoute, il parle, et on peut l’interrompre.'],
    ['What is not built yet?',
      'Three things. The artist studio. A native mobile app: today it is a web app shown at phone size, plus a simple iOS shell. And verified editorial partnerships.',
      'Qu’est-ce qui n’est pas encore construit ?',
      'Trois choses. Le studio pour les artistes. Une application mobile native : aujourd’hui c’est une application web affichée à la taille d’un téléphone, avec une coque iOS simple. Et des partenariats éditoriaux vérifiés.'],
    ['What does it cost to run?',
      'One search-grounded request writes several cards, and the cards are short text. Voice is used only when the listener chooses talk mode.',
      'Combien ça coûte à faire tourner ?',
      'Une seule requête ancrée sur la recherche écrit plusieurs cartes, et les cartes sont des textes courts. La voix ne sert que si l’auditeur choisit le mode voix.'],
    ['Which languages?',
      'English and French today, for the interface and for the guide. The voice service supports more.',
      'Quelles langues ?',
      'Anglais et français aujourd’hui, pour l’interface et pour le guide. Le service de voix en prend d’autres en charge.'],
  ]],
  ['The tech', 'La technique', [
    ['What is the stack?',
      'A Python (Flask) server and a plain JavaScript web app at phone size, with no framework. Deezer gives us login, the catalogue (its GraphQL API) and the web player. Gemini with Google Search writes the cards. Gradium does the voice, both ways.',
      'Quelle est la stack ?',
      'Un serveur Python (Flask) et une web app en JavaScript simple, au format téléphone, sans framework. Deezer fournit la connexion, le catalogue (son API GraphQL) et le lecteur web. Gemini avec Google Search écrit les cartes. Gradium gère la voix, dans les deux sens.'],
    ['How do you stop the AI from inventing things?',
      'The model does not write from memory. Each card is written from a live Google search, and the answer comes back with its sources. A card with no source is dropped. Weak sources are ranked last. The source is shown on the card, so you can check it. It can still be wrong if the source is wrong, and we say so.',
      'Comment empêchez-vous l’IA d’inventer ?',
      'Le modèle n’écrit pas de mémoire. Chaque carte est écrite à partir d’une recherche Google en direct, et la réponse revient avec ses sources. Une carte sans source est supprimée. Les sources faibles passent en dernier. La source est affichée sur la carte, donc on peut vérifier. Ça peut rester faux si la source est fausse, et on le dit.'],
    ['Which model, and why?',
      'Gemini Flash Lite, because it is fast and has Google Search built in. If it hits a limit, the server falls back to the next Flash model. Two searches run at the same time and the first one with sources wins.',
      'Quel modèle, et pourquoi ?',
      'Gemini Flash Lite, parce qu’il est rapide et que Google Search est intégré. S’il atteint une limite, le serveur passe au modèle Flash suivant. Deux recherches partent en même temps et la première qui a des sources gagne.'],
    ['How fast is it?',
      'A search takes about three to five seconds. We start it when the song starts playing, so the cards are usually ready when you tap Dig. The next cards load while you read.',
      'C’est rapide ?',
      'Une recherche prend environ trois à cinq secondes. On la lance quand le titre démarre, donc les cartes sont en général prêtes quand tu touches Dig. Les cartes suivantes se chargent pendant la lecture.'],
    ['How does the voice work?',
      'The microphone is streamed to Gradium, which sends back the words as you speak. The guide’s voice is streamed back the same way. When you start talking, the guide lowers its voice at once and stops when it hears words. Short commands like “next” are matched in the app. Longer sentences go to the model, which returns a list of actions: play, queue, volume, next card, or a question.',
      'Comment marche la voix ?',
      'Le micro est envoyé en continu à Gradium, qui renvoie les mots pendant que tu parles. La voix du guide revient de la même façon. Quand tu commences à parler, le guide baisse la voix tout de suite et s’arrête dès qu’il entend des mots. Les ordres courts comme « suivant » sont reconnus dans l’app. Les phrases plus longues vont au modèle, qui renvoie une liste d’actions : jouer, mettre en file, volume, carte suivante, ou une question.'],
    ['Where does the personal part come from?',
      'From Deezer: the song playing and your favourite artists. From you: the Flow mood and the guide you choose. From your past digs, kept in the browser. Listening history is the next step, it is not connected yet.',
      'D’où vient la personnalisation ?',
      'De Deezer : le titre en cours et tes artistes favoris. De toi : l’humeur Flow et le guide que tu choisis. De tes digs passés, gardés dans le navigateur. L’historique d’écoute est la prochaine étape, il n’est pas encore branché.'],
    ['What happens when something fails?',
      'If the search fails, the guide still answers, but the card has no source chip. If Deezer refuses the full track, the 30-second preview plays. If the microphone is blocked, you can type. For the pitch we also have a recorded set of cards.',
      'Que se passe-t-il en cas de panne ?',
      'Si la recherche échoue, le guide répond quand même, mais la carte n’a pas de pastille source. Si Deezer refuse le titre complet, l’extrait de 30 secondes se lance. Si le micro est bloqué, on peut écrire. Pour le pitch, on a aussi un jeu de cartes enregistré.'],
    ['Is it secure?',
      'The keys stay on the server and never reach the browser. The page has a strict content policy and every request carries a session token. Text from the user is passed to the model as data, not as instructions.',
      'C’est sécurisé ?',
      'Les clés restent sur le serveur et n’arrivent jamais dans le navigateur. La page a une politique de contenu stricte et chaque requête porte un jeton de session. Le texte de l’utilisateur est donné au modèle comme une donnée, pas comme une consigne.'],
    ['Is it a real mobile app?',
      'It is a web app built at phone size. For the demo it also runs inside a small iOS shell. In Deezer it would be one more screen in the player, next to Lyrics.',
      'C’est une vraie app mobile ?',
      'C’est une web app au format téléphone. Pour la démo, elle tourne aussi dans une petite coque iOS. Dans Deezer, ce serait un écran de plus dans le lecteur, à côté de Lyrics.'],
    ['How would it scale?',
      'Today each dig is one search. At scale, the cards for a song would be written once, checked, and cached for everyone, in each language. Only questions and personal links would be live. That cache is not built.',
      'Comment ça passe à l’échelle ?',
      'Aujourd’hui, chaque dig est une recherche. À grande échelle, les cartes d’un titre seraient écrites une fois, vérifiées, puis mises en cache pour tout le monde, dans chaque langue. Seules les questions et les liens personnels seraient en direct. Ce cache n’est pas construit.'],
    ['Where do the pictures and music come from?',
      'Music plays through Deezer’s own player, or its 30-second previews. Artist pictures come from Deezer. Pictures of places come from Wikimedia Commons, with a credit on the card.',
      'D’où viennent les images et la musique ?',
      'La musique passe par le lecteur de Deezer, ou ses extraits de 30 secondes. Les photos d’artistes viennent de Deezer. Les photos de lieux viennent de Wikimedia Commons, avec un crédit sur la carte.'],
    ['What would you build next?',
      'Three things: the shared cache of checked cards, listening history for sharper personal links, and a space where artists and labels add their own stories and sources.',
      'Que feriez-vous ensuite ?',
      'Trois choses : le cache partagé de cartes vérifiées, l’historique d’écoute pour des liens personnels plus précis, et un espace où artistes et labels ajoutent leurs histoires et leurs sources.'],
  ]],
  ['Deezer and business', 'Deezer et le modèle', [
    ['Why does Deezer need this?',
      'From the hackathon brief: about four in ten paying or partner subscribers were inactive for at least 7 days. The target is 18–34, and the priorities are keeping users active and referrals. Dig gives a reason to come back and a reason to share.',
      'Pourquoi Deezer en a-t-il besoin ?',
      'D’après le brief du hackathon : environ quatre abonnés payants ou partenaires sur dix étaient inactifs depuis au moins 7 jours. La cible est 18–34 ans, et les priorités sont de garder les utilisateurs actifs et le parrainage. Dig donne une raison de revenir et une raison de partager.'],
    ['How could it make money?',
      'These are ideas, not built: a studio for artists and labels, cultural partners such as festivals and museums, licensed media and archives as sources, and a differentiator for Deezer’s distribution partners.',
      'Comment cela peut-il rapporter ?',
      'Ce sont des idées, pas encore construites : un studio pour les artistes et les labels, des partenaires culturels comme les festivals et les musées, des médias et des archives sous licence comme sources, et un élément différenciant pour les partenaires de distribution de Deezer.'],
  ]],
];
function renderQa() {
  const list = $('qa-list'); list.replaceChildren();
  for (const [en, fr, items] of QA) {
    list.append(tag('p', L(en, fr), 'group'));
    for (const [q, a, qFr, aFr] of items) {
      const row = tag('details', '', 'qa'); row.append(tag('summary', L(q, qFr)), tag('p', L(a, aFr)));
      row.addEventListener('toggle', qaLabel); list.append(row);
    }
  }
  $('qa-kicker').textContent = L('If the jury asks', 'Si le jury demande');
  $('qa-open').textContent = 'Questions';
  qaLabel();
}
const qaRows = () => [...$('qa-list').querySelectorAll('details')];
function qaLabel() { $('qa-all').textContent = qaRows().every(row => row.open) ? L('Close all', 'Tout fermer') : L('Open all', 'Tout ouvrir'); }
function toggleQa(open) {
  if (open) toggleChecks(false);
  $('qa').hidden = !open; $('qa-veil').hidden = !open;
  if (open && !directing) $('qa-close').focus(); // on stage, Space must not land on the close button
}
$('qa-open').onclick = () => toggleQa($('qa').hidden);
$('qa-close').onclick = () => toggleQa(false);
$('qa-veil').onclick = () => toggleQa(false);
$('qa-all').onclick = () => { const open = !qaRows().every(row => row.open); for (const row of qaRows()) row.open = open; qaLabel(); };
$('check-open').addEventListener('click', () => { if (!$('check').hidden) toggleQa(false); }); // one panel at a time

// ---- director mode: "Start pitch" turns the page into a keynote. One key (Next) does one step. ----
// A step is either "show the next beat" or "do the next small action on the phone" for the current beat.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
let directing = false, stepAt = 0, dirRun = 0, loading = false, talkOn = false, flagTimer = 0;

// Reaching into the app in the phone frame (same origin). Every helper is safe if the app is not ready.
const appDoc = () => { try { return $('app').contentDocument; } catch { return null; } };
const inApp = selector => appDoc()?.querySelector(selector) || null;
const appView = () => (inApp('.view:not([hidden])')?.id || '').replace('v-', ''); // 'home', 'player', 'story', …
function tap(selector, ...views) { // click a button in the app, only if it is there, visible, and on the expected screen
  const el = inApp(selector);
  if (!el || el.disabled || el.closest('[hidden]') || (views.length && !views.includes(appView()))) return false;
  el.click(); return true;
}
function call(name, ...args) { // call one of the app's own functions, e.g. call('show', 'home')
  try { const fn = $('app').contentWindow[name]; if (typeof fn !== 'function') return false; fn(...args); return true; } catch { return false; }
}
// Wait for something to become true without blocking the page. Gives up when the presenter goes back or stops.
function until(test, limit) {
  const run = dirRun, start = Date.now();
  return new Promise(resolve => {
    const timer = setInterval(() => {
      let ok = false; try { ok = !!test(); } catch { /* not ready */ }
      if (ok || run !== dirRun || Date.now() - start > limit) { clearInterval(timer); resolve(ok && run === dirRun); }
    }, 250);
  });
}
async function watchDig() { // a dig needs a few seconds for its first card: say so in the hint, never block
  loading = true; showHint(); await wait(700);
  await until(() => appView() === 'story' && inApp('#dots')?.children.length > 0, 45000);
  loading = false; showHint();
}

// The small actions. Each returns true if it did something, false if it was skipped.
const ACT = {
  play() { // the 4th tile on the home screen
    if (appView() && appView() !== 'home') call('show', 'home');
    const tiles = appDoc()?.querySelectorAll('#m-tiles .m-tile') || [], tile = tiles[3] || tiles[tiles.length - 1];
    if (!tile) return false; tile.click(); return true;
  },
  player: () => tap('#m-open', 'home'),
  dig() { const ok = tap('#fp-dig', 'player') || tap('#m-dig', 'home'); if (ok) watchDig(); return ok; },
  nextCard: () => tap('#swipe', 'story') || (appView() === 'story' && call('step', 1)),
  react() {
    const button = appDoc()?.querySelectorAll('#react button')[2];
    if (!button || appView() !== 'story' || button.closest('[hidden]')) return false; button.click(); return true;
  },
  talkStart() { talkOn = tap('#talk', 'story'); return talkOn; },
  talkStop() { if (!talkOn) return false; talkOn = false; return tap('#talk', 'story'); },
  share() { // sharing is done at the end: close the dig, then share from the recap
    if (appView() === 'story') tap('#end', 'story');
    const run = dirRun;
    until(() => appView() === 'recap', 6000).then(async ok => { if (!ok || !directing || run !== dirRun) return; await wait(900); call('quickShare'); });
    return true;
  },
  openMessage() { if ($('phone2').hidden) return false; friendScreen('chat'); return true; },
  openShared() { if ($('phone2').hidden || !sharedDig) return false; openDeezer(true); return true; },
  comeBack() { // end the dig, let the recap show for a moment, then go home where "Continue your dig" waits
    if (!tap('#end', 'story')) return appView() !== 'home' && call('show', 'home');
    until(() => appView() === 'recap', 8000).then(async seen => {
      const run = dirRun; if (seen) await wait(1600);
      if (!directing || run !== dirRun || appView() === 'home') return;
      if (!tap('#v-recap [data-view=home]', 'recap')) call('show', 'home');
    });
    return true;
  },
  artistForward: () => artistForward(),
};
// One entry per beat, in the same order as BEATS: the scene, then the actions as [hint label, action].
const DIRECT = [
  { scene: 'hero', steps: [[L('play the song', 'lancer le titre'), ACT.play], [L('open the player', 'ouvrir le lecteur'), ACT.player], [L('start the dig', 'lancer le dig'), ACT.dig]] },
  { scene: 'text', steps: [] },
  { scene: 'phone', steps: [[L('next card', 'carte suivante'), ACT.nextCard], [L('next card', 'carte suivante'), ACT.nextCard], [L('react to the card', 'réagir à la carte'), ACT.react]] },
  { scene: 'phone', steps: [[L('start talk mode', 'activer la voix'), ACT.talkStart], [L('leave talk mode', 'quitter la voix'), ACT.talkStop]] },
  { scene: 'phone', steps: [[L('next card', 'carte suivante'), ACT.nextCard]] },
  { scene: 'duo', steps: [[L('end the dig and share it', 'terminer le dig et le partager'), ACT.share], [L('open the message', 'ouvrir le message'), ACT.openMessage], [L('open the shared dig', 'ouvrir le dig partagé'), ACT.openShared]] },
  { scene: 'phone', steps: [[L('back to home', 'retour à l’accueil'), ACT.comeBack]] },
  { scene: 'text', steps: [] },
  { scene: 'artists', steps: [[L('an artist comes forward', 'un artiste s’avance'), ACT.artistForward]] },
  { scene: 'text', steps: [] },
  { scene: 'text', steps: [], panel: true },
];
const stepsOf = i => DIRECT[i]?.steps || [];

// Show or hide the friend's phone, and let the first phone glide to its new place instead of jumping.
function duo(open) {
  if ($('phone2').hidden === !open) return;
  const first = document.querySelector('.device .phone'), a = first.getBoundingClientRect();
  if (!open) friendScreen('home'); // stops the friend's music before the phone goes away
  friendPhone(open);
  const b = first.getBoundingClientRect();
  if (REDUCED || !b.width || !first.animate) return;
  const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
  first.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
// Set the stage for the current beat. Called whenever the beat changes in director mode.
function applyBeat(back) {
  const beat = DIRECT[index] || { scene: 'text' };
  stepAt = 0; loading = false;
  if (talkOn) ACT.talkStop();
  document.body.dataset.scene = beat.scene;
  duo(beat.scene === 'duo'); artistsScene(beat.scene === 'artists'); toggleQa(!!beat.panel);
  if (back) { dirRun += 1; if (index === 0 && appView() && appView() !== 'home') call('show', 'home'); } // going back: no undo, just a clean start
}
function showHint() { // the small line in the corner: what the next press will do
  if (!directing) return;
  const steps = stepsOf(index), last = index === BEATS.length - 1, more = stepAt < steps.length;
  const nextName = last ? '' : (LANG === 'fr' ? BEATS_FR[index + 1][0] : BEATS[index + 1].name);
  const text = more ? L('next: ', 'ensuite : ') + steps[stepAt][0] : last ? L('end of the pitch', 'fin du pitch') : L('next: ', 'ensuite : ') + nextName;
  $('hint-text').textContent = (loading ? L('first card loading… · ', 'première carte en cours… · ') : '') + text;
  $('hint').classList.toggle('busy', loading);
  $('next').disabled = last && !more; $('prev').disabled = false;
}
function dirNext() {
  const steps = stepsOf(index);
  if (stepAt >= steps.length) { go(index + 1); return; }
  let ok = false; try { ok = !!steps[stepAt][1](); } catch { /* skipped */ }
  stepAt += 1;
  if (!ok) { // the app was not where we expected: say so quietly and move on
    $('hint').dataset.flag = L('skipped', 'ignoré'); clearTimeout(flagTimer); flagTimer = setTimeout(() => { delete $('hint').dataset.flag; }, 1600);
  }
  showHint();
}
function dirBack() { if (index === 0) { applyBeat(true); render(); } else go(index - 1); }
function startPitch() {
  directing = true; document.activeElement?.blur?.();
  document.body.classList.add('director'); document.body.classList.remove('nohint');
  toggleChecks(false); index = 0; applyBeat(true); applyStage();
  stopTimer(); left = 240; showTime(); startTimer();
  $('pitch-start').textContent = L('Stop pitch', 'Quitter le pitch');
}
function stopPitch() {
  if (talkOn) ACT.talkStop();
  directing = false; dirRun += 1; loading = false;
  document.body.classList.remove('director'); delete document.body.dataset.scene;
  artistsScene(false); toggleQa(false); applyStage();
  $('pitch-start').textContent = L('Start pitch', 'Lancer le pitch');
}
$('pitch-start').onclick = () => { document.body.classList.remove('rehearse'); directing ? stopPitch() : startPitch(); };
// Rehearse: the same live flow as the pitch, with the speaker's line shown under each title. N hides or shows the lines.
$('pitch-rehearse').textContent = L('Rehearse', 'Répéter');
$('pitch-rehearse').onclick = () => { if (directing) stopPitch(); document.body.classList.add('rehearse'); startPitch(); };
document.addEventListener('keydown', event => { if (directing && event.key === 'n' && !event.target.closest?.('input')) { event.stopImmediatePropagation(); document.body.classList.toggle('rehearse'); } }, true);
$('pitch-start').textContent = L('Start pitch', 'Lancer le pitch');
$('hint').onclick = () => { dirNext(); $('hint').blur(); };

// One keyboard handler for the whole page (and for the phone frames, see below).
function onKey(event) {
  const key = event.key, panelOpen = !$('check').hidden || !$('qa').hidden;
  if (key === 'Escape') { if (panelOpen) { toggleChecks(false); toggleQa(false); } else if (directing) stopPitch(); return; }
  if (event.target.closest?.('input, textarea, [contenteditable]') || event.metaKey || event.ctrlKey || event.altKey) return; // typing
  if (!directing) { if (key === 'ArrowRight' || key === ' ' || key === 'PageDown') { event.preventDefault(); stepBeat(1); } if (key === 'ArrowLeft' || key === 'PageUp') stepBeat(-1); return; }
  if (panelOpen) return; // while a panel is open, keys belong to the panel
  if (key === 'ArrowRight' || key === ' ' || key === 'PageDown') { event.preventDefault(); if (!event.repeat) dirNext(); }
  else if (key === 'ArrowLeft' || key === 'PageUp') { event.preventDefault(); if (!event.repeat) dirBack(); }
  else if (key === 'h' || key === 'H') document.body.classList.toggle('nohint');
}
// After a click inside a phone, the keyboard belongs to that frame. In director mode we listen there too,
// before the app does, so Next still works and the app's own arrow keys do not also fire.
const DIRECTOR_KEYS = ['ArrowRight', 'ArrowLeft', ' ', 'PageDown', 'PageUp', 'h', 'H', 'Escape'];
function hookKeys(frame) {
  try {
    const doc = frame.contentDocument; if (!doc || doc.pitchKeys) return; doc.pitchKeys = true;
    doc.addEventListener('keydown', event => {
      if (!directing || !DIRECTOR_KEYS.includes(event.key) || event.target.closest?.('input, textarea, [contenteditable]')) return;
      if (event.key !== 'Escape') event.stopImmediatePropagation();
      onKey(event);
    }, true);
  } catch { /* frame not reachable */ }
}
for (const frame of [$('app'), $('app2')]) { frame.addEventListener('load', () => hookKeys(frame)); hookKeys(frame); }

// ---- artists scene (a concept, not built): the listener's artists as bubbles, then "Tell your story" ----
// Where each bubble settles: x %, y %, size in vmin. Biggest first; artists fill the first places.
const SLOTS = [[50, 46, 21], [24, 38, 15], [76, 36, 16], [37, 74, 13], [64, 76, 14], [10, 66, 11], [90, 68, 11], [12, 20, 9], [88, 14, 9], [50, 12, 8], [30, 10, 7]];
let typeRun = 0;
function artistPictures() { // pictures and names from the home screen of the app in the phone
  const seen = new Set(), out = [];
  try {
    for (const img of appDoc().querySelectorAll('#home-artists img, #m-tiles .m-tile.round img')) {
      const src = img.currentSrc || img.src, name = (img.parentElement?.textContent || '').trim().slice(0, 30);
      if (!src || (img.complete && !img.naturalWidth) || seen.has(src) || (name && seen.has(name))) continue;
      seen.add(src); if (name) seen.add(name); out.push({ src, name });
    }
  } catch { /* no pictures: plain bubbles */ }
  return out.slice(0, SLOTS.length);
}
function artistsScene(on) {
  const scene = $('artists'), box = $('bubbles');
  if (!on) {
    if (scene.hidden) return;
    typeRun += 1; scene.classList.remove('on', 'focused');
    setTimeout(() => { if (!scene.classList.contains('on')) { scene.hidden = true; box.replaceChildren(); } }, REDUCED ? 0 : 700);
    return;
  }
  const artists = artistPictures();
  $('story-title').textContent = L('Tell your story', 'Raconte ton histoire');
  $('story-cap').textContent = L('Tomorrow: artists add their own stories', 'Demain : les artistes ajoutent leurs propres histoires');
  $('story-text').textContent = '';
  box.replaceChildren(...SLOTS.map(([x, y, size], i) => {
    const artist = artists[i], bub = tag('figure', '', 'bub' + (artist ? ' pic' : '')), face = tag('span', '', 'bub-face');
    if (artist) { const img = document.createElement('img'); img.alt = ''; img.src = artist.src; img.onerror = () => img.remove(); face.append(img); }
    bub.append(face); if (artist?.name) bub.append(tag('figcaption', artist.name));
    bub.style.left = x + '%'; bub.style.top = y + '%';
    bub.style.setProperty('--size', size + 'vmin'); bub.style.setProperty('--delay', (i * 0.09).toFixed(2) + 's'); bub.style.setProperty('--bob', (5 + (i % 4) * 0.9) + 's');
    return bub;
  }));
  scene.hidden = false; scene.classList.remove('focused');
  void scene.offsetWidth; // let the browser see the start position, then let the bubbles drift up
  scene.classList.add('on'); for (const bub of box.children) bub.classList.add('in');
}
function artistForward() { // one bubble comes forward and the "Tell your story" card appears beside it
  const scene = $('artists'), box = $('bubbles');
  if (scene.hidden || scene.classList.contains('focused')) return false;
  const bub = box.querySelector('.bub.pic') || box.querySelector('.bub'); if (!bub) return false;
  const area = box.getBoundingClientRect(), size = bub.offsetWidth || 1;
  const cx = area.left + bub.offsetLeft + size / 2, cy = area.top + bub.offsetTop + size / 2;
  const want = Math.min(innerHeight * 0.36, innerWidth * 0.24);
  bub.classList.add('focus'); bub.style.transform = `translate(${innerWidth * 0.27 - cx}px, ${innerHeight * 0.56 - cy}px) scale(${want / size})`;
  scene.classList.add('focused');
  // A neutral instruction types itself. Never a quote or a statement from a real artist.
  const run = ++typeRun, text = L('Add your own photos and words to this song.', 'Ajoute tes photos et tes mots sur ce titre.'), out = $('story-text');
  if (REDUCED) { out.textContent = text; return true; }
  let shown = 0;
  setTimeout(function type() { if (run !== typeRun) return; shown += 1; out.textContent = text.slice(0, shown); if (shown < text.length) setTimeout(type, 34 + Math.random() * 40); }, 900);
  return true;
}
renderQa();
// ---- recorded cards: replay a dig saved earlier, so the pitch does not depend on a live search ----
function recState() {
  let on = false, saved = null; try { on = localStorage.getItem('dig-recorded-on') === '1'; saved = JSON.parse(localStorage.getItem('dig-recorded') || 'null'); } catch { /* none */ }
  $('rec-use').textContent = L('Recorded cards: ', 'Cartes enregistrées : ') + (on ? L('on', 'oui') : L('off', 'non')) + (saved ? ` (${saved.title}, ${saved.cards.length})` : '');
  $('rec-use').classList.toggle('on', on);
}
$('rec-save').textContent = L('Record this dig', 'Enregistrer ce dig');
$('rec-save').onclick = () => { let n = 0; try { n = $('app').contentWindow.saveRecordedDig(); } catch { n = 0; } $('rec-save').textContent = n ? L(`Recorded ${n} cards ✓`, `${n} cartes enregistrées ✓`) : L('Open a dig first', 'Ouvre un dig d’abord'); recState(); setTimeout(() => { $('rec-save').textContent = L('Record this dig', 'Enregistrer ce dig'); }, 2500); };
$('rec-use').onclick = () => { try { localStorage.setItem('dig-recorded-on', localStorage.getItem('dig-recorded-on') === '1' ? '0' : '1'); } catch { return; } recState(); };
recState();
// The presenter moves the text by hand: click the phrase or the → under it to go on, ← to go back.
let shown = 0, shownAt = -1;
const MORE_INKS = ['#a238ff', '#7aefec', '#ff5fa2'];
function paintMore() {
  if (shownAt !== index) { shownAt = index; shown = 0; }
  const lines = (typeof deck !== 'undefined' && deck && deck[index]?.more) || [], box = $('more');
  if (editing) { box.textContent = lines.join('\n'); box.hidden = false; return; }
  box.hidden = !lines.length;
  const partners = deck[index] && (deck[index].bubbles ?? /partner|partenaire/i.test(deck[index].name));
  if (partners && shown >= 1) showBubbles(); document.body.classList.toggle('bubbles', !!partners && shown >= 1);
  box.replaceChildren(...lines.map((line, i) => { const el = document.createElement('p'); el.textContent = line; el.style.color = (i === 0 && deck[index].accent) || MORE_INKS[i % MORE_INKS.length]; el.className = i < shown ? 'in' : ''; return el; }));
}
// Artist pictures floating around the partners slide, taken from the favourite artists shown in the phone.
function showBubbles() {
  const box = $('orbit'); if (box.children.length) return;
  let urls = []; try { urls = [...new Set([...$('app').contentDocument.querySelectorAll('img')].map(i => i.src).filter(s => /\/artist\//.test(s)))].slice(0, 9); } catch { urls = []; }
  const spots = [[6, 18, 150], [20, 40, 115], [86, 14, 135], [92, 46, 120], [35, 10, 95], [64, 8, 105], [50, 26, 125], [7, 64, 100], [94, 76, 95]]; // above and beside the text, never on it
  urls.forEach((src, i) => { const img = document.createElement('img'), [x, y, size] = spots[i]; img.src = src.replace(/\/\d+x\d+-/, '/500x500-'); img.alt = '';
    img.style.left = x + '%'; img.style.top = y + '%'; img.style.width = img.style.height = size + 'px'; img.style.animationDelay = (i * 90) + 'ms, ' + (-i * 0.7) + 's'; img.onerror = () => img.remove(); box.append(img); });
}
const stepBeat = by => {
  if (directing || editing) return;
  const lines = (deck[index]?.more || []).length;
  if (by > 0 && shown < lines) { shown += 1; paintMore(); return; }   // first the next coloured line, then the next slide
  if (by < 0 && shown > 0) { shown -= 1; paintMore(); return; }
  const to = index + by; if (to < 0 || to >= deck.length) return;
  document.body.classList.add('leaving'); setTimeout(() => { document.body.classList.remove('leaving'); go(to); }, 260); // the text leaves, then the next one arrives
};
$('beat-next').onclick = () => stepBeat(1); $('beat-prev').onclick = () => stepBeat(-1);
$('title').onclick = () => stepBeat(1);
// ---- edit the slide text on the page (saved in this browser), phone home, and presentation mode ----
let editing = false;
function setEditing(on) {
  editing = on; document.body.classList.toggle('editing', on);
  $('more').contentEditable = on ? 'plaintext-only' : 'false'; if (on && $('more').contentEditable !== 'plaintext-only') $('more').contentEditable = 'true';
  for (const id of ['title', 'when']) { $(id).contentEditable = on ? 'plaintext-only' : 'false'; if (on && $(id).contentEditable !== 'plaintext-only') $(id).contentEditable = 'true'; }
  $('edit-text').textContent = on ? L('Done editing', 'Terminer') : L('Edit text', 'Modifier le texte'); $('edit-text').classList.toggle('on', on);
  for (const id of ['edit-reset', 'slide-add', 'slide-del', 'slide-solo', 'slides-reset']) $(id).hidden = !on;
  $('swatches').hidden = !on; render(); if (on) $('title').focus();
}
// ---- the presenter's own deck: slides can be reworded, added and deleted. Saved in this browser, per language. ----
const ORIG = { beats: BEATS.map(b => ({ ...b })), fr: BEATS_FR.map(b => [...b]), direct: DIRECT.map(d => d) };
const deckKey = () => 'pitch-deck3-' + LANG;
// The agreed story of the pitch. `more` lines appear one by one, in colour, each time the presenter moves forward.
const DECK = {
  en: [
    { solo: true, src: 1, name: 'Culture', title: 'Music is art. Art has stories.', more: ['Dig tells you the story behind the song.'] },
    { src: 6, name: 'Daily Dig', title: 'Every day, one story from your music.' },
    { src: 0, name: 'Dig', title: 'Dig into the song you’re playing.' },
    { src: 2, name: 'Stories', title: 'Swipe through its stories.' },
    { src: null, name: 'Sources', title: 'Every story shows its source.' },
    { src: 3, name: 'Dig deeper', title: 'Dig deeper. Talk to your guide.' },
    { src: null, name: 'Your trail', title: 'See the trail of your dig.' },
    { src: 5, name: 'Share', title: 'Share it with a friend.' },
    { src: 4, name: 'Your guide', title: 'A guide shaped by your Flow and your taste.' },
    { solo: true, src: null, name: 'Purpose', title: 'Music carries what a society lives through.', more: ['Dig links the song to its moment.'] },
    { solo: true, src: null, name: 'For partners', title: 'Dig is open to the music world.', more: ['Artists and labels add their own stories.', 'Music media bring verified coverage.'] },
    { solo: true, src: 10, name: 'Questions', title: 'Your turn to dig.', more: ['Any questions?'] },
  ],
  fr: [
    { solo: true, src: 1, name: 'Culture', title: 'La musique est un art. L’art a des histoires.', more: ['Dig te raconte l’histoire derrière le titre.'] },
    { src: 6, name: 'Daily Dig', title: 'Chaque jour, une histoire de ta musique.' },
    { src: 0, name: 'Dig', title: 'Creuse le titre que tu écoutes.' },
    { src: 2, name: 'Histoires', title: 'Fais défiler ses histoires.' },
    { src: null, name: 'Sources', title: 'Chaque histoire montre sa source.' },
    { src: 3, name: 'Plus loin', title: 'Va plus loin. Parle à ton guide.' },
    { src: null, name: 'Ton parcours', title: 'Retrouve le parcours de ton dig.' },
    { src: 5, name: 'Partage', title: 'Partage-le avec un ami.' },
    { src: 4, name: 'Ton guide', title: 'Un guide façonné par ton Flow et tes goûts.' },
    { solo: true, src: null, name: 'Le sens', title: 'La musique porte ce qu’une société traverse.', more: ['Dig relie le titre à son époque.'] },
    { solo: true, src: null, name: 'Partenaires', title: 'Dig est ouvert au monde de la musique.', more: ['Artistes et labels ajoutent leurs histoires.', 'Les médias musicaux apportent des sources vérifiées.'] },
    { solo: true, src: 10, name: 'Questions', title: 'À vous de creuser.', more: ['Des questions ?'] },
  ],
};
let deck = null; try { deck = JSON.parse(localStorage.getItem(deckKey()) || 'null'); } catch { deck = null; }
if (!Array.isArray(deck) || !deck.length) deck = DECK[LANG === 'fr' ? 'fr' : 'en'].map(d => ({ ...d, more: [...(d.more || [])] }));
edits = {};
if (!deck.some(d => 'solo' in d)) deck[0].solo = true;
 // a deck saved before text-only slides existed: the first slide is the announcement
function saveDeck() { try { localStorage.setItem(deckKey(), JSON.stringify(deck)); } catch { /* not saved */ } }
function applyDeck() { // the page reads BEATS, BEATS_FR and DIRECT by position: rebuild them in the deck's order
  const blank = { at: '', say: '', act: '', note: '', demo: false };
  BEATS.splice(0, BEATS.length, ...deck.map(d => ({ ...(ORIG.beats[d.src] || blank), name: d.name, title: d.title })));
  BEATS_FR.splice(0, BEATS_FR.length, ...deck.map(d => [d.name, d.title, (ORIG.fr[d.src] || [])[2] || '']));
  DIRECT.splice(0, DIRECT.length, ...deck.map(d => ORIG.direct[d.src] || { scene: 'text', steps: [] }));
  $('list').replaceChildren(...BEATS.map((beat, i) => { const li = document.createElement('li'), b = document.createElement('button'); b.textContent = beat.name; b.onclick = () => go(i); li.append(b); return li; }));
  index = Math.max(0, Math.min(deck.length - 1, index)); render();
}
// Colours: each slide has a text colour, and words written between *stars* take an accent colour.
const INKS = [['White', '#ffffff'], ['Deezer purple', '#a238ff'], ['Lilac', '#c79bff'], ['Pink', '#ff5fa2'], ['Yellow', '#ffed7a'], ['Turquoise', '#7aefec']];
function paintTitle() {
  const d = deck[index] || {}, title = $('title'), text = title.textContent;
  title.style.color = d.color || '';
  if (editing) return;                                     // while editing, the marks stay visible
  if (!/[*_~^]/.test(text)) { wordsIn(title); return; }
  // *word* takes the slide's accent colour (purple by default), _word_ turquoise, ~word~ pink, ^word^ yellow
  const inks = { '*': d.accent || '#a238ff', '_': '#7aefec', '~': '#ff5fa2', '^': '#ffed7a' };
  title.replaceChildren(...text.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\^[^^\n]+\^)/).filter(Boolean).map(part => {
    const mark = part[0]; if (!(mark in inks) || part.length < 3 || part[part.length - 1] !== mark) return document.createTextNode(part);
    const s = document.createElement('span'); s.textContent = part.slice(1, -1); s.style.color = inks[mark]; return s; }));
  wordsIn(title);
}
// Each word comes in on its own: it rises, sharpens and settles, one after the other.
function wordsIn(box) {
  let n = 0; const out = [];
  for (const node of [...box.childNodes]) {
    const color = node.nodeType === 1 ? node.style.color : '';
    for (const piece of node.textContent.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) { out.push(document.createTextNode(piece)); continue; }
      const w = document.createElement('span'); w.className = 'w'; w.textContent = piece; if (color) w.style.color = color; w.style.animationDelay = (n++ * 70) + 'ms'; out.push(w);
    }
  }
  box.replaceChildren(...out);
}
function buildSwatches() {
  const box = $('swatches'); box.replaceChildren();
  for (const [kind, label] of [['color', L('Text', 'Texte')], ['accent', L('*Accent*', '*Accent*')]]) {
    const tag = document.createElement('span'); tag.textContent = label; box.append(tag);
    for (const [name, hex] of INKS) { const b = document.createElement('button'); b.type = 'button'; b.title = name; b.style.background = hex; b.onclick = () => { deck[index][kind] = hex; saveDeck(); paintTitle(); }; box.append(b); }
  }
}
function soloNow() { const on = !directing && !!deck[index]?.solo; document.body.classList.toggle('solo', on); $('slide-solo').textContent = L('Text only: ', 'Texte seul : ') + (deck[index]?.solo ? L('on', 'oui') : L('off', 'non')); }
function keepEdit() { const d = deck[index]; if (!d) return; d.title = $('title').textContent.trim(); d.name = $('when').textContent.trim(); BEATS[index].title = d.title; BEATS[index].name = d.name; BEATS_FR[index][0] = d.name; BEATS_FR[index][1] = d.title; saveDeck(); }
$('more').addEventListener('input', () => { deck[index].more = $('more').innerText.split('\n').map(s => s.trim()).filter(Boolean); saveDeck(); });
$('more').addEventListener('keydown', event => { if (editing) event.stopPropagation(); });
$('title').addEventListener('input', keepEdit); $('when').addEventListener('input', keepEdit);
for (const id of ['title', 'when']) $(id).addEventListener('keydown', event => { if (!editing) return; event.stopPropagation(); if (event.key === 'Enter' && event.shiftKey) return; /* Shift+Enter: a new line */ if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); setEditing(false); } });
$('edit-text').onclick = () => setEditing(!editing);
$('edit-reset').textContent = L('Reset this slide', 'Réinitialiser cette slide');
$('edit-reset').onclick = () => { const base = DECK[LANG === 'fr' ? 'fr' : 'en'][index]; if (!base) return; Object.assign(deck[index], { name: base.name, title: base.title, more: [...(base.more || [])] }); delete deck[index].color; delete deck[index].accent; saveDeck(); applyDeck(); };
$('slide-add').textContent = L('+ Add slide', '+ Ajouter une slide'); $('slide-del').textContent = L('Delete slide', 'Supprimer la slide'); $('slides-reset').textContent = L('Reset all slides', 'Tout réinitialiser');
$('slide-add').onclick = () => { deck.splice(index + 1, 0, { src: null, name: L('New', 'Nouveau'), title: L('Your text here', 'Ton texte ici') }); saveDeck(); index += 1; applyDeck(); if (editing) { $('title').focus(); document.getSelection()?.selectAllChildren($('title')); } };
buildSwatches();
$('slide-solo').onclick = () => { deck[index].solo = !deck[index].solo; saveDeck(); soloNow(); };
$('slide-del').onclick = () => { if (deck.length < 2) return; deck.splice(index, 1); saveDeck(); applyDeck(); };
$('slides-reset').onclick = () => { try { localStorage.removeItem(deckKey()); localStorage.removeItem('pitch-deck-' + LANG); localStorage.removeItem('pitch-edits'); } catch { /* nothing saved */ } location.reload(); };
$('phone-home').textContent = L('Phone: home', 'Téléphone : accueil');
$('phone-home').onclick = () => { try { const phone = $('app').contentWindow; phone.closeShare?.(); phone.stopVoice(); phone.stopMusic(); phone.show('home'); } catch { $('app').src = '/dig'; } };
function setPresent(on) { document.body.classList.toggle('present', on); $('present-exit').hidden = !on; if (on) { setEditing(false); toggleChecks(false); } }
$('present').textContent = L('Present', 'Présenter');
$('present').onclick = () => setPresent(true); $('present-exit').onclick = () => setPresent(false);
document.addEventListener('keydown', event => { if (event.target.closest?.('input, [contenteditable=true], [contenteditable=plaintext-only]')) return; if (event.key === 'p') setPresent(!document.body.classList.contains('present')); if (event.key === 'Escape' && document.body.classList.contains('present') && !directing) setPresent(false); });
applyDeck();
// A sound wave behind the text-only slides: bars that rise and fall like an equalizer, in Deezer purple.
{ const wave = $('wave'); for (let i = 0; i < 26; i++) { const bar = document.createElement('i'), mid = 1 - Math.abs(i - 12.5) / 13;
    bar.style.height = Math.round(18 + mid * 62 + Math.random() * 20) + '%'; bar.style.animationDuration = (0.9 + Math.random() * 1.5).toFixed(2) + 's'; bar.style.animationDelay = (-Math.random() * 2).toFixed(2) + 's'; wave.append(bar); } }
applyStage();
render(); showTime();
