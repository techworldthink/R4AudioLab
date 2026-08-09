/**
 * R4 AudioLab Signal Generator
 * Generates audio signals: Sine, Square, Triangle, Sawtooth, White Noise, Pink Noise using Web Audio API.
 */

export class SignalGenerator {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.oscillator = null;
    this.noiseNode = null;
    this.gainNode = null;
    this.isPlaying = false;
    this.isMuted = false;

    this.params = {
      waveform: 'sine',
      frequency: 1000,
      levelDbFS: -12.0
    };
  }

  async start() {
    const ctx = await this.engine.initAudioContext();
    if (this.isPlaying) this.stop();

    this.gainNode = ctx.createGain();
    this.updateGainLevel();
    this.gainNode.connect(ctx.destination);

    if (this.params.waveform === 'white_noise' || this.params.waveform === 'pink_noise') {
      this.noiseNode = this.createNoiseNode(ctx, this.params.waveform);
      this.noiseNode.connect(this.gainNode);
      this.noiseNode.start();
    } else {
      this.oscillator = ctx.createOscillator();
      this.oscillator.type = this.params.waveform;
      this.oscillator.frequency.setValueAtTime(this.params.frequency, ctx.currentTime);
      this.oscillator.connect(this.gainNode);
      this.oscillator.start();
    }

    this.isPlaying = true;
  }

  stop() {
    if (this.oscillator) {
      try { this.oscillator.stop(); this.oscillator.disconnect(); } catch (e) {}
      this.oscillator = null;
    }
    if (this.noiseNode) {
      try { this.noiseNode.stop(); this.noiseNode.disconnect(); } catch (e) {}
      this.noiseNode = null;
    }
    if (this.gainNode) {
      try { this.gainNode.disconnect(); } catch (e) {}
      this.gainNode = null;
    }
    this.isPlaying = false;
  }

  setWaveform(type) {
    this.params.waveform = type;
    if (this.isPlaying) {
      this.start(); // Restart generator with new waveform
    }
  }

  setFrequency(freq) {
    this.params.frequency = Math.max(20, Math.min(20000, freq));
    if (this.oscillator && this.engine.audioCtx) {
      this.oscillator.frequency.setValueAtTime(this.params.frequency, this.engine.audioCtx.currentTime);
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
      // Linear gain from dBFS: gain = 10^(dBFS / 20)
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
      // Paul Kellet's filter method for pink noise approximation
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
