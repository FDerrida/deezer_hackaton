'use strict';
// Reads the shareable summary aloud in the persona's voice, with the conversation's playlist in the
// background (make_summary/summary_constraints.json): at every "[Artist — Track]" checkpoint the
// background music switches to that track; it never stops while the narrator reads, and keeps playing after.
// Uses app.js (summaryData, resolvedTracks, selectTrack/player, session) and voice-engine.js.
(() => {
  const BED = 0.3; // Music volume under the narration, as a fraction of the Lecteur's slider.
  const slider = () => Math.min(1, Math.max(0, Number($('volume').value) || 0.2));
  let narration = null; // {engine, stopped}
  let music = null;     // The background music of the last reading (kept playing after it).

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

  // What the narrator reads: the words before the first checkpoint, then one part per checkpoint
  // (its "Artist — Track", read aloud, plus the words up to the next checkpoint).
  function parts(text, checkpoints) {
    const out = [{say: '', checkpoint: null, index: -1}];
    let n = 0;
    for (const piece of text.split(/(\[[^\[\]]+\])/)) {
      if (/^\[[^\[\]]+\]$/.test(piece)) {
        out.push({say: piece.slice(1, -1), checkpoint: checkpoints[n] || null, index: n});
        n++;
      } else out[out.length - 1].say += piece;
    }
    return out.filter(part => part.say.trim());
  }

  // Background music: the full track with the Deezer player when the logged-in account can play it,
  // otherwise its 30-second preview (looped). Switching starts the new track before the old one stops.
  function backgroundMusic() {
    let audio = null, onPlayer = false, volume = BED, stopped = false;
    const apply = () => {
      if (audio) audio.volume = slider() * volume;
      if (onPlayer && player) player.setVolume(slider() * volume);
    };
    return {
      async play(checkpoint) {
        if (stopped) return;
        const full = session.authenticated && resolvedTracks.find(r => String(r.track.id) === checkpoint.deezer_track_id
          && r.track.media?.rights?.sub?.available === true);
        if (full) {
          try {
            await selectTrack(full.track);
            if (stopped) return;
            if (player && selectedTrack === full.track) {
              player.setVolume(slider() * volume);
              player.play();
              if (audio) { audio.pause(); audio = null; }
              onPlayer = true;
              return;
            }
          } catch { /* Fall back to the preview. */ }
        }
        if (!checkpoint.preview) return; // Nothing playable: the previous track keeps playing.
        const next = new Audio(checkpoint.preview);
        next.loop = true;
        next.volume = slider() * volume;
        try { await next.play(); } catch { return; }
        if (stopped) { next.pause(); return; } // Stopped while it was loading.
        if (audio) audio.pause();
        if (onPlayer && player) player.pause();
        audio = next; onPlayer = false;
      },
      duck(on) { volume = on ? BED : 1; apply(); },
      stop() {
        stopped = true;
        if (audio) { audio.pause(); audio = null; }
        if (onPlayer && player) { player.pause(); player.setVolume(slider()); }
        onPlayer = false;
      },
    };
  }

  function highlight(index) {
    for (const mark of $('summary-output').querySelectorAll('.checkpoint')) {
      mark.classList.toggle('now', Number(mark.dataset.index) === index);
    }
  }

  function controls(reading) {
    $('play-summary').hidden = reading;
    $('stop-summary').hidden = !reading && !music;
    $('generate-summary').disabled = reading;
  }

  async function read() {
    const data = summaryData;
    if (!data || !data.summary) return;
    stop();
    const engine = new VoiceEngine({post: rawPost});
    engine.voiceId = data.voiceId || '';
    const run = narration = {engine, stopped: false};
    music = backgroundMusic();
    const bed = music;
    controls(true);
    $('summary-status').textContent = 'Lecture du résumé' + (data.personaName ? ' par ' + data.personaName : '') + '…';
    const list = parts(data.summary, data.checkpoints || []);
    let next = engine.openSpeech(); // The next part's voice connects while the current one is read.
    next.catch(() => {});
    let switching = Promise.resolve(); // Music switches run in order, without holding up the voice.
    try {
      for (let i = 0; i < list.length && !run.stopped; i++) {
        const part = list[i];
        highlight(part.index);
        if (part.checkpoint) { // The music switches right at the checkpoint.
          const checkpoint = part.checkpoint;
          switching = switching.then(() => (run.stopped ? null : bed.play(checkpoint))).catch(() => {});
        }
        const speech = next;
        next = i + 1 < list.length ? engine.openSpeech() : null;
        if (next) next.catch(() => {});
        if (run.stopped) { engine.discard(speech); break; }
        await engine.speak(part.say.replace(/\s+/g, ' ').trim(), speech);
      }
      await switching;
      if (!run.stopped) {
        bed.duck(false); // Narration over: the music carries on at the normal volume.
        $('summary-status').textContent = 'Résumé lu · la musique continue (« ■ Arrêter » ou Pause dans le Lecteur).';
      }
    } catch (error) {
      if (!run.stopped) $('summary-status').textContent = 'Lecture impossible (' + (error?.message || 'erreur') + ').';
    } finally {
      if (next) engine.discard(next);
      engine.stopSpeaking();
      if (engine.ctx) engine.ctx.close().catch(() => {});
      if (narration === run) { narration = null; highlight(-2); controls(false); } // Not if a new reading took over.
    }
  }

  // Stops the narration and its background music.
  function stop() {
    if (narration) { narration.stopped = true; narration.engine.stopSpeaking(); narration = null; }
    if (music) { music.stop(); music = null; }
    highlight(-2);
    controls(false);
  }

  $('play-summary').addEventListener('click', () => { read(); });
  $('stop-summary').addEventListener('click', () => {
    stop();
    $('summary-status').textContent = 'Lecture arrêtée.';
  });
  $('volume').addEventListener('input', () => { if (music) music.duck(Boolean(narration)); });
  window.summaryVoice = {stop};
})();
