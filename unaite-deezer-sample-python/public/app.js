'use strict';
// This UI is shared by the Python and TypeScript samples.
const $ = id => document.getElementById(id);
const originalFetch = window.fetch.bind(window);
let session, player, selectedTrack, sdkLoading, preparing = false;
const messages = {
  login_required: 'Connectez-vous à Deezer pour continuer.',
  refresh_failed: 'La session a expiré. Reconnectez-vous à Deezer.',
  configure_client_id: 'Renseignez DEEZER_CLIENT_ID dans .env, puis redémarrez.',
  graphql_failed: 'La requête Pipe a été refusée. Vérifiez scope=all et les droits du compte.',
  sdk_missing: 'Installez le SDK : npm run sdk:install, puis rechargez la page.',
  app_id_missing: 'Renseignez DEEZER_APP_ID dans .env, puis redémarrez.',
  playback_failed: 'Lecture indisponible. Vérifiez Premium, les droits du titre et votre connexion.',
  limited_permissions: 'Le compte connecté n’a pas les droits de lecture complets (Premium requis pour écouter).',
};
function fail(error) {
  // Upstream/SDK errors can contain credentials: only display known fixed messages.
  $('message').textContent = messages[error?.message] || 'La demande a échoué. Vérifiez votre connexion et réessayez.';
}
async function post(path, payload = {}) {
  const response = await originalFetch(path, {method: 'POST', credentials: 'same-origin',
    headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(payload)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'request_failed');
  return data;
}
async function gql(query, variables = {}) {
  const result = await post('/api/pipe', {query, variables});
  if (result.errors?.length || !result.data) {
    // GraphQL error messages are schema/validation text (the playground shows them too).
    const error = new Error('graphql_failed');
    error.detail = result.errors?.map(e => e.message).join(' | ') || 'no data returned';
    throw error;
  }
  return result.data;
}
// The published SDK has a fixed Pipe URL. Relay only that exact endpoint.
// Signed MP3 files use a second, strictly restricted local relay.
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === 'https://pipe.deezer.com/api') {
    const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
    const parsed = JSON.parse(body);
    return originalFetch('/api/pipe', {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify({query: parsed.query, variables: parsed.variables || {}})});
  }
  if (url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
    return originalFetch('/api/media', {method: 'POST', credentials: 'same-origin',
      signal: init?.signal || (input instanceof Request ? input.signal : undefined),
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
      body: JSON.stringify({url, range: headers.get('Range') || ''})});
  }
  return originalFetch(input, init);
};
async function loadSession() {
  const response = await originalFetch('/api/session');
  if (!response.ok) throw new Error('request_failed');
  session = await response.json(); $('csrf').value = session.csrf;
  $('login').disabled = !session.configured;
  for (const id of ['refresh', 'logout', 'search']) $(id).disabled = !session.authenticated;
  $('generate-summary').disabled = false; // The summary works from the saved discussion, with or without a login.
  $('create-playlist').disabled = true;
  $('session-status').textContent = !session.configured ? messages.configure_client_id : session.authenticated ? 'Compte connecté · prêt à explorer.' : 'Connectez votre compte Deezer pour commencer.';
  $('sdk-status').textContent = !session.sdkAvailable ? messages.sdk_missing : !session.appId ? messages.app_id_missing : 'SDK disponible · cliquez sur Écouter pour préparer le lecteur.';
  loadAgent();
  if (session.authenticated) {try {await loadLibrary();} catch {} renderConversation().catch(fail);}
}
function loadSdk() {
  if (!session.sdkAvailable) return Promise.reject(new Error('sdk_missing'));
  if (!session.appId) return Promise.reject(new Error('app_id_missing'));
  sdkLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = '/sdk-player.js';
    script.onload = resolve; script.onerror = () => {sdkLoading = null; reject(new Error('sdk_missing'));}; document.head.append(script);
  });
  return sdkLoading;
}
async function ensurePlayer() {
  if (player) return player;
  await loadSdk();
  const permissions = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
  if (permissions.permissions?.access?.hasLimitedPermissions !== false) throw new Error('limited_permissions');
  const instance = new DeezerPlayer();
  instance.subscribeOnPlaybackStateChanged(state => {$('playback-status').textContent = String(state.playerState || 'Prêt'); if (String(state.playerState) === 'Playing') $('message').textContent = '';});
  instance.subscribeOnPlaybackProgress(({position, duration}) => {
    $('progress').max = Math.max(1, duration || 1); $('progress').value = position || 0;
  });
  instance.subscribeOnPlayerError(() => fail(new Error('playback_failed')));
  await instance.init({
    app: {id: session.appId, name: 'Unaite Deezer Sample', version: '1.0.1'}, debug: false,
    userProvider: async () => {
      const data = await gql('query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }');
      return {id: data.me.user.id, licenseToken: data.tokens.mediaServiceLicenseToken, liveToken: data.tokens.liveToken, authToken: data.tokens.recToken};
    },
    getToken: async () => (await post('/api/token')).access_token,
    trackMediaRequestProvider: async trackId => {
      const data = await gql('query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }', {trackId});
      const media = data.track?.media;
      if (!media?.token?.payload) throw new Error('playback_failed');
      return {externalUrl: '', gain: media.gain || undefined, mediaId: media.id, mediaVersion: media.version || '0',
        trackToken: {expirationDateSec: new Date(media.token.expiresAt).getTime(), value: media.token.payload}};
    },
    adsMediaProvider: {fetchAds: async () => {throw new Error('playback_failed');}},
    adsMediaRenderer: {playAds: () => {instance.pause(); fail(new Error('playback_failed'));}},
    defaultAudioQuality: DeezerAudioQualities.MP3_128,
  });
  instance.setVolume(Number($('volume').value)); player = instance; return player;
}
async function selectTrack(track) {
  if (preparing) return;
  preparing = true;
  $('playback-status').textContent = 'Préparation du lecteur…';
  $('message').textContent = ''; $('play').disabled = true; $('pause').disabled = true;
  try {
    if (player) player.pause();
    const p = await ensurePlayer(); selectedTrack = track;
    p.queueList.setQueue([Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, track.id), new StreamContext(track.id, PlayableType.TRACK.name), ListenType.MOD)]);
    $('track-title').textContent = track.title; $('playback-status').textContent = 'Titre prêt. Cliquez sur Lire pour démarrer.';
    $('play').disabled = false; $('pause').disabled = false;
  } catch (error) {fail(error);} finally {preparing = false;}
}
// ---- Culture Guide demo: the conversation is the page, recommendations are playable ----
// Recipe from examples/*/playlist_generation: filter, dedupe, resolve on Deezer.
const EXAMPLE_ID = 'example_1';
const EXAMPLE_NAME = EXAMPLE_ID + '/beatles_culture_guide_discussion';
const LIVE_EXAMPLE_NAME = EXAMPLE_ID + '/live_culture_guide_discussion';
// The hand-built context is persisted to examples/<EXAMPLE_ID>/liked_songs.json
// so it can be given to the Culture Guide LLM as the user's taste context.
const CREATE_PLAYLIST_MUTATION = `mutation CreatePlaylist($title: String!, $trackIds: [ID!]!) {
  createPlaylist(title: $title, trackIds: $trackIds) { playlist { id title } }
}`;
let exampleData = null, resolvedTracks = [];

