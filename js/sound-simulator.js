/**
 * R4 AudioLab Sound Simulator Engine
 * Generates CONTINUOUS & DISTINCT Bass, Mid-Bass/Vocal, and Treble sound simulations using Web Audio API synthesis.
 */

export class SoundSimulator {
  constructor(audioEngine) {
    this.engine = audioEngine;
    
    // Master Output & Limiter Nodes
    this.masterGainNode = null;
    this.limiterNode = null;
    
    // Track continuous playing state
    this.isPlaying = {
      bass: false,
      mid: false,
      treble: false
    };

    this.loopTimers = {
      bass: null,
      mid: null,
      treble: null
    };

    this.continuousNodes = {
      bass: [],
      mid: [],
      treble: []
    };

    this.bandGainNodes = {
      bass: null,
      mid: null,
      treble: null
    };

    // Current sound parameters
    this.params = {
      bassType: 'sub_808',       // 'sub_808', 'bass_drop', 'acoustic_bass', 'organ_pedal', 'synth_sub', 'sine_wobble'
      midType: 'male_vocal_ah',   // 'male_vocal_ah', 'female_vocal_ee', 'snare_body', 'guitar_chord', 'piano_chord', 'sax_reed'
      trebleType: 'chime_bell',  // 'chime_bell', 'glass_shimmer', 'hihat_sizzle', 'vocal_air', 'high_overtones', 'string_pluck'
      bassGain: 0.7,
      midGain: 0.7,
      trebleGain: 0.7,
      decayMultiplier: 1.0
    };
  }

  // Initialize anti-clipping master output node graph
  initOutput(ctx) {
    if (this.masterGainNode && this.masterGainNode.context === ctx) {
      return this.masterGainNode;
    }

    this.masterGainNode = ctx.createGain();
    this.masterGainNode.gain.setValueAtTime(0.4, ctx.currentTime);

    // Brickwall Soft Limiter / Dynamics Compressor to prevent clipping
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

    this.engine.timeData = new Float32Array(this.engine.analyserNode.fftSize);
    this.engine.freqData = new Float32Array(this.engine.analyserNode.frequencyBinCount);
    this.engine.deviceInfo = {
      label: 'Sound Simulator Engine',
      sampleRate: ctx.sampleRate,
      channels: 1
    };
    this.engine.isConnected = true;

    // Create band gain nodes
    ['bass', 'mid', 'treble'].forEach(band => {
      if (!this.bandGainNodes[band] || this.bandGainNodes[band].context !== ctx) {
        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(this.params[`${band}Gain`] * 0.5, ctx.currentTime);
        gainNode.connect(this.masterGainNode);
        this.bandGainNodes[band] = gainNode;
      }
    });

    return this.masterGainNode;
  }

  updateBandGain(band, val) {
    this.params[`${band}Gain`] = val;
    if (this.bandGainNodes[band]) {
      const ctx = this.bandGainNodes[band].context;
      this.bandGainNodes[band].gain.setTargetAtTime(val * 0.5, ctx.currentTime, 0.02);
    }
  }

  stopBand(band) {
    this.isPlaying[band] = false;
    if (this.loopTimers[band]) {
      clearInterval(this.loopTimers[band]);
      this.loopTimers[band] = null;
    }
    if (this.continuousNodes[band]) {
      this.continuousNodes[band].forEach(node => {
        try {
          if (node.stop) node.stop();
          if (node.disconnect) node.disconnect();
        } catch (e) {}
      });
      this.continuousNodes[band] = [];
    }
  }

  stopAllSounds() {
    ['bass', 'mid', 'treble'].forEach(band => this.stopBand(band));
  }

  toggleBand(band) {
    if (this.isPlaying[band]) {
      this.stopBand(band);
      return false;
    } else {
      this.startContinuousBand(band);
      return true;
    }
  }

  toggleFull3BandMix() {
    const anyPlaying = this.isPlaying.bass || this.isPlaying.mid || this.isPlaying.treble;
    if (anyPlaying) {
      this.stopAllSounds();
      return false;
    } else {
      this.startContinuousBand('bass');
      this.startContinuousBand('mid');
      this.startContinuousBand('treble');
      return true;
    }
  }

  async startContinuousBand(band) {
    this.stopBand(band);
    this.isPlaying[band] = true;

    if (band === 'bass') {
      this.runBassLoop();
    } else if (band === 'mid') {
      this.runMidLoop();
    } else if (band === 'treble') {
      this.runTrebleLoop();
    }
  }

