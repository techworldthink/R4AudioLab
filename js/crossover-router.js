/**
 * R4 AudioLab - Real-Time Active Crossover Simulator & Multi-Channel / Multi-Device Router
 * - Play any local audio file (.mp3, .wav, .flac, .ogg, .m4a) OR built-in Pink/White Noise
 * - Real-time Web Audio crossover filter bank (1st–4th order LR / Butterworth / Bessel)
 * - Route Woofer, Midrange, and Tweeter independently to:
 *     1. Left (L), Right (R), Both (L+R), or Mute on ANY stereo output
 *     2. Discrete channels (Ch 1–Ch 8) on multi-channel USB/surround interfaces
 *     3. Separate physical output sockets (via setSinkId in Chrome/Edge)
 * - Per-band Solo, Mute, Polarity Invert (+/−), Level Trim (dB), and live RMS meters
 */

export class CrossoverRouter {
  constructor() {
    this.audioCtx = null;
    this.audioEl = null;
    this.mediaSourceNode = null;
    this.noiseSource = null;
    this.bufferSource = null;
    this.decodedBuffer = null;
    this.useBufferFallback = false;
    this.bufferStartTime = 0;
    this.bufferOffset = 0;
    this.file = null;
    this.onTrackEnded = null;
    this.sourceBus = null;         // Mono-summed input bus feeding all bands
    this.sourceType = 'file';      // 'file' | 'pink' | 'white'
    this.fileName = '';
    this.fileObjectUrl = null;
    this.isPlaying = false;
    this.isLooping = true;

    // Master safety stage
    this.masterGainValue = 0.45;   // Safe default (~-7 dB)
    this.limiterEnabled = true;

    // Output hardware capability
    this.routingMode = 'channel';  // 'channel' | 'device'
    this.maxChannels = 2;
    this.outputDevices = [];
    this.sinkIdSupported = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

    // Current crossover parameters (synced from CrossoverDesigner)
    this.xoverParams = {
      topology: '2way',
      order: 2,
      alignment: 'lr',
      fc: 3000,
      fLow: 400,
      fHigh: 3000
    };

    // Per-band user routing & controls
    this.bands = {
      woofer:  { route: 'R',  deviceId: '', trimDb: 0, invert: false, mute: false, solo: false, levelDb: -120 },
      mid:     { route: 'LR', deviceId: '', trimDb: 0, invert: false, mute: false, solo: false, levelDb: -120 },
      tweeter: { route: 'L',  deviceId: '', trimDb: 0, invert: true,  mute: false, solo: false, levelDb: -120 }
    };

    // Custom passive-part simulation override (exact 0th / 1st / 2nd order per driver)
    this.customSim = null;

    // Active Web Audio graph objects
    this.graph = null;
    this.sinkElements = {};        // { woofer: Audio, mid: Audio, tweeter: Audio }
    this.meterBuf = new Float32Array(256);
    this._rebuildTimer = null;
  }