// Musical context: hand-picked tracks from the user's Deezer library (loved
// tracks and playlists). The Culture Guide fits its recommendations to it.
let contextTracks = [], contextArtists = new Set(), recCards = [];

// EDIT HERE: your hand-written context list. Each entry is resolved against
// the Deezer catalogue on login, then added to the context automatically.
const CONTEXT_SEED = [
  {artist: 'Daft Punk', track: 'One More Time'},
  {artist: 'The Beatles', track: 'Here Comes The Sun'},
];

const SEARCH_QUERIES = [
  {pick: d => d.search?.results?.tracks?.edges,
   query: `query Search($q: String!) { search(query: $q) { results { tracks(first: 8) { edges { node { id title duration artist { name } media { rights { sub { available } } } } } } } } }`},
  {pick: d => d.search?.results?.tracks?.edges,
   query: `query Search($q: String!) { search(query: $q) { results { tracks(first: 8) { edges { node { id title duration artists(first: 3) { edges { node { name } } } media { rights { sub { available } } } } } } } } }`},
  {pick: d => d.search?.results?.tracks?.edges,
   query: `query Search($q: String!) { search(query: $q) { results { tracks(first: 8) { edges { node { id title duration media { rights { sub { available } } } } } } } } }`},
];

// Pipe's exact paths for library data are unverified: candidate shapes are
// tried in order, then introspection names the real fields for us.
const PLAYLISTS_QUERIES = [
  {pick: d => d.me?.playlists?.edges,
   query: `query Playlists { me { playlists(first: 25) { edges { node { id name } } } } }`},
];
const LIKED_QUERIES = [
  {pick: d => d.me?.favorites?.tracks?.edges,
   query: `query Liked { me { favorites { tracks(first: 12) { edges { node { id title artists(first: 3) { edges { node { name } } } media { rights { sub { available } } } } } } } } }`},
  {pick: d => d.me?.favorites?.tracks?.edges,
   query: `query Liked { me { favorites { tracks(first: 12) { edges { node { id title duration media { rights { sub { available } } } } } } } } }`},
  {pick: d => d.me?.favorites?.tracks?.edges,
   query: `query Liked { me { favorites { tracks(first: 12) { edges { node { track { id title duration media { rights { sub { available } } } } } } } } } }`},
  {pick: d => d.me?.lovedTracks?.edges,
   query: `query Liked { me { lovedTracks(first: 12) { edges { node { id title duration media { rights { sub { available } } } } } } } }`},
];
const PLAYLIST_TRACKS_QUERIES = [
  {pick: d => d.playlist?.tracks?.edges,
   query: `query PlaylistTracks($id: ID!) { playlist(id: $id) { tracks(first: 100) { edges { node { id title artists(first: 3) { edges { node { name } } } media { rights { sub { available } } } } } } } }`},
];

