/**
 * R4 AudioLab Signal Generator
 * Generates audio signals: Sine, Square, Triangle, Sawtooth, White Noise, Pink Noise using Web Audio API.
 * Supports 3 independent band voices (LF, MID, HF) for multi-tone generation.
 */

export class SignalGenerator {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.noiseNode = null;
    this.gainNode = null;
    this.isPlaying = false;
    this.isMuted = false;

    this.params = {
      waveform: 'sine',
      levelDbFS: -12.0
    };

    this.voices = {
      lf: { enabled: true, frequency: 80, level: -6.0, osc: null, gain: null },
      mid: { enabled: true, frequency: 1000, level: -6.0, osc: null, gain: null },
      hf: { enabled: true, frequency: 8000, level: -6.0, osc: null, gain: null }
    };
  }

  async start() {
    const ctx = await this.engine.initAudioContext();
    if (this.isPlaying) this.stop();

    this.gainNode = ctx.createGain();
    this.updateGainLevel();

    // Connect to destination (speakers)
    this.gainNode.connect(ctx.destination);

    // Create / configure analyserNode on AudioEngine to visualize the generator output
    if (!this.engine.analyserNode) {
      this.engine.analyserNode = ctx.createAnalyser();
      this.engine.analyserNode.fftSize = 4096;
      this.engine.analyserNode.smoothingTimeConstant = 0.4;
    }
    
    // Connect generator output to analyser
    this.gainNode.connect(this.engine.analyserNode);

    // Setup buffers for visualizers to read
    this.engine.timeData = new Float32Array(this.engine.analyserNode.fftSize);
    this.engine.freqData = new Float32Array(this.engine.analyserNode.frequencyBinCount);
    
    this.engine.deviceInfo = {
      label: 'Signal Generator',
      sampleRate: ctx.sampleRate,
      channels: 1
    };
    this.engine.isConnected = true;

    if (this.params.waveform === 'white_noise' || this.params.waveform === 'pink_noise') {
      this.noiseNode = this.createNoiseNode(ctx, this.params.waveform);
      this.noiseNode.connect(this.gainNode);
      this.noiseNode.start();
    } else {
      // Create independent oscillators for each enabled voice
      ['lf', 'mid', 'hf'].forEach(band => {
        const voice = this.voices[band];
        if (voice.enabled) {
          voice.osc = ctx.createOscillator();
          voice.osc.type = this.params.waveform;
          voice.osc.frequency.setValueAtTime(voice.frequency, ctx.currentTime);

          voice.gain = ctx.createGain();
          const voiceLinearGain = Math.pow(10, voice.level / 20);
          voice.gain.gain.setValueAtTime(voiceLinearGain, ctx.currentTime);

          voice.osc.connect(voice.gain);
          voice.gain.connect(this.gainNode);
          voice.osc.start();
        }
      });
    }

    this.isPlaying = true;
  }

  stop() {
    ['lf', 'mid', 'hf'].forEach(band => {
      const voice = this.voices[band];
      if (voice.osc) {
        try { voice.osc.stop(); voice.osc.disconnect(); } catch (e) {}
        voice.osc = null;
      }
      if (voice.gain) {
        try { voice.gain.disconnect(); } catch (e) {}
        voice.gain = null;
      }
    });

    if (this.noiseNode) {
      try { this.noiseNode.stop(); this.noiseNode.disconnect(); } catch (e) {}
      this.noiseNode = null;
    }
    if (this.gainNode) {
      try { this.gainNode.disconnect(); } catch (e) {}
      this.gainNode = null;
    }
    this.isPlaying = false;

    // Reset engine connection if no other source is connected
    if (this.engine.deviceInfo.label === 'Signal Generator') {
      this.engine.isConnected = false;
    }
  }

  setWaveform(type) {
    this.params.waveform = type;
    if (this.isPlaying) {
      this.start(); // Restart generator voices with new waveform type
    }
  }

  // Set frequency for specific band
  setBandFrequency(band, freq) {
    const voice = this.voices[band];
    if (!voice) return;
    
    // Bounds enforcement
    let minF = 20, maxF = 20000;
    if (band === 'lf') { minF = 20; maxF = 300; }
    else if (band === 'mid') { minF = 300; maxF = 4000; }
    else if (band === 'hf') { minF = 4000; maxF = 20000; }
    
    voice.frequency = Math.max(minF, Math.min(maxF, freq));
    
    if (voice.osc && this.engine.audioCtx) {
      voice.osc.frequency.setValueAtTime(voice.frequency, this.engine.audioCtx.currentTime);
    }
  }

  // Set gain level for specific band
  setBandLevel(band, level) {
    const voice = this.voices[band];
    if (!voice) return;
    voice.level = Math.max(-40, Math.min(0, level));
    
    if (voice.gain && this.engine.audioCtx) {
      const voiceLinearGain = Math.pow(10, voice.level / 20);
      voice.gain.gain.setValueAtTime(voiceLinearGain, this.engine.audioCtx.currentTime);
    }
  }

  // Toggle band voice state
  setBandEnabled(band, enabled) {
    const voice = this.voices[band];
    if (!voice) return;
    voice.enabled = !!enabled;
    
    if (this.isPlaying) {
      this.start(); // Rebuild graph
    }
  }

  setLevelDbFS(db) {
    this.params.levelDbFS = Math.max(-90, Math.min(0, db));
    this.updateGainLevel();
  }

  setMute(mute) {
    this.isMuted = mute;
    this.updateGainLevel();
  }

  updateGainLevel() {
    if (!this.gainNode || !this.engine.audioCtx) return;
    if (this.isMuted) {
      this.gainNode.gain.setValueAtTime(0, this.engine.audioCtx.currentTime);
    } else {
      const linearGain = Math.pow(10, this.params.levelDbFS / 20);
      this.gainNode.gain.setValueAtTime(linearGain, this.engine.audioCtx.currentTime);
    }
  }

  createNoiseNode(ctx, type) {
    const bufferSize = ctx.sampleRate * 2; // 2 seconds buffer
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white_noise') {
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (type === 'pink_noise') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        data[i] *= 0.11; // scale volume
        b6 = white * 0.115926;
      }
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = buffer;
    noiseSource.loop = true;
    return noiseSource;
  }
}
