// Voice conversation: mic -> Gradium STT (WebSocket, short-lived token) -> /api/voice/reply (Gemini)
// -> /api/voice/speak (Gradium TTS) -> speaker. The mic is muted (silence is streamed) while the
// assistant thinks or speaks, so it never hears itself.
const $ = id => document.getElementById(id);
const STT_URL = 'wss://api.gradium.ai/api/speech/asr';
const TTS_URL = 'wss://api.gradium.ai/api/speech/tts';
const END_PROB = 0.5;  // Inactivity probability at the longest VAD horizon that counts as "done".
const END_STEPS = 3;   // Consecutive 80 ms steps above END_PROB before ending the turn.
const MESSAGES = {
  voice_not_configured: 'Voice is not configured: set GRADIUM_API_KEY in .env and restart the server.',
  llm_failed: 'The conversation model did not answer. Check GEMINI_API_KEY (and GEMINI_MODEL if you set it).',
  voice_failed: 'Gradium did not answer. Check GRADIUM_API_KEY and your remaining credits.',
  voice_busy: 'Still answering your last message…',
  voice_not_started: 'Start a conversation first.',
  conversation_full: 'This conversation is getting long. End it and start a new one.',
  invalid_request: 'That input was not accepted.',
  forbidden: 'Your session expired. Reload the page.',
  nothing_to_save: 'Nothing to save yet: say or type at least one message to the Culture Guide first.',
  save_failed: 'Could not save the playlist (Gemini did not answer). Try End again in a moment.',
};

let session = null;
let conv = null;

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST', credentials: 'same-origin',
    headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
    body: JSON.stringify(body || {}),
  });
  if (!response.ok) {
    let code = 'request_failed';
    try { code = (await response.json()).error || code; } catch { /* non-JSON error body */ }
    throw new Error(code);
  }
  return response;
}

function fail(error) {
  $('message').textContent = MESSAGES[error.message] || `Error: ${error.message}`;
}

function setState(text) { $('talk-state').textContent = text; }

// Clear requests to stop, for modes where the model doesn't signal the end itself.
const END_PHRASES = /\b(bye|goodbye|good bye|see you|that'?s (all|enough)|enough( for (now|today))?|end (the |this )?(call|conversation|chat|discussion)|stop (the |this )?(call|conversation|chat|discussion)|hang up|i('m| am) done|i have to go|au revoir|ciao|adi[oó]s|tsch[uü]ss)\b/i;
function wantsToEnd(text) { return typeof text === 'string' && END_PHRASES.test(text); }

function addLine(who, text) {
  const item = document.createElement('li');
  item.className = who;
  const label = document.createElement('strong');
  label.textContent = who === 'bot' ? 'Host' : 'You';
  item.append(label, document.createTextNode(' ' + text));
  $('transcript').append(item);
  item.scrollIntoView({block: 'nearest'});
  return item;
}

// One shared player for 30-second Deezer previews. Full tracks need the Player SDK + Premium.
const preview = {audio: new Audio(), button: null, done: null};

// Full track when the Deezer Player SDK, a login and Premium are available; 30-second preview otherwise.
async function playTrack(track, button) {
  const found = track.deezer || {};
  if (window.DeezerFull && DeezerFull.available() && found.id) {
    stopPreview();
    preview.button = button;
    if (button) button.textContent = '■ Stop';
    try {
      const finished = await DeezerFull.play(found.id);
      if (preview.button === button) { button.textContent = button.dataset.label || '▶ Play'; preview.button = null; }
      return finished;
    } catch {
      if (preview.button === button) preview.button = null;
      // Fall back to the preview below (e.g. not Premium, or the SDK failed to load).
    }
  }
  return found.preview ? playPreview(found.preview, button) : false;
}

// Resolves the pending playPreview() promise with true if it finished on its own, false if stopped.
function stopPreview(finished = false) {
  if (window.DeezerFull && finished !== true) DeezerFull.stop();
  preview.audio.pause();
  if (preview.button) preview.button.textContent = preview.button.dataset.label || '▶ Preview';
  preview.button = null;
  if (preview.done) { const done = preview.done; preview.done = null; done(finished === true); }
}

function playPreview(url, button) {
  stopPreview();
  preview.button = button;
  if (button) button.textContent = '■ Stop';
  preview.audio.src = url;
  return new Promise(resolve => {
    preview.done = resolve;
    preview.audio.onended = () => stopPreview(true);
    preview.audio.onerror = () => stopPreview(true);
    preview.audio.play().catch(() => stopPreview(true));
  });
}