async function tryQueries(queries, variables = {}) {
  let lastError = null;
  for (const candidate of queries) {
    try {return candidate.pick(await gql(candidate.query, variables)) || [];}
    catch (error) {lastError = error;}
  }
  throw lastError || new Error('graphql_failed');
}

function trackOf(node) {return node?.track || node;}

function artistName(track) {
  const name = track?.artists?.edges?.[0]?.node?.name || track?.artist?.name || track?.artist || '';
  return String(name).trim();
}

function trackLabel(track) {
  const artist = artistName(track);
  return (artist ? artist + ' — ' : '') + (track.title || '?');
}

async function loadLibrary() {
  const select = $('library-source');
  select.replaceChildren();
  const liked = document.createElement('option');
  liked.value = 'liked'; liked.textContent = 'Titres likés';
  select.append(liked);
  try {
    for (const {node} of await tryQueries(PLAYLISTS_QUERIES)) {
      if (!node?.id) continue;
      const option = document.createElement('option');
      option.value = 'playlist:' + node.id;
      option.textContent = node.name || 'Playlist ' + node.id;
      select.append(option);
    }
  } catch (error) {$('liked-status').textContent = 'Liste des playlists indisponible (' + (error?.detail || 'erreur') + ').';}
  select.disabled = false;
  select.onchange = () => loadSourceTracks(select.value).catch(() => {});
  await loadContextSeed();
  await loadSourceTracks('liked');
}

