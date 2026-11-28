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
      nothing_to_resume: 'Aucune discussion précédente à continuer : appuyez sur « Parler au Culture Guide ».',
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
    $('live-continue').disabled = LIVE.active || !ready;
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
        // Nobody said a command: go back to how the engine was listening (never back into barge-in).
        if (engine && engine.mode === 'commands') engine.mode = previousMode === 'bargein' ? 'listening' : previousMode;
        resolve(reason);
      };
      LIVE.skipMusic = () => finish('skipped');
      $('live-skip').hidden = false;
      const onPause = () => finish('stopped');
      $('pause').addEventListener('click', onPause);
      cleanups.push(() => $('pause').removeEventListener('click', onPause));
      // "next"/"skip" moves on to the next song of a list; "stop"/"pause" ends the music and resumes talking.
      if (engine && engine.running) engine.listenForCommands(text => finish(SKIP_WORDS.test(text) ? 'skipped' : 'stopped'));
      setup(finish, cleanup => cleanups.push(cleanup));
    });
  }

  const SKIP_WORDS = /\b(skip|next|suivante?|suivant)\b/i;

  // Music is turned down while the mic listens for "stop", so the listener's voice isn't drowned out.
  const DUCK = 0.35;
  const sliderVolume = () => Math.min(1, Math.max(0, Number($('volume').value) || 0.2));

  function playFullTrack(isCurrent) {
    if (player) player.setVolume(sliderVolume() * DUCK);
    return musicSession(() => { if (player) { player.pause(); player.setVolume(sliderVolume()); } }, (finish, onCleanup) => {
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
    audio.volume = sliderVolume() * DUCK; // Previews follow the Lecteur's volume slider (they used to play at 100%).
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

  // "Make me a playlist": create it in the listener's Deezer account from every song found in this
  // conversation, with the home page's "Créer la playlist Deezer" action.
  async function createPlaylist(name) {
    if (!session.authenticated) { state('Connectez-vous à Deezer pour créer la playlist « ' + name + ' ».'); return; }
    if (!resolvedTracks.length) { state('Aucun titre trouvé sur Deezer pour la playlist pour l’instant.'); return; }
    window.livePlaylistTitle = name; // Read by app.js's create-playlist handler.
    state('Création de la playlist « ' + name + ' » (' + resolvedTracks.length + ' titres)…');
    try { await $('create-playlist').onclick(); } finally { window.livePlaylistTitle = null; }
    state($('playlist-result').textContent || 'Playlist envoyée à Deezer.');
  }

  async function turn(path, body) {
    if (LIVE.busy) return;
    cancelContinue();
    LIVE.busy = true;
    LIVE.interrupted = false;
    let afterMusic = null;
    // Interrupt any time: while the guide thinks or speaks, the listener's own words cut in.
    const interrupt = () => { LIVE.interrupted = true; LIVE.engine.stopSpeaking(); state(LIVE.text.listening); };
    LIVE.engine.bargeIn('', interrupt);
    clearPartial();
    state(LIVE.text.thinking);
    const speech = LIVE.engine.openSpeech(); // Connect the voice while the reply is being written.
    speech.catch(() => {});
    try {
      const data = await (await rawPost(path, body)).json();
      if (!LIVE.active) return;
      bubble('assistant', data.reply);
      const recommendations = (data.play || []).map(addRecommendation);
      if (!LIVE.interrupted) {
        LIVE.engine.bargeIn(data.reply, interrupt); // Its own voice through the speakers isn't an interruption.
        state(LIVE.text.speaking);
        await LIVE.engine.speak(data.reply, speech);
      }
      if (data.end && LIVE.active && !LIVE.interrupted) { await finish(); return; }
      if (data.playlist && LIVE.active) {
        await Promise.all(recommendations); // Every song is matched on Deezer before creating it.
        await createPlaylist(data.playlist);
      } else {
        // "Play the music at that moment": the songs follow the guide's words, one after another.
        for (const pending of recommendations) {
          const entry = await pending;
          if (!LIVE.active || LIVE.interrupted) break;
          LIVE.music = '♪ ' + entry.rec.track + ' — ' + entry.rec.artist;
          state(LIVE.music + ' · dites « stop » pour reprendre, « suivant » pour passer.');
          const how = await playRecommendation(entry);
          LIVE.music = null;
          if (how) afterMusic = how === 'skipped' ? 'stopped' : how;
          if (how === 'stopped') break;
        }
      }
    } catch (error) {
      if (LIVE.active) liveFail(error);
    } finally {
      LIVE.engine.discard(speech);
      LIVE.busy = false;
      if (LIVE.active) {
        if (LIVE.engine.mode !== 'listening') LIVE.engine.mute(false); // Keep words of an interruption.
        state(LIVE.text.listening);
        const typed = LIVE.pendingText;
        LIVE.pendingText = null;
        if (typed) setTimeout(() => turn('/api/voice/reply', {text: typed}), 0);
        else if (afterMusic && !LIVE.interrupted) continueAfterMusic(afterMusic);
      }
    }
  }

  // Start a new conversation, or (resume = true) continue the previous one where it left off.
  async function start(resume = false) {
    $('message').textContent = '';
    if (window.summaryVoice) window.summaryVoice.stop(); // One voice at a time.
    if (!resume) {
      $('chat').replaceChildren();
      resolvedTracks = []; recCards = [];
      $('create-playlist').disabled = true;
      $('playlist-result').textContent = '';
    }
    LIVE.active = true;
    setControls();
    state('Connexion du micro…');
    LIVE.engine = new VoiceEngine({
      post: rawPost,
      onPartial: text => { cancelContinue(); showPartial(text); }, // They're talking: no automatic follow-up.
      // During a song, show what the mic hears, so it's clear whether "stop" gets through.
      onHeard: text => { if (LIVE.music) state(LIVE.music + ' · entendu : « ' + text.slice(-60) + ' »'); },
      onUtterance: text => {
        cancelContinue(); clearPartial(); bubble('user', text);
        if (LIVE.busy) LIVE.pendingText = text; // Said while the guide was busy: answered right after.
        else turn('/api/voice/reply', {text});
      },
      onError: () => { if (LIVE.active) { $('message').textContent = 'Reconnaissance vocale déconnectée : la conversation est enregistrée.'; finish(); } },
    });
    try {
      if (session.authenticated && contextTracks.length) await saveContext(); // The guide reads it from liked_songs.json.
      const language = $('live-language').value;
      await Promise.all([
        LIVE.engine.start(language).catch(error => { liveFail(error); }), // No mic? Typing still works.
        turn('/api/voice/start', {mode: 'guide', language, ...(resume ? {resume: true} : {})}),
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
      if (typeof reloadConversationData === 'function') await reloadConversationData(); // The summary is about this one.
      state('Conversation terminée. Générez son résumé partageable ci-dessous.');
    } catch (error) {
      liveFail(error);
      state('Conversation terminée (non enregistrée).');
    }
  }

  // "Create your guide": a free description becomes a new persona with a matching Gradium voice.
  $('custom-guide-form').addEventListener('submit', async event => {
    event.preventDefault();
    const description = $('custom-guide').value.trim();
    if (description.length < 3) return;
    const button = $('custom-guide-create');
    button.disabled = true;
    $('custom-guide-status').textContent = 'Création du guide et choix de sa voix…';
    try {
      const {persona} = await (await rawPost('/api/persona/custom', {description})).json();
      const voices = Object.entries(persona.voices || {}).map(([lang, name]) => name + ' (' + lang + ')').join(' · ');
      $('custom-guide-status').textContent = '« ' + persona.name + ' » est prêt et sélectionné. Voix : ' + voices
        + '. Appuyez sur « Parler au Culture Guide ».';
      $('custom-guide').value = '';
      if (typeof loadAgent === 'function') await loadAgent(); // Refresh the persona cards (app.js).
    } catch (error) {
      $('custom-guide-status').textContent = LIVE.errors[error.message] || 'Création impossible (' + error.message + ').';
    } finally {
      button.disabled = false;
    }
  });

  $('live-start').addEventListener('click', () => start(false));
  $('live-continue').addEventListener('click', () => start(true));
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