  // ==========================================
  // 1. CONTINUOUS BASS SIMULATION ENGINE
  // ==========================================
  async runBassLoop() {
    if (!this.isPlaying.bass) return;
    const ctx = await this.engine.initAudioContext();
    this.initOutput(ctx);

    const triggerOnce = () => {
      if (!this.isPlaying.bass) return;
      const now = ctx.currentTime;
      const dest = this.bandGainNodes.bass;
      const soundType = this.params.bassType;

      if (soundType === 'sub_808') {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(100, now);
        osc.frequency.exponentialRampToValueAtTime(45, now + 0.15);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.exponentialRampToValueAtTime(0.8, now + 0.01);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + 0.72);
        this.continuousNodes.bass.push(osc);

      } else if (soundType === 'bass_drop') {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(32, now + 0.75);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.75, now);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + 0.78);
        this.continuousNodes.bass.push(osc);

      } else if (soundType === 'acoustic_bass') {
        const notes = [65.41, 65.41, 82.41, 98.00];
        const freq = notes[Math.floor(Math.random() * notes.length)];

        const osc1 = ctx.createOscillator();
        osc1.type = 'triangle';
        osc1.frequency.setValueAtTime(freq, now);

        const osc2 = ctx.createOscillator();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, now);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(400, now);
        filter.frequency.exponentialRampToValueAtTime(80, now + 0.6);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.exponentialRampToValueAtTime(0.7, now + 0.015);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(env);
        env.connect(dest);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.72);
        osc2.stop(now + 0.72);
        this.continuousNodes.bass.push(osc1, osc2);

      } else if (soundType === 'organ_pedal') {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(65.41, now);

        const subOsc = ctx.createOscillator();
        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(32.7, now);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(250, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.6, now + 0.05);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

        osc.connect(filter);
        subOsc.connect(filter);
        filter.connect(env);
        env.connect(dest);

        osc.start(now);
        subOsc.start(now);
        osc.stop(now + 0.78);
        subOsc.stop(now + 0.78);
        this.continuousNodes.bass.push(osc, subOsc);

      } else if (soundType === 'synth_sub') {
        const osc1 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(82.41, now);

        const osc2 = ctx.createOscillator();
        osc2.type = 'square';
        osc2.frequency.setValueAtTime(82.0, now);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.setValueAtTime(4.0, now);
        filter.frequency.setValueAtTime(600, now);
        filter.frequency.exponentialRampToValueAtTime(100, now + 0.5);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.7, now + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(env);
        env.connect(dest);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.72);
        osc2.stop(now + 0.72);
        this.continuousNodes.bass.push(osc1, osc2);

      } else { // sine_wobble
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(73.42, now);

        const lfo = ctx.createOscillator();
        lfo.frequency.setValueAtTime(6, now);

        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(15, now);

        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.75, now + 0.05);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

        osc.connect(env);
        env.connect(dest);

        lfo.start(now);
        osc.start(now);
        lfo.stop(now + 0.78);
        osc.stop(now + 0.78);
        this.continuousNodes.bass.push(osc, lfo);
      }
    };

    triggerOnce();
    this.loopTimers.bass = setInterval(() => {
      triggerOnce();
    }, 750); // Continuous rhythmic pulse loop
  }

  // ==========================================
  // 2. CONTINUOUS MID-BASS / VOCAL SIMULATION ENGINE
  // ==========================================
  async runMidLoop() {
    if (!this.isPlaying.mid) return;
    const ctx = await this.engine.initAudioContext();
    this.initOutput(ctx);

    const triggerOnce = () => {
      if (!this.isPlaying.mid) return;
      const now = ctx.currentTime;
      const dest = this.bandGainNodes.mid;
      const soundType = this.params.midType;

      if (soundType === 'male_vocal_ah') {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(164.81, now); // E3

        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.setValueAtTime(600, now);
        f1.Q.setValueAtTime(5.0, now);

        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.setValueAtTime(1050, now);
        f2.Q.setValueAtTime(5.0, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.5, now + 0.08);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(f1);
        osc.connect(f2);
        f1.connect(env);
        f2.connect(env);
        env.connect(dest);

        osc.start(now);
        osc.stop(now + 0.72);
        this.continuousNodes.mid.push(osc);

      } else if (soundType === 'female_vocal_ee') {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(329.63, now); // E4

        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.setValueAtTime(320, now);
        f1.Q.setValueAtTime(6.0, now);

        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.setValueAtTime(2200, now);
        f2.Q.setValueAtTime(6.0, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.45, now + 0.08);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(f1);
        osc.connect(f2);
        f1.connect(env);
        f2.connect(env);
        env.connect(dest);

        osc.start(now);
        osc.stop(now + 0.72);
        this.continuousNodes.mid.push(osc);

      } else if (soundType === 'snare_body') {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.08);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.7, now);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + 0.38);
        this.continuousNodes.mid.push(osc);

      } else if (soundType === 'guitar_chord') {
        const freqs = [164.81, 246.94, 329.63];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now);

          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1800, now);
          filter.frequency.exponentialRampToValueAtTime(300, now + 0.6);

          const env = ctx.createGain();
          const strumDelay = idx * 0.02;
          env.gain.setValueAtTime(0.001, now + strumDelay);
          env.gain.linearRampToValueAtTime(0.3, now + strumDelay + 0.015);
          env.gain.exponentialRampToValueAtTime(0.001, now + strumDelay + 0.7);

          osc.connect(filter);
          filter.connect(env);
          env.connect(dest);

          osc.start(now + strumDelay);
          osc.stop(now + strumDelay + 0.72);
          this.continuousNodes.mid.push(osc);
        });

      } else if (soundType === 'piano_chord') {
        const freqs = [261.63, 329.63, 392.00];
        freqs.forEach((f) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now);

          const env = ctx.createGain();
          env.gain.setValueAtTime(0.001, now);
          env.gain.linearRampToValueAtTime(0.3, now + 0.01);
          env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

          osc.connect(env);
          env.connect(dest);

          osc.start(now);
          osc.stop(now + 0.72);
          this.continuousNodes.mid.push(osc);
        });

      } else { // sax_reed
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(293.66, now);

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(900, now);
        filter.Q.setValueAtTime(4.0, now);

        const vibrato = ctx.createOscillator();
        vibrato.frequency.setValueAtTime(5.0, now);
        const vibratoGain = ctx.createGain();
        vibratoGain.gain.setValueAtTime(8.0, now);

        vibrato.connect(vibratoGain);
        vibratoGain.connect(osc.frequency);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.45, now + 0.05);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

        osc.connect(filter);
        filter.connect(env);
        env.connect(dest);

        vibrato.start(now);
        osc.start(now);
        vibrato.stop(now + 0.72);
        osc.stop(now + 0.72);
        this.continuousNodes.mid.push(osc, vibrato);
      }
    };

    triggerOnce();
    this.loopTimers.mid = setInterval(() => {
      triggerOnce();
    }, 750);
  }

  // ==========================================
  // 3. CONTINUOUS TREBLE SIMULATION ENGINE
  // ==========================================
  async runTrebleLoop() {
    if (!this.isPlaying.treble) return;
    const ctx = await this.engine.initAudioContext();
    this.initOutput(ctx);

    const triggerOnce = () => {
      if (!this.isPlaying.treble) return;
      const now = ctx.currentTime;
      const dest = this.bandGainNodes.treble;
      const soundType = this.params.trebleType;

      if (soundType === 'chime_bell') {
        const partials = [1567.98, 2793.83, 3840.12];
        const gains = [0.35, 0.2, 0.1];

        partials.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);

          const env = ctx.createGain();
          env.gain.setValueAtTime(0.001, now);
          env.gain.linearRampToValueAtTime(gains[i], now + 0.005);
          env.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

          osc.connect(env);
          env.connect(dest);

          osc.start(now);
          osc.stop(now + 0.72);
          this.continuousNodes.treble.push(osc);
        });

      } else if (soundType === 'glass_shimmer') {
        const freqs = [4000, 4045, 6000, 8100];
        freqs.forEach((freq) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);

          const env = ctx.createGain();
          env.gain.setValueAtTime(0.001, now);
          env.gain.linearRampToValueAtTime(0.15, now + 0.04);
          env.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

          osc.connect(env);
          env.connect(dest);

          osc.start(now);
          osc.stop(now + 0.72);
          this.continuousNodes.treble.push(osc);
        });

      } else if (soundType === 'hihat_sizzle') {
        const noise = ctx.createBufferSource();
        const bufferSize = ctx.sampleRate * 0.08;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(8000, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.4, now);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

        noise.connect(filter);
        filter.connect(env);
        env.connect(dest);

        noise.start(now);
        this.continuousNodes.treble.push(noise);

      } else if (soundType === 'vocal_air') {
        const noise = ctx.createBufferSource();
        const bufferSize = ctx.sampleRate * 0.3;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(7500, now);
        filter.Q.setValueAtTime(3.0, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.3, now + 0.05);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

        noise.connect(filter);
        filter.connect(env);
        env.connect(dest);

        noise.start(now);
        this.continuousNodes.treble.push(noise);

      } else if (soundType === 'high_overtones') {
        const osc1 = ctx.createOscillator();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(10000, now);

        const osc2 = ctx.createOscillator();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(14000, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.18, now + 0.01);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

        osc1.connect(env);
        osc2.connect(env);
        env.connect(dest);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.72);
        osc2.stop(now + 0.72);
        this.continuousNodes.treble.push(osc1, osc2);

      } else { // string_pluck
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(659.25, now);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3500, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.35, now + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

        osc.connect(filter);
        filter.connect(env);
        env.connect(dest);

        osc.start(now);
        osc.stop(now + 0.72);
        this.continuousNodes.treble.push(osc);
      }
    };

    triggerOnce();
    this.loopTimers.treble = setInterval(() => {
      triggerOnce();
    }, 750);
  }
}