async function loadSourceTracks(source) {
  const list = $('library-list'); list.replaceChildren();
  try {
    const edges = source === 'liked'
      ? await tryQueries(LIKED_QUERIES)
      : await tryQueries(PLAYLIST_TRACKS_QUERIES, {id: source.slice('playlist:'.length)});
    let count = 0;
    for (const {node} of edges) {
      const track = trackOf(node);
      if (!track?.id) continue;
      count++;
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = trackLabel(track);
      const button = document.createElement('button');
      button.className = 'add-btn'; button.textContent = '+ Ajouter';
      button.disabled = contextTracks.some(t => t.id === track.id);
      button.onclick = () => addToContext(track);
      li.append(span, button); list.append(li);
    }
    $('liked-status').textContent = count + ' titre(s) dans cette source. Ajoutez ceux qui décrivent vos goûts.';
  } catch (error) {
    try {
      const intro = await gql(`query SourceFields { __type(name: "Playlist") { fields { name } } }`);
      $('liked-status').textContent = 'Champs de "Playlist" : ' + (intro.__type?.fields?.map(f => f.name).join(', ') || '?') + '.';
    } catch {
      $('liked-status').textContent = 'Bibliothèque indisponible (' + (error?.detail || 'erreur') + ').';
    }
  }
}

function addToContext(track, refresh = true) {
  if (contextTracks.some(t => t.id === track.id)) return false;
  const artist = track.artists?.edges?.[0]?.node?.name || '';
  contextTracks.push({id: track.id, title: track.title || '?', artist});
  if (artist) contextArtists.add(artist.toLowerCase().trim());
  if (refresh) {
    renderContext(); updateFitTags();
    saveContext();
    loadSourceTracks($('library-source').value).catch(() => {});
  }
  return true;
}

// Persist the context list so the Culture Guide LLM can read it from the repo.
async function saveContext() {
  try {
    await post('/api/context', {example: EXAMPLE_ID,
      tracks: contextTracks.map(t => ({artist: t.artist, track: t.title, deezer_track_id: String(t.id)}))});
    return true;
  } catch (error) {fail(error); return false;}
}

// ---- Agent personas: click to switch, persisted into the agent's JSON files ----
let personaCards = new Map(), selectedPersona = '';

async function loadAgent() {
  try {
    const response = await originalFetch('/api/persona');
    if (!response.ok) throw new Error('request_failed');
    const data = await response.json();
    selectedPersona = data.selected || '';
    const grid = $('persona-list'); grid.replaceChildren(); personaCards = new Map();
    for (const [key, persona] of Object.entries(data.personas || {})) {
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'persona-card';
      const name = document.createElement('span'); name.className = 'persona-name';
      name.textContent = persona.name || key;
      const role = document.createElement('span'); role.className = 'persona-role';
      role.textContent = persona.mission || persona.role || '';
      const ideal = document.createElement('span'); ideal.className = 'persona-ideal';
      ideal.textContent = 'Idéal pour : ' + (persona.ideal_for || '—');
      const voices = Object.entries(persona.voices || {}).map(([lang, voice]) => voice + ' (' + lang + ')');
      const voice = document.createElement('span'); voice.className = 'persona-ideal';
      voice.textContent = voices.length ? 'Voix : ' + voices.slice(0, 3).join(' · ') : '';
      if (persona.custom) name.textContent += ' ✦';
      card.append(name, role, ideal, voice);
      card.onclick = () => selectPersona(key);
      personaCards.set(key, card);
      grid.append(card);
    }
    updatePersonaCards();
    updateAgentStatus('Cliquez sur un persona : le choix est enregistré dans les fichiers JSON de l\'agent.');
  } catch {$('agent-status').textContent = 'Personas indisponibles (deezer_music_agent/ manquant ?).';}
}

function updatePersonaCards() {
  for (const [key, card] of personaCards) card.classList.toggle('active', key === selectedPersona);
}

function updateAgentStatus(text) {
  const persona = personaCards.get(selectedPersona);
  const name = persona?.querySelector('.persona-name')?.textContent || selectedPersona;
  $('agent-status').textContent = text || (selectedPersona ? 'Persona actif : ' + name + '.' : 'Aucun persona sélectionné.');
}

async function selectPersona(key) {
  selectedPersona = key;
  updatePersonaCards();
  updateAgentStatus('Enregistrement…');
  try {
    await post('/api/persona', {persona: key});
    updateAgentStatus();
  } catch (error) {
    updateAgentStatus('Échec de l\'enregistrement (' + (error?.message || 'erreur') + ').');
  }
}

