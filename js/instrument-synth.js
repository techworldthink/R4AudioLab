/**
 * R4 AudioLab Instrument Synthesizer & Sampler
 * Generates acoustic instrument sounds (Piano, Guitar, Synth) and percussion samples
 * programmatically using the Web Audio API.
 */

export class InstrumentSynth {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.instrument = 'piano'; // 'piano', 'guitar', 'synth'
    
    // Output nodes
    this.masterGainNode = null;
    this.limiterNode = null;

    // Envelope settings (ADSR)
    this.adsr = {
      attack: 0.01,
      decay: 0.8,
      sustain: 0.2,
      release: 0.5
    };

    // Timbre controls
    this.timbre = {
      overtones: 0.5, // level of higher harmonics
      decayTime: 1.0,  // decay multiplier
      filterCutoff: 2000 // for electronic synth lowpass
    };
    
    // Sequencer config for automatic playback
    this.sequencer = {
      isPlaying: false,
      bpm: 100,
      timerId: null,
      currentStep: 0,
      mode: 'groove', // 'groove', 'arp', 'random'
      tracks: {
        lf: true,
        mid: true,
        hf: true
      }
    };

    this.activeNodes = [];
  }

  // Initialize anti-clipping master gain and dynamics compressor limiter
  initSynthOutput(ctx) {
    if (this.masterGainNode && this.masterGainNode.context === ctx) {
      return this.masterGainNode;
    }

    this.masterGainNode = ctx.createGain();
    this.masterGainNode.gain.setValueAtTime(0.35, ctx.currentTime);

    // Soft limiter / Dynamics Compressor to prevent sum gain clipping distortion
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.threshold.setValueAtTime(-3, ctx.currentTime);
    this.limiterNode.knee.setValueAtTime(6, ctx.currentTime);
    this.limiterNode.ratio.setValueAtTime(12, ctx.currentTime);
    this.limiterNode.attack.setValueAtTime(0.003, ctx.currentTime);
    this.limiterNode.release.setValueAtTime(0.08, ctx.currentTime);

    this.masterGainNode.connect(this.limiterNode);
    this.limiterNode.connect(ctx.destination);

    if (!this.engine.analyserNode) {
      this.engine.analyserNode = ctx.createAnalyser();
      this.engine.analyserNode.fftSize = 4096;
      this.engine.analyserNode.smoothingTimeConstant = 0.4;
    }
    this.limiterNode.connect(this.engine.analyserNode);

    return this.masterGainNode;
  }

  // Set active instrument type
  setInstrument(type) {
    this.instrument = type;
  }

  // Update ADSR parameters live
  setADSR(param, value) {
    if (param in this.adsr) {
      this.adsr[param] = parseFloat(value);
    }
  }

  // Update timbre parameters live
  setTimbre(param, value) {
    if (param in this.timbre) {
      this.timbre[param] = parseFloat(value);
    }
  }

  // Play a note at a specific frequency
  async playNote(freq, gainScale = 1.0) {
    const ctx = await this.engine.initAudioContext();
    const masterDest = this.initSynthOutput(ctx);

    // Create a local gain node for this specific note
    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0, ctx.currentTime);
    
    // Connect note to Master Synth Gain (with Limiter protection)
    noteGain.connect(masterDest);

    // Setup buffers for visualizers to render the note waveform
    if (this.engine.analyserNode) {
      this.engine.timeData = new Float32Array(this.engine.analyserNode.fftSize);
      this.engine.freqData = new Float32Array(this.engine.analyserNode.frequencyBinCount);
    }
    this.engine.deviceInfo = {
      label: 'Instrument Synthesizer',
      sampleRate: ctx.sampleRate,
      channels: 1
    };
    this.engine.isConnected = true;

    const startTime = ctx.currentTime;
    const notesToClean = [];

    // Trigger instrument-specific voices
    if (this.instrument === 'piano') {
      this.createPianoVoice(ctx, freq, noteGain, startTime, notesToClean);
    } else if (this.instrument === 'guitar') {
      this.createGuitarVoice(ctx, freq, noteGain, startTime, notesToClean);
    } else {
      this.createSynthVoice(ctx, freq, noteGain, startTime, notesToClean);
    }

    // Apply ADSR Envelope with anti-clipping scaled gain
    const peakGain = 0.2 * gainScale;
    const attack = Math.max(0.008, this.adsr.attack); // minimum 8ms anti-click attack
    const decay = this.adsr.decay * this.timbre.decayTime;
    const sustain = this.adsr.sustain;
    const release = this.adsr.release * this.timbre.decayTime;

    // Trigger Gain Envelope
    noteGain.gain.setValueAtTime(0.0001, startTime);
    noteGain.gain.exponentialRampToValueAtTime(peakGain, startTime + attack);
    noteGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain * peakGain), startTime + attack + decay);
    
    const sustainDuration = 0.5; 
    const noteEndTime = startTime + attack + decay + sustainDuration;
    
    noteGain.gain.setValueAtTime(Math.max(0.0001, sustain * peakGain), noteEndTime);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, noteEndTime + release);

    // Cleanup nodes after playback completes
    const totalDuration = attack + decay + sustainDuration + release;
    setTimeout(() => {
      notesToClean.forEach(node => {
        try { node.stop(); node.disconnect(); } catch(e){}
      });
      try { noteGain.disconnect(); } catch(e){}
    }, totalDuration * 1000 + 100);
  }

  // Piano: Fundamental + Harmonics (Decaying Sine Waves) + Hammer Strike Click
  createPianoVoice(ctx, freq, dest, startTime, notesToClean) {
    // 1. Hammer Strike (High frequency transient)
    const click = ctx.createOscillator();
    click.type = 'sine';
    click.frequency.setValueAtTime(1500, startTime);
    
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.12, startTime);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.015);
    
    click.connect(clickGain);
    clickGain.connect(dest);
    click.start(startTime);
    notesToClean.push(click);

    // 2. Fundamental frequency (Sine wave)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);
    osc1.connect(dest);
    osc1.start(startTime);
    notesToClean.push(osc1);

    // 3. 2nd Harmonic (Octave above)
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startTime);
    
    const gain2 = ctx.createGain();
    gain2.gain.setValueAtTime(this.timbre.overtones * 0.4, startTime);
    gain2.gain.exponentialRampToValueAtTime(0.001, startTime + 0.6);
    
    osc2.connect(gain2);
    gain2.connect(dest);
    osc2.start(startTime);
    notesToClean.push(osc2);

    // 4. 3rd Harmonic
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, startTime);

    const gain3 = ctx.createGain();
    gain3.gain.setValueAtTime(this.timbre.overtones * 0.15, startTime);
    gain3.gain.exponentialRampToValueAtTime(0.001, startTime + 0.3);

    osc3.connect(gain3);
    gain3.connect(dest);
    osc3.start(startTime);
    notesToClean.push(osc3);
  }

  // Guitar: Plucked string (Triangle/Sawtooth + Decay + White Noise Pluck Burst)
  createGuitarVoice(ctx, freq, dest, startTime, notesToClean) {
    // 1. Pluck Noise Transient
    const pluckNoise = ctx.createBufferSource();
    const bufferSize = ctx.sampleRate * 0.03; // 30ms burst
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    pluckNoise.buffer = buffer;
    
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(freq * 2.5, startTime);
    noiseFilter.Q.setValueAtTime(2.0, startTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.3, startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.03);

    pluckNoise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(dest);
    pluckNoise.start(startTime);
    notesToClean.push(pluckNoise);

    // 2. Main Plucked Waveform (Triangle wave)
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    
    // Add subtle detuned string double
    const oscDetuned = ctx.createOscillator();
    oscDetuned.type = 'triangle';
    oscDetuned.frequency.setValueAtTime(freq * 1.003, startTime);

    // Lowpass filter string damping simulation
    const dampFilter = ctx.createBiquadFilter();
    dampFilter.type = 'lowpass';
    dampFilter.frequency.setValueAtTime(freq * 8, startTime);
    dampFilter.frequency.exponentialRampToValueAtTime(freq * 1.5, startTime + 1.2);

    osc.connect(dampFilter);
    oscDetuned.connect(dampFilter);
    dampFilter.connect(dest);
    
    osc.start(startTime);
    oscDetuned.start(startTime);
    notesToClean.push(osc, oscDetuned);
  }

  // Electronic Synth: Fat Sawtooth/Square wave with sweeps
  createSynthVoice(ctx, freq, dest, startTime, notesToClean) {
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.setValueAtTime(freq * 0.995, startTime); // slightly detuned

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(4.0, startTime);
    
    // Classic filter envelope sweep
    filter.frequency.setValueAtTime(this.timbre.filterCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.2 + 50, startTime + this.adsr.decay * 0.8);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(freq / 2, startTime); // Sub-bass octave

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.2, startTime);

    osc1.connect(filter);
    osc2.connect(filter);
    subOsc.connect(subGain);
    
    filter.connect(dest);
    subGain.connect(dest);

    osc1.start(startTime);
    osc2.start(startTime);
    subOsc.start(startTime);
    notesToClean.push(osc1, osc2, subOsc);
  }

  // --- Drum / Sample Sound Generation ---
  // Kick Drum: Rapid frequency pitch drop (routed through Master Limiter)
  async playKick() {
    const ctx = await this.engine.initAudioContext();
    const masterDest = this.initSynthOutput(ctx);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(masterDest);

    const startTime = ctx.currentTime;
    
    // Pitch sweep from 140 Hz to 40 Hz
    osc.frequency.setValueAtTime(140, startTime);
    osc.frequency.exponentialRampToValueAtTime(0.01, startTime + 0.15);

    // Gain envelope with anti-clipping headroom
    gain.gain.setValueAtTime(0.35, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.2);

    osc.start(startTime);
    osc.stop(startTime + 0.22);
  }

  // Snare Drum: Noise bandpass + Sine transient (routed through Master Limiter)
  async playSnare() {
    const ctx = await this.engine.initAudioContext();
    const masterDest = this.initSynthOutput(ctx);

    const startTime = ctx.currentTime;

    const noise = ctx.createBufferSource();
    const bufferSize = ctx.sampleRate * 0.12; // 120ms
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1200, startTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.25, startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(masterDest);

    // Snappy tone layer (180 Hz body)
    const snap = ctx.createOscillator();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(180, startTime);
    
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.2, startTime);
    snapGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.08);

    snap.connect(snapGain);
    snapGain.connect(masterDest);

    noise.start(startTime);
    snap.start(startTime);

    setTimeout(() => {
      try { noise.disconnect(); snap.disconnect(); } catch(e){}
    }, 200);
  }

  // Hi-Hat: Short highpassed noise burst (routed through Master Limiter)
  async playHiHat() {
    const ctx = await this.engine.initAudioContext();
    const masterDest = this.initSynthOutput(ctx);
    const startTime = ctx.currentTime;

    const noise = ctx.createBufferSource();
    const bufferSize = ctx.sampleRate * 0.04; // 40ms
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(7500, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.15, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.035);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(masterDest);

    noise.start(startTime);

    setTimeout(() => {
      try { noise.disconnect(); } catch(e){}
    }, 80);
  }

  // --- Automated 3-Band Sequencer / Pattern Player ---
  startAutoPlay() {
    if (this.sequencer.isPlaying) this.stopAutoPlay();
    this.sequencer.isPlaying = true;
    this.sequencer.currentStep = 0;

    const intervalMs = Math.round((60 / this.sequencer.bpm / 2) * 1000); // 8th note timing

    this.sequencer.timerId = setInterval(() => {
      this.tickSequencer();
    }, intervalMs);

    this.tickSequencer();
  }

  stopAutoPlay() {
    this.sequencer.isPlaying = false;
    if (this.sequencer.timerId) {
      clearInterval(this.sequencer.timerId);
      this.sequencer.timerId = null;
    }
  }

  setBPM(bpm) {
    this.sequencer.bpm = Math.max(60, Math.min(220, parseFloat(bpm)));
    if (this.sequencer.isPlaying) {
      this.startAutoPlay();
    }
  }

  setSequencerTrack(track, enabled) {
    if (track in this.sequencer.tracks) {
      this.sequencer.tracks[track] = !!enabled;
    }
  }

  setSequencerMode(mode) {
    this.sequencer.mode = mode;
  }

  tickSequencer() {
    if (!this.sequencer.isPlaying) return;

    // Early return if all tracks are unchecked
    if (!this.sequencer.tracks.lf && !this.sequencer.tracks.mid && !this.sequencer.tracks.hf) {
      return;
    }

    const step = this.sequencer.currentStep;
    this.sequencer.currentStep = (step + 1) % 8;

    // Pitch tables across 3 frequency bands
    // Low Frequency (LF) Bass range: 55Hz - 110Hz (A1 - A2)
    const lfNotes = [65.41, 65.41, 82.41, 82.41, 98.00, 98.00, 87.31, 73.42];
    
    // Mid Frequency (MID) Vocal/Piano range: 260Hz - 520Hz (C4 - C5)
    const midNotes = [261.63, 329.63, 392.00, 329.63, 440.00, 392.00, 349.23, 293.66];
    
    // High Frequency (HF) Treble/Chime range: 1000Hz - 4000Hz (C6 - C7)
    const hfNotes = [1046.50, 1567.98, 1318.51, 1567.98, 2093.00, 1567.98, 1318.51, 1046.50];

    let lfFreq = 0;
    let midFreq = 0;
    let hfFreq = 0;

    if (this.sequencer.mode === 'groove') {
      lfFreq = lfNotes[Math.floor(step / 2) * 2];
      midFreq = midNotes[step];
      hfFreq = hfNotes[step];
    } else if (this.sequencer.mode === 'arp') {
      lfFreq = lfNotes[step % lfNotes.length];
      midFreq = midNotes[step % midNotes.length];
      hfFreq = hfNotes[step % hfNotes.length];
    } else { // random mode
      lfFreq = lfNotes[Math.floor(Math.random() * lfNotes.length)];
      midFreq = midNotes[Math.floor(Math.random() * midNotes.length)];
      hfFreq = hfNotes[Math.floor(Math.random() * hfNotes.length)];
    }

    // Dynamic Headroom Normalization when multiple frequency tracks play simultaneously
    const activeCount = (this.sequencer.tracks.lf ? 1 : 0) + 
                        (this.sequencer.tracks.mid ? 1 : 0) + 
                        (this.sequencer.tracks.hf ? 1 : 0);
    const gainScale = activeCount > 1 ? (1.0 / Math.sqrt(activeCount)) : 1.0;

    // Trigger active tracks with polyphonic headroom scaling
    if (this.sequencer.tracks.lf && step % 2 === 0) {
      this.playNote(lfFreq, gainScale);
    }

    if (this.sequencer.tracks.mid) {
      this.playNote(midFreq, gainScale);
    }

    if (this.sequencer.tracks.hf && step % 2 === 1) {
      this.playNote(hfFreq, gainScale);
    }

    // Drum beat accompaniment in groove mode (respects frequency band tracks)
    if (this.sequencer.mode === 'groove') {
      if (this.sequencer.tracks.lf && (step === 0 || step === 4)) this.playKick();
      if (this.sequencer.tracks.mid && (step === 2 || step === 6)) this.playSnare();
      if (this.sequencer.tracks.hf && (step % 2 === 1)) this.playHiHat();
    }
  }
}
