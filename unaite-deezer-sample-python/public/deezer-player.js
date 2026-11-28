'use strict';
// Full-track Deezer playback for the talk page, using the same Player SDK setup as app.js.
// Needs: the SDK installed (npm run sdk:install), DEEZER_APP_ID, a Deezer login and a Premium account.
// window.DeezerFull.play(trackId) resolves true when the track ends, false when stopped or on failure.
(() => {
  const originalFetch = window.fetch.bind(window);
  let session = null, player = null, sdkLoading = null, finish = null, lastPosition = 0;

  async function post(path, payload = {}) {
    const response = await originalFetch(path, {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(payload)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'request_failed');
    return data;
  }

  async function gql(query, variables = {}) {
    const result = await post('/api/pipe', {query, variables});
    if (result.errors?.length || !result.data) throw new Error('graphql_failed');
    return result.data;
  }

  // The SDK calls Pipe and the media CDN directly; route both through the local relays, as app.js does.
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (session && url === 'https://pipe.deezer.com/api') {
      const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
      const parsed = JSON.parse(body);
      return originalFetch('/api/pipe', {method: 'POST', credentials: 'same-origin',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
        body: JSON.stringify({query: parsed.query, variables: parsed.variables || {}})});
    }
    if (session && url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
      return originalFetch('/api/media', {method: 'POST', credentials: 'same-origin',
        signal: init?.signal || (input instanceof Request ? input.signal : undefined),
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
        body: JSON.stringify({url, range: headers.get('Range') || ''})});
    }
    return originalFetch(input, init);
  };

  function loadSdk() {
    sdkLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/sdk-player.js';
      script.onload = resolve;
      script.onerror = () => { sdkLoading = null; reject(new Error('sdk_missing')); };
      document.head.append(script);
    });
    return sdkLoading;
  }

  function done(finished) {
    if (finish) { const resolve = finish; finish = null; resolve(finished); }
  }

  async function ensurePlayer() {
    if (player) return player;
    await loadSdk();
    const permissions = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
    if (permissions.permissions?.access?.hasLimitedPermissions !== false) throw new Error('playback_failed');
    const instance = new DeezerPlayer();
    instance.subscribeOnPlaybackStateChanged(state => {
      const name = String(state.playerState || '');
      if (/end|complete|finish/i.test(name)) done(true);
    });
    instance.subscribeOnPlaybackProgress(({position, duration}) => {
      // Track end detection: the position stops just short of the duration, or wraps back to 0.
      if (duration > 0 && position >= duration - 0.75) done(true);
      if (finish && lastPosition > 5 && position < 1) done(true);
      lastPosition = position || 0;
    });
    instance.subscribeOnPlayerError(() => done(false));
    await instance.init({
      app: {id: session.appId, name: 'Unaite Deezer Culture Guide', version: '1.0.0'}, debug: false,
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
      adsMediaProvider: {fetchAds: async () => { throw new Error('playback_failed'); }},
      adsMediaRenderer: {playAds: () => { instance.pause(); done(false); }},
      defaultAudioQuality: DeezerAudioQualities.MP3_128,
    });
    instance.setVolume(0.6);
    player = instance;
    return player;
  }

  window.DeezerFull = {
    init(currentSession) { session = currentSession; },
    // Full tracks are possible when the SDK is installed, the app id is set and the user is logged in.
    available() { return Boolean(session && session.sdkAvailable && session.appId && session.authenticated); },
    async play(trackId) {
      this.stop();
      const p = await ensurePlayer();
      const id = String(trackId);
      p.queueList.setQueue([Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, id),
        new StreamContext(id, PlayableType.TRACK.name), ListenType.MOD)]);
      lastPosition = 0;
      const ended = new Promise(resolve => { finish = resolve; });
      p.play();
      return ended;
    },
    stop() {
      if (player) player.pause();
      done(false);
    },
  };
})();