async function loadContextSeed() {
  let added = 0;
  for (const rec of CONTEXT_SEED) {
    try {
      const found = await resolveOnDeezer(rec);
      if (found && addToContext(found.track, false)) added++;
    } catch {}
  }
  renderContext(); updateFitTags();
  await saveContext();
}

function removeFromContext(id) {
  const removed = contextTracks.find(t => t.id === id);
  contextTracks = contextTracks.filter(t => t.id !== id);
  contextArtists = new Set(contextTracks.filter(t => t.artist).map(t => t.artist.toLowerCase().trim()));
  renderContext(); updateFitTags();
  saveContext();
  loadSourceTracks($('library-source').value).catch(() => {});
}

function renderContext() {
  const row = $('context-list'); row.replaceChildren();
  if (!contextTracks.length) {
    const empty = document.createElement('span'); empty.className = 'hint';
    empty.textContent = 'Contexte vide : ajoutez des titres ci-dessus.';
    row.append(empty); return;
  }
  for (const track of contextTracks) {
    const chip = document.createElement('span'); chip.className = 'chip';
    chip.textContent = (track.artist ? track.artist + ' — ' : '') + track.title + ' ';
    const remove = document.createElement('button'); remove.className = 'chip-x'; remove.textContent = '×';
    remove.setAttribute('aria-label', 'Retirer ' + track.title);
    remove.onclick = () => removeFromContext(track.id);
    chip.append(remove); row.append(chip);
  }
}

function updateFitTags() {
  for (const {card, rec} of recCards) {
    const fit = contextArtists.has(String(rec.artist || '').toLowerCase().trim());
    card.classList.toggle('fit', fit);
    const main = card.querySelector('.rec-main');
    let tag = card.querySelector('.fit-tag');
    if (fit && !tag) {
      tag = document.createElement('span'); tag.className = 'fit-tag';
      tag.textContent = 'dans votre contexte'; main.append(tag);
    } else if (!fit && tag) {tag.remove();}
  }
}

$('search-form').addEventListener('submit', async event => {
  event.preventDefault(); $('message').textContent = ''; $('search').disabled = true;
  const tracks = $('tracks'); tracks.replaceChildren();
  try {
    const term = $('query').value.trim(); if (!term) return;
    const edges = await tryQueries(SEARCH_QUERIES, {q: term});
    if (!edges.length) {tracks.textContent = 'Aucun titre trouvé.'; return;}
    for (const {node} of edges) {
      const track = trackOf(node);
      const playable = track.media?.rights?.sub?.available === true;
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = trackLabel(track) + (playable ? '' : ' · droits indisponibles');
      const add = document.createElement('button');
      add.className = 'add-btn'; add.textContent = '+ Ajouter';
      add.disabled = contextTracks.some(t => t.id === track.id);
      add.onclick = () => {if (addToContext(track)) add.disabled = true;};
      const play = document.createElement('button');
      play.className = 'secondary add-btn'; play.textContent = 'Écouter';
      play.disabled = !playable;
      play.onclick = async () => {
        play.disabled = true;
        try {await selectTrack(track); if (player && selectedTrack === track) player.play(); else if (!player) fail(new Error('limited_permissions'));}
        finally {play.disabled = false;}
      };
      li.append(span, add, play); tracks.append(li);
    }
  } catch (error) {tracks.textContent = 'Recherche impossible (' + (error?.detail || 'erreur') + ').';}
  finally {$('search').disabled = !session.authenticated;}
});

function matchScore(track, rec) {
  const title = String(track.title || '').toLowerCase().trim();
  const wantTitle = String(rec.track || '').toLowerCase().trim();
  const artists = [artistName(track), ...(track.artists?.edges || []).map(e => e.node?.name)]
    .filter(Boolean).map(n => String(n).toLowerCase());
  const wantArtist = String(rec.artist || '').toLowerCase().trim();
  let score = 0;
  if (title === wantTitle) score += 2;
  else if (title.includes(wantTitle) || wantTitle.includes(title)) score += 1;
  if (artists.some(a => a.includes(wantArtist) || wantArtist.includes(a))) score += 1;
  return score;
}

