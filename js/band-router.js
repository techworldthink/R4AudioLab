/**
 * R4 AudioLab - Custom Frequency Band Router
 * Load any song (or Pink/White noise) and route ANY custom frequency range (Min Hz – Max Hz)
 * to ANY output channel (L, R, L+R, multi-channel Ch 3–Ch 8, or separate physical output sockets via setSinkId).
 *
 * Pure ES6+ Web Audio API — zero external dependencies, 100% GitHub Pages compatible.
 */

const BAND_COLORS = [
  '#00f0ff', '#ffaa00', '#a371f7', '#3fb950', '#f85149', '#2f81f7', '#e3b341', '#f778ba'
];

export const BAND_PRESETS = {
  two_way: [
    { name: 'Woofer / Low',  minHz: 20,   maxHz: 2500,  slope: 24, route: 'R',  trimDb: 0 },
    { name: 'Tweeter / High',minHz: 2500, maxHz: 20000, slope: 24, route: 'L',  trimDb: 0 }
  ],
  three_way: [
    { name: 'Bass',          minHz: 20,   maxHz: 250,   slope: 24, route: 'R',  trimDb: 0 },
    { name: 'Mid / Vocals',  minHz: 250,  maxHz: 3500,  slope: 24, route: 'LR', trimDb: 0 },
    { name: 'Treble',        minHz: 3500, maxHz: 20000, slope: 24, route: 'L',  trimDb: 0 }
  ],
  vocal: [
    { name: 'Vocal Band',    minHz: 300,  maxHz: 3400,  slope: 24, route: 'LR', trimDb: 0 }
  ],
  sub_only: [
    { name: 'Sub-Bass Only', minHz: 20,   maxHz: 120,   slope: 36, route: 'LR', trimDb: 0 }
  ],
  four_band: [
    { name: 'Sub',           minHz: 20,   maxHz: 90,    slope: 24, route: 'L',  trimDb: 0 },
    { name: 'Midbass',       minHz: 90,   maxHz: 450,   slope: 24, route: 'R',  trimDb: 0 },
    { name: 'Midrange',      minHz: 450,  maxHz: 4000,  slope: 24, route: 'L',  trimDb: 0 },
    { name: 'Highs',         minHz: 4000, maxHz: 20000, slope: 24, route: 'R',  trimDb: 0 }
  ]
};

export class BandRouter {
  constructor() {
    this.nextId = 1;
    this.audioCtx = null;
    this.audioEl = null;
    this.mediaSourceNode = null;
    this.file = null;
    this.fileName = '';
    this.fileObjectUrl = null;
    this.sourceType = 'file'; // 'file' | 'pink' | 'white'
    this.decodedBuffer = null;
    this.bufferSource = null;
    this.useBufferFallback = false;
    this.bufferStartTime = 0;
    this.bufferOffset = 0;
    this.noiseSource = null;
    this.isPlaying = false;
    this.isLooping = true;
    this.monoSum = true;
    this.masterGainValue = 0.6;
    this.limiterEnabled = true;

    this.routingMode = 'channel'; // 'channel' | 'device'
    this.maxChannels = 2;
    this.outputDevices = [];
    this.sinkIdSupported = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
    this.sinkElements = {};

    // Active custom frequency bands
    this.bands = [];
    this.loadPreset('three_way', false);

    // Web Audio graph & visualizers
    this.graph = null;
    this.masterAnalyser = null;
    this.specBuf = null;
    this.meterBuf = new Float32Array(256);
    this.canvas = null;
    this.ctx = null;
    this.onChange = null;
    this.onTrackEnded = null;
    this._rebuildTimer = null;
  }

  // ─── Band Management ─────────────────────────────────────────────────────────

