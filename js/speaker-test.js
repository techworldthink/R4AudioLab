/**
 * R4 AudioLab - Speaker & Acoustic Transfer Function Analyzer
 * Real-time two-way speaker testing instrument:
 * - Graph 1: Generated source waveform (electrical signal to amplifier)
 * - Graph 2: Received acoustic waveform (mic capture OR realistic simulation)
 * - Graph 3: Frequency response curve (logarithmic dB vs Hz transfer function)
 * - Graph 4: Live acoustic FFT spectrum (mic or simulated)
 *
 * Graphs 2 & 4 always animate:
 *   - In SIMULATION mode: generate physically realistic acoustic response from speaker model
 *   - In MIC mode: use real microphone data when available; fall back to simulation if silent
 */

export class SpeakerTestAnalyzer {
  constructor(audioEngine) {
    this.engine = audioEngine;

    // Audio Nodes (source / output side)
    this.audioCtx = null;
    this.sourceOsc = null;
    this.sourceGain = null;
    this.noiseNode = null;
    this.sourceAnalyser = null;

    // Mic-side nodes (created on demand when mic connects)
    this.micStream = null;
    this.micSourceNode = null;
    this.micAnalyserNode = null;
    this.micSinkNode = null;       // zero-gain node to force Web Audio pull

    // Data buffers (pre-allocated immediately so render loop never crashes on initial load)
    this.sourceTimeData = new Float32Array(2048);
    this.sourceFreqData = new Float32Array(1024);
    this.micTimeData    = new Float32Array(2048);
    this.micFreqData    = new Float32Array(1024);

    // Simulation state (continuous phase accumulator for smooth animation)
    this.simPhase = 0;
    this.simTime  = 0;             // monotonically increasing time in seconds

    // Control state
    this.isPlaying      = false;
    this.isFrozen       = false;
    this.overlayWaves   = false;
    this.autoGainEnabled = true;
    this.inputMode      = 'mic'; // 'mic' (physical hardware) | 'simulation'
    this.micBoost       = 1.0;

    // Test parameters
    this.currentMode     = 'single'; // 'single','sweep','bass','mid','treble','noise'
    this.currentFreq     = 1000;
    this.currentWaveform = 'sine';
    this.levelDbFS       = -12.0;

    // Sweep state
    this.isSweeping    = false;
    this.sweepCancel   = false;
    this.sweepProgress = 0;
    this.recordedCurve = []; // { freq, sentDb, recDb, diffDb }

    // Canvases
    this.canvasSourceWave  = null;
    this.canvasMicWave     = null;
    this.canvasFreqCurve   = null;
    this.canvasFftSpectrum = null;

    this.ctxSourceWave  = null;
    this.ctxMicWave     = null;
    this.ctxFreqCurve   = null;
    this.ctxFftSpectrum = null;

    // Live metric values (updated every render frame)
    this.metrics = {
      genFreq:  1000,
      genLevel: -12.0,
      recFreq:  0,
      recLevel: -120,
      diffDb:   0,
      thd:      0
    };
  }

  // ─── Canvas Setup ────────────────────────────────────────────────────────────

  initCanvases() {
    this.canvasSourceWave  = document.getElementById('spk-source-wave-canvas');
    this.canvasMicWave     = document.getElementById('spk-mic-wave-canvas');
    this.canvasFreqCurve   = document.getElementById('spk-freq-curve-canvas');
    this.canvasFftSpectrum = document.getElementById('spk-fft-spectrum-canvas');

    if (this.canvasSourceWave)  this.ctxSourceWave  = this.canvasSourceWave.getContext('2d');
    if (this.canvasMicWave)     this.ctxMicWave     = this.canvasMicWave.getContext('2d');
    if (this.canvasFreqCurve)   this.ctxFreqCurve   = this.canvasFreqCurve.getContext('2d');
    if (this.canvasFftSpectrum) this.ctxFftSpectrum = this.canvasFftSpectrum.getContext('2d');

    this.resizeCanvases();
    window.addEventListener('resize', () => this.resizeCanvases());
  }