async function resolveOnDeezer(rec) {
  // Rich queries: artist names let us verify the match (two schema shapes tried).
  const richArtist = `query FindTrack($q: String!) { search(query: $q) { results { tracks(first: 10) { edges { node { id title duration artist { name } media { rights { sub { available } } } } } } } } }`;
  const richArtists = `query FindTrack($q: String!) { search(query: $q) { results { tracks(first: 10) { edges { node { id title duration artists(first: 3) { edges { node { name } } } media { rights { sub { available } } } } } } } } }`;
  const minimal = `query FindTrack($q: String!) { search(query: $q) { results { tracks(first: 10) { edges { node { id title duration media { rights { sub { available } } } } } } } } }`;
  let data;
  try {data = await gql(richArtist, {q: rec.artist + ' ' + rec.track});}
  catch {try {data = await gql(richArtists, {q: rec.artist + ' ' + rec.track});}
         catch {data = await gql(minimal, {q: rec.artist + ' ' + rec.track});}}
  const edges = data.search?.results?.tracks?.edges || [];
  if (!edges.length) return null;
  // Prefer tracks the subscription can actually play, then the best title/artist match.
  const best = edges.map(e => ({node: e.node,
      playable: e.node.media?.rights?.sub?.available === true,
      score: matchScore(e.node, rec) + (e.node.media?.rights?.sub?.available === true ? 1 : 0)}))
    .sort((a, b) => (b.playable - a.playable) || (b.score - a.score))[0];
  return best.score >= 2 ? {track: best.node, playable: best.playable} : null;
}

function recCard(rec) {
  const card = document.createElement('div'); card.className = 'rec-card';
  const main = document.createElement('div'); main.className = 'rec-main';
  const title = document.createElement('span'); title.className = 'rec-title';
  title.textContent = rec.artist + ' — ' + rec.track;
  const reason = document.createElement('span'); reason.className = 'rec-reason';
  reason.textContent = rec.reason || '';
  const button = document.createElement('button'); button.textContent = '…'; button.disabled = true;
  main.append(title, reason); card.append(main, button);
  return {card, title, button};
}

async function renderConversation() {
  // The latest live conversation from /talk (saved on "End & save") replaces the pre-written example.
  let response = await originalFetch('/examples/' + LIVE_EXAMPLE_NAME);
  if (!response.ok) response = await originalFetch('/examples/' + EXAMPLE_NAME);
  if (!response.ok) throw new Error('request_failed');
  exampleData = await response.json();
  if (exampleData.title) $('demo-title').textContent = exampleData.title;
  const chat = $('chat'); chat.replaceChildren();
  resolvedTracks = []; recCards = [];
  const include = (exampleData.playlist_generation || {}).include_only || {};
  const seen = new Set(); const queue = [];
  for (const message of exampleData.messages || []) {
    const bubble = document.createElement('div');
    bubble.className = 'bubble ' + (message.role === 'user' ? 'user' : 'assistant');
    const p = document.createElement('p'); p.textContent = message.content;
    bubble.append(p); chat.append(bubble);
    for (const rec of message.recommendations || []) {
      if (include.playlist_eligible === true && rec.playlist_eligible !== true) continue;
      if (include.action && rec.action !== include.action) continue;
      const key = (rec.artist + '|' + rec.track).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const item = recCard(rec);
      recCards.push({card: item.card, rec});
      chat.append(item.card); queue.push({rec, ...item});
    }
  }
  updateFitTags();
  resolveQueue(queue);
}