  loadPreset(key, emit = true) {
    const list = BAND_PRESETS[key] || BAND_PRESETS.two_way;
    this.bands = list.map((b, i) => ({
      id: this.nextId++,
      name: b.name,
      color: BAND_COLORS[i % BAND_COLORS.length],
      minHz: b.minHz,
      maxHz: b.maxHz,
      slope: b.slope,
      route: b.route,
      deviceId: '',
      trimDb: b.trimDb || 0,
      mute: false,
      solo: false,
      levelDb: -120
    }));
    if (emit) {
      this._scheduleRebuild();
      this._emit();
    }
  }

  addBand(partial = {}) {
    const idx = this.bands.length;
    const band = {
      id: this.nextId++,
      name: partial.name || `Band ${idx + 1}`,
      color: BAND_COLORS[idx % BAND_COLORS.length],
      minHz: partial.minHz ?? 500,
      maxHz: partial.maxHz ?? 2000,
      slope: partial.slope ?? 24,
      route: partial.route || 'LR',
      deviceId: '',
      trimDb: partial.trimDb ?? 0,
      mute: false,
      solo: false,
      levelDb: -120
    };
    this.bands.push(band);
    this._scheduleRebuild();
    this._emit();
    return band;
  }

  removeBand(id) {
    if (this.bands.length <= 1) return;
    this.bands = this.bands.filter(b => b.id !== id);
    this._scheduleRebuild();
    this._emit();
  }

  updateBand(id, partial) {
    const b = this.bands.find(x => x.id === id);
    if (!b) return;
    const slopeChanged = partial.slope !== undefined && partial.slope !== b.slope;
    Object.assign(b, partial);
    b.minHz = Math.max(20, Math.min(19500, Number(b.minHz) || 20));
    b.maxHz = Math.max(b.minHz + 20, Math.min(20000, Number(b.maxHz) || 20000));

    if (slopeChanged) {
      this._scheduleRebuild();
    } else if (this.graph && this.graph.bands[id]) {
      const node = this.graph.bands[id];
      const now = this.audioCtx.currentTime;
      const sr = this.audioCtx.sampleRate;
      const lo = Math.max(20, Math.min(sr * 0.45, b.minHz));
      const hi = Math.max(lo + 10, Math.min(sr * 0.45, b.maxHz));
      node.hpNodes.forEach(n => n.frequency.setTargetAtTime(lo, now, 0.015));
      node.lpNodes.forEach(n => n.frequency.setTargetAtTime(hi, now, 0.015));
      this._applyBandGains();
      this._applyChannelRoutes();
    }

    if (partial.deviceId !== undefined && this.routingMode === 'device' && this.graph?.bands[id]?.streamDest) {
      this._attachSinkElement(id, this.graph.bands[id].streamDest.stream, b.deviceId);
    }
    this.renderSpectrum();
    if (typeof this.onChange === 'function') this.onChange(false); // lightweight update
  }

  // ─── Audio Context & Output Discovery ────────────────────────────────────────

  async ensureContext() {
    if (!this.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AC();
      this.maxChannels = Math.min(8, Math.max(2, this.audioCtx.destination.maxChannelCount || 2));
      this._configureDestinationChannels();
    }
    if (this.audioCtx.state === 'suspended') await this.audioCtx.resume();
    return this.audioCtx;
  }

  _configureDestinationChannels() {
    if (!this.audioCtx) return;
    const dest = this.audioCtx.destination;
    if (this.maxChannels > 2 && this.routingMode === 'channel') {
      try {
        dest.channelCountMode = 'explicit';
        dest.channelInterpretation = 'discrete';
        dest.channelCount = this.maxChannels;
      } catch (e) { dest.channelCount = 2; }
    } else {
      try {
        dest.channelCountMode = 'max';
        dest.channelInterpretation = 'speakers';
        dest.channelCount = Math.min(2, dest.maxChannelCount || 2);
      } catch (e) {}
    }
  }