function trackControls(track) {
  const box = document.createElement('span');
  box.className = 'track-controls';
  const found = track.deezer;
  const full = window.DeezerFull && DeezerFull.available() && found && found.id;
  if (found && (found.preview || full)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary small';
    button.textContent = button.dataset.label = full ? '▶ Play' : '▶ Preview';
    button.addEventListener('click', () => {
      if (preview.button === button) stopPreview(); else playTrack(track, button);
    });
    box.append(button);
  }
  if (found && found.link) {
    const link = Object.assign(document.createElement('a'), {href: found.link, target: '_blank', rel: 'noopener', textContent: 'Open in Deezer ↗'});
    box.append(link);
  }
  if (!found) box.append(Object.assign(document.createElement('em'), {textContent: 'not found on Deezer'}));
  return box;
}

function addPlay(track) {
  const item = document.createElement('li');
  item.className = 'play';
  const label = document.createElement('span');
  label.textContent = `▶ [play the music at that moment] ${track.title} — ${track.artist}`;
  if (track.reason) item.title = track.reason;
  item.append(label, trackControls(track));
  $('transcript').append(item);
  item.scrollIntoView({block: 'nearest'});
  return item.querySelector('button');
}

function showPlaylist({file, playlist}) {
  $('playlist-name').textContent = playlist.name;
  $('playlist-description').textContent = playlist.description;
  const queue = [];
  $('playlist-tracks').replaceChildren(...playlist.tracks.map(track => {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = `${track.title} — ${track.artist}`;
    const controls = trackControls(track);
    item.append(title, document.createTextNode(track.reason ? ` · ${track.reason} ` : ' '), controls);
    const button = controls.querySelector('button');
    if (button) queue.push({track, button});
    return item;
  }));
  if (!playlist.tracks.length) $('playlist-tracks').replaceChildren(Object.assign(document.createElement('li'), {textContent: 'No songs were recommended in this conversation.'}));
  $('play-all').hidden = !queue.length;
  $('play-all').textContent = window.DeezerFull && DeezerFull.available() ? '▶ Play the playlist' : '▶ Play all previews';
  $('play-all').onclick = async () => {
    for (const {track, button} of queue) {
      if (!await playTrack(track, button)) break; // Stopped by the listener.
    }
  };
  $('playlist-file').textContent = `Saved to ${file} · ${playlist.deezer_track_ids.length} of ${playlist.tracks.length} songs found on Deezer`;
  $('result').hidden = false;
  $('result').scrollIntoView({block: 'start', behavior: 'smooth'});
}

async function endConversation() {
  const mode = conv && conv.mode;
  stop();
  if (mode !== 'guide') return;
  $('start').disabled = true;
  setState('Saving your playlist…');
  try {
    showPlaylist(await (await post('/api/voice/finish')).json());
    setState('Conversation saved.');
  } catch (error) {
    fail(error);
    setState('Conversation ended.');
  } finally {
    setControls(false);
  }
}

function showPartial() {
  const text = conv.words.join(' ').replace(/\s+/g, ' ').trim();
  if (!conv.partial) conv.partial = addLine('me partial', '');
  conv.partial.lastChild.textContent = ' ' + text;
}

function clearPartial() {
  if (conv && conv.partial) { conv.partial.remove(); conv.partial = null; }
}

function setControls(running) {
  $('start').disabled = running || !session || !session.voiceAvailable;
  $('stop').disabled = !running;
  $('typed').disabled = $('send').disabled = !running;
  for (const id of ['mode', 'language', 'voice-id', 'notes']) $(id).disabled = running;
}

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Streaming speech: open Gradium's TTS socket early (while the reply is still being written), then
// play its 80 ms PCM chunks as they arrive. First sound comes ~0.2 s after the text, instead of
// waiting 7-10 s for a whole WAV file. Falls back to the WAV endpoint if streaming fails.
async function openSpeechStream() {
  const {token, voiceId} = await (await post('/api/voice/token')).json();
  const url = new URL(TTS_URL);
  url.searchParams.set('token', token);
  const ws = new WebSocket(url);
  const stream = {ws, sampleRate: 48000, early: []};
  await new Promise((resolve, reject) => {
    ws.onopen = () => {
      ws.send(JSON.stringify({type: 'setup', model_name: 'default', output_format: 'pcm',
                              ...(voiceId ? {voice_id: voiceId} : {})}));
      resolve();
    };
    ws.onerror = () => reject(new Error('tts_connection_failed'));
  });
  ws.onmessage = event => stream.early.push(event); // Hold messages (e.g. `ready`) until playback starts.
  return stream;
}

