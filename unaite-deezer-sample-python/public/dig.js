'use strict';
// DeezerDig: tap Dig on a song, the artist fills the screen, and a live guide tells the story behind the music.
// The guide (Gemini) and its voice (Gradium) are the team's services; the music is Deezer's player.
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const originalFetch = window.fetch.bind(window);
const first = v => Array.isArray(v) ? v[0] : v;
const wait = ms => new Promise(r => setTimeout(r, ms));
let session, view = '', busy = false, soundOn = true;
const PINNED = { title: 'Bande organisée', artist: 'Jul' }; // the song the demo opens on
const LANG = (() => { try { return localStorage.getItem('dig-lang') === 'fr' ? 'fr' : 'en'; } catch { return 'en'; } })(); // set from the pitch page
const FRIEND = location.hash.startsWith('#friend');   // the friend's phone on the pitch page
const EMBEDDED = window.parent !== window && !FRIEND; // the presenter's phone on the pitch page
const dig = { start: '', cards: [], at: 0, seed: null, guide: '' };

// What we ask of the guide for this experience (the team's guide reads this as listener notes).
const NOTES = start => `This is DeezerDig. The listener tapped "Dig" on: ${start}.
You are their source for hot culture gossip about music: the feud, the diss track, the chart battle, the stolen sample, the label fight, the night it all changed. Tell it like a friend with a juicy tidbit: punchy, a little cheeky. No history-lesson tone.
FORMAT, every turn: "HEADLINE: " + a tabloid-style headline of at most seven words (no quotes, no full stop) + " || " + at most two short sentences on ONE surprising fact + one short closing line, different every turn (a question, a tease, a dare, or none; never "Want to hear").
The gossip must be TRUE and publicly documented (interviews, releases, charts, credits). Never invent sessions, lawsuits, feuds, dates or quotes. If you know no documented story about this exact song, say so briefly and tell a famous documented story from its genre, scene or influences. No rumours about private life, health or relationships.
Start by putting ONE song by or closely connected to ${start} in "play".
On "Go deeper": same song, another juicy layer, no new song.
On "Another song": move to ONE connected song (sample, influence, rival, collaborator) and put it in "play".`;
// The server refuses notes over 1500 characters; keep this text under about 1350 to leave room for the song name.

let favourites = [];
function notesFor(start) { // adds the listener's favourite artists when the server's 1500-character limit allows
  const base = NOTES(String(start).slice(0, 100)), // long requests must not push the notes over the server's limit
    names = favourites.filter(n => !start.includes(n)).slice(0, 5).join(', ');
  const personal = names ? `\nPERSONAL: the listener's favourite artists include ${names}. When a real, documented link exists (collaboration, same scene, sample, influence), say it: "You have X in your favourites…". Never force a fake link.` : '';
  return (base + personal).length <= 1480 ? base + personal : base;
}
const WHY = { // what actually went wrong, in plain words
  llm_failed: 'The AI service has reached its usage limit and is not answering. Try again later.',
  voice_not_configured: 'The guide is not set up: the Gradium and Gemini keys are missing.',
  voice_busy: 'The guide is still answering. Try again in a moment.' };
function note(text) { $('msg').textContent = text || ''; if (text) setTimeout(() => { if ($('msg').textContent === text) $('msg').textContent = ''; }, 6000); }

// ---- server calls ----
async function post(path, payload = {}) {
  const response = await originalFetch(path, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(payload) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'request_failed');
  return data;
}
async function gql(query, variables = {}) {
  const result = await post('/api/pipe', { query, variables });
  if (result.errors?.length || !result.data) throw new Error('graphql_failed');
  return result.data;
}
// The SDK calls Pipe and the CDN directly; relay both through the local backend (same as the kit).
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === 'https://pipe.deezer.com/api') {
    const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
    const parsed = JSON.parse(body);
    return originalFetch('/api/pipe', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
      body: JSON.stringify({ query: parsed.query, variables: parsed.variables || {} }) });
  }
  if (url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
    return originalFetch('/api/media', { method: 'POST', credentials: 'same-origin',
      signal: init?.signal || (input instanceof Request ? input.signal : undefined),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
      body: JSON.stringify({ url, range: headers.get('Range') || '' }) });
  }
  return originalFetch(input, init);
};

// ---- views ----
function show(next) {
  view = next;
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== 'v-' + next;
  const inStory = next === 'story';
  if (next !== 'start' && asking) stopAsking();
  if (next !== 'guide') { clearTimeout(guideTimer); guideScrolled = false; guideFocus = null; }
  $('end').hidden = !(inStory || next === 'recap'); $('share-top').hidden = next !== 'recap'; if (next !== 'recap') closeShare(); $('sound').hidden = !inStory; $('now').hidden = !dig.cards.length || next === 'start' || next === 'guide';
  if (next === 'home') { stopVoice(); renderWelcome(); renderFunFact(); }
  $('trail').textContent = inStory && dig.cards.length ? `Your dig · stop ${dig.at + 1}` : '';
  if (next === 'guide') setPhoto('');
  $('app').classList.toggle('soft', next === 'start' || next === 'guide'); // photo becomes a soft glow behind glass
  if (next === 'start') { focusDoor.last = ''; setTimeout(focusDoor, 50); loadStories(); }
  $('v-' + next).querySelector('h1[tabindex]')?.focus({ preventScroll: true });
  note('');
}
document.addEventListener('click', event => { const t = event.target.closest('[data-view]'); if (t) show(t.dataset.view); });

// two stacked photos, cross-faded
let photoFront = 'photo-a';
function setPhoto(src) {
  const front = $(photoFront), back = $(photoFront === 'photo-a' ? 'photo-b' : 'photo-a');
  if (!src) { front.classList.remove('on'); back.classList.remove('on'); return; }
  if (front.getAttribute('src') === src) { front.classList.add('on'); return; }
  back.src = src; back.classList.add('on'); front.classList.remove('on');
  photoFront = back.id;
}
const photos = new Map();
async function artistPhoto(name) {
  if (!name) return '';
  if (photos.has(name)) return photos.get(name);
  let url = '';
  try {
    const data = await gql('query DigArtist($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { name picture { urls(pictureRequest: { width: 1000, height: 1000 }) } } } } } } }', { q: name });
    url = first(data.search?.results?.artists?.edges?.[0]?.node?.picture?.urls) || '';
  } catch { /* no photo: the cover is used instead */ }
  photos.set(name, url); return url;
}

// Several pictures for one artist, so every card looks different: the portrait, then artwork from their albums.
// In the product this is where artists would add their own behind-the-scenes photos.
const galleries = new Map();
async function artistGallery(name) {
  if (!name) return [];
  if (galleries.has(name)) return galleries.get(name);
  let list = [];
  try {
    const data = await gql('query DigGallery($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { picture { urls(pictureRequest: { width: 1000, height: 1000 }) } albums(first: 10) { edges { node { cover { urls(pictureRequest: { width: 1000, height: 1000 }) } } } } } } } } } }', { q: name });
    const node = data.search?.results?.artists?.edges?.[0]?.node;
    list = [first(node?.picture?.urls), ...(node?.albums?.edges || []).map(e => first(e.node?.cover?.urls))].filter(Boolean);
    list = [...new Set(list)];
  } catch { /* the single portrait is used instead */ }
  galleries.set(name, list); return list;
}

