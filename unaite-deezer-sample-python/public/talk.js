// Voice conversation: mic -> Gradium STT (WebSocket, short-lived token) -> /api/voice/reply (Claude)
// -> /api/voice/speak (Gradium TTS) -> speaker. The mic is muted (silence is streamed) while the
// assistant thinks or speaks, so it never hears itself.
const $ = id => document.getElementById(id);
const STT_URL = 'wss://api.gradium.ai/api/speech/asr';
const END_PROB = 0.5;  // Inactivity probability at the longest VAD horizon that counts as "done".
const END_STEPS = 3;   // Consecutive 80 ms steps above END_PROB before ending the turn.
const MESSAGES = {
  voice_not_configured: 'Voice is not configured: set GRADIUM_API_KEY in .env and restart the server.',
  llm_failed: 'The conversation model did not answer. Check your Anthropic credentials (ANTHROPIC_API_KEY).',
  voice_failed: 'Gradium did not answer. Check GRADIUM_API_KEY and your remaining credits.',
  voice_busy: 'Still answering your last message…',
  voice_not_started: 'Start a conversation first.',
  conversation_full: 'This conversation is getting long. End it and start a new one.',
  invalid_request: 'That input was not accepted.',
  forbidden: 'Your session expired. Reload the page.',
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

async function speak(text, current) {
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
  try {
    const {reply} = await (await post(path, body)).json();
    if (conv !== current) return;
    addLine('bot', reply);
    setState('Speaking…');
    await speak(reply, current);
  } catch (error) {
    if (conv === current) fail(error);
  } finally {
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
      else if (conv === current) { $('message').textContent = 'Speech recognition disconnected.'; stop(); }
    };
  });
}

async function start() {
  $('message').textContent = '';
  $('transcript').replaceChildren();
  const current = {muted: true, ready: false, words: [], highSteps: 0, flushing: false, flushId: 0};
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
  if (current.partial) current.partial.remove();
  setControls(false);
  setState('Conversation ended.');
}

$('start').addEventListener('click', start);
$('stop').addEventListener('click', stop);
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
    const deezer = session.authenticated ? 'Deezer connected: your favourites will be used.' : 'Not logged in to Deezer: the conversation still works, just less personalized.';
    $('voice-status').textContent = session.voiceAvailable ? `Ready. ${deezer}` : MESSAGES.voice_not_configured;
  } catch (error) {
    fail(error);
  }
  setControls(false);
})();