function playSpeechStream(stream, text, current) {
  const ctx = current.ctx;
  const sources = new Set();
  let next = 0, finished = false, done;
  const over = new Promise(resolve => { done = resolve; });
  const finish = ok => { if (!finished) { finished = true; done(ok); } };
  const handle = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === 'ready' && message.sample_rate) stream.sampleRate = message.sample_rate;
    else if (message.type === 'audio' && message.audio) {
      const bytes = Uint8Array.from(atob(message.audio), c => c.charCodeAt(0));
      const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1); // 16-bit little-endian mono.
      const buffer = ctx.createBuffer(1, pcm.length, stream.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      next = Math.max(next, ctx.currentTime + 0.05); // Queue chunks back to back, gap-free.
      source.start(next);
      next += buffer.duration;
      sources.add(source);
      source.onended = () => { sources.delete(source); if (stream.complete && !sources.size) finish(true); };
    } else if (message.type === 'end_of_stream' || message.type === 'error') {
      endOfAudio();
    }
  };
  // No audio at all means streaming failed (the caller falls back); otherwise let queued audio finish.
  const endOfAudio = () => {
    if (stream.complete) return;
    stream.complete = true;
    if (next === 0) finish(false);
    else if (!sources.size) finish(true);
  };
  current.stopSpeech = () => {
    for (const source of sources) { try { source.stop(); } catch { /* already stopped */ } }
    sources.clear();
    try { stream.ws.close(); } catch { /* closed */ }
    finish(true);
  };
  stream.used = true;
  stream.ws.onmessage = handle;
  stream.ws.onclose = endOfAudio;
  stream.early.splice(0).forEach(handle);
  stream.ws.send(JSON.stringify({type: 'text', text}));
  stream.ws.send(JSON.stringify({type: 'end_of_stream'}));
  return over;
}

async function speak(text, current, streamReady) {
  const stream = streamReady ? await streamReady.catch(() => null) : null;
  if (stream && stream.ws.readyState === WebSocket.OPEN && current.ctx) {
    if (await playSpeechStream(stream, text, current)) return;
    if (conv !== current) return;
    // Streaming broke before any audio: fall through to the WAV endpoint.
  }
  await speakWav(text, current);
}

async function speakWav(text, current) {
  const response = await post('/api/voice/speak', {text});
  const url = URL.createObjectURL(await response.blob());
  try {
    const audio = new Audio(url);
    current.audio = audio;
    const done = new Promise((resolve, reject) => {
      audio.onended = audio.onpause = resolve;
      audio.onerror = () => reject(new Error('audio_playback_failed'));
    });
    await audio.play();
    await done;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function assistantTurn(path, body) {
  const current = conv;
  current.muted = true;
  clearPartial();
  setState('Thinking…');
  // Connect the voice stream now, in parallel with the reply being written.
  const streamReady = openSpeechStream();
  streamReady.catch(() => { /* speak() falls back to the WAV endpoint */ });
  try {
    const {reply, play, end} = await (await post(path, body)).json();
    if (conv !== current) { streamReady.then(s => s.ws.close(), () => {}); return; }
    // The Culture Guide decides itself (`end`); other modes end on a clear "stop" phrase from the listener.
    current.ending = end === true || (current.mode !== 'guide' && body && wantsToEnd(body.text));
    addLine('bot', reply);
    const buttons = (play || []).map(track => [track, addPlay(track)]);
    setState('Speaking…');
    await speak(reply, current, streamReady);
    // "Play the music at that moment": the preview follows the guide's words; the mic stays muted.
    for (const [track, button] of buttons) {
      if (conv !== current || !button) continue;
      const full = window.DeezerFull && DeezerFull.available();
      setState(`Playing ${full ? '' : 'a preview of '}${track.title}… press Stop to talk sooner.`);
      await playTrack(track, button);
    }
    if (conv === current && current.ending) {
      setState('Ending the conversation…');
      endConversation();
      return;
    }
  } catch (error) {
    if (conv === current) fail(error);
  } finally {
    // A socket opened for a reply that never got spoken would otherwise linger.
    streamReady.then(s => { if (!s.used) s.ws.close(); }, () => {});
    if (conv === current) {
      current.words = [];
      current.highSteps = 0;
      current.muted = false;
      setState('Listening… speak whenever you are ready.');
    }
  }
}

function sendFrame(buffer) {
  const current = conv;
  if (!current || !current.ready || current.ws.readyState !== WebSocket.OPEN) return;
  // Stream silence while muted so the recognizer's clock keeps running.
  const bytes = current.muted ? new Uint8Array(buffer.byteLength) : new Uint8Array(buffer);
  current.ws.send(JSON.stringify({type: 'audio', audio: base64(bytes)}));
}

function handleStt(message) {
  const current = conv;
  if (!current) return;
  if (message.type === 'text' && !current.muted && typeof message.text === 'string') {
    current.words.push(message.text);
    showPartial();
  } else if ((message.type === 'step' || message.type === 'vad') && Array.isArray(message.vad) && message.vad.length) {
    if (current.muted || current.flushing || !current.words.length) return;
    const inactivity = message.vad[message.vad.length - 1].inactivity_prob;
    current.highSteps = inactivity > END_PROB ? current.highSteps + 1 : 0;
    if (current.highSteps >= END_STEPS) {
      current.flushing = true;
      current.ws.send(JSON.stringify({type: 'flush', flush_id: ++current.flushId}));
    }
  } else if (message.type === 'flushed' && current.flushing && message.flush_id === current.flushId) {
    current.flushing = false;
    const text = current.words.join(' ').replace(/\s+/g, ' ').trim();
    current.words = [];
    clearPartial();
    if (text) {
      addLine('me', text);
      assistantTurn('/api/voice/reply', {text});
    }
  } else if (message.type === 'error') {
    $('message').textContent = `Speech recognition error: ${message.message || 'unknown'}`;
  }
}

async function openMic(current) {
  current.stream = await navigator.mediaDevices.getUserMedia({
    audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true},
  });
  current.ctx = new AudioContext();
  await current.ctx.audioWorklet.addModule('/talk-worklet.js');
  const source = current.ctx.createMediaStreamSource(current.stream);
  const capture = new AudioWorkletNode(current.ctx, 'pcm-capture');
  const sink = current.ctx.createGain();
  sink.gain.value = 0; // Keep the worklet pulled by the graph without playing the mic back.
  capture.port.onmessage = event => sendFrame(event.data);
  source.connect(capture).connect(sink).connect(current.ctx.destination);
}

async function openStt(current) {
  const {token} = await (await post('/api/voice/token')).json();
  const url = new URL(STT_URL);
  url.searchParams.set('token', token);
  const ws = new WebSocket(url);
  current.ws = ws;
  await new Promise((resolve, reject) => {
    ws.onopen = () => ws.send(JSON.stringify({
      type: 'setup', model_name: 'default', input_format: 'pcm',
      json_config: {language: $('language').value},
    }));
    ws.onmessage = event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'ready') { current.ready = true; resolve(); }
      else if (!current.ready && message.type === 'error') reject(new Error(`stt_${message.code || 'error'}`));
      else handleStt(message);
    };
    ws.onclose = () => {
      if (!current.ready) reject(new Error('stt_connection_failed'));
      else if (conv === current) { $('message').textContent = 'Speech recognition disconnected.'; endConversation(); }
    };
  });
}

