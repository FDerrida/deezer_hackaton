'use strict';
// DeezerDig: tap Dig on a song, the artist fills the screen, and a live guide tells the story behind the music.
// The guide (Gemini) and its voice (Gradium) are the team's services; the music is Deezer's player.
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const originalFetch = window.fetch.bind(window);
const first = v => Array.isArray(v) ? v[0] : v;
const wait = ms => new Promise(r => setTimeout(r, ms));
let session, view = '', busy = false, soundOn = true;
const dig = { start: '', cards: [], at: 0, seed: null, guide: '' };

// What we ask of the guide for this experience (the team's guide reads this as listener notes).
const NOTES = start => `This is DeezerDig. The listener tapped "Dig" on: ${start}.
You are their source for hot culture gossip about music: the feud, the diss track, the chart battle, the stolen sample, the label fight, the night it all changed. Tell it like a tidbit a friend cannot wait to share: punchy, a little cheeky, straight to the juicy part. No history-lesson tone.
FORMAT, every turn: "HEADLINE: " + a tabloid-style headline of at most seven words (no quotes, no full stop) + " || " + at most two short sentences on ONE surprising fact + one short teasing question.
The gossip must be TRUE and publicly documented (interviews, releases, charts, credits). Never invent sessions, lawsuits, feuds, dates or quotes. If you know no documented story about this exact song, say so briefly and tell a famous documented story from its genre, scene or influences. No rumours about private life, health or relationships.
Start by putting ONE song by or closely connected to ${start} in "play".
On "Go deeper": same song, another juicy layer, no new song.
On "Another song": move to ONE connected song (sample, influence, rival, collaborator) and put it in "play".`;
// The server refuses notes over 1500 characters; keep this text under about 1350 to leave room for the song name.

let favourites = [];
function notesFor(start) { // adds the listener's favourite artists when the server's 1500-character limit allows
  const base = NOTES(start), names = favourites.filter(n => !start.includes(n)).slice(0, 5).join(', ');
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
  $('end').hidden = !inStory; $('sound').hidden = !inStory; $('now').hidden = !dig.cards.length || next === 'start' || next === 'guide';
  if (next === 'home') { stopVoice(); renderWelcome(); }
  $('trail').textContent = inStory && dig.cards.length ? `Your dig · stop ${dig.at + 1}` : '';
  if (next === 'guide') setPhoto('');
  $('app').classList.toggle('soft', next === 'start' || next === 'guide'); // photo becomes a soft glow behind glass
  if (next === 'start') { focusDoor.last = ''; setTimeout(focusDoor, 50); }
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
}
clip.addEventListener('timeupdate', () => { if (playback === 'preview') setProgress(clip.currentTime, clip.duration || 30); });
for (const name of ['playing', 'pause']) clip.addEventListener(name, () => { if (playback === 'preview') setPlaying(!clip.paused); });
const VOLUME = 0.6, DUCKED = 0.1, TALK_VOLUME = 0.05;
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
  instance.subscribeOnPlayerError(() => note('Playback is not available for this track.'));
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
function volume(level) { if (player) player.setVolume(soundOn ? level : 0); clip.volume = soundOn ? level : 0; }
function duck(on) { volume(on ? DUCKED : talk ? TALK_VOLUME : VOLUME); } // in talk mode the music stays low
function stopMusic() { if (player && playback === 'sdk') player.pause(); clip.pause(); }
async function playSong(song) {
  stopMusic(); playback = ''; nowPlaying = song;
  $('pb-title').textContent = song.title; $('pb-artist').textContent = song.artist; if (song.cover) $('pb-cover').src = song.cover;
  for (const id of ['m-title', 'fp-title', 'fp-head-title']) $(id).textContent = song.title;
  for (const id of ['m-artist', 'fp-artist']) $(id).textContent = song.artist;
  if (song.cover) { $('fp-cover').src = song.cover; $('fp-bg').src = song.cover; }
  $('m-mini').hidden = false;
  $('pb-toggle').disabled = false; $('pb-dig').disabled = false;
  for (const row of document.querySelectorAll('.h-track')) row.classList.toggle('on', row.dataset.id === song.id);
  try {
    if (!song.id) throw new Error('no_id');
    const p = await ensurePlayer();
    p.queueList.setQueue([Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, String(song.id)), new StreamContext(String(song.id), PlayableType.TRACK.name), ListenType.MOD)]);
    playback = 'sdk'; duck(!!finishVoice); await p.play();
  } catch {
    if (!song.preview && song.id) { try { const r = await originalFetch('/api/preview/' + encodeURIComponent(song.id), { credentials: 'same-origin' }); const d = await r.json(); if (r.ok) song.preview = d.preview; } catch { /* no preview */ } }
    if (!song.preview) { note('No audio for this song, but the story goes on.'); return; }
    clip.src = song.preview; playback = 'preview'; duck(!!finishVoice);
    clip.play().catch(() => note('Tap the screen once to start the sound.'));
  }
  if (song.id && !song.bpm) gql('query DigBpm($id: String!) { track(trackId: $id) { bpm } }', { id: String(song.id) }).then(d => { song.bpm = Number(d.track?.bpm) || 0; }).catch(() => {});
}

