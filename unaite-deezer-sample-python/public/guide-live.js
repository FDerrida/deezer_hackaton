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

  // A song playing inside the conversation. It finishes as 'ended' (played out) or 'stopped' — by voice
  // ("stop", "pause", "skip"…), the ⏭ button or the Lecteur's Pause — and stops the audio at once.
  function musicSession(stopAudio, setup) {
    let finished = false, cleanups = [];
    const engine = LIVE.engine, previousMode = engine ? engine.mode : null;
    return new Promise(resolve => {
      const finish = reason => {
        if (finished) return;
        finished = true;
        cleanups.forEach(cleanup => cleanup());
        stopAudio();
        LIVE.skipMusic = null;
        $('live-skip').hidden = true;
        if (engine && engine.mode === 'commands') engine.mode = previousMode; // Nobody said a command.
        resolve(reason);
      };
      LIVE.skipMusic = () => finish('stopped');
      $('live-skip').hidden = false;
      const onPause = () => finish('stopped');
      $('pause').addEventListener('click', onPause);
      cleanups.push(() => $('pause').removeEventListener('click', onPause));
      if (engine && engine.running) engine.listenForCommands(() => finish('stopped'));
      setup(finish, cleanup => cleanups.push(cleanup));
    });
  }

  function playFullTrack(isCurrent) {
    return musicSession(() => { if (player) player.pause(); }, (finish, onCleanup) => {
      let stalled = 0, last = -1, seenPlaying = false;
      const timer = setInterval(() => {
        const position = Number($('progress').value) || 0, duration = Number($('progress').max) || 0;
        stalled = position === last ? stalled + 1 : 0;
        last = position;
        if (duration > 1 && position >= duration - 1) finish('ended');
        else if (stalled > 20 || !isCurrent()) finish('ended'); // 10 s without progress: move on.
      }, 500);
      // The player reports its state in #playback-status: react to a pause or the end immediately.
      const observer = new MutationObserver(() => {
        const status = $('playback-status').textContent;
        if (/play/i.test(status) && !/paus/i.test(status)) seenPlaying = true;
        else if (/end|complete|finish/i.test(status)) finish('ended');
        else if (seenPlaying && /paus|stop|idle/i.test(status)) finish('stopped');
      });
      observer.observe($('playback-status'), {childList: true, characterData: true, subtree: true});
      onCleanup(() => { clearInterval(timer); observer.disconnect(); });
    });
  }

  function playPreview(url) {
    const audio = new Audio(url);
    return musicSession(() => audio.pause(), finish => {
      audio.onended = () => finish('ended');
      audio.onerror = () => finish('ended');
      audio.play().catch(() => finish('ended'));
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

  // Resolves 'ended', 'stopped', or false if nothing could play.
  async function playRecommendation(entry) {
    if (LIVE.skipMusic) LIVE.skipMusic(); // One song at a time.
    if (entry.track && entry.playable) {
      await selectTrack(entry.track);
      if (player && selectedTrack === entry.track) {
        $('progress').value = 0; $('progress').max = 1; // Don't mistake the previous track's end for this one's.
        player.play();
        return playFullTrack(() => selectedTrack === entry.track);
      }
    }
    if (entry.preview) return playPreview(entry.preview);
    return false;
  }

  // After a song, the guide continues by itself: at once when it played out; after a short pause
  // when the listener stopped it (so their own words, if they keep talking, go first).
  function continueAfterMusic(how) {
    clearTimeout(LIVE.continueTimer);
    if (!LIVE.active) return;
    const go = () => { if (LIVE.active && !LIVE.busy) turn('/api/voice/reply', {event: how === 'ended' ? 'music_ended' : 'music_stopped'}); };
    LIVE.continueTimer = setTimeout(go, how === 'ended' ? 0 : 1500);
  }

  function cancelContinue() { clearTimeout(LIVE.continueTimer); }

  // ---- The conversation ----

  async function turn(path, body) {
    if (LIVE.busy) return;
    cancelContinue();
    LIVE.busy = true;
    let afterMusic = null;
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
      if (data.end && LIVE.active) { await finish(); return; }
      for (const pending of recommendations) {
        const entry = await pending;
        if (!LIVE.active) return;
        state('♪ ' + entry.rec.track + ' — ' + entry.rec.artist + ' · dites « stop » ou « pause » pour reprendre la conversation.');
        const how = await playRecommendation(entry);
        if (how) afterMusic = how;
        if (how === 'stopped') break;
      }
    } catch (error) {
      if (LIVE.active) liveFail(error);
    } finally {
      LIVE.engine.discard(speech);
      LIVE.busy = false;
      if (LIVE.active) {
        LIVE.engine.mute(false);
        state(LIVE.text.listening);
        const typed = LIVE.pendingText;
        LIVE.pendingText = null;
        if (typed) setTimeout(() => turn('/api/voice/reply', {text: typed}), 0);
        else if (afterMusic) continueAfterMusic(afterMusic);
      }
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
      onPartial: text => { cancelContinue(); showPartial(text); }, // They're talking: no automatic follow-up.
      onUtterance: text => { cancelContinue(); clearPartial(); bubble('user', text); turn('/api/voice/reply', {text}); },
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
    cancelContinue();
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
    if (!LIVE.active || !text) return;
    $('live-text').value = '';
    cancelContinue();
    clearPartial();
    bubble('user', text);
    if (LIVE.skipMusic) LIVE.skipMusic(); // Typing during a song stops it, like saying "stop".
    if (LIVE.busy) { LIVE.pendingText = text; return; } // Sent as soon as the current turn wraps up.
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
