/**
 * R4 AudioLab Audio Engine & Input Manager
 * Handles Web Audio API AudioContext, microphone / line-in capture, node graphs, and safety checks.
 */

export class AudioEngine {
  constructor() {
    this.audioCtx = null;
    this.inputStream = null;
    this.inputSourceNode = null;
    this.analyserNode = null;
    this.isConnected = false;
    this.deviceInfo = {
      label: 'Disconnected',
      sampleRate: 0,
      channels: 0
    };

    // Buffer arrays for FFT and Oscilloscope processing
    this.timeData = null;
    this.freqData = null;
    this.muteSinkNode = null;
    this.dummyProcessor = null;
  }

  async initAudioContext() {
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtxClass) {
        throw new Error('Web Audio API is not supported in this browser.');
      }
      this.audioCtx = new AudioCtxClass();
    }

    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async getDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [];
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'audioinput');
  }

  async connectInput(deviceId = null) {
    try {
      await this.initAudioContext();

      // Disconnect existing stream if any
      this.disconnectInput();

      const constraints = {
        audio: deviceId ? { deviceId: { exact: deviceId } } : true
      };

      this.inputStream = await navigator.mediaDevices.getUserMedia(constraints);
      this.inputSourceNode = this.audioCtx.createMediaStreamSource(this.inputStream);

      // Create Analyser Node
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 4096;
      this.analyserNode.smoothingTimeConstant = 0.4;

      this.inputSourceNode.connect(this.analyserNode);

      // Force Chromium/PulseAudio to pump real hardware mic frames without audio feedback
      if (this.dummyProcessor) {
        try { this.dummyProcessor.disconnect(); } catch(e){}
        this.dummyProcessor = null;
      }
      try {
        this.dummyProcessor = this.audioCtx.createScriptProcessor(2048, 1, 1);
        this.dummyProcessor.onaudioprocess = (e) => {
          // Touch input buffer so browser C++ optimizer cannot prune the microphone input
          const inData = e.inputBuffer.getChannelData(0);
          if (inData.length > 0) {
            // Keep pipeline active
          }
        };
        this.inputSourceNode.connect(this.dummyProcessor);
        this.dummyProcessor.connect(this.audioCtx.destination);
      } catch (e) {
        console.warn('ScriptProcessor keep-alive fallback:', e);
      }

      // Setup data buffers
      this.timeData = new Float32Array(this.analyserNode.fftSize);
      this.freqData = new Float32Array(this.analyserNode.frequencyBinCount);

      const track = this.inputStream.getAudioTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};

      this.deviceInfo = {
        label: track.label || 'Connected Audio Interface',
        sampleRate: this.audioCtx.sampleRate,
        channels: settings.channelCount || 2
      };

      this.isConnected = true;
      return { success: true, deviceInfo: this.deviceInfo };

    } catch (err) {
      this.isConnected = false;
      console.error('Audio Input Error:', err);
      let msg = err.message || 'Failed to connect audio input.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Microphone / Audio Input permission was denied by the browser.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'No audio input devices found.';
      }
      return { success: false, error: msg };
    }
  }

  disconnectInput() {
    if (this.inputStream) {
      this.inputStream.getTracks().forEach(track => track.stop());
      this.inputStream = null;
    }
    if (this.inputSourceNode) {
      try { this.inputSourceNode.disconnect(); } catch(e){}
      this.inputSourceNode = null;
    }
    if (this.muteSinkNode) {
      try { this.muteSinkNode.disconnect(); } catch(e){}
      this.muteSinkNode = null;
    }
    if (this.dummyProcessor) {
      try { this.dummyProcessor.disconnect(); } catch(e){}
      this.dummyProcessor = null;
    }
    this.isConnected = false;
    this.deviceInfo = { label: 'Disconnected', sampleRate: 0, channels: 0 };
  }

  // Get current waveform time domain data
  getTimeData() {
    if (!this.analyserNode || !this.isConnected) return null;
    this.analyserNode.getFloatTimeDomainData(this.timeData);
    return this.timeData;
  }

  // Get current FFT frequency data (in dBFS)
  getFrequencyData() {
    if (!this.analyserNode || !this.isConnected) return null;
    this.analyserNode.getFloatFrequencyData(this.freqData);
    return this.freqData;
  }

  setFFTSize(size) {
    if (this.analyserNode) {
      this.analyserNode.fftSize = size;
      this.timeData = new Float32Array(this.analyserNode.fftSize);
      this.freqData = new Float32Array(this.analyserNode.frequencyBinCount);
    }
  }

  // --- Audio File & Element Audio Routing ---
  async connectMediaElement(htmlMediaElement) {
    await this.initAudioContext();

    try {
      // Reuse existing element source node if already created for this element
      if (!htmlMediaElement._mediaElementSourceNode) {
        htmlMediaElement._mediaElementSourceNode = this.audioCtx.createMediaElementSource(htmlMediaElement);
      }
      
      this.inputSourceNode = htmlMediaElement._mediaElementSourceNode;

      if (!this.analyserNode) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = 4096;
        this.analyserNode.smoothingTimeConstant = 0.4;
      }

      // Reconnect nodes safely without throwing InvalidStateError
      try { this.inputSourceNode.disconnect(); } catch(e){}
      this.inputSourceNode.connect(this.analyserNode);

      try { this.analyserNode.disconnect(); } catch(e){}
      this.analyserNode.connect(this.audioCtx.destination); // Send audio to speakers

      this.timeData = new Float32Array(this.analyserNode.fftSize);
      this.freqData = new Float32Array(this.analyserNode.frequencyBinCount);

      this.deviceInfo = {
        label: 'Media File Stream',
        sampleRate: this.audioCtx.sampleRate,
        channels: 2
      };

      this.isConnected = true;
      return { success: true, deviceInfo: this.deviceInfo };
    } catch (err) {
      console.error('Media Element Connect Error:', err);
      return { success: false, error: err.message };
    }
  }
}
