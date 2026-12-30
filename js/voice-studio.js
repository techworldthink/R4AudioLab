/**
 * R4 AudioLab - Voice Studio (Recorder, Timeline Editor & Noise Reducer)
 * 100% pure browser ES6+ (zero external libraries, zero WASM, zero COOP/COEP headers)
 * — fully compatible with GitHub Pages and offline static hosting.
 *
 * Features:
 * - Live mic recording with real-time scrolling waveform & dBFS meter
 * - Pause / Resume / Append / Punch-In Insert or Replace at any position
 * - Interactive timeline: click playhead, drag selection, zoom 1x–8x, pan
 * - Cut/Delete, Trim, Silence, Undo/Redo with click-free 8 ms micro-fades
 * - Real FFT Spectral Subtraction Noise Removal ("Learn Noise" -> "Reduce Noise")
 * - 80 Hz High-Pass Rumble Filter, Noise Gate, Auto-Remove Long Pauses, Normalize
 * - Import audio files & Export lossless 16-bit PCM .WAV (full or selection)
 */

// ─── Minimal Pure-JS Radix-2 Cooley-Tukey FFT (for Noise Reduction) ──────────
function fftInPlace(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const dir = inverse ? 2 : -2;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (Math.PI * dir) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curRe = 1, curIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k], uIm = im[i + k];
        const vRe = re[i + k + half] * curRe - im[i + k + half] * curIm;
        const vIm = re[i + k + half] * curIm + im[i + k + half] * curRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export class VoiceStudio {
  constructor() {
    this.audioCtx = null;
    this.sampleRate = 48000;

    // Main editable mono PCM buffer
    this.samples = new Float32Array(0);
    this.undoStack = [];
    this.redoStack = [];
    this.maxUndo = 20;

    // Recording state
    this.isRecording = false;
    this.isPaused = false;
    this.recordMode = 'append'; // 'append' | 'insert' | 'replace'
    this.recordChunks = [];
    this.recordSampleCount = 0;
    this.insertIndex = 0;
    this.replaceEndIndex = 0;
    this.micStream = null;
    this.micSource = null;
    this.recorderNode = null;
    this.micAnalyser = null;
    this.micMeterBuf = new Float32Array(256);
    this.micLevelDb = -120;
    this.browserNoiseCancel = false;

    // Playback state
    this.isPlaying = false;
    this.playSource = null;
    this.playStartCtxTime = 0;
    this.playStartSample = 0;
    this.playEndSample = 0;
    this.loopSelection = false;

    // Timeline cursor, selection & zoom
    this.playheadSample = 0;
    this.selStart = null; // sample index or null
    this.selEnd = null;
    this.zoom = 1;
    this.panRatio = 0; // 0..1 of hidden range

    // Learned noise profile (FFT magnitudes for 1024-pt window)
    this.noiseProfile = null; // Float32Array(513)

    // UI Canvas
    this.canvas = null;
    this.ctx = null;
    this._dragStartSample = null;
    this._isDragging = false;
    this.onChange = null;
    this.lastStatus = 'Ready — click Record to start capturing voice.';
  }

  async ensureContext() {
    if (!this.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AC();
      if (this.samples.length === 0) this.sampleRate = this.audioCtx.sampleRate;
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  // ─── Undo / Redo Snapshot Helpers ────────────────────────────────────────────

  _pushUndo() {
    this.undoStack.push({
      samples: this.samples.slice(),
      sampleRate: this.sampleRate,
      playhead: this.playheadSample,
      selStart: this.selStart,
      selEnd: this.selEnd
    });
    if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    this.stopPlayback();
    this.redoStack.push({
      samples: this.samples.slice(),
      sampleRate: this.sampleRate,
      playhead: this.playheadSample,
      selStart: this.selStart,
      selEnd: this.selEnd
    });
    const prev = this.undoStack.pop();
    this.samples = prev.samples;
    this.sampleRate = prev.sampleRate;
    this.playheadSample = Math.min(this.samples.length, prev.playhead);
    this.selStart = prev.selStart;
    this.selEnd = prev.selEnd;
    this._status('Undid last action.');
    this._emit();
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    this.stopPlayback();
    this.undoStack.push({
      samples: this.samples.slice(),
      sampleRate: this.sampleRate,
      playhead: this.playheadSample,
      selStart: this.selStart,
      selEnd: this.selEnd
    });
    const next = this.redoStack.pop();
    this.samples = next.samples;
    this.sampleRate = next.sampleRate;
    this.playheadSample = Math.min(this.samples.length, next.playhead);
    this.selStart = next.selStart;
    this.selEnd = next.selEnd;
    this._status('Redid action.');
    this._emit();
    return true;
  }

  _getSelectionBounds() {
    if (this.selStart === null || this.selEnd === null) return null;
    const a = Math.max(0, Math.min(this.selStart, this.selEnd));
    const b = Math.min(this.samples.length, Math.max(this.selStart, this.selEnd));
    return (b - a) >= 32 ? { start: a, end: b } : null;
  }

  _applyEdgeFade(buf, start, end, fadeSamples) {
    const f = Math.min(fadeSamples, Math.floor((end - start) / 2));
    for (let i = 0; i < f; i++) {
      const g = i / f;
      buf[start + i] *= g;
      buf[end - 1 - i] *= g;
    }
  }

  _fadeMs(ms = 8) {
    return Math.max(8, Math.round((ms / 1000) * this.sampleRate));
  }

  // ─── Recording (Append / Punch-In Insert / Replace Selection) ────────────────

  async startRecording(mode = 'append', deviceId = null) {
    if (this.isRecording) return;
    this.stopPlayback();
    await this.ensureContext();

    if (this.samples.length === 0) {
      this.sampleRate = this.audioCtx.sampleRate;
    }

    const constraints = {
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: this.browserNoiseCancel,
        noiseSuppression: this.browserNoiseCancel,
        autoGainControl: false
      }
    };

    this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
    this.micSource = this.audioCtx.createMediaStreamSource(this.micStream);

    this.micAnalyser = this.audioCtx.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.micSource.connect(this.micAnalyser);

    const sel = this._getSelectionBounds();
    if (mode === 'insert' && sel) {
      this.recordMode = 'replace';
      this.insertIndex = sel.start;
      this.replaceEndIndex = sel.end;
    } else if (mode === 'insert') {
      this.recordMode = 'insert';
      this.insertIndex = Math.max(0, Math.min(this.samples.length, this.playheadSample));
      this.replaceEndIndex = this.insertIndex;
    } else {
      this.recordMode = 'append';
      this.insertIndex = this.samples.length;
      this.replaceEndIndex = this.samples.length;
    }

    this.recordChunks = [];
    this.recordSampleCount = 0;
    this.isRecording = true;
    this.isPaused = false;

    const proc = this.audioCtx.createScriptProcessor(2048, 1, 1);
    const muteGain = this.audioCtx.createGain();
    muteGain.gain.value = 0; // Keep ScriptProcessor pulling without audio feedback!

    proc.onaudioprocess = (e) => {
      if (!this.isRecording || this.isPaused) return;
      const inBuf = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(inBuf.length);
      copy.set(inBuf);
      this.recordChunks.push(copy);
      this.recordSampleCount += copy.length;
    };

    this.micSource.connect(proc);
    proc.connect(muteGain);
    muteGain.connect(this.audioCtx.destination);
    this.recorderNode = proc;
    this._muteNode = muteGain;

    const modeMsg = this.recordMode === 'replace'
      ? 'Recording replacement over selection…'
      : this.recordMode === 'insert'
        ? `Recording new voice at ${this._fmtTime(this.insertIndex)}…`
        : (this.samples.length > 0 ? 'Recording & appending to end…' : 'Recording…');
    this._status(modeMsg);
    this._emit();
  }

  togglePauseRecording() {
    if (!this.isRecording) return false;
    this.isPaused = !this.isPaused;
    this._status(this.isPaused ? 'Recording paused — click Resume or Stop to keep.' : 'Recording resumed…');
    this._emit();
    return this.isPaused;
  }

  stopRecording() {
    if (!this.isRecording) return;
    this.isRecording = false;
    this.isPaused = false;

    // Tear down capture pipeline
    try { this.recorderNode?.disconnect(); } catch (e) {}
    try { this._muteNode?.disconnect(); } catch (e) {}
    try { this.micSource?.disconnect(); } catch (e) {}
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => t.stop());
      this.micStream = null;
    }
    this.recorderNode = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micLevelDb = -120;

    if (this.recordSampleCount === 0) {
      this._status('Recording stopped (no new audio captured).');
      this._emit();
      return;
    }

    // Merge recorded chunks into a single Float32Array
    const taken = new Float32Array(this.recordSampleCount);
    let off = 0;
    for (const ch of this.recordChunks) {
      taken.set(ch, off);
      off += ch.length;
    }
    this.recordChunks = [];
    this.recordSampleCount = 0;

    // Gentle 8 ms fade-in / fade-out so joins are click-free
    this._applyEdgeFade(taken, 0, taken.length, this._fadeMs(8));

    this._pushUndo();
    const before = this.samples.subarray(0, this.insertIndex);
    const after = this.samples.subarray(this.replaceEndIndex);
    const merged = new Float32Array(before.length + taken.length + after.length);
    merged.set(before, 0);
    merged.set(taken, before.length);
    merged.set(after, before.length + taken.length);

    this.samples = merged;
    this.playheadSample = before.length + taken.length;
    this.selStart = null;
    this.selEnd = null;
    this._status(`Recorded ${this._fmtTime(taken.length)} — total clip: ${this._fmtTime(this.samples.length)}.`);
    this._emit();
  }

  sampleMicLevel() {
    if (!this.isRecording || !this.micAnalyser || this.isPaused) {
      this.micLevelDb = -120;
      return -120;
    }
    this.micAnalyser.getFloatTimeDomainData(this.micMeterBuf);
    let sum = 0;
    for (let i = 0; i < this.micMeterBuf.length; i++) sum += this.micMeterBuf[i] * this.micMeterBuf[i];
    const rms = Math.sqrt(sum / this.micMeterBuf.length);
    this.micLevelDb = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
    return this.micLevelDb;
  }

  // ─── Playback ────────────────────────────────────────────────────────────────

  async play(onlySelection = false) {
    if (this.isRecording) return;
    if (this.samples.length === 0) {
      this._status('Nothing to play yet — record or import audio first.');
      this._emit();
      return;
    }
    this.stopPlayback();
    await this.ensureContext();

    const sel = this._getSelectionBounds();
    let start = 0, end = this.samples.length;
    if (onlySelection && sel) {
      start = sel.start;
      end = sel.end;
    } else if (this.playheadSample < this.samples.length - 64) {
      start = this.playheadSample;
    }

    const buf = this.audioCtx.createBuffer(1, this.samples.length, this.sampleRate);
    buf.getChannelData(0).set(this.samples);

    const src = this.audioCtx.createBufferSource();
    src.buffer = buf;
    if (this.loopSelection && sel) {
      src.loop = true;
      src.loopStart = sel.start / this.sampleRate;
      src.loopEnd = sel.end / this.sampleRate;
      start = sel.start;
    }
    src.connect(this.audioCtx.destination);
    src.onended = () => {
      if (this.playSource === src) {
        this.isPlaying = false;
        this.playSource = null;
        this.playheadSample = end < this.samples.length ? end : 0;
        this._emit();
      }
    };

    const startSec = start / this.sampleRate;
    const durSec = Math.max(0.01, (end - start) / this.sampleRate);
    this.playStartCtxTime = this.audioCtx.currentTime;
    this.playStartSample = start;
    this.playEndSample = end;
    this.playSource = src;
    this.isPlaying = true;
    if (src.loop) src.start(0, startSec);
    else src.start(0, startSec, durSec);
    this._emit();
  }

  stopPlayback() {
    if (this.playSource) {
      this.playSource.onended = null;
      try { this.playSource.stop(); this.playSource.disconnect(); } catch (e) {}
      this.playSource = null;
    }
    if (this.isPlaying) {
      this.playheadSample = this.getLivePlayheadSample();
      this.isPlaying = false;
      this._emit();
    }
  }

  getLivePlayheadSample() {
    if (!this.isPlaying || !this.audioCtx) return this.playheadSample;
    const elapsed = Math.max(0, this.audioCtx.currentTime - this.playStartCtxTime);
    const delta = Math.round(elapsed * this.sampleRate);
    if (this.playSource?.loop && this.playEndSample > this.playStartSample) {
      const len = this.playEndSample - this.playStartSample;
      return this.playStartSample + (delta % len);
    }
    return Math.min(this.playEndSample || this.samples.length, this.playStartSample + delta);
  }

  // ─── Editing Operations ──────────────────────────────────────────────────────

  deleteSelection() {
    const sel = this._getSelectionBounds();
    if (!sel) {
      this._status('Drag across a region on the waveform first to select it.');
      this._emit();
      return false;
    }
    this.stopPlayback();
    this._pushUndo();
    const fade = this._fadeMs(8);
    const before = this.samples.slice(0, sel.start);
    const after = this.samples.slice(sel.end);
    if (before.length > fade) this._applyEdgeFade(before, before.length - fade, before.length, fade);
    if (after.length > fade) this._applyEdgeFade(after, 0, fade, fade);
    const out = new Float32Array(before.length + after.length);
    out.set(before, 0);
    out.set(after, before.length);
    this.samples = out;
    this.playheadSample = sel.start;
    this.selStart = null;
    this.selEnd = null;
    this._status(`Deleted ${this._fmtTime(sel.end - sel.start)} cleanly (with smooth fade).`);
    this._emit();
    return true;
  }

  trimToSelection() {
    const sel = this._getSelectionBounds();
    if (!sel) {
      this._status('Select a region first to trim.');
      this._emit();
      return false;
    }
    this.stopPlayback();
    this._pushUndo();
    const out = this.samples.slice(sel.start, sel.end);
    this._applyEdgeFade(out, 0, out.length, this._fadeMs(8));
    this.samples = out;
    this.playheadSample = 0;
    this.selStart = null;
    this.selEnd = null;
    this._status(`Trimmed clip to ${this._fmtTime(out.length)}.`);
    this._emit();
    return true;
  }

  silenceSelection() {
    const sel = this._getSelectionBounds();
    if (!sel) {
      this._status('Select a region first to silence.');
      this._emit();
      return false;
    }
    this.stopPlayback();
    this._pushUndo();
    const out = this.samples.slice();
    const fade = this._fadeMs(8);
    if (sel.start > fade) this._applyEdgeFade(out, sel.start - fade, sel.start, fade);
    out.fill(0, sel.start, sel.end);
    if (out.length - sel.end > fade) this._applyEdgeFade(out, sel.end, sel.end + fade, fade);
    this.samples = out;
    this._status(`Silenced ${this._fmtTime(sel.end - sel.start)}.`);
    this._emit();
    return true;
  }

  clearAll() {
    if (this.samples.length === 0) return;
    this.stopPlayback();
    this._pushUndo();
    this.samples = new Float32Array(0);
    this.playheadSample = 0;
    this.selStart = null;
    this.selEnd = null;
    this.zoom = 1;
    this.panRatio = 0;
    this._status('Cleared clip (use Undo to restore).');
    this._emit();
  }

  // ─── DSP: Noise Profile, Spectral Subtraction, High-Pass, Gate, Pauses, Norm ─

  learnNoiseProfile() {
    const sel = this._getSelectionBounds();
    if (!sel || (sel.end - sel.start) < 1024) {
      this._status('Select at least 0.1 s of quiet background noise / room hiss first.');
      this._emit();
      return false;
    }
    const N = 1024;
    const hop = 512;
    const bins = N / 2 + 1;
    const profile = new Float32Array(bins);
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));

    const re = new Float32Array(N);
    const im = new Float32Array(N);
    let frames = 0;

    for (let pos = sel.start; pos + N <= sel.end; pos += hop) {
      for (let i = 0; i < N; i++) {
        re[i] = this.samples[pos + i] * hann[i];
        im[i] = 0;
      }
      fftInPlace(re, im, false);
      for (let k = 0; k < bins; k++) {
        profile[k] += Math.hypot(re[k], im[k]);
      }
      frames++;
    }
    if (frames === 0) return false;
    for (let k = 0; k < bins; k++) profile[k] /= frames;
    this.noiseProfile = profile;
    this._status(`Learned noise profile from ${this._fmtTime(sel.end - sel.start)} (${frames} FFT frames). Now click "Reduce Noise"!`);
    this._emit();
    return true;
  }

  reduceNoise(strengthPct = 70) {
    if (!this.noiseProfile) {
      this._status('Highlight a quiet noise-only section and click "Learn Noise" first.');
      this._emit();
      return false;
    }
    if (this.samples.length < 1024) return false;
    this.stopPlayback();
    this._pushUndo();

    const sel = this._getSelectionBounds();
    const start = sel ? sel.start : 0;
    const end = sel ? sel.end : this.samples.length;
    const len = end - start;
    if (len < 1024) return false;

    const alpha = 0.6 + (Math.max(0, Math.min(100, strengthPct)) / 100) * 2.2; // over-subtraction
    const floor = 0.08; // spectral floor prevents robotic "musical noise" artifacts

    const N = 1024;
    const hop = 512;
    const bins = N / 2 + 1;
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));

    const out = new Float32Array(len);
    const norm = new Float32Array(len);
    const re = new Float32Array(N);
    const im = new Float32Array(N);

    for (let pos = 0; pos + N <= len; pos += hop) {
      for (let i = 0; i < N; i++) {
        re[i] = this.samples[start + pos + i] * hann[i];
        im[i] = 0;
      }
      fftInPlace(re, im, false);

      for (let k = 0; k < bins; k++) {
        const mag = Math.hypot(re[k], im[k]);
        const noiseMag = this.noiseProfile[k] * alpha;
        const gain = mag > 1e-9 ? Math.max(floor, (mag - noiseMag) / mag) : floor;
        re[k] *= gain;
        im[k] *= gain;
        if (k > 0 && k < N / 2) {
          re[N - k] = re[k];
          im[N - k] = -im[k];
        }
      }

      fftInPlace(re, im, true);
      for (let i = 0; i < N; i++) {
        out[pos + i] += re[i] * hann[i];
        norm[pos + i] += hann[i] * hann[i];
      }
    }

    const updated = this.samples.slice();
    for (let i = 0; i < len; i++) {
      updated[start + i] = norm[i] > 1e-4 ? out[i] / norm[i] : this.samples[start + i];
    }
    this.samples = updated;
    this._status(`Reduced background noise (${strengthPct}% strength)${sel ? ' on selection' : ' on full clip'}.`);
    this._emit();
    return true;
  }

  applyHighPass80Hz() {
    if (this.samples.length === 0) return false;
    this.stopPlayback();
    this._pushUndo();

    // 2nd-order Butterworth high-pass biquad @ 80 Hz
    const f0 = 80;
    const w0 = (2 * Math.PI * f0) / this.sampleRate;
    const cosW = Math.cos(w0), sinW = Math.sin(w0);
    const alpha = sinW / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const b0 = ((1 + cosW) / 2) / a0;
    const b1 = (-(1 + cosW)) / a0;
    const b2 = b0;
    const a1 = (-2 * cosW) / a0;
    const a2 = (1 - alpha) / a0;

    const out = new Float32Array(this.samples.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < this.samples.length; i++) {
      const x = this.samples[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      out[i] = y;
    }
    this.samples = out;
    this._status('Applied 80 Hz high-pass filter (removed desk rumble & AC hum).');
    this._emit();
    return true;
  }

  applyNoiseGate(thresholdDb = -42) {
    if (this.samples.length === 0) return false;
    this.stopPlayback();
    this._pushUndo();

    const thresh = Math.pow(10, thresholdDb / 20);
    const out = this.samples.slice();
    const atk = Math.exp(-1 / (0.005 * this.sampleRate));
    const rel = Math.exp(-1 / (0.08 * this.sampleRate));
    let env = 0, gate = 0;

    for (let i = 0; i < out.length; i++) {
      const a = Math.abs(out[i]);
      env = a > env ? atk * env + (1 - atk) * a : rel * env + (1 - rel) * a;
      const target = env >= thresh ? 1.0 : 0.08; // gentle attenuation floor
      gate = target > gate ? atk * gate + (1 - atk) * target : rel * gate + (1 - rel) * target;
      out[i] *= gate;
    }
    this.samples = out;
    this._status(`Applied smooth noise gate (${thresholdDb} dBFS threshold).`);
    this._emit();
    return true;
  }

  removeLongPauses(thresholdDb = -38, maxPauseSec = 0.8) {
    if (this.samples.length < 2048) return false;
    this.stopPlayback();
    this._pushUndo();

    const thresh = Math.pow(10, thresholdDb / 20);
    const win = Math.max(128, Math.round(0.02 * this.sampleRate)); // 20 ms blocks
    const keepPauseBlocks = Math.max(2, Math.round(0.22 / 0.02));   // leave natural 220 ms breath
    const maxSilentBlocks = Math.max(keepPauseBlocks + 1, Math.round(maxPauseSec / 0.02));

    const kept = [];
    let silentRun = 0;
    let totalRemoved = 0;

    for (let pos = 0; pos < this.samples.length; pos += win) {
      const end = Math.min(this.samples.length, pos + win);
      let sum = 0;
      for (let i = pos; i < end; i++) sum += this.samples[i] * this.samples[i];
      const rms = Math.sqrt(sum / (end - pos));

      if (rms < thresh) {
        silentRun++;
        if (silentRun <= keepPauseBlocks) {
          kept.push(this.samples.subarray(pos, end));
        } else if (silentRun > maxSilentBlocks) {
          totalRemoved += (end - pos);
        } else {
          kept.push(this.samples.subarray(pos, end));
        }
      } else {
        silentRun = 0;
        kept.push(this.samples.subarray(pos, end));
      }
    }

    const totalLen = kept.reduce((acc, c) => acc + c.length, 0);
    const out = new Float32Array(totalLen);
    let off = 0;
    for (const c of kept) { out.set(c, off); off += c.length; }
    this.samples = out;
    this.playheadSample = Math.min(this.playheadSample, out.length);
    this.selStart = null;
    this.selEnd = null;
    this._status(totalRemoved > 0
      ? `Trimmed ${this._fmtTime(totalRemoved)} of long pauses.`
      : 'No long pauses detected above threshold.');
    this._emit();
    return true;
  }

  normalize(targetDb = -1.0) {
    if (this.samples.length === 0) return false;
    let peak = 0;
    for (let i = 0; i < this.samples.length; i++) {
      const a = Math.abs(this.samples[i]);
      if (a > peak) peak = a;
    }
    if (peak < 1e-5) {
      this._status('Clip is silent — cannot normalize.');
      this._emit();
      return false;
    }
    this.stopPlayback();
    this._pushUndo();
    const gain = Math.pow(10, targetDb / 20) / peak;
    const out = new Float32Array(this.samples.length);
    for (let i = 0; i < this.samples.length; i++) out[i] = Math.max(-1, Math.min(1, this.samples[i] * gain));
    this.samples = out;
    this._status(`Normalized clip peak to ${targetDb} dBFS (×${gain.toFixed(2)}).`);
    this._emit();
    return true;
  }

  // ─── Import & Lossless WAV Export ────────────────────────────────────────────

  async importAudioFile(file) {
    if (!file) return;
    this.stopPlayback();
    await this.ensureContext();
    const arr = await file.arrayBuffer();
    const decoded = await this.audioCtx.decodeAudioData(arr);

    // Mono-sum all channels cleanly for editing
    const len = decoded.length;
    const mono = new Float32Array(len);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < len; i++) mono[i] += data[i] / decoded.numberOfChannels;
    }

    this._pushUndo();
    this.sampleRate = decoded.sampleRate;
    this.samples = mono;
    this.playheadSample = 0;
    this.selStart = null;
    this.selEnd = null;
    this.zoom = 1;
    this.panRatio = 0;
    this._status(`Loaded "${file.name}" (${this._fmtTime(len)}, ${this.sampleRate} Hz).`);
    this._emit();
  }

  encodeWavBlob(onlySelection = false) {
    const sel = onlySelection ? this._getSelectionBounds() : null;
    const src = sel ? this.samples.subarray(sel.start, sel.end) : this.samples;
    if (src.length === 0) return null;

    const dataBytes = src.length * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buf);
    const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);            // PCM chunk size
    view.setUint16(20, 1, true);             // PCM format
    view.setUint16(22, 1, true);             // Mono
    view.setUint32(24, this.sampleRate, true);
    view.setUint32(28, this.sampleRate * 2, true);
    view.setUint16(32, 2, true);             // block align
    view.setUint16(34, 16, true);            // 16-bit
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let off = 44;
    for (let i = 0; i < src.length; i++) {
      const s = Math.max(-1, Math.min(1, src[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  exportWav(onlySelection = false) {
    const blob = this.encodeWavBlob(onlySelection);
    if (!blob) {
      this._status('Nothing to export yet.');
      this._emit();
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `r4_voice_${Date.now()}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    this._status(`Exported ${onlySelection && this._getSelectionBounds() ? 'selected region' : 'full clip'} as lossless 16-bit .WAV!`);
    this._emit();
  }

  // ─── Interactive Timeline Canvas ─────────────────────────────────────────────

  initCanvas(canvasId = 'vs-timeline-canvas') {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());

    const xToSample = (clientX) => {
      const rect = this.canvas.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const { viewStart, viewLen } = this._getViewWindow();
      return Math.round(viewStart + frac * viewLen);
    };

    const onDown = (e) => {
      if (this.samples.length === 0 || this.isRecording) return;
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const s = xToSample(cx);
      this._isDragging = true;
      this._dragStartSample = s;
      this.playheadSample = s;
      this.selStart = s;
      this.selEnd = s;
      this._emit();
    };
    const onMove = (e) => {
      if (!this._isDragging) return;
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      this.selEnd = xToSample(cx);
      this.renderTimeline();
      if (typeof this.onChange === 'function') this.onChange();
    };
    const onUp = () => {
      if (!this._isDragging) return;
      this._isDragging = false;
      if (this.selStart !== null && this.selEnd !== null && Math.abs(this.selEnd - this.selStart) < 32) {
        this.selStart = null;
        this.selEnd = null;
      }
      this._emit();
    };

    this.canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    this.canvas.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);

    this.renderTimeline();
  }

  resizeCanvas() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(rect.width) || 640;
    const h = 210;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.renderTimeline();
  }

  _getViewWindow() {
    const total = Math.max(1, this.samples.length);
    const viewLen = Math.max(1, Math.round(total / Math.max(1, this.zoom)));
    const maxStart = Math.max(0, total - viewLen);
    const viewStart = Math.round(maxStart * Math.max(0, Math.min(1, this.panRatio)));
    return { viewStart, viewLen };
  }

  renderTimeline() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const mid = h / 2;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);

    // Subtle center line & horizontal guides
    ctx.strokeStyle = '#182230';
    ctx.lineWidth = 1;
    [h * 0.25, mid, h * 0.75].forEach(y => {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    });

    // Live recording preview trace when recording
    if (this.isRecording) {
      const tailLen = Math.min(this.recordSampleCount, this.sampleRate * 6);
      if (tailLen > 0 && this.recordChunks.length > 0) {
        // Show most recent ~6 seconds scrolling
        ctx.strokeStyle = this.isPaused ? '#d29922' : '#f85149';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const cols = w;
        const recent = [];
        let collected = 0;
        for (let i = this.recordChunks.length - 1; i >= 0 && collected < tailLen; i--) {
          recent.unshift(this.recordChunks[i]);
          collected += this.recordChunks[i].length;
        }
        let flat = new Float32Array(collected);
        let o = 0;
        for (const c of recent) { flat.set(c, o); o += c.length; }
        const step = Math.max(1, flat.length / cols);
        for (let x = 0; x < cols; x++) {
          const i0 = Math.floor(x * step);
          const i1 = Math.min(flat.length, Math.floor((x + 1) * step) + 1);
          let mn = 0, mx = 0;
          for (let i = i0; i < i1; i++) { if (flat[i] < mn) mn = flat[i]; if (flat[i] > mx) mx = flat[i]; }
          ctx.moveTo(x, mid - mx * mid * 0.9);
          ctx.lineTo(x, mid - mn * mid * 0.9);
        }
        ctx.stroke();
      }
      ctx.fillStyle = this.isPaused ? '#d29922' : '#f85149';
      ctx.font = 'bold 11px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(this.isPaused ? `⏸ PAUSED (${this._fmtTime(this.recordSampleCount)})` : `● RECORDING (${this._fmtTime(this.recordSampleCount)})`, 12, 18);
      return;
    }

    if (this.samples.length === 0) {
      ctx.fillStyle = '#8b949e';
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click "⏺ Record" (or Import Audio) to capture your voice and edit on this timeline', w / 2, mid + 4);
      return;
    }

    const { viewStart, viewLen } = this._getViewWindow();
    const sToX = (s) => ((s - viewStart) / viewLen) * w;

    // Selection highlight
    const sel = this._getSelectionBounds();
    if (sel) {
      const x1 = Math.max(0, sToX(sel.start));
      const x2 = Math.min(w, sToX(sel.end));
      ctx.fillStyle = 'rgba(0, 240, 255, 0.18)';
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), h);
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.moveTo(x2, 0); ctx.lineTo(x2, h); ctx.stroke();
    }

    // Time ruler ticks
    const viewDurSec = viewLen / this.sampleRate;
    const tickSec = viewDurSec > 60 ? 10 : (viewDurSec > 20 ? 5 : (viewDurSec > 6 ? 1 : (viewDurSec > 2 ? 0.5 : 0.1)));
    const firstTick = Math.ceil((viewStart / this.sampleRate) / tickSec) * tickSec;
    ctx.fillStyle = '#6b7a90';
    ctx.font = '9.5px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (let t = firstTick; t < (viewStart + viewLen) / this.sampleRate; t += tickSec) {
      const x = sToX(t * this.sampleRate);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(x, 16); ctx.lineTo(x, h); ctx.stroke();
      ctx.fillText(t >= 60 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : `${t.toFixed(tickSec < 1 ? 1 : 0)}s`, x, 11);
    }

    // Draw min/max waveform envelope
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const spp = viewLen / w;
    for (let x = 0; x < w; x++) {
      const i0 = Math.max(0, Math.floor(viewStart + x * spp));
      const i1 = Math.min(this.samples.length, Math.max(i0 + 1, Math.floor(viewStart + (x + 1) * spp)));
      let mn = 1, mx = -1;
      for (let i = i0; i < i1; i++) {
        const v = this.samples[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      ctx.moveTo(x, mid - mx * mid * 0.88);
      ctx.lineTo(x, mid - mn * mid * 0.88);
    }
    ctx.stroke();

    // Live playhead cursor
    const ph = this.isPlaying ? this.getLivePlayheadSample() : this.playheadSample;
    if (ph >= viewStart && ph <= viewStart + viewLen) {
      const px = sToX(ph);
      ctx.strokeStyle = '#ffaa00';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
    }
  }

  _fmtTime(sampleCount) {
    const sec = Math.max(0, sampleCount / (this.sampleRate || 48000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  }

  _status(msg) {
    this.lastStatus = msg;
  }

  _emit() {
    this.renderTimeline();
    if (typeof this.onChange === 'function') this.onChange();
  }
}
