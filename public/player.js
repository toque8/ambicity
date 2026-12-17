(function() {
  const container = document.getElementById('player-container');
  const title = document.getElementById('city-title');
  const pickerMount = document.getElementById('camera-picker');
  let currentHls = null;
  let currentVideo = null;
  let streams = [];
  let currentIndex = 0;
  let audioCtx = null;
  let audioSource = null;
  let gainNode = null;
  let isMuted = false;
  let audioUnlocked = false;
  let useNativeAudio = false;
  let ambience = null;
  let ambientGain = null;
  let ambientVolume = 0.6;
  let ambientWanted = false;
  let ambientType = 'city';
  let liveAudioEnabled = true;
  let fatalCount = 0;
  let iosVideoFs = false;

  try { isMuted = localStorage.getItem('ambicity.muted') === '1'; } catch(e) {}

  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  function createAmbience(ctx, preset) {
    const SR = ctx.sampleRate;
    const cache = {};
    const output = ctx.createGain();
    output.gain.value = 0;
    let running = false;
    let sources = [];
    let nodes = [];
    let timers = [];
    let live = new Set();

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
      const f = 230 + Math.random() * 180;
      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.value = f * (1.003 + Math.random() * 0.005);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500 + Math.random() * 300;
      lp.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = makePan();
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g);
      g.connect(p);
      p.connect(output);
      const dur = 0.15 + Math.random() * 0.4;
      const peak = 0.03 + Math.random() * 0.025;
      const atk = 0.04 + Math.random() * 0.05;
      const rel = 0.2 + Math.random() * 0.3;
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
      o.frequency.setValueAtTime(500 + Math.random() * 240, t);
      const l = ctx.createOscillator();
      l.frequency.value = 0.13 + Math.random() * 0.1;
      const lg = ctx.createGain();
      lg.gain.value = 100 + Math.random() * 80;
      l.connect(lg);
      lg.connect(o.frequency);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1000;
      lp.Q.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = makePan();
      o.connect(lp);
      lp.connect(g);
      g.connect(p);
      p.connect(output);
      const dur = 8 + Math.random() * 9;
      const peak = 0.015 + Math.random() * 0.015;
      const fin = 2.5 + Math.random() * 1.5;
      const fout = 2.5 + Math.random() * 1.5;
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

    function clink(t) {
      const n = 1 + (Math.random() < 0.45 ? 1 : 0) + (Math.random() < 0.2 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const tt = t + i * (0.12 + Math.random() * 0.25);
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = 1400 + Math.random() * 1400;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2200;
        lp.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.value = 0;
        const p = makePan();
        o.connect(lp);
        lp.connect(g);
        g.connect(p);
        p.connect(output);
        const peak = 0.012 + Math.random() * 0.013;
        const dec = 0.08 + Math.random() * 0.14;
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(peak, tt + 0.004 + Math.random() * 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, tt + dec);
        o.start(tt);
        o.stop(tt + dec + 0.05);
        track([o], [lp, g, p]);
      }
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
      if (preset === 'harbor') {
        layer('brown', 12, 'lowpass', 90, 0.5, 0.24);
        const wind = layer('pink', 10, 'bandpass', 500, 0.4, 0.02);
        lfo(0.06, 0.008, wind.g.gain);
        lfo(0.045, 120, wind.f.frequency);
      } else {
        layer('brown', 10, 'lowpass', 110, 0.5, 0.32);
        layer('pink', 8, 'bandpass', 650, 0.6, 0.018);
        const cafe = layer('pink', 12, 'bandpass', 480, 1.1, 0.024);
        lfo(0.19, 0.009, cafe.g.gain);
        lfo(0.31, 0.006, cafe.g.gain);
        lfo(2.3, 0.004, cafe.g.gain);
        schedule(() => {
          const ht = ctx.currentTime + 0.05;
          horn(ht);
          if (Math.random() < 0.25) horn(ht + 0.4 + Math.random() * 0.35);
        }, 8000, 20000, 20000, 60000);
        schedule(() => clink(ctx.currentTime + 0.03), 6000, 15000, 12000, 35000);
        schedule(() => siren(ctx.currentTime + 0.05), 45000, 120000, 90000, 240000);
      }
      const t = ctx.currentTime;
      output.gain.cancelScheduledValues(t);
      output.gain.setValueAtTime(0, t);
      output.gain.linearRampToValueAtTime(0.8, t + 1.2);
    }

    function stop() {
      if (!running) return;
      running = false;
      timers.forEach(id => clearTimeout(id));
      timers = [];
      const t = ctx.currentTime;
      output.gain.cancelScheduledValues(t);
      output.gain.setValueAtTime(output.gain.value, t);
      output.gain.linearRampToValueAtTime(0, t + 0.2);
      const os = sources, on = nodes, ol = live;
      sources = [];
      nodes = [];
      live = new Set();
      setTimeout(() => {
        os.forEach(s => { try { s.stop(); } catch(e) {} });
        on.forEach(n => { try { n.disconnect(); } catch(e) {} });
        ol.forEach(fn => fn());
      }, 260);
    }

    return { output, start, stop };
  }

  const poster = document.createElement('div');
  poster.className = 'cam-poster';
  container.appendChild(poster);

  const controlsBar = document.createElement('div');
  controlsBar.className = 'bottom-controls';
  controlsBar.innerHTML = `
    <button id="btn-pause" class="control-btn" type="button" title="Pause/Play" aria-label="Pause or play">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>
    </button>
    <button id="btn-mute" class="control-btn" type="button" title="Toggle Sound" aria-label="Toggle sound" aria-pressed="false">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
    </button>
    <button id="btn-fullscreen" class="control-btn" type="button" title="Fullscreen" aria-label="Toggle fullscreen">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
    </button>
  `;
  container.appendChild(controlsBar);

  const btnPause = document.getElementById('btn-pause');
  const btnMute = document.getElementById('btn-mute');
  const btnFullscreen = document.getElementById('btn-fullscreen');

  const svgPause = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
  const svgPlay = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
  const svgMuteOn = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
  const svgMuteOff = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;
  const svgFsOn = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;
  const svgFsOff = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;

  function updateControls() {
    if (!currentVideo) return;
    btnPause.innerHTML = currentVideo.paused ? svgPlay : svgPause;
    btnMute.innerHTML = isMuted ? svgMuteOff : svgMuteOn;
    btnMute.setAttribute('aria-pressed', String(!isMuted));
  }

  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function updateFsIcon() {
    const active = !!fsElement() || iosVideoFs;
    btnFullscreen.innerHTML = active ? svgFsOff : svgFsOn;
    btnFullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
  }

  function toggleFullscreen() {
    if (fsElement()) {
      if (document.exitFullscreen) document.exitFullscreen().catch(()=>{});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    if (iosVideoFs) {
      try { currentVideo.webkitExitFullscreen(); } catch(e) {}
      return;
    }
    const el = document.documentElement;
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(()=>{});
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else if (currentVideo && currentVideo.webkitEnterFullscreen) {
      try { currentVideo.webkitEnterFullscreen(); } catch(e) {}
    }
  }

  document.addEventListener('fullscreenchange', updateFsIcon);
  document.addEventListener('webkitfullscreenchange', updateFsIcon);
  btnFullscreen.addEventListener('click', toggleFullscreen);

  function setMuted(m) {
    isMuted = m;
    try { localStorage.setItem('ambicity.muted', m ? '1' : '0'); } catch(e) {}
    if (useNativeAudio) {
      if (currentVideo) currentVideo.muted = m || !liveAudioEnabled;
    } else if (gainNode && audioCtx) {
      gainNode.gain.setTargetAtTime(m ? 0 : (liveAudioEnabled ? 1.0 : 0), audioCtx.currentTime, 0.05);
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
      video.muted = isMuted || !liveAudioEnabled;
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
        gainNode.gain.linearRampToValueAtTime(isMuted ? 0 : (liveAudioEnabled ? 1.0 : 0), audioCtx.currentTime + 0.3);
        audioSource.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        video.muted = false;
        video.volume = 1;
      } catch(e) {
        useNativeAudio = true;
        video.muted = isMuted || !liveAudioEnabled;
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
        ambience = createAmbience(audioCtx, ambientType);
        ambience.output.connect(ambientGain);
      } catch(e) {
        ambience = null;
      }
    }
  }

  function ensureAudio() {
    if (!currentVideo) return;
    if (useNativeAudio) currentVideo.muted = isMuted || !liveAudioEnabled;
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
    audioUnlocked = true;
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
    const firstGesture = !audioUnlocked;
    audioUnlocked = true;
    setMuted(!isMuted);
    if (firstGesture && currentVideo.paused) startPlayback();
  });

  const picker = document.createElement('div');
  picker.className = 'cam-picker';
  const pickerBtn = document.createElement('button');
  pickerBtn.type = 'button';
  pickerBtn.className = 'cam-picker-btn';
  pickerBtn.setAttribute('aria-haspopup', 'listbox');
  pickerBtn.setAttribute('aria-expanded', 'false');
  pickerBtn.innerHTML = `
    <img class="cam-picker-thumb" alt="" referrerpolicy="no-referrer">
    <span class="cam-picker-name"></span>
    <svg class="cam-picker-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
  `;
  const pickerPanel = document.createElement('div');
  pickerPanel.className = 'cam-picker-panel';
  pickerPanel.setAttribute('role', 'listbox');
  pickerPanel.hidden = true;
  picker.appendChild(pickerBtn);
  picker.appendChild(pickerPanel);
  pickerMount.appendChild(picker);

  let pickerOpen = false;
  function setPickerOpen(o) {
    pickerOpen = o;
    pickerPanel.hidden = !o;
    pickerBtn.setAttribute('aria-expanded', String(o));
  }
  pickerBtn.addEventListener('click', () => setPickerOpen(!pickerOpen));
  document.addEventListener('click', (e) => {
    if (pickerOpen && !picker.contains(e.target)) setPickerOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pickerOpen) setPickerOpen(false);
  });

  function buildPickerOptions() {
    pickerPanel.innerHTML = '';
    streams.forEach((cam, i) => {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'cam-option';
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', 'false');
      const img = document.createElement('img');
      img.className = 'cam-option-thumb';
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = cam.thumbnail || '';
      const name = document.createElement('span');
      name.className = 'cam-option-name';
      name.textContent = cam.city;
      opt.appendChild(img);
      opt.appendChild(name);
      opt.addEventListener('click', () => {
        setPickerOpen(false);
        playCamera(i);
      });
      pickerPanel.appendChild(opt);
    });
  }

  function refreshPicker() {
    const cam = streams[currentIndex];
    if (!cam) return;
    pickerBtn.querySelector('.cam-picker-thumb').src = cam.thumbnail || '';
    pickerBtn.querySelector('.cam-picker-name').textContent = cam.city;
    pickerPanel.querySelectorAll('.cam-option').forEach((o, i) => {
      o.setAttribute('aria-selected', String(i === currentIndex));
    });
  }

  fetch('/streams.json')
    .then(r => r.json())
    .then(data => {
      streams = data;
      buildPickerOptions();
      let start = 0;
      try {
        const s = parseInt(localStorage.getItem('ambicity.cam'), 10);
        if (!isNaN(s) && s >= 0 && s < streams.length) start = s;
      } catch(e) {}
      if (streams.length > 0) playCamera(start);
    });

  function cleanup() {
    cleanupAudio();
    ambientWanted = false;
    ambientType = 'city';
    liveAudioEnabled = true;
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

    currentIndex = index;
    try { localStorage.setItem('ambicity.cam', String(index)); } catch(e) {}

    cleanup();
    fatalCount = 0;
    title.textContent = camera.city;
    title.style.opacity = '1';
    poster.style.backgroundImage = camera.thumbnail ? 'url("' + camera.thumbnail + '")' : 'none';

    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('muted', '');
    video.setAttribute('preload', 'auto');
    container.appendChild(video);
    currentVideo = video;

    ambientWanted = false;
    ambientType = 'city';
    ambientVolume = 0.6;
    if (camera.ambient && (camera.ambient.type === 'city' || camera.ambient.type === 'harbor')) {
      ambientWanted = true;
      ambientType = camera.ambient.type;
      const v = Number(camera.ambient.volume);
      ambientVolume = isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6;
    }
    liveAudioEnabled = camera.liveAudio !== false;

    const Hls = window.Hls;
    const hlsSupported = !!(Hls && Hls.isSupported());
    useNativeAudio = isSafari || !hlsSupported;

    if (!audioUnlocked) {
      const overlay = document.createElement('div');
      overlay.className = 'play-overlay';
      overlay.innerHTML = '<button class="play-btn" type="button">Play</button>';
      container.appendChild(overlay);
      overlay.querySelector('.play-btn').addEventListener('click', function() {
        startPlayback();
      });
    }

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
      if (!isMuted && liveAudioEnabled && !useNativeAudio && gainNode && audioCtx && audioCtx.state === 'running') {
        gainNode.gain.setTargetAtTime(0.3, audioCtx.currentTime, 0.1);
      }
    });

    const restoreGain = () => {
      if (!isMuted && liveAudioEnabled && !useNativeAudio && gainNode && audioCtx) {
        gainNode.gain.setTargetAtTime(1.0, audioCtx.currentTime, 0.1);
      }
    };
    video.addEventListener('canplay', restoreGain);
    video.addEventListener('playing', () => {
      fatalCount = 0;
      restoreGain();
    });

    video.addEventListener('webkitbeginfullscreen', () => { iosVideoFs = true; updateFsIcon(); });
    video.addEventListener('webkitendfullscreen', () => { iosVideoFs = false; updateFsIcon(); });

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
              fatalCount++;
              if (fatalCount < 3) {
                playCamera(currentIndex);
              } else {
                cleanup();
                title.textContent = camera.city;
                title.style.opacity = '1';
              }
          }
        }
      });

    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = apiUrl;
    }

    refreshPicker();
    if (audioUnlocked) startPlayback();
    updateControls();
    updateFsIcon();
  }

  window.addEventListener('beforeunload', cleanup);
})();