async function resolveQueue(queue) {
  for (const item of queue) {
    let found = null;
    try {found = await resolveOnDeezer(item.rec);}
    catch (error) {
      item.title.textContent += ' · échec de recherche (' + (error?.detail || error?.message || 'erreur') + ')';
      item.button.textContent = 'Erreur';
      continue;
    }
    if (found) {
      const track = found.track;
      resolvedTracks.push({track, rec: item.rec});
      item.title.textContent = track.title + ' · ' + (artistName(track) || item.rec.artist) + (found.playable ? '' : ' · droits de lecture indisponibles');
      if (found.playable) {
        item.button.textContent = 'Écouter'; item.button.disabled = false;
        item.button.onclick = async () => {
          item.button.disabled = true;
          try {
            await selectTrack(track);
            if (player && selectedTrack === track) player.play();
            else if (!player) fail(new Error('limited_permissions'));
          } finally {item.button.disabled = false;}
        };
      } else {
        item.button.textContent = 'Indisponible';
      }
    } else {
      item.title.textContent += ' · introuvable dans le catalogue';
      item.button.textContent = 'Introuvable';
    }
  }
  $('create-playlist').disabled = resolvedTracks.length === 0;
  $('generate-summary').disabled = false;
  const playable = resolvedTracks.filter(r => r.track.media?.rights?.sub?.available === true).length;
  $('playlist-result').textContent = resolvedTracks.length + '/' + queue.length + ' recommandations résolues · ' + playable + ' écoutable(s) avec votre compte.';
}

// ---- Sharable summary (make_summary/) ----
// Constraints live in make_summary/summary_constraints.json. Two variants: "story" (public, < 30 s,
// < 90 words) and "friends" (Deezer friends only, detailed). The server writes it with Gemini in the
// persona's style, every playlist track inline as a "[Artist — Track]" checkpoint; summary-voice.js
// reads it aloud and switches the background music at each checkpoint.
let summaryText = '';
let summaryData = null; // Last server answer: {summary, checkpoints, voiceId, language, variant…}.

// The text with each checkpoint highlighted (♪ Artist — Track), so the reader sees where the music changes.
function renderSummary(text) {
  const output = $('summary-output');
  output.replaceChildren();
  let index = 0;
  for (const part of text.split(/(\[[^\[\]]+\])/)) {
    if (!part) continue;
    if (/^\[[^\[\]]+\]$/.test(part)) {
      const mark = document.createElement('span');
      mark.className = 'checkpoint'; mark.dataset.index = String(index++);
      mark.textContent = '♪ ' + part.slice(1, -1);
      output.append(mark);
    } else output.append(document.createTextNode(part));
  }
  output.hidden = false;
}

// The discussion the summary is about: the latest saved live conversation, else the example.
async function reloadConversationData() {
  let response = await originalFetch('/examples/' + LIVE_EXAMPLE_NAME);
  if (!response.ok) response = await originalFetch('/examples/' + EXAMPLE_NAME);
  if (response.ok) exampleData = await response.json();
  if (exampleData) $('generate-summary').disabled = false;
}

function buildSummaryDraft() {
  const firstUser = (exampleData?.messages || []).find(m => m.role === 'user');
  const title = exampleData?.title || 'Culture Guide';
  const lines = [];
  lines.push("Avec le Culture Guide, l'auditeur a suivi « " + title + " ».");
  if (firstUser?.content) lines.push('Le voyage a commencé ainsi : « ' + firstUser.content + ' »');
  if (resolvedTracks.length) {
    lines.push('En ' + resolvedTracks.length + ' étapes musicales, la conversation a traversé :');
    for (const r of resolvedTracks) {
      lines.push('· ' + (artistName(r.track) || r.rec.artist || '?') + ' — ' + r.track.title);
    }
    lines.push('La playlist de la discussion est prête à être rejouée.');
  }
  return lines.join('\n');
}

