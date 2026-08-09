/**
 * R4 AudioLab Automated Frequency Response Analyzer
 * Generates sine sweep (20Hz - 20kHz), captures output amplitude, renders logarithmic frequency plot,
 * and extracts gain, -3dB bandwidth cutoffs.
 */

export class FrequencyResponseAnalyzer {
  constructor(audioEngine, signalGenerator) {
    this.engine = audioEngine;
    this.generator = signalGenerator;

    this.isRunning = false;
    this.sweepProgress = 0;
    this.sweepResults = [];
    this.analysisSummary = null;
  }

  async runSweep(startFreq = 20, endFreq = 20000, durationSec = 4, testLevelDbFS = -12.0) {
    if (!this.engine.isConnected) {
      throw new Error('Audio input must be connected to run Frequency Response measurement.');
    }

    this.isRunning = true;
    this.sweepProgress = 0;
    this.sweepResults = [];
    this.analysisSummary = null;

    const ctx = await this.engine.initAudioContext();
    const steps = 100;
    const intervalMs = (durationSec * 1000) / steps;

    // Start signal generator
    this.generator.setLevelDbFS(testLevelDbFS);
    this.generator.setWaveform('sine');

    for (let i = 0; i <= steps; i++) {
      if (!this.isRunning) break;

      this.sweepProgress = i / steps;

      // Logarithmic Frequency calculation: f = f_start * (f_end / f_start)^(i / N)
      const currentFreq = startFreq * Math.pow(endFreq / startFreq, i / steps);
      this.generator.setFrequency(currentFreq);
      if (!this.generator.isPlaying) {
        await this.generator.start();
      }

      // Allow audio stabilization delay
      await new Promise(r => setTimeout(r, intervalMs));

      // Measure amplitude response at current frequency
      const freqData = this.engine.getFrequencyData();
      let amplitudeDb = -120;

      if (freqData) {
        const binCount = freqData.length;
        const nyquist = ctx.sampleRate / 2;
        const bin = Math.round((currentFreq / nyquist) * binCount);
        
        // Take peak around bin
        let peak = -120;
        for (let b = Math.max(0, bin - 2); b <= Math.min(binCount - 1, bin + 2); b++) {
          if (freqData[b] > peak) peak = freqData[b];
        }
        amplitudeDb = peak;
      }

      this.sweepResults.push({
        freq: Math.round(currentFreq),
        amplitudeDb: amplitudeDb,
        relativeDb: amplitudeDb - testLevelDbFS
      });
    }

    // Stop generator
    this.generator.stop();
    this.isRunning = false;

    // Calculate Summary (-3dB points, Passband Gain)
    if (this.sweepResults.length > 0) {
      this.calculateSummary();
    }

    return {
      results: this.sweepResults,
      summary: this.analysisSummary
    };
  }

  stopSweep() {
    this.isRunning = false;
    if (this.generator) this.generator.stop();
  }

  calculateSummary() {
    // Find midband gain (around 1kHz)
    const midPoint = this.sweepResults.find(r => r.freq >= 1000) || this.sweepResults[Math.floor(this.sweepResults.length / 2)];
    const midGain = midPoint ? midPoint.relativeDb : 0;

    const target3dB = midGain - 3.0;

    // Find Low Cutoff (-3dB)
    let lowCutoff = '< 20 Hz';
    for (let i = 0; i < this.sweepResults.length; i++) {
      if (this.sweepResults[i].relativeDb >= target3dB) {
        if (i > 0) lowCutoff = `${this.sweepResults[i].freq} Hz`;
        break;
      }
    }

    // Find High Cutoff (-3dB)
    let highCutoff = '> 20 kHz';
    for (let i = this.sweepResults.length - 1; i >= 0; i--) {
      if (this.sweepResults[i].relativeDb >= target3dB) {
        if (i < this.sweepResults.length - 1) highCutoff = `${(this.sweepResults[i].freq / 1000).toFixed(1)} kHz`;
        break;
      }
    }

    this.analysisSummary = {
      midbandGainDb: midGain.toFixed(1),
      lowCutoff: lowCutoff,
      highCutoff: highCutoff,
      bandwidth: `${lowCutoff} – ${highCutoff}`
    };
  }

  renderGraph(canvasElement) {
    if (!canvasElement) return;
    const ctx = canvasElement.getContext('2d');
    const width = canvasElement.width;
    const height = canvasElement.height;

    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, width, height);

    if (this.sweepResults.length === 0) {
      ctx.fillStyle = '#484f58';
      ctx.font = '14px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO SWEEP DATA RECORDED', width / 2, height / 2);
      return;
    }

    // Grid
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth = 1;
    ctx.beginPath();
    
    // dB lines (-30 to +10 dB)
    for (let db = 10; db >= -30; db -= 10) {
      const y = height / 2 - (db * (height / 80));
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.fillStyle = '#484f58';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(`${db > 0 ? '+' : ''}${db} dB`, 5, y - 4);
    }
    ctx.stroke();

    // Zero dB Line
    ctx.strokeStyle = '#30363d';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // Plot Curve
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();

    const minFreq = 20;
    const maxFreq = 20000;
    const logMin = Math.log10(minFreq);
    const logMax = Math.log10(maxFreq);

    this.sweepResults.forEach((pt, idx) => {
      const logFreq = Math.log10(pt.freq);
      const x = ((logFreq - logMin) / (logMax - logMin)) * width;
      const y = height / 2 - (pt.relativeDb * (height / 80));

      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    ctx.stroke();
  }
}
