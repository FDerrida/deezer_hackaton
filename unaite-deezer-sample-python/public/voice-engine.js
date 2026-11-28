'use strict';
// Voice engine for the Culture Guide: microphone -> Gradium STT (with semantic turn-taking) and
// streaming Gradium TTS -> speaker. Page-independent: the page supplies `post` and callbacks.
//
//   const engine = new VoiceEngine({post, onPartial, onUtterance, onError});
//   await engine.start('fr');            // mic + speech recognition
//   const ready = engine.openSpeech();   // connect the voice early (while the reply is written)
//   await engine.speak(text, ready);     // streams audio; resolves when finished
//   engine.mute(true/false); engine.stop();
(() => {
  const STT_URL = 'wss://api.gradium.ai/api/speech/asr';
  const TTS_URL = 'wss://api.gradium.ai/api/speech/tts';
  // Turn-taking: let the listener pause to think without being cut off.
  const END_PROB = 0.7;  // Inactivity probability (longest VAD horizon) that counts as "done talking".
  const END_STEPS = 6;   // Consecutive 80 ms steps above END_PROB (~0.5 s) before the words are flushed.
  const HOLD_MS = 900;   // Then wait this long more; if the listener speaks again, it's the same turn.
  const HOLD_UNFINISHED_MS = 2200; // Longer when the sentence trails off ("and...", "because...", "um").
  const UNFINISHED = /\b(and|but|or|so|because|like|then|with|the|a|an|to|of|um+|uh+|er+|hmm+|et|mais|ou|donc|parce|que|avec|le|la|les|un|une|de|euh+|y|pero|porque|con|el|und|aber|weil)[\s,.…-]*$/i;
  const STT_DELAY_FRAMES = 10; // 0.8 s of look-ahead (default ~1.3 s): words and commands arrive sooner.

  function base64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  class VoiceEngine {
    constructor({post, onPartial = () => {}, onUtterance = () => {}, onError = () => {}, onHeard = () => {}}) {
      Object.assign(this, {post, onPartial, onUtterance, onError, onHeard});
      this.running = false;
      // 'muted', 'listening' (normal turns), 'bargein' (the guide is speaking: real speech interrupts it)
      // or 'commands' (music playing: only stop/pause/skip count).
      this.mode = 'muted';
      this.onCommand = null;
      this.words = []; this.highSteps = 0; this.flushing = false; this.flushId = 0;
      this.sources = new Set(); this.wav = null;
    }

    async token() {
      const response = await this.post('/api/voice/token');
      return response.json ? response.json() : response; // Works with fetch Responses or parsed JSON.
    }

    // ---- Listening ----
    async start(language) {
      this.running = true;
      this.language = language;
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true},
      });
      this.ctx = this.ctx || new AudioContext(); // May already exist if the guide spoke first.
      await this.ctx.audioWorklet.addModule('/talk-worklet.js'); // Resamples the mic to 24 kHz PCM frames.
      const source = this.ctx.createMediaStreamSource(this.stream);
      const capture = new AudioWorkletNode(this.ctx, 'pcm-capture');
      const sink = this.ctx.createGain();
      sink.gain.value = 0; // Keep the worklet running without playing the mic back.
      capture.port.onmessage = event => this.sendFrame(event.data);
      source.connect(capture).connect(sink).connect(this.ctx.destination);
      await this.openStt(language);
    }

    async openStt(language) {
      const {token} = await this.token();
      const url = new URL(STT_URL);
      url.searchParams.set('token', token);
      const ws = new WebSocket(url);
      this.stt = ws;
      await new Promise((resolve, reject) => {
        ws.onopen = () => ws.send(JSON.stringify({type: 'setup', model_name: 'default', input_format: 'pcm',
                                                  json_config: {language, delay_in_frames: STT_DELAY_FRAMES}}));
        ws.onmessage = event => {
          let message;
          try { message = JSON.parse(event.data); } catch { return; }
          if (message.type === 'ready') { this.sttReady = true; resolve(); }
          else if (!this.sttReady && message.type === 'error') reject(new Error('stt_' + (message.code || 'error')));
          else this.handleStt(message);
        };
        ws.onclose = () => {
          if (this.stt !== ws) return; // An old socket replaced by reconnect().
          if (!this.sttReady) reject(new Error('stt_connection_failed'));
          else if (this.running) this.onError(new Error('stt_disconnected'));
        };
      });
    }

    // The recognition socket dropped (network blip, server restart): open a new one, keeping the mic.
    async reconnect() {
      if (!this.running) return;
      const old = this.stt;
      this.sttReady = false;
      this.flushing = false;
      this.clearWords();
      try { if (old) old.close(); } catch { /* closed */ }
      await this.openStt(this.language);
    }

    sendFrame(buffer) {
      if (!this.sttReady || !this.stt || this.stt.readyState !== WebSocket.OPEN) return;
      // Silence while the guide speaks keeps the recognizer's clock running without hearing itself.
      const bytes = this.mode === 'muted' ? new Uint8Array(buffer.byteLength) : new Uint8Array(buffer);
      this.stt.send(JSON.stringify({type: 'audio', audio: base64(bytes)}));
    }

    handleStt(message) {
      if (message.type === 'text' && typeof message.text === 'string') {
        if (this.mode === 'commands') {
          // React on the word itself, without waiting for the end of the sentence. A few recent pieces are
          // checked together, so "stop" + "the music" split over two messages still counts.
          this.recent = [...(this.recent || []), message.text].slice(-4);
          const heard = this.recent.join(' ');
          this.onHeard(heard);
          if (!this.onCommand) return;
          // The page decides: 'stop' (leave music mode), 'done' (handled, keep listening for commands),
          // {listen: words} (a request to the guide: collect the rest of the sentence as a normal turn).
          const result = this.onCommand(heard);
          if (result === 'stop' || (result && result.listen !== undefined)) {
            this.onCommand = null;
            this.mode = 'listening';
            this.recent = [];
            this.clearWords();
            if (result.listen) { this.words.push(result.listen); this.onPartial(this.transcript()); }
          } else if (result === 'done') {
            this.recent = []; // Don't run the same command twice.
          }
          return;
        }
        if (this.mode === 'bargein') {
          // The guide is talking (or thinking). Real speech from the listener interrupts it; words that
          // are just the guide's own voice coming back through the speakers are ignored.
          if (this.isEcho(message.text)) return;
          this.mode = 'listening';
          const interrupt = this.onBargeIn;
          this.onBargeIn = null;
          if (interrupt) interrupt();
        }
        if (this.mode !== 'listening') return;
        if (this.holdTimer) { clearTimeout(this.holdTimer); this.holdTimer = null; } // Still talking: same turn.
        this.words.push(message.text);
        this.onPartial(this.transcript());
      } else if ((message.type === 'step' || message.type === 'vad') && Array.isArray(message.vad) && message.vad.length) {
        if (this.mode !== 'listening' || this.flushing || this.holdTimer || !this.words.length) return;
        const inactivity = message.vad[message.vad.length - 1].inactivity_prob;
        this.highSteps = inactivity > END_PROB ? this.highSteps + 1 : 0;
        if (this.highSteps >= END_STEPS) {
          this.flushing = true;
          this.stt.send(JSON.stringify({type: 'flush', flush_id: ++this.flushId}));
        }
      } else if (message.type === 'flushed' && this.flushing && message.flush_id === this.flushId) {
        this.flushing = false;
        this.highSteps = 0;
        const text = this.transcript();
        if (!text || this.mode !== 'listening') return;
        // Don't answer yet: give the listener a moment to carry on. New words cancel the timer.
        const wait = UNFINISHED.test(text) ? HOLD_UNFINISHED_MS : HOLD_MS;
        this.holdTimer = setTimeout(() => {
          this.holdTimer = null;
          const said = this.transcript();
          this.clearWords();
          if (said && this.mode === 'listening') this.onUtterance(said);
        }, wait);
      }
    }

    transcript() { return this.words.join(' ').replace(/\s+/g, ' ').trim(); }
    clearWords() {
      this.words = []; this.highSteps = 0;
      if (this.holdTimer) { clearTimeout(this.holdTimer); this.holdTimer = null; }
    }

    mute(on) {
      this.mode = on ? 'muted' : 'listening';
      this.onCommand = null;
      this.onBargeIn = null;
      if (on) this.clearWords();
    }

    // While the guide thinks or speaks `text`: keep listening, and call `onBargeIn()` as soon as the
    // listener really starts talking (their words then continue as a normal turn).
    bargeIn(text, onBargeIn) {
      this.clearWords();
      this.flushing = false;
      this.onCommand = null;
      this.echoWords = new Set(VoiceEngine.words(text));
      this.onBargeIn = onBargeIn;
      this.mode = 'bargein';
    }

    static words(text) {
      return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .split(/[^a-z0-9']+/).filter(word => word.length > 1);
    }

    // Recognised words that mostly belong to what the guide is saying are its own voice (echo).
    isEcho(text) {
      const words = VoiceEngine.words(text);
      if (!words.length) return true; // Noise or a filler sound: not an interruption.
      const known = words.filter(word => this.echoWords && this.echoWords.has(word)).length;
      return known / words.length >= 0.6;
    }

    // While music plays: lyrics come through the mic too, so every recognised piece goes to
    // `onCommand(recentText)`, which picks out real commands (see handleStt for its return values).
    listenForCommands(onCommand) {
      this.clearWords();
      this.recent = [];
      this.flushing = false;
      this.onCommand = onCommand;
      this.mode = 'commands';
    }

    // ---- Speaking (streaming) ----
    // Connect the TTS socket early, while the reply is still being generated.
    async openSpeech() {
      const {token, voiceId: sessionVoice} = await this.token();
      const voiceId = this.voiceId || sessionVoice; // `engine.voiceId` picks a voice (e.g. the summary's narrator).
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
      ws.onmessage = event => stream.early.push(event);
      return stream;
    }

    discard(streamReady) {
      if (streamReady) streamReady.then(s => { if (!s.used) s.ws.close(); }, () => {});
    }

    async speak(text, streamReady) {
      const stream = streamReady ? await streamReady.catch(() => null) : null;
      if (!this.ctx) this.ctx = new AudioContext(); // The greeting can come before the mic is ready.
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      if (stream && stream.ws.readyState === WebSocket.OPEN) {
        if (await this.playStream(stream, text)) return;
      }
      await this.speakWav(text); // Fallback: whole WAV file.
    }

    // Plays 16-bit little-endian mono PCM chunks back to back. Resolves true when done, false if no audio came.
    playStream(stream, text) {
      const ctx = this.ctx;
      let next = 0, finished = false, done;
      const over = new Promise(resolve => { done = resolve; });
      const finish = ok => { if (!finished) { finished = true; done(ok); } };
      const endOfAudio = () => {
        if (stream.complete) return;
        stream.complete = true;
        if (next === 0) finish(false);
        else if (!this.sources.size) finish(true);
      };
      const handle = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'ready' && message.sample_rate) stream.sampleRate = message.sample_rate;
        else if (message.type === 'audio' && message.audio) {
          const bytes = Uint8Array.from(atob(message.audio), c => c.charCodeAt(0));
          const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
          const buffer = ctx.createBuffer(1, pcm.length, stream.sampleRate);
          const channel = buffer.getChannelData(0);
          for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          next = Math.max(next, ctx.currentTime + 0.05);
          source.start(next);
          next += buffer.duration;
          this.sources.add(source);
          source.onended = () => { this.sources.delete(source); if (stream.complete && !this.sources.size) finish(true); };
        } else if (message.type === 'end_of_stream' || message.type === 'error') endOfAudio();
      };
      this.stopSpeech = () => {
        for (const source of this.sources) { try { source.stop(); } catch { /* stopped */ } }
        this.sources.clear();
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

    async speakWav(text) {
      const response = await this.post('/api/voice/speak', {text, ...(this.voiceId ? {voiceId: this.voiceId} : {})}, {raw: true});
      const blob = response.blob ? await response.blob() : response;
      const url = URL.createObjectURL(blob);
      try {
        this.wav = new Audio(url);
        const done = new Promise(resolve => { this.wav.onended = this.wav.onpause = this.wav.onerror = resolve; });
        await this.wav.play();
        await done;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    stopSpeaking() {
      if (this.stopSpeech) this.stopSpeech();
      if (this.wav) this.wav.pause();
    }

    stop() {
      this.running = false;
      this.clearWords();
      this.stopSpeaking();
      try {
        if (this.stt && this.stt.readyState === WebSocket.OPEN) this.stt.send(JSON.stringify({type: 'end_of_stream'}));
        if (this.stt) this.stt.close();
      } catch { /* closed */ }
      if (this.stream) this.stream.getTracks().forEach(track => track.stop());
      if (this.ctx) this.ctx.close();
      this.sttReady = false;
    }
  }

  window.VoiceEngine = VoiceEngine;
})();
