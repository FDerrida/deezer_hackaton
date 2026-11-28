'use strict';
// Live Culture Guide inside the home page's "Conversation" section.
// Uses app.js (loaded first) for everything Deezer: the session, the musical context
// (contextTracks -> examples/<id>/liked_songs.json), recommendation cards (recCard),
// catalogue search through the user's login (resolveOnDeezer), the full-track player
// (selectTrack/player) and the "Créer la playlist Deezer" button (resolvedTracks).
// The voice (mic, turn-taking, streaming speech) comes from voice-engine.js.
(() => {
  const LIVE = {
    engine: null, active: false, busy: false, paused: false, skipMusic: null, interruptNow: null,
    text: {
      idle: 'Appuyez sur « Parler au Culture Guide » : il vous pose des questions, raconte l’histoire des artistes et fait jouer ses recommandations.',
      thinking: 'Le Culture Guide réfléchit…', slow: 'Le Culture Guide réfléchit… (réseau lent)',
      speaking: 'Le Culture Guide parle… (coupez-lui la parole quand vous voulez)',
      listening: 'À vous : parlez, ou écrivez ci-dessous. Dites « au revoir » pour terminer.',
      paused: 'En pause · le micro est coupé. Appuyez sur « Reprendre » quand vous voulez.',
      typing: 'À vous : écrivez votre message ci-dessous.',
      reconnecting: 'Micro déconnecté · reconnexion…',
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

  // `kind` drives the coloured status dot: listening, thinking, speaking, music, paused (or none).
  const state = (text, kind = '') => { $('live-state').textContent = text; $('live-state').dataset.state = kind; };
  const listening = () => state(LIVE.micOff ? LIVE.text.typing : LIVE.text.listening, 'listening');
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
    $('live-pause').hidden = !LIVE.active;
    $('live-pause').textContent = LIVE.paused ? '▶ Reprendre' : '⏸ Pause';
    $('live-pause').setAttribute('aria-pressed', String(LIVE.paused));
    $('live-text').disabled = $('live-send').disabled = !LIVE.active;
    $('live-language').disabled = LIVE.active;
  }

  // Pause: the guide stops talking, the music stops, the mic is muted. A reply still on its way is shown
  // in the chat but not spoken. Resume: the mic listens again and it's the listener's turn.
  function pause() {
    if (!LIVE.active || LIVE.paused) return;
    LIVE.paused = true;
    LIVE.requesting = false;
    cancelContinue();
    if (LIVE.busy) LIVE.interrupted = true;
    LIVE.engine.stopSpeaking();
    if (LIVE.skipMusic) LIVE.skipMusic();
    LIVE.engine.mute(true);
    clearPartial();
    state(LIVE.text.paused, 'paused');
    setControls();
  }

  function resume() {
    if (!LIVE.active || !LIVE.paused) return;
    LIVE.paused = false;
    LIVE.engine.mute(false);
    if (LIVE.busy) state(LIVE.text.thinking, 'thinking');
    else listening();
    setControls();
  }

  // The guide stops talking (or the song stops) right now; the listener has the floor.
  function interruptNow() {
    if (LIVE.interruptNow) LIVE.interruptNow();
    else if (LIVE.skipMusic) LIVE.skipMusic();
  }

  // The speech-recognition socket dropped: reconnect it a few times before falling back to typing.
  async function reconnectMic() {
    if (!LIVE.active || LIVE.reconnecting) return;
    LIVE.reconnecting = true;
    try {
      for (let attempt = 1; attempt <= 3 && LIVE.active; attempt++) {
        state(LIVE.text.reconnecting, 'thinking');
        try {
          await LIVE.engine.reconnect();
          if (LIVE.paused) { LIVE.engine.mute(true); state(LIVE.text.paused, 'paused'); }
          else if (!LIVE.busy) listening();
          return;
        } catch {
          await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
      }
      if (LIVE.active) {
        LIVE.micOff = true;
        $('message').textContent = 'Micro indisponible : continuez la conversation par écrit.';
        if (!LIVE.busy) listening();
      }
    } finally {
      LIVE.reconnecting = false;
    }
  }

  // ---- Recommendations: the home page's cards, catalogue search and player ----

  // ---- Talking while a song plays ----
  // The mic hears the lyrics too, so only these count as commands (checked on the last few recognised
  // pieces), plus requests that start with the wake word "Guide…" ("Guide, who produced this?").
  const COMMANDS = [
    ['restart', /\b(from the (beginning|start|top)|start (it )?over|restart|play it all|depuis le d[ée]but|du d[ée]but|recommence|en entier|desde el principio|von vorne|von anfang)\b/i],
    ['highlight', /\b(best part|the (chorus|hook|drop)|refrain|meilleur (passage|moment)|estribillo)\b/i],
    ['louder', /\b(louder|turn it up|volume up|plus fort|monte[rz]? le son|m[aá]s alto|lauter)\b/i],
    ['quieter', /\b(quieter|softer|turn it down|volume down|moins fort|baisse[rz]? le son|m[aá]s bajo|leiser)\b/i],
    ['skip', /\b(skip|next( song| one)?|suivante?|siguiente|n[aä]chste[rns]?)\b/i],
    ['stop', /\b(stop|pause|enough|arr[eê]te[rz]?|stoppe|suffit|basta|halt)\b/i],
  ];
  const WAKE = /\b(?:hey |ok |dis |oye )?(?:culture )?gu(?:[iy]de|ía|ia)(?!\p{L})[\s,.!?:]*(.*)$/iu;
  const COMMAND_TEXT = {
    restart: 'depuis le début', highlight: 'meilleur passage', louder: 'plus fort', quieter: 'moins fort',
  };

  // Music is turned down while the mic listens, so the listener's voice isn't drowned out, and further
  // while they make a request to the guide.
  const DUCK = 0.35, REQUEST_DUCK = 0.12;
  const sliderVolume = () => Math.min(1, Math.max(0, Number($('volume').value) || 0.2));
  const extractSeconds = () => Number(session?.extractSeconds) || 45;

  // A song playing inside the conversation. `control` = {restart, highlight, setVolume(level)} for this
  // audio. It finishes as 'ended' (played out), 'stopped' (voice "stop", the Lecteur's Pause, Pause),
  // 'skipped' (voice "next", ⏭) or 'request' (the listener asked the guide something) and stops the audio.
  function musicSession(stopAudio, setup, control) {
    let finished = false, cleanups = [], duck = DUCK;
    const engine = LIVE.engine, previousMode = engine ? engine.mode : null;
    return new Promise(resolve => {
      const finish = reason => {
        if (finished) return;
        finished = true;
        cleanups.forEach(cleanup => cleanup());
        stopAudio();
        LIVE.skipMusic = LIVE.endMusic = LIVE.musicControl = null;
        $('live-skip').hidden = true;
        // Nobody said a command: go back to how the engine was listening (never back into barge-in).
        if (engine && engine.mode === 'commands') engine.mode = previousMode === 'bargein' ? 'listening' : previousMode;
        resolve(reason);
      };
      const volume = () => control.setVolume(sliderVolume() * duck);
      LIVE.skipMusic = () => finish('skipped');
      LIVE.endMusic = finish;
      LIVE.musicControl = control;
      $('live-skip').hidden = false;
      const onPause = () => finish('stopped');
      $('pause').addEventListener('click', onPause);
      cleanups.push(() => $('pause').removeEventListener('click', onPause));
      const onSlider = () => volume();
      $('volume').addEventListener('input', onSlider);
      cleanups.push(() => $('volume').removeEventListener('input', onSlider));
      if (engine && engine.running) engine.listenForCommands(heard => {
        const command = COMMANDS.find(([, pattern]) => pattern.test(heard));
        if (command) {
          const [name] = command;
          if (name === 'stop' || name === 'skip') { finish(name === 'skip' ? 'skipped' : 'stopped'); return 'stop'; }
          if (name === 'louder' || name === 'quieter') {
            $('volume').value = String(Math.min(1, Math.max(0.05, sliderVolume() + (name === 'louder' ? 0.15 : -0.15))));
            volume();
          } else if (!control[name]()) {
            state(name === 'restart'
              ? 'Pour écouter depuis le début, connectez-vous à Deezer (Premium) : seul l’extrait est disponible.'
              : 'Pas de meilleur passage connu pour ce titre.', 'music');
            return 'done';
          }
          state((LIVE.music || '♪') + ' · ' + COMMAND_TEXT[name] + ' ✓', 'music');
          return 'done';
        }
        const wake = heard.match(WAKE);
        if (wake) {
          // A request to the guide: the song keeps playing quietly until the sentence is complete.
          LIVE.requesting = true;
          duck = REQUEST_DUCK; volume();
          state('Je vous écoute…', 'listening');
          return {listen: wake[1] || ''};
        }
        return null;
      });
      setup(finish, cleanup => cleanups.push(cleanup));
    });
  }

  // Full track through the Deezer player. With `from` (seconds), it starts at the song's best-known part
  // and plays an extract of extractSeconds(); "from the beginning" plays the whole song instead.
  function playFullTrack(isCurrent, from) {
    let extractFrom = from > 0 ? from : null, seeked = extractFrom === null;
    const control = {
      setVolume: level => { if (player) player.setVolume(level); },
      restart: () => { extractFrom = null; seeked = true; if (player) player.seek(0); return true; },
      highlight: () => {
        if (!(from > 0) || !player) return false;
        extractFrom = from; seeked = true; player.seek(from); return true;
      },
    };
    control.setVolume(sliderVolume() * DUCK);
    return musicSession(() => { if (player) { player.pause(); player.setVolume(sliderVolume()); } }, (finish, onCleanup) => {
      let stalled = 0, last = -1, seenPlaying = false, fading = false;
      const timer = setInterval(() => {
        const position = Number($('progress').value) || 0, duration = Number($('progress').max) || 0;
        if (!seeked && duration > 1) { seeked = true; try { player.seek(extractFrom); } catch { extractFrom = null; } } // Once playback has started.
        stalled = position === last ? stalled + 1 : 0;
        last = position;
        if (duration > 1 && position >= duration - 1) finish('ended');
        else if (stalled > 20 || !isCurrent()) finish('ended'); // 10 s without progress: move on.
        else if (extractFrom !== null && seeked && position >= extractFrom + extractSeconds() && !fading) {
          fading = true; // End of the extract: fade out over ~1.5 s, then the guide carries on.
          let level = sliderVolume() * DUCK;
          const fade = setInterval(() => {
            level *= 0.6;
            control.setVolume(level);
            if (level < 0.01) { clearInterval(fade); finish('ended'); }
          }, 150);
          onCleanup(() => clearInterval(fade));
        }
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
    }, control);
  }

  // Deezer's 30-second preview: Deezer picks it around the song's best-known part already.
  function playPreview(url) {
    const audio = new Audio(url);
    const control = {
      setVolume: level => { audio.volume = Math.min(1, Math.max(0, level)); },
      restart: () => false, // Only the full track (Deezer login + Premium) can start from the beginning.
      highlight: () => { audio.currentTime = 0; return true; },
    };
    control.setVolume(sliderVolume() * DUCK); // Previews follow the Lecteur's volume slider.
    return musicSession(() => audio.pause(), finish => {
      audio.onended = () => finish('ended');
      audio.onerror = () => finish('ended');
      audio.play().catch(() => finish('ended'));
    }, control);
  }

  // One recommendation: a card in the chat, matched on Deezer, playable with the page's player.
  async function addRecommendation(play) {
    const rec = {artist: play.artist, track: play.title, reason: play.reason, action: 'play', playlist_eligible: true};
    const item = recCard(rec);
    recCards.push({card: item.card, rec});
    $('chat').append(item.card);
    updateFitTags();
    const entry = {rec, item, track: null, preview: play.deezer?.preview || '', highlight: Number(play.highlight) || 0};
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
      // Two ways to listen: the hottest extract (the default after the guide talks), or the whole song.
      item.button.textContent = entry.highlight ? '▶ Meilleur passage' : '▶ Écouter';
      item.button.disabled = false;
      item.button.onclick = () => playRecommendation(entry);
      if (entry.highlight) {
        const full = document.createElement('button');
        full.className = 'secondary'; full.textContent = '⏮ Depuis le début';
        full.title = 'Écouter le titre en entier';
        full.onclick = () => playRecommendation(entry, {fromStart: true});
        item.card.append(full);
      }
    } else if (entry.preview) {
      item.button.textContent = 'Extrait 30 s'; item.button.disabled = false;
      item.button.onclick = () => playRecommendation(entry);
    } else {
      item.button.textContent = entry.track ? 'Indisponible' : 'Introuvable';
    }
    return entry;
  }

  // Resolves 'ended', 'stopped', 'skipped', 'request', or false if nothing could play.
  async function playRecommendation(entry, {fromStart = false} = {}) {
    if (LIVE.skipMusic) LIVE.skipMusic(); // One song at a time.
    if (entry.track && entry.playable) {
      await selectTrack(entry.track);
      if (player && selectedTrack === entry.track) {
        $('progress').value = 0; $('progress').max = 1; // Don't mistake the previous track's end for this one's.
        player.play();
        return playFullTrack(() => selectedTrack === entry.track, fromStart ? 0 : entry.highlight);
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
    const go = () => { if (LIVE.active && !LIVE.busy && !LIVE.paused) turn('/api/voice/reply', {event: how === 'ended' ? 'music_ended' : 'music_stopped'}); };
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
    let afterMusic = null, replyBubble = null;
    // Interrupt any time: while the guide thinks or speaks, the listener's own words cut in.
    const interrupt = () => {
      LIVE.interrupted = true;
      LIVE.engine.stopSpeaking();
      if (replyBubble) replyBubble.classList.add('cut'); // Shows the reply wasn't heard to the end.
      if (!LIVE.paused) listening();
    };
    LIVE.interruptNow = interrupt;
    if (!LIVE.paused) LIVE.engine.bargeIn('', interrupt);
    clearPartial();
    state(LIVE.text.thinking, 'thinking');
    const slow = setTimeout(() => { if (LIVE.busy && !LIVE.interrupted && !LIVE.paused) state(LIVE.text.slow, 'thinking'); }, 7000);
    const speech = LIVE.engine.openSpeech(); // Connect the voice while the reply is being written.
    speech.catch(() => {});
    try {
      const data = await (await rawPost(path, body)).json();
      clearTimeout(slow);
      if (!LIVE.active) return;
      replyBubble = bubble('assistant', data.reply);
      const recommendations = (data.play || []).map(addRecommendation);
      if (LIVE.interrupted) replyBubble.classList.add('cut');
      else {
        LIVE.engine.bargeIn(data.reply, interrupt); // Its own voice through the speakers isn't an interruption.
        state(LIVE.text.speaking, 'speaking');
        await LIVE.engine.speak(data.reply, speech);
      }
      LIVE.interruptNow = null; // From here on, Esc / typing stop the song instead.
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
          state(LIVE.music + ' · dites « stop » pour reprendre, « suivant » pour passer.', 'music');
          const how = await playRecommendation(entry);
          LIVE.music = null;
          if (how === 'request') { afterMusic = null; break; } // The listener's own request goes next.
          if (how) afterMusic = how === 'skipped' ? 'stopped' : how;
          if (how === 'stopped') break;
        }
      }
    } catch (error) {
      if (LIVE.active) liveFail(error);
    } finally {
      clearTimeout(slow);
      LIVE.interruptNow = null;
      LIVE.engine.discard(speech);
      LIVE.busy = false;
      if (LIVE.active && LIVE.paused) {
        LIVE.engine.mute(true); // Stay paused: nothing more is said or played until "Reprendre".
        state(LIVE.text.paused, 'paused');
      } else if (LIVE.active) {
        if (LIVE.engine.mode !== 'listening') LIVE.engine.mute(false); // Keep words of an interruption.
        listening();
        const typed = LIVE.pendingText;
        LIVE.pendingText = null;
        if (typed) setTimeout(() => turn('/api/voice/reply', {text: typed}), 0);
        else if (afterMusic && !LIVE.interrupted && !LIVE.requesting) continueAfterMusic(afterMusic);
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
    LIVE.paused = false;
    LIVE.micOff = false;
    setControls();
    state('Connexion du micro…', 'thinking');
    LIVE.engine = new VoiceEngine({
      post: rawPost,
      onPartial: text => { cancelContinue(); showPartial(text); }, // They're talking: no automatic follow-up.
      // During a song, show what the mic hears, so it's clear whether "stop" gets through.
      onHeard: text => { if (LIVE.music) state(LIVE.music + ' · entendu : « ' + text.slice(-60) + ' »', 'music'); },
      onUtterance: text => {
        cancelContinue(); clearPartial(); bubble('user', text);
        const request = LIVE.requesting && LIVE.endMusic;
        LIVE.requesting = false;
        if (request) { LIVE.pendingText = text; LIVE.endMusic('request'); } // "Guide, …" during a song.
        else if (LIVE.busy) LIVE.pendingText = text; // Said while the guide was busy: answered right after.
        else turn('/api/voice/reply', {text});
      },
      onError: () => { reconnectMic(); }, // A dropped connection doesn't end the conversation.
    });
    try {
      if (session.authenticated && contextTracks.length) await saveContext(); // The guide reads it from liked_songs.json.
      const language = $('live-language').value;
      await Promise.all([
        LIVE.engine.start(language).catch(error => { // No mic? Typing still works.
          LIVE.micOff = true;
          liveFail(error);
          if (!LIVE.busy) listening();
        }),
        turn('/api/voice/start', {mode: 'guide', language, ...(resume ? {resume: true} : {})}),
      ]);
    } catch (error) {
      liveFail(error);
      stopEngine();
    }
  }

  function stopEngine() {
    LIVE.active = false;
    LIVE.paused = false;
    LIVE.requesting = false;
    LIVE.interruptNow = null;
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
    if (LIVE.paused) resume(); // Writing a message picks the conversation back up.
    bubble('user', text);
    interruptNow(); // Typing while the guide talks or a song plays cuts in, like speaking does.
    if (LIVE.busy) { LIVE.pendingText = text; return; } // Sent as soon as the current turn wraps up.
    turn('/api/voice/reply', {text});
  });
  $('live-pause').addEventListener('click', () => { if (LIVE.paused) resume(); else pause(); });
  // Esc: cut the guide off (or stop the song) without touching the mouse.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && LIVE.active && !LIVE.paused && (LIVE.interruptNow || LIVE.skipMusic)) {
      event.preventDefault();
      interruptNow();
    }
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