// ---- the guide's voice (Gradium, through the local server, so the equalizer can follow it) ----
let actx = null, analyser = null, levels = null, voiceSource = null, voiceRun = 0, finishVoice = null;
function audioReady() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.72;
    levels = new Uint8Array(analyser.frequencyBinCount);
    const gain = actx.createGain(); gain.gain.value = 1; analyser.connect(gain); gain.connect(actx.destination); analyser._gain = gain;
  }
  if (actx.state === 'suspended') actx.resume();
}
function stopVoice() {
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
async function micStart() {
  if (micOn) return true;
  if (!window.VoiceEngine || !navigator.mediaDevices) { $('hear').textContent = 'Voice is not available here. Type your question.'; return false; }
  audioReady();
  const fresh = new VoiceEngine({ post: enginePost,
    onPartial: text => { $('hear').textContent = '“' + text + '”'; },
    onUtterance: text => { $('hear').textContent = ''; tell(text, text, 'Asking your guide…'); },
    onError: () => { note('The microphone connection dropped. You can still type.'); micStop(); } });
  fresh.ctx = actx; fresh.output = analyser; // share our audio graph, so the equalizer follows the voice
  $('hear').textContent = 'Starting the microphone…';
  try { await fresh.start('en'); engine = fresh; micOn = true; $('hear').textContent = 'Listening… just talk.'; return true; }
  catch { $('hear').textContent = 'Microphone not available. Type your question instead.'; return false; }
}
function micStop() { // like engine.stop(), but keeps our shared audio context open
  const e = engine; engine = null; micOn = false; if (!e) return;
  e.running = false; e.clearWords(); e.stopSpeaking();
  try { if (e.stt) e.stt.close(); } catch { /* closed */ }
  if (e.stream) e.stream.getTracks().forEach(track => track.stop());
  e.sttReady = false; $('hear').textContent = '';
}
async function speak(text) {
  stopVoice();
  if (!soundOn || !text) return;
  const run = voiceRun; audioReady();
  if (engine && micOn) { // streamed voice; the listener can interrupt just by talking
    finishVoice = () => {}; duck(true);
    const ready = engine.openSpeech();
    engine.bargeIn(text, () => { if (engine) engine.stopSpeaking(); $('hear').textContent = 'Go on…'; });
    $('hear').textContent = 'Your guide is speaking. Just talk to interrupt.';
    try { await engine.speak(text, ready); } catch { /* the text is on screen */ }
    if (run !== voiceRun) return;
    finishVoice = null; duck(false);
    if (engine) { if (engine.mode === 'bargein') engine.mute(false); if (!engine.words.length) $('hear').textContent = 'Listening… just talk.'; }
    return;
  }
  try {
    const reply = await originalFetch('/api/voice/speak', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify({ text }) });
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
  if (headline && headline === headline.toUpperCase()) headline = headline.toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()); // not shouting
  if (!body) { body = headline; headline = ''; }
  let photo = song?.photo || '';
  if (song) { // a different picture on each card about the same artist
    const gallery = await artistGallery(song.artist), used = dig.cards.filter(c => c.artist === song.artist).map(c => c.photo);
    photo = gallery.find(url => !used.includes(url) && (used.length || url !== song.cover)) || gallery[used.length % (gallery.length || 1)] || photo;
  }
  return { text: body, headline, title: song ? song.title : dig.start, artist: song?.artist || '', photo,
    reason: song !== last ? (song?.reason || '') : '', asked: asked || '', song, end: !!turn.end };
}
function renderDots() {
  const count = shared ? sharedCount : dig.cards.length;
  $('dots').replaceChildren(...Array.from({ length: count }, (_, i) => el('i', i <= dig.at ? 'on' : '')));
}
function renderCard(index, back) {
  dig.at = index; if (!shared) seen = Math.max(seen, index);
  const card = dig.cards[index];
  $('kicker').textContent = card.asked ? `You asked · ${card.asked}` : card.headline ? [card.artist, card.title].filter(Boolean).join(' · ') : (card.artist || 'Your guide');
  $('title').textContent = card.headline || card.title; $('title').classList.toggle('news', !!card.headline); $('text').textContent = shared ? firstSentence(card.text) : card.text; $('reason').textContent = card.reason || '';
  const copy = $('copy'); copy.classList.remove('in', 'back'); void copy.offsetWidth; copy.classList.add('in'); if (back) copy.classList.add('back');
  renderDots();
  $('trail').textContent = shared ? `A dig from a friend · ${index + 1} of ${sharedCount}` : `Your dig · stop ${index + 1}`;
  $('swipe').textContent = shared && index === sharedCount - 1 ? 'That is the whole dig' : 'Swipe up for more';
  if (card.photo) setPhoto(card.photo);
  if (card.song) { $('now').textContent = `♪ ${card.song.title} · ${card.song.artist}`; $('now').hidden = false; if (card.song !== nowPlaying) playSong(card.song); }
  if (shared) return;
  saveMemory();
  if (talk) speak(card.text); else stopVoice();
  ensureAhead();
}
let aheadFails = 0;
const BATCH = 'Go deeper on this: give me the next THREE layers of the story, each a different angle. Write each one in the usual format (HEADLINE: … || …), and put a line with only ### between them. Same song, no new song.';
function ensureAhead() { // keeps writing cards until four unread ones are waiting, so a swipe never waits
  const lastCard = dig.cards[dig.cards.length - 1];
  if (shared || aheadPending || view !== 'story' || !lastCard || lastCard.end || dig.cards.length >= MAX_CARDS || dig.cards.length - 1 - dig.at >= AHEAD) return;
  aheadPending = true; const mine = epoch;
  // one card per request: the guide answers a single card in a few seconds, and ignores requests for several at once
  guideCall('/api/voice/reply', { text: 'Go deeper on this, from a new angle.' }).then(async turn => {
    const parts = String(turn.reply || '').split(/\s*#{3,}\s*/).map(part => part.trim()).filter(part => part.length > 20).slice(0, 4);
    if (!parts.length) parts.push(turn.reply);
    for (const [i, part] of parts.entries()) {
      const card = await makeCard({ ...turn, reply: part, play: i ? [] : turn.play, end: turn.end && i === parts.length - 1 });
      if (mine !== epoch) { aheadPending = false; return; }
      dig.cards.push(card);
      if (waiting) { waiting = false; setBusy(false); renderCard(dig.at + 1); } else renderDots();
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
  try {
    const card = await makeCard(await guideCall('/api/voice/reply', { text }), asked);
    if (mine !== epoch) return;
    dig.cards.push(card); setBusy(false); renderCard(dig.cards.length - 1);
  } catch (error) { if (mine !== epoch) return; setBusy(false); note('The guide did not answer. Try again.'); renderCard(dig.at); }
}
function setTalk(on, quiet) {
  talk = on; $('v-story').classList.toggle('talking', on);
  $('talk-label').textContent = on ? 'Back to the reel' : 'Talk to your guide';
  $('sound').textContent = on ? '● Live · tap to stop' : '🎙 Talk live'; $('sound').classList.toggle('live', on);
  if (!on) { stopVoice(); micStop(); duck(false); return; }
  audioReady(); duck(false);
  micStart().then(() => { if (talk && !quiet && !busy && dig.cards[dig.at]) speak(dig.cards[dig.at].text); });
}
async function startDig(start, resume, seed) {
  if (busy) return;
  audioReady(); stopVoice(); if (!seed) stopMusic();
  epoch += 1; const mine = epoch; shared = false; waiting = false; seen = 0; aheadPending = false;
  Object.assign(dig, { start, cards: [], at: 0, seed: seed || null });
  $('v-story').classList.remove('shared'); setTalk(false);
  $('v-story').classList.remove('failed');
  show('story'); $('title').textContent = seed ? seed.title : start; $('text').textContent = 'Your guide is finding where to begin…'; $('reason').textContent = ''; $('dots').replaceChildren();
  setBusy(true, 'Digging…');
  if (seed) { seed.photo ||= await artistPhoto(seed.artist) || seed.cover; if (mine === epoch) setPhoto(seed.photo); }
  else artistPhoto(start).then(url => { if (url && mine === epoch && !dig.cards.length) setPhoto(url); });
  try {
    await guideCall('/api/voice/start', resume ? { mode: 'guide', language: 'en', resume: true } : { mode: 'guide', language: 'en', notes: notesFor(start) });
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
  if (view === 'shared') { sharedGo(sharedAt + by); return; }
  if (view !== 'story' || !dig.cards.length || busy) return;
  const to = dig.at + by, limit = shared ? sharedCount : dig.cards.length;
  if (to < 0) return;
  if (to < limit) { renderCard(to, by < 0); return; }
  if (shared) return;
  if (dig.cards[dig.at].end || dig.cards.length >= MAX_CARDS) { finish(); return; }
  waiting = true; setBusy(true, 'Digging deeper…'); ensureAhead();
}
$('talk').onclick = () => setTalk(!talk);
$('other').onclick = () => tell('Another song.', '', 'Following the music…');
$('ask').addEventListener('submit', event => {
  event.preventDefault(); const text = $('ask-input').value.trim(); if (!text) return;
  $('ask-input').value = ''; if (!talk) setTalk(true, true); tell(text, text, 'Asking your guide…');
});
// vertical gestures, as in short-video feeds
document.addEventListener('keydown', event => {
  if (view !== 'story' || event.target.tagName === 'INPUT') return;
  if (event.key === 'ArrowDown' || event.key === ' ') { event.preventDefault(); step(1); }
  if (event.key === 'ArrowUp') { event.preventDefault(); step(-1); }
  if (event.key === 'ArrowRight' && view === 'story') $('other').click();
});
let touch = null, wheelLock = 0;
const swiping = () => view === 'story' || view === 'shared';
document.addEventListener('pointerdown', event => { touch = swiping() && !event.target.closest('button, input, a') ? [event.clientX, event.clientY] : null; });
document.addEventListener('pointermove', event => { // act as soon as the finger has travelled, so a lost "up" event cannot swallow the swipe
  if (!touch) return;
  const dx = event.clientX - touch[0], dy = event.clientY - touch[1];
  if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) { touch = null; step(dy < 0 ? 1 : -1); }
  else if (dx < -70 && Math.abs(dx) > Math.abs(dy) && view === 'story') { touch = null; $('other').click(); }
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { touch = null; });
document.addEventListener('dragstart', event => { if (swiping()) event.preventDefault(); });
document.addEventListener('wheel', event => {
  if (!swiping()) return;
  event.preventDefault();
  if (Math.abs(event.deltaY) < 8 || performance.now() < wheelLock) return;
  wheelLock = performance.now() + 650; step(event.deltaY > 0 ? 1 : -1);
}, { passive: false });

// ---- the end of a dig: one card to keep, and the same reel for a friend ----
const songsSeen = () => dig.cards.slice(0, seen + 1).map(c => c.song).filter((s, i, all) => s && all.indexOf(s) === i);
function saveMemory() {
  const song = dig.cards[dig.at]?.song;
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
}
function finish() {
  if (shared) { closeShared(); return; }
  epoch += 1; waiting = false; setBusy(false); stopVoice(); stopMusic(); setTalk(false);
  if (!dig.cards.length) { show(dig.seed ? 'home' : 'start'); return; }
  chain.then(() => post('/api/voice/finish')).catch(() => {}); // the team's service stores the conversation, so it can be resumed
  $('recap-status').textContent = ''; $('save').disabled = false; $('save').textContent = 'Save as Deezer playlist';
  setPhoto(dig.cards[seen]?.photo || ''); renderRecap(); show('recap'); renderWelcome();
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
    block.append(el('b', '', card.headline || card.title), el('span', '', firstSentence(card.text)));
    block.onclick = () => sharedGo(i); return block;
  }));
  $('sh-covers').replaceChildren(...dig.cards.slice(0, sharedCount).map((card, i) => { const img = el('img'); img.alt = ''; img.dataset.at = i; img.src = card.song?.cover || card.photo || ''; return img; }));
  show('shared'); sharedGo(0);
}
function sharedGo(to) {
  if (to < 0 || to >= sharedCount) return;
  sharedAt = to; const card = dig.cards[to], blocks = [...$('sh-lines').children];
  blocks.forEach((block, i) => block.classList.toggle('on', i === to));
  blocks[to].scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('v-shared').style.setProperty('--c', SHARED_COLOURS[to % SHARED_COLOURS.length]);
  if (card.photo) $('sh-photo').src = card.photo;
  for (const img of $('sh-covers').children) img.classList.toggle('on', Number(img.dataset.at) === to);
  $('sh-artist').textContent = card.artist || 'A dig from a friend'; $('sh-song').textContent = card.song ? card.song.title : '';
  $('sh-count').textContent = `${to + 1} / ${sharedCount}`;
  if (card.song && card.song !== nowPlaying) playSong(card.song);
}
let sharedFrom = 'recap';
function closeShared() { shared = false; if (sharedFrom === 'story') { show('story'); renderCard(Math.min(dig.at, dig.cards.length - 1)); return; } stopMusic(); if (!dig.cards.length) { show('home'); return; } renderRecap(); show('recap'); }
$('sh-close').onclick = closeShared;
$('sh-further').onclick = () => { const song = dig.cards[sharedAt]?.song; shared = false; startDig(song ? `${song.title} by ${song.artist}` : dig.start, false, song || undefined); };
$('end').onclick = finish;
$('share').onclick = () => { sharedFrom = 'recap'; openShared(); };
$('share-now').onclick = () => { if (busy || !dig.cards.length) return; sharedFrom = 'story'; openShared(); };
$('further').onclick = () => { const song = dig.cards[dig.at]?.song; shared = false; $('end').textContent = 'End dig'; startDig(song ? `${song.title} by ${song.artist}` : dig.start, false, song || undefined); };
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
      const text = el('span', 'hr-text'); text.append(el('b', '', last.song.title), el('span', '', `${last.song.artist} · your dig stopped here`));
      button.replaceChildren(cover, text, el('i', '', 'Continue'));
      if (id === 'home-resume') $('home-resume-title').hidden = false;
    } else
    button.replaceChildren(el('small', '', 'Welcome back · your dig continues'), document.createTextNode(`Last time you stopped at ${last.song.title} by ${last.song.artist}. Pick it up →`));
    button.onclick = () => startDig(last.start || last.song.artist, true);
  }
}
async function loadDoors() {
  let artists = [];
  try {
    const data = await gql('query DigArtists { me { favorites { artists { edges { node { id name picture { urls(pictureRequest: { width: 1000, height: 1000 }) } } } } } } }');
    artists = (data.me?.favorites?.artists?.edges || []).map(e => e.node).slice(0, 6);
  } catch { /* handled below */ }
  const doors = $('doors'); doors.replaceChildren();
  for (const a of artists) {
    const door = el('button', 'door'), img = el('img'), label = el('span'); img.alt = ''; const src = first(a.picture?.urls); if (src) img.src = src;
    label.append(el('small', '', 'From your favourites'), el('b', '', a.name), el('i', '', 'Dig from here →')); door.append(img, label);
    door.onclick = () => startDig(a.name); doors.append(door);
  }
  if (!artists.length) doors.append(el('p', 'hint', 'I do not know your music yet. Name an artist below.'));
  focusDoor();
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
async function loadPersonas() {
  try {
    const reply = await originalFetch('/api/persona', { credentials: 'same-origin' }); const data = await reply.json();
    const list = $('personas'); list.replaceChildren();
    for (const [index, [key, p]] of Object.entries(data.personas || {}).entries()) {
      const card = el('button', 'persona tone' + (index % 4)); card.setAttribute('aria-pressed', String(key === data.selected));
      card.append(el('small', '', p.voices?.en ? 'Voice: ' + p.voices.en : 'Guide'), el('b', '', p.name || key), el('span', '', p.ideal_for || p.role || ''), el('i', '', key === data.selected ? '✓ Your guide' : 'Choose'));
      card.onclick = async () => { try { await post('/api/persona', { persona: key }); await loadPersonas(); show('start'); } catch { note('Could not change the guide.'); } };
      list.append(card);
      if (key === data.selected) { dig.guide = p.name || key; $('guide-name').textContent = dig.guide; }
    }
  } catch { $('guide-name').textContent = 'default'; }
}
$('guide-open').onclick = () => show('guide');
$('custom').addEventListener('submit', async event => {
  event.preventDefault(); const description = $('custom-input').value.trim(); if (description.length < 3) return;
  const button = $('custom').querySelector('button'), hint = $('custom-hint');
  button.disabled = true; button.textContent = 'Creating…'; hint.textContent = ''; // progress shows on the button, not in a banner
  try { await post('/api/persona/custom', { description }); $('custom-input').value = ''; await loadPersonas(); show('start'); }
  catch (error) { hint.textContent = WHY[error.message] || 'That guide could not be created. Try describing it in other words.'; }
  button.disabled = false; button.textContent = 'Create';
});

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
}
boot().catch(() => { $('login').hidden = false; $('login-status').textContent = 'Could not reach the local server.'; });