async function generateSummary() {
  if (!exampleData) await reloadConversationData();
  if (!exampleData) return;
  const variant = $('summary-variant').value === 'friends' ? 'friends' : 'story';
  $('summary-status').textContent = 'Rédaction du résumé (' + (variant === 'story' ? 'story publique' : 'amis Deezer') + ')…';
  $('generate-summary').disabled = true;
  if (window.summaryVoice) window.summaryVoice.stop();
  try {
    summaryData = await post('/api/summary', {example: EXAMPLE_ID, request: {
      persona: selectedPersona || '',
      variant,
      conversation: exampleData,
      playlist: resolvedTracks.map(r => ({
        artist: artistName(r.track) || r.rec.artist || '',
        track: r.track.title || r.rec.track,
        deezer_track_id: String(r.track.id),
        reason: r.rec.reason || ''})),
      context_tracks: contextTracks.map(t => ({artist: t.artist, track: t.title, deezer_track_id: String(t.id)})),
    }});
    summaryText = summaryData.summary;
  } catch (error) {
    summaryData = null; // Server unreachable: show the local draft so there is still something to share.
    summaryText = buildSummaryDraft();
    $('summary-output').textContent = summaryText; $('summary-output').hidden = false;
    $('copy-summary').disabled = false; $('play-summary').disabled = true;
    throw error;
  } finally {
    $('generate-summary').disabled = false;
  }
  renderSummary(summaryText);
  $('copy-summary').disabled = false;
  $('play-summary').disabled = !session.voiceAvailable;
  const words = (summaryText.match(/[\p{L}\p{N}'’-]+/gu) || []).length; // Read aloud, checkpoints included.
  $('summary-status').textContent = (variant === 'story' ? 'Story publique' : 'Résumé pour vos amis Deezer')
    + ' · ' + summaryData.checkpoints.length + ' étape(s) musicale(s) · ' + words + ' mots'
    + (summaryData.personaName ? ' · voix de ' + summaryData.personaName : '')
    + (summaryData.source === 'draft' ? ' · modèle de secours (Gemini indisponible ou hors contraintes)' : '')
    + '. Enregistré dans make_summary/summary_result.json.';
}

$('create-playlist').onclick = async () => {
  if (!resolvedTracks.length) return;
  $('create-playlist').disabled = true; $('playlist-result').textContent = 'Création de la playlist…';
  try {
    const title = window.livePlaylistTitle || 'Culture Guide · ' + EXAMPLE_NAME; // The live guide names playlists it creates.
    const data = await gql(CREATE_PLAYLIST_MUTATION, {title, trackIds: resolvedTracks.map(r => r.track.id)});
    const playlist = data.createPlaylist?.playlist;
    $('playlist-result').textContent = playlist?.id ? 'Playlist créée (ID ' + playlist.id + ').' : 'Réponse inattendue : ' + JSON.stringify(data);
  } catch (error) {
    fail(error);
    $('playlist-result').textContent = 'La mutation a été refusée par Pipe. Vérifiez son nom exact dans le playground (introspection) et adaptez CREATE_PLAYLIST_MUTATION.';
  } finally {$('create-playlist').disabled = resolvedTracks.length === 0;}
};
$('summary-variant').onchange = () => { if (summaryData) $('summary-status').textContent = 'Variante changée : cliquez « Générer le résumé ».'; };
$('generate-summary').onclick = () => generateSummary().catch(error => {
  fail(error);
  $('summary-status').textContent = 'Génération impossible (' + (error?.detail || error?.message || 'erreur') + ').';
});
$('copy-summary').onclick = async () => {
  try {await navigator.clipboard.writeText(summaryText); $('summary-status').textContent = 'Résumé copié dans le presse-papiers.';}
  catch {$('summary-status').textContent = 'Copie impossible : sélectionnez le texte à la main.';}
};
$('play').onclick = () => {try {if (player && selectedTrack) player.play();} catch {fail(new Error('playback_failed'));}};
$('pause').onclick = () => {if (player) player.pause();};
$('volume').oninput = () => {if (player) player.setVolume(Number($('volume').value));};
$('refresh').onclick = async () => {try {await post('/api/refresh'); await loadSession(); $('message').textContent = 'Session renouvelée.';} catch (error) {fail(error); await loadSession();}};
$('logout').onclick = async () => {try {if (player) player.pause(); await post('/logout'); window.location.assign('/');} catch (error) {fail(error);}};
window.addEventListener('unhandledrejection', () => fail(new Error('playback_failed')));
loadSession().catch(fail);