async function start() {
  $('message').textContent = '';
  $('transcript').replaceChildren();
  $('result').hidden = true;
  const current = {muted: true, ready: false, words: [], highSteps: 0, flushing: false, flushId: 0,
                   mode: $('mode').value};
  conv = current;
  setControls(true);
  setState('Connecting microphone…');
  try {
    await openMic(current);
    const body = {mode: $('mode').value, language: $('language').value,
                  notes: $('notes').value.trim(), voiceId: $('voice-id').value.trim()};
    await Promise.all([openStt(current), assistantTurn('/api/voice/start', body)]);
  } catch (error) {
    if (conv === current) { fail(error); stop(); }
  }
}

function stop() {
  const current = conv;
  conv = null;
  if (!current) return;
  try {
    if (current.ws && current.ws.readyState === WebSocket.OPEN) current.ws.send(JSON.stringify({type: 'end_of_stream'}));
    if (current.ws) current.ws.close();
  } catch { /* already closed */ }
  if (current.stream) current.stream.getTracks().forEach(track => track.stop());
  if (current.ctx) current.ctx.close();
  if (current.audio) current.audio.pause();
  if (current.stopSpeech) current.stopSpeech();
  stopPreview();
  if (current.partial) current.partial.remove();
  setControls(false);
  setState('Conversation ended.');
}

$('start').addEventListener('click', start);
$('stop').addEventListener('click', endConversation);
$('type-form').addEventListener('submit', event => {
  event.preventDefault();
  const text = $('typed').value.trim();
  if (!conv || !text || conv.muted) return;
  $('typed').value = '';
  conv.words = [];
  clearPartial();
  addLine('me', text);
  assistantTurn('/api/voice/reply', {text});
});

(async () => {
  try {
    const response = await fetch('/api/session', {credentials: 'same-origin'});
    session = await response.json();
    if (!response.ok) throw new Error(session.error || 'session_failed');
    if (window.DeezerFull) DeezerFull.init(session);
    const deezer = session.authenticated ? 'Deezer connected: your favourites will be used.' : 'Not logged in to Deezer: the conversation still works, just less personalized.';
    $('voice-status').textContent = session.voiceAvailable ? `Ready. ${deezer}` : MESSAGES.voice_not_configured;
  } catch (error) {
    fail(error);
  }
  setControls(false);
})();
