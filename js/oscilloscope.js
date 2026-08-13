/**
 * R4 AudioLab Oscilloscope & Canvas Visualizers
 * Renders real-time time-domain waveforms, triggers, scale controls, and peak/RMS analytics.
 */

export class Oscilloscope {
  constructor(canvasElement, audioEngine) {
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.engine = audioEngine;

    this.isFrozen = false;
    this.frozenData = null;
    this.timeScale = 1.0; // zoom factor
    this.amplitudeScale = 1.0;

    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width || 600;
    this.canvas.height = rect.height || 350;
  }

  freeze(freezeState) {
    this.isFrozen = freezeState;
    if (freezeState && this.engine.isConnected) {
      const data = this.engine.getTimeData();
      if (data) {
        this.frozenData = new Float32Array(data);
      }
    }
  }

  render() {
    const width = this.canvas.width;
    const height = this.canvas.height;
    const ctx = this.ctx;

    // Clear background
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, width, height);

    // Draw Grid Lines
    ctx.strokeStyle = '#1c2430';
    ctx.lineWidth = 1;
    ctx.beginPath();
    
    // Horizontal center line & grid
    for (let y = 0; y < height; y += height / 8) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    // Vertical grid lines
    for (let x = 0; x < width; x += width / 10) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    ctx.stroke();

    // Center zero line accent
    ctx.strokeStyle = '#30363d';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // Fetch Waveform Data
    let timeData;
    if (this.isFrozen && this.frozenData) {
      timeData = this.frozenData;
    } else if (this.engine.isConnected) {
      timeData = this.engine.getTimeData();
    }

    if (!timeData || timeData.length === 0) {
      // Draw disconnected indicator
      ctx.fillStyle = '#484f58';
      ctx.font = '14px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO AUDIO INPUT CONNECTED', width / 2, height / 2 - 10);
      return;
    }

    // Trigger Search (Find zero crossing rising edge for stable display)
    let triggerOffset = 0;
    for (let i = 0; i < timeData.length / 2; i++) {
      if (timeData[i] < 0 && timeData[i + 1] >= 0) {
        triggerOffset = i;
        break;
      }
    }

    // Draw Waveform Line
    ctx.strokeStyle = '#00f0ff'; // Cyber Cyan
    ctx.lineWidth = 2;
    ctx.beginPath();

    const sliceWidth = (width * 1.0) / (timeData.length - triggerOffset);
    let x = 0;

    for (let i = triggerOffset; i < timeData.length; i++) {
      const v = timeData[i] * this.amplitudeScale;
      const y = (height / 2) - (v * (height / 2) * 0.9);

      if (i === triggerOffset) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }

      x += sliceWidth * this.timeScale;
      if (x > width) break;
    }

    ctx.stroke();

    // Draw scale text
    ctx.fillStyle = '#8b949e';
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`TIME: ${this.timeScale.toFixed(1)}x | AMP: ${this.amplitudeScale.toFixed(1)}x`, 10, height - 12);
  }
}
