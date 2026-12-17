(function() {
  const select = document.getElementById('city-select');
  const container = document.getElementById('player-container');
  const title = document.getElementById('city-title');
  let currentHls = null;
  let currentVideo = null;
  let streams = [];
  let audioCtx = null;
  let audioSource = null;
  let gainNode = null;
  let isMuted = true;
  let useNativeAudio = false;
  let ambience = null;
  let ambientGain = null;
  let ambientVolume = 0.6;
  let ambientWanted = false;

  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  function createCityAmbience(ctx) {
    const SR = ctx.sampleRate;
    const cache = {};
    const output = ctx.createGain();
    output.gain.value = 0;
    let running = false;
    let sources = [];
    let nodes = [];
    let timers = [];
    let live = new Set();
    let hissGain = null;
    let hissFilter = null;
    const hissBase = 0.05;

    function noiseBuffer(color, seconds) {
      const key = color + '_' + seconds;
      if (cache[key]) return cache[key];
      const fade = Math.floor(SR * 0.5);
      const len = Math.floor(SR * seconds);
      const buf = ctx.createBuffer(2, len, SR);
      for (let ch = 0; ch < 2; ch++) {
        const raw = new Float32Array(len + fade);
        let b0 = 0, b1 = 0, b2 = 0, br = 0;
        for (let i = 0; i < len + fade; i++) {
          const w = Math.random() * 2 - 1;
          if (color === 'brown') {
            br = (br + 0.02 * w) / 1.02;
            raw[i] = br * 3.5;
          } else {
            b0 = 0.99765 * b0 + w * 0.0990460;
            b1 = 0.96300 * b1 + w * 0.2965164;
            b2 = 0.57000 * b2 + w * 1.0526913;
            raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
          }
        }
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          d[i] = i < fade ? raw[i] * (i / fade) + raw[len + i] * (1 - i / fade) : raw[i];
        }
      }
      cache[key] = buf;
      return buf;
    }

    function layer(color, seconds, type, freq, q, gainVal) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(color, seconds);
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      src.connect(f);
      f.connect(g);
      g.connect(output);
      src.start();
      sources.push(src);
      nodes.push(f, g);
      return { src, f, g };
    }

    function lfo(rate, depth, param) {
      const o = ctx.createOscillator();
      o.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g);
      g.connect(param);
      o.start();
      sources.push(o);
      nodes.push(g);
    }

    function makePan() {
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.random() * 1.4 - 0.7;
        return p;
      }
      return ctx.createGain();
    }

    function track(oscs, chain) {
      const clean = () => {
        oscs.forEach(o => { try { o.stop(); } catch(e) {} });
        chain.forEach(n => { try { n.disconnect(); } catch(e) {} });
        live.delete(clean);
      };
      live.add(clean);
      oscs[0].onended = clean;
    }

    function horn(t) {
      const f = 240 + Math.random() * 220;
      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.value = f * (1.003 + Math.random() * 0.006);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650 + Math.random() * 450;
      lp.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = makePan();
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      g.connect(p);
      p.connect(output);
      const dur = 0.16 + Math.random() * 0.5;
      const peak = 0.05 + Math.random() * 0.07;
      const atk = 0.03 + Math.random() * 0.05;
      const rel = 0.15 + Math.random() * 0.3;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + atk);
      g.gain.setValueAtTime(peak, t + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
      const end = t + dur + rel + 0.1;
      o1.start(t);
      o2.start(t);
      o1.stop(end);
      o2.stop(end);
      track([o1, o2], [lp, g, p]);
    }

    function siren(t) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(520 + Math.random() * 260, t);
      const l = ctx.createOscillator();
      l.frequency.value = 0.14 + Math.random() * 0.12;
      const lg = ctx.createGain();
      lg.gain.value = 110 + Math.random() * 90;
      l.connect(lg);
      lg.connect(o.frequency);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      lp.Q.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = makePan();
      o.connect(lp);
      lp.connect(g);
      g.connect(p);
      p.connect(output);
      const dur = 7 + Math.random() * 9;
      const peak = 0.02 + Math.random() * 0.02;
      const fin = 2 + Math.random() * 1.5;
      const fout = 2 + Math.random() * 1.5;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + fin);
      g.gain.setValueAtTime(peak, t + dur - fout);
      g.gain.linearRampToValueAtTime(0, t + dur);
      o.start(t);
      l.start(t);
      o.stop(t + dur + 0.1);
      l.stop(t + dur + 0.1);
      track([o, l], [lp, g, p, lg]);
    }

    function passBy(t) {
      if (!hissGain || !hissFilter) return;
      const up = 0.8 + Math.random() * 1.4;
      const down = 1.6 + Math.random() * 2.6;
      const peak = hissBase * (1.7 + Math.random() * 1.3);
      const g = hissGain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(peak, t + up);
      g.linearRampToValueAtTime(hissBase, t + up + down);
      const f = hissFilter.frequency;
      f.cancelScheduledValues(t);
      f.setValueAtTime(f.value, t);
      f.linearRampToValueAtTime(2400 + Math.random() * 700, t + up);
      f.linearRampToValueAtTime(1800, t + up + down);
    }

    function schedule(fn, firstLo, firstHi, lo, hi) {
      const arm = (a, b) => {
        const id = setTimeout(() => {
          if (!running) return;
          fn();
          arm(lo, hi);
        }, a + Math.random() * (b - a));
        timers.push(id);
      };
      arm(firstLo, firstHi);
    }

    function start() {
      if (running) return;
      running = true;
      const rumble = layer('brown', 10, 'lowpass', 160, 0.6, 0.5);
      lfo(0.07, 0.18, rumble.g.gain);
      lfo(0.113, 0.10, rumble.g.gain);
      const hiss = layer('pink', 8, 'bandpass', 1800, 0.5, hissBase);
      hissGain = hiss.g;
      hissFilter = hiss.f;
      lfo(0.09, 0.02, hiss.g.gain);
      const murmur = layer('pink', 12, 'bandpass', 700, 1.2, 0.06);
      lfo(0.21, 0.025, murmur.g.gain);
      lfo(0.337, 0.015, murmur.g.gain);
      const chatter = layer('pink', 6, 'bandpass', 2400, 2.0, 0.015);
      lfo(3.1, 0.006, chatter.g.gain);
      lfo(0.13, 0.006, chatter.g.gain);
      const t = ctx.currentTime;
      output.gain.cancelScheduledValues(t);
      output.gain.setValueAtTime(0, t);
      output.gain.linearRampToValueAtTime(1, t + 0.8);
      schedule(() => {
        const ht = ctx.currentTime + 0.05;
        horn(ht);
        if (Math.random() < 0.35) horn(ht + 0.35 + Math.random() * 0.35);
      }, 4000, 14000, 14000, 45000);
      schedule(() => siren(ctx.currentTime + 0.05), 45000, 120000, 90000, 240000);
      schedule(() => passBy(ctx.currentTime + 0.02), 3000, 9000, 7000, 19000);
    }

    function stop() {
      if (!running) return;
      running = false;
      timers.forEach(id => clearTimeout(id));
      timers = [];
      const t = ctx.currentTime;
      output.gain.cancelScheduledValues(t);
      output.gain.setValueAtTime(output.gain.value, t);
      output.gain.linearRampToValueAtTime(0, t + 0.15);
      const os = sources, on = nodes, ol = live;
      sources = [];
      nodes = [];
      live = new Set();
      hissGain = null;
      hissFilter = null;
      setTimeout(() => {
        os.forEach(s => { try { s.stop(); } catch(e) {} });
        on.forEach(n => { try { n.disconnect(); } catch(e) {} });
        ol.forEach(fn => fn());
      }, 220);
    }

    return { output, start, stop };
  }

  const controlsBar = document.createElement('div');
  controlsBar.className = 'bottom-controls';
  controlsBar.innerHTML = `
    <button id="btn-pause" class="control-btn" title="Pause/Play">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>
    </button>
    <button id="btn-mute" class="control-btn" title="Toggle Sound">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
    </button>
  `;
  container.appendChild(controlsBar);

  const btnPause = document.getElementById('btn-pause');
  const btnMute = document.getElementById('btn-mute');

  const svgPause = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
  const svgPlay = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
  const svgMuteOn = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
  const svgMuteOff = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;

  function updateControls() {
    if (!currentVideo) return;
    btnPause.innerHTML = currentVideo.paused ? svgPlay : svgPause;
    btnMute.innerHTML = isMuted ? svgMuteOff : svgMuteOn;
  }

  function setMuted(m) {
    isMuted = m;
    if (useNativeAudio) {
      if (currentVideo) currentVideo.muted = m;
    } else if (gainNode && audioCtx) {
      gainNode.gain.setTargetAtTime(m ? 0 : 1.0, audioCtx.currentTime, 0.05);
    }
    if (ambientGain && audioCtx) {
      ambientGain.gain.setTargetAtTime(m ? 0 : ambientVolume, audioCtx.currentTime, 0.05);
    }
    updateControls();
  }

  function cleanupAudio() {
    if (ambience) {
      try { ambience.stop(); ambience.output.disconnect(); } catch(e) {}
      ambience = null;
    }
    if (audioSource) {
      try { audioSource.disconnect(); } catch(e) {}
      audioSource = null;
    }
    if (gainNode) {
      try { gainNode.disconnect(); } catch(e) {}
      gainNode = null;
    }
    if (ambientGain) {
      try { ambientGain.disconnect(); } catch(e) {}
      ambientGain = null;
    }
    if (audioCtx) {
      try { audioCtx.close(); } catch(e) {}
      audioCtx = null;
    }
  }

  function initAudioShadow(video) {
    cleanupAudio();
    if (useNativeAudio) {
      video.muted = isMuted;
      video.volume = 1;
    } else {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)({
          latencyHint: 'playback',
          sampleRate: 48000
        });
        audioSource = audioCtx.createMediaElementSource(video);
        gainNode = audioCtx.createGain();
        gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
        gainNode.gain.linearRampToValueAtTime(isMuted ? 0 : 1.0, audioCtx.currentTime + 0.3);
        audioSource.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        video.muted = false;
        video.volume = 1;
      } catch(e) {
        useNativeAudio = true;
        video.muted = isMuted;
        video.volume = 1;
      }
    }
    if (ambientWanted) {
      try {
        if (!audioCtx) {
          audioCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
        }
        ambientGain = audioCtx.createGain();
        ambientGain.gain.value = isMuted ? 0 : ambientVolume;
        ambientGain.connect(audioCtx.destination);
        ambience = createCityAmbience(audioCtx);
        ambience.output.connect(ambientGain);
      } catch(e) {
        ambience = null;
      }
    }
  }

  function ensureAudio() {
    if (!currentVideo) return;
    if (useNativeAudio) currentVideo.muted = isMuted;
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return;
    }
    initAudioShadow(currentVideo);
  }

  function syncAmbient() {
    if (!ambience || !currentVideo) return;
    if (currentVideo.paused) {
      ambience.stop();
    } else {
      ambience.start();
    }
  }

  function startPlayback() {
    if (!currentVideo) return;
    ensureAudio();
    currentVideo.play().catch(()=>{});
    syncAmbient();
    const ov = container.querySelector('.play-overlay');
    if (ov) ov.remove();
    container.classList.add('playing');
    updateControls();
  }

  btnPause.addEventListener('click', () => {
    if (!currentVideo) return;
    if (currentVideo.paused) {
      startPlayback();
    } else {
      currentVideo.pause();
    }
    updateControls();
  });

  btnMute.addEventListener('click', () => {
    if (!currentVideo) return;
    ensureAudio();
    setMuted(!isMuted);
  });

  fetch('/streams.json')
    .then(r => r.json())
    .then(data => {
      streams = data;
      streams.forEach((camera, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = camera.city;
        select.appendChild(option);
      });
      if (streams.length > 0) playCamera(0);
    });

  function cleanup() {
    cleanupAudio();
    ambientWanted = false;
    isMuted = true;
    useNativeAudio = false;
    if (currentHls) { currentHls.destroy(); currentHls = null; }
    if (currentVideo) {
      currentVideo.pause();
      currentVideo.src = '';
      currentVideo.load();
      currentVideo.remove();
      currentVideo = null;
    }
    const overlay = container.querySelector('.play-overlay');
    if (overlay) overlay.remove();
    container.classList.remove('playing');
    title.style.opacity = '1';
    updateControls();
  }

  function playCamera(index) {
    const camera = streams[index];
    if (!camera) return;

    cleanup();
    title.textContent = camera.city;
    title.style.opacity = '1';

    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.setAttribute('preload', 'auto');
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'cover';
    container.appendChild(video);
    currentVideo = video;

    ambientWanted = false;
    ambientVolume = 0.6;
    if (camera.ambient && camera.ambient.type === 'city') {
      ambientWanted = true;
      const v = Number(camera.ambient.volume);
      ambientVolume = isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6;
    }

    const Hls = window.Hls;
    const hlsSupported = !!(Hls && Hls.isSupported());
    useNativeAudio = isSafari || !hlsSupported;

    const overlay = document.createElement('div');
    overlay.className = 'play-overlay';
    overlay.innerHTML = '<button class="play-btn">Play</button>';
    container.appendChild(overlay);

    overlay.querySelector('.play-btn').addEventListener('click', function() {
      isMuted = false;
      startPlayback();
    });

    video.addEventListener('play', () => {
      container.classList.add('playing');
      title.style.opacity = '0';
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      syncAmbient();
      updateControls();
    });

    video.addEventListener('pause', () => {
      syncAmbient();
      updateControls();
    });
    video.addEventListener('volumechange', updateControls);

    video.addEventListener('waiting', () => {
      if (!isMuted && !useNativeAudio && gainNode && audioCtx && audioCtx.state === 'running') {
        gainNode.gain.setTargetAtTime(0.3, audioCtx.currentTime, 0.1);
      }
    });

    const restoreGain = () => {
      if (!isMuted && !useNativeAudio && gainNode && audioCtx) {
        gainNode.gain.setTargetAtTime(1.0, audioCtx.currentTime, 0.1);
      }
    };
    video.addEventListener('canplay', restoreGain);
    video.addEventListener('playing', restoreGain);

    const apiUrl = `/api/get-stream?source=${camera.source}&sourceParams=${encodeURIComponent(JSON.stringify(camera.sourceParams))}`;

    if (hlsSupported) {
      currentHls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        liveDurationInfinity: true,

        liveSyncDuration: 10,
        liveMaxLatencyDuration: 20,

        maxBufferLength: 20,
        maxMaxBufferLength: 30,
        maxBufferSize: 150 * 1000 * 1000,
        backBufferLength: 15,

        nudgeMaxRetry: 5,
        nudgeOffset: 0.2,
        maxBufferHole: 1.0,

        maxAudioFramesDrift: 3,
        forceKeyFrameOnDemuxerError: true,
        stretchShortVideoTrack: true,

        testBandwidth: false,
        startLevel: 0,
        maxAutoLevel: 0,
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: 8000000,

        fragLoadingMaxRetry: 10,
        fragLoadingRetryDelay: 600,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3
      });

      currentHls.loadSource(apiUrl);
      currentHls.attachMedia(video);

      currentHls.on(Hls.Events.ERROR, function(event, data) {
        if (data.fatal) {
          switch(data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              currentHls.loadSource(apiUrl);
              currentHls.startLoad();
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              currentHls.recoverMediaError();
              break;
            default:
              cleanup();
              title.textContent = camera.city;
              title.style.opacity = '1';
          }
        }
      });

    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = apiUrl;
    }

    updateControls();
  }

  select.addEventListener('change', function() { playCamera(this.value); });
  window.addEventListener('beforeunload', cleanup);
})();