  async refreshOutputDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      this.outputDevices = [];
      return [];
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      this.outputDevices = all.filter(d => d.kind === 'audiooutput');
    } catch (e) {
      this.outputDevices = [];
    }
    return this.outputDevices;
  }

  async setRoutingMode(mode) {
    this.routingMode = mode;
    if (this.isPlaying) await this._buildGraph();
  }

  // ─── File Loading (with MIME hint + ID3/FLAC stripper + decodeAudioData fallback) ──

  _guessMime(file) {
    if (file.type && file.type.startsWith('audio/')) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return ({
      flac: 'audio/flac', mp3: 'audio/mpeg', wav: 'audio/wav',
      ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
      m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm'
    })[ext] || '';
  }

  _findFlacOffset(bytes) {
    if (bytes.length >= 4 && bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return 0;
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const hasFooter = (bytes[5] & 0x10) !== 0;
      const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
      const after = 10 + size + (hasFooter ? 10 : 0);
      if (after + 4 <= bytes.length && bytes[after] === 0x66 && bytes[after + 1] === 0x4c && bytes[after + 2] === 0x61 && bytes[after + 3] === 0x43) {
        return after;
      }
    }
    return -1;
  }

  loadFile(file) {
    if (!file) return;
    if (this.fileObjectUrl) { try { URL.revokeObjectURL(this.fileObjectUrl); } catch (e) {} }
    if (this.bufferSource) { try { this.bufferSource.stop(); this.bufferSource.disconnect(); } catch (e) {} this.bufferSource = null; }

    this.file = file;
    this.fileName = file.name;
    this.sourceType = 'file';
    this.decodedBuffer = null;
    this.useBufferFallback = false;
    this.bufferOffset = 0;

    const mime = this._guessMime(file);
    const blob = mime && file.type !== mime ? new Blob([file], { type: mime }) : file;
    this.fileObjectUrl = URL.createObjectURL(blob);

    if (!this.audioEl) {
      this.audioEl = document.createElement('audio');
      this.audioEl.preload = 'auto';
    }
    this.audioEl.removeAttribute('crossorigin');
    this.audioEl.src = this.fileObjectUrl;
    this.audioEl.loop = this.isLooping;
    this.audioEl.load();
    this.audioEl.onended = () => {
      if (!this.isLooping) {
        this.isPlaying = false;
        if (typeof this.onTrackEnded === 'function') this.onTrackEnded();
      }
    };
  }

  setSourceType(type) {
    if (type === this.sourceType) return;
    const wasPlaying = this.isPlaying;
    this.stop();
    this.sourceType = type;
    if (wasPlaying && type !== 'file') this.play();
  }

  getDuration() {
    if (this.sourceType !== 'file') return 0;
    if (this.useBufferFallback) return this.decodedBuffer ? this.decodedBuffer.duration : 0;
    return this.audioEl && Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0;
  }

  getCurrentTime() {
    if (this.sourceType !== 'file') return 0;
    if (this.useBufferFallback) {
      const dur = this.getDuration();
      if (!this.isPlaying) return this.bufferOffset;
      const elapsed = this.bufferOffset + Math.max(0, this.audioCtx.currentTime - this.bufferStartTime);
      if (dur <= 0) return 0;
      return this.isLooping ? (elapsed % dur) : Math.min(dur, elapsed);
    }
    return this.audioEl ? this.audioEl.currentTime : 0;
  }

  seek(seconds) {
    if (this.sourceType !== 'file') return;
    const dur = this.getDuration();
    const target = Math.max(0, dur > 0 ? Math.min(dur, seconds) : seconds);
    if (this.useBufferFallback) {
      this.bufferOffset = target;
      if (this.isPlaying && this.decodedBuffer && this.graph) this._startBufferPlayback(target);
    } else if (this.audioEl) {
      this.audioEl.currentTime = target;
    }
  }

  // ─── Audio Graph ─────────────────────────────────────────────────────────────

  _scheduleRebuild() {
    if (!this.isPlaying) return;
    clearTimeout(this._rebuildTimer);
    this._rebuildTimer = setTimeout(() => {
      if (this.isPlaying) this._buildGraph();
    }, 50);
  }

  _teardownGraph() {
    if (!this.graph) return;
    try {
      this.graph.sourceBus.disconnect();
      this.graph.masterAnalyser?.disconnect();
      Object.values(this.graph.bands).forEach(n => {
        [...n.hpNodes, ...n.lpNodes, n.gain, n.analyser, n.limiter, n.master].forEach(x => {
          try { x.disconnect(); } catch (e) {}
        });
        if (n.chGains) n.chGains.forEach(g => { try { g.disconnect(); } catch (e) {} });
        if (n.streamDest) { try { n.streamDest.disconnect(); } catch (e) {} }
      });
      this.graph.merger?.disconnect();
    } catch (e) {}
    this.graph = null;
  }

  _makeCascadedFilter(type, freq, slopeDbPerOct) {
    // 12 dB/oct = 1 biquad, 24 = 2 cascaded, 36 = 3 cascaded
    const stages = slopeDbPerOct >= 36 ? 3 : (slopeDbPerOct >= 24 ? 2 : 1);
    const qTable = {
      1: [Math.SQRT1_2],
      2: [0.5412, 1.3066],        // 4th-order Butterworth
      3: [0.5176, 0.7071, 1.9319] // 6th-order Butterworth
    };
    const qs = qTable[stages];
    const sr = this.audioCtx.sampleRate;
    const f = Math.max(20, Math.min(sr * 0.45, freq));
    return qs.map(q => {
      const bq = this.audioCtx.createBiquadFilter();
      bq.type = type;
      bq.frequency.setValueAtTime(f, this.audioCtx.currentTime);
      bq.Q.setValueAtTime(q, this.audioCtx.currentTime);
      return bq;
    });
  }

  async _buildGraph() {
    await this.ensureContext();
    this._configureDestinationChannels();
    this._teardownGraph();

    const sourceBus = this.audioCtx.createGain();
    if (this.monoSum) {
      sourceBus.channelCount = 1;
      sourceBus.channelCountMode = 'explicit';
      sourceBus.channelInterpretation = 'speakers';
    }

    const masterAnalyser = this.audioCtx.createAnalyser();
    masterAnalyser.fftSize = 2048;
    masterAnalyser.smoothingTimeConstant = 0.72;
    this.specBuf = new Float32Array(masterAnalyser.frequencyBinCount);
    sourceBus.connect(masterAnalyser);

    const merger = this.routingMode === 'channel'
      ? this.audioCtx.createChannelMerger(this.maxChannels)
      : null;
    if (merger) merger.connect(this.audioCtx.destination);

    const bandGraph = {};

    for (const band of this.bands) {
      // Only add HPF if minHz > 25 Hz; only add LPF if maxHz < 19500 Hz
      const hpNodes = band.minHz > 25 ? this._makeCascadedFilter('highpass', band.minHz, band.slope) : [];
      const lpNodes = band.maxHz < 19500 ? this._makeCascadedFilter('lowpass', band.maxHz, band.slope) : [];

      const chain = [...hpNodes, ...lpNodes];
      const gain = this.audioCtx.createGain();
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;

      const limiter = this.audioCtx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(this.limiterEnabled ? -1.5 : 0, this.audioCtx.currentTime);
      limiter.ratio.setValueAtTime(this.limiterEnabled ? 12 : 1, this.audioCtx.currentTime);
      limiter.knee.setValueAtTime(6, this.audioCtx.currentTime);
      limiter.attack.setValueAtTime(0.002, this.audioCtx.currentTime);
      limiter.release.setValueAtTime(0.08, this.audioCtx.currentTime);

      const master = this.audioCtx.createGain();
      master.gain.setValueAtTime(this.masterGainValue, this.audioCtx.currentTime);

      if (chain.length > 0) {
        sourceBus.connect(chain[0]);
        for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
        chain[chain.length - 1].connect(gain);
      } else {
        sourceBus.connect(gain);
      }
      gain.connect(analyser);
      analyser.connect(limiter);
      limiter.connect(master);

      const entry = { hpNodes, lpNodes, gain, analyser, limiter, master, chGains: null, streamDest: null };

      if (this.routingMode === 'channel' && merger) {
        const chGains = [];
        for (let ch = 0; ch < this.maxChannels; ch++) {
          const cg = this.audioCtx.createGain();
          cg.gain.setValueAtTime(0, this.audioCtx.currentTime);
          master.connect(cg);
          cg.connect(merger, 0, ch);
          chGains.push(cg);
        }
        entry.chGains = chGains;
      } else {
        const streamDest = this.audioCtx.createMediaStreamDestination();
        master.connect(streamDest);
        entry.streamDest = streamDest;
        await this._attachSinkElement(band.id, streamDest.stream, band.deviceId);
      }

      bandGraph[band.id] = entry;
    }

    this.graph = { sourceBus, masterAnalyser, merger, bands: bandGraph };
    this.masterAnalyser = masterAnalyser;
    this._applyBandGains();
    this._applyChannelRoutes();

    // Connect active source into sourceBus
    if (this.sourceType === 'file') {
      if (this.useBufferFallback) {
        if (this.mediaSourceNode) { try { this.mediaSourceNode.disconnect(); } catch (e) {} }
        if (this.bufferSource) { try { this.bufferSource.disconnect(); } catch (e) {} this.bufferSource.connect(sourceBus); }
      } else if (this.audioEl) {
        if (!this.mediaSourceNode) this.mediaSourceNode = this.audioCtx.createMediaElementSource(this.audioEl);
        else { try { this.mediaSourceNode.disconnect(); } catch (e) {} }
        this.mediaSourceNode.connect(sourceBus);
      }
    } else if (this.noiseSource) {
      try { this.noiseSource.disconnect(); } catch (e) {}
      this.noiseSource.connect(sourceBus);
    }
  }

  async _attachSinkElement(bandId, stream, deviceId) {
    let el = this.sinkElements[bandId];
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.playsInline = true;
      el.style.display = 'none';
      document.body.appendChild(el);
      this.sinkElements[bandId] = el;
    }
    el.srcObject = stream;
    if (this.sinkIdSupported && deviceId) {
      try { await el.setSinkId(deviceId); } catch (e) {}
    }
    try { await el.play(); } catch (e) {}
  }

  _applyBandGains() {
    if (!this.graph) return;
    const anySolo = this.bands.some(b => b.solo);
    const now = this.audioCtx.currentTime;
    this.bands.forEach(b => {
      const node = this.graph.bands[b.id];
      if (!node) return;
      const audible = anySolo ? b.solo : !b.mute;
      const lin = audible ? Math.pow(10, b.trimDb / 20) : 0;
      node.gain.gain.setTargetAtTime(lin, now, 0.015);
    });
  }

  _applyChannelRoutes() {
    if (!this.graph || this.routingMode !== 'channel') return;
    const now = this.audioCtx.currentTime;
    this.bands.forEach(b => {
      const node = this.graph.bands[b.id];
      if (!node || !node.chGains) return;
      for (let ch = 0; ch < node.chGains.length; ch++) {
        let g = 0;
        if (b.route === 'L' && ch === 0) g = 1;
        else if (b.route === 'R' && ch === 1) g = 1;
        else if (b.route === 'LR' && (ch === 0 || ch === 1)) g = 0.707;
        else if (b.route.startsWith('ch')) {
          const idx = parseInt(b.route.slice(2), 10) - 1;
          if (ch === idx) g = 1;
        }
        node.chGains[ch].gain.setTargetAtTime(g, now, 0.015);
      }
    });
  }

  _createNoiseBuffer(type) {
    const sr = this.audioCtx.sampleRate;
    const len = sr * 3;
    const buf = this.audioCtx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    if (type === 'white') {
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.35;
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      }
    }
    return buf;
  }

  _startBufferPlayback(offsetSec = 0) {
    if (this.bufferSource) {
      this.bufferSource.onended = null;
      try { this.bufferSource.stop(); this.bufferSource.disconnect(); } catch (e) {}
      this.bufferSource = null;
    }
    const src = this.audioCtx.createBufferSource();
    src.buffer = this.decodedBuffer;
    src.loop = this.isLooping;
    src.connect(this.graph.sourceBus);
    src.onended = () => {
      if (!this.isLooping && this.isPlaying && this.bufferSource === src) {
        this.isPlaying = false;
        this.bufferOffset = 0;
        if (typeof this.onTrackEnded === 'function') this.onTrackEnded();
      }
    };
    const startAt = Math.max(0, Math.min(this.decodedBuffer.duration - 0.01, offsetSec));
    this.bufferOffset = startAt;
    this.bufferStartTime = this.audioCtx.currentTime;
    src.start(0, startAt);
    this.bufferSource = src;
  }

  async play() {
    if (this.sourceType === 'file' && !this.file) {
      throw new Error('Please load a song first (or click Pink / White Noise).');
    }
    await this.ensureContext();
    await this._buildGraph();

    if (this.sourceType === 'file') {
      if (this.useBufferFallback && this.decodedBuffer) {
        this._startBufferPlayback(this.bufferOffset);
      } else {
        const mime = this._guessMime(this.file);
        let ok = false;
        if (!mime || this.audioEl.canPlayType(mime) !== '') {
          try {
            this.audioEl.loop = this.isLooping;
            await this.audioEl.play();
            ok = true;
          } catch (e) {
            try { this.audioEl.pause(); } catch (err) {}
          }
        }
        if (!ok) {
          const arr = await this.file.arrayBuffer();
          const bytes = new Uint8Array(arr);
          let decoded = null;
          try { decoded = await this.audioCtx.decodeAudioData(arr.slice(0)); }
          catch (e1) {
            const off = this._findFlacOffset(bytes);
            if (off > 0) {
              try { decoded = await this.audioCtx.decodeAudioData(arr.slice(off)); } catch (e2) {}
            }
          }
          if (!decoded) {
            throw new Error(`Could not decode "${this.fileName}" in this browser. Try MP3 / WAV / OGG or Pink Noise.`);
          }
          this.decodedBuffer = decoded;
          this.useBufferFallback = true;
          if (this.mediaSourceNode) { try { this.mediaSourceNode.disconnect(); } catch (e) {} }
          this._startBufferPlayback(this.bufferOffset);
        }
      }
    } else {
      if (this.noiseSource) { try { this.noiseSource.stop(); this.noiseSource.disconnect(); } catch (e) {} }
      const src = this.audioCtx.createBufferSource();
      src.buffer = this._createNoiseBuffer(this.sourceType);
      src.loop = true;
      src.connect(this.graph.sourceBus);
      src.start();
      this.noiseSource = src;
    }
    this.isPlaying = true;
  }

  stop() {
    if (this.useBufferFallback && this.isPlaying && this.audioCtx) this.bufferOffset = this.getCurrentTime();
    if (this.audioEl && !this.audioEl.paused) this.audioEl.pause();
    if (this.bufferSource) {
      this.bufferSource.onended = null;
      try { this.bufferSource.stop(); this.bufferSource.disconnect(); } catch (e) {}
      this.bufferSource = null;
    }
    if (this.noiseSource) {
      try { this.noiseSource.stop(); this.noiseSource.disconnect(); } catch (e) {}
      this.noiseSource = null;
    }
    this.isPlaying = false;
  }

  setMasterGain(val) {
    this.masterGainValue = Math.max(0, Math.min(1, val));
    if (this.graph) {
      const now = this.audioCtx.currentTime;
      Object.values(this.graph.bands).forEach(n => n.master.gain.setTargetAtTime(this.masterGainValue, now, 0.015));
    }
  }

  setLimiter(on) {
    this.limiterEnabled = !!on;
    if (this.graph) {
      const now = this.audioCtx.currentTime;
      Object.values(this.graph.bands).forEach(n => {
        n.limiter.threshold.setValueAtTime(this.limiterEnabled ? -1.5 : 0, now);
        n.limiter.ratio.setValueAtTime(this.limiterEnabled ? 12 : 1, now);
      });
    }
  }

  sampleLevels() {
    const out = {};
    this.bands.forEach(b => {
      const node = this.graph?.bands[b.id];
      if (!node || !this.isPlaying) { b.levelDb = -120; out[b.id] = -120; return; }
      node.analyser.getFloatTimeDomainData(this.meterBuf);
      let s = 0;
      for (let i = 0; i < this.meterBuf.length; i++) s += this.meterBuf[i] * this.meterBuf[i];
      const rms = Math.sqrt(s / this.meterBuf.length);
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
      b.levelDb = db;
      out[b.id] = db;
    });
    return out;
  }

  // ─── Live Spectrum + Colored Band Map Visualizer ─────────────────────────────

  initCanvas(canvasId = 'br-spectrum-canvas') {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
  }

  resizeCanvas() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(rect.width) || 680;
    const h = 230;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.renderSpectrum();
  }

  renderSpectrum() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    const padL = 36, padR = 14, padT = 18, padB = 26;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const minF = 20, maxF = 20000;
    const logMin = Math.log10(minF), logMax = Math.log10(maxF);
    const fToX = f => padL + ((Math.log10(Math.max(minF, Math.min(maxF, f))) - logMin) / (logMax - logMin)) * plotW;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);

    // Draw shaded frequency bands behind spectrum
    const anySolo = this.bands.some(b => b.solo);
    this.bands.forEach((b, idx) => {
      const audible = anySolo ? b.solo : !b.mute;
      const x1 = fToX(b.minHz);
      const x2 = fToX(b.maxHz);
      ctx.globalAlpha = audible ? 0.16 : 0.04;
      ctx.fillStyle = b.color;
      ctx.fillRect(x1, padT, Math.max(2, x2 - x1), plotH);
      ctx.globalAlpha = audible ? 0.85 : 0.25;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x1, padT, Math.max(2, x2 - x1), plotH);

      // Route pill label inside band
      ctx.globalAlpha = audible ? 1 : 0.4;
      ctx.fillStyle = b.color;
      ctx.font = 'bold 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      const routeTxt = this.routingMode === 'device' ? 'OUT' : b.route.toUpperCase();
      if (x2 - x1 > 42) {
        ctx.fillText(`${b.name} → ${routeTxt}`, (x1 + x2) / 2, padT + 14 + (idx % 2) * 12);
      }
      ctx.globalAlpha = 1;
    });

    // Grid ticks
    ctx.font = '9.5px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    [20, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 20000].forEach(f => {
      const x = fToX(f);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
      ctx.fillStyle = '#6b7a90';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, h - 8);
    });

    // Live FFT spectrum curve
    if (this.isPlaying && this.masterAnalyser && this.specBuf) {
      this.masterAnalyser.getFloatFrequencyData(this.specBuf);
      const nyquist = (this.audioCtx?.sampleRate || 48000) / 2;
      const bins = this.specBuf.length;

      ctx.strokeStyle = 'rgba(230, 237, 243, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const f = minF * Math.pow(maxF / minF, i / 180);
        const bin = Math.min(bins - 1, Math.max(0, Math.round((f / nyquist) * bins)));
        const db = Math.max(-96, Math.min(0, this.specBuf[bin]));
        const y = padT + plotH - ((db + 96) / 96) * plotH;
        const x = fToX(f);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = '#8b949e';
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Load a song (or Pink Noise) and press ▶ Play to watch live spectrum & frequency bands', w / 2, padT + plotH / 2 + 12);
    }
  }

  _emit() {
    this.renderSpectrum();
    if (typeof this.onChange === 'function') this.onChange(true);
  }
}
