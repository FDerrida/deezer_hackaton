'use strict';
// Live Culture Guide inside the home page's "Conversation" section.
// Uses app.js (loaded first) for everything Deezer: the session, the musical context
// (contextTracks -> examples/<id>/liked_songs.json), recommendation cards (recCard),
// catalogue search through the user's login (resolveOnDeezer), the full-track player
// (selectTrack/player) and the "Créer la playlist Deezer" button (resolvedTracks).
// The voice (mic, turn-taking, streaming speech) comes from voice-engine.js.
(() => {
  const LIVE = {
    engine: null, active: false, busy: false, skipMusic: null,
    text: {
      idle: 'Appuyez sur « Parler au Culture Guide » : il vous pose des questions, raconte l’histoire des artistes et fait jouer ses recommandations.',
      thinking: 'Le Culture Guide réfléchit…', speaking: 'Le Culture Guide parle…',
      listening: 'À vous : parlez, ou écrivez ci-dessous. Dites « stop » ou « au revoir » pour terminer.',
      saving: 'Enregistrement de la conversation…',
    },
    errors: {
      voice_not_configured: 'Voix non configurée : renseignez GRADIUM_API_KEY dans .env et redémarrez.',
      llm_failed: 'Le Culture Guide n’a pas répondu (Gemini). Réessayez dans un instant.',
      voice_failed: 'Gradium n’a pas répondu. Vérifiez GRADIUM_API_KEY et vos crédits.',
      voice_busy: 'Le Culture Guide répond encore à votre dernier message…',
      nothing_to_save: 'Rien à enregistrer : échangez au moins un message.',
      save_failed: 'Enregistrement impossible pour le moment. Réessayez « Terminer ».',
      NotAllowedError: 'Accès au micro refusé : autorisez-le, ou écrivez vos messages.',
    },
  };

  const state = text => { $('live-state').textContent = text; };
  const liveFail = error => {
    const code = error?.name === 'NotAllowedError' ? 'NotAllowedError' : error?.message;
    $('message').textContent = LIVE.errors[code] || messages[code] || 'Le Culture Guide a rencontré une erreur (' + (code || 'inconnue') + ').';
  };

  // Raw POST returning the Response (the engine needs blobs for the WAV fallback).
  async function rawPost(path, body = {}) {
    const response = await originalFetch(path, {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(body)});
    if (!response.ok) {
      let code = 'request_failed';
      try { code = (await response.json()).error || code; } catch { /* not JSON */ }
      throw new Error(code);
    }
    return response;
  }

  function bubble(role, text) {
    const div = document.createElement('div');
    div.className = 'bubble ' + (role === 'user' ? 'user' : 'assistant');
    const p = document.createElement('p');
    p.textContent = text;
    div.append(p);
    $('chat').append(div);
    div.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    return div;
  }

  function showPartial(text) {
    if (!LIVE.partial) { LIVE.partial = bubble('user', ''); LIVE.partial.classList.add('partial'); }
    LIVE.partial.firstChild.textContent = text;
  }

  function clearPartial() {
    if (LIVE.partial) { LIVE.partial.remove(); LIVE.partial = null; }
  }

  function setControls() {
    const ready = Boolean(session) && session.voiceAvailable;
    $('live-start').disabled = LIVE.active || !ready;
    $('live-stop').disabled = !LIVE.active;
    $('live-text').disabled = $('live-send').disabled = !LIVE.active;
    $('live-language').disabled = LIVE.active;
  }

  // ---- Recommendations: the home page's cards, catalogue search and player ----

  // Wait until the player finishes the track, the listener skips, or it stops progressing.
  function waitForTrack(isPlaying) {
    return new Promise(resolve => {
      let stalled = 0, last = -1;
      const timer = setInterval(() => {
        const position = Number($('progress').value) || 0, duration = Number($('progress').max) || 0;
        stalled = position === last ? stalled + 1 : 0;
        last = position;
        const ended = duration > 1 && position >= duration - 1;
        if (ended || stalled > 20 || !isPlaying()) finish(); // 20 x 500 ms without progress: give up.
      }, 500);
      const finish = () => { clearInterval(timer); LIVE.skipMusic = null; $('live-skip').hidden = true; resolve(); };
      LIVE.skipMusic = finish;
      $('live-skip').hidden = false;
    });
  }

  function previewAudio(url) {
    return new Promise(resolve => {
      const audio = new Audio(url);
      const finish = () => { audio.pause(); LIVE.skipMusic = null; $('live-skip').hidden = true; resolve(); };
      audio.onended = audio.onerror = finish;
      LIVE.skipMusic = finish;
      $('live-skip').hidden = false;
      audio.play().catch(finish);
    });
  }

  // One recommendation: a card in the chat, matched on Deezer, playable with the page's player.
  async function addRecommendation(play) {
    const rec = {artist: play.artist, track: play.title, reason: play.reason, action: 'play', playlist_eligible: true};
    const item = recCard(rec);
    recCards.push({card: item.card, rec});
    $('chat').append(item.card);
    updateFitTags();
    const entry = {rec, item, track: null, preview: play.deezer?.preview || ''};
    if (session.authenticated) {
      try {
        const found = await resolveOnDeezer(rec);
        if (found) {
          entry.track = found.track;
          entry.playable = found.playable;
          resolvedTracks.push({track: found.track, rec});
          $('create-playlist').disabled = false;
          item.title.textContent = found.track.title + ' · ' + (found.track.artists?.edges?.[0]?.node?.name || rec.artist)
            + (found.playable ? '' : ' · droits de lecture indisponibles');
        }
      } catch { /* Fall back to the public catalogue match below. */ }
    }
    if (entry.track && entry.playable) {
      item.button.textContent = 'Écouter'; item.button.disabled = false;
      item.button.onclick = () => playRecommendation(entry);
    } else if (entry.preview) {
      item.button.textContent = 'Extrait 30 s'; item.button.disabled = false;
      item.button.onclick = () => playRecommendation(entry);
    } else {
      item.button.textContent = entry.track ? 'Indisponible' : 'Introuvable';
    }
    return entry;
  }

  async function playRecommendation(entry) {
    if (entry.track && entry.playable) {
      await selectTrack(entry.track);
      if (player && selectedTrack === entry.track) {
        $('progress').value = 0; $('progress').max = 1; // Don't mistake the previous track's end for this one's.
        player.play();
        await waitForTrack(() => selectedTrack === entry.track);
        player.pause();
        return true;
      }
    }
    if (entry.preview) { await previewAudio(entry.preview); return true; }
    return false;
  }

  // ---- The conversation ----

  async function turn(path, body) {
    if (LIVE.busy) return;
    LIVE.busy = true;
    LIVE.engine.mute(true);
    clearPartial();
    state(LIVE.text.thinking);
    const speech = LIVE.engine.openSpeech(); // Connect the voice while the reply is being written.
    speech.catch(() => {});
    try {
      const data = await (await rawPost(path, body)).json();
      if (!LIVE.active) return;
      bubble('assistant', data.reply);
      const recommendations = (data.play || []).map(addRecommendation);
      state(LIVE.text.speaking);
      await LIVE.engine.speak(data.reply, speech);
      // "Play the music at that moment": the song follows the guide's words; the mic stays muted.
      for (const pending of recommendations) {
        const entry = await pending;
        if (!LIVE.active) return;
        state('♪ ' + entry.rec.track + ' — ' + entry.rec.artist + ' · « Passer » pour reprendre la conversation.');
        await playRecommendation(entry);
      }
      if (data.end && LIVE.active) { await finish(); return; }
    } catch (error) {
      if (LIVE.active) liveFail(error);
    } finally {
      LIVE.engine.discard(speech);
      LIVE.busy = false;
      if (LIVE.active) { LIVE.engine.mute(false); state(LIVE.text.listening); }
    }
  }

  async function start() {
    $('message').textContent = '';
    $('chat').replaceChildren();
    resolvedTracks = []; recCards = [];
    $('create-playlist').disabled = true;
    $('playlist-result').textContent = '';
    LIVE.active = true;
    setControls();
    state('Connexion du micro…');
    LIVE.engine = new VoiceEngine({
      post: rawPost,
      onPartial: showPartial,
      onUtterance: text => { clearPartial(); bubble('user', text); turn('/api/voice/reply', {text}); },
      onError: () => { if (LIVE.active) { $('message').textContent = 'Reconnaissance vocale déconnectée : la conversation est enregistrée.'; finish(); } },
    });
    try {
      if (session.authenticated && contextTracks.length) await saveContext(); // The guide reads it from liked_songs.json.
      const language = $('live-language').value;
      await Promise.all([
        LIVE.engine.start(language).catch(error => { liveFail(error); }), // No mic? Typing still works.
        turn('/api/voice/start', {mode: 'guide', language}),
      ]);
    } catch (error) {
      liveFail(error);
      stopEngine();
    }
  }

  function stopEngine() {
    LIVE.active = false;
    if (LIVE.skipMusic) LIVE.skipMusic();
    if (LIVE.engine) LIVE.engine.stop();
    clearPartial();
    setControls();
  }

  async function finish() {
    if (!LIVE.active) return;
    stopEngine();
    if (player) player.pause();
    state(LIVE.text.saving);
    try {
      const {file, playlist} = await (await rawPost('/api/voice/finish')).json();
      const found = resolvedTracks.length;
      $('playlist-result').textContent = 'Conversation enregistrée (' + file + ') · « ' + playlist.name + ' » : '
        + playlist.tracks.length + ' recommandation(s), ' + found + ' trouvée(s) sur Deezer'
        + (found ? '. Cliquez « Créer la playlist Deezer ».' : '.');
      $('create-playlist').disabled = !found;
      state('Conversation terminée.');
    } catch (error) {
      liveFail(error);
      state('Conversation terminée (non enregistrée).');
    }
  }

  $('live-start').addEventListener('click', start);
  $('live-stop').addEventListener('click', finish);
  $('live-skip').addEventListener('click', () => { if (LIVE.skipMusic) LIVE.skipMusic(); });
  $('live-form').addEventListener('submit', event => {
    event.preventDefault();
    const text = $('live-text').value.trim();
    if (!LIVE.active || !text || LIVE.busy) return;
    $('live-text').value = '';
    clearPartial();
    bubble('user', text);
    turn('/api/voice/reply', {text});
  });

  // app.js loads the session asynchronously; enable the controls once it's there.
  state(LIVE.text.idle);
  const wait = setInterval(() => {
    if (!session) return;
    clearInterval(wait);
    setControls();
    if (!session.voiceAvailable) state(LIVE.errors.voice_not_configured);
  }, 200);
})();