// ---- player: Deezer SDK for full tracks, the public 30-second preview as a fallback ----
let player = null, playerLoading = null, sdkLoading = null, playback = '';
const clip = new Audio(); clip.loop = true;
let isPlaying = false, nowPlaying = null;
const clock = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function setPlaying(on) { isPlaying = on; for (const id of ['pb-toggle', 'm-toggle', 'fp-toggle']) $(id).textContent = on ? '❚❚' : '▶'; }
function setProgress(position, duration) {
  const length = duration > 0 ? duration : 1;
  for (const id of ['pb-progress', 'fp-progress']) { $(id).max = length; $(id).value = position || 0; }
  $('fp-elapsed').textContent = clock(position); $('fp-left').textContent = '-' + clock(length - (position || 0));
  if (duration > 5 && position >= duration - 1.2 && (dig.queue || []).length && view === 'story' && !busy && performance.now() - queueAt > 5000) { queueAt = performance.now(); playNextQueued(); } // the next requested song
}
let queueAt = 0;
clip.addEventListener('timeupdate', () => { if (playback === 'preview') setProgress(clip.currentTime, clip.duration || 30); });
for (const name of ['playing', 'pause']) clip.addEventListener(name, () => { if (playback === 'preview') setPlaying(!clip.paused); });
const VOLUME = 0.6, DUCKED = 0.14, TALK_VOLUME = 0.3; // music: normal, under the guide's voice, and in talk mode between answers
function loadSdk() {
  if (!session.sdkAvailable || !session.appId) return Promise.reject(new Error('sdk_missing'));
  sdkLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = '/sdk-player.js';
    script.onload = resolve; script.onerror = () => { sdkLoading = null; reject(new Error('sdk_missing')); }; document.head.append(script);
  });
  return sdkLoading;
}
function ensurePlayer() { playerLoading ||= initPlayer().catch(error => { playerLoading = null; throw error; }); return playerLoading; }
async function initPlayer() {
  await loadSdk();
  const permissions = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
  if (permissions.permissions?.access?.hasLimitedPermissions !== false) throw new Error('playback_failed');
  const instance = new DeezerPlayer();
  instance.subscribeOnPlayerError(() => { if (nowPlaying) playPreview(nowPlaying); }); // the full track is refused: fall back to the preview
  instance.subscribeOnPlaybackStateChanged(s => { if (playback === 'sdk') setPlaying(s.playerState === 'Playing'); });
  instance.subscribeOnPlaybackProgress(({ position, duration }) => { if (playback === 'sdk') setProgress(position, duration); });
  await instance.init({
    app: { id: session.appId, name: 'DeezerDig', version: '0.2.0' }, debug: false,
    userProvider: async () => {
      const data = await gql('query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }');
      return { id: data.me.user.id, licenseToken: data.tokens.mediaServiceLicenseToken, liveToken: data.tokens.liveToken, authToken: data.tokens.recToken };
    },
    getToken: async () => (await post('/api/token')).access_token,
    trackMediaRequestProvider: async trackId => {
      const data = await gql('query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }', { trackId });
      const media = data.track?.media;
      if (!media?.token?.payload) throw new Error('playback_failed');
      return { externalUrl: '', gain: media.gain || undefined, mediaId: media.id, mediaVersion: media.version || '0',
        trackToken: { expirationDateSec: new Date(media.token.expiresAt).getTime(), value: media.token.payload } };
    },
    adsMediaProvider: { fetchAds: async () => { throw new Error('playback_failed'); } },
    adsMediaRenderer: { playAds: () => { instance.pause(); } },
    defaultAudioQuality: DeezerAudioQualities.MP3_128,
  });
  player = instance; return player;
}
let loud = 1; // the listener's own volume setting, changed by voice ("louder", "quieter")
// The music never jumps: it glides to its new level, down quickly when someone speaks, back up slowly afterwards.
let volNow = VOLUME, volTimer = 0;
function volume(level, ms = 600) {
  const target = soundOn ? Math.max(0, Math.min(1, level * loud)) : 0, from = volNow, t0 = performance.now();
  const apply = v => { volNow = v; try { if (player) player.setVolume(v); } catch { /* player not ready */ } clip.volume = v; };
  clearInterval(volTimer); if (ms <= 0 || Math.abs(target - from) < .01) { apply(target); return; }
  volTimer = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / ms), ease = k * k * (3 - 2 * k); apply(from + (target - from) * ease); if (k >= 1) clearInterval(volTimer); }, 40);
}
// Spoken commands, in English and French. Short phrases only, so a real question is never mistaken for one.
const COMMANDS = [
  [/^(next|continue|go on|keep going|suivant|suivante|continue|la suite|ensuite)$/, () => step(1), 'Next card'],
  [/^(back|go back|previous|previous card|retour|pr[ée]c[ée]dent|pr[ée]c[ée]dente|reviens)$/, () => step(-1), 'Previous card'],
  [/(another|next|new|different) (song|track|one|tune)|skip (this|it|the song)|^skip$|autre (titre|chanson|morceau)|(titre|chanson|morceau) suivante?|passe (à la suite|au suivant)/, () => $('other').click(), 'Another song'],
  [/previous (song|track)|last (song|track)|(titre|chanson|morceau) pr[ée]c[ée]dente?|(titre|chanson|morceau) d.avant/, () => { const list = songsSeen(), i = list.indexOf(nowPlaying); if (i > 0) playSong(list[i - 1]); else if (list[0]) playSong(list[0]); }, 'Previous song'],
  [/^(pause|pause (the music|it|the song)|stop the music|mets? (sur )?pause|coupe la musique)$/, () => { if (isPlaying) togglePlay(); }, 'Music paused'],
  // "play it", "play that song", "put that music on", "play the song you just mentioned": the song this card talks about
  [/^(?:can you |could you |please )?(?:play|put|put on|listen to|start|joue[rz]?|mets|lance)\s+(?:it|that|that one|this one|that song|that track|that music|the song|the track|the music|this music|ça|le|la|celui-là|celle-là|cette chanson|cette musique|ce morceau|le morceau|la chanson)(?:\s+on)?(?:\s+(?:you|that you|tu|que tu)\b.*)?(?:\s+for me)?$/, () => playMentioned(), 'Looking for it…'],
  [/^(?:play|put on|joue|mets|lance)\s+(?:the |a |la |le |une? )?(?:song|track|music|chanson|musique|morceau|titre)\s+(?:you|that you|tu|que tu|dont tu)\b.*$/, () => playMentioned(), 'Looking for it…'],
  // "play Bella by GIMS", "play a song from the album Subliminal", "put on something by SCH"
  [/^(?:can you |could you |i want (?:you )?to |je veux (?:que tu )?)?(?:play|put on|listen to|joue[rz]?|mets|lance)\s+(?:me\s+|moi\s+)?(?!$|this\b|it\b|the music\b|the song\b|ce titre\b|ça\b)(.+)$/, (m) => playRequest(m[1]), 'Looking for it…'],
  [/^(play|resume|play the music|play this( song)?|reprends|relance|remets la musique|joue( ce titre| ça)?)$/, () => { if (!isPlaying) togglePlay(); }, 'Music playing'],
  [/louder|volume up|turn (it|the music|the volume) up|(increase|raise) the volume|plus fort|monte (le son|le volume)|augmente/, () => { loud = Math.min(6, loud * 2); duck(false); }, 'Volume up'],
  [/quieter|softer|volume down|turn (it|the music|the volume) down|(lower|reduce|decrease) the volume|moins fort|baisse/, () => { loud = Math.max(.25, loud / 2); duck(false); }, 'Volume down'],
  [/^(share|share (it|this)|send (it|this) to (a|my) friend|partage|partager|envoie( ça)? à (un|mon) ami)$/, () => $('share-now').click(), 'Shared'],
  [/^(love it|i love (it|this)|like|j.adore|j.aime)$/, () => react('❤️'), '❤️'],
  [/^(stop|end|end the dig|that.s all|termine|arr[êe]te|c.est tout|fin)$/, () => finish(), 'Dig ended'],
];
// "Play …" by voice: find what was asked for on Deezer, play it, and carry the dig on from that song.
// Works out which song the card on screen is talking about: a title in quotation marks, else the person or band the
// card is about, else a song connected to the current one.
function playMentioned() {
  const card = dig.cards[dig.at]; if (!card) return;
  const current = card.song?.title || '';
  const quoted = [...String(card.text + ' ' + (card.spoken || '')).matchAll(/[“"«]\s*([^”"»]{2,60}?)\s*[”"»]/g)].map(m => m[1]).find(t => !same(t, current));
  if (quoted) return playRequest(`${quoted} ${card.about && !same(card.about, quoted) ? card.about : card.artist || ''}`);
  if (card.about && !same(card.about, card.artist) && card.lens !== 'The scene') return playRequest(card.about);
  if (!isPlaying && nowPlaying) { togglePlay(); return; }   // nothing else is named: make sure the current song is playing
  $('other').click();                                        // already playing: move to a connected song
}
async function playRequest(words) {
  if (busy || !dig.cards.length) return;
  const query = String(words || '').replace(/\b(a|one|some|the|any) (song|track|tune|titre|chanson|morceau)s?\b/g, ' ').replace(/\b(from|off|of|by|de|du|par)\s+(the\s+)?(album|artist|band|singer|l.album|l.artiste)\b/g, ' ')
    .replace(/\b(something|anything|quelque chose)\b/g, ' ').replace(/\b(from|by|de|par)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (query.length < 2) return;
  epoch += 1; const mine = epoch; waiting = false; dig.cards.length = dig.at + 1; setBusy(true, 'Looking for it…');
  try {
    const d = await gql(`query DigPlay($q: String!) { search(query: $q) { results { tracks(first: 6) { edges { node { ${TRACK_FIELDS} } } } } } }`, { q: query });
    const heard = new Set(songsSeen().map(s => s.id)), found = (d.search?.results?.tracks?.edges || []).map(e => e.node);
    const t = found.find(x => !heard.has(String(x.id))) || found[0]; if (!t) throw new Error('not_found'); // "two songs by SCH" gives two different songs
    const song = { id: String(t.id), title: t.title, artist: (t.contributors?.edges || []).map(e => e.node?.name).filter(Boolean)[0] || '', cover: first(t.album?.cover?.urls) || '' };
    song.photo = await artistPhoto(song.artist) || song.cover;
    if (mine !== epoch) return;
    dig.cards.push({ text: LANG === 'fr' ? `C’est parti : ${song.title}, par ${song.artist}.` : `Here it is: ${song.title}, by ${song.artist}.`, spoken: '', headline: song.title, title: song.title, artist: song.artist,
      photo: song.photo, reason: '', asked: '', song, end: false, lens: 'Next stop', tag: 'your pick', sources: [], credit: '', crop: 0 });
    setBusy(false); renderCard(dig.cards.length - 1); // the sourced cards about it follow by themselves
  } catch { if (mine !== epoch) return; setBusy(false); renderCard(dig.at); $('hear').textContent = LANG === 'fr' ? 'Je ne l’ai pas trouvé sur Deezer.' : 'I could not find that on Deezer.'; }
}
// ---- full voice control: any sentence is turned into a list of actions by the server, then carried out in order ----
let voiceGain = .8;
function setVolume(kind, value) {
  const v = String(value || '').toLowerCase(), pct = parseFloat(v);
  if (kind === 'voice') {
    voiceGain = v === 'mute' ? 0 : v === 'max' ? 2 : !isNaN(pct) ? Math.max(0, Math.min(2, pct / 50)) : v === 'down' ? Math.max(.2, voiceGain / 1.6) : Math.min(2, voiceGain * 1.6);
    if (analyser?._gain) analyser._gain.gain.value = voiceGain; return;
  }
  const base = talk ? TALK_VOLUME : VOLUME;
  loud = v === 'mute' ? 0 : v === 'max' ? 1 / base : !isNaN(pct) ? Math.max(0, Math.min(100, pct)) / 100 / base : v === 'down' ? Math.max(.1, loud / 2.2) : Math.min(1 / base, Math.max(loud, .5) * 2.2);
  duck(!!finishVoice);
}
function playNextQueued() { const next = (dig.queue || []).shift(); if (next) { playRequest(next); return true; } return false; }
async function understand(text) {
  const card = dig.cards[dig.at]; if (!card) return;
  $('hear').textContent = '…'; if (engine) engine.mute(true);
  let actions = [];
  try {
    const context = `Song playing: "${card.song?.title || ''}" by ${card.song?.artist || ''}. Card on screen: ${card.headline || ''}. ${card.text || ''} Songs in this session so far: ${songsSeen().map(s => `"${s.title}" by ${s.artist}`).slice(0, 6).join('; ')}.`.slice(0, 1400);
    actions = (await post('/api/dig/command', { text: String(text).slice(0, 400), context })).actions || [];
  } catch { actions = []; }
  if (engine) engine.mute(micMuted);
  if (!actions.length || actions.every(a => a.action === 'ask')) { tell(actions[0]?.query || text, text, 'Asking your guide…'); return; }
  stopVoice(); const done = []; let played = false;
  for (const a of actions) {
    if (a.action === 'play' && a.query) { if (played) (dig.queue ||= []).push(a.query); else { played = true; await playRequest(a.query); } done.push('▶ ' + a.query); }
    else if (a.action === 'queue' && a.query) { (dig.queue ||= []).push(a.query); done.push('then ' + a.query); }
    else if (a.action === 'next_song') { if (!playNextQueued()) $('other').click(); done.push('next song'); }
    else if (a.action === 'previous_song') { const list = songsSeen(), i = list.indexOf(nowPlaying); if (i > 0) playSong(list[i - 1]); done.push('previous song'); }
    else if (a.action === 'next_card') { step(1); done.push('next card'); }
    else if (a.action === 'previous_card') { step(-1); done.push('previous card'); }
    else if (a.action === 'pause') { if (isPlaying) togglePlay(); done.push('paused'); }
    else if (a.action === 'resume') { if (!isPlaying) togglePlay(); done.push('playing'); }
    else if (a.action === 'music_volume') { setVolume('music', a.value); done.push('music ' + (a.value || 'up')); }
    else if (a.action === 'voice_volume') { setVolume('voice', a.value); done.push('voice ' + (a.value || 'up')); }
    else if (a.action === 'mute_mic') { setMicMuted(true); done.push('mic muted'); }
    else if (a.action === 'repeat') { speak(card.spoken || card.text); done.push('again'); }
    else if (a.action === 'react') { react(a.value || '❤️'); done.push(a.value || '❤️'); }
    else if (a.action === 'share') { finish(); setTimeout(openShareSheet, 900); done.push('share'); }
    else if (a.action === 'end') { finish(); done.push('ended'); }
    else if (a.action === 'ask' && a.query) { setTimeout(() => tell(a.query, a.query, 'Asking your guide…'), played ? 2500 : 0); }
  }
  if (done.length && view === 'story') $('hear').textContent = '✓ ' + done.join(' · ');
}
function command(text) {
  const said = String(text || '').toLowerCase().replace(/[.,!?¿¡]/g, '').replace(/\b(please|hey|ok|okay|stp|now|maintenant)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!said || said.split(/\s+/).length > 14) return false;
  for (const [pattern, run, label] of COMMANDS) { const m = said.match(pattern); if (!m) continue; stopVoice(); run(m); $('hear').textContent = '✓ ' + label; if (engine) engine.mute(micMuted); return true; }
  return false;
}
function duck(on) { volume(on ? DUCKED : talk ? TALK_VOLUME : VOLUME, on ? 450 : 1600); } // under the voice quickly, back to the front slowly
function stopMusic() { if (player && playback === 'sdk') player.pause(); clip.pause(); }
// The 30-second preview of a song: used when the full track cannot be played (no player, or Deezer refuses the stream).
async function playPreview(song) {
  if (playback === 'preview' && nowPlaying === song && !clip.paused) return true;
  try { if (player && playback === 'sdk') player.pause(); } catch { /* not playing */ }
  if (!song.preview && song.id) { try { const r = await originalFetch('/api/preview/' + encodeURIComponent(song.id), { credentials: 'same-origin' }); const d = await r.json(); if (r.ok) song.preview = d.preview; } catch { /* no preview */ } }
  if (!song.preview || nowPlaying !== song) { if (!song.preview) note('No audio for this song, but the story goes on.'); return false; }
  clip.src = song.preview; playback = 'preview'; duck(!!finishVoice);
  try { await clip.play(); setPlaying(true); return true; } catch { note('Tap the screen once to start the sound.'); return false; }
}
async function playSong(song) {
  stopMusic(); playback = ''; nowPlaying = song;
  setTimeout(() => { if (nowPlaying === song) prepareDig(song); }, 400);
  $('pb-title').textContent = song.title; $('pb-artist').textContent = song.artist; if (song.cover) $('pb-cover').src = song.cover;
  for (const id of ['m-title', 'fp-title', 'fp-head-title']) $(id).textContent = song.title;
  for (const id of ['m-artist', 'fp-artist']) $(id).textContent = song.artist;
  if (song.cover) { $('fp-cover').src = song.cover; $('fp-bg').src = song.cover; }
  $('m-mini').hidden = false;
  $('pb-toggle').disabled = false; $('pb-dig').disabled = false;
  for (const row of document.querySelectorAll('.h-track')) row.classList.toggle('on', row.dataset.id === song.id);
  try {
    if (!song.id) throw new Error('no_id');
    if (FRIEND) throw new Error('preview_only'); // one Deezer account plays one full stream: the friend's phone uses the 30-second preview
    const p = await ensurePlayer();
    p.queueList.setQueue([Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, String(song.id)), new StreamContext(String(song.id), PlayableType.TRACK.name), ListenType.MOD)]);
    playback = 'sdk'; duck(!!finishVoice); await p.play();
    // Deezer sometimes accepts the request and then plays nothing (another device is using the account, or the track
    // is not available). If the song has not started after a few seconds, its preview is played instead.
    setTimeout(() => { if (nowPlaying === song && playback === 'sdk' && !isPlaying) playPreview(song); }, 4500);
  } catch { await playPreview(song); }
  if (song.id && !song.bpm) gql('query DigBpm($id: String!) { track(trackId: $id) { bpm } }', { id: String(song.id) }).then(d => { song.bpm = Number(d.track?.bpm) || 0; }).catch(() => {});
}

// ---- the guide's voice (Gradium, through the local server, so the equalizer can follow it) ----
let actx = null, analyser = null, levels = null, voiceSource = null, voiceRun = 0, finishVoice = null;
function audioReady() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.72;
    levels = new Uint8Array(analyser.frequencyBinCount);
    const gain = actx.createGain(); gain.gain.value = voiceGain; analyser.connect(gain); gain.connect(actx.destination); analyser._gain = gain;
  }
  if (actx.state === 'suspended') actx.resume();
}
let yieldTimer = 0;
function yieldVoice() { // the listener seems to be speaking: step back straight away
  if (!analyser?._gain || yieldTimer) return;
  analyser._gain.gain.setTargetAtTime(voiceGain * .12, actx.currentTime, .05); $('hear').textContent = '…';
  yieldTimer = setTimeout(restoreVoice, 1800); // no words followed: carry on
}
function restoreVoice() { clearTimeout(yieldTimer); yieldTimer = 0; if (analyser?._gain) analyser._gain.gain.setTargetAtTime(voiceGain, actx.currentTime, .12); }
function voiceTest(words) { if (engine) engine.onPartial(words); return !!engine; } // for checking the voice path without a microphone: words arrive, then stop
function voiceState() { // for checking the sound: is the audio engine running, and is anything audible right now?
  let level = 0; if (analyser) { const data = new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(data); level = Math.max(...data); }
  return { audio: actx ? actx.state : 'none', speaking: !!finishVoice, level, mic: micOn, engineMode: engine ? engine.mode : 'none', talk };
}
function stopVoice() { restoreVoice();
  voiceRun += 1; finishVoice = null; if (engine) engine.stopSpeaking();
  try { voiceSource?.stop(); } catch { /* already stopped */ }
  voiceSource = null; duck(false);
}
// The team's voice engine (Gradium): microphone with turn-taking, streamed speech, and interruption.
let engine = null, micOn = false;
async function enginePost(path, body, options) {
  const response = await originalFetch(path, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(body || {}) });
  if (!response.ok) throw new Error('voice_failed');
  return options?.raw ? response : response.json();
}
// One spoken sentence, however it was detected (the engine's own end-of-turn, or our timer when music keeps it waiting).
let saidTimer = 0, lastSaid = '', lastSaidAt = 0, latest = '', holding = false;
// The last few words of what was heard, if they are a known command ("…blah blah next song" -> "next song").
function orderIn(text) {
  const words = String(text || '').toLowerCase().replace(/[.,!?¿¡]/g, '').split(/\s+/).filter(Boolean);
  for (let size = Math.min(8, words.length); size >= 1; size--) { const tail = words.slice(-size).join(' '); if (COMMANDS.some(([pattern]) => pattern.test(tail))) return tail; }
  return '';
}
function heard(text) {
  const said = String(text || '').trim(); if (!said) return;
  if (said === lastSaid && performance.now() - lastSaidAt < 2500) return; // the same sentence reported twice
  lastSaid = said; lastSaidAt = performance.now();
  $('hear').textContent = ''; duck(false);
  if (!command(said)) understand(said); // quick phrases first, then the full interpreter
}
async function micStart() {
  if (micOn) return true;
  if (!window.VoiceEngine || !navigator.mediaDevices) { $('hear').textContent = 'Voice is not available here. Type your question.'; return false; }
  audioReady();
  const fresh = new VoiceEngine({ post: enginePost,
    onPartial: text => { // words are arriving: quieten the music, and act as soon as they stop
      latest = text; $('hear').textContent = '“' + text.split(' ').slice(-12).join(' ') + '”'; volume(0.03 / (loud || 1), 200);
      clearTimeout(saidTimer);
      if (holding) return;                                   // push-to-talk: nothing happens until the button is released
      const order = orderIn(text);                           // in a noisy room the sentence never "ends": catch a command at its tail
      saidTimer = setTimeout(() => { if (engine && micOn && engine.mode === 'listening') { engine.clearWords(); heard(order || text); } }, order ? 650 : 1500);
    },
    onUtterance: text => { if (holding) return; clearTimeout(saidTimer); heard(orderIn(text) || text); },
    onError: () => { note('The microphone connection dropped. You can still type.'); micStop(); } });
  fresh.ctx = actx; fresh.output = analyser; // share our audio graph, so the equalizer follows the voice
  // Recognised words arrive about a second after you start talking. The voice-activity signal arrives much sooner:
  // when it says "someone is speaking" while the guide talks, the guide's voice drops at once. If words then confirm
  // it, the guide stops; if not (a cough, a noise), the voice comes back.
  const sttIn = fresh.handleStt.bind(fresh); let speechSteps = 0;
  fresh.handleStt = message => {
    if ((message.type === 'step' || message.type === 'vad') && Array.isArray(message.vad) && message.vad.length && fresh.mode === 'bargein' && finishVoice) {
      speechSteps = message.vad[0].inactivity_prob < 0.25 ? speechSteps + 1 : 0;
      if (speechSteps >= 3) yieldVoice();
    } else if (message.type === 'text') speechSteps = 0;
    sttIn(message);
  };
  $('hear').textContent = 'Starting the microphone…';
  try { await fresh.start(LANG); engine = fresh; micOn = true; $('hear').textContent = 'Listening… just talk.'; return true; }
  catch (error) { $('hear').textContent = micWhy(error); return false; }
}
function micStop() { clearTimeout(saidTimer); // like engine.stop(), but keeps our shared audio context open
  const e = engine; engine = null; micOn = false; if (!e) return;
  e.running = false; e.clearWords(); e.stopSpeaking();
  try { if (e.stt) e.stt.close(); } catch { /* closed */ }
  if (e.stream) e.stream.getTracks().forEach(track => track.stop());
  e.sttReady = false; $('hear').textContent = '';
}
let hostMuted = false; try { hostMuted = localStorage.getItem('dig-host-muted') === '1'; } catch { /* voice on */ }
function setHostMuted(on) {
  hostMuted = on; try { localStorage.setItem('dig-host-muted', on ? '1' : '0'); } catch { /* not kept */ }
  $('host-mute').classList.toggle('on', on); $('host-mute').setAttribute('aria-label', on ? 'Turn the guide’s voice on' : 'Turn the guide’s voice off');
  if (on) { stopVoice(); if (engine && !micMuted) engine.mute(false); }
  if (talk) $('hear').textContent = on ? 'Guide’s voice off. Read the answers, and keep talking.' : 'Guide’s voice on.';
}
async function speak(text, voiceId) {
  if (hostMuted && !voiceId) { stopVoice(); if (engine && micOn && !holding) engine.mute(micMuted); return; } // silent session: the answer is on screen
  stopVoice();
  if (!soundOn || !text) return;
  const run = voiceRun; audioReady();
  if (engine && micOn && !voiceId) { // streamed voice; the listener can interrupt just by talking
    finishVoice = () => {}; duck(true);
    engine.voiceId = voiceFor(guideKey); const ready = engine.openSpeech();
    engine.bargeIn(text, () => { if (engine) engine.stopSpeaking(); restoreVoice(); finishVoice = null; duck(false); $('hear').textContent = 'Go on…'; });
    $('hear').textContent = 'Your guide is speaking. Just talk to interrupt.';
    try { engine.voiceId = voiceFor(guideKey); await engine.speak(withPauses(text), ready); } catch { /* the text is on screen */ }
    if (run !== voiceRun) return;
    finishVoice = null; duck(false);
    if (engine) { if (engine.mode === 'bargein') engine.mute(micMuted); if (!engine.words.length) $('hear').textContent = 'Listening… just talk.'; }
    return;
  }
  try {
    const reply = await originalFetch('/api/voice/speak', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify({ text: withPauses(text), voiceId: voiceId || voiceFor(guideKey) }) });
    if (!reply.ok) throw new Error('voice_failed');
    const buffer = await actx.decodeAudioData(await reply.arrayBuffer());
    if (run !== voiceRun) return;
    await new Promise(resolve => {
      const source = actx.createBufferSource(); source.buffer = buffer; source.connect(analyser);
      finishVoice = resolve; source.onended = resolve; voiceSource = source; duck(true); source.start();
    });
  } catch { /* the text is on screen even when the voice fails */ }
  if (run === voiceRun) { finishVoice = null; duck(false); }
}
// The header button starts the live voice session: the guide speaks each card, listens, and can be interrupted.
$('sound').onclick = () => { if (view === 'story' && dig.cards.length && !busy) setTalk(!talk); };

