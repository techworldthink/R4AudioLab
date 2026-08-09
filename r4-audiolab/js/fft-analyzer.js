/**
 * R4 AudioLab Real-time FFT Analyzer
 * Logarithmic frequency spectrum visualizer with harmonic detection & customizable FFT sizes.
 */

export class FFTAnalyzer {
  constructor(canvasElement, audioEngine) {
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.engine = audioEngine;

    this.minDecibels = -120;
    this.maxDecibels = 0;
    this.smoothing = 0.4;

    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width || 600;
    this.canvas.height = rect.height || 350;
  }

  render() {
    const width = this.canvas.width;
    const height = this.canvas.height;
    const ctx = this.ctx;

    // Clear Background
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, width, height);

    // Draw Logarithmic Grid (Frequency: 20 Hz, 100 Hz, 1 kHz, 10 kHz, 20 kHz)
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth = 1;
    ctx.beginPath();

    const sampleRate = this.engine.deviceInfo.sampleRate || 48000;
    const minFreq = 20;
    const maxFreq = 20000;
    const freqGrid = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

    freqGrid.forEach(freq => {
      const logMin = Math.log10(minFreq);
      const logMax = Math.log10(maxFreq);
      const logFreq = Math.log10(freq);
      const x = ((logFreq - logMin) / (logMax - logMin)) * width;

      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);

      // Grid Label
      ctx.fillStyle = '#484f58';
      ctx.font = '10px JetBrains Mono, monospace';
      const labelText = freq >= 1000 ? (freq / 1000) + 'k' : freq + 'Hz';
      ctx.fillText(labelText, x + 2, height - 6);
    });

    // Horizontal dB lines (-20dB, -40dB, -60dB, -80dB, -100dB)
    for (let db = -20; db >= -100; db -= 20) {
      const y = ((db - this.maxDecibels) / (this.minDecibels - this.maxDecibels)) * height;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.fillStyle = '#484f58';
      ctx.fillText(`${db}dB`, 5, y - 4);
    }
    ctx.stroke();

    const freqData = this.engine.getFrequencyData();
    if (!freqData || !this.engine.isConnected) {
      ctx.fillStyle = '#484f58';
      ctx.font = '14px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO AUDIO SPECTRUM INPUT', width / 2, height / 2);
      return;
    }

    // Render Logarithmic FFT Line & Gradient Fill
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(0, 240, 255, 0.4)');
    gradient.addColorStop(1, 'rgba(0, 240, 255, 0.0)');

    ctx.beginPath();
    ctx.moveTo(0, height);

    const binCount = freqData.length;
    const nyquist = sampleRate / 2;

    for (let i = 0; i < binCount; i++) {
      const freq = (i / binCount) * nyquist;
      if (freq < minFreq || freq > maxFreq) continue;

      const logMin = Math.log10(minFreq);
      const logMax = Math.log10(maxFreq);
      const logFreq = Math.log10(freq);
      const x = ((logFreq - logMin) / (logMax - logMin)) * width;

      const db = freqData[i];
      // Map dBFS to Canvas Y coordinate
      const clampedDb = Math.max(this.minDecibels, Math.min(this.maxDecibels, db));
      const y = ((clampedDb - this.maxDecibels) / (this.minDecibels - this.maxDecibels)) * height;

      ctx.lineTo(x, y);
    }

    ctx.lineTo(width, height);
    ctx.fillStyle = gradient;
    ctx.fill();

    // Draw stroke line
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
