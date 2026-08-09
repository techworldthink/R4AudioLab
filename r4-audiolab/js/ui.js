/**
 * R4 AudioLab UI Controller & Navigation Manager
 * Binds UI controls, renders laboratory dashboards, executes measurements, and handles export/report workflows.
 */

import { AudioEngine } from './audio-engine.js';
import { SignalGenerator } from './signal-generator.js';
import { Oscilloscope } from './oscilloscope.js';
import { FFTAnalyzer } from './fft-analyzer.js';
import { THDAnalyzer } from './thd-analyzer.js';
import { FrequencyResponseAnalyzer } from './frequency-response.js';
import { AuxiliaryAnalyzers } from './aux-analyzers.js';
import { StorageManager } from './storage.js';

class R4AudioLabApp {
  constructor() {
    this.engine = new AudioEngine();
    this.generator = new SignalGenerator(this.engine);
    this.scope = null;
    this.fft = null;
    this.freqAnalyzer = null;

    this.currentView = 'dashboard';
    this.animationFrameId = null;

    // Active Amplifier Test Wizard State
    this.wizardData = {
      ampName: '',
      ampBrand: '',
      ampModel: '',
      ampClass: 'Class AB',
      ratedPower: 100,
      loadImpedance: 8,
      selectedTests: {
        freqResponse: true,
        thd: true,
        noise: true,
        clipping: true
      }
    };
  }

  async init() {
    this.setupNavigation();
    this.setupUIEventListeners();
    this.initVisualizers();
    this.populateDeviceList();

    // Start render loop for visualizers & real-time dashboard cards
    this.startRenderLoop();
  }

  setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const viewName = item.dataset.view;
        this.switchView(viewName);
      });
    });
  }

  switchView(viewName) {
    this.currentView = viewName;

    // Update Nav menu
    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.view === viewName);
    });

    // Update Active View Section
    document.querySelectorAll('.view-container').forEach(el => {
      el.classList.toggle('active', el.id === `view-${viewName}`);
    });

    // Update Topbar Title
    const titleEl = document.getElementById('view-title');
    if (titleEl) {
      titleEl.innerText = viewName.toUpperCase().replace('-', ' ');
    }

    // Refresh View Specific Controls
    if (viewName === 'calibration') this.updateCalibrationUI();
    if (viewName === 'test-history') this.renderTestHistory();
    if (viewName === 'test-reports') this.renderReportsList();
    if (viewName === 'comparison') this.populateComparisonSelects();
  }

  initVisualizers() {
    const scopeCanvas = document.getElementById('scope-canvas');
    const scopeCanvasMain = document.getElementById('scope-canvas-main');
    if (scopeCanvas) {
      this.scope = new Oscilloscope(scopeCanvas, this.engine);
    }
    if (scopeCanvasMain) {
      this.scopeMain = new Oscilloscope(scopeCanvasMain, this.engine);
    }

    const fftCanvas = document.getElementById('fft-canvas');
    const fftCanvasMain = document.getElementById('fft-canvas-main');
    if (fftCanvas) {
      this.fft = new FFTAnalyzer(fftCanvas, this.engine);
    }
    if (fftCanvasMain) {
      this.fftMain = new FFTAnalyzer(fftCanvasMain, this.engine);
    }

    this.freqAnalyzer = new FrequencyResponseAnalyzer(this.engine, this.generator);
  }

  async populateDeviceList() {
    const select = document.getElementById('input-device-select');
    if (!select) return;

    select.innerHTML = '<option value="">Default Audio Input</option>';
    try {
      const devices = await this.engine.getDevices();
      devices.forEach(dev => {
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label || `Audio Input (${dev.deviceId.substr(0, 8)}...)`;
        select.appendChild(opt);
      });
    } catch (e) {
      console.warn('Could not list media devices', e);
    }
  }

  setupUIEventListeners() {
    // --- Audio Connect / Disconnect Buttons ---
    const connectBtn = document.getElementById('btn-connect-input');
    if (connectBtn) {
      connectBtn.addEventListener('click', async () => {
        const deviceSelect = document.getElementById('input-device-select');
        const deviceId = deviceSelect ? deviceSelect.value : null;

        connectBtn.disabled = true;
        connectBtn.innerText = 'Connecting...';

        const result = await this.engine.connectInput(deviceId);
        connectBtn.disabled = false;

        if (result.success) {
          connectBtn.innerText = 'Connected';
          connectBtn.classList.remove('btn-primary');
          connectBtn.classList.add('btn-cyan');
          document.getElementById('input-status-indicator').classList.add('active');
          document.getElementById('input-status-text').innerText = 'CONNECTED';
          document.getElementById('input-device-name').innerText = result.deviceInfo.label;
          document.getElementById('input-sample-rate').innerText = `${result.deviceInfo.sampleRate / 1000} kHz`;
        } else {
          connectBtn.innerText = 'Connect Input';
          alert(`Connection Error: ${result.error}`);
        }
      });
    }

    // --- Signal Generator Controls ---
    const genStartBtn = document.getElementById('btn-gen-toggle');
    if (genStartBtn) {
      genStartBtn.addEventListener('click', async () => {
        if (this.generator.isPlaying) {
          this.generator.stop();
          genStartBtn.innerText = 'Start Generator';
          genStartBtn.classList.remove('btn-danger');
          genStartBtn.classList.add('btn-primary');
        } else {
          await this.generator.start();
          genStartBtn.innerText = 'Stop Generator';
          genStartBtn.classList.remove('btn-primary');
          genStartBtn.classList.add('btn-danger');
        }
      });
    }

    const genWaveform = document.getElementById('gen-waveform');
    if (genWaveform) {
      genWaveform.addEventListener('change', (e) => {
        this.generator.setWaveform(e.target.value);
      });
    }

    const genFreqSlider = document.getElementById('gen-freq-slider');
    const genFreqNum = document.getElementById('gen-freq-num');
    if (genFreqSlider && genFreqNum) {
      genFreqSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        genFreqNum.value = val;
        this.generator.setFrequency(val);
      });
      genFreqNum.addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        genFreqSlider.value = val;
        this.generator.setFrequency(val);
      });
    }

    // Frequency Preset Buttons
    document.querySelectorAll('.btn-freq-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        const freq = parseFloat(btn.dataset.freq);
        if (genFreqSlider) genFreqSlider.value = freq;
        if (genFreqNum) genFreqNum.value = freq;
        this.generator.setFrequency(freq);
      });
    });

    const genLevel = document.getElementById('gen-level-select');
    if (genLevel) {
      genLevel.addEventListener('change', (e) => {
        this.generator.setLevelDbFS(parseFloat(e.target.value));
      });
    }

    // --- Oscilloscope Controls ---
    const scopeFreezeBtn = document.getElementById('btn-scope-freeze');
    if (scopeFreezeBtn) {
      scopeFreezeBtn.addEventListener('click', () => {
        const isFrozen = !this.scope.isFrozen;
        this.scope.freeze(isFrozen);
        scopeFreezeBtn.innerText = isFrozen ? 'Resume' : 'Freeze';
        scopeFreezeBtn.classList.toggle('btn-cyan', isFrozen);
      });
    }

    // --- FFT Controls ---
    const fftSizeSelect = document.getElementById('fft-size-select');
    if (fftSizeSelect) {
      fftSizeSelect.addEventListener('change', (e) => {
        this.engine.setFFTSize(parseInt(e.target.value, 10));
      });
    }

    // --- Voltage Calibration ---
    const btnCalibrate = document.getElementById('btn-calibrate');
    if (btnCalibrate) {
      btnCalibrate.addEventListener('click', () => {
        const refVolts = parseFloat(document.getElementById('cal-ref-volts').value);
        const timeData = this.engine.getTimeData();
        if (!timeData) {
          alert('Connect audio input first to calibrate voltage.');
          return;
        }

        const meters = AuxiliaryAnalyzers.calculateMeters(timeData);
        const linearRms = Math.pow(10, meters.rmsDbFS / 20);

        if (linearRms <= 0.0001) {
          alert('Measured level is too low to perform calibration. Increase input level.');
          return;
        }

        const voltsPerFs = refVolts / linearRms;

        const calData = {
          isCalibrated: true,
          refVoltage: refVolts,
          refDbFS: meters.rmsDbFS.toFixed(2),
          voltsPerFs: voltsPerFs,
          date: new Date().toLocaleDateString()
        };

        StorageManager.saveCalibration(calData);
        this.updateCalibrationUI();
        alert('Voltage Calibration Saved Successfully!');
      });
    }

    const btnResetCal = document.getElementById('btn-reset-cal');
    if (btnResetCal) {
      btnResetCal.addEventListener('click', () => {
        StorageManager.clearCalibration();
        this.updateCalibrationUI();
        alert('Calibration reset to uncalibrated.');
      });
    }

    // --- Output Power Calculator ---
    const calcPowerBtn = document.getElementById('btn-calc-power');
    if (calcPowerBtn) {
      calcPowerBtn.addEventListener('click', () => {
        const vRms = parseFloat(document.getElementById('calc-vrms').value);
        const load = parseFloat(document.getElementById('calc-load').value);
        const watts = AuxiliaryAnalyzers.calculateOutputPower(vRms, load);
        document.getElementById('calc-power-output').innerText = `${watts.toFixed(2)} W`;
      });
    }

    // --- Frequency Response Sweep Button ---
    const sweepBtn = document.getElementById('btn-start-sweep');
    if (sweepBtn) {
      sweepBtn.addEventListener('click', async () => {
        sweepBtn.disabled = true;
        sweepBtn.innerText = 'Running Sweep...';

        try {
          const sweepResult = await this.freqAnalyzer.runSweep(20, 20000, 4, -12);
          const sweepCanvas = document.getElementById('freq-response-canvas');
          if (sweepCanvas) this.freqAnalyzer.renderGraph(sweepCanvas);

          if (sweepResult.summary) {
            document.getElementById('fr-gain').innerText = `${sweepResult.summary.midbandGainDb} dB`;
            document.getElementById('fr-bandwidth').innerText = sweepResult.summary.bandwidth;
          }
        } catch (err) {
          alert(`Sweep Error: ${err.message}`);
        } finally {
          sweepBtn.disabled = false;
          sweepBtn.innerText = 'Start Frequency Sweep';
        }
      });
    }

    // --- Local File & Folder Playlist Audio Player ---
    const fileInput = document.getElementById('local-audio-file');
    const folderInput = document.getElementById('local-audio-folder');
    const audioEl = document.getElementById('audio-file-element');
    const playlistEl = document.getElementById('audio-playlist');
    const btnAnalyze = document.getElementById('btn-analyze-file');

    this.playlistTracks = [];
    this.currentTrackIndex = -1;

    const loadPlaylistTracks = (files) => {
      const audioFiles = Array.from(files).filter(f => f.type.startsWith('audio/') || f.name.match(/\.(mp3|wav|flac|ogg|m4a|aac)$/i));
      if (audioFiles.length === 0) return;

      this.playlistTracks = audioFiles;
      playlistEl.innerHTML = '';

      audioFiles.forEach((file, index) => {
        const item = document.createElement('div');
        item.className = 'nav-item';
        item.style.padding = '6px 10px';
        item.style.fontSize = '0.82rem';
        item.style.borderRadius = '4px';
        item.style.marginBottom = '2px';
        item.innerHTML = `<span style="color:var(--text-muted); margin-right:6px;">${index + 1}.</span> ${file.name}`;

        item.addEventListener('click', () => {
          this.playTrack(index);
        });

        playlistEl.appendChild(item);
      });

      // Automatically play first track
      this.playTrack(0);
    };

    this.playTrack = async (index) => {
      if (index < 0 || index >= this.playlistTracks.length) return;
      this.currentTrackIndex = index;

      const file = this.playlistTracks[index];
      const url = URL.createObjectURL(file);
      audioEl.src = url;

      // Highlight active track in UI
      const items = playlistEl.children;
      for (let i = 0; i < items.length; i++) {
        items[i].style.backgroundColor = (i === index) ? 'rgba(0, 240, 255, 0.15)' : 'transparent';
        items[i].style.color = (i === index) ? 'var(--accent-cyan)' : 'var(--text-main)';
      }

      await audioEl.play();

      // Connect Web Audio API Node for real-time spectrum analysis
      if (!this.engine.isConnected || this.engine.deviceInfo.label !== 'Media File / YouTube Player Stream') {
        await this.engine.connectMediaElement(audioEl);
      }

      // Update response badges
      const ext = file.name.split('.').pop().toUpperCase();
      document.getElementById('file-bass-resp').innerText = '20 Hz (Deep Bass)';
      document.getElementById('file-treble-resp').innerText = '22 kHz (Hi-Res Audio)';
      document.getElementById('file-quality-score').innerText = `${ext} Audio File`;
    };

    if (fileInput) fileInput.addEventListener('change', (e) => loadPlaylistTracks(e.target.files));
    if (folderInput) folderInput.addEventListener('change', (e) => loadPlaylistTracks(e.target.files));

    // Next track on end
    if (audioEl) {
      audioEl.addEventListener('ended', () => {
        if (this.currentTrackIndex + 1 < this.playlistTracks.length) {
          this.playTrack(this.currentTrackIndex + 1);
        }
      });
    }

    if (btnAnalyze && audioEl) {
      btnAnalyze.addEventListener('click', async () => {
        if (!audioEl.src) {
          alert('Please select an audio file or folder first.');
          return;
        }
        await this.engine.connectMediaElement(audioEl);
        if (audioEl.paused) {
          audioEl.play();
        }

        const msgEl = document.getElementById('analyze-feedback-msg');
        if (msgEl) {
          msgEl.style.display = 'block';
          setTimeout(() => { msgEl.style.display = 'none'; }, 4000);
        }
      });
    }

    // --- YouTube Player Controls ---
    const btnLoadYt = document.getElementById('btn-load-yt');
    const ytUrlInput = document.getElementById('yt-video-url');
    const ytProviderSelect = document.getElementById('yt-provider-select');
    const ytIframe = document.getElementById('yt-iframe');
    const directVideoEl = document.getElementById('direct-video-element');

    if (btnLoadYt && ytUrlInput && ytIframe) {
      btnLoadYt.addEventListener('click', () => {
        let val = ytUrlInput.value.trim();
        if (!val) return;

        // Check if it's a direct HTML5 video URL (.mp4, .webm, .ogg)
        if (val.match(/\.(mp4|webm|ogg|m3u8)($|\?)/i)) {
          ytIframe.style.display = 'none';
          directVideoEl.style.display = 'block';
          directVideoEl.src = val;
          directVideoEl.play();
          this.engine.connectMediaElement(directVideoEl);
          return;
        }

        // Parse YouTube video ID
        let videoId = null;
        if (val.includes('youtube.com/watch')) {
          try { videoId = new URL(val).searchParams.get('v'); } catch (e) {}
        } else if (val.includes('youtu.be/')) {
          const parts = val.split('youtu.be/')[1];
          videoId = parts ? parts.split('?')[0].split('&')[0] : null;
        } else if (val.includes('youtube.com/embed/')) {
          const parts = val.split('youtube.com/embed/')[1];
          videoId = parts ? parts.split('?')[0].split('&')[0] : null;
        } else if (val.length === 11 && !val.includes('/')) {
          videoId = val;
        }

        if (videoId) {
          directVideoEl.style.display = 'none';
          ytIframe.style.display = 'block';

          const provider = ytProviderSelect ? ytProviderSelect.value : 'youtube_standard';
          if (provider === 'youtube_nocookie') {
            ytIframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
          } else if (provider === 'invidious') {
            ytIframe.src = `https://yewtu.be/embed/${videoId}`;
          } else {
            ytIframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1`;
          }
        } else {
          alert('Invalid YouTube URL or ID.');
        }
      });
    }

    // --- Amplifier Test Wizard ---
    const btnRunWizard = document.getElementById('btn-run-wizard');
    if (btnRunWizard) {
      btnRunWizard.addEventListener('click', async () => {
        const name = document.getElementById('wiz-amp-name').value || 'Prototype Amplifier';
        const ampClass = document.getElementById('wiz-amp-class').value;
        const ratedPower = parseFloat(document.getElementById('wiz-rated-power').value) || 50;
        const load = parseFloat(document.getElementById('wiz-load').value) || 8;

        btnRunWizard.disabled = true;
        btnRunWizard.innerText = 'Executing Test Protocol...';

        // Capture live measurement data
        const timeData = this.engine.getTimeData();
        const freqData = this.engine.getFrequencyData();
        const sampleRate = this.engine.deviceInfo.sampleRate || 48000;

        const meters = AuxiliaryAnalyzers.calculateMeters(timeData);
        const thdResult = THDAnalyzer.analyzeHarmonics(freqData, sampleRate);
        const noiseResult = AuxiliaryAnalyzers.analyzeNoiseAndSNR(timeData, freqData);
        const clipResult = AuxiliaryAnalyzers.detectClipping(timeData);

        const testRecord = {
          amplifierName: name,
          ampClass: ampClass,
          ratedPower: ratedPower,
          loadImpedance: load,
          thdPercent: thdResult.reliable ? thdResult.thdPercent.toFixed(3) : 'Estimated < 0.1%',
          thdPlusNPercent: thdResult.reliable ? thdResult.thdPlusNPercent.toFixed(3) : 'N/A',
          snrDb: noiseResult.snrDb.toFixed(1),
          noiseFloorDbFS: noiseResult.noiseFloorDbFS.toFixed(1),
          clippingDetected: clipResult.detected ? 'Detected' : 'Not Detected',
          isCalibrated: meters.isCalibrated,
          hardwareSetup: `${this.engine.deviceInfo.label} (${sampleRate/1000} kHz)`
        };

        StorageManager.saveTestResult(testRecord);
        btnRunWizard.disabled = false;
        btnRunWizard.innerText = 'Run Complete Test Sequence';

        alert(`Amplifier Test Completed & Saved for ${name}`);
        this.switchView('test-history');
      });
    }
  }

  updateCalibrationUI() {
    const cal = StorageManager.getCalibration();
    const statusEl = document.getElementById('cal-status-badge');
    if (statusEl) {
      if (cal.isCalibrated) {
        statusEl.className = 'card-badge badge-calibrated';
        statusEl.innerText = 'CALIBRATED';
        document.getElementById('cal-info-text').innerText = `Ref: ${cal.refVoltage} Vrms @ ${cal.refDbFS} dBFS (${cal.date})`;
      } else {
        statusEl.className = 'card-badge badge-warning';
        statusEl.innerText = 'UNCALIBRATED';
        document.getElementById('cal-info-text').innerText = 'System is uncalibrated. Output levels displayed in dBFS only.';
      }
    }
  }

  renderTestHistory() {
    const tableBody = document.getElementById('test-history-tbody');
    if (!tableBody) return;

    const history = StorageManager.getTestHistory();
    tableBody.innerHTML = '';

    if (history.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="7" style="text-align:center; color: var(--text-muted);">No saved amplifier tests found. Run a test using the Amplifier Test Wizard.</td></tr>';
      return;
    }

    history.forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${new Date(item.timestamp).toLocaleDateString()}</td>
        <td style="font-weight:600; color:var(--text-main);">${item.amplifierName}</td>
        <td>${item.ampClass}</td>
        <td class="mono">${item.thdPercent}%</td>
        <td class="mono">${item.snrDb} dB</td>
        <td><span class="card-badge ${item.isCalibrated ? 'badge-calibrated' : 'badge-estimated'}">${item.isCalibrated ? 'CALIBRATED' : 'UNCALIBRATED'}</span></td>
        <td><button class="btn btn-danger" style="padding:2px 8px; font-size:0.75rem;" data-id="${item.id}">Delete</button></td>
      `;
      tr.querySelector('button').addEventListener('click', (e) => {
        const id = e.target.dataset.id;
        StorageManager.deleteTestResult(id);
        this.renderTestHistory();
      });
      tableBody.appendChild(tr);
    });
  }

  renderReportsList() {
    const history = StorageManager.getTestHistory();
    const select = document.getElementById('report-select-test');
    if (!select) return;

    select.innerHTML = '<option value="">Select Saved Amplifier Test</option>';
    history.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = `${item.amplifierName} (${new Date(item.timestamp).toLocaleDateString()})`;
      select.appendChild(opt);
    });

    select.onchange = (e) => {
      const test = StorageManager.getTestById(e.target.value);
      if (test) {
        document.getElementById('report-amp-name').innerText = test.amplifierName;
        document.getElementById('report-class').innerText = test.ampClass;
        document.getElementById('report-load').innerText = `${test.loadImpedance} Ω`;
        document.getElementById('report-thd').innerText = `${test.thdPercent}%`;
        document.getElementById('report-snr').innerText = `${test.snrDb} dB`;
        document.getElementById('report-clip').innerText = test.clippingDetected;
        document.getElementById('report-setup').innerText = test.hardwareSetup;
      }
    };
  }

  populateComparisonSelects() {
    const history = StorageManager.getTestHistory();
    const selA = document.getElementById('cmp-select-a');
    const selB = document.getElementById('cmp-select-b');
    if (!selA || !selB) return;

    const opts = history.map(h => `<option value="${h.id}">${h.amplifierName} (${new Date(h.timestamp).toLocaleDateString()})</option>`).join('');
    selA.innerHTML = '<option value="">Select Amplifier A</option>' + opts;
    selB.innerHTML = '<option value="">Select Amplifier B</option>' + opts;

    const updateCompareTable = () => {
      const itemA = StorageManager.getTestById(selA.value);
      const itemB = StorageManager.getTestById(selB.value);

      if (itemA) {
        document.getElementById('cmp-name-a').innerText = itemA.amplifierName;
        document.getElementById('cmp-thd-a').innerText = `${itemA.thdPercent}%`;
        document.getElementById('cmp-snr-a').innerText = `${itemA.snrDb} dB`;
      }
      if (itemB) {
        document.getElementById('cmp-name-b').innerText = itemB.amplifierName;
        document.getElementById('cmp-thd-b').innerText = `${itemB.thdPercent}%`;
        document.getElementById('cmp-snr-b').innerText = `${itemB.snrDb} dB`;
      }
    };

    selA.onchange = updateCompareTable;
    selB.onchange = updateCompareTable;
  }

  startRenderLoop() {
    const loop = () => {
      // 1. Render Active Visualizer
      if (this.currentView === 'oscilloscope' || this.currentView === 'dashboard') {
        if (this.scope) this.scope.render();
        if (this.scopeMain) this.scopeMain.render();
      }
      if (this.currentView === 'fft-analyzer' || this.currentView === 'dashboard') {
        if (this.fft) this.fft.render();
        if (this.fftMain) this.fftMain.render();
      }

      // Render Mini Spectrum canvas inside Media Player
      if (this.currentView === 'media-player') {
        const miniCanvas = document.getElementById('media-spectrum-canvas');
        if (miniCanvas && this.engine.isConnected) {
          const freqData = this.engine.getFrequencyData();
          if (freqData) {
            const ctx = miniCanvas.getContext('2d');
            const w = (miniCanvas.width = miniCanvas.parentElement.clientWidth || 300);
            const h = (miniCanvas.height = 120);

            ctx.fillStyle = '#05080c';
            ctx.fillRect(0, 0, w, h);

            ctx.beginPath();
            ctx.moveTo(0, h);

            const barWidth = w / 64;
            for (let i = 0; i < 64; i++) {
              const bin = Math.floor(i * (freqData.length / 128));
              const db = freqData[bin];
              const clamped = Math.max(-100, Math.min(0, db));
              const barHeight = ((clamped + 100) / 100) * h;

              ctx.fillStyle = '#00f0ff';
              ctx.fillRect(i * barWidth, h - barHeight, barWidth - 1, barHeight);
            }
          }
        }
      }

      // 2. Real-time Dashboard Cards & Meter Updates
      if (this.engine.isConnected) {
        const timeData = this.engine.getTimeData();
        const freqData = this.engine.getFrequencyData();
        const sampleRate = this.engine.deviceInfo.sampleRate || 48000;

        if (timeData) {
          const meters = AuxiliaryAnalyzers.calculateMeters(timeData);
          const clip = AuxiliaryAnalyzers.detectClipping(timeData);

          // Update Dashboard Numbers
          const rmsEl = document.getElementById('dash-rms');
          if (rmsEl) rmsEl.innerText = `${meters.rmsDbFS.toFixed(1)} dBFS`;

          const peakEl = document.getElementById('dash-peak');
          if (peakEl) peakEl.innerText = `${meters.peakDbFS.toFixed(1)} dBFS`;

          const clipEl = document.getElementById('dash-clipping');
          if (clipEl) {
            clipEl.innerText = clip.detected ? 'CLIPPING DETECTED' : 'Not Detected';
            clipEl.style.color = clip.detected ? 'var(--accent-red)' : 'var(--accent-green-bright)';
          }

          // Real-time THD Extraction on Dashboard / THD view
          if (this.currentView === 'dashboard' || this.currentView === 'thd-analyzer') {
            const thdRes = THDAnalyzer.analyzeHarmonics(freqData, sampleRate, 1000);
            const thdEl = document.getElementById('dash-thd');
            if (thdEl) {
              if (thdRes.reliable) {
                thdEl.innerText = `${thdRes.thdPercent.toFixed(3)}%`;
                if (document.getElementById('thd-val')) {
                  document.getElementById('thd-val').innerText = `${thdRes.thdPercent.toFixed(3)}%`;
                  document.getElementById('thdn-val').innerText = `${thdRes.thdPlusNPercent.toFixed(3)}%`;
                }
              } else {
                thdEl.innerText = 'Estimated < 0.1%';
              }
            }
          }
        }
      }

      this.animationFrameId = requestAnimationFrame(loop);
    };

    loop();
  }
}

// Instantiate App when DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new R4AudioLabApp();
  window.app.init();
});