// ---- the equalizer: Deezer-style ovals that beat with the tempo and move with the guide's voice ----
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function drawEq(now) {
  const canvas = $('eq'), w = canvas.clientWidth, h = canvas.clientHeight;
  if (w && h) {
    const t = still ? 1 : now / 1000, dpr = Math.min(window.devicePixelRatio || 1, 2), ctx = canvas.getContext('2d');
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#fff';
    const bar = 6, gap = 2.5, count = Math.floor(w / (bar + gap)), speaking = !!finishVoice && analyser, music = playback && soundOn && !busy;
    if (speaking) analyser.getByteFrequencyData(levels);
    const bpm = nowPlaying?.bpm || 0, beat = music && bpm ? 1 + 0.4 * Math.max(0, Math.sin(Math.PI * 2 * t * bpm / 60)) ** 3 : 1;
    for (let i = 0; i < count; i += 1) {
      const u = (i + 0.5) / count, shape = 0.2 + 0.8 * Math.sin(Math.PI * u);
      let height = music ? h * shape * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 4.2 + i * 0.62))) * beat : bar;
      if (busy) height = h * 0.25 * (1 + Math.sin(t * 6 - i * 0.5));
      if (speaking) height = h * (0.12 + 0.88 * levels[2 + Math.floor(Math.abs(u - 0.5) * 2 * 40)] / 255);
      height = Math.max(bar, Math.min(h, height));
      ctx.beginPath(); ctx.ellipse(i * (bar + gap) + bar / 2, h / 2, bar / 2, height / 2, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (!still) requestAnimationFrame(drawEq);
}

// When the guide names a song the team's lookup could not match, look for it in the catalogue ourselves.
// If the song does not seem to exist, play the artist's top track instead and say so on the card.
const TRACK_FIELDS = 'id title album { cover { urls(pictureRequest: { width: 500, height: 500 }) } } contributors(roles: [MAIN]) { edges { node { ... on Artist { name } } } }';
const same = (a, b) => { const n = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, ''); return n(a) && (n(a).includes(n(b)) || n(b).includes(n(a))); };
async function findOnDeezer(song) {
  try {
    const data = await gql(`query DigFind($q: String!) { search(query: $q) { results { tracks(first: 5) { edges { node { ${TRACK_FIELDS} } } } } } }`, { q: `${song.title} ${song.artist}` });
    const hit = (data.search?.results?.tracks?.edges || []).map(e => e.node)
      .find(t => same(t.title, song.title) && (t.contributors?.edges || []).some(e => same(e.node?.name, song.artist)));
    if (hit) { song.id = String(hit.id); song.cover = first(hit.album?.cover?.urls) || ''; return; }
    const top = await gql(`query DigTop($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { name topTracks(first: 1) { edges { node { ${TRACK_FIELDS} } } } } } } } } }`, { q: song.artist });
    const track = top.search?.results?.artists?.edges?.[0]?.node?.topTracks?.edges?.[0]?.node;
    if (track) {
      song.reason = `Deezer has no match for “${song.title}”, so this is ${song.artist}’s top track.`;
      song.id = String(track.id); song.title = track.title; song.cover = first(track.album?.cover?.urls) || '';
    }
  } catch { /* the story still shows without sound */ }
}

// ---- the dig ----
// Two layers. The reel: silent cards over the artist's photo, swiped like short video, while the song plays.
// Talking: a separate mode where the guide speaks and answers. Cards are fetched ahead so swiping is instant.
let talk = false, shared = false, sharedCount = 0, epoch = 0, chain = Promise.resolve(), aheadPending = false, waiting = false, seen = 0;
const AHEAD = 4, MAX_CARDS = 20; // write the next batch while at least four cards are still unread
const firstSentence = text => String(text || '').split(/(?<=[.!?])\s+/)[0];
function guideCall(path, payload) { const run = chain.then(() => post(path, payload)); chain = run.catch(() => {}); return run; } // one call at a time
function setBusy(on, label) { busy = on; $('v-story').classList.toggle('busy', on); $('other').disabled = on; if (on && label) $('kicker').textContent = label; }
async function makeCard(turn, asked) {
  const plain = text => { const box = document.createElement('textarea'); box.innerHTML = String(text || ''); return box.value; }; // "&eacute;" -> "é"
  const pick = (turn.play || [])[0], last = dig.cards[dig.cards.length - 1]?.song || dig.seed;
  if (pick) { pick.title = plain(pick.title); pick.artist = plain(pick.artist); pick.reason = plain(pick.reason); }
  turn.reply = plain(turn.reply);
  let song = last;
  if (pick && !(last && same(pick.title, last.title) && same(pick.artist, last.artist))) { // the guide moves to another song
    const d = pick.deezer || {};
    song = { id: d.id ? String(d.id) : '', title: pick.title, artist: pick.artist, cover: d.cover || '', preview: d.preview || '', reason: pick.reason || '' };
    if (!song.id) await findOnDeezer(song);
    song.photo = await artistPhoto(song.artist) || song.cover;
  }
  let body = String(turn.reply || '').trim(), headline = '';
  // "HEADLINE: seven words || the story". The guide sometimes drops the label or the separator.
  const labelled = /^\**\s*headline\s*:\**\s*/i.test(body), rest = body.replace(/^\**\s*headline\s*:\**\s*/i, '');
  const cut = rest.search(/\s*\|\|\s*/), line = rest.search(/\n+/);
  if (cut > 0) { headline = rest.slice(0, cut); body = rest.slice(cut).replace(/^[\s|]+/, ''); }
  else if (labelled && line > 0) { headline = rest.slice(0, line); body = rest.slice(line).trim(); }
  else if (labelled) { const words = rest.split(/\s+/); headline = words.slice(0, 7).join(' '); body = words.slice(7).join(' '); }
  headline = headline.replace(/^["“*\s]+|["”*.\s]+$/g, '');
  if (headline && headline === headline.toUpperCase()) headline = headline.toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) // not shouting
    .replace(/\b(Diy|Dj|Djs|Uk|Usa|Nyc|Mtv|Pnl|Ntm|Gims)\b/g, w => w.toUpperCase());
  if (!body) { body = headline; headline = ''; }
  let photo = song?.photo || '';
  if (song) { // a different picture on each card about the same artist
    const gallery = await artistGallery(song.artist), used = dig.cards.filter(c => c.artist === song.artist).map(c => c.photo);
    photo = gallery.find(url => !used.includes(url) && (used.length || url !== song.cover)) || gallery[used.length % (gallery.length || 1)] || photo;
  }
  // On a silent card, "Want to hear more about…?" on every card gets tiring, and the swipe already means "more".
  // So the card shows the story only. The closing question stays in `spoken`, for talk mode, where it hands the turn back.
  const spoken = body, sentences = body.split(/(?<=[.!?])\s+/);
  if (sentences.length > 1 && /\?$/.test(sentences[sentences.length - 1])) body = sentences.slice(0, -1).join(' ');
  return { text: body, spoken, headline, title: song ? song.title : dig.start, artist: song?.artist || '', photo,
    reason: song !== last ? (song?.reason || '') : '', asked: asked || '', song, end: !!turn.end };
}
function renderPeek() { // what waits on the next card: its headline, under a moving arrow
  const next = dig.cards[dig.at + 1], peek = $('swipe');
  peek.replaceChildren(el('i', '', '︿'), el('small', '', next ? 'Next' : 'Swipe up'), el('b', '', next ? (next.headline || next.title) : 'More of the story'));
  peek.classList.toggle('ready', !!next);
}
// ---- reactions: tap an emoji on a card, as on social apps. It travels with the dig when it is shared. ----
function burst(emoji, host) {
  const layer = el('div', 'burst');
  for (let i = 0; i < 18; i++) {
    const drop = el('span', '', emoji);
    drop.style.left = (4 + Math.random() * 90) + '%'; drop.style.fontSize = (22 + Math.random() * 36) + 'px';
    drop.style.animationDelay = (Math.random() * .7) + 's'; drop.style.animationDuration = (1.5 + Math.random() * 1.3) + 's';
    layer.append(drop);
  }
  host.append(layer); setTimeout(() => layer.remove(), 3600);
}
// One button, as on the big social apps: tap for a heart, press and hold to fan out more reactions,
// or double-tap the card itself for a heart.
const REACTIONS = ['❤️', '🔥', '😮', '😂', '👏'];
function renderReactions() {
  const mine = dig.cards[dig.at]?.reaction || '';
  $('react-btn').textContent = mine || '♡'; $('react-btn').classList.toggle('on', !!mine);
  for (const b of $('react-pop').children) b.classList.toggle('on', b.dataset.r === mine);
}
function react(emoji) {
  const card = dig.cards[dig.at]; if (!card || shared || busy) return;
  card.reaction = card.reaction === emoji ? '' : emoji; renderReactions(); openReactions(false);
  if (card.reaction) burst(card.reaction, $('v-story'));
}
function openReactions(open) { $('react').classList.toggle('open', open); }
$('react-pop').replaceChildren(...REACTIONS.map((emoji, i) => { const b = el('button', '', emoji); b.dataset.r = emoji; b.style.transitionDelay = (i * 35) + 'ms'; b.onclick = () => react(emoji); return b; }));
let holdTimer = 0, held = false;
$('react-btn').addEventListener('pointerdown', () => { held = false; holdTimer = setTimeout(() => { held = true; openReactions(true); }, 380); });
for (const type of ['pointerup', 'pointerleave', 'pointercancel']) $('react-btn').addEventListener(type, () => clearTimeout(holdTimer));
$('react-btn').onclick = () => { if (held) { held = false; return; } if ($('react').classList.contains('open')) { openReactions(false); return; } react(dig.cards[dig.at]?.reaction || '❤️'); };
$('react-btn').oncontextmenu = event => event.preventDefault();
document.addEventListener('pointerdown', event => { if (!event.target.closest('#react')) openReactions(false); });
$('v-story').addEventListener('dblclick', event => { // double-tap the card: a heart
  if (event.target.closest('button, input, a')) return;
  const card = dig.cards[dig.at]; if (!card || shared || busy) return;
  card.reaction = '❤️'; renderReactions(); burst('❤️', $('v-story'));
});
function renderDots() {
  const count = shared ? sharedCount : dig.cards.length;
  $('dots').replaceChildren(...Array.from({ length: count }, (_, i) => { // each mark has a faint one-word label for its card
    const mark = el('i', (i <= dig.at ? 'on' : '') + (i === dig.at ? ' here' : Math.abs(i - dig.at) === 1 ? ' near' : '')), card = dig.cards[i];
    const word = shared ? '' : (card?.tag || (card?.asked ? 'you asked' : (card?.lens || '').replace(/^The /, '')));
    if (word) mark.append(el('u', '', word)); return mark; }));
  // the active mark is long and stays centred; marks far from it are short and carry no label
  const row = $('dots'), here = row.querySelector('.here');
  if (here) row.scrollLeft = here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2;
}
function renderCard(index, back) {
  dig.at = index; if (!shared) seen = Math.max(seen, index);
  const card = dig.cards[index];
  $('kicker').textContent = card.asked ? `You asked · ${card.asked}` : card.headline ? [card.lens || 'The song', card.artist].filter(Boolean).join(' · ') : (card.artist || 'Your guide');
  $('kicker').classList.toggle('asked', !!card.asked); if (card.asked) $('kicker').textContent = '“' + card.asked + '”'; // the listener's own words, as a quiet quote
  $('title').textContent = card.headline || card.title; $('title').classList.toggle('news', !!card.headline); $('text').textContent = shared ? firstSentence(card.text) : card.text; $('reason').textContent = card.reason || '';
  const copy = $('copy'); copy.classList.remove('in', 'back'); void copy.offsetWidth; copy.classList.add('in'); if (back) copy.classList.add('back');
  $('credit').textContent = card.credit ? '📷 ' + card.credit : ''; $('app').dataset.crop = String(card.crop || 0);
  const from = (card.sources || [])[0], link = $('source');
  link.hidden = !from; if (from) { link.textContent = 'Source · ' + (from.title || 'web'); link.href = from.url; }
  renderDots(); renderReactions();
  $('trail').textContent = shared ? `A dig from a friend · ${index + 1} of ${sharedCount}` : `Your dig · stop ${index + 1}`;
  renderPeek();
  if (card.photo) setPhoto(card.photo);
  if (card.song) { $('now').textContent = `♪ ${card.song.title} · ${card.song.artist}`; $('now').hidden = false; if (card.song !== nowPlaying) playSong(card.song); }
  if (shared) return;
  saveMemory();
  if (talk) speak(card.spoken || card.text); else stopVoice();
  ensureAhead();
}
let aheadFails = 0;
const BATCH = 'Go deeper on this: give me the next THREE layers of the story, each a different angle. Write each one in the usual format (HEADLINE: … || …), and put a line with only ### between them. Same song, no new song.';
// A dig starts with a song and widens into its world. Each card looks through one lens, and the app chooses
// the lens, so the story moves from the artist to the scene, the era, the sound, the look and what it changed.
const LENSES = [
  ['The scene', 'the city and the scene it comes from: the places, the crews, the rivals'],
  ['The era', 'the period: what was changing in music and in society at that time'],
  ['The sound', 'the sound: the production idea, the instrument or the sample, and where that idea came from'],
  ['The look', 'the look: the fashion, artwork, video or dance tied to this music'],
  ['The ripple', 'the ripple: who it influenced and what it changed afterwards'],
  ['In their words', 'what the artist has said publicly about it (paraphrase, never invent a quote)'],
];
const pictures = new Map();
async function pictureFor(name, place) { // `place`: the card is about a scene, so the name is a city or a venue
  if (!name || /^(france|europe|the world|le monde)$/i.test(name.trim())) return null; // too broad to picture
  if (pictures.has(name + (place ? '|p' : ''))) return pictures.get(name + (place ? '|p' : ''));
  const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  let found = null;
  try { // an artist: Deezer's own portrait is sharp and well framed. Only when the name is exactly that artist's.
    const data = await gql('query DigFace($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { name picture { urls(pictureRequest: { width: 1000, height: 1000 }) } } } } } } }', { q: name });
    const node = data.search?.results?.artists?.edges?.[0]?.node;
    if (node && plain(node.name) === plain(name) && plain(name).length > 3 && first(node.picture?.urls)) found = { url: first(node.picture.urls), credit: '' };
  } catch { /* try Wikipedia */ }
  // Wikipedia only for places. For anything else an exact page title can be the wrong thing entirely
  // (a label called Exhale is not the article about breathing), so the artist's portrait is kept instead.
  if (!found && place) try {
    const reply = await originalFetch(`/api/dig/image?lang=${LANG}&q=${encodeURIComponent(name)}`, { credentials: 'same-origin' }); const d = await reply.json();
    if (reply.ok && d.image) found = { url: d.image, credit: 'Wikimedia Commons', page: d.page };
  } catch { /* the artist portrait is used */ }
  if (found) { // never show a picture that fails to load or turns out small
    const ok = await new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img.naturalWidth >= 700 && img.naturalHeight >= 600); img.onerror = () => resolve(false); img.src = found.url; setTimeout(() => resolve(false), 6000); });
    if (!ok) found = null;
  }
  pictures.set(name + (place ? '|p' : ''), found); return found;
}
const LENS_NAME = { SONG: 'The song', SCENE: 'The scene', ERA: 'The era', SOUND: 'The sound', LOOK: 'The look', RIPPLE: 'The ripple', WORDS: 'In their words' };
// What the search is about: the song, plus the listener's favourites so a real link to them can be made.
function subjectFor(song) {
  const asked = dig.topic ? ` (the listener asked: "${dig.topic.slice(0, 70)}": keep the stories close to that)` : '';
  const also = favourites.filter(n => !same(n, song.artist)).slice(0, 3).join(', ');
  const base = `"${song.title}" by ${song.artist}` + asked, more = also ? ` (the listener also loves ${also}: mention one only if a real, documented link exists)` : '';
  return (base + more).length <= 200 ? base + more : base.slice(0, 200);
}
// What we know about the listener beyond favourites. GET /api/listener/profile -> { lines: ["Most played this month: …", …] }
// is optional: when the team's endpoint for listening history and Flow exists, its lines are passed to every search.
let listenerLines = '';
originalFetch('/api/listener/profile', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null)
  .then(d => { if (d && Array.isArray(d.lines)) listenerLines = d.lines.filter(x => typeof x === 'string').join(' · ').slice(0, 780); }).catch(() => {});