  resizeCanvases() {
    [
      { canvas: this.canvasSourceWave,  defaultH: 220 },
      { canvas: this.canvasMicWave,     defaultH: 220 },
      { canvas: this.canvasFreqCurve,   defaultH: 240 },
      { canvas: this.canvasFftSpectrum, defaultH: 240 }
    ].forEach(({ canvas, defaultH }) => {
      if (canvas && canvas.parentElement) {
        const rect = canvas.parentElement.getBoundingClientRect();
        const w = Math.floor(rect.width) || 500;
        const h = defaultH;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width  = w;
          canvas.height = h;
        }
      }
    });
  }

  // ─── Audio Engine Initialization ─────────────────────────────────────────────

  async initAudio() {
    this.audioCtx = await this.engine.initAudioContext();

    // Source analyser (electrical output side)
    if (!this.sourceAnalyser) {
      this.sourceAnalyser = this.audioCtx.createAnalyser();
      this.sourceAnalyser.fftSize = 2048;
      this.sourceAnalyser.smoothingTimeConstant = 0.3;
      this.sourceTimeData = new Float32Array(this.sourceAnalyser.fftSize);
      this.sourceFreqData = new Float32Array(this.sourceAnalyser.frequencyBinCount);
    }

    // Source gain node (connects to destination AND source analyser)
    if (!this.sourceGain) {
      this.sourceGain = this.audioCtx.createGain();
      this.updateGain();
      this.sourceGain.connect(this.sourceAnalyser);
      this.sourceGain.connect(this.audioCtx.destination);
    }

    // Simulation mic buffers (always pre-allocate)
    if (!this.micTimeData) {
      this.micTimeData = new Float32Array(2048);
      this.micFreqData = new Float32Array(1024);
    }
  }

  // ─── Microphone Connection ────────────────────────────────────────────────────

  /**
   * Connect real microphone using the engine's proven pipeline
   */
  async connectMicrophone(deviceId) {
    if (!this.audioCtx) {
      await this.initAudio();
    }
    const res = await this.engine.connectInput(deviceId);
    if (res.success) {
      this.setupMicTap();
    }
    return res;
  }

  disconnectMicrophone() {
    this.engine.disconnectInput();
    this.micAnalyserNode = null;
  }

  /**
   * Called after the engine mic connects.
   */
  setupMicTap() {
    if (this.engine && this.engine.isConnected && this.engine.analyserNode) {
      this.micAnalyserNode = this.engine.analyserNode;
      const fftSize = this.micAnalyserNode.fftSize;
      if (!this.micTimeData || this.micTimeData.length !== fftSize) {
        this.micTimeData = new Float32Array(fftSize);
        this.micFreqData = new Float32Array(this.micAnalyserNode.frequencyBinCount);
      }
      if (this.engine.audioCtx) {
        this.audioCtx = this.engine.audioCtx;
      }
    }
  }

  // ─── Source Generation Controls ──────────────────────────────────────────────

  async startTone(freq = null, waveform = null) {
    await this.initAudio();

    if (freq     !== null) this.currentFreq     = freq;
    if (waveform !== null) this.currentWaveform = waveform;

    this.stopTone(); // clean up any running oscillator

    if (this.currentWaveform === 'pink_noise' || this.currentWaveform === 'white_noise') {
      this._startNoise(this.currentWaveform);
      return;
    }

    const osc  = this.audioCtx.createOscillator();
    osc.type   = this.currentWaveform;
    osc.frequency.setValueAtTime(this.currentFreq, this.audioCtx.currentTime);

    // Soft click-free ramp in
    this.sourceGain.gain.setValueAtTime(0.0001, this.audioCtx.currentTime);
    const targetLinear = Math.pow(10, this.levelDbFS / 20);
    this.sourceGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, targetLinear),
      this.audioCtx.currentTime + 0.02
    );

    osc.connect(this.sourceGain);
    osc.start();
    this.sourceOsc = osc;
    this.isPlaying = true;
    this.metrics.genFreq  = Math.round(this.currentFreq);
    this.metrics.genLevel = this.levelDbFS;
  }

  _startNoise(type) {
    const bufferSize = this.audioCtx.sampleRate * 2;
    const buffer     = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
    const data       = buffer.getChannelData(0);

    if (type === 'white_noise') {
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.4;
      }
    } else {
      // Pink noise — Voss-McCartney filter
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
        b6 = w * 0.115926;
      }
    }

    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    src.loop   = true;

    this.sourceGain.gain.setValueAtTime(0.0001, this.audioCtx.currentTime);
    const targetLinear = Math.pow(10, this.levelDbFS / 20);
    this.sourceGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, targetLinear),
      this.audioCtx.currentTime + 0.03
    );

    src.connect(this.sourceGain);
    src.start();
    this.noiseNode = src;
    this.isPlaying = true;
    this.metrics.genFreq  = type === 'pink_noise' ? 'Pink Noise' : 'White Noise';
    this.metrics.genLevel = this.levelDbFS;
  }

  stopTone() {
    if (this.sourceOsc) {
      try {
        if (this.sourceGain && this.audioCtx) {
          this.sourceGain.gain.setValueAtTime(this.sourceGain.gain.value, this.audioCtx.currentTime);
          this.sourceGain.gain.linearRampToValueAtTime(0.0001, this.audioCtx.currentTime + 0.015);
        }
        setTimeout(() => {
          try { this.sourceOsc.stop(); this.sourceOsc.disconnect(); } catch(e) {}
          this.sourceOsc = null;
        }, 20);
      } catch(e) { this.sourceOsc = null; }
    }
    if (this.noiseNode) {
      try { this.noiseNode.stop(); this.noiseNode.disconnect(); } catch(e) {}
      this.noiseNode = null;
    }
    this.isPlaying = false;
  }

  setFrequency(freq) {
    this.currentFreq = Math.max(20, Math.min(20000, freq));
    this.metrics.genFreq = Math.round(this.currentFreq);
    if (this.sourceOsc && this.audioCtx) {
      this.sourceOsc.frequency.setValueAtTime(this.currentFreq, this.audioCtx.currentTime);
    }
  }

  setWaveform(waveform) {
    this.currentWaveform = waveform;
    if (this.isPlaying) {
      this.startTone(this.currentFreq, this.currentWaveform);
    }
  }

  setLevel(dbFS) {
    this.levelDbFS = Math.max(-60, Math.min(0, dbFS));
    this.metrics.genLevel = this.levelDbFS;
    this.updateGain();
  }

  setMicBoost(multiplier) {
    this.micBoost = Math.max(0.5, Math.min(10.0, multiplier));
  }

  updateGain() {
    if (!this.sourceGain || !this.audioCtx) return;
    const linear = Math.pow(10, this.levelDbFS / 20);
    this.sourceGain.gain.setValueAtTime(linear, this.audioCtx.currentTime);
  }

  // ─── Sweep ───────────────────────────────────────────────────────────────────

  async runSweep(startFreq = 20, endFreq = 20000, durationSec = 6) {
    if (this.isSweeping) return;

    await this.initAudio();
    this.isSweeping  = true;
    this.sweepCancel = false;
    this.sweepProgress = 0;
    this.recordedCurve = [];
    this.currentWaveform = 'sine';

    await this.startTone(startFreq, 'sine');

    const steps      = 120;
    const intervalMs = (durationSec * 1000) / steps;

    for (let i = 0; i <= steps; i++) {
      if (this.sweepCancel) break;

      this.sweepProgress = i / steps;
      const freq = startFreq * Math.pow(endFreq / startFreq, i / steps);
      this.setFrequency(freq);

      await new Promise(r => setTimeout(r, intervalMs));

      let recDb = -120;

      if (this.inputMode === 'mic' && this.engine && this.engine.isConnected) {
        // Read real mic spectrum from engine
        const freqBuf = this.engine.getFrequencyData();
        const nyquist  = (this.engine.audioCtx ? this.engine.audioCtx.sampleRate : (this.audioCtx ? this.audioCtx.sampleRate : 48000)) / 2;
        const binCount = freqBuf.length;
        const targetBin = Math.round((freq / nyquist) * binCount);
        const radius    = Math.max(2, Math.round(targetBin * 0.05));
        let peak = -120;
        for (let b = Math.max(0, targetBin - radius); b <= Math.min(binCount - 1, targetBin + radius); b++) {
          if (freqBuf[b] > peak) peak = freqBuf[b];
        }
        // In Physical Mic mode, use the actual measured microphone peak level
        recDb = peak;
      } else if (this.inputMode === 'mic') {
        recDb = -120;
      } else {
        recDb = this._simulatedRecDb(freq);
      }

      this.recordedCurve.push({
        freq:   Math.round(freq),
        sentDb: this.levelDbFS,
        recDb,
        diffDb: recDb - this.levelDbFS
      });
    }

    this.stopTone();
    this.isSweeping    = false;
    this.sweepProgress = 1.0;
  }

  cancelSweep() {
    this.sweepCancel = true;
    this.isSweeping  = false;
    this.stopTone();
  }

  clearCurve() {
    this.recordedCurve = [];
    this.lastInference = null;
  }

  /**
   * Analyze recordedCurve and produce plain-English acoustic roll-off & issue inference
   */
  analyzeSweepCurve() {
    const pts = (this.recordedCurve || []).filter(p => Number.isFinite(p.recDb));
    if (pts.length < 8) {
      return { ok: false, message: 'Run a sweep first to generate an acoustic diagnostic report.' };
    }

    const maxRec = Math.max(...pts.map(p => p.recDb));
    if (maxRec < -75) {
      return {
        ok: false,
        message: 'Signal too quiet (peak < −75 dBFS). Make sure speaker volume is up and your physical microphone is connected (not a Monitor loopback).'
      };
    }

    const minF = pts[0].freq;
    const maxF = pts[pts.length - 1].freq;

    // Median reference level (use 300–3000 Hz midband when present, else full sweep)
    const refSlice = pts.filter(p => p.freq >= 300 && p.freq <= 3000);
    const refSource = refSlice.length >= 6 ? refSlice : pts;
    const sortedRef = refSource.map(p => p.recDb).sort((a, b) => a - b);
    const refDb = sortedRef[Math.floor(sortedRef.length / 2)];

    const rel = pts.map(p => ({ freq: p.freq, db: p.recDb - refDb, rawDb: p.recDb }));

    // Find outer -3 dB and -6 dB usable roll-off edges (ignores narrow midband notches)
    const findBounds = (threshDb) => {
      let lowF = rel[0].freq;
      for (let i = 0; i < rel.length; i++) {
        if (rel[i].db >= threshDb) { lowF = rel[i].freq; break; }
      }
      let highF = rel[rel.length - 1].freq;
      for (let i = rel.length - 1; i >= 0; i--) {
        if (rel[i].db >= threshDb) { highF = rel[i].freq; break; }
      }
      return { lowF, highF };
    };

    const b3 = findBounds(-3.0);
    const b6 = findBounds(-6.0);

    // Group contiguous peak / dip regions
    const groupRegions = (predicate, kind) => {
      const regions = [];
      let cur = null;
      for (const p of rel) {
        if (predicate(p)) {
          if (!cur) cur = { kind, fStart: p.freq, fEnd: p.freq, extremeDb: p.db, extremeFreq: p.freq, count: 1 };
          else {
            cur.fEnd = p.freq;
            cur.count++;
            if ((kind === 'peak' && p.db > cur.extremeDb) || (kind === 'dip' && p.db < cur.extremeDb)) {
              cur.extremeDb = p.db;
              cur.extremeFreq = p.freq;
            }
          }
        } else if (cur) {
          if (cur.count >= 2 || Math.abs(cur.extremeDb) >= 5.5) regions.push(cur);
          cur = null;
        }
      }
      if (cur && (cur.count >= 2 || Math.abs(cur.extremeDb) >= 5.5)) regions.push(cur);
      return regions;
    };

    const peaks = groupRegions(p => p.db >= 3.5, 'peak');
    const dips  = groupRegions(p => p.db <= -4.0, 'dip');

    const explainIssue = (r) => {
      const fc = r.extremeFreq;
      if (r.kind === 'peak') {
        if (fc < 180)  return 'Boomy bass bump — possible cabinet tuning hump or room standing wave.';
        if (fc < 800)  return 'Boxy / muddy low-mid resonance — try adding internal polyester damping.';
        if (fc < 2500) return 'Forward / shouty midrange — check baffle diffraction or internal reflections.';
        if (fc < 8000) return 'Sharp upper-mid peak — likely woofer cone breakup or bright tweeter glare (good reason to cross below this).';
        return 'Bright / sibilant high-frequency peak — tweeter resonance or mic tip-up.';
      }
      if (fc < 80)   return 'Low-end roll-off below enclosure/driver bass limit (or built-in mic bass drop).';
      if (fc < 500)  return 'Weak bass / low-mid dip — often desk/wall reflection cancellation or baffle-step loss.';
      if (fc < 5000) return 'Noticeable dip — possible crossover hole, inverted driver polarity, or room reflection notch.';
      return 'High-frequency roll-off — natural woofer/tweeter limit, off-axis beaming, or uncalibrated mic top-end drop.';
    };

    const fmtF = (f) => f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2)} kHz` : `${Math.round(f)} Hz`;
    const issues = [...peaks, ...dips]
      .sort((a, b) => Math.abs(b.extremeDb) - Math.abs(a.extremeDb))
      .slice(0, 6)
      .map(r => ({
        kind: r.kind,
        range: r.fStart === r.fEnd ? fmtF(r.fStart) : `${fmtF(r.fStart)} – ${fmtF(r.fEnd)}`,
        extremeDb: Math.round(r.extremeDb * 10) / 10,
        extremeFreq: fmtF(r.extremeFreq),
        hint: explainIssue(r)
      }));

    // 6-band musical breakdown
    const bandDefs = [
      { name: 'Sub-Bass', min: 20,   max: 60 },
      { name: 'Bass',     min: 60,   max: 250 },
      { name: 'Low-Mid',  min: 250,  max: 800 },
      { name: 'Midrange', min: 800,  max: 2500 },
      { name: 'Presence', min: 2500, max: 6000 },
      { name: 'Treble',   min: 6000, max: 20000 }
    ];
    const bands = bandDefs.map(b => {
      const slice = rel.filter(p => p.freq >= b.min && p.freq < b.max);
      if (slice.length === 0) return null;
      const avg = slice.reduce((a, p) => a + p.db, 0) / slice.length;
      let status = 'FLAT', color = 'var(--accent-green-bright)';
      if (avg >= 3.0)  { status = 'BOOST / PEAK'; color = 'var(--accent-amber)'; }
      if (avg <= -3.5) { status = 'WEAK / DIP';   color = 'var(--accent-amber)'; }
      if (avg <= -8.0) { status = 'ROLL-OFF';     color = 'var(--accent-red)'; }
      return { name: b.name, range: `${fmtF(b.min)}–${fmtF(b.max)}`, avgDb: Math.round(avg * 10) / 10, status, color };
    }).filter(Boolean);

    // Overall flatness inside usable -6 dB band
    const usable = rel.filter(p => p.freq >= b6.lowF && p.freq <= b6.highF);
    const maxDev = usable.length ? Math.max(...usable.map(p => Math.abs(p.db))) : 0;
    let rating = 'EXCELLENT', ratingColor = 'var(--accent-green-bright)';
    if (maxDev > 3.5) { rating = 'GOOD'; ratingColor = 'var(--accent-cyan)'; }
    if (maxDev > 6.0) { rating = 'FAIR (NEEDS TUNING)'; ratingColor = 'var(--accent-amber)'; }
    if (maxDev > 10.0) { rating = 'UNEVEN'; ratingColor = 'var(--accent-red)'; }

    const lowSignalWarning = refDb < -68
      ? `Captured level is very quiet (ref ${refDb.toFixed(1)} dBFS, near room noise floor). Raise speaker volume or move mic closer to the driver for accurate results.`
      : null;

    const result = {
      ok: true,
      mode: this.inputMode,
      refDb: Math.round(refDb * 10) / 10,
      lowSignalWarning,
      b3: { lowF: fmtF(b3.lowF), highF: fmtF(b3.highF) },
      b6: { lowF: fmtF(b6.lowF), highF: fmtF(b6.highF) },
      flatnessDb: Math.round(maxDev * 10) / 10,
      rating,
      ratingColor,
      bands,
      issues
    };
    this.lastInference = result;
    return result;
  }

  // ─── Speaker Response Simulation ─────────────────────────────────────────────

  /**
   * Returns the simulated dB level received by the mic at a given frequency,
   * based on a realistic 2-way bookshelf speaker model.
   */
  _simulatedSpeakerGainDb(freq) {
    let gain = 0;
    if (freq < 60) {
      // Bass roll-off (12 dB/octave below 60 Hz)
      gain = -24 * Math.log2(60 / Math.max(10, freq));
    } else if (freq >= 80 && freq <= 150) {
      // Cabinet bass bump
      gain = 2.0 * Math.sin(Math.PI * (freq - 80) / 70);
    } else if (freq >= 2500 && freq <= 3500) {
      // Crossover notch
      gain = -3.5 * Math.sin(Math.PI * (freq - 2500) / 1000);
    } else if (freq > 14000) {
      // High-frequency roll-off
      gain = -12 * Math.log2(freq / 14000);
    }
    return gain;
  }

  _simulatedRecDb(freq) {
    return this.levelDbFS + this._simulatedSpeakerGainDb(freq) - 4.0;
  }

  /**
   * Fill micTimeData and micFreqData with realistic simulation of acoustic output.
   * Uses a continuous phase accumulator so waveform scrolls smoothly each frame.
   */
  _fillSimulationBuffers(freq) {
    if (!this.micTimeData) this.micTimeData = new Float32Array(2048);
    if (!this.micFreqData) this.micFreqData = new Float32Array(1024);
    const len     = this.micTimeData.length;
    const sRate   = this.audioCtx ? this.audioCtx.sampleRate : 48000;
    const nyquist = sRate / 2;

    const speakerGainDb = this._simulatedSpeakerGainDb(freq);
    const targetDb      = this.levelDbFS + speakerGainDb - 4.0;
    const linearAmp     = Math.pow(10, targetDb / 20);

    // Noise floor
    const binCount = this.micFreqData.length;
    for (let b = 0; b < binCount; b++) {
      this.micFreqData[b] = -90 + (Math.random() * 6 - 3);
    }

    if (!this.isPlaying && !this.isSweeping) {
      // Idle: just quiet noise
      for (let i = 0; i < len; i++) {
        this.micTimeData[i] = (Math.random() * 2 - 1) * 0.0002;
      }
      this.metrics.recLevel = -78.0;
      this.metrics.recFreq  = 0;
      this.metrics.diffDb   = 0;
      this.metrics.thd      = 0;
      return;
    }

    // Physical acoustic wave: fundamental + 2nd + 3rd harmonic + acoustic phase shift + noise
    const h2Ratio   = 0.013;
    const h3Ratio   = 0.007;
    const phaseShift = 0.85;  // acoustic propagation delay (radians)
    const dt         = 1 / sRate;

    for (let i = 0; i < len; i++) {
      const t = this.simTime + i * dt;
      const fundamental = Math.sin(2 * Math.PI * freq * t + phaseShift);
      const h2 = h2Ratio * Math.sin(2 * Math.PI * freq * 2 * t + 0.3);
      const h3 = h3Ratio * Math.sin(2 * Math.PI * freq * 3 * t + 0.7);
      const noise = (Math.random() * 2 - 1) * 0.0012;
      this.micTimeData[i] = (fundamental + h2 + h3) * linearAmp + noise;
    }

    // Advance simulation clock (keeps waveform scrolling on next frame)
    this.simTime += len * dt;
    if (this.simTime > 1e6) this.simTime -= 1e6; // prevent float precision drift

    // Set FFT peaks for fundamental and harmonics
    const targetBin = Math.round((freq / nyquist) * binCount);
    if (targetBin > 0 && targetBin < binCount) {
      this.micFreqData[targetBin]     = targetDb;
      if (targetBin - 1 >= 0)       this.micFreqData[targetBin - 1] = targetDb - 3.5;
      if (targetBin + 1 < binCount) this.micFreqData[targetBin + 1] = targetDb - 3.5;
    }
    const h2Bin = targetBin * 2;
    const h3Bin = targetBin * 3;
    if (h2Bin > 0 && h2Bin < binCount) this.micFreqData[h2Bin] = targetDb - 38;
    if (h3Bin > 0 && h3Bin < binCount) this.micFreqData[h3Bin] = targetDb - 44;

    this.metrics.recLevel = Math.round(targetDb * 10) / 10;
    this.metrics.recFreq  = Math.round(freq);
    this.metrics.diffDb   = Math.round(speakerGainDb * 10) / 10;
    this.metrics.thd      = 1.34;
  }

  // ─── Real-time Metrics ────────────────────────────────────────────────────────

  updateMetrics() {
    const freq = typeof this.currentFreq === 'number' && this.currentFreq >= 20
      ? this.currentFreq : 1000;

    // SIMULATION MODE: explicitly generate simulated physical model
    if (this.inputMode === 'simulation') {
      this._fillSimulationBuffers(freq);
      this._updateDomMetrics();
      return;
    }

    // PHYSICAL MIC MODE: strictly read from actual microphone hardware via engine
    if (this.engine && this.engine.isConnected) {
      const liveTime = this.engine.getTimeData();
      const liveFreq = this.engine.getFrequencyData();

      if (liveTime && liveFreq) {
        if (!this.micTimeData || this.micTimeData.length !== liveTime.length) {
          this.micTimeData = new Float32Array(liveTime.length);
        }
        if (!this.micFreqData || this.micFreqData.length !== liveFreq.length) {
          this.micFreqData = new Float32Array(liveFreq.length);
        }
        this.micTimeData.set(liveTime);
        this.micFreqData.set(liveFreq);

        // Measure real RMS level from physical microphone
        let sumSq = 0;
        const len = this.micTimeData.length;
        for (let i = 0; i < len; i++) {
          const v = this.micTimeData[i] * (this.micBoost || 1.0);
          sumSq += v * v;
        }
        const rms   = Math.sqrt(sumSq / len);
        const rmsDb = rms > 0.000001 ? 20 * Math.log10(rms) : -120;
        this.metrics.recLevel = Math.round(rmsDb * 10) / 10;
        this.metrics.diffDb   = Math.round((this.metrics.recLevel - this.metrics.genLevel) * 10) / 10;

        // Peak frequency detection from physical mic FFT
        let peakVal = -160, peakBin = 0;
        const sRate = (this.engine.audioCtx ? this.engine.audioCtx.sampleRate : (this.audioCtx ? this.audioCtx.sampleRate : 48000));
        const nyquist  = sRate / 2;
        const binCount = this.micFreqData.length;
        const minBin   = Math.round((20 / nyquist) * binCount);
        for (let b = minBin; b < binCount - 5; b++) {
          if (this.micFreqData[b] > peakVal) { peakVal = this.micFreqData[b]; peakBin = b; }
        }
        if (peakBin > 0 && peakBin < binCount - 1 && peakVal > -85) {
          const alpha = this.micFreqData[peakBin - 1];
          const beta  = this.micFreqData[peakBin];
          const gamma = this.micFreqData[peakBin + 1];
          const denom = alpha - 2 * beta + gamma;
          const delta = denom !== 0 ? (0.5 * (alpha - gamma)) / denom : 0;
          this.metrics.recFreq = Math.round(((peakBin + delta) / binCount) * nyquist);
        } else {
          this.metrics.recFreq = 0;
        }
        this.metrics.thd = 0;
        this._updateDomMetrics();
        return;
      }
    }

    // Physical mic is selected, but not yet connected
    this.micTimeData.fill(0);
    this.micFreqData.fill(-120);
    this.metrics.recLevel = -120;
    this.metrics.recFreq  = 0;
    this.metrics.diffDb   = -120;
    this.metrics.thd      = 0;
    this._updateDomMetrics();
  }

  _updateDomMetrics() {
    if (typeof document === 'undefined') return;

    const set = (id, html) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    };

    const genFreqStr = typeof this.metrics.genFreq === 'number'
      ? `${this.metrics.genFreq} <span class="card-unit">Hz</span>`
      : this.metrics.genFreq;

    set('spk-val-gen',
      `${genFreqStr} • ${this.metrics.genLevel} <span class="card-unit">dBFS</span>`);

    set('spk-val-rec',
      this.metrics.recFreq > 0
        ? `${this.metrics.recFreq} <span class="card-unit">Hz</span>`
        : `<span style="color:var(--text-muted)">--</span>`);

    set('spk-val-spl',
      `${this.metrics.recLevel} <span class="card-unit">dBFS</span>`);

    const sign = this.metrics.diffDb > 0 ? '+' : '';
    set('spk-val-delta',
      `${sign}${this.metrics.diffDb} <span class="card-unit">dB</span>`);

    set('spk-val-thd',
      this.metrics.thd > 0
        ? `${this.metrics.thd} <span class="card-unit">%</span>`
        : `0.00 <span class="card-unit">%</span>`);

    // Level meter bar
    const elMeter = document.getElementById('spk-meter-fill');
    if (elMeter) {
      const pct = Math.max(0, Math.min(100, ((this.metrics.recLevel + 80) / 80) * 100));
      elMeter.style.width = `${pct}%`;
    }

    // Mic status text
    const elMicStatus = document.getElementById('spk-mic-status-text');
    if (elMicStatus) {
      if (this.metrics.recLevel > -70) {
        elMicStatus.textContent = `Mic Hearing Sound: ${this.metrics.recLevel} dBFS`;
        elMicStatus.style.color = 'var(--accent-green-bright, #3fb950)';
      } else {
        elMicStatus.textContent = this.inputMode === 'simulation'
          ? 'Acoustic Simulator Active'
          : 'Silence (<-80 dBFS) — check mic is not muted';
        elMicStatus.style.color = 'var(--text-muted)';
      }
    }

    // Status badge
    const elStatus = document.getElementById('spk-status-badge');
    if (elStatus) {
      if (this.isSweeping) {
        elStatus.className  = 'card-badge badge-realtime';
        elStatus.textContent = `SWEEPING (${Math.round(this.sweepProgress * 100)}%)`;
      } else if (this.isPlaying) {
        elStatus.className  = 'card-badge badge-realtime';
        elStatus.textContent = 'TRANSMITTING';
      } else {
        elStatus.className  = 'card-badge badge-calibrated';
        elStatus.textContent = 'READY';
      }
    }
  }

  // ─── Main Render Loop ─────────────────────────────────────────────────────────

  render() {
    this.updateMetrics();

    if (!this.isFrozen) {
      this.renderSourceWaveform();
      this.renderMicWaveform();
      this.renderFrequencyCurve();
      this.renderFftSpectrum();
    }
  }

  // ─── Graph 1: Generated Source Waveform ──────────────────────────────────────

  renderSourceWaveform() {
    if (!this.canvasSourceWave || !this.ctxSourceWave) return;
    const canvas = this.canvasSourceWave;
    const ctx    = this.ctxSourceWave;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);
    this._drawOscGrid(ctx, w, h, 'SOURCE OUTPUT (AMPLIFIER FEED)');

    if (!this.isPlaying || !this.sourceAnalyser) {
      // Idle line
      ctx.strokeStyle = '#00f0ff44';
      ctx.lineWidth   = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    this.sourceAnalyser.getFloatTimeDomainData(this.sourceTimeData);

    // Rising-edge zero-crossing trigger
    let trigger = 0;
    for (let i = 0; i < this.sourceTimeData.length / 2; i++) {
      if (this.sourceTimeData[i] < 0 && this.sourceTimeData[i + 1] >= 0) {
        trigger = i; break;
      }
    }

    // Dynamic display length based on frequency to show clear cycles (min 128, max 1024)
    const sRate = (this.audioCtx ? this.audioCtx.sampleRate : 48000);
    const targetFreq = typeof this.currentFreq === 'number' && this.currentFreq >= 20 ? this.currentFreq : 1000;
    const samplesPerCycle = sRate / targetFreq;
    const cyclesToShow = Math.max(3, Math.min(12, Math.round(targetFreq / 250) + 2));
    const displayLength = Math.max(128, Math.min(1024,
      Math.min(Math.round(samplesPerCycle * cyclesToShow), this.sourceTimeData.length - trigger)));
    const sliceW = w / (displayLength - 1);

    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth   = 2;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur  = 4;
    ctx.beginPath();
    for (let i = 0; i < displayLength; i++) {
      const v = this.sourceTimeData[trigger + i];
      const y = (h / 2) - (v * (h / 2) * 0.88);
      if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * sliceW, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // ─── Graph 2: Received Acoustic Waveform ─────────────────────────────────────

  renderMicWaveform() {
    if (!this.canvasMicWave || !this.ctxMicWave) return;
    const canvas = this.canvasMicWave;
    const ctx    = this.ctxMicWave;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);
    this._drawOscGrid(ctx, w, h, 'CAPTURED ACOUSTIC SOUND (MIC INPUT)');

    // If in Physical Mic mode and mic is not connected
    if (this.inputMode === 'mic' && (!this.engine || !this.engine.isConnected)) {
      ctx.fillStyle = '#8b949e';
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Physical Microphone not connected. Click "🎤 Connect / Enable Mic" above.', w / 2, h / 2);
      ctx.fillStyle = '#484f58';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('OFFLINE [MIC]', w - 10, h - 8);
      return;
    }

    if (!this.micTimeData || this.micTimeData.length === 0) return;

    // Peak detection
    let peak = 0;
    for (let i = 0; i < this.micTimeData.length; i++) {
      const a = Math.abs(this.micTimeData[i]);
      if (a > peak) peak = a;
    }

    // Auto-gain: scale so visible wave fills ~70% canvas height
    let scaleFactor;
    if (this.autoGainEnabled) {
      scaleFactor = Math.min(400.0, 0.70 / Math.max(0.0005, peak));
    } else {
      scaleFactor = (this.micBoost || 1.0) * 10.0;
    }

    // Stabilized rising-edge zero-crossing search
    let trigger = 0;
    for (let i = 0; i < this.micTimeData.length / 2; i++) {
      if (this.micTimeData[i] < 0 && this.micTimeData[i + 1] >= 0) {
        trigger = i; break;
      }
    }

    // Match source waveform time window for direct 1:1 comparison
    const sRate = (this.audioCtx ? this.audioCtx.sampleRate : 48000);
    const targetFreq = typeof this.currentFreq === 'number' && this.currentFreq >= 20 ? this.currentFreq : 1000;
    const samplesPerCycle = sRate / targetFreq;
    const cyclesToShow = Math.max(3, Math.min(12, Math.round(targetFreq / 250) + 2));
    const displayLength = Math.max(128, Math.min(1024,
      Math.min(Math.round(samplesPerCycle * cyclesToShow), this.micTimeData.length - trigger)));
    const sliceW = w / (displayLength - 1);

    // Optional: overlay source waveform faintly
    if (this.overlayWaves && this.isPlaying && this.sourceAnalyser && this.sourceTimeData) {
      this.sourceAnalyser.getFloatTimeDomainData(this.sourceTimeData);
      let srcTrigger = 0;
      for (let i = 0; i < this.sourceTimeData.length / 2; i++) {
        if (this.sourceTimeData[i] < 0 && this.sourceTimeData[i + 1] >= 0) {
          srcTrigger = i; break;
        }
      }
      const srcLen = Math.min(displayLength, this.sourceTimeData.length - srcTrigger);
      ctx.strokeStyle = 'rgba(0,240,255,0.30)';
      ctx.lineWidth   = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (let i = 0; i < srcLen; i++) {
        const v = this.sourceTimeData[srcTrigger + i];
        const y = (h / 2) - (v * (h / 2) * 0.88);
        if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * (w / (srcLen - 1)), y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw received waveform in amber
    ctx.strokeStyle = '#ffaa00';
    ctx.lineWidth   = 2;
    ctx.shadowColor = '#ffaa00';
    ctx.shadowBlur  = 3;
    ctx.beginPath();
    for (let i = 0; i < displayLength; i++) {
      const v        = this.micTimeData[trigger + i] * scaleFactor;
      const clamped  = Math.max(-1.4, Math.min(1.4, v));
      const y        = (h / 2) - (clamped * (h / 2) * 0.85);
      if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * sliceW, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Status readout
    const isLive   = peak > 0.0005;
    const isSim    = this.inputMode === 'simulation';
    ctx.fillStyle  = isLive ? '#3fb950' : '#8b949e';
    ctx.font       = '10px JetBrains Mono, monospace';
    ctx.textAlign  = 'right';
    const modeTag  = isSim ? ' [SIMULATOR]' : ' [REAL MIC]';
    const statusTxt = isLive
      ? `LIVE ACOUSTIC${modeTag} • Level: ${this.metrics.recLevel} dBFS (${scaleFactor.toFixed(1)}×)`
      : `LOW / SILENT${modeTag} • Level: ${this.metrics.recLevel} dBFS`;
    ctx.fillText(statusTxt, w - 10, h - 8);
  }

  // ─── Graph 3: Frequency Response Curve ───────────────────────────────────────

  renderFrequencyCurve() {
    if (!this.canvasFreqCurve || !this.ctxFreqCurve) return;
    const canvas = this.canvasFreqCurve;
    const ctx    = this.ctxFreqCurve;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);

    const minF = 20, maxF = 20000;
    const logMin = Math.log10(minF);
    const logMax = Math.log10(maxF);

    // Auto-normalize Graph 3 to the recorded curve's midband median so quiet real-mic
    // sweeps (e.g. -80 to -95 dBFS) never flatten against a fixed -60 dB floor!
    let plotMode = 'fixed';
    let refDb = 0;
    let minDb = -60, maxDb = 10;

    if (this.recordedCurve.length >= 2) {
      const refSlice = this.recordedCurve.filter(p => p.freq >= 300 && p.freq <= 3000);
      const src = refSlice.length >= 4 ? refSlice : this.recordedCurve;
      const sorted = src.map(p => p.recDb).sort((a, b) => a - b);
      refDb = sorted[Math.floor(sorted.length / 2)];

      const relVals = this.recordedCurve.map(p => p.recDb - refDb);
      const lowest = Math.min(...relVals);
      const highest = Math.max(...relVals);

      plotMode = 'relative';
      maxDb = Math.max(12, Math.ceil((highest + 3) / 5) * 5);
      minDb = Math.min(-30, Math.floor((lowest - 3) / 5) * 5);
    }

    const freqToX = f => ((Math.log10(f) - logMin) / (logMax - logMin)) * (w - 60) + 40;
    const dbToY   = db => h - 25 - ((db - minDb) / (maxDb - minDb)) * (h - 45);

    // Grid
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => {
      const x = freqToX(f);
      ctx.moveTo(x, 15);
      ctx.lineTo(x, h - 25);
      ctx.fillStyle = '#484f58';
      ctx.font      = '9px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(f >= 1000 ? (f / 1000) + 'k' : f, x, h - 10);
    });
    const dbStep = (maxDb - minDb) > 55 ? 10 : 5;
    for (let db = Math.ceil(minDb / dbStep) * dbStep; db <= maxDb; db += dbStep) {
      const y = dbToY(db);
      ctx.moveTo(40, y);
      ctx.lineTo(w - 20, y);
      ctx.fillStyle = '#484f58';
      ctx.font      = '9px JetBrains Mono, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${db > 0 ? '+' : ''}${db}dB`, 36, y + 3);
    }
    ctx.stroke();

    // 0 dB reference line
    const yZero = dbToY(0);
    ctx.strokeStyle = 'rgba(0,240,255,0.4)';
    ctx.lineWidth   = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(40, yZero);
    ctx.lineTo(w - 20, yZero);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#00f0ff';
    ctx.font      = '10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      plotMode === 'relative'
        ? `--- Midband Reference (0 dB = ${refDb.toFixed(1)} dBFS, auto-scaled)`
        : '--- Source Reference (Flat 0dB)',
      50, 25
    );

    // Draw recorded curve
    if (this.recordedCurve.length > 1) {
      ctx.strokeStyle = '#3fb950';
      ctx.lineWidth   = 2.5;
      ctx.shadowColor = '#3fb950';
      ctx.shadowBlur  = 4;
      ctx.beginPath();
      this.recordedCurve.forEach((pt, i) => {
        const val = plotMode === 'relative' ? (pt.recDb - refDb) : pt.diffDb;
        const x = freqToX(pt.freq);
        const y = dbToY(Math.max(minDb, Math.min(maxDb, val)));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Fill gradient under curve
      const lastPt  = this.recordedCurve[this.recordedCurve.length - 1];
      const firstPt = this.recordedCurve[0];
      ctx.lineTo(freqToX(lastPt.freq), dbToY(minDb));
      ctx.lineTo(freqToX(firstPt.freq), dbToY(minDb));
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(63,185,80,0.18)');
      grad.addColorStop(1, 'rgba(63,185,80,0.0)');
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      ctx.fillStyle = '#8b949e';
      ctx.font      = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click "Run Sweep" to capture the speaker frequency response curve.', w / 2, h / 2);
    }

    // Live dot marker at current frequency
    if (this.isPlaying && typeof this.currentFreq === 'number' &&
        this.currentFreq >= 20 && this.currentFreq <= 20000) {
      const liveVal = plotMode === 'relative' ? (this.metrics.recLevel - refDb) : this.metrics.diffDb;
      const curX = freqToX(this.currentFreq);
      const curY = dbToY(Math.max(minDb, Math.min(maxDb, liveVal)));

      ctx.fillStyle = '#ffaa00';
      ctx.beginPath();
      ctx.arc(curX, curY, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,170,0,0.3)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(curX, 15);
      ctx.lineTo(curX, h - 25);
      ctx.stroke();
    }
  }

  // ─── Graph 4: Live Acoustic FFT Spectrum ─────────────────────────────────────

  renderFftSpectrum() {
    if (!this.canvasFftSpectrum || !this.ctxFftSpectrum) return;
    const canvas = this.canvasFftSpectrum;
    const ctx    = this.ctxFftSpectrum;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);

    const minF   = 20, maxF = 20000;
    const logMin = Math.log10(minF);
    const logMax = Math.log10(maxF);
    const freqToX = f => ((Math.log10(f) - logMin) / (logMax - logMin)) * (w - 60) + 40;

    const minDb  = -110, maxDb = 0;
    const dbToY  = db => h - 25 - ((db - minDb) / (maxDb - minDb)) * (h - 45);

    // Grid
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => {
      const x = freqToX(f);
      ctx.moveTo(x, 15);
      ctx.lineTo(x, h - 25);
      ctx.fillStyle = '#484f58';
      ctx.font      = '9px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(f >= 1000 ? (f / 1000) + 'k' : f, x, h - 10);
    });
    [-90, -60, -30, 0].forEach(db => {
      const y = dbToY(db);
      ctx.moveTo(40, y);
      ctx.lineTo(w - 20, y);
      ctx.fillStyle = '#484f58';
      ctx.font      = '9px JetBrains Mono, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(db + 'dB', 36, y + 3);
    });
    ctx.stroke();

    // If in Physical Mic mode and mic is not connected
    if (this.inputMode === 'mic' && (!this.engine || !this.engine.isConnected)) {
      ctx.fillStyle = '#8b949e';
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Physical Microphone not connected. Awaiting audio input...', w / 2, h / 2);
      return;
    }

    // micFreqData is ALWAYS filled before this call
    if (!this.micFreqData) return;

    const binCount  = this.micFreqData.length;
    const nyquist   = (this.audioCtx ? this.audioCtx.sampleRate : 48000) / 2;
    const boostOffset = 20 * Math.log10(this.micBoost || 1.0);
    const numPoints = 250;

    ctx.beginPath();
    ctx.moveTo(40, h - 25);

    let peakX = 0, peakY = h, maxVal = -160;

    for (let i = 0; i < numPoints; i++) {
      const logFreq = logMin + (i / numPoints) * (logMax - logMin);
      const freq    = Math.pow(10, logFreq);
      const bin     = Math.round((freq / nyquist) * binCount);
      if (bin < binCount) {
        const db        = this.micFreqData[bin] + boostOffset;
        const clamped   = Math.max(minDb, Math.min(maxDb, db));
        const x         = freqToX(freq);
        const y         = dbToY(clamped);
        ctx.lineTo(x, y);
        if (db > maxVal && freq >= 30) { maxVal = db; peakX = x; peakY = y; }
      }
    }

    ctx.lineTo(w - 20, h - 25);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(163,113,247,0.45)');
    grad.addColorStop(0.5, 'rgba(0,240,255,0.25)');
    grad.addColorStop(1, 'rgba(0,240,255,0.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = '#a371f7';
    ctx.lineWidth   = 1.8;
    ctx.stroke();

    // Fundamental peak marker
    if (maxVal > -85 && peakX > 40) {
      ctx.fillStyle = '#ffaa00';
      ctx.beginPath();
      ctx.arc(peakX, peakY, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffaa00';
      ctx.font      = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${this.metrics.recFreq}Hz (${Math.round(maxVal)}dB)`,
        peakX, Math.max(25, peakY - 8));
    }
  }

  // ─── Shared Grid Helper ───────────────────────────────────────────────────────

  _drawOscGrid(ctx, w, h, title) {
    ctx.strokeStyle = '#161d27';
    ctx.lineWidth   = 1;
    ctx.beginPath();

    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);

    for (let y = 0; y <= h; y += h / 8) {
      ctx.moveTo(0, y); ctx.lineTo(w, y);
    }
    for (let x = 0; x <= w; x += w / 10) {
      ctx.moveTo(x, 0); ctx.lineTo(x, h);
    }
    ctx.stroke();

    ctx.fillStyle = '#484f58';
    ctx.font      = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(title, 10, 18);
    ctx.textAlign = 'right';
    ctx.fillText('+1.0', w - 10, 18);
    ctx.fillText(' 0.0', w - 10, h / 2 - 4);
    ctx.fillText('-1.0', w - 10, h - 8);
  }
}