  async ensureContext() {
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
      this.maxChannels = Math.min(8, Math.max(2, this.audioCtx.destination.maxChannelCount || 2));
      this._configureDestinationChannels();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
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
      } catch (e) {
        dest.channelCount = 2;
      }
    } else {
      try {
        dest.channelCountMode = 'max';
        dest.channelInterpretation = 'speakers';
        dest.channelCount = Math.min(2, dest.maxChannelCount || 2);
      } catch (e) {}
    }
  }

  async refreshOutputDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      this.outputDevices = [];
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.outputDevices = devices.filter(d => d.kind === 'audiooutput');
    } catch (e) {
      console.warn('Could not enumerate output devices:', e);
      this.outputDevices = [];
    }
    return this.outputDevices;
  }

  // ─── Audio File & Test Noise Sources ─────────────────────────────────────────

  _findFlacOffset(bytes) {
    // Already starts with 'fLaC'
    if (bytes.length >= 4 && bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
      return 0;
    }
    // Check for ID3v2 header prepended before 'fLaC' (very common on ripped CDs)
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const hasFooter = (bytes[5] & 0x10) !== 0;
      const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
      const afterId3 = 10 + size + (hasFooter ? 10 : 0);
      if (afterId3 + 4 <= bytes.length &&
          bytes[afterId3] === 0x66 && bytes[afterId3 + 1] === 0x4c &&
          bytes[afterId3 + 2] === 0x61 && bytes[afterId3 + 3] === 0x43) {
        return afterId3;
      }
    }
    // Scan first 256 KB for 'fLaC' in case of non-standard leading padding
    const limit = Math.min(bytes.length - 4, 262144);
    for (let i = 1; i < limit; i++) {
      if (bytes[i] === 0x66 && bytes[i + 1] === 0x4c && bytes[i + 2] === 0x61 && bytes[i + 3] === 0x43) {
        return i;
      }
    }
    return -1;
  }

  _inspectAudioHeader(bytes) {
    if (bytes.length < 12) return { format: 'Unknown (file too small)', detail: '' };
    const ascii = (start, len) => String.fromCharCode(...bytes.slice(start, start + len));
    const head4 = ascii(0, 4);
    const hex4 = Array.from(bytes.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join(' ');

    const flacOff = this._findFlacOffset(bytes);
    if (flacOff >= 0) {
      let detail = flacOff > 0 ? `ID3/header offset ${flacOff}B` : '';
      // Parse 34-byte STREAMINFO metadata block right after 'fLaC' + 4-byte header
      const si = flacOff + 8;
      if ((bytes[flacOff + 4] & 0x7f) === 0 && si + 14 <= bytes.length) {
        const sr = (bytes[si + 10] << 12) | (bytes[si + 11] << 4) | (bytes[si + 12] >> 4);
        const ch = ((bytes[si + 12] >> 1) & 0x07) + 1;
        const bps = (((bytes[si + 12] & 0x01) << 4) | (bytes[si + 13] >> 4)) + 1;
        detail = `${sr} Hz, ${bps}-bit, ${ch}ch${flacOff > 0 ? ` (ID3/offset ${flacOff}B)` : ''}`;
      }
      return { format: flacOff > 0 ? 'FLAC (with prepended tag/header)' : 'FLAC', mime: 'audio/flac', flacOffset: flacOff, detail };
    }
    if (head4 === 'RIFF' && ascii(8, 4) === 'WAVE') return { format: 'WAV', mime: 'audio/wav', detail: 'RIFF/WAVE' };
    if (head4 === 'OggS') return { format: 'OGG / Opus / Vorbis', mime: 'audio/ogg', detail: 'OggS' };
    if (ascii(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
      return { format: 'MP3', mime: 'audio/mpeg', detail: ascii(0, 3) === 'ID3' ? 'ID3-tagged MP3' : 'MPEG frame' };
    }
    if (ascii(4, 4) === 'ftyp') return { format: 'MP4 / M4A / ALAC', mime: 'audio/mp4', detail: `brand "${ascii(8, 4)}"` };
    if (head4 === 'MAC ') return { format: "Monkey's Audio (APE)", detail: 'unsupported in browsers' };
    if (head4 === 'wvpk') return { format: 'WavPack (WV)', detail: 'unsupported in browsers' };
    if (head4 === 'DSD ' || head4 === 'FRM8') return { format: 'DSD / DSF / DFF', detail: 'unsupported in browsers' };
    if (bytes[0] === 0x30 && bytes[1] === 0x26 && bytes[2] === 0xb2 && bytes[3] === 0x75) {
      return { format: 'WMA / ASF', detail: 'unsupported in browsers' };
    }
    return { format: `Unknown (bytes: ${hex4})`, detail: `"${head4.replace(/[^\x20-\x7e]/g, '.')}"` };
  }

  _guessMimeType(file) {
    if (file.type && file.type.startsWith('audio/')) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const map = {
      flac: 'audio/flac',
      mp3:  'audio/mpeg',
      wav:  'audio/wav',
      ogg:  'audio/ogg',
      oga:  'audio/ogg',
      opus: 'audio/ogg',
      m4a:  'audio/mp4',
      mp4:  'audio/mp4',
      aac:  'audio/aac',
      webm: 'audio/webm'
    };
    return map[ext] || '';
  }

  loadFile(file) {
    if (!file) return;
    if (this.fileObjectUrl) {
      try { URL.revokeObjectURL(this.fileObjectUrl); } catch (e) {}
    }
    if (this.bufferSource) {
      try { this.bufferSource.stop(); this.bufferSource.disconnect(); } catch (e) {}
      this.bufferSource = null;
    }

    this.file = file;
    this.fileName = file.name;
    this.sourceType = 'file';
    this.decodedBuffer = null;
    this.useBufferFallback = false;
    this.bufferOffset = 0;

    // Ensure proper MIME type hint on blob URL (some OSes report empty type for .flac)
    const mime = this._guessMimeType(file);
    const typedBlob = mime && file.type !== mime ? new Blob([file], { type: mime }) : file;
    this.fileObjectUrl = URL.createObjectURL(typedBlob);

    if (!this.audioEl) {
      this.audioEl = document.createElement('audio');
      this.audioEl.preload = 'auto';
    }
    // Do NOT set crossOrigin for local blob: URLs (avoids spurious failures in some browsers)
    this.audioEl.removeAttribute('crossorigin');
    this.audioEl.src = this.fileObjectUrl;
    this.audioEl.loop = this.isLooping;
    this.audioEl.load();
    return this.audioEl;
  }

  setSourceType(type) {
    if (type === this.sourceType) return;
    const wasPlaying = this.isPlaying;
    this.stop();
    this.sourceType = type;
    if (wasPlaying && type !== 'file') {
      this.play();
    }
  }

  setLooping(loop) {
    this.isLooping = !!loop;
    if (this.audioEl) this.audioEl.loop = this.isLooping;
    if (this.bufferSource) this.bufferSource.loop = this.isLooping;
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
      if (this.isPlaying && this.decodedBuffer && this.graph) {
        this._startBufferPlayback(target);
      }
    } else if (this.audioEl) {
      this.audioEl.currentTime = target;
    }
  }

  _createNoiseBuffer(type) {
    const sr = this.audioCtx.sampleRate;
    const len = sr * 3;
    const buf = this.audioCtx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.35;
      }
    } else {
      // Voss-McCartney pink noise (equal energy per octave — best for speaker testing!)
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      }
    }
    return buf;
  }

  // ─── Filter Construction (Exact Bilinear 1st Order + Cascaded Biquads) ───────

  _createFirstOrderIIR(type, freq) {
    const sr = this.audioCtx.sampleRate;
    const clampedF = Math.max(20, Math.min(sr * 0.45, freq));
    const K = Math.tan((Math.PI * clampedF) / sr);
    const norm = 1 / (1 + K);
    const a = [1, (K - 1) * norm];
    const b = type === 'lp' ? [K * norm, K * norm] : [norm, -norm];
    return this.audioCtx.createIIRFilter(b, a);
  }

  _buildFilterChain(type, freq, order, alignment) {
    const nodes = [];
    const sr = this.audioCtx.sampleRate;
    const f = Math.max(20, Math.min(sr * 0.45, freq));
    const bqType = type === 'lp' ? 'lowpass' : 'highpass';

    const makeBq = (q) => {
      const bq = this.audioCtx.createBiquadFilter();
      bq.type = bqType;
      bq.frequency.setValueAtTime(f, this.audioCtx.currentTime);
      bq.Q.setValueAtTime(q, this.audioCtx.currentTime);
      return bq;
    };

    if (order === 1) {
      nodes.push(this._createFirstOrderIIR(type, f));
    } else if (order === 2) {
      const q = alignment === 'lr' ? 0.5 : (alignment === 'bessel' ? 1 / Math.sqrt(3) : Math.SQRT1_2);
      nodes.push(makeBq(q));
    } else if (order === 3) {
      // 3rd order = 1st-order real pole + 2nd-order complex conjugate section
      const q = alignment === 'bessel' ? 0.691 : 1.0;
      const f1 = alignment === 'bessel' ? f * 0.753 : f;
      const f2 = alignment === 'bessel' ? f * 1.15 : f;
      nodes.push(this._createFirstOrderIIR(type, f1));
      const bq = this.audioCtx.createBiquadFilter();
      bq.type = bqType;
      bq.frequency.setValueAtTime(Math.max(20, Math.min(sr * 0.45, f2)), this.audioCtx.currentTime);
      bq.Q.setValueAtTime(q, this.audioCtx.currentTime);
      nodes.push(bq);
    } else {
      // 4th order = 2 cascaded 2nd-order sections
      let qs = [Math.SQRT1_2, Math.SQRT1_2]; // LR4 default
      if (alignment === 'butterworth') qs = [0.5412, 1.3066];
      if (alignment === 'bessel') qs = [0.5219, 0.8055];
      nodes.push(makeBq(qs[0]));
      nodes.push(makeBq(qs[1]));
    }

    // Chain nodes together
    for (let i = 0; i < nodes.length - 1; i++) {
      nodes[i].connect(nodes[i + 1]);
    }
    return {
      input: nodes[0],
      output: nodes[nodes.length - 1],
      nodes,
      isDynamic: order === 2 || order === 4
    };
  }

  // ─── Graph Lifecycle & Routing ───────────────────────────────────────────────

  _teardownGraph() {
    if (!this.graph) return;
    try {
      this.graph.sourceBus.disconnect();
      Object.values(this.graph.bands).forEach(b => {
        b.filters.forEach(fl => fl.nodes.forEach(n => { try { n.disconnect(); } catch (e) {} }));
        try { b.gain.disconnect(); } catch (e) {}
        try { b.analyser.disconnect(); } catch (e) {}
        try { b.master.disconnect(); } catch (e) {}
        try { b.limiter.disconnect(); } catch (e) {}
        if (b.chGains) b.chGains.forEach(g => { try { g.disconnect(); } catch (e) {} });
        if (b.streamDest) { try { b.streamDest.disconnect(); } catch (e) {} }
      });
      if (this.graph.merger) { try { this.graph.merger.disconnect(); } catch (e) {} }
    } catch (e) {}
    this.graph = null;
  }

  async _buildGraph() {
    await this.ensureContext();
    this._configureDestinationChannels();
    this._teardownGraph();

    // Mono sum input bus so each routed speaker receives full program content
    const sourceBus = this.audioCtx.createGain();
    sourceBus.channelCount = 1;
    sourceBus.channelCountMode = 'explicit';
    sourceBus.channelInterpretation = 'speakers';

    const merger = this.routingMode === 'channel'
      ? this.audioCtx.createChannelMerger(this.maxChannels)
      : null;
    if (merger) merger.connect(this.audioCtx.destination);

    const p = this.xoverParams;
    const isCust = !!(this.customSim && this.customSim.active);
    const bandKeys = (!isCust && p.topology === '3way') ? ['woofer', 'mid', 'tweeter'] : ['woofer', 'tweeter'];
    const bandGraph = {};

    for (const key of bandKeys) {
      const filters = [];
      if (isCust) {
        filters.push(this._buildCustomChain(this.customSim[key]));
      } else if (key === 'woofer') {
        const f = p.topology === '3way' ? p.fLow : p.fc;
        filters.push(this._buildFilterChain('lp', f, p.order, p.alignment));
      } else if (key === 'mid') {
        filters.push(this._buildFilterChain('hp', p.fLow, p.order, p.alignment));
        filters.push(this._buildFilterChain('lp', p.fHigh, p.order, p.alignment));
      } else {
        const f = p.topology === '3way' ? p.fHigh : p.fc;
        filters.push(this._buildFilterChain('hp', f, p.order, p.alignment));
      }

      // Connect source -> filter(s) -> band gain (trim/mute/solo/polarity) -> analyser -> limiter -> master
      sourceBus.connect(filters[0].input);
      for (let i = 0; i < filters.length - 1; i++) {
        filters[i].output.connect(filters[i + 1].input);
      }

      const gain = this.audioCtx.createGain();
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;

      const limiter = this.audioCtx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(this.limiterEnabled ? -1.5 : 0, this.audioCtx.currentTime);
      limiter.knee.setValueAtTime(6, this.audioCtx.currentTime);
      limiter.ratio.setValueAtTime(this.limiterEnabled ? 12 : 1, this.audioCtx.currentTime);
      limiter.attack.setValueAtTime(0.002, this.audioCtx.currentTime);
      limiter.release.setValueAtTime(0.08, this.audioCtx.currentTime);

      const master = this.audioCtx.createGain();
      master.gain.setValueAtTime(this.masterGainValue, this.audioCtx.currentTime);

      filters[filters.length - 1].output.connect(gain);
      gain.connect(analyser);
      analyser.connect(limiter);
      limiter.connect(master);

      const entry = { filters, gain, analyser, limiter, master, chGains: null, streamDest: null };

      if (this.routingMode === 'channel' && merger) {
        // Matrix of per-channel gains feeding ChannelMergerNode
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
        // Multi-device routing via MediaStreamAudioDestinationNode -> dedicated <audio> with setSinkId
        const streamDest = this.audioCtx.createMediaStreamDestination();
        master.connect(streamDest);
        entry.streamDest = streamDest;
        await this._attachSinkElement(key, streamDest.stream, this.bands[key].deviceId);
      }

      bandGraph[key] = entry;
    }

    this.graph = { sourceBus, merger, bands: bandGraph };
    this._applyBandGains();
    this._applyChannelRoutes();

    // Connect active source into sourceBus
    if (this.sourceType === 'file') {
      if (this.useBufferFallback) {
        if (this.mediaSourceNode) {
          try { this.mediaSourceNode.disconnect(); } catch (e) {}
        }
        if (this.bufferSource) {
          try { this.bufferSource.disconnect(); } catch (e) {}
          this.bufferSource.connect(sourceBus);
        }
      } else if (this.audioEl) {
        if (!this.mediaSourceNode) {
          this.mediaSourceNode = this.audioCtx.createMediaElementSource(this.audioEl);
        } else {
          try { this.mediaSourceNode.disconnect(); } catch (e) {}
        }
        this.mediaSourceNode.connect(sourceBus);
      }
    } else if (this.noiseSource) {
      try { this.noiseSource.disconnect(); } catch (e) {}
      this.noiseSource.connect(sourceBus);
    }
  }

  async _attachSinkElement(bandKey, stream, deviceId) {
    let el = this.sinkElements[bandKey];
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.playsInline = true;
      el.style.display = 'none';
      document.body.appendChild(el);
      this.sinkElements[bandKey] = el;
    }
    el.srcObject = stream;
    if (this.sinkIdSupported && deviceId) {
      try {
        await el.setSinkId(deviceId);
      } catch (e) {
        console.warn(`setSinkId failed for ${bandKey}:`, e);
      }
    }
    try { await el.play(); } catch (e) {}
  }

  _buildCustomChain(spec) {
    if (!spec || spec.order === 0) {
      const pass = this.audioCtx.createGain();
      pass.gain.setValueAtTime(1, this.audioCtx.currentTime);
      return { input: pass, output: pass, nodes: [pass], isDynamic: false };
    }
    const sr = this.audioCtx.sampleRate;
    const f = Math.max(20, Math.min(sr * 0.45, spec.freq));
    if (spec.order === 1) {
      const iir = this._createFirstOrderIIR(spec.type, f);
      return { input: iir, output: iir, nodes: [iir], isDynamic: false };
    }
    // Exact 2nd-order RLC passive filter modeled directly with BiquadFilterNode(f0, Q)
    const bq = this.audioCtx.createBiquadFilter();
    bq.type = spec.type === 'lp' ? 'lowpass' : 'highpass';
    bq.frequency.setValueAtTime(f, this.audioCtx.currentTime);
    bq.Q.setValueAtTime(Math.max(0.05, Math.min(20, spec.q || Math.SQRT1_2)), this.audioCtx.currentTime);
    return { input: bq, output: bq, nodes: [bq], isDynamic: true };
  }

  _applyBandGains() {
    if (!this.graph) return;
    const anySolo = Object.keys(this.graph.bands).some(k => this.bands[k].solo);
    const now = this.audioCtx.currentTime;
    const isCust = !!(this.customSim && this.customSim.active);

    Object.entries(this.graph.bands).forEach(([key, node]) => {
      const cfg = this.bands[key];
      const audible = anySolo ? cfg.solo : !cfg.mute;
      const custGain = isCust && this.customSim[key] ? (this.customSim[key].gainLin ?? 1) : 1;
      const lin = audible ? Math.pow(10, cfg.trimDb / 20) * custGain : 0;
      const signed = cfg.invert ? -lin : lin;
      node.gain.gain.setTargetAtTime(signed, now, 0.015);
    });
  }

  _applyChannelRoutes() {
    if (!this.graph || this.routingMode !== 'channel') return;
    const now = this.audioCtx.currentTime;

    Object.entries(this.graph.bands).forEach(([key, node]) => {
      if (!node.chGains) return;
      const route = this.bands[key].route;
      for (let ch = 0; ch < node.chGains.length; ch++) {
        let g = 0;
        if (route === 'L' && ch === 0) g = 1;
        else if (route === 'R' && ch === 1) g = 1;
        else if (route === 'LR' && (ch === 0 || ch === 1)) g = 0.707; // -3 dB pan law sum
        else if (route.startsWith('ch')) {
          const idx = parseInt(route.slice(2), 10) - 1;
          if (ch === idx) g = 1;
        }
        node.chGains[ch].gain.setTargetAtTime(g, now, 0.015);
      }
    });
  }

  // ─── Playback Controls ───────────────────────────────────────────────────────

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
    if (this.sourceType === 'file' && !this.file && (!this.audioEl || !this.audioEl.src)) {
      throw new Error('Please load an audio file first (or select Pink/White Noise).');
    }

    await this.ensureContext();
    await this._buildGraph();

    if (this.sourceType === 'file') {
      if (this.useBufferFallback && this.decodedBuffer) {
        this._startBufferPlayback(this.bufferOffset);
      } else {
        const mime = this.file ? this._guessMimeType(this.file) : '';
        const browserCanPlay = !mime || (this.audioEl.canPlayType(mime) !== '');

        let playedViaElement = false;
        if (browserCanPlay) {
          try {
            this.audioEl.loop = this.isLooping;
            await this.audioEl.play();
            playedViaElement = true;
          } catch (err) {
            // Fall through to Web Audio decodeAudioData fallback for unsupported <audio> sources
            if (this.audioEl) {
              try { this.audioEl.pause(); } catch (e) {}
            }
          }
        }

        if (!playedViaElement) {
          if (!this.file) {
            throw new Error('This audio format is not supported by your browser. Try MP3, WAV, or OGG (or Pink Noise).');
          }
          const arr = await this.file.arrayBuffer();
          const bytes = new Uint8Array(arr);
          const info = this._inspectAudioHeader(bytes);

          // Try 1: Direct Web Audio decode
          let decoded = null;
          try {
            decoded = await this.audioCtx.decodeAudioData(arr.slice(0));
          } catch (e1) {
            // Try 2: If ID3v2 / extra tag is prepended before 'fLaC', strip it and retry!
            if (info.flacOffset && info.flacOffset > 0) {
              try {
                const stripped = arr.slice(info.flacOffset);
                decoded = await this.audioCtx.decodeAudioData(stripped);
              } catch (e2) {}
            }
          }

          if (decoded) {
            this.decodedBuffer = decoded;
            this.useBufferFallback = true;
            if (this.mediaSourceNode) {
              try { this.mediaSourceNode.disconnect(); } catch (e) {}
            }
            this._startBufferPlayback(this.bufferOffset);
          } else {
            const flacSupport = this.audioEl ? this.audioEl.canPlayType('audio/flac') : '';
            throw new Error(
              `Could not decode "${this.fileName}".\n\n` +
              `• Detected: ${info.format}${info.detail ? ` (${info.detail})` : ''}\n` +
              `• Browser FLAC support: ${flacSupport || 'none'}\n\n` +
              `If it is a valid FLAC/APE/WAV file that your browser rejects, convert it to MP3 or WAV:\n` +
              `ffmpeg -i "${this.fileName}" -c:a libmp3lame -q:a 2 test.mp3`
            );
          }
        }
      }
    } else {
      if (this.noiseSource) {
        try { this.noiseSource.stop(); this.noiseSource.disconnect(); } catch (e) {}
      }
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
    if (this.useBufferFallback && this.isPlaying && this.audioCtx) {
      this.bufferOffset = this.getCurrentTime();
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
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

  // ─── Live Parameter Updates ──────────────────────────────────────────────────

  syncCustomParams(customAnalysis) {
    if (!customAnalysis) {
      const wasActive = !!(this.customSim && this.customSim.active);
      this.customSim = null;
      if (wasActive && this.isPlaying) {
        clearTimeout(this._rebuildTimer);
        this._rebuildTimer = setTimeout(() => { if (this.isPlaying) this._buildGraph(); }, 40);
      }
      return;
    }

    this.customSim = {
      active: true,
      woofer: customAnalysis.woofer,
      tweeter: customAnalysis.tweeter
    };
    this.bands.woofer.invert = false;
    this.bands.tweeter.invert = !!customAnalysis.tweeter.invert;

    if (!this.graph) return;
    clearTimeout(this._rebuildTimer);
    this._rebuildTimer = setTimeout(() => {
      if (this.isPlaying) this._buildGraph();
    }, 50);
  }

  syncCrossoverParams(params) {
    if (this.customSim && this.customSim.active) return;
    const prev = this.xoverParams;
    const structureChanged =
      prev.topology !== params.topology ||
      prev.order !== params.order ||
      prev.alignment !== params.alignment;

    this.xoverParams = {
      topology: params.topology,
      order: params.order,
      alignment: params.alignment,
      fc: params.fc,
      fLow: params.fLow,
      fHigh: params.fHigh
    };

    if (!this.graph) return;

    if (structureChanged || params.order === 1 || params.order === 3) {
      // Rebuild cleanly (debounced slightly for smooth dragging)
      clearTimeout(this._rebuildTimer);
      this._rebuildTimer = setTimeout(() => {
        if (this.isPlaying) this._buildGraph();
      }, 60);
      return;
    }

    // Smooth zero-click frequency glide for 2nd and 4th order Biquads
    const now = this.audioCtx.currentTime;
    const sr = this.audioCtx.sampleRate;
    const clampF = (f) => Math.max(20, Math.min(sr * 0.45, f));

    const b = this.graph.bands;
    if (b.woofer) {
      const f = params.topology === '3way' ? clampF(params.fLow) : clampF(params.fc);
      b.woofer.filters[0].nodes.forEach(n => n.frequency.setTargetAtTime(f, now, 0.015));
    }
    if (b.mid) {
      b.mid.filters[0].nodes.forEach(n => n.frequency.setTargetAtTime(clampF(params.fLow), now, 0.015));
      b.mid.filters[1].nodes.forEach(n => n.frequency.setTargetAtTime(clampF(params.fHigh), now, 0.015));
    }
    if (b.tweeter) {
      const f = params.topology === '3way' ? clampF(params.fHigh) : clampF(params.fc);
      b.tweeter.filters[0].nodes.forEach(n => n.frequency.setTargetAtTime(f, now, 0.015));
    }
  }

  setBandRoute(bandKey, route) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].route = route;
    this._applyChannelRoutes();
  }

  async setBandDevice(bandKey, deviceId) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].deviceId = deviceId;
    if (this.graph && this.routingMode === 'device' && this.graph.bands[bandKey]?.streamDest) {
      await this._attachSinkElement(bandKey, this.graph.bands[bandKey].streamDest.stream, deviceId);
    }
  }

  async setRoutingMode(mode) {
    this.routingMode = mode;
    if (this.isPlaying) {
      await this._buildGraph();
    }
  }

  setBandTrim(bandKey, trimDb) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].trimDb = trimDb;
    this._applyBandGains();
  }

  setBandInvert(bandKey, invert) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].invert = !!invert;
    this._applyBandGains();
  }

  setBandMute(bandKey, mute) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].mute = !!mute;
    this._applyBandGains();
  }

  setBandSolo(bandKey, solo) {
    if (!this.bands[bandKey]) return;
    this.bands[bandKey].solo = !!solo;
    this._applyBandGains();
  }

  setMasterGain(linearVal) {
    this.masterGainValue = Math.max(0, Math.min(1.0, linearVal));
    if (this.graph) {
      const now = this.audioCtx.currentTime;
      Object.values(this.graph.bands).forEach(b => {
        b.master.gain.setTargetAtTime(this.masterGainValue, now, 0.015);
      });
    }
  }

  setLimiterEnabled(enabled) {
    this.limiterEnabled = !!enabled;
    if (this.graph) {
      const now = this.audioCtx.currentTime;
      Object.values(this.graph.bands).forEach(b => {
        b.limiter.threshold.setValueAtTime(this.limiterEnabled ? -1.5 : 0, now);
        b.limiter.ratio.setValueAtTime(this.limiterEnabled ? 12 : 1, now);
      });
    }
  }

  // ─── Live Per-Band RMS Meters ────────────────────────────────────────────────

  sampleLevels() {
    const out = {};
    ['woofer', 'mid', 'tweeter'].forEach(key => {
      const node = this.graph?.bands?.[key];
      if (!node || !this.isPlaying) {
        this.bands[key].levelDb = -120;
        out[key] = -120;
        return;
      }
      node.analyser.getFloatTimeDomainData(this.meterBuf);
      let sum = 0;
      for (let i = 0; i < this.meterBuf.length; i++) {
        sum += this.meterBuf[i] * this.meterBuf[i];
      }
      const rms = Math.sqrt(sum / this.meterBuf.length);
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
      this.bands[key].levelDb = db;
      out[key] = db;
    });
    return out;
  }
}