// Flow moods, as in Deezer's Flow. The chosen mood is sent with every search: it shapes the tone, the angles and the next song.
const FLOWS = [['', 'My Flow'], ['love', 'Love'], ['workout', 'Workout'], ['happy', 'Happy'], ['chill', 'Chill'], ['party', 'Party'], ['discovery', 'Discovery'], ['library', 'Library'], ['focus', 'Focus']];
const FLOW_HINT = { love: 'romantic and tender', workout: 'high-energy and driving', happy: 'bright and feel-good', chill: 'calm and laid-back', party: 'festive and loud',
  discovery: 'curious, towards things they have never heard', library: 'close to the music they already own and love', focus: 'quiet and concentrated' };
let flowMood = ''; try { flowMood = localStorage.getItem('dig-flow') || ''; } catch { /* none */ }
function flowLine() { return flowMood ? `Their Flow mood right now is "${flowMood}" (${FLOW_HINT[flowMood]}): match the tone to it and choose the angles that suit it.` : ''; }
function renderFlows() {
  $('flows').replaceChildren(...FLOWS.map(([key, label]) => { const b = el('button', 'flow' + (key === flowMood ? ' on' : ''), label); b.dataset.flow = key;
    b.onclick = () => { flowMood = key; try { localStorage.setItem('dig-flow', key); } catch { /* not kept */ } renderFlows(); }; return b; }));
  $('flow-name').textContent = (FLOWS.find(f => f[0] === flowMood) || FLOWS[0])[1];
}
const LENS_CODE = { 'The song': 'SONG', 'The scene': 'SCENE', 'The era': 'ERA', 'The sound': 'SOUND', 'The look': 'LOOK', 'The ripple': 'RIPPLE', 'In their words': 'WORDS' };
// The cards for a song are prepared when the song starts playing, so tapping Dig does not wait for the search.
let ahead = null;
function prepareDig(song) {
  if (!song || !song.id || view === 'story' || FRIEND || (ahead && ahead.song === song)) return;
  if (recordedDig(song)) return;
  const entry = { song, cards: null }; ahead = entry;
  entry.promise = research(song, [], true).then(cards => { entry.cards = cards; return cards; }).catch(() => []);
}
async function research(song, avoid, fresh) {
  // When the dig moved to another song, it carries on along the trail: the lenses already travelled are not started again.
  const moved = !fresh && (dig.seed && song !== dig.seed || dig.cards.some(c => c.song && c.song !== song));
  const seenLenses = moved ? [...new Set(dig.cards.map(c => LENS_CODE[c.lens]).filter(Boolean))] : [];
  const data = await post('/api/dig/research', { subject: subjectFor(song), language: LANG, avoid: (avoid || []).slice(-20).map(h => String(h).slice(0, 110)),
    ...((listenerLines || flowMood) ? { listener: [flowLine(), listenerLines].filter(Boolean).join(' ').slice(0, 790) } : {}), ...(seenLenses.length && seenLenses.length < 7 ? { seen: seenLenses } : {}), ...(guideVoice ? { guide: guideVoice } : {}) });
  const gallery = await artistGallery(song.artist), used = fresh ? 0 : dig.cards.filter(c => c.artist === song.artist).length;
  const portrait = gallery[0] || song.photo || song.cover || '';
  const cards = (data.cards || []).map((c, i) => ({ text: c.text, spoken: c.say || c.text, headline: c.headline, title: song.title, artist: song.artist,
    photo: portrait, reason: '', asked: '', song, end: false, credit: '', crop: (used + i) % 4, about: c.image || '',
    lens: LENS_NAME[c.lens] || 'The song', tag: c.tag || '', sources: c.sources || [] }));
  // Pictures are looked up afterwards, so the cards never wait for them. A card shows its own picture when it arrives.
  const taken = new Set();
  for (const card of cards) {
    if (!card.about || same(card.about, song.artist)) continue;
    Promise.race([pictureFor(card.about, card.lens === 'The scene'), new Promise(resolve => setTimeout(() => resolve(null), 7000))]).then(pic => {
      if (!pic || taken.has(pic.url)) return;
      taken.add(pic.url); card.photo = pic.url; card.crop = 0; card.credit = [card.about, pic.credit].filter(Boolean).join(' · ');
      if (view === 'story' && !shared && dig.cards[dig.at] === card) { setPhoto(card.photo); $('credit').textContent = '📷 ' + card.credit; $('app').dataset.crop = '0'; }
    }).catch(() => {});
  }
  return cards;
}
// Recorded digs. saveRecordedDig() keeps the cards on screen now; when "use recorded" is on, the same song replays them.
function saveRecordedDig() {
  const song = dig.cards[0]?.song; if (!song) return 0;
  const cards = dig.cards.filter(c => c.song === song && !c.asked).map(({ song: _s, burstShown: _b, reaction: _r, ...rest }) => rest);
  try { localStorage.setItem('dig-recorded', JSON.stringify({ id: song.id, title: song.title, lang: LANG, at: Date.now(), cards })); } catch { return 0; }
  return cards.length;
}
function recordedDig(song) {
  try {
    if (localStorage.getItem('dig-recorded-on') !== '1') return null;
    const saved = JSON.parse(localStorage.getItem('dig-recorded') || 'null');
    return saved && saved.lang === LANG && (saved.id === song.id || same(saved.title, song.title)) && saved.cards?.length ? saved.cards : null;
  } catch { return null; }
}
function ensureAhead() { // keeps writing cards until four unread ones are waiting, so a swipe never waits
  const lastCard = dig.cards[dig.cards.length - 1];
  if (shared || aheadPending || view !== 'story' || !lastCard || lastCard.end || dig.cards.length >= MAX_CARDS || dig.cards.length - 1 - dig.at >= AHEAD) return;
  if (dig.frozen && lastCard.song === dig.seed) return; // a recorded dig is exactly what was saved
  aheadPending = true; const mine = epoch;
  // one card per request: the guide answers a single card in a few seconds, and ignores requests for several at once
  if (dig.research !== false && lastCard.song) { // sourced cards first; the unsourced guide is only the fallback
    aheadPending = true; const mine = epoch, song = lastCard.song;
    research(song, dig.cards.map(c => c.headline).filter(Boolean)).then(fresh => {
      aheadPending = false; if (mine !== epoch) return;
      if (!fresh.length) throw new Error('no_cards');
      dig.cards.push(...fresh);
      if (waiting) { waiting = false; setBusy(false); renderCard(dig.at + 1); } else { renderDots(); renderPeek(); }
    }).catch(() => { aheadPending = false; if (mine !== epoch) return; dig.research = false; ensureAhead(); });
    return;
  }
  const lens = LENSES[(dig.cards.length - 1) % LENSES.length];
  guideCall('/api/voice/reply', { text: `Next card, through one lens only: ${lens[1]}. Same song, no new song. Usual format. Widen the story beyond the artist.` }).then(async turn => {
    const parts = String(turn.reply || '').split(/\s*#{3,}\s*/).map(part => part.trim()).filter(part => part.length > 20).slice(0, 4);
    if (!parts.length) parts.push(turn.reply);
    for (const [i, part] of parts.entries()) {
      const card = await makeCard({ ...turn, reply: part, play: i ? [] : turn.play, end: turn.end && i === parts.length - 1 });
      card.lens = lens[0];
      if (mine !== epoch) { aheadPending = false; return; }
      dig.cards.push(card);
      if (waiting) { waiting = false; setBusy(false); renderCard(dig.at + 1); } else { renderDots(); renderPeek(); }
    }
    aheadPending = false; aheadFails = 0; ensureAhead();
  }).catch(() => {
    aheadPending = false; if (mine !== epoch) return;
    aheadFails += 1;
    if (aheadFails <= 3) { setTimeout(() => { if (mine === epoch) ensureAhead(); }, 1500 * aheadFails); return; } // the AI service hiccups now and then: try again quietly
    aheadFails = 0;
    if (waiting) { waiting = false; setBusy(false); note('The guide did not answer. Swipe again.'); renderCard(dig.at); }
  });
}
async function tell(text, asked, label) { // a question, or a request for another song: this replaces the cards not seen yet
  if (busy || shared || !dig.cards.length) return;
  epoch += 1; const mine = epoch; waiting = false; dig.cards.length = dig.at + 1; stopVoice(); setBusy(true, label);
  if (engine) engine.mute(true); // do not listen while the guide is thinking
  const here = dig.cards[dig.at], song = here?.song;
  if (dig.research !== false && song) try { // sourced first: a web search answers the question, or finds the next song
    const subject = `"${song.title}" by ${song.artist}`;
    if (!asked) {
      const next = await post('/api/dig/next', { subject: (subject + (flowMood ? ` (the listener is in a "${flowMood}" mood: prefer a connected song that fits it)` : '')).slice(0, 200), language: LANG, avoid: songsSeen().map(s => `${s.title} by ${s.artist}`).slice(0, 20) });
      const found = { id: '', title: next.title, artist: next.artist, cover: '', preview: '', reason: '' };
      await findOnDeezer(found); if (!found.id) throw new Error('no_match');
      found.photo = await artistPhoto(found.artist) || found.cover;
      if (mine !== epoch) return;
      dig.cards.push({ text: next.reason, spoken: next.reason, headline: found.title, title: found.title, artist: found.artist, photo: found.photo, reason: '',
        asked: '', song: found, end: false, lens: 'Next stop', sources: next.sources || [], credit: '', crop: 0 });
      setBusy(false); renderCard(dig.cards.length - 1); return; // the sourced cards about the new song follow by themselves
    }
    const a = await post('/api/dig/ask', { subject, question: text, language: LANG, ...(guideVoice ? { guide: guideVoice } : {}) });
    if (mine !== epoch) return;
    dig.cards.push({ text: a.text, spoken: a.say || a.text, headline: a.headline, title: song.title, artist: song.artist, photo: here.photo, reason: '',
      asked, song, end: false, lens: '', sources: a.sources || [], credit: here.credit || '', crop: ((here.crop || 0) + 1) % 4, about: a.image || '' });
    setBusy(false); renderCard(dig.cards.length - 1); return;
  } catch { if (mine !== epoch) return; /* no search result: the conversation guide answers, without a source */ }
  try {
    const card = await makeCard(await guideCall('/api/voice/reply', { text }), asked);
    if (mine !== epoch) return;
    dig.cards.push(card); setBusy(false); renderCard(dig.cards.length - 1);
  } catch (error) { if (mine !== epoch) return; setBusy(false); note('The guide did not answer. Try again.'); renderCard(dig.at); }
}
function setTalk(on, quiet) {
  talk = on; $('v-story').classList.toggle('talking', on); if (!on && micMuted) { micMuted = false; $('mic-mute').classList.remove('on'); $('mic-mute').setAttribute('aria-label', 'Mute the microphone'); }
  $('talk-label').textContent = on ? 'Back to cards' : 'Talk to your guide';
  $('sound').textContent = on ? '● Live · tap to stop' : '🎙 Talk live'; $('sound').classList.toggle('live', on);
  if (!on) { stopVoice(); micStop(); duck(false); return; }
  audioReady(); duck(false); $('hear').textContent = LANG === 'fr' ? 'Connexion au guide…' : 'Connecting to your guide…';
  micStart().then(() => { if (talk && !quiet && !busy && dig.cards[dig.at]) speak(dig.cards[dig.at].spoken || dig.cards[dig.at].text); });
}
// A dig that starts from words (typed, spoken, or a scene card) and not from a playing song: a web search first finds
// the best-known song for it, then the dig runs on that song, sourced like any other.
let pendingTopic = '';
// Boils a spoken request down to its subject: "hey I would like to know more about French techno from Paris if you
// have good stories…" becomes "French techno from Paris". Used on screen and for the search.
function condense(words) {
  let t = ' ' + String(words || '').replace(/\s+/g, ' ').trim() + ' ';
  const lead = /^\s*(hey|hi|hello|okay|ok|so|well|please|salut|bonjour|alors|euh|um|uh)[,!.]?\s+/i;
  const ask = /^\s*(i would (really )?(like|love) to|i'd (really )?(like|love) to|i want to|i wanna|can you|could you|would you|please|j'aimerais|je voudrais|je veux|j'ai envie de|peux-tu|tu peux|est-ce que tu peux)\s+/i;
  const verb = /^\s*(know|learn|hear|find out|discover|explore|dig( into)?|tell me|show me|give me|talk( to me)?|savoir|apprendre|d[ée]couvrir|conna[iî]tre|me parler|parle-moi|creuser|en savoir)\s+(more |some |a bit |plus |un peu )*(about |on |of |into |sur |de |d'|du |des )?/i;
  for (let i = 0; i < 6; i++) { const before = t; t = t.replace(lead, ' ').replace(ask, ' ').replace(verb, ' ').replace(/^\s*(more about|about|sur|à propos de)\s+/i, ' '); if (t === before) break; }
  t = t.split(/\s+(?:if you|and i would|and i'd|i would be|i'd be|because|please|thanks|thank you|si tu|et j'aimerais|parce que|merci|s'il te pla[iî]t)\b|[.?!;]/i)[0].trim().replace(/[,\s]+$/, '');
  const list = t.split(' ').filter(Boolean); if (list.length > 9) t = list.slice(0, 9).join(' ') + '…';
  return t.length > 2 ? t.charAt(0).toUpperCase() + t.slice(1) : String(words || '').trim().slice(0, 60);
}
async function startTopic(words) {
  if (busy) return;
  const said = String(words || '').replace(/\s+/g, ' ').trim().slice(0, 600), topic = condense(said).replace(/…$/, '').slice(0, 110);
  audioReady(); stopVoice(); epoch += 1; const mine = epoch; shared = false;
  Object.assign(dig, { start: topic, cards: [], at: 0, seed: null, research: true, extra: [], frozen: false });
  $('v-story').classList.remove('failed', 'shared'); setTalk(false); show('story');
  $('title').textContent = LANG === 'fr' ? 'Je cherche par où commencer' : 'Finding where to start'; $('title').classList.add('news');
  $('text').textContent = topic; $('dots').replaceChildren(); $('source').hidden = true; $('credit').textContent = '';
  setBusy(true, 'Digging…');
  if (topic.split(' ').length <= 4) try { // "Beethoven", "Daft Punk": if it is an artist on Deezer, play their most popular piece
    const d = await gql(`query DigWho($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { name picture { urls(pictureRequest: { width: 1000, height: 1000 }) } topTracks(first: 1) { edges { node { ${TRACK_FIELDS} } } } } } } } } }`, { q: topic });
    const who = d.search?.results?.artists?.edges?.[0]?.node, t = who?.topTracks?.edges?.[0]?.node;
    if (who && t && same(who.name, topic)) {
      if (mine !== epoch) return;
      const song = { id: String(t.id), title: t.title, artist: who.name, cover: first(t.album?.cover?.urls) || '', photo: first(who.picture?.urls) || '' };
      setBusy(false); pendingTopic = who.name; return startDig(`${song.title} by ${song.artist}`, false, song);
    }
  } catch { /* not an artist: search for a song that represents the topic */ }
  try {
    const next = await post('/api/dig/next', { subject: `the topic "${topic.slice(0, 110)}" (choose the best-known song that represents it)`, language: LANG, avoid: [] });
    const song = { id: '', title: next.title, artist: next.artist, cover: '', preview: '', reason: '' };
    await findOnDeezer(song); if (!song.id) throw new Error('no_match');
    if (mine !== epoch) return;
    setBusy(false); pendingTopic = topic; return startDig(`${song.title} by ${song.artist}`, false, song);
  } catch { if (mine !== epoch) return; setBusy(false); return startDig(topic.slice(0, 100), false, undefined, true); } // no search: the guide starts from memory
}
async function startDig(start, resume, seed, plain) {
  if (busy) return;
  if (!seed && !resume && !plain) return startTopic(start);
  audioReady(); stopVoice(); if (!seed) stopMusic();
  epoch += 1; const mine = epoch; shared = false; waiting = false; seen = 0; aheadPending = false;
  Object.assign(dig, { start, cards: [], at: 0, seed: seed || null, research: true, extra: [], frozen: false, queue: [], topic: pendingTopic }); pendingTopic = '';
  $('v-story').classList.remove('shared'); setTalk(false);
  $('v-story').classList.remove('failed');
  show('story'); $('title').textContent = seed ? seed.title : (start.length > 28 ? 'Digging…' : start); $('text').textContent = 'Your guide is finding where to begin…'; $('reason').textContent = ''; $('dots').replaceChildren();
  setBusy(true, 'Digging…');
  if (seed) { seed.photo ||= await artistPhoto(seed.artist) || seed.cover; if (mine === epoch) setPhoto(seed.photo); }
  else artistPhoto(start).then(url => { if (url && mine === epoch && !dig.cards.length) setPhoto(url); });
  const recorded = seed && !resume && recordedDig(seed);
  if (recorded) { // replay the saved cards, with a short pause so it reads as loading
    await new Promise(resolve => setTimeout(resolve, 1100));
    if (mine !== epoch) return;
    dig.frozen = true; dig.cards.push(...recorded.map(c => ({ ...c, song: seed }))); setBusy(false); renderCard(0); return;
  }
  if (seed && !resume) { // a song is playing: search the web about it and write the cards from what is found
    let found = ahead && ahead.song === seed ? await ahead.promise : [];   // prepared when the song started
    ahead = null;
    if (!found.length) found = await research(seed).catch(() => []);
    if (mine !== epoch) return;
    if (found.length) {
      dig.cards.push(...found); setBusy(false); renderCard(0);
      // the conversation is opened quietly in the background, so "Talk to your guide" and "Another song" are ready
      guideCall('/api/voice/start', { mode: 'guide', language: LANG, notes: notesFor(start) })
        .then(() => guideCall('/api/voice/reply', { text: `I am listening to "${seed.title}" by ${seed.artist} right now. Keep exactly this song in play. Answer in one short sentence.` })).catch(() => {});
      return;
    }
    dig.research = false; // no search available: the guide writes from memory, as before
  }
  try {
    await guideCall('/api/voice/start', resume ? { mode: 'guide', language: LANG, resume: true } : { mode: 'guide', language: LANG, notes: notesFor(start) });
    const opener = resume ? 'Pick up where we left off, and take me to one new connected song. Put it in play.'
      : seed ? `I am listening to "${seed.title}" by ${seed.artist} right now. Keep exactly this song in play and tell me the story behind it.`
      : `Start my dig from ${start}. Put one song in play and tell me the story behind it.`;
    const card = await makeCard(await guideCall('/api/voice/reply', { text: opener }));
    if (mine !== epoch) return;
    dig.cards.push(card); setBusy(false); renderCard(0);
  } catch (error) {
    if (mine !== epoch) return;
    setBusy(false);
    // Stay on this screen and say why, with a way to try again. Jumping back to the player looked like nothing happened.
    $('v-story').classList.add('failed');
    $('kicker').textContent = 'Your guide is not answering';
    $('text').textContent = WHY[error.message] || 'The guide could not start.';
    $('retry').onclick = () => { $('v-story').classList.remove('failed'); startDig(start, resume, seed); };
  }
}
function step(by) {
  if (view === 'shared') { stopSummary(); sharedGo(sharedAt + by); return; } // moving by hand takes over from the narration
  if (view !== 'story' || !dig.cards.length || busy) return;
  const to = dig.at + by, limit = shared ? sharedCount : dig.cards.length;
  if (to < 0) return;
  if (to < limit) { renderCard(to, by < 0); return; }
  if (shared) return;
  if (dig.cards[dig.at].end || dig.cards.length >= MAX_CARDS || (dig.frozen && dig.cards[dig.at].song === dig.seed)) { finish(); return; } // a recorded dig has no more cards to wait for
  waiting = true; setBusy(true, 'Digging deeper…'); ensureAhead();
}
$('talk').onclick = () => setTalk(!talk);
function micWhy(error) { // say what actually stopped the microphone
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked for this page. Allow it in the browser’s site settings, then try again.';
  if (name === 'NotFoundError' || name === 'NotReadableError') return 'No microphone was found, or another app is using it.';
  if (error?.message === 'voice_failed') return 'The voice service did not answer. Check you are connected to Deezer, then try again.';
  return 'The microphone could not start. Type it instead.';
}
// Start page: say where to dig instead of typing it. The microphone listens for one sentence, then the dig starts.
let asking = null;
function stopAsking() {
  const e = asking; asking = null; $('own-mic').classList.remove('on'); $('own-input').placeholder = LANG === 'fr' ? french('Ask anything…') : 'Ask anything…';
  if (!e) return;
  e.running = false; try { e.clearWords(); } catch { /* nothing queued */ } try { if (e.stt) e.stt.close(); } catch { /* closed */ }
  if (e.stream) e.stream.getTracks().forEach(track => track.stop());
}
$('own-mic').onclick = async () => {
  if (asking) { stopAsking(); return; }
  if (!window.VoiceEngine || !navigator.mediaDevices) { note('Voice is not available here. Type it instead.'); return; }
  audioReady();
  const e = new VoiceEngine({ post: enginePost,
    onPartial: text => { $('own-input').value = text; },
    onUtterance: text => { stopAsking(); $('own-input').value = text; if (text.trim().length > 1) { $('own-input').value = ''; startDig(text.trim()); } },
    onError: () => { stopAsking(); note('The microphone connection dropped. Type it instead.'); } });
  e.ctx = actx; asking = e; $('own-mic').classList.add('on'); $('own-input').value = ''; $('own-input').placeholder = LANG === 'fr' ? 'Je t’écoute…' : 'Listening…';
  try { await e.start(LANG); e.mute(false); } // the engine starts muted: open it
  catch (error) { stopAsking(); note(micWhy(error)); }
};
// In talk mode the listener can mute the microphone: the guide keeps speaking, but stops listening.
let micMuted = false;
function setMicMuted(on) {
  micMuted = on; if (engine) engine.mute(on);
  $('mic-mute').classList.toggle('on', on); $('mic-mute').setAttribute('aria-label', on ? 'Unmute the microphone' : 'Mute the microphone');
  $('hear').textContent = on ? 'Microphone off. Hold the mic to talk, or type.' : 'Listening… just talk, or hold the mic.';
}
let holdStart = 0, pushTimer = 0;
$('mic-mute').addEventListener('pointerdown', () => {
  holdStart = performance.now();
  pushTimer = setTimeout(() => { // held: push-to-talk
    if (!engine || !micOn) return;
    holding = true; latest = ''; stopVoice(); clearTimeout(saidTimer); engine.clearWords(); engine.mute(false);
    $('mic-mute').classList.add('hold'); $('hear').textContent = LANG === 'fr' ? 'Parle… relâche pour envoyer.' : 'Speak… release to send.'; volume(0.03 / (loud || 1), 200);
  }, 280);
});
for (const type of ['pointerup', 'pointerleave', 'pointercancel']) $('mic-mute').addEventListener(type, () => {
  clearTimeout(pushTimer); if (!holding) return;
  $('mic-mute').classList.remove('hold'); $('hear').textContent = '…';
  setTimeout(() => { // the last words arrive a moment after the voice stops
    holding = false; const said = latest; latest = '';
    if (engine) { engine.clearWords(); engine.mute(true); } micMuted = true; $('mic-mute').classList.add('on');
    if (said) heard(said); else { $('hear').textContent = LANG === 'fr' ? 'Je n’ai rien entendu. Maintiens le micro et parle.' : 'I heard nothing. Hold the mic and speak.'; duck(false); }
  }, 1100);
});
$('mic-mute').onclick = () => { if (performance.now() - holdStart > 280) return; setMicMuted(!micMuted); }; // a short tap mutes or unmutes
$('mic-mute').oncontextmenu = event => event.preventDefault();
$('host-mute').onclick = () => setHostMuted(!hostMuted);
$('host-mute').classList.toggle('on', hostMuted);
$('swipe').onclick = event => {
  if (event.detail && swipedFromPeek) return; // a swipe may also generate a click on the button
  step(1);
};
$('other').onclick = () => tell('Another song.', '', 'Following the music…');
$('ask').addEventListener('submit', event => {
  event.preventDefault(); const text = $('ask-input').value.trim(); if (!text) return;
  $('ask-input').value = ''; if (!talk) setTalk(true, true); tell(text, text, 'Asking your guide…');
});
// vertical gestures, as in short-video feeds
document.addEventListener('keydown', event => {
  if ((view !== 'story' && view !== 'shared') || event.target.tagName === 'INPUT') return;
  if (event.key === 'ArrowDown' || event.key === ' ') { event.preventDefault(); step(1); }
  if (event.key === 'ArrowUp') { event.preventDefault(); step(-1); }
  if (event.key === 'ArrowRight' && view === 'story') $('other').click();
});
let touch = null, wheelLock = 0, wheelLast = 0, wheelSize = 0;
let swipedFromPeek = false;
const swiping = () => view === 'story' || view === 'shared';
// A swipe may start anywhere on the card, including on a button: the bottom of the screen, where the thumb rests,
// is all buttons. Only text fields are left alone. If a swipe started on a button, the click that follows is dropped.
let swallowClick = false;
document.addEventListener('pointerdown', event => {
  swipedFromPeek = false; swallowClick = false;
  const control = event.target.closest('button, a'), field = event.target.closest('input, textarea, .share-sheet, .compose');
  touch = swiping() && !field ? { x: event.clientX, y: event.clientY, fromPeek: view === 'story' && control === $('swipe'), control: !!control } : null;
});
document.addEventListener('click', event => { // capture phase: runs before the button's own handler
  if (swallowClick && event.detail) { swallowClick = false; event.stopPropagation(); event.preventDefault(); }
}, true);
document.addEventListener('pointermove', event => { // act as soon as the finger has travelled, so a lost "up" event cannot swallow the swipe
  if (!touch) return;
  const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
  if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) { swipedFromPeek = touch.fromPeek; swallowClick = touch.control; touch = null; clearTimeout(holdTimer); step(dy < 0 ? 1 : -1); }
  else if (dx < -70 && Math.abs(dx) > Math.abs(dy) && view === 'story' && !touch.control) { touch = null; $('other').click(); }
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { touch = null; });
document.addEventListener('dragstart', event => { if (swiping()) event.preventDefault(); });
document.addEventListener('wheel', event => {
  if (!swiping()) return;
  event.preventDefault();
  // Two-finger scrolling on a trackpad (or a mouse wheel) is a swipe too. A trackpad keeps sending smaller and smaller
  // movements for a second or more as the scroll glides to a stop, so a new swipe is recognised either by a pause,
  // or by the movement suddenly getting stronger again while it was fading.
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // sideways scrolling is not a card swipe
  const now = performance.now(), size = Math.abs(event.deltaY);
  const paused = now - wheelLast > 140, stronger = size > wheelSize * 1.8 + 6;
  wheelLast = now; wheelSize = size;
  if (size < 4 || now < wheelLock || !(paused || stronger)) return;
  wheelLock = now + 380; step(event.deltaY > 0 ? 1 : -1);
}, { passive: false });

// ---- the end of a dig: one card to keep, and the same reel for a friend ----
// The dig playlist: the songs played, plus one song from each artist the story mentioned.
const songsSeen = () => [...dig.cards.slice(0, seen + 1).map(c => c.song), ...(dig.extra || [])].filter((s, i, all) => s && all.findIndex(x => x && (x === s || (x.id && x.id === s.id))) === i);
async function artistTopTrack(name) { // exact artist name only
  try {
    const d = await gql(`query DigTop($q: String!) { search(query: $q) { results { artists(first: 1) { edges { node { name topTracks(first: 1) { edges { node { ${TRACK_FIELDS} } } } } } } } } }`, { q: name });
    const node = d.search?.results?.artists?.edges?.[0]?.node, t = node?.topTracks?.edges?.[0]?.node;
    const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
    if (!node || !t || plain(node.name) !== plain(name)) return null; // the very same name, not a near match
    return { id: String(t.id), title: t.title, artist: node.name, cover: first(t.album?.cover?.urls) || '' };
  } catch { return null; }
}
async function buildPlaylist() {
  const mine = epoch, main = dig.cards[0]?.artist || '';
  const names = [...new Set(dig.cards.slice(0, seen + 1).map(c => c.about).filter(n => n && !same(n, main)))]
    .filter(n => pictures.get(n)?.credit !== 'Wikimedia Commons' && !/^(france|snep|sacem|spotify|deezer|youtube|europe)$/i.test(n.trim())); // places and organisations are not artists
  dig.extra = [];
  for (const name of names.slice(0, 6)) { const song = await artistTopTrack(name); if (mine !== epoch) return; if (song) { dig.extra.push(song); renderRecap(); } }
}
function saveMemory() {
  const song = dig.cards[dig.at]?.song;
  try { // facts from this dig are kept for the home page's "Dig fun fact"
    const old = JSON.parse(localStorage.getItem('dig-facts') || '[]'), fresh = dig.cards.slice(0, seen + 1).filter(c => c.headline && !c.asked && c.lens !== 'Next stop')
      .map(c => ({ headline: c.headline, text: c.text, artist: c.artist, title: c.title, photo: c.photo, source: (c.sources || [])[0] || null, lang: LANG }));
    const all = [...fresh, ...old].filter((f, i, list) => list.findIndex(x => x.headline === f.headline) === i).slice(0, 30);
    localStorage.setItem('dig-facts', JSON.stringify(all));
  } catch { /* storage unavailable */ }
  try { localStorage.setItem('dig-last', JSON.stringify({ start: dig.start, song: song && { title: song.title, artist: song.artist, cover: song.cover || '' }, stops: seen + 1, at: Date.now() })); } catch { /* storage unavailable */ }
}
function recapTitle() {
  const songs = songsSeen(), from = songs[0]?.artist, to = songs[songs.length - 1]?.artist;
  return from && to && from !== to ? `From ${from} to ${to}` : `Digging ${from || dig.start}`;
}
function renderRecap() {
  const songs = songsSeen();
  $('recap-title').textContent = recapTitle();
  $('recap-line').textContent = firstSentence(dig.cards[0].text);
  $('recap-covers').replaceChildren(...songs.filter(s => s.cover).slice(0, 6).map(s => { const img = el('img'); img.alt = `${s.title}, ${s.artist}`; img.src = s.cover; return img; }));
  $('recap-stat').textContent = `${songs.length} song${songs.length === 1 ? '' : 's'} · ${seen + 1} stop${seen ? 's' : ''} · with ${dig.guide || 'your guide'}`;
  $('recap-trail').replaceChildren(...[...new Set(dig.cards.slice(0, seen + 1).map(c => c.lens || 'The song'))].map(name => el('span', '', name))); // where the dig travelled
}
function finish() {
  if (shared) { closeShared(); return; }
  epoch += 1; waiting = false; setBusy(false); stopVoice(); stopMusic(); setTalk(false);
  if (!dig.cards.length) { show(dig.seed ? 'home' : 'start'); return; }
  chain.then(() => post('/api/voice/finish')).catch(() => {}); // the team's service stores the conversation, so it can be resumed
  $('recap-status').textContent = ''; $('save').disabled = false; $('save').textContent = 'Save as Deezer playlist';
  setPhoto(dig.cards[seen]?.photo || ''); renderRecap(); show('recap'); renderWelcome(); buildPlaylist();
}
// What a friend receives: one screen in the style of Deezer's lyrics view. A headline and one line per stop;
// the stop in focus is bright, the others dim, and its song plays.
const SHARED_COLOURS = ['#52500a', '#5a1f4a', '#0f3d4a', '#5a2a0f', '#2a1f5a'];
let sharedAt = 0;
function openShared() {
  if (!dig.cards.length) return;
  shared = true; sharedCount = seen + 1; setTalk(false); stopVoice();
  $('sh-lines').replaceChildren(...dig.cards.slice(0, sharedCount).map((card, i) => {
    const block = el('div', 'sh-stop'); // not a button: a swipe may start on it
    if (card.reaction) block.append(el('i', '', card.reaction));
    block.append(el('b', '', card.headline || card.title), el('span', '', firstSentence(card.text)));
    const from = (card.sources || [])[0];
    if (from) { const a = el('a', '', 'Source · ' + (from.title || 'web')); a.href = from.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.onclick = event => event.stopPropagation(); block.append(a); }
    block.onclick = () => { stopSummary(); sharedGo(i); }; return block;
  }));
  $('sh-covers').replaceChildren(...dig.cards.slice(0, sharedCount).map((card, i) => { const img = el('img'); img.alt = ''; img.dataset.at = i; img.src = card.song?.cover || card.photo || ''; return img; }));
  show('shared'); sharedGo(0);
}
function sharedGo(to) {
  if (to < 0 || to >= sharedCount) return;
  sharedAt = to; const card = dig.cards[to], blocks = [...$('sh-lines').children];
  blocks.forEach((block, i) => block.classList.toggle('on', i === to));
  const list = $('sh-lines'); list.scrollTo({ top: blocks[to].offsetTop - list.offsetTop - (list.clientHeight - blocks[to].offsetHeight) / 2, behavior: 'smooth' }); // centre it without moving the page around it
  $('v-shared').style.setProperty('--c', SHARED_COLOURS[to % SHARED_COLOURS.length]);
  if (card.photo) $('sh-photo').src = card.photo;
  for (const img of $('sh-covers').children) img.classList.toggle('on', Number(img.dataset.at) === to);
  $('sh-artist').textContent = card.artist || 'A dig from a friend'; $('sh-song').textContent = card.song ? card.song.title : '';
  $('sh-count').textContent = `${to + 1} / ${sharedCount}`;
  if (card.reaction && !card.burstShown) { card.burstShown = true; setTimeout(() => burst(card.reaction, $('v-shared')), 350); } // the sender's reaction sweeps across once
  if (card.song && card.song !== nowPlaying) playSong(card.song);
  else if (card.song && !isPlaying) togglePlay(); // same song, but "End dig" paused it: a friend's card always plays
}
let sharedFrom = 'recap';
// On the pitch page, sharing sends the dig to the friend's phone beside this one.
function sendToFriend(text) {
  const cards = dig.cards.slice(0, seen + 1).map(c => ({ sources: (c.sources || []).slice(0, 1), lens: c.lens || '', reaction: c.reaction || '', headline: c.headline, title: c.title, artist: c.artist, text: c.text, photo: c.photo,
    song: c.song && { id: c.song.id, title: c.song.title, artist: c.song.artist, cover: c.song.cover, preview: c.song.preview || '' } }));
  try { localStorage.setItem('dig-shared', JSON.stringify(cards)); } catch { return false; }
  const pick = shareCard(), at = Math.max(0, dig.cards.indexOf(pick));
  window.parent.postMessage({ type: 'dig-share', card: cards[Math.min(at, cards.length - 1)], count: cards.length, text: text || shareHook() }, location.origin);
  note('Delivered ✓'); return true;
}
function openFromFriend() { // the friend tapped the card in their chat: Deezer opens, then the shared dig
  let cards = []; try { cards = JSON.parse(localStorage.getItem('dig-shared') || '[]'); } catch { /* nothing shared */ }
  if (!cards.length) return;
  const songs = new Map(); // the same song object for cards about the same song, so the music does not restart
  for (const c of cards) if (c.song) { const k = c.song.id || c.song.title; if (!songs.has(k)) songs.set(k, c.song); c.song = songs.get(k); }
  dig.cards = cards; dig.at = 0; seen = cards.length - 1; dig.start = cards[0].artist || cards[0].title; sharedFrom = 'friend'; openShared();
}
function closeShared() { stopSummary(); shared = false; stopVoice(); if (sharedFrom === 'friend') { stopMusic(); show('home'); return; } if (sharedFrom === 'story') { show('story'); renderCard(Math.min(dig.at, dig.cards.length - 1)); return; } stopMusic(); if (!dig.cards.length) { show('home'); return; } renderRecap(); show('recap'); }
$('sh-close').onclick = closeShared;
// "Hear the summary": the guide tells the dig story by story, and the screen moves to each story as it is told.
let summaryOn = false, summaryRun = 0;
function stopSummary() { if (!summaryOn) return; summaryOn = false; summaryRun += 1; stopVoice(); $('sh-audio').textContent = '▶ Hear the summary'; }
$('sh-audio').onclick = async () => {
  if (summaryOn) { stopSummary(); return; }
  summaryOn = true; const run = ++summaryRun; $('sh-audio').textContent = '■ Stop'; audioReady();
  for (let i = sharedAt; i < sharedCount && summaryOn && run === summaryRun && view === 'shared'; i++) {
    const card = dig.cards[i]; sharedGo(i);
    await speak(`${card.headline || card.title}. ${firstSentence(card.spoken || card.text)}`, voiceFor(guideKey)); // asked for explicitly: plays even if the guide's voice is off
    if (run === summaryRun) await new Promise(resolve => setTimeout(resolve, 450));
  }
  if (run === summaryRun) { summaryOn = false; $('sh-audio').textContent = '▶ Hear the summary'; }
};
$('sh-further').onclick = () => { const song = dig.cards[sharedAt]?.song; shared = false; startDig(song ? `${song.title} by ${song.artist}` : dig.start, false, song || undefined); };
$('end').onclick = () => { if (view === 'recap') { stopMusic(); show('home'); } else finish(); };
// The back arrow goes one step back: from the recap or the guide page to the dig start page, from there to Deezer.
$('home-link').addEventListener('click', event => { if (view === 'recap' || view === 'guide') { event.stopPropagation(); stopVoice(); show('start'); } }, true);

// ---- sharing, as on a phone: the share sheet, then a message to a friend ----
function shareCard() { return dig.cards.slice(0, seen + 1).find(c => c.reaction && c.headline) || dig.cards[0] || null; } // the card you reacted to, else the first
function shareHook() { // one line that makes a friend want to open it
  const card = shareCard(); if (!card) return '';
  const fact = firstSentence(card.text).replace(/\s+/g, ' ').trim();
  return ((LANG === 'fr' ? 'Tu savais ? ' : 'Did you know? ') + fact + ' 👀').slice(0, 280);
}
function closeShare() { for (const id of ['sheet-veil', 'share-sheet', 'compose']) $(id).hidden = true; }
function openShareSheet() {
  const card = shareCard(); if (!card) return;
  for (const [img, title] of [['ss-img', 'ss-title'], ['cp-img', 'cp-title']]) { if (card.photo) $(img).src = card.photo; $(title).textContent = card.song ? `${card.song.title} · ${card.song.artist}` : card.title; }
  $('sheet-veil').hidden = false; $('share-sheet').hidden = false; $('compose').hidden = true;
}
function openCompose() { $('share-sheet').hidden = true; $('compose').hidden = false; $('cp-input').value = shareHook(); setTimeout(() => $('cp-input').focus({ preventScroll: true }), 80); }
function deliver(text) { // sends the dig; on the pitch page it arrives on the friend's phone
  closeShare();
  if (EMBEDDED) { sendToFriend(text); return; }
  note('Delivered ✓');
}
function quickShare() { openShareSheet(); setTimeout(openCompose, 900); setTimeout(() => deliver(''), 2300); } // used by the pitch sequence
$('share-top').onclick = openShareSheet;
$('ss-close').onclick = closeShare; $('sheet-veil').onclick = closeShare; $('cp-cancel').onclick = closeShare;
$('ss-messages').onclick = openCompose;
for (const person of document.querySelectorAll('.ss-person[data-to]')) person.onclick = openCompose;
let typingSent = 0;
$('cp-input').oninput = () => { // the friend sees "typing…" while the message is written
  if (EMBEDDED && performance.now() - typingSent > 1200) { typingSent = performance.now(); window.parent.postMessage({ type: 'dig-typing' }, location.origin); }
};
$('cp-form').onsubmit = event => { event.preventDefault(); deliver($('cp-input').value.trim()); };
$('share').onclick = openShareSheet;
$('share-now').onclick = () => { if (busy || !dig.cards.length) return; if (EMBEDDED && sendToFriend()) return; sharedFrom = 'story'; openShared(); };
$('further').onclick = () => { const song = dig.cards[dig.at]?.song; shared = false; startDig(song ? `${song.title} by ${song.artist}` : dig.start, false, song || undefined); };
$('save').onclick = async () => {
  const ids = songsSeen().map(s => s.id).filter(Boolean);
  if (!ids.length) { $('recap-status').textContent = 'These songs could not be matched on Deezer.'; return; }
  $('save').disabled = true; $('recap-status').textContent = 'Saving…';
  try {
    const created = await gql('mutation DigCreate($input: PlaylistCreateMutationInput!) { createPlaylist(input: $input) { playlist { id } } }',
      { input: { title: 'DeezerDig · ' + recapTitle(), description: 'A dig with ' + (dig.guide || 'my guide') + ', starting from ' + dig.start + '.', isPrivate: true, isCollaborative: false } });
    const id = created.createPlaylist?.playlist?.id; if (!id) throw new Error('no_playlist');
    await gql('mutation DigAdd($input: PlaylistAddTracksMutationInput!) { addTracksToPlaylist(input: $input) { __typename } }', { input: { playlistId: id, trackIds: ids } });
    $('save').textContent = 'Saved to Deezer'; $('recap-status').textContent = 'Saved as a private playlist on the connected account.';
  } catch { $('save').disabled = false; $('recap-status').textContent = 'Could not save the playlist. Try again.'; }
};

// ---- start screen: the listener's own music, and a way back into the last dig ----
function renderWelcome() {
  let last = null; try { last = JSON.parse(localStorage.getItem('dig-last') || 'null'); } catch { /* nothing saved */ }
  for (const id of ['resume', 'home-resume']) {
    const button = $(id); button.hidden = !last?.song;
    if (!last?.song) continue;
    if (id) { // a plain Deezer list row: cover, title, artist
      const cover = el('img'); cover.alt = ''; if (last.song.cover) cover.src = last.song.cover;
      else artistPhoto(last.song.artist).then(src => { if (src) cover.src = src; }).catch(() => {});
      const text = el('span', 'hr-text'); text.append(el('b', '', last.song.title), el('span', '', `${last.song.artist} · you stopped here`));
      button.replaceChildren(cover, text, el('i', '', 'Continue'));
      if (id === 'home-resume') $('home-resume-title').hidden = false;
    } else
    button.replaceChildren(el('small', '', 'Welcome back · your dig continues'), document.createTextNode(`Last time you stopped at ${last.song.title} by ${last.song.artist}. Pick it up →`));
    button.onclick = () => startDig(last.start || last.song.artist, true);
  }
}
// ---- start page: five doors into the listener's music. Artists, scenes and eras, each with a one-line teaser. ----
let doorArtists = [], storiesAsked = false;
const DOORS_SAVED = 'dig-doors-v3-' + LANG;
function renderDoors(cards) {
  const doors = $('doors'); doors.replaceChildren();
  for (const card of cards) {
    const door = el('button', 'door' + (card.teaser ? ' told' : '')), img = el('img'), label = el('span'); img.alt = ''; if (card.photo) img.src = card.photo;
    label.append(el('small', '', card.tag), el('b', '', card.title));
    if (card.teaser) label.append(el('em', '', card.teaser));
    if (card.because) label.append(el('u', '', card.because));
    label.append(el('i', '', 'Dig from here →')); door.append(img, label);
    door.onclick = () => startDig(card.start); doors.append(door);
  }
  if (!cards.length) doors.append(el('p', 'hint', 'I do not know your music yet. Name an artist below.'));
  focusDoor();
}
async function loadDoors() {
  try {
    const data = await gql('query DigArtists { me { favorites { artists { edges { node { id name picture { urls(pictureRequest: { width: 1000, height: 1000 }) } } } } } } }');
    doorArtists = (data.me?.favorites?.artists?.edges || []).map(e => ({ name: e.node.name, photo: first(e.node.picture?.urls) || '' })).slice(0, 8);
  } catch { /* handled below */ }
  let saved = null; try { saved = JSON.parse(localStorage.getItem(DOORS_SAVED) || 'null'); } catch { /* nothing saved */ }
  if (saved && saved.key === doorArtists.map(a => a.name).join('|') && saved.cards?.length) { storiesAsked = true; showStories(saved); return; }
  renderDoors(doorArtists.slice(0, 5).map(a => ({ tag: 'From your favourites', title: a.name, photo: a.photo, start: a.name })));
}
function showStories(saved) {
  if (saved.summary) $('start-kicker').textContent = saved.summary;
  renderDoors(saved.cards.map(card => ({ ...card, photo: doorArtists.find(a => same(a.name, card.who))?.photo || doorArtists[0]?.photo || '' })));
}
// One request to the guide writes all five doors. They are kept in this browser, so it is asked once per listener.
async function loadStories() {
  if (storiesAsked || doorArtists.length < 2 || busy || dig.cards.length) return;
  storiesAsked = true;
  const names = doorArtists.slice(0, 6).map(a => a.name);
  const brief = `I want a written list, not a conversation. Do NOT greet, do NOT ask a question, do NOT recommend a song. My favourite artists: ${names.join(', ')}.
Answer on ONE single line, with six parts separated by " ;; " (no line breaks).
Part 1: SUMMARY | one sentence of at most 14 words describing my taste, speaking to me as "you".
Parts 2 to 6: five doors into my music, a mix of 2 ARTIST, 2 SCENE and 1 ERA, each written as TYPE | TITLE | WHO | TEASER
TYPE is ARTIST, SCENE or ERA. TITLE is at most 4 words (an artist name, or a scene or era such as a city and a period). WHO is one artist from my list, spelled exactly, that belongs to it. TEASER is one intriguing sentence of at most 14 words.
For a SCENE or an ERA, the TEASER is about the scene or the era itself, and names any artist it mentions: never "he", "his" or "she" without a name.
Every TEASER must be true and publicly documented. No invented events, quotes, lawsuits or dates. If unsure, stay general.${LANG === 'fr' ? '\nWrite the SUMMARY, every TITLE and every TEASER in French. Keep the words SUMMARY, ARTIST, SCENE and ERA in English.' : ''}`;
  try {
    // Asked as a message, not as notes: the server tells the guide that notes are "not instructions".
    await guideCall('/api/voice/start', { mode: 'guide', language: LANG });
    let turn;
    try { turn = await guideCall('/api/voice/reply', { text: brief }); }
    catch { turn = await guideCall('/api/voice/reply', { text: brief }); } // the guide's answer is sometimes unreadable: ask once more
    const lines = String(turn.reply || '').split(/\s*;;\s*|\n+/).map(line => line.replace(/^[\s*\-\d.)]+/, '').split('|').map(part => part.trim().replace(/^\*+|\*+$/g, '')));
    const summary = (lines.find(p => /^summary$/i.test(p[0])) || [])[1] || '';
    const cards = lines.filter(p => p.length >= 4 && /^(artist|scene|era)$/i.test(p[0]) && p[1] && p[3]).slice(0, 5).map(([type, title, who, teaser]) => {
      const artist = names.find(n => same(n, who)) || names[0], kind = type.toLowerCase();
      return { tag: kind === 'artist' ? 'Artist' : kind === 'scene' ? 'Scene' : 'Era', title, who: artist, teaser,
        because: kind === 'artist' ? '' : `Because you listen to ${artist}`, start: kind === 'artist' ? artist : `${title} (the ${kind} around ${artist})` };
    });
    if (cards.length < 3) return; // the guide did not follow the format: keep the plain artist cards
    const saved = { key: doorArtists.map(a => a.name).join('|'), summary, cards };
    try { localStorage.setItem(DOORS_SAVED, JSON.stringify(saved)); } catch { /* not saved */ }
    if (view === 'start') showStories(saved); else loadDoors();
  } catch { storiesAsked = false; /* the guide is not answering: the plain artist cards stay */ }
}
// The poster nearest the middle of the carousel is "in focus": full size, and its photo glows behind the page.
function focusDoor() {
  const doors = $('doors'), cards = [...doors.querySelectorAll('.door')]; if (!cards.length) return;
  const mid = doors.getBoundingClientRect().left + doors.clientWidth / 2;
  let best = cards[0], gap = Infinity;
  for (const card of cards) { const box = card.getBoundingClientRect(), d = Math.abs(box.left + box.width / 2 - mid); if (d < gap) { gap = d; best = card; } }
  for (const card of cards) card.classList.toggle('on', card === best);
  const src = best.querySelector('img')?.src; if (src && view === 'start' && src !== focusDoor.last) { focusDoor.last = src; setPhoto(src); }
}
$('doors').addEventListener('scroll', () => { clearTimeout(focusDoor.timer); focusDoor.timer = setTimeout(focusDoor, 60); }, { passive: true });

// ---- home: "Dig fun fact". One true, sourced thing about music the listener likes: from their past digs when there
// are some, otherwise searched fresh about one of their favourite artists (once a day).
async function renderFunFact() {
  const card = $('funfact'), today = new Date().toDateString();
  let fact = null;
  try { const kept = JSON.parse(localStorage.getItem('dig-daily-' + LANG) || 'null'); if (kept && kept.day === today) fact = kept.fact; } catch { /* none */ }
  if (!fact) { // today's fact is chosen once: from a past dig if there is one, otherwise searched about something the listener likes
    let facts = []; try { facts = JSON.parse(localStorage.getItem('dig-facts') || '[]').filter(f => f.lang === LANG); } catch { /* none */ }
    const sourced = facts.filter(f => f.source); if (sourced.length) facts = sourced; // prefer facts that have a source
    if (facts.length) fact = { ...facts[Math.floor(Math.random() * Math.min(facts.length, 12))], from: 'digs' };
    else try { // never used Dig: a fact about a favourite artist, or about the featured song when there are no favourites yet
      const artist = favourites.length ? favourites[Math.floor(Math.random() * Math.min(favourites.length, 5))] : PINNED.artist;
      const a = await post('/api/dig/ask', { subject: `the artist ${artist}`, question: 'What is one surprising, well-documented fact about this artist or one of their best-known songs or albums?', language: LANG });
      fact = { headline: a.headline, text: a.text, artist, title: '', photo: doorArtists.find(x => same(x.name, artist))?.photo || '', source: (a.sources || [])[0], from: !favourites.length ? 'new' : listenerLines ? 'history' : 'likes' };
    } catch { /* no fact today */ }
    if (fact) try { localStorage.setItem('dig-daily-' + LANG, JSON.stringify({ day: today, fact })); } catch { /* not kept */ }
  }
  if (!fact) { // nothing could be found (no search available): the card still invites a first dig, and is not kept for the day
    const song = nowPlaying || { title: PINNED.title, artist: PINNED.artist };
    $('ff-why').textContent = 'New'; $('ff-title').textContent = 'Every song has a story. Tap to dig one.'; $('ff-who').textContent = `${song.artist} · ${song.title}`;
    const face = doorArtists.find(x => same(x.name, song.artist))?.photo || song.cover || ''; if (face) $('ff-img').src = face; $('ff-img').hidden = !face;
    card.onclick = () => startDig(`${song.title} by ${song.artist}`); card.hidden = false; return;
  }
  $('ff-why').textContent = fact.from === 'digs' ? 'From your digs' : fact.from === 'history' ? 'From your history' : fact.from === 'new' ? 'Start here' : 'From your likes';
  $('ff-title').textContent = fact.headline; $('ff-who').textContent = [fact.artist, fact.title].filter(Boolean).join(' · ');
  if (fact.photo) $('ff-img').src = fact.photo; $('ff-img').hidden = !fact.photo;
  card.onclick = () => startDig(fact.title ? `${fact.title} by ${fact.artist}` : fact.artist); // the story is inside
  card.hidden = false;
}

// ---- home: the listener's artists and songs, a player bar, and the Dig button on the playing song ----
async function loadHome() {
  let artists = [];
  try {
    const data = await gql(`query DigHome { me { favorites { artists { edges { node { id name picture { urls(pictureRequest: { width: 300, height: 300 }) } topTracks(first: 2) { edges { node { ${TRACK_FIELDS} } } } } } } } } }`);
    artists = (data.me?.favorites?.artists?.edges || []).map(e => e.node).slice(0, 8);
    favourites = artists.map(a => a.name);
  } catch { /* shown as empty below */ }
  const row = $('home-artists'); row.replaceChildren();
  const songs = [];
  for (const a of artists) {
    const tracks = (a.topTracks?.edges || []).map(e => ({ id: String(e.node.id), title: e.node.title, artist: a.name, cover: first(e.node.album?.cover?.urls) || '' }));
    songs.push(...tracks);
    const card = el('button', 'h-artist'), img = el('img'); img.alt = ''; const src = first(a.picture?.urls); if (src) img.src = src;
    card.append(img, document.createTextNode(a.name)); card.onclick = () => { if (tracks[0]) playSong(tracks[0]); };
    row.append(card);
  }
  if (!artists.length) row.append(el('p', 'hint dark', 'No favourite artists on this account yet.'));
  // The demo song is pinned first, so it is one tap away: the Jul tile and "Favourite tracks" both play it.
  try {
    const d = await gql('query DigPinned($q: String!) { search(query: $q) { results { tracks(first: 4) { edges { node { id title contributors { edges { node { ... on Artist { name } } } } album { cover { urls(pictureRequest: { width: 500, height: 500 }) } } } } } } } }', { q: PINNED.title });
    const hit = (d.search?.results?.tracks?.edges || []).map(e => e.node).find(t => same(t.title, PINNED.title) && (t.contributors?.edges || []).some(c => same(c.node?.name, PINNED.artist)));
    if (hit) songs.unshift({ id: String(hit.id), title: hit.title, artist: PINNED.artist, cover: first(hit.album?.cover?.urls) || '' });
  } catch { /* the favourites are shown without it */ }
  const tiles = $('m-tiles'); tiles.replaceChildren();
  const tile = (label, src, round, onclick) => {
    const b = el('button', 'm-tile' + (round ? ' round' : ''));
    if (src) { const img = el('img'); img.alt = ''; img.src = src; b.append(img); } else b.append(el('span', 'heart'));
    b.append(el('b', '', label)); b.onclick = onclick; tiles.append(b);
  };
  tile('Favourite tracks', '', false, () => { if (songs[0]) playSong(songs[0]); });
  artists.slice(0, 3).forEach(a => tile(a.name, first(a.picture?.urls), true, () => { const s = songs.find(x => x.artist === a.name); if (s) playSong(s); }));
  songs.filter((s, i) => i % 2 === 1).slice(0, 4).forEach(s => tile(s.title, s.cover, false, () => playSong(s)));
  const list = $('home-tracks'); list.replaceChildren();
  for (const song of songs.slice(0, 12)) {
    const item = el('button', 'h-track'), img = el('img'), text = el('div'); item.dataset.id = song.id; img.alt = ''; if (song.cover) img.src = song.cover;
    text.append(el('b', '', song.title), el('span', '', song.artist)); item.append(img, text, el('i', '', '▶'));
    item.onclick = () => playSong(song); list.append(item);
  }
  if (!songs.length) list.append(el('p', 'hint dark', 'No songs to show yet. Use Dig in the menu to start from any artist.'));
}
function togglePlay() {
  if (playback === 'sdk' && player) { if (isPlaying) player.pause(); else player.play(); }
  else if (playback === 'preview') { if (clip.paused) clip.play().catch(() => {}); else clip.pause(); }
}
function digNow() { if (nowPlaying) startDig(`${nowPlaying.title} by ${nowPlaying.artist}`, false, nowPlaying); }
for (const id of ['pb-toggle', 'm-toggle', 'fp-toggle']) $(id).onclick = togglePlay;
for (const id of ['pb-dig', 'm-dig', 'fp-dig']) $(id).onclick = digNow;
$('m-open').onclick = () => show('player');   // the mini player opens the full-screen player
$('pb-cover').onclick = () => { if (nowPlaying) show('player'); };
$('fp-down').onclick = () => show('home');
function drawMini(now) { // the small equalizer inside the Dig button
  const canvas = $('pb-eq'), w = canvas.clientWidth, h = canvas.clientHeight;
  if (w && h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), ctx = canvas.getContext('2d'), t = still ? 1 : now / 1000;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#fff';
    for (let i = 0; i < 6; i += 1) {
      const height = isPlaying ? h * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 5 + i * 1.1))) : 6;
      ctx.beginPath(); ctx.ellipse(i * 8 + 3, h / 2, 3, height / 2, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (!still) requestAnimationFrame(drawMini);
}

$('own').addEventListener('submit', event => { event.preventDefault(); const v = $('own-input').value.trim(); if (v) { $('own-input').value = ''; startDig(v); } });

// ---- the guide: the team's personas, or a custom one ----
// One line in each guide's own way of speaking. Written by hand and free of facts, so nothing can be invented;
// the same line is read aloud by "Hear the voice".
const SAMPLES = {
  culture_guide_interviewer: 'What pulled you to this song? Let’s find where it comes from.',
  music_professor: 'Listen to the rhythm. I’ll show you where it was born.',
  music_dj: 'You like this one? Stay with me. The next one is even better!',
  music_journalist: 'Every song has a reason it exists. I’ll tell you.',
};
const SAMPLES_FR = {
  culture_guide_interviewer: 'Qu’est-ce qui t’a attiré dans ce titre ? Allons voir d’où il vient.',
  music_professor: 'Écoute le rythme. Je vais te montrer où il est né.',
  music_dj: 'Tu aimes celui-là ? Attends le suivant. Même énergie !',
  music_journalist: 'Chaque chanson a une raison d’exister. Je te la raconte.',
};
// The voices that sounded most human when we compared them: two per language, shared between the guides.
const VOICES = { // one voice per guide, so they do not all sound alike: culture guide, professor, DJ, journalist
  en: { culture: 'Bla6SbVMczYnOhfK', professor: 'So1JQqkLvBzUhTIP', dj: '2rvLkgYrTjtRKncj', journalist: 'A255XGZGUmCRQF3X' },   // Marlowe, Lydia, Warren, Jasper
  fr: { culture: '0fvH6XAKvA748v2v', professor: 'p1fSBpcmVWngBqVd', dj: '0LMAi0x_YVG_GLeM', journalist: 'F7Iib4MAyHIRed0x' } };  // Tiphaine, Manon, Adrien, Armand
const VOICE_NAMES = { Bla6SbVMczYnOhfK: 'Marlowe', So1JQqkLvBzUhTIP: 'Lydia', '2rvLkgYrTjtRKncj': 'Warren', A255XGZGUmCRQF3X: 'Jasper', '0fvH6XAKvA748v2v': 'Tiphaine', p1fSBpcmVWngBqVd: 'Manon', '0LMAi0x_YVG_GLeM': 'Adrien', F7Iib4MAyHIRed0x: 'Armand' };
const designed = {}; // custom guides: the voice the server designed for each one, per language
const voiceFor = key => (designed[key] && (designed[key][LANG] || designed[key].en)) || VOICES[LANG][/professor/.test(key || '') ? 'professor' : /dj/.test(key || '') ? 'dj' : /journalist/.test(key || '') ? 'journalist' : 'culture'];
let guideKey = '', guideVoice = ''; // guideVoice: the chosen guide's name, tone and style, sent with every search
// Speech sounds human when it breathes: a short pause after each sentence.
const withPauses = text => String(text || '').replace(/([.!?…])\s+(?=\S)/g, '$1 <break time="0.25s" /> ');
const sampleFor = (key, p) => (LANG === 'fr' && SAMPLES_FR[key]) || (LANG === 'fr' && 'Choisis-moi, je te raconte l’histoire à ma façon.') || SAMPLES[key] || 'Pick me, and I’ll tell you the story my way.';
let sampling = null;
async function loadPersonas() {
  try {
    const reply = await originalFetch('/api/persona', { credentials: 'same-origin' }); const data = await reply.json();
    const list = $('personas'); list.replaceChildren();
    for (const [index, [key, p]] of Object.entries(data.personas || {}).entries()) {
      if (key.startsWith('custom_') && p.voiceIds) { designed[key] = p.voiceIds; for (const lang of Object.keys(p.voiceIds)) VOICE_NAMES[p.voiceIds[lang]] = p.voices?.[lang] || ''; }
      const card = el('article', 'persona tone' + (index % 4)); card.setAttribute('aria-pressed', String(key === data.selected));
      const line = sampleFor(key, p), hear = el('button', 'hear-voice', '▶ Hear the voice'), choose = el('button', 'choose', key === data.selected ? '✓ Your guide' : 'Choose');
      const buttons = el('div', 'persona-row'); buttons.append(hear, choose);
      card.append(el('small', '', 'Voice: ' + (VOICE_NAMES[voiceFor(key)] || p.voices?.[LANG] || p.voices?.en || '…')), el('b', '', p.name || key), el('q', '', line), el('span', '', p.ideal_for || p.role || ''), buttons);
      hear.onclick = async () => {
        if (sampling === hear) { stopVoice(); return; } // tap again to stop
        if (sampling) sampling.textContent = '▶ Hear the voice';
        sampling = hear; hear.textContent = '■ Stop'; audioReady();
        await speak(line, voiceFor(key));
        if (sampling === hear) { sampling = null; hear.textContent = '▶ Hear the voice'; }
      };
      choose.onclick = async () => { stopVoice(); try { await post('/api/persona', { persona: key }); await loadPersonas(); show('start'); } catch { note('Could not change the guide.'); } };
      list.append(card);
      if (key === data.selected) { dig.guide = p.name || key; guideKey = key; $('guide-name').textContent = dig.guide;
        guideVoice = `${p.name || key}: ${[].concat(p.tone || []).join(', ')}. ${p.style || ''}`.slice(0, 290); }
    }
  } catch { $('guide-name').textContent = 'default'; }
  guideFocus = null; if (view === 'guide') shapeGuides();
  renderFlows();
}
$('guide-open').onclick = () => { audioReady(); show('guide'); setTimeout(() => { // open on the current guide, centred
  const mine = $('personas').querySelector('[aria-pressed="true"]'); if (mine) mine.scrollIntoView({ inline: 'center', block: 'nearest' });
  shapeGuides(); }, 60); };
// Guide carousel: cards compress and turn away as they leave the centre, and the one that stays in the middle
// for two seconds introduces itself in its own voice.
let guideFocus = null, guideTimer = 0, guideFrame = 0, guideScrolled = false;
function shapeGuides() {
  const row = $('personas'), cards = [...row.querySelectorAll('.persona')]; if (!cards.length) return;
  const box = row.getBoundingClientRect(), mid = box.left + box.width / 2;
  let best = null, gap = Infinity;
  for (const card of cards) {
    const r = card.getBoundingClientRect(), d = (r.left + r.width / 2 - mid) / r.width, a = Math.min(1.4, Math.abs(d)); // 0 in the centre, 1 one card away
    card.style.transform = `perspective(900px) translateX(${-d * 18}px) rotateY(${-d * 26}deg) scale(${1 - a * .16}, ${1 - a * .1})`;
    card.style.opacity = String(1 - a * .5); card.style.zIndex = String(10 - Math.round(a * 5));
    if (Math.abs(d) < gap) { gap = Math.abs(d); best = card; }
  }
  if (best === guideFocus) return;
  for (const card of cards) card.classList.toggle('on', card === best);
  guideFocus = best; clearTimeout(guideTimer); if (sampling) stopVoice();
  if (guideScrolled) guideTimer = setTimeout(() => { // it stayed in the middle: let it speak
    if (view === 'guide' && guideFocus === best && !sampling) best.querySelector('.hear-voice')?.click();
  }, 2000);
}
$('personas').addEventListener('scroll', () => { guideScrolled = true; cancelAnimationFrame(guideFrame); guideFrame = requestAnimationFrame(shapeGuides); }, { passive: true });
$('custom').addEventListener('submit', async event => {
  event.preventDefault(); const description = $('custom-input').value.trim(); if (description.length < 3) return;
  const button = $('custom').querySelector('button'), hint = $('custom-hint');
  button.disabled = true; button.textContent = 'Creating…'; hint.textContent = ''; // progress shows on the button, not in a banner
  try { await post('/api/persona/custom', { description }); $('custom-input').value = ''; await loadPersonas(); show('start'); }
  catch (error) { hint.textContent = WHY[error.message] || 'That guide could not be created. Try describing it in other words.'; }
  button.disabled = false; button.textContent = 'Create';
});

// ---- French ----
// The interface is written in English. When French is chosen, every piece of text that appears is looked up here.
const FR = {
  'Home': 'Accueil', 'Explore': 'Explorer', 'Library': 'Bibliothèque', 'Search': 'Recherche', 'More than streaming': 'Plus que du streaming',
  'New': 'Nouveau', 'Continue your dig': 'Continue ton dig', 'Continue': 'Continuer', 'Your favourite artists': 'Tes artistes préférés', 'From your artists': 'De tes artistes',
  'Favourite tracks': 'Coups de cœur', 'Choose a song to play': 'Choisis un titre', 'Now playing': 'En écoute', 'Lyrics': 'Paroles',
  'Tap': 'Touche', 'on the cover to hear the story behind this song': 'sur la pochette pour découvrir l’histoire de ce titre',
  'Talk to your guide': 'Parle à ton guide', 'ask out loud or type': 'à voix haute ou au clavier', 'Another song': 'Un autre titre', 'follow the music': 'suis la musique',
  'Share': 'Partager', 'what a friend sees': 'ce que voit un ami', 'Next': 'Ensuite', 'Swipe up': 'Glisse vers le haut', 'More of the story': 'La suite de l’histoire',
  'End dig': 'Terminer', '🎙 Talk live': '🎙 En direct', '● Live · tap to stop': '● En direct · arrêter', 'Back to the reel': 'Retour aux cartes', 'Back to cards': 'Retour aux cartes',
  'Try again': 'Réessayer', 'ask the guide once more': 'redemande au guide', 'Your guide is finding where to begin…': 'Ton guide cherche par où commencer…',
  'Digging…': 'On creuse…', 'Digging deeper…': 'On creuse plus loin…', 'Following the music…': 'On suit la musique…', 'Asking your guide…': 'On demande à ton guide…',
  'Your guide is not answering': 'Ton guide ne répond pas', 'Listening… just talk.': 'J’écoute… parle.', 'Starting the microphone…': 'Activation du micro…',
  'Your guide is speaking. Just talk to interrupt.': 'Ton guide parle. Parle pour l’interrompre.', 'Go on…': 'Vas-y…', 'Guide’s voice off. Read the answers, and keep talking.': 'Voix du guide coupée. Lis les réponses, et continue à parler.', 'Guide’s voice on.': 'Voix du guide activée.', 'My Flow': 'Mon Flow', 'Love': 'Love', 'Workout': 'Sport', 'Happy': 'Bonne humeur', 'Chill': 'Chill', 'Party': 'Soirée', 'Discovery': 'Découverte', 'Library': 'Bibliothèque', 'Focus': 'Concentration', 'Tune it to your Flow': 'Accorde-le à ton Flow', '· Flow:': '· Flow :', 'Daily Dig': 'Le Dig du jour', 'From your digs': 'Tiré de tes digs', 'From your likes': 'D’après tes favoris', 'From your history': 'D’après ton historique', 'Start here': 'Commence ici', 'Every song has a story. Tap to dig one.': 'Chaque titre a une histoire. Touche pour creuser.', 'Mute mic': 'Couper le micro', 'Unmute mic': 'Réactiver le micro', 'Microphone off. Hold the mic to talk, or type.': 'Micro coupé. Maintiens le micro pour parler, ou écris.', 'Listening… just talk, or hold the mic.': 'J’écoute… parle, ou maintiens le micro.', 'Ask': 'Demander',
  'Sent to your friend ✓': 'Envoyé à ton ami ✓', 'Delivered ✓': 'Distribué ✓', 'Cancel': 'Annuler', 'New Message': 'Nouveau message', 'To:': 'À :', 'Copy link': 'Copier le lien', 'More': 'Plus', 'A dig from a friend': 'Un dig envoyé par un ami', 'Dig further from here': 'Creuser à partir d’ici',
  'Made with DeezerDig · Don’t just listen. Dig.': 'Fait avec DeezerDig · N’écoute pas seulement. Creuse.', '▶ Hear the summary': '▶ Écouter le résumé', '■ Stop': '■ Arrêter',
  'Your dig': 'Ton dig', 'Your dig playlist': 'Ta playlist de dig', 'See what a friend receives': 'Voir ce que reçoit un ami', 'Save as Deezer playlist': 'Enregistrer en playlist Deezer', 'Start another dig': 'Nouveau dig', 'Back to Deezer': 'Retour à Deezer',
  'I looked at your music': 'J’ai regardé ta musique', 'Where do we': 'Par où on', 'start digging?': 'commence ?', 'Dig from here →': 'Creuser ici →', 'From your favourites': 'Dans tes favoris',
  'Artist': 'Artiste', 'Scene': 'Scène', 'Era': 'Époque', 'The song': 'Le titre', 'The scene': 'La scène', 'The era': 'L’époque', 'The sound': 'Le son', 'The look': 'Le style', 'The ripple': 'L’héritage', 'Next stop': 'Étape suivante', 'In their words': 'Dans ses mots', 'Your guide:': 'Ton guide :', '· change': '· changer',
  'Pick your': 'Choisis ton', '▶ Hear the voice': '▶ Écouter la voix', 'Choose': 'Choisir', '✓ Your guide': '✓ Ton guide', 'Create': 'Créer', '← Back': '← Retour', 'Creating…': 'Création…',
  'Don’t just listen.': 'N’écoute pas seulement.', 'Dig.': 'Creuse.', 'Connect Deezer': 'Connecter Deezer',
  'The AI service has reached its usage limit and is not answering. Try again later.': 'Le service d’IA a atteint sa limite et ne répond pas. Réessaie plus tard.',
  'The guide could not start.': 'Le guide n’a pas pu démarrer.', 'No audio for this song, but the story goes on.': 'Pas de son pour ce titre, mais l’histoire continue.',
  'Playback is not available for this track.': 'Lecture indisponible pour ce titre.', 'Ask anything…': 'Pose ta question…',
  'Or describe your own…': 'Décris le tien…', 'Ask your guide anything…': 'Demande ce que tu veux à ton guide…', 'Artists, tracks, podcasts…': 'Artistes, titres, podcasts…',
};
const FR_RULES = [
  [/^Because you listen to (.+)$/, 'Parce que tu écoutes $1'], [/^Because you like (.+)$/, 'Parce que tu aimes $1'], [/^(The song|The scene|The era|The sound|The look|The ripple|In their words) · (.+)$/, (m, lens, rest) => `${FR[lens]} · ${rest}`], [/^(.+) · you stopped here$/, '$1 · tu t’es arrêté ici'], [/^Voice: (.+)$/, 'Voix : $1'],
  [/^Your dig · stop (\d+)$/, 'Ton dig · étape $1'], [/^You asked · (.+)$/, 'Ta question · $1'], [/^Digging (.+)$/, 'On creuse $1'],
  [/^(\d+) songs? · (\d+) stops? · with (.+)$/, '$1 titre(s) · $2 étape(s) · avec $3'],
];
function french(text) {
  const core = text.trim(); if (!core) return text;
  let out = FR[core];
  if (!out) for (const [rule, to] of FR_RULES) if (rule.test(core)) { out = core.replace(rule, to); break; }
  return out ? text.replace(core, out) : text;
}
function frenchIn(node) {
  if (node.nodeType === 3) { const to = french(node.nodeValue); if (to !== node.nodeValue) node.nodeValue = to; return; }
  if (node.nodeType !== 1 || node.tagName === 'SCRIPT' || node.tagName === 'STYLE') return;
  if (node.placeholder) { const to = french(node.placeholder); if (to !== node.placeholder) node.placeholder = to; }
  for (const child of node.childNodes) frenchIn(child);
}
if (LANG === 'fr') {
  document.documentElement.lang = 'fr'; frenchIn(document.body);
  new MutationObserver(changes => { for (const c of changes) { if (c.type === 'characterData') frenchIn(c.target); else for (const n of c.addedNodes) frenchIn(n); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
}

// ---- boot ----
async function boot() {
  const response = await originalFetch('/api/session');
  if (!response.ok) throw new Error('request_failed');
  session = await response.json(); $('csrf').value = session.csrf;
  if (!session.authenticated) {
    $('login').hidden = false; $('login-btn').disabled = !session.configured;
    $('login-status').textContent = session.configured ? 'Connect the Deezer account, then come back to localhost:3000/dig.' : 'DEEZER_CLIENT_ID is missing in .env.';
    return;
  }
  $('app').hidden = false; show('home'); requestAnimationFrame(drawEq); requestAnimationFrame(drawMini);
  await Promise.all([loadHome(), loadDoors(), loadPersonas()]);
  if (view === 'home') renderFunFact(); // now that the favourites are known
  if (location.hash === '#friend') setTimeout(openFromFriend, 1300); // let the Deezer home show for a moment first
}
boot().catch(() => { $('login').hidden = false; $('login-status').textContent = 'Could not reach the local server.'; });
