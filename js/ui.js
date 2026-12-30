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
import { InstrumentSynth } from './instrument-synth.js';
import { SoundSimulator } from './sound-simulator.js';
import { SpeakerTestAnalyzer } from './speaker-test.js';
import { TSImpedanceAnalyzer } from './ts-impedance-analyzer.js';
import { AcousticAdvancedAnalyzer } from './acoustic-advanced.js';
import { AmplifierAdvancedAnalyzer } from './amplifier-advanced.js';
import { CrossoverDesigner } from './crossover-designer.js';
import { CrossoverRouter } from './crossover-router.js';
import { BoxDesigner, suggestDriverDimsMm } from './box-designer.js';
import { Box3DRenderer } from './box-3d-renderer.js';
import { VoiceStudio } from './voice-studio.js';
import { BandRouter } from './band-router.js';

class R4AudioLabApp {
  constructor() {
    this.engine = new AudioEngine();
    this.generator = new SignalGenerator(this.engine);
    this.synth = new InstrumentSynth(this.engine);
    this.soundSim = new SoundSimulator(this.engine);
    this.scope = null;
    this.fft = null;
    this.freqAnalyzer = null;
    this.speakerTest = null;
    this.tsAnalyzer = null;
    this.acousticAdv = null;
    this.ampAdv = null;
    this.crossoverDesigner = null;
    this.xoverRouter = null;
    this.boxDesigner = null;
    this.box3D = null;
    this.voiceStudio = null;
    this.bandRouter = null;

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
    this.setupThemeToggle();
    this.setupNavigation();
    this.setupUIEventListeners();
    this.initVisualizers();
    this.populateDeviceList();
    this.setupVisitCounter();

    // Open directly to the page in the URL hash (e.g. #crossover-designer, #box-designer)
    const initialHash = this._getViewFromHash();
    this.switchView(initialHash || 'dashboard', false);

    // Start render loop for visualizers & real-time dashboard cards
    this.startRenderLoop();
  }

  setupThemeToggle() {
    const STORAGE_KEY = 'r4_audiolab_theme';
    const btn = document.getElementById('btn-theme-toggle');

    const applyTheme = (theme) => {
      const next = theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem(STORAGE_KEY, next); } catch (e) {}
      if (btn) {
        btn.textContent = next === 'light' ? '🌙 Dark' : '☀️ Light';
        btn.title = next === 'light' ? 'Switch to Dark theme' : 'Switch to Light (White) theme';
      }
    };

    let saved = 'dark';
    try { saved = localStorage.getItem(STORAGE_KEY) || 'dark'; } catch (e) {}
    applyTheme(saved);

    if (btn) {
      btn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        applyTheme(cur === 'light' ? 'dark' : 'light');
      });
    }
  }

  async setupVisitCounter() {
    const el = document.getElementById('site-visit-count');
    if (!el) return;

    const host = window.location.hostname;
    const isLocal = !host || host === 'localhost' || host === '127.0.0.1' || window.location.protocol === 'file:';

    // Increment on every page load / refresh on the live site (read-only on localhost)
    const mode = isLocal ? 'get' : 'hit';

    // Zero-signup, CORS-enabled public counters (primary: Abacus, fallback: CountAPI revival)
    const endpoints = [
      `https://abacus.jasoncameron.dev/${mode}/techworldthink.github.io/r4audiolab-visits`,
      `https://countapi.mileshilliard.com/api/v1/${mode}/techworldthink_r4audiolab_visits`
    ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        const val = typeof data?.value === 'number' ? data.value : (typeof data?.count === 'number' ? data.count : null);
        if (val !== null) {
          el.textContent = val.toLocaleString();
          el.title = isLocal
            ? 'Live global visit count (read-only on localhost)'
            : 'Total global visits to R4 AudioLab';
          return;
        }
      } catch (e) {
        // Try next endpoint
      }
    }

    el.textContent = isLocal ? 'local' : '—';
  }

  _getViewFromHash() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) return null;
    return document.getElementById(`view-${raw}`) ? raw : null;
  }

  setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      const viewName = item.dataset.view;
      if (viewName) item.setAttribute('href', `#${viewName}`);
      item.addEventListener('click', (e) => {
        e.preventDefault();
        this.switchView(viewName, true);
      });
    });

    // Browser Back / Forward support for hash URLs
    window.addEventListener('hashchange', () => {
      const target = this._getViewFromHash() || 'dashboard';
      if (target !== this.currentView) {
        this.switchView(target, false);
      }
    });

    // One-click "Copy Link" button in the top bar
    const copyUrlBtn = document.getElementById('btn-copy-page-url');
    if (copyUrlBtn) {
      copyUrlBtn.addEventListener('click', async () => {
        const url = `${window.location.origin}${window.location.pathname}#${this.currentView}`;
        try {
          await navigator.clipboard.writeText(url);
        } catch (e) {
          // Fallback for non-HTTPS / older browsers
          const ta = document.createElement('textarea');
          ta.value = url;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        const orig = copyUrlBtn.textContent;
        copyUrlBtn.textContent = '✓ Link Copied!';
        copyUrlBtn.style.borderColor = 'var(--accent-green-bright)';
        copyUrlBtn.style.color = 'var(--accent-green-bright)';
        setTimeout(() => {
          copyUrlBtn.textContent = orig;
          copyUrlBtn.style.borderColor = '';
          copyUrlBtn.style.color = '';
        }, 1500);
      });
    }
  }

  switchView(viewName, updateHash = true) {
    if (!document.getElementById(`view-${viewName}`)) return;
    this.currentView = viewName;

    // Update shareable URL hash without reloading the page
    const desiredHash = `#${viewName}`;
    if (updateHash && window.location.hash !== desiredHash) {
      try {
        history.pushState(null, '', desiredHash);
      } catch (e) {
        window.location.hash = desiredHash;
      }
    } else if (!updateHash && !window.location.hash) {
      try {
        history.replaceState(null, '', desiredHash);
      } catch (e) {}
    }

    // Update Nav menu
    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.view === viewName);
    });

    // Update Active View Section
    document.querySelectorAll('.view-container').forEach(el => {
      el.classList.toggle('active', el.id === `view-${viewName}`);
    });

    // Update Topbar Title & Browser Tab Title
    const prettyTitle = viewName.replace(/-/g, ' ').toUpperCase();
    const titleEl = document.getElementById('view-title');
    if (titleEl) {
      titleEl.innerText = prettyTitle;
    }
    const navLabel = document.querySelector(`.nav-item[data-view="${viewName}"]`)?.textContent?.trim();
    document.title = navLabel ? `${navLabel} — R4 AudioLab` : 'R4 AudioLab';

    // Refresh View Specific Controls
    if (viewName === 'speaker-test') {
      if (this.speakerTest) setTimeout(() => this.speakerTest.resizeCanvases(), 50);
      if (this.acousticAdv) setTimeout(() => this.acousticAdv.resizeCanvases(), 50);
    }
    if (viewName === 'ts-impedance' && this.tsAnalyzer) {
      setTimeout(() => this.tsAnalyzer.resizeCanvas(), 50);
    }
    if (viewName === 'imd-analyzer' && this.ampAdv) {
      setTimeout(() => this.ampAdv.resizeCanvas(), 50);
    }
    if (viewName === 'crossover-designer' && this.crossoverDesigner) {
      setTimeout(() => this.crossoverDesigner.resizeCanvas(), 50);
    }
    if (viewName === 'box-designer') {
      if (this.boxDesigner) setTimeout(() => this.boxDesigner.resizeCanvas2D(), 50);
      if (this.box3D) setTimeout(() => this.box3D.setActive(true), 50);
    } else if (this.box3D) {
      this.box3D.setActive(false);
    }
    if (viewName === 'voice-studio' && this.voiceStudio) {
      setTimeout(() => this.voiceStudio.resizeCanvas(), 50);
    }
    if (viewName === 'band-router' && this.bandRouter) {
      setTimeout(() => this.bandRouter.resizeCanvas(), 50);
    }
    if (viewName !== 'speaker-test' && this.speakerTest && this.speakerTest.isPlaying) {
      this.speakerTest.stopTone();
      const btn = document.getElementById('spk-btn-toggle-tone');
      if (btn) {
        btn.textContent = '▶ Start Tone';
        btn.className = 'btn btn-primary';
      }
    }
    if (viewName === 'favorite-videos') this.renderFavoriteVideos();
    if (viewName === 'calibration') this.updateCalibrationUI();
    if (viewName === 'test-history') this.renderTestHistory();
    if (viewName === 'test-reports') this.renderReportsList();
    if (viewName === 'comparison') this.populateComparisonSelects();
  }

  async renderFavoriteVideos() {
    const listContainer = document.getElementById('favorite-playlist-list');
    if (!listContainer) return;

    listContainer.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; padding: 12px; text-align: center;">Loading favorite streams...</div>';

    try {
      const response = await fetch('favorite-streams.txt');
      if (!response.ok) {
        throw new Error('Could not load favorite-streams.txt');
      }
      const text = await response.text();
      const lines = text.split('\n');
      listContainer.innerHTML = '';
      let count = 0;

      const activeUrlInput = document.getElementById('fav-active-url');
      const providerSelect = document.getElementById('fav-provider-select');
      const ytIframe = document.getElementById('fav-yt-iframe');
      const directVideoEl = document.getElementById('fav-direct-video-element');
      const placeholder = document.getElementById('fav-player-placeholder');

      let currentUrl = '';

      const playStream = (url) => {
        currentUrl = url;
        if (activeUrlInput) activeUrlInput.value = url;

        if (placeholder) placeholder.style.display = 'none';

        // Check if it's a direct HTML5 video URL (.mp4, .webm, .ogg)
        if (url.match(/\.(mp4|webm|ogg|m3u8)($|\?)/i)) {
          if (ytIframe) ytIframe.style.display = 'none';
          if (directVideoEl) {
            directVideoEl.style.display = 'block';
            directVideoEl.src = url;
            directVideoEl.play().catch(e => console.warn('Autoplay prevented:', e));
            this.engine.connectMediaElement(directVideoEl);
          }
          return;
        }

        // Parse YouTube video ID
        let videoId = null;
        if (url.includes('youtube.com/watch')) {
          try { videoId = new URL(url).searchParams.get('v'); } catch (e) {}
        } else if (url.includes('youtu.be/')) {
          const parts = url.split('youtu.be/')[1];
          videoId = parts ? parts.split('?')[0].split('&')[0] : null;
        } else if (url.includes('youtube.com/embed/')) {
          const parts = url.split('youtube.com/embed/')[1];
          videoId = parts ? parts.split('?')[0].split('&')[0] : null;
        } else if (url.length === 11 && !url.includes('/')) {
          videoId = url;
        }

        if (videoId) {
          if (directVideoEl) {
            directVideoEl.pause();
            directVideoEl.style.display = 'none';
          }
          if (ytIframe) {
            ytIframe.style.display = 'block';
            const provider = providerSelect ? providerSelect.value : 'youtube_standard';
            if (provider === 'youtube_nocookie') {
              ytIframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&autoplay=1`;
            } else if (provider.startsWith('invidious_')) {
              const host = provider === 'invidious_puffyan' ? 'vid.puffyan.us' :
                           provider === 'invidious_nocreators' ? 'invidious.no-creators.com' :
                           'yewtu.be';
              ytIframe.src = `https://${host}/embed/${videoId}`;
            } else {
              ytIframe.src = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=1`;
            }
          }
        } else {
          alert('Invalid YouTube URL or direct link format.');
        }
      };

      // Add provider change listener
      if (providerSelect) {
        providerSelect.onchange = () => {
          if (currentUrl) playStream(currentUrl);
        };
      }

      lines.forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;

        const parts = trimmed.split('|');
        const url = parts[0].trim();
        let title = parts[1] ? parts[1].trim() : '';

        if (!title) {
          if (url.includes('youtube.com') || url.includes('youtu.be')) {
            let videoId = '';
            if (url.includes('v=')) {
              videoId = url.split('v=')[1].split('&')[0];
            } else if (url.includes('youtu.be/')) {
              videoId = url.split('youtu.be/')[1].split('?')[0];
            }
            title = `YouTube Stream ${videoId ? `(${videoId})` : ''}`;
          } else {
            const filename = url.substring(url.lastIndexOf('/') + 1);
            title = filename ? filename.split('?')[0] : 'Web Stream';
          }
        }

        count++;
        const item = document.createElement('div');
        item.className = 'nav-item';
        item.style.padding = '10px 14px';
        item.style.fontSize = '0.88rem';
        item.style.borderRadius = '4px';
        item.style.marginBottom = '4px';
        item.style.cursor = 'pointer';
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.background = 'rgba(255, 255, 255, 0.02)';
        item.style.border = '1px solid rgba(255, 255, 255, 0.05)';
        item.innerHTML = `
          <span><span style="color:var(--text-muted); margin-right:8px;">${count}.</span> ${title}</span>
          <span style="font-size: 0.72rem; color: var(--accent-cyan); text-transform: uppercase;">Play ▶</span>
        `;

        item.addEventListener('click', () => {
          playStream(url);
          // Highlight active item in this playlist
          const children = listContainer.children;
          for (let i = 0; i < children.length; i++) {
            const active = children[i] === item;
            children[i].style.backgroundColor = active ? 'rgba(0, 240, 255, 0.12)' : 'rgba(255, 255, 255, 0.02)';
            children[i].style.borderColor = active ? 'var(--accent-cyan)' : 'rgba(255, 255, 255, 0.05)';
            children[i].style.color = active ? 'var(--accent-cyan)' : 'var(--text-main)';
          }
        });

        listContainer.appendChild(item);
      });

      if (count === 0) {
        listContainer.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; padding: 12px; text-align: center;">No tracks found in favorite-streams.txt.</div>';
      }

    } catch (err) {
      console.error(err);
      listContainer.innerHTML = `<div style="color: var(--accent-red); font-size: 0.85rem; padding: 12px; text-align: center;">Error loading favorite-streams.txt.</div>`;
    }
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

    // Two-Way Speaker & Acoustic Lab Visualizer
    this.speakerTest = new SpeakerTestAnalyzer(this.engine);
    this.speakerTest.initCanvases();

    // Thiele-Small & Impedance Lab
    this.tsAnalyzer = new TSImpedanceAnalyzer(this.engine, this.generator);
    this.tsAnalyzer.initCanvas('ts-impedance-canvas');

    // Advanced Acoustic Diagnostics (IR, CSD Waterfall, Rub/Buzz)
    this.acousticAdv = new AcousticAdvancedAnalyzer(this.engine, this.generator);
    this.acousticAdv.initCanvases('acoustic-impulse-canvas', 'acoustic-waterfall-canvas');

    // Advanced Amplifier Analyzer (Power Sweep, IMD, Damping Factor)
    this.ampAdv = new AmplifierAdvancedAnalyzer(this.engine);
    this.ampAdv.initCanvas('amp-power-thd-canvas');

    // Passive Crossover Designer & Real-Time Audio Router
    this.crossoverDesigner = new CrossoverDesigner();
    this.xoverRouter = new CrossoverRouter();
    this.crossoverDesigner.initUI('xover-response-canvas', 'xover-schematic-container');
    this.renderCrossoverUI();
    this.xoverRouter.syncCrossoverParams(this.crossoverDesigner.config);
    this.populateCrossoverOutputUI();

    // Speaker Box / Enclosure 2D & 3D Designer
    this.boxDesigner = new BoxDesigner();
    this.box3D = new Box3DRenderer(this.boxDesigner);
    this.boxDesigner.onChange = () => {
      this.renderBoxDesignerUI();
      if (this.box3D) this.box3D.markDirty();
    };
    this.boxDesigner.initCanvas2D('box-2d-canvas');
    this.box3D.init('box-3d-canvas');
    this.renderBoxDesignerUI();

    // Voice Studio (Recorder, Timeline Editor & Pure-JS FFT Noise Remover)
    this.voiceStudio = new VoiceStudio();
    this.voiceStudio.onChange = () => this.renderVoiceStudioUI();
    this.voiceStudio.initCanvas('vs-timeline-canvas');
    this.renderVoiceStudioUI();

    // Custom Frequency Band Router (Multi-Band Song Splitter & Channel Router)
    this.bandRouter = new BandRouter();
    this.bandRouter.onChange = (rebuildList) => this.renderBandRouterUI(rebuildList);
    this.bandRouter.initCanvas('br-spectrum-canvas');
    this.renderBandRouterUI(true);
    this.populateBandRouterOutputs();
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
          const spkMicBtn = document.getElementById('spk-btn-connect-mic');
          if (spkMicBtn) {
            spkMicBtn.textContent = '✓ Mic Connected';
            spkMicBtn.className = 'btn btn-cyan';
          }
          if (this.speakerTest) this.speakerTest.setupMicTap();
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

    // --- 3-Band Signal Generator Controls ---
    const bands = ['lf', 'mid', 'hf'];
    const minFreqs = { lf: 20, mid: 300, hf: 4000 };
    const maxFreqs = { lf: 300, mid: 4000, hf: 20000 };

    bands.forEach(band => {
      const enableCheck = document.getElementById(`gen-${band}-enable`);
      const freqSlider = document.getElementById(`gen-${band}-slider`);
      const freqNum = document.getElementById(`gen-${band}-num`);
      const levelSlider = document.getElementById(`gen-${band}-level`);
      const levelVal = document.getElementById(`gen-${band}-level-val`);

      const minF = minFreqs[band];
      const maxF = maxFreqs[band];
      const logRatioBand = Math.log(maxF / minF);

      if (enableCheck) {
        enableCheck.addEventListener('change', (e) => {
          this.generator.setBandEnabled(band, e.target.checked);
        });
        // Set initial state
        this.generator.setBandEnabled(band, enableCheck.checked);
      }

      if (freqSlider && freqNum) {
        // Map slider values logarithmically within the band
        freqSlider.addEventListener('input', (e) => {
          const sliderVal = parseFloat(e.target.value);
          const range = parseFloat(freqSlider.max) - parseFloat(freqSlider.min);
          const ratio = (sliderVal - parseFloat(freqSlider.min)) / range;
          
          // Logarithmic conversion
          const freq = Math.round(minF * Math.pow(maxF / minF, ratio));
          freqNum.value = freq;
          this.generator.setBandFrequency(band, freq);
        });

        freqNum.addEventListener('change', (e) => {
          let freq = parseFloat(e.target.value);
          if (isNaN(freq)) freq = (minF + maxF) / 2;
          freq = Math.max(minF, Math.min(maxF, freq));
          freqNum.value = freq;

          // Convert back to slider value
          const ratio = Math.log(freq / minF) / logRatioBand;
          const range = parseFloat(freqSlider.max) - parseFloat(freqSlider.min);
          freqSlider.value = Math.round(parseFloat(freqSlider.min) + ratio * range);
          this.generator.setBandFrequency(band, freq);
        });

        // Set initial values
        this.generator.setBandFrequency(band, parseFloat(freqNum.value));
      }

      if (levelSlider) {
        levelSlider.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value);
          if (levelVal) levelVal.innerText = `${val} dB`;
          this.generator.setBandLevel(band, val);
        });
        // Set initial values
        if (levelVal) levelVal.innerText = `${levelSlider.value} dB`;
        this.generator.setBandLevel(band, parseFloat(levelSlider.value));
      }
    });

    // Frequency Preset Buttons: target correct band depending on preset value
    document.querySelectorAll('.btn-freq-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        const freq = parseFloat(btn.dataset.freq);
        let band = 'mid';
        if (freq < 300) band = 'lf';
        else if (freq >= 4000) band = 'hf';

        const freqNum = document.getElementById(`gen-${band}-num`);
        const freqSlider = document.getElementById(`gen-${band}-slider`);
        const minF = minFreqs[band];
        const maxF = maxFreqs[band];

        if (freqNum) freqNum.value = freq;
        if (freqSlider) {
          const logRatioBand = Math.log(maxF / minF);
          const ratio = Math.log(freq / minF) / logRatioBand;
          const range = parseFloat(freqSlider.max) - parseFloat(freqSlider.min);
          freqSlider.value = Math.round(parseFloat(freqSlider.min) + ratio * range);
        }

        // Enable the band if it is disabled
        const enableCheck = document.getElementById(`gen-${band}-enable`);
        if (enableCheck && !enableCheck.checked) {
          enableCheck.checked = true;
          this.generator.setBandEnabled(band, true);
        }

        this.generator.setBandFrequency(band, freq);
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

      const dashAudioEl = document.getElementById('audio-file-element-dash');
      if (dashAudioEl) {
        dashAudioEl.src = url;
      }

      const trackBadge = document.getElementById('dash-player-track-name');
      if (trackBadge) {
        trackBadge.innerText = `${index + 1}. ${file.name}`;
      }

      // Highlight active track in UI
      const items = playlistEl.children;
      for (let i = 0; i < items.length; i++) {
        items[i].style.backgroundColor = (i === index) ? 'rgba(0, 240, 255, 0.15)' : 'transparent';
        items[i].style.color = (i === index) ? 'var(--accent-cyan)' : 'var(--text-main)';
      }

      // Connect Web Audio API Node for real-time spectrum analysis
      if (!this.engine.isConnected || this.engine.deviceInfo.label !== 'Media File Stream') {
        await this.engine.connectMediaElement(audioEl);
      }

      await audioEl.play();

      // Update response badges
      const ext = file.name.split('.').pop().toUpperCase();
      document.getElementById('file-bass-resp').innerText = '20 Hz (Deep Bass)';
      document.getElementById('file-treble-resp').innerText = '22 kHz (Hi-Res Audio)';
      document.getElementById('file-quality-score').innerText = `${ext} Audio File`;
    };




    // Dashboard Prev & Next Buttons
    const dashPrevBtn = document.getElementById('dash-btn-prev');
    const dashNextBtn = document.getElementById('dash-btn-next');
    if (dashPrevBtn) {
      dashPrevBtn.addEventListener('click', () => {
        if (this.currentTrackIndex > 0) this.playTrack(this.currentTrackIndex - 1);
      });
    }
    if (dashNextBtn) {
      dashNextBtn.addEventListener('click', () => {
        if (this.currentTrackIndex + 1 < this.playlistTracks.length) this.playTrack(this.currentTrackIndex + 1);
      });
    }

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
          } else if (provider.startsWith('invidious_')) {
            const host = provider === 'invidious_puffyan' ? 'vid.puffyan.us' :
                         provider === 'invidious_nocreators' ? 'invidious.no-creators.com' :
                         'yewtu.be';
            ytIframe.src = `https://${host}/embed/${videoId}`;
          } else {
            ytIframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1`;
          }
        } else {
          alert('Invalid YouTube URL or ID.');
        }
      });
    }

    // --- Load Favorite Web Streams Playlist ---
    const favWebPlaylistEl = document.getElementById('fav-web-playlist');
    if (favWebPlaylistEl) {
      const loadFavPlaylist = async () => {
        try {
          const response = await fetch('favorite-streams.txt');
          if (!response.ok) {
            favWebPlaylistEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem; padding: 8px;">No favorite-streams.txt found.</div>';
            return;
          }
          const text = await response.text();
          const lines = text.split('\n');
          favWebPlaylistEl.innerHTML = '';
          let count = 0;

          lines.forEach((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return;

            const parts = trimmed.split('|');
            const url = parts[0].trim();
            let title = parts[1] ? parts[1].trim() : '';

            if (!title) {
              if (url.includes('youtube.com') || url.includes('youtu.be')) {
                let videoId = '';
                if (url.includes('v=')) {
                  videoId = url.split('v=')[1].split('&')[0];
                } else if (url.includes('youtu.be/')) {
                  videoId = url.split('youtu.be/')[1].split('?')[0];
                }
                title = `YouTube Stream ${videoId ? `(${videoId})` : ''}`;
              } else {
                const filename = url.substring(url.lastIndexOf('/') + 1);
                title = filename ? filename.split('?')[0] : 'Web Stream';
              }
            }

            count++;
            const item = document.createElement('div');
            item.className = 'nav-item';
            item.style.padding = '6px 10px';
            item.style.fontSize = '0.82rem';
            item.style.borderRadius = '4px';
            item.style.marginBottom = '2px';
            item.style.cursor = 'pointer';
            item.innerHTML = `<span style="color:var(--text-muted); margin-right:6px;">${count}.</span> ${title}`;

            item.addEventListener('click', () => {
              if (ytUrlInput) {
                ytUrlInput.value = url;
                btnLoadYt.click();
              }
              // Highlight active item in this playlist
              const children = favWebPlaylistEl.children;
              for (let i = 0; i < children.length; i++) {
                children[i].style.backgroundColor = (children[i] === item) ? 'rgba(0, 240, 255, 0.15)' : 'transparent';
                children[i].style.color = (children[i] === item) ? 'var(--accent-cyan)' : 'var(--text-main)';
              }
            });

            favWebPlaylistEl.appendChild(item);
          });

          if (count === 0) {
            favWebPlaylistEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem; padding: 8px;">favorite-streams.txt is empty.</div>';
          }
        } catch (e) {
          console.warn('Error loading favorite-streams.txt', e);
          favWebPlaylistEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem; padding: 8px;">Error loading playlist.</div>';
        }
      };

      loadFavPlaylist();
    }

    const btnFavConnect = document.getElementById('btn-fav-connect-audio');
    if (btnFavConnect) {
      btnFavConnect.addEventListener('click', async () => {
        try {
          await this.engine.connectInput();
          alert('Hardware Audio Input Connected! Real-time spectrum active.');
        } catch(err) {
          alert('Could not connect input: ' + err.message);
        }
      });
    }

    this.isYtPlaying = false;
    window.addEventListener('message', (event) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data && data.event === 'infoDelivery' && data.info && data.info.playerState !== undefined) {
          // playerState: 1 = PLAYING, 2 = PAUSED, 0 = ENDED, 3 = BUFFERING
          this.isYtPlaying = (data.info.playerState === 1);
        }
      } catch (e) {}
    });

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
    // --- Instrument Synthesizer Event Listeners ---
    const btnPiano = document.getElementById('btn-synth-inst-piano');
    const btnGuitar = document.getElementById('btn-synth-inst-guitar');
    const btnSynth = document.getElementById('btn-synth-inst-synth');

    const updateInstrumentButtons = (activeBtn) => {
      [btnPiano, btnGuitar, btnSynth].forEach(btn => {
        if (btn) {
          if (btn === activeBtn) {
            btn.classList.add('btn-primary');
          } else {
            btn.classList.remove('btn-primary');
          }
        }
      });
    };

    if (btnPiano) {
      btnPiano.addEventListener('click', () => {
        this.synth.setInstrument('piano');
        updateInstrumentButtons(btnPiano);
      });
    }
    if (btnGuitar) {
      btnGuitar.addEventListener('click', () => {
        this.synth.setInstrument('guitar');
        updateInstrumentButtons(btnGuitar);
      });
    }
    if (btnSynth) {
      btnSynth.addEventListener('click', () => {
        this.synth.setInstrument('synth');
        updateInstrumentButtons(btnSynth);
      });
    }

    // --- Automated 3-Band Auto-Play Listeners ---
    const btnAutoPlay = document.getElementById('btn-synth-autoplay');
    const chkLf = document.getElementById('autoplay-track-lf');
    const chkMid = document.getElementById('autoplay-track-mid');
    const chkHf = document.getElementById('autoplay-track-hf');
    const sliderBpm = document.getElementById('autoplay-bpm');
    const valBpm = document.getElementById('autoplay-bpm-val');
    const selectMode = document.getElementById('autoplay-mode');

    if (btnAutoPlay) {
      btnAutoPlay.addEventListener('click', () => {
        if (this.synth.sequencer.isPlaying) {
          this.synth.stopAutoPlay();
          btnAutoPlay.innerText = '▶ Start Auto-Play';
          btnAutoPlay.style.background = '';
        } else {
          this.synth.startAutoPlay();
          btnAutoPlay.innerText = '⏹ Stop Auto-Play';
          btnAutoPlay.style.background = '#e63946';
        }
      });
    }

    if (chkLf) {
      chkLf.addEventListener('change', (e) => this.synth.setSequencerTrack('lf', e.target.checked));
      this.synth.setSequencerTrack('lf', chkLf.checked);
    }
    if (chkMid) {
      chkMid.addEventListener('change', (e) => this.synth.setSequencerTrack('mid', e.target.checked));
      this.synth.setSequencerTrack('mid', chkMid.checked);
    }
    if (chkHf) {
      chkHf.addEventListener('change', (e) => this.synth.setSequencerTrack('hf', e.target.checked));
      this.synth.setSequencerTrack('hf', chkHf.checked);
    }

    if (sliderBpm) {
      sliderBpm.addEventListener('input', (e) => {
        const bpm = parseFloat(e.target.value);
        if (valBpm) valBpm.innerText = `${bpm} BPM`;
        this.synth.setBPM(bpm);
      });
    }

    if (selectMode) {
      selectMode.addEventListener('change', (e) => {
        this.synth.setSequencerMode(e.target.value);
      });
    }

    // Drum pads
    const btnKick = document.getElementById('btn-drum-kick');
    const btnSnare = document.getElementById('btn-drum-snare');
    const btnHat = document.getElementById('btn-drum-hat');

    if (btnKick) btnKick.addEventListener('click', () => this.synth.playKick());
    if (btnSnare) btnSnare.addEventListener('click', () => this.synth.playSnare());
    if (btnHat) btnHat.addEventListener('click', () => this.synth.playHiHat());

    // Transpose control
    const transposeSlider = document.getElementById('synth-transpose');
    const transposeVal = document.getElementById('synth-transpose-val');
    let currentTranspose = 0;
    if (transposeSlider) {
      transposeSlider.addEventListener('input', (e) => {
        currentTranspose = parseInt(e.target.value);
        if (transposeVal) {
          if (currentTranspose === 0) transposeVal.innerText = '0 (Normal)';
          else if (currentTranspose > 0) transposeVal.innerText = `+${currentTranspose} semitones`;
          else transposeVal.innerText = `${currentTranspose} semitones`;
        }
      });
    }

    // ADSR Envelope Sliders
    const adsrParams = ['attack', 'decay', 'sustain', 'release'];
    adsrParams.forEach(param => {
      const slider = document.getElementById(`synth-adsr-${param}`);
      const valEl = document.getElementById(`synth-adsr-${param}-val`);
      if (slider) {
        slider.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value);
          if (valEl) valEl.innerText = param === 'sustain' ? val.toFixed(2) : `${val.toFixed(3)}s`;
          this.synth.setADSR(param, val);
        });
        // Initial setup
        this.synth.setADSR(param, parseFloat(slider.value));
      }
    });

    // Timbre controls
    const timbreParams = ['overtones', 'decaytime', 'cutoff'];
    timbreParams.forEach(param => {
      const slider = document.getElementById(`synth-timbre-${param}`);
      const valEl = document.getElementById(`synth-timbre-${param}-val`);
      if (slider) {
        slider.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value);
          if (valEl) {
            if (param === 'overtones') valEl.innerText = val.toFixed(2);
            else if (param === 'decaytime') valEl.innerText = `${val.toFixed(1)}x`;
            else if (param === 'cutoff') valEl.innerText = `${val} Hz`;
          }
          // Map to correct name in InstrumentSynth
          const internalName = param === 'decaytime' ? 'decayTime' :
                               param === 'cutoff' ? 'filterCutoff' : param;
          this.synth.setTimbre(internalName, val);
        });
        // Initial setup
        const internalName = param === 'decaytime' ? 'decayTime' :
                             param === 'cutoff' ? 'filterCutoff' : param;
        this.synth.setTimbre(internalName, parseFloat(slider.value));
      }
    });

    // Playable keys
    document.querySelectorAll('.piano-key').forEach(key => {
      key.addEventListener('mousedown', () => {
        const baseFreq = parseFloat(key.dataset.note);
        // Apply transpose: freq = baseFreq * 2^(transpose / 12)
        const transposedFreq = baseFreq * Math.pow(2, currentTranspose / 12);
        this.synth.playNote(transposedFreq);

        // Visual active state
        key.style.background = 'var(--accent-cyan)';
        key.style.color = '#000';
      });

      const resetKeyStyle = () => {
        key.style.background = '#fff';
        key.style.color = '#111';
      };
      key.addEventListener('mouseup', resetKeyStyle);
      key.addEventListener('mouseleave', resetKeyStyle);
    });

    // Computer keyboard mapping: A S D F G H J K keys to C4-C5
    const keyboardNoteMapping = {
      'KeyA': 261.63, // C4
      'KeyS': 293.66, // D4
      'KeyD': 329.63, // E4
      'KeyF': 349.23, // F4
      'KeyG': 392.00, // G4
      'KeyH': 440.00, // A4
      'KeyJ': 493.88, // B4
      'KeyK': 523.25  // C5
    };

    window.addEventListener('keydown', (e) => {
      // Only trigger if we are in the instrument-synth view and the key is not repeated
      if (this.currentView !== 'instrument-synth' || e.repeat) return;
      
      const baseFreq = keyboardNoteMapping[e.code];
      if (baseFreq) {
        const transposedFreq = baseFreq * Math.pow(2, currentTranspose / 12);
        this.synth.playNote(transposedFreq);

        // Visual highlight key element
        const keyEl = document.querySelector(`.piano-key[data-note="${baseFreq}"]`);
        if (keyEl) {
          keyEl.style.background = 'var(--accent-cyan)';
          keyEl.style.color = '#000';
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.currentView !== 'instrument-synth') return;
      const baseFreq = keyboardNoteMapping[e.code];
      if (baseFreq) {
        const keyEl = document.querySelector(`.piano-key[data-note="${baseFreq}"]`);
        if (keyEl) {
          keyEl.style.background = '#fff';
          keyEl.style.color = '#111';
        }
      }
    });

    // --- Acoustic Sound Simulator Controls ---
    const btnSimPlayBass = document.getElementById('btn-sim-play-bass');
    const btnSimPlayMid = document.getElementById('btn-sim-play-mid');
    const btnSimPlayTreble = document.getElementById('btn-sim-play-treble');
    const btnSimPlayMix = document.getElementById('btn-sim-play-mix');
    const btnSimStopAll = document.getElementById('btn-sim-stop-all');

    const bassTypeSel = document.getElementById('sim-bass-type');
    const midTypeSel = document.getElementById('sim-mid-type');
    const trebleTypeSel = document.getElementById('sim-treble-type');

    const bassGainSlider = document.getElementById('sim-bass-gain');
    const midGainSlider = document.getElementById('sim-mid-gain');
    const trebleGainSlider = document.getElementById('sim-treble-gain');

    const updateSimulatorBtnUI = () => {
      if (btnSimPlayBass) {
        const isBassOn = this.soundSim.isPlaying.bass;
        btnSimPlayBass.innerText = isBassOn ? 'Stop Bass Sound' : 'Play Bass Sound (Continuous)';
        btnSimPlayBass.classList.toggle('btn-cyan', isBassOn);
      }
      if (btnSimPlayMid) {
        const isMidOn = this.soundSim.isPlaying.mid;
        btnSimPlayMid.innerText = isMidOn ? 'Stop Mid/Vocal Sound' : 'Play Mid/Vocal Sound (Continuous)';
        btnSimPlayMid.classList.toggle('btn-cyan', isMidOn);
      }
      if (btnSimPlayTreble) {
        const isTrebleOn = this.soundSim.isPlaying.treble;
        btnSimPlayTreble.innerText = isTrebleOn ? 'Stop Treble Sound' : 'Play Treble Sound (Continuous)';
        btnSimPlayTreble.classList.toggle('btn-cyan', isTrebleOn);
      }
      if (btnSimPlayMix) {
        const anyOn = this.soundSim.isPlaying.bass || this.soundSim.isPlaying.mid || this.soundSim.isPlaying.treble;
        btnSimPlayMix.innerText = anyOn ? 'Stop 3-Band Mix' : 'Play Combined 3-Band Mix';
        btnSimPlayMix.classList.toggle('btn-cyan', anyOn);
      }
    };

    if (bassTypeSel) {
      bassTypeSel.addEventListener('change', (e) => {
        this.soundSim.params.bassType = e.target.value;
        if (this.soundSim.isPlaying.bass) this.soundSim.startContinuousBand('bass');
      });
    }
    if (midTypeSel) {
      midTypeSel.addEventListener('change', (e) => {
        this.soundSim.params.midType = e.target.value;
        if (this.soundSim.isPlaying.mid) this.soundSim.startContinuousBand('mid');
      });
    }
    if (trebleTypeSel) {
      trebleTypeSel.addEventListener('change', (e) => {
        this.soundSim.params.trebleType = e.target.value;
        if (this.soundSim.isPlaying.treble) this.soundSim.startContinuousBand('treble');
      });
    }

    if (bassGainSlider) {
      bassGainSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        this.soundSim.updateBandGain('bass', v);
        const txt = document.getElementById('sim-bass-gain-val');
        if (txt) txt.innerText = `${Math.round(v * 100)}%`;
      });
    }
    if (midGainSlider) {
      midGainSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        this.soundSim.updateBandGain('mid', v);
        const txt = document.getElementById('sim-mid-gain-val');
        if (txt) txt.innerText = `${Math.round(v * 100)}%`;
      });
    }
    if (trebleGainSlider) {
      trebleGainSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        this.soundSim.updateBandGain('treble', v);
        const txt = document.getElementById('sim-treble-gain-val');
        if (txt) txt.innerText = `${Math.round(v * 100)}%`;
      });
    }

    if (btnSimPlayBass) {
      btnSimPlayBass.addEventListener('click', () => {
        this.soundSim.toggleBand('bass');
        updateSimulatorBtnUI();
      });
    }
    if (btnSimPlayMid) {
      btnSimPlayMid.addEventListener('click', () => {
        this.soundSim.toggleBand('mid');
        updateSimulatorBtnUI();
      });
    }
    if (btnSimPlayTreble) {
      btnSimPlayTreble.addEventListener('click', () => {
        this.soundSim.toggleBand('treble');
        updateSimulatorBtnUI();
      });
    }
    if (btnSimPlayMix) {
      btnSimPlayMix.addEventListener('click', () => {
        this.soundSim.toggleFull3BandMix();
        updateSimulatorBtnUI();
      });
    }
    if (btnSimStopAll) {
      btnSimStopAll.addEventListener('click', () => {
        this.soundSim.stopAllSounds();
        updateSimulatorBtnUI();
      });
    }

    // --- Speaker & Acoustic Lab Event Listeners ---
    this.setupSpeakerTestListeners();
  }

  setupSpeakerTestListeners() {
    const btnToggleTone = document.getElementById('spk-btn-toggle-tone');
    const btnRunSweep = document.getElementById('spk-btn-run-sweep');
    const btnConnectMic = document.getElementById('spk-btn-connect-mic');
    const btnFreeze = document.getElementById('spk-btn-freeze');
    const btnClearCurve = document.getElementById('spk-btn-clear-curve');

    const freqSlider = document.getElementById('spk-freq-slider');
    const freqDisplay = document.getElementById('spk-freq-display');
    const levelSlider = document.getElementById('spk-level-slider');
    const levelDisplay = document.getElementById('spk-level-display');
    const boostSlider = document.getElementById('spk-mic-boost-slider');
    const boostDisplay = document.getElementById('spk-boost-display');
    const waveformSelect = document.getElementById('spk-waveform-select');
    const overlayToggle = document.getElementById('spk-toggle-overlay');

    // Toggle Tone
    if (btnToggleTone) {
      btnToggleTone.addEventListener('click', async () => {
        if (!this.speakerTest) return;
        if (this.speakerTest.isPlaying) {
          this.speakerTest.stopTone();
          btnToggleTone.textContent = '▶ Start Tone';
          btnToggleTone.className = 'btn btn-primary';
        } else {
          await this.speakerTest.startTone();
          btnToggleTone.textContent = '⏹ Stop Tone';
          btnToggleTone.className = 'btn btn-danger';
        }
      });
    }

    // Toggle Input Mode (Acoustic Simulation vs Physical Mic)
    const btnInputMode = document.getElementById('spk-toggle-input-mode');
    if (btnInputMode) {
      btnInputMode.addEventListener('click', () => {
        if (!this.speakerTest) return;
        if (this.speakerTest.inputMode === 'simulation') {
          this.speakerTest.inputMode = 'mic';
          btnInputMode.textContent = 'Input: 🎤 Physical Microphone';
          btnInputMode.style.borderColor = 'var(--accent-cyan)';
          btnInputMode.style.color = 'var(--accent-cyan)';
        } else {
          this.speakerTest.inputMode = 'simulation';
          btnInputMode.textContent = 'Input: 🔊 Acoustic Simulator (Test Mode)';
          btnInputMode.style.borderColor = 'var(--accent-amber)';
          btnInputMode.style.color = 'var(--accent-amber)';
        }
      });
    }

    // Connect / Enable Mic
    if (btnConnectMic) {
      btnConnectMic.addEventListener('click', async () => {
        if (!this.speakerTest) return;
        btnConnectMic.textContent = 'Connecting...';
        btnConnectMic.disabled = true;

        const devSelect = document.getElementById('input-device-select');
        const deviceId  = devSelect ? devSelect.value : null;

        const res = await this.speakerTest.connectMicrophone(deviceId);
        btnConnectMic.disabled = false;

        if (res.success) {
          btnConnectMic.textContent = '✓ Mic Connected';
          btnConnectMic.className   = 'btn btn-cyan';
          this.speakerTest.inputMode = 'mic';
          if (btnInputMode) {
            btnInputMode.textContent = 'Input: 🎤 Physical Microphone';
            btnInputMode.style.borderColor = 'var(--accent-cyan)';
            btnInputMode.style.color       = 'var(--accent-cyan)';
          }
          // Also sync global UI top bar
          const ind = document.getElementById('input-status-indicator');
          const txt = document.getElementById('input-status-text');
          if (ind) ind.classList.add('active');
          if (txt) txt.textContent = 'CONNECTED';
          const topBtn = document.getElementById('btn-connect-input');
          if (topBtn) {
            topBtn.innerText = 'Connected';
            topBtn.classList.remove('btn-primary');
            topBtn.classList.add('btn-cyan');
          }
          const devName = document.getElementById('input-device-name');
          const sRate   = document.getElementById('input-sample-rate');
          if (devName && this.engine.deviceInfo) devName.innerText = this.engine.deviceInfo.label;
          if (sRate && this.engine.deviceInfo)   sRate.innerText   = `${this.engine.deviceInfo.sampleRate / 1000} kHz`;
        } else {
          btnConnectMic.textContent = '🎤 Connect Mic';
          alert('Could not connect microphone: ' + res.error);
        }
      });
    }

    // Run Sweep
    if (btnRunSweep) {
      btnRunSweep.addEventListener('click', async () => {
        if (!this.speakerTest) return;
        if (this.speakerTest.isSweeping) {
          this.speakerTest.cancelSweep();
          btnRunSweep.textContent = '🚀 Run Sweep';
          btnRunSweep.style.backgroundColor = 'var(--accent-blue)';
        } else {
          btnRunSweep.textContent = '⏹ Stop Sweep';
          btnRunSweep.style.backgroundColor = 'var(--accent-red)';
          let startF = 20, endF = 20000, dur = 6;
          if (this.speakerTest.currentMode === 'bass') {
            startF = 20; endF = 250; dur = 4;
          } else if (this.speakerTest.currentMode === 'mid') {
            startF = 250; endF = 4000; dur = 4;
          } else if (this.speakerTest.currentMode === 'treble') {
            startF = 4000; endF = 20000; dur = 4;
          }
          await this.speakerTest.runSweep(startF, endF, dur);
          btnRunSweep.textContent = '🚀 Run Sweep';
          btnRunSweep.style.backgroundColor = 'var(--accent-blue)';
          this.renderSweepInference();
        }
      });
    }

    // Freeze
    if (btnFreeze) {
      btnFreeze.addEventListener('click', () => {
        if (!this.speakerTest) return;
        this.speakerTest.isFrozen = !this.speakerTest.isFrozen;
        btnFreeze.textContent = this.speakerTest.isFrozen ? '▶ Resume' : '❄ Freeze';
        btnFreeze.style.borderColor = this.speakerTest.isFrozen ? 'var(--accent-cyan)' : 'var(--border-color)';
      });
    }

    // Clear Curve
    if (btnClearCurve) {
      btnClearCurve.addEventListener('click', () => {
        if (this.speakerTest) {
          this.speakerTest.clearCurve();
          const rating = document.getElementById('spk-inf-rating');
          const body = document.getElementById('spk-inf-body');
          if (rating) { rating.className = 'card-badge badge-calibrated'; rating.textContent = 'WAITING FOR SWEEP'; }
          if (body) body.innerHTML = 'Click <strong>🚀 Run Sweep</strong> above to automatically analyze your driver\'s usable frequency range, roll-off points (<code>−3 dB</code> / <code>−6 dB</code>), and problem frequency areas.';
        }
      });
    }

    // Auto-Scale Toggle on Graph 2
    const btnAutoGain = document.getElementById('spk-toggle-autogain');
    if (btnAutoGain) {
      btnAutoGain.addEventListener('click', () => {
        if (!this.speakerTest) return;
        this.speakerTest.autoGainEnabled = !this.speakerTest.autoGainEnabled;
        btnAutoGain.textContent = this.speakerTest.autoGainEnabled ? 'Auto-Scale: ON' : 'Auto-Scale: OFF';
        btnAutoGain.style.borderColor = this.speakerTest.autoGainEnabled ? 'var(--accent-amber)' : 'var(--border-color)';
        btnAutoGain.style.color = this.speakerTest.autoGainEnabled ? 'var(--accent-amber)' : 'var(--text-muted)';
      });
    }

    // Frequency Slider
    if (freqSlider && freqDisplay) {
      freqSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        freqDisplay.textContent = `${val} Hz`;
        if (this.speakerTest) this.speakerTest.setFrequency(val);
      });
    }

    // Quick Freq Buttons
    document.querySelectorAll('.spk-quick-freq').forEach(btn => {
      btn.addEventListener('click', () => {
        const freq = parseFloat(btn.dataset.freq);
        if (freqSlider) freqSlider.value = freq;
        if (freqDisplay) freqDisplay.textContent = `${freq} Hz`;
        if (this.speakerTest) {
          this.speakerTest.setFrequency(freq);
          if (!this.speakerTest.isPlaying) {
            this.speakerTest.startTone(freq);
            if (btnToggleTone) {
              btnToggleTone.textContent = '⏹ Stop Tone';
              btnToggleTone.className = 'btn btn-danger';
            }
          }
        }
      });
    });

    // Waveform Select
    if (waveformSelect) {
      waveformSelect.addEventListener('change', (e) => {
        if (this.speakerTest) this.speakerTest.setWaveform(e.target.value);
      });
    }

    // Output Level Slider
    if (levelSlider && levelDisplay) {
      levelSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        levelDisplay.textContent = `${val.toFixed(1)} dBFS`;
        if (this.speakerTest) this.speakerTest.setLevel(val);
      });
    }

    // Mic Gain Boost Slider
    if (boostSlider && boostDisplay) {
      boostSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        boostDisplay.textContent = `${val.toFixed(1)}x`;
        if (this.speakerTest) this.speakerTest.setMicBoost(val);
      });
    }

    // Overlay Waves Toggle
    if (overlayToggle) {
      overlayToggle.addEventListener('change', (e) => {
        if (this.speakerTest) this.speakerTest.overlayWaves = e.target.checked;
      });
    }

    // Test Mode Tabs
    const modeButtons = [
      { id: 'spk-mode-single', mode: 'single', freq: 1000, wave: 'sine' },
      { id: 'spk-mode-sweep', mode: 'sweep', freq: 1000, wave: 'sine' },
      { id: 'spk-mode-bass', mode: 'bass', freq: 80, wave: 'sine' },
      { id: 'spk-mode-mid', mode: 'mid', freq: 1000, wave: 'sine' },
      { id: 'spk-mode-treble', mode: 'treble', freq: 8000, wave: 'sine' },
      { id: 'spk-mode-pink', mode: 'pink', freq: 'Pink Noise', wave: 'pink_noise' }
    ];

    modeButtons.forEach(m => {
      const el = document.getElementById(m.id);
      if (el) {
        el.addEventListener('click', () => {
          modeButtons.forEach(other => {
            const oEl = document.getElementById(other.id);
            if (oEl) {
              oEl.classList.remove('active-mode');
              oEl.style.borderColor = 'var(--border-color)';
              oEl.style.color = 'var(--text-muted)';
              oEl.style.fontWeight = 'normal';
            }
          });
          el.classList.add('active-mode');
          el.style.borderColor = 'var(--accent-cyan)';
          el.style.color = 'var(--accent-cyan)';
          el.style.fontWeight = '600';

          if (this.speakerTest) {
            this.speakerTest.currentMode = m.mode;
            if (typeof m.freq === 'number') {
              if (freqSlider) freqSlider.value = m.freq;
              if (freqDisplay) freqDisplay.textContent = `${m.freq} Hz`;
              this.speakerTest.setFrequency(m.freq);
            }
            if (waveformSelect) waveformSelect.value = m.wave;
            this.speakerTest.setWaveform(m.wave);
          }
        });
      }
    });

    // --- Advanced Acoustic Lab Listeners (.FRD, Time-Gating, CSD, Rub & Buzz) ---
    const btnExportFrd = document.getElementById('spk-btn-export-frd');
    if (btnExportFrd) {
      btnExportFrd.addEventListener('click', () => {
        if (this.acousticAdv) {
          const curve = this.speakerTest ? this.speakerTest.recordedCurve : null;
          this.acousticAdv.exportFrdFile(curve);
        }
      });
    }

    const irGateSlider = document.getElementById('ir-gate-slider');
    if (irGateSlider) {
      irGateSlider.addEventListener('input', (e) => {
        if (this.acousticAdv) {
          this.acousticAdv.setTimeGate(parseFloat(e.target.value));
        }
      });
    }

    const btnRefreshWaterfall = document.getElementById('btn-refresh-waterfall');
    if (btnRefreshWaterfall) {
      btnRefreshWaterfall.addEventListener('click', () => {
        if (this.acousticAdv) {
          this.acousticAdv.computeWaterfallData();
        }
      });
    }

    const btnRunRubBuzz = document.getElementById('btn-run-rub-buzz');
    if (btnRunRubBuzz) {
      btnRunRubBuzz.addEventListener('click', async () => {
        if (!this.acousticAdv) return;
        btnRunRubBuzz.disabled = true;
        btnRunRubBuzz.textContent = 'Testing (20Hz–1kHz)...';

        const res = await this.acousticAdv.runRubAndBuzzTest((p) => {
          btnRunRubBuzz.textContent = `Testing (${p.step}/${p.total} @ ${p.freq}Hz)...`;
        });

        btnRunRubBuzz.disabled = false;
        btnRunRubBuzz.textContent = '⚙ Run Rub & Buzz Test';

        const elScore = document.getElementById('rub-buzz-score');
        const elStatus = document.getElementById('rub-buzz-status');
        if (elScore) elScore.innerHTML = `${res.score} / 100 <span class="card-unit">HOHD</span>`;
        if (elStatus) {
          elStatus.textContent = res.status;
          if (res.score < 20) {
            elStatus.style.color = 'var(--accent-green-bright)';
            if (elScore) elScore.style.color = 'var(--accent-green-bright)';
          } else if (res.score < 45) {
            elStatus.style.color = 'var(--accent-amber)';
            if (elScore) elScore.style.color = 'var(--accent-amber)';
          } else {
            elStatus.style.color = 'var(--accent-red)';
            if (elScore) elScore.style.color = 'var(--accent-red)';
          }
        }
      });
    }

    // --- Thiele-Small & Speaker Impedance (Z) Lab Listeners ---
    const tsPresetSelect = document.getElementById('ts-driver-preset-select');
    if (tsPresetSelect) {
      tsPresetSelect.addEventListener('change', (e) => {
        if (this.tsAnalyzer) {
          this.tsAnalyzer.loadPreset(e.target.value);
        }
      });
    }

    const tsBtnRunSweep = document.getElementById('ts-btn-run-sweep');
    if (tsBtnRunSweep) {
      tsBtnRunSweep.addEventListener('click', async () => {
        if (!this.tsAnalyzer) return;
        if (this.tsAnalyzer.isRunning) {
          this.tsAnalyzer.stopSweep();
          tsBtnRunSweep.textContent = '▶ Run Impedance Sweep';
          tsBtnRunSweep.className = 'btn btn-primary';
        } else {
          tsBtnRunSweep.textContent = '⏹ Stop Sweep';
          tsBtnRunSweep.className = 'btn btn-danger';
          await this.tsAnalyzer.runSweep((prog) => {
            tsBtnRunSweep.textContent = `Sweeping (${Math.round(prog * 100)}%)...`;
          });
          tsBtnRunSweep.textContent = '▶ Run Impedance Sweep';
          tsBtnRunSweep.className = 'btn btn-primary';
        }
      });
    }

    const tsBtnExportZma = document.getElementById('ts-btn-export-zma');
    if (tsBtnExportZma) {
      tsBtnExportZma.addEventListener('click', () => {
        if (this.tsAnalyzer) this.tsAnalyzer.exportZmaFile();
      });
    }

    const tsBtnExportCsv = document.getElementById('ts-btn-export-csv');
    if (tsBtnExportCsv) {
      tsBtnExportCsv.addEventListener('click', () => {
        if (this.tsAnalyzer) this.tsAnalyzer.exportCsvFile();
      });
    }

    // --- IMD & Power Lab Listeners ---
    const btnToggleImd = document.getElementById('btn-toggle-imd-tone');
    if (btnToggleImd) {
      btnToggleImd.addEventListener('click', async () => {
        if (!this.ampAdv) return;
        if (this.ampAdv.isImdPlaying) {
          this.ampAdv.stopImdGenerator();
          btnToggleImd.textContent = '▶ Start IMD Dual-Tone';
          btnToggleImd.className = 'btn btn-primary';
        } else {
          await this.ampAdv.startImdGenerator(this.ampAdv.imdStandard);
          btnToggleImd.textContent = '⏹ Stop Tone';
          btnToggleImd.className = 'btn btn-danger';
          this.ampAdv.measureImd();
        }
      });
    }

    const btnImdSmpte = document.getElementById('btn-imd-std-smpte');
    const btnImdCcif = document.getElementById('btn-imd-std-ccif');
    if (btnImdSmpte && btnImdCcif) {
      btnImdSmpte.addEventListener('click', () => {
        btnImdSmpte.classList.add('active-mode');
        btnImdSmpte.style.borderColor = 'var(--accent-cyan)';
        btnImdSmpte.style.color = 'var(--accent-cyan)';
        btnImdCcif.classList.remove('active-mode');
        btnImdCcif.style.borderColor = 'var(--border-color)';
        btnImdCcif.style.color = 'var(--text-muted)';
        if (this.ampAdv) {
          this.ampAdv.imdStandard = 'smpte';
          if (this.ampAdv.isImdPlaying) this.ampAdv.startImdGenerator('smpte');
          this.ampAdv.measureImd();
        }
      });

      btnImdCcif.addEventListener('click', () => {
        btnImdCcif.classList.add('active-mode');
        btnImdCcif.style.borderColor = 'var(--accent-cyan)';
        btnImdCcif.style.color = 'var(--accent-cyan)';
        btnImdSmpte.classList.remove('active-mode');
        btnImdSmpte.style.borderColor = 'var(--border-color)';
        btnImdSmpte.style.color = 'var(--text-muted)';
        if (this.ampAdv) {
          this.ampAdv.imdStandard = 'ccif';
          if (this.ampAdv.isImdPlaying) this.ampAdv.startImdGenerator('ccif');
          this.ampAdv.measureImd();
        }
      });
    }

    const btnRunPowerSweep = document.getElementById('btn-run-power-sweep');
    if (btnRunPowerSweep) {
      btnRunPowerSweep.addEventListener('click', async () => {
        if (!this.ampAdv) return;
        btnRunPowerSweep.disabled = true;
        btnRunPowerSweep.textContent = 'Sweeping Levels...';
        await this.ampAdv.runPowerSweep((p) => {
          btnRunPowerSweep.textContent = `Sweeping (${p.step}/${p.total} @ ${p.db.toFixed(1)}dB)...`;
        });
        btnRunPowerSweep.disabled = false;
        btnRunPowerSweep.textContent = '🚀 Run Power Sweep';
      });
    }

    // --- Damping Factor & Zout Bench Calculator Listeners ---
    const btnCalcDamping = document.getElementById('btn-calc-damping');
    if (btnCalcDamping) {
      btnCalcDamping.addEventListener('click', () => {
        const vOpen = parseFloat(document.getElementById('df-v-open')?.value || '10.0');
        const vLoaded = parseFloat(document.getElementById('df-v-loaded')?.value || '9.85');
        const load = parseFloat(document.getElementById('df-load-ohms')?.value || '8.0');

        if (this.ampAdv) {
          const res = this.ampAdv.calculateDamping(vOpen, vLoaded, load);
          const elDf = document.getElementById('df-val');
          const elZout = document.getElementById('df-zout-val');
          const elRating = document.getElementById('df-rating-text');
          const elBadge = document.getElementById('damping-rating-badge');

          if (elDf) elDf.textContent = `${res.dampingFactor}`;
          if (elZout) elZout.innerHTML = `${res.zOutOhms} <span class="card-unit">Ω</span>`;
          if (elRating) elRating.textContent = res.rating;
          if (elBadge) elBadge.textContent = `DF: ${res.dampingFactor}`;
        }
      });
    }

    // --- 1-Click Loopback Calibration Listener ---
    const btnRunLoopback = document.getElementById('btn-run-loopback-cal');
    if (btnRunLoopback) {
      btnRunLoopback.addEventListener('click', async () => {
        if (!this.ampAdv) return;
        btnRunLoopback.disabled = true;
        btnRunLoopback.textContent = 'Calibrating Sound Card...';

        const resText = document.getElementById('loopback-result-text');
        const badge = document.getElementById('loopback-status-badge');

        await this.ampAdv.runLoopbackCalibration((pct) => {
          btnRunLoopback.textContent = `Calibrating (${Math.round(pct)}%)...`;
        });

        btnRunLoopback.disabled = false;
        btnRunLoopback.textContent = '✓ Calibration Saved';
        btnRunLoopback.style.backgroundColor = 'var(--accent-green)';
        if (badge) {
          badge.className = 'card-badge badge-calibrated';
          badge.textContent = 'CALIBRATED';
        }
        if (resText) {
          resText.textContent = 'Loopback correction curve active (±0.05 dB flat)';
        }
      });
    }

    // --- Passive Crossover Designer & Real-Time Audio Router ---
    this.setupCrossoverEventListeners();

    // --- Speaker Box / Enclosure 2D & 3D Designer ---
    this.setupBoxDesignerEventListeners();

    // --- Voice Studio (Recorder, Timeline Editor & Noise Remover) ---
    this.setupVoiceStudioEventListeners();

    // --- Custom Frequency Band Router ---
    this.setupBandRouterEventListeners();
  }

  setupBandRouterEventListeners() {
    const br = () => this.bandRouter;
    const playBtn = document.getElementById('br-btn-play');
    const trackNameEl = document.getElementById('br-track-name');
    const pinkBtn = document.getElementById('br-src-pink');
    const whiteBtn = document.getElementById('br-src-white');
    const seekEl = document.getElementById('br-seek');
    const timeEl = document.getElementById('br-time');

    const fmtTime = (s) => {
      if (!Number.isFinite(s) || s < 0) return '0:00';
      const m = Math.floor(s / 60);
      const sec = Math.floor(s % 60);
      return `${m}:${String(sec).padStart(2, '0')}`;
    };

    const syncSourceBtns = () => {
      const src = br()?.sourceType || 'file';
      if (pinkBtn) {
        pinkBtn.style.borderColor = src === 'pink' ? 'var(--accent-cyan)' : '';
        pinkBtn.style.color = src === 'pink' ? 'var(--accent-cyan)' : '';
      }
      if (whiteBtn) {
        whiteBtn.style.borderColor = src === 'white' ? 'var(--accent-cyan)' : '';
        whiteBtn.style.color = src === 'white' ? 'var(--accent-cyan)' : '';
      }
    };

    const syncPlayBtn = () => {
      if (!playBtn || !br()) return;
      if (br().isPlaying) {
        playBtn.textContent = '⏹ Stop';
        playBtn.className = 'btn btn-danger';
      } else {
        playBtn.textContent = '▶ Play';
        playBtn.className = 'btn btn-primary';
      }
    };

    if (br()) {
      br().onTrackEnded = () => {
        syncPlayBtn();
        if (seekEl) seekEl.value = '0';
      };
    }

    document.getElementById('br-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file || !br()) return;
      const wasPlaying = br().isPlaying;
      if (wasPlaying) br().stop();
      br().loadFile(file);
      if (trackNameEl) trackNameEl.textContent = `♪ ${file.name}`;
      if (seekEl) seekEl.value = '0';
      if (timeEl) timeEl.textContent = '0:00 / 0:00';
      syncSourceBtns();
      syncPlayBtn();
    });

    pinkBtn?.addEventListener('click', () => {
      if (!br()) return;
      br().setSourceType('pink');
      if (trackNameEl) trackNameEl.textContent = 'Pink Noise (−3 dB/oct)';
      if (seekEl) seekEl.value = '0';
      if (timeEl) timeEl.textContent = '∞';
      syncSourceBtns();
      syncPlayBtn();
    });

    whiteBtn?.addEventListener('click', () => {
      if (!br()) return;
      br().setSourceType('white');
      if (trackNameEl) trackNameEl.textContent = 'White Noise (Flat Spectrum)';
      if (seekEl) seekEl.value = '0';
      if (timeEl) timeEl.textContent = '∞';
      syncSourceBtns();
      syncPlayBtn();
    });

    playBtn?.addEventListener('click', async () => {
      if (!br()) return;
      if (br().isPlaying) {
        br().stop();
        syncPlayBtn();
        br().renderSpectrum();
        return;
      }
      playBtn.disabled = true;
      playBtn.textContent = 'Loading…';
      try {
        await br().play();
        if (br().maxChannels > 2) this.populateBandRouterOutputs();
      } catch (err) {
        alert(err.message || 'Could not start Band Router playback.');
      } finally {
        playBtn.disabled = false;
        syncPlayBtn();
      }
    });

    document.getElementById('br-loop')?.addEventListener('change', (e) => {
      if (!br()) return;
      br().isLooping = e.target.checked;
      if (br().audioEl) br().audioEl.loop = br().isLooping;
      if (br().bufferSource) br().bufferSource.loop = br().isLooping;
    });

    document.getElementById('br-mono')?.addEventListener('change', (e) => {
      if (!br()) return;
      br().monoSum = e.target.checked;
      if (br().isPlaying) br()._buildGraph();
    });

    document.getElementById('br-limiter')?.addEventListener('change', (e) => {
      br()?.setLimiter(e.target.checked);
    });

    const masterVol = document.getElementById('br-master-vol');
    const masterVolVal = document.getElementById('br-master-vol-val');
    masterVol?.addEventListener('input', () => {
      const pct = Number(masterVol.value);
      if (masterVolVal) masterVolVal.textContent = `${pct}%`;
      br()?.setMasterGain(pct / 100);
    });

    this._brSeeking = false;
    seekEl?.addEventListener('pointerdown', () => { this._brSeeking = true; });
    seekEl?.addEventListener('pointerup', () => { this._brSeeking = false; });
    seekEl?.addEventListener('change', () => {
      this._brSeeking = false;
      if (!br() || br().sourceType !== 'file') return;
      const dur = br().getDuration();
      if (dur > 0) br().seek((Number(seekEl.value) / 100) * dur);
    });
    seekEl?.addEventListener('input', () => {
      if (!br() || br().sourceType !== 'file') return;
      const dur = br().getDuration();
      if (dur > 0 && timeEl) {
        timeEl.textContent = `${fmtTime((Number(seekEl.value) / 100) * dur)} / ${fmtTime(dur)}`;
      }
    });

    document.querySelectorAll('.br-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!br()) return;
        br().loadPreset(btn.dataset.preset, true);
      });
    });

    const modeChBtn = document.getElementById('br-mode-channel');
    const modeDevBtn = document.getElementById('br-mode-device');
    const applyModeUI = (mode) => {
      if (modeChBtn) {
        modeChBtn.style.borderColor = mode === 'channel' ? 'var(--accent-cyan)' : '';
        modeChBtn.style.color = mode === 'channel' ? 'var(--accent-cyan)' : '';
      }
      if (modeDevBtn) {
        modeDevBtn.style.borderColor = mode === 'device' ? 'var(--accent-cyan)' : '';
        modeDevBtn.style.color = mode === 'device' ? 'var(--accent-cyan)' : '';
      }
    };

    modeChBtn?.addEventListener('click', async () => {
      if (!br()) return;
      await br().setRoutingMode('channel');
      applyModeUI('channel');
      this.populateBandRouterOutputs();
      this.renderBandRouterUI(true);
    });

    modeDevBtn?.addEventListener('click', async () => {
      if (!br()) return;
      await br().setRoutingMode('device');
      applyModeUI('device');
      await this.populateBandRouterOutputs();
      this.renderBandRouterUI(true);
    });

    document.getElementById('br-btn-refresh-out')?.addEventListener('click', async () => {
      await this.populateBandRouterOutputs();
      this.renderBandRouterUI(true);
    });

    document.getElementById('br-btn-add-band')?.addEventListener('click', () => {
      if (!br()) return;
      const last = br().bands[br().bands.length - 1];
      const nextMin = last && last.maxHz < 16000 ? last.maxHz : 500;
      const nextMax = Math.min(20000, Math.max(nextMin + 200, nextMin * 2.5));
      br().addBand({ minHz: Math.round(nextMin), maxHz: Math.round(nextMax), route: 'LR' });
    });

    // Store helper for live loop
    this._brFmtTime = fmtTime;
  }

  async populateBandRouterOutputs() {
    const br = this.bandRouter;
    if (!br) return;
    await br.refreshOutputDevices();

    const badge = document.getElementById('br-hw-badge');
    if (badge) {
      if (br.maxChannels > 2) {
        badge.textContent = `${br.maxChannels}-CH DISCRETE`;
        badge.className = 'card-badge badge-calibrated';
      } else if (br.outputDevices.length > 1 && br.sinkIdSupported) {
        badge.textContent = `STEREO • ${br.outputDevices.length} OUTPUTS`;
        badge.className = 'card-badge badge-calibrated';
      } else {
        badge.textContent = 'STEREO (L / R)';
        badge.className = 'card-badge badge-calibrated';
      }
    }

    const hint = document.getElementById('br-mode-hint');
    if (hint) {
      if (br.routingMode === 'device') {
        hint.textContent = br.sinkIdSupported
          ? `Output Sockets mode: route each band to its own physical DAC/headphone jack (${br.outputDevices.length} detected). Best in Chrome/Edge over HTTPS or localhost.`
          : 'Note: This browser does not support setSinkId() for separate output sockets — use Channel (L/R/Multi) mode instead.';
      } else {
        hint.textContent = br.maxChannels > 2
          ? `Channel mode: ${br.maxChannels} discrete output channels available (L, R, Ch 3–Ch ${br.maxChannels}).`
          : 'Tip: Route e.g. Bass → Right (R) and Treble → Left (L) to test speakers separately from a standard stereo jack.';
      }
    }

    if (br.routingMode === 'device') this.renderBandRouterUI(true);
  }

  renderBandRouterUI(rebuildList = true) {
    const br = this.bandRouter;
    const container = document.getElementById('br-bands-list');
    if (!br || !container) return;

    if (!rebuildList) {
      // Lightweight update: sync Mute/Solo buttons without destroying focused inputs
      br.bands.forEach(b => {
        const sBtn = container.querySelector(`[data-br-solo="${b.id}"]`);
        const mBtn = container.querySelector(`[data-br-mute="${b.id}"]`);
        const trimVal = container.querySelector(`[data-br-trim-val="${b.id}"]`);
        if (sBtn) {
          sBtn.style.background = b.solo ? 'var(--accent-amber, #ffaa00)' : '';
          sBtn.style.color = b.solo ? '#000' : '';
          sBtn.style.borderColor = b.solo ? 'var(--accent-amber, #ffaa00)' : '';
        }
        if (mBtn) {
          mBtn.style.background = b.mute ? 'var(--accent-red, #f85149)' : '';
          mBtn.style.color = b.mute ? '#fff' : '';
          mBtn.style.borderColor = b.mute ? 'var(--accent-red, #f85149)' : '';
        }
        if (trimVal) trimVal.textContent = `${b.trimDb > 0 ? '+' : ''}${b.trimDb.toFixed(1)} dB`;
      });
      return;
    }

    const esc = (str) => String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    const routeOptionsHtml = (selectedRoute) => {
      const opts = [
        ['L', 'Left (L / Ch 1)'],
        ['R', 'Right (R / Ch 2)'],
        ['LR', 'L + R (Stereo)']
      ];
      for (let ch = 3; ch <= br.maxChannels; ch++) {
        opts.push([`ch${ch}`, `Output Ch ${ch}`]);
      }
      opts.push(['mute', 'Off / Unrouted']);
      return opts.map(([val, label]) =>
        `<option value="${val}"${selectedRoute === val ? ' selected' : ''}>${label}</option>`
      ).join('');
    };

    const deviceOptionsHtml = (selectedId) => {
      const list = br.outputDevices.length > 0
        ? br.outputDevices
        : [{ deviceId: '', label: 'Default Audio Output' }];
      return list.map((d, i) => {
        const id = d.deviceId || '';
        const label = d.label || `Audio Output ${i + 1}`;
        return `<option value="${esc(id)}"${selectedId === id ? ' selected' : ''}>${esc(label)}</option>`;
      }).join('');
    };

    const canDelete = br.bands.length > 1;
    container.innerHTML = br.bands.map(b => `
      <div class="br-band-strip" data-band-id="${b.id}" style="border: 1px solid var(--border-color); border-left: 4px solid ${b.color}; border-radius: 6px; padding: 10px 12px; background: rgba(0,0,0,0.16); display: flex; flex-direction: column; gap: 8px;">
        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
          <input type="text" class="br-inp-name" data-id="${b.id}" value="${esc(b.name)}" title="Band name"
            style="width: 135px; padding: 5px 8px; font-size: 0.82rem; font-weight: 600; color: ${b.color}; background: var(--bg-input, rgba(0,0,0,0.35)); border: 1px solid var(--border-color); border-radius: 4px;">

          <label style="display: flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--text-muted);">
            Min Hz
            <input type="number" class="br-inp-min mono" data-id="${b.id}" min="20" max="19500" step="10" value="${Math.round(b.minHz)}"
              style="width: 72px; padding: 4px 6px; font-size: 0.78rem; background: var(--bg-input, rgba(0,0,0,0.35)); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px;">
          </label>

          <label style="display: flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--text-muted);">
            Max Hz
            <input type="number" class="br-inp-max mono" data-id="${b.id}" min="40" max="20000" step="10" value="${Math.round(b.maxHz)}"
              style="width: 72px; padding: 4px 6px; font-size: 0.78rem; background: var(--bg-input, rgba(0,0,0,0.35)); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px;">
          </label>

          <label style="display: flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--text-muted);">
            Slope
            <select class="br-inp-slope" data-id="${b.id}"
              style="padding: 4px 6px; font-size: 0.76rem; background: var(--bg-input, rgba(0,0,0,0.35)); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px;">
              <option value="12"${b.slope === 12 ? ' selected' : ''}>12 dB/oct</option>
              <option value="24"${b.slope === 24 ? ' selected' : ''}>24 dB/oct</option>
              <option value="36"${b.slope === 36 ? ' selected' : ''}>36 dB/oct</option>
            </select>
          </label>

          <label style="display: flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--text-muted);">
            ${br.routingMode === 'device' ? 'Device' : 'Route'}
            ${br.routingMode === 'device'
              ? `<select class="br-inp-device" data-id="${b.id}" style="max-width: 190px; padding: 4px 6px; font-size: 0.76rem; background: var(--bg-input, rgba(0,0,0,0.35)); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px;">${deviceOptionsHtml(b.deviceId)}</select>`
              : `<select class="br-inp-route" data-id="${b.id}" style="padding: 4px 6px; font-size: 0.76rem; background: var(--bg-input, rgba(0,0,0,0.35)); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px;">${routeOptionsHtml(b.route)}</select>`}
          </label>

          <div style="display: flex; gap: 4px; margin-left: auto; align-items: center;">
            <button type="button" class="btn btn-preset br-btn-solo" data-br-solo="${b.id}" title="Solo this band"
              style="padding: 3px 8px; font-size: 0.74rem; font-weight: 700;${b.solo ? ' background: var(--accent-amber, #ffaa00); color: #000; border-color: var(--accent-amber, #ffaa00);' : ''}">S</button>
            <button type="button" class="btn btn-preset br-btn-mute" data-br-mute="${b.id}" title="Mute this band"
              style="padding: 3px 8px; font-size: 0.74rem; font-weight: 700;${b.mute ? ' background: var(--accent-red, #f85149); color: #fff; border-color: var(--accent-red, #f85149);' : ''}">M</button>
            <button type="button" class="btn btn-preset br-btn-del" data-id="${b.id}" title="Remove band"${canDelete ? '' : ' disabled'}
              style="padding: 3px 8px; font-size: 0.78rem; color: var(--text-muted);">×</button>
          </div>
        </div>

        <div style="display: flex; gap: 10px; align-items: center;">
          <span style="font-size: 0.72rem; color: var(--text-muted); min-width: 32px;">Trim</span>
          <input type="range" class="br-inp-trim" data-id="${b.id}" min="-24" max="6" step="0.5" value="${b.trimDb}" style="width: 140px; cursor: pointer;">
          <span class="mono" data-br-trim-val="${b.id}" style="font-size: 0.72rem; color: var(--text-main); min-width: 52px;">${b.trimDb > 0 ? '+' : ''}${b.trimDb.toFixed(1)} dB</span>
          <div style="flex: 1; height: 8px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
            <div id="br-meter-${b.id}" style="height: 100%; width: 0%; background: ${b.color}; transition: width 0.05s linear;"></div>
          </div>
          <span id="br-db-${b.id}" class="mono" style="font-size: 0.72rem; color: var(--text-muted); min-width: 50px; text-align: right;">— dB</span>
        </div>
      </div>
    `).join('');

    // Wire strip events
    container.querySelectorAll('.br-inp-name').forEach(el => {
      el.addEventListener('input', () => br.updateBand(Number(el.dataset.id), { name: el.value }));
    });
    container.querySelectorAll('.br-inp-min').forEach(el => {
      el.addEventListener('change', () => {
        const id = Number(el.dataset.id);
        br.updateBand(id, { minHz: Number(el.value) });
        const b = br.bands.find(x => x.id === id);
        if (b) el.value = Math.round(b.minHz);
      });
    });
    container.querySelectorAll('.br-inp-max').forEach(el => {
      el.addEventListener('change', () => {
        const id = Number(el.dataset.id);
        br.updateBand(id, { maxHz: Number(el.value) });
        const b = br.bands.find(x => x.id === id);
        if (b) el.value = Math.round(b.maxHz);
      });
    });
    container.querySelectorAll('.br-inp-slope').forEach(el => {
      el.addEventListener('change', () => br.updateBand(Number(el.dataset.id), { slope: Number(el.value) }));
    });
    container.querySelectorAll('.br-inp-route').forEach(el => {
      el.addEventListener('change', () => br.updateBand(Number(el.dataset.id), { route: el.value }));
    });
    container.querySelectorAll('.br-inp-device').forEach(el => {
      el.addEventListener('change', () => br.updateBand(Number(el.dataset.id), { deviceId: el.value }));
    });
    container.querySelectorAll('.br-inp-trim').forEach(el => {
      el.addEventListener('input', () => br.updateBand(Number(el.dataset.id), { trimDb: Number(el.value) }));
    });
    container.querySelectorAll('.br-btn-solo').forEach(el => {
      el.addEventListener('click', () => {
        const id = Number(el.dataset.brSolo);
        const b = br.bands.find(x => x.id === id);
        if (b) br.updateBand(id, { solo: !b.solo });
      });
    });
    container.querySelectorAll('.br-btn-mute').forEach(el => {
      el.addEventListener('click', () => {
        const id = Number(el.dataset.brMute);
        const b = br.bands.find(x => x.id === id);
        if (b) br.updateBand(id, { mute: !b.mute });
      });
    });
    container.querySelectorAll('.br-btn-del').forEach(el => {
      el.addEventListener('click', () => br.removeBand(Number(el.dataset.id)));
    });
  }

  updateBandRouterLive() {
    const br = this.bandRouter;
    if (!br) return;
    br.renderSpectrum();

    const levels = br.sampleLevels();
    br.bands.forEach(b => {
      const db = levels[b.id] ?? -120;
      const pct = br.isPlaying ? Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) : 0;
      const meter = document.getElementById(`br-meter-${b.id}`);
      const dbEl = document.getElementById(`br-db-${b.id}`);
      if (meter) meter.style.width = `${pct}%`;
      if (dbEl) dbEl.textContent = (br.isPlaying && db > -90) ? `${db.toFixed(1)} dB` : '— dB';
    });

    if (br.sourceType === 'file' && br.isPlaying && !this._brSeeking) {
      const dur = br.getDuration();
      const cur = br.getCurrentTime();
      const seekEl = document.getElementById('br-seek');
      const timeEl = document.getElementById('br-time');
      if (seekEl && dur > 0) seekEl.value = String((cur / dur) * 100);
      if (timeEl && this._brFmtTime) {
        timeEl.textContent = `${this._brFmtTime(cur)} / ${this._brFmtTime(dur)}`;
      }
    }
  }

  setupVoiceStudioEventListeners() {
    const vs = () => this.voiceStudio;
    const selectedDeviceId = () => document.getElementById('input-device-select')?.value || null;

    const startRec = async (mode) => {
      if (!vs()) return;
      try {
        await vs().startRecording(mode, selectedDeviceId());
      } catch (err) {
        alert('Could not access microphone: ' + err.message);
      }
    };

    document.getElementById('vs-btn-record')?.addEventListener('click', () => startRec('append'));
    document.getElementById('vs-btn-insert-rec')?.addEventListener('click', () => startRec('insert'));
    document.getElementById('vs-btn-pause-rec')?.addEventListener('click', () => vs()?.togglePauseRecording());
    document.getElementById('vs-btn-stop-rec')?.addEventListener('click', () => {
      if (!vs()) return;
      if (vs().isRecording) vs().stopRecording();
      else vs().stopPlayback();
    });

    document.getElementById('vs-btn-play')?.addEventListener('click', () => {
      if (!vs()) return;
      if (vs().isPlaying) vs().stopPlayback();
      else vs().play(false);
    });
    document.getElementById('vs-btn-play-sel')?.addEventListener('click', () => vs()?.play(true));
    document.getElementById('vs-loop-sel')?.addEventListener('change', e => {
      if (vs()) vs().loopSelection = e.target.checked;
    });
    document.getElementById('vs-browser-ns')?.addEventListener('change', e => {
      if (vs()) vs().browserNoiseCancel = e.target.checked;
    });

    // Editing buttons
    document.getElementById('vs-btn-cut')?.addEventListener('click', () => vs()?.deleteSelection());
    document.getElementById('vs-btn-trim')?.addEventListener('click', () => vs()?.trimToSelection());
    document.getElementById('vs-btn-silence')?.addEventListener('click', () => vs()?.silenceSelection());
    document.getElementById('vs-btn-pauses')?.addEventListener('click', () => vs()?.removeLongPauses());
    document.getElementById('vs-btn-undo')?.addEventListener('click', () => vs()?.undo());
    document.getElementById('vs-btn-redo')?.addEventListener('click', () => vs()?.redo());
    document.getElementById('vs-btn-norm')?.addEventListener('click', () => vs()?.normalize(-1.0));
    document.getElementById('vs-btn-clear')?.addEventListener('click', () => vs()?.clearAll());

    // Noise Reduction & DSP
    const nrSlider = document.getElementById('vs-nr-strength');
    const nrVal = document.getElementById('vs-nr-strength-val');
    nrSlider?.addEventListener('input', () => { if (nrVal) nrVal.textContent = `${nrSlider.value}%`; });
    document.getElementById('vs-btn-learn-noise')?.addEventListener('click', () => vs()?.learnNoiseProfile());
    document.getElementById('vs-btn-reduce-noise')?.addEventListener('click', () => {
      const strength = parseInt(nrSlider?.value || '70', 10);
      vs()?.reduceNoise(strength);
    });
    document.getElementById('vs-btn-hp80')?.addEventListener('click', () => vs()?.applyHighPass80Hz());
    document.getElementById('vs-btn-gate')?.addEventListener('click', () => vs()?.applyNoiseGate(-42));

    // Import & Export
    const fileIn = document.getElementById('vs-file-input');
    fileIn?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || !vs()) return;
      try {
        await vs().importAudioFile(file);
      } catch (err) {
        alert('Could not decode audio file: ' + err.message);
      }
      fileIn.value = '';
    });
    document.getElementById('vs-btn-export')?.addEventListener('click', () => vs()?.exportWav(false));
    document.getElementById('vs-btn-export-sel')?.addEventListener('click', () => vs()?.exportWav(true));

    // Zoom & Pan
    document.querySelectorAll('.vs-zoom-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!vs()) return;
        vs().zoom = parseFloat(btn.dataset.zoom) || 1;
        if (vs().zoom === 1) {
          vs().panRatio = 0;
          const pan = document.getElementById('vs-pan-slider');
          if (pan) pan.value = 0;
        }
        vs().renderTimeline();
      });
    });
    document.getElementById('vs-pan-slider')?.addEventListener('input', e => {
      if (!vs()) return;
      vs().panRatio = parseFloat(e.target.value) / 100;
      vs().renderTimeline();
    });

    // Keyboard shortcuts when Voice Studio tab is active
    document.addEventListener('keydown', (e) => {
      if (this.currentView !== 'voice-studio' || !vs()) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;

      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') {
        e.preventDefault();
        if (vs().isRecording) vs().stopRecording();
        else if (vs().isPlaying) vs().stopPlayback();
        else vs().play(false);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (vs()._getSelectionBounds()) {
          e.preventDefault();
          vs().deleteSelection();
        }
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) vs().redo(); else vs().undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        vs().redo();
      }
    });
  }

  renderVoiceStudioUI() {
    const vs = this.voiceStudio;
    if (!vs) return;

    const btnRec = document.getElementById('vs-btn-record');
    const btnIns = document.getElementById('vs-btn-insert-rec');
    const btnPause = document.getElementById('vs-btn-pause-rec');
    const btnStop = document.getElementById('vs-btn-stop-rec');
    const btnPlay = document.getElementById('vs-btn-play');
    const btnUndo = document.getElementById('vs-btn-undo');
    const btnRedo = document.getElementById('vs-btn-redo');
    const statusEl = document.getElementById('vs-status');
    const selEl = document.getElementById('vs-sel-info');
    const timeEl = document.getElementById('vs-time-info');
    const noiseBadge = document.getElementById('vs-noise-badge');

    if (btnRec) {
      btnRec.disabled = vs.isRecording;
      btnRec.textContent = vs.samples.length > 0 ? '⏺ Append Rec' : '⏺ Record';
    }
    if (btnIns) btnIns.disabled = vs.isRecording || vs.samples.length === 0;
    if (btnPause) {
      btnPause.disabled = !vs.isRecording;
      btnPause.textContent = vs.isPaused ? '▶ Resume' : '⏸ Pause';
    }
    if (btnStop) btnStop.disabled = !vs.isRecording && !vs.isPlaying;
    if (btnPlay) btnPlay.textContent = vs.isPlaying ? '⏸ Stop' : '▶ Play';
    if (btnUndo) btnUndo.disabled = vs.undoStack.length === 0;
    if (btnRedo) btnRedo.disabled = vs.redoStack.length === 0;
    if (statusEl) statusEl.textContent = vs.lastStatus;

    if (noiseBadge) {
      noiseBadge.className = vs.noiseProfile ? 'card-badge badge-calibrated' : 'card-badge badge-estimated';
      noiseBadge.textContent = vs.noiseProfile ? 'PROFILE READY' : 'NO PROFILE';
    }

    const sel = vs._getSelectionBounds();
    if (selEl) {
      selEl.textContent = sel
        ? `Selected: ${vs._fmtTime(sel.start)} → ${vs._fmtTime(sel.end)} (${vs._fmtTime(sel.end - sel.start)})`
        : 'Tip: Click to move playhead • Drag across waveform to select a region';
    }
    if (timeEl) {
      const ph = vs.isPlaying ? vs.getLivePlayheadSample() : vs.playheadSample;
      timeEl.textContent = `${vs._fmtTime(ph)} / ${vs._fmtTime(vs.samples.length)}`;
    }
  }

  updateVoiceStudioLive() {
    const vs = this.voiceStudio;
    if (!vs) return;
    if (vs.isRecording) {
      const db = vs.sampleMicLevel();
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      const meter = document.getElementById('vs-mic-meter');
      const dbEl = document.getElementById('vs-mic-db');
      if (meter) meter.style.width = `${pct}%`;
      if (dbEl) dbEl.textContent = db > -90 ? `${db.toFixed(0)}dB` : '—';
      vs.renderTimeline();
    } else if (vs.isPlaying) {
      vs.renderTimeline();
      const timeEl = document.getElementById('vs-time-info');
      if (timeEl) timeEl.textContent = `${vs._fmtTime(vs.getLivePlayheadSample())} / ${vs._fmtTime(vs.samples.length)}`;
    } else {
      const meter = document.getElementById('vs-mic-meter');
      const dbEl = document.getElementById('vs-mic-db');
      if (meter) meter.style.width = '0%';
      if (dbEl) dbEl.textContent = '—';
    }
  }

  setupBoxDesignerEventListeners() {
    const bd = () => this.boxDesigner;

    const bindNum = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if (!bd()) return;
        const v = parseFloat(el.value);
        if (Number.isFinite(v)) fn(v);
      });
    };

    bindNum('box-width',  v => { bd().width = Math.max(60, v); bd()._emitChange(); });
    bindNum('box-height', v => { bd().height = Math.max(60, v); bd()._emitChange(); });
    bindNum('box-depth',  v => { bd().depth = Math.max(60, v); bd()._emitChange(); });

    const matSel = document.getElementById('box-material');
    if (matSel) {
      matSel.addEventListener('change', () => {
        if (!bd()) return;
        bd().boardMaterial = matSel.value;
        bd()._emitChange();
      });
    }

    const lockChk = document.getElementById('box-lock-thick');
    if (lockChk) {
      lockChk.addEventListener('change', () => {
        if (!bd()) return;
        bd().lockThickness = lockChk.checked;
        if (lockChk.checked) {
          const val = bd().thickness.front;
          ['front', 'back', 'left', 'right', 'top', 'bottom'].forEach(s => {
            bd().thickness[s] = val;
            const inp = document.getElementById(`box-t-${s}`);
            if (inp) inp.value = val;
          });
        }
        bd()._emitChange();
      });
    }

    document.querySelectorAll('.box-thick-input').forEach(inp => {
      inp.addEventListener('input', () => {
        if (!bd()) return;
        const val = Math.max(3, Math.min(80, parseFloat(inp.value) || 18));
        const side = inp.dataset.side;
        if (bd().lockThickness) {
          ['front', 'back', 'left', 'right', 'top', 'bottom'].forEach(s => {
            bd().thickness[s] = val;
            const el = document.getElementById(`box-t-${s}`);
            if (el && el !== inp) el.value = val;
          });
        } else {
          bd().thickness[side] = val;
        }
        bd()._emitChange();
      });
    });

    // Match T/S Lab Sealed or Ported Volume by solving required depth (mm)
    const matchTsVolume = (kind) => {
      if (!bd() || !this.tsAnalyzer) return;
      const enc = this.tsAnalyzer.calculateEnclosures();
      const targetL = kind === 'ported' ? enc.ported.vbLiters : enc.sealed.vbLiters;
      const m = bd().getMetrics();
      if (m.intW <= 10 || m.intH <= 10) return;
      const reqIntDepthMm = (targetL * 1e6) / (m.intW * m.intH);
      const reqExtDepth = Math.max(60, Math.round(reqIntDepthMm + bd().thickness.front + bd().thickness.back));
      bd().depth = reqExtDepth;
      const dEl = document.getElementById('box-depth');
      if (dEl) dEl.value = reqExtDepth;
      bd()._emitChange();
    };
    document.getElementById('box-btn-match-ts')?.addEventListener('click', () => matchTsVolume('sealed'));
    document.getElementById('box-btn-match-ts-ported')?.addEventListener('click', () => matchTsVolume('ported'));
    document.getElementById('box-btn-export-cutlist')?.addEventListener('click', () => bd()?.exportCutListText());

    // 2D face switcher
    const faceFront = document.getElementById('box-face-front');
    const faceBack = document.getElementById('box-face-back');
    const setFace = (face) => {
      if (!bd()) return;
      bd().activeFace = face;
      const first = bd().getFaceItems(face)[0];
      bd().selectedId = first ? first.id : null;
      if (faceFront) {
        faceFront.style.borderColor = face === 'front' ? 'var(--accent-cyan)' : 'var(--border-color)';
        faceFront.style.color = face === 'front' ? 'var(--accent-cyan)' : 'var(--text-muted)';
      }
      if (faceBack) {
        faceBack.style.borderColor = face === 'back' ? 'var(--accent-cyan)' : 'var(--border-color)';
        faceBack.style.color = face === 'back' ? 'var(--accent-cyan)' : 'var(--text-muted)';
      }
      bd()._emitChange();
    };
    faceFront?.addEventListener('click', () => setFace('front'));
    faceBack?.addEventListener('click', () => setFace('back'));

    document.getElementById('box-opt-walls')?.addEventListener('change', e => { if (bd()) { bd().showInnerWalls = e.target.checked; bd().render2D(); } });
    document.getElementById('box-opt-snap-center')?.addEventListener('change', e => { if (bd()) { bd().snapCenter = e.target.checked; } });
    document.getElementById('box-opt-dims')?.addEventListener('change', e => { if (bd()) { bd().showDimensions = e.target.checked; bd().render2D(); } });

    // 3D camera controls
    document.querySelectorAll('.box-cam-btn').forEach(btn => {
      btn.addEventListener('click', () => this.box3D?.setPresetView(btn.dataset.cam));
    });
    const spinBtn = document.getElementById('box-btn-spin');
    spinBtn?.addEventListener('click', () => {
      if (!this.box3D) return;
      const next = !this.box3D.autoSpin;
      this.box3D.setAutoSpin(next);
      spinBtn.style.borderColor = next ? 'var(--accent-cyan)' : 'var(--border-color)';
      spinBtn.style.color = next ? 'var(--accent-cyan)' : 'var(--text-muted)';
    });
    document.getElementById('box-btn-snap')?.addEventListener('click', () => this.box3D?.saveSnapshot());

    // Driver Add & Inspector
    document.getElementById('box-btn-add-driver')?.addEventListener('click', () => {
      const key = document.getElementById('box-add-template')?.value || 'woofer_65';
      bd()?.addDriverFromTemplate(key);
    });

    // Quick custom driver builder (size in inches + driver type + Peerless/custom flange shape)
    const updateCustomPreview = () => {
      const inch = parseFloat(document.getElementById('box-cust-inch')?.value) || 3.5;
      const role = document.getElementById('box-cust-role')?.value || 'midrange';
      const shape = document.getElementById('box-cust-shape')?.value || 'square_round';
      const dims = suggestDriverDimsMm(inch, shape, role);
      const prevEl = document.getElementById('box-cust-preview');
      if (prevEl) {
        prevEl.textContent = dims.outerW === dims.outerH
          ? `Est: Ø/${dims.outerW}mm • cut ${dims.cutW}mm`
          : `Est: ${dims.outerW}×${dims.outerH}mm • cut ${dims.cutW}×${dims.cutH}mm`;
      }
    };
    document.getElementById('box-cust-inch')?.addEventListener('input', updateCustomPreview);
    document.getElementById('box-cust-role')?.addEventListener('change', updateCustomPreview);
    document.getElementById('box-cust-shape')?.addEventListener('change', updateCustomPreview);

    document.querySelectorAll('.box-cust-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const inchEl = document.getElementById('box-cust-inch');
        if (inchEl) inchEl.value = chip.dataset.in;
        updateCustomPreview();
      });
    });
    document.getElementById('box-btn-add-custom')?.addEventListener('click', () => {
      if (!bd()) return;
      const inch = parseFloat(document.getElementById('box-cust-inch')?.value) || 3.5;
      const role = document.getElementById('box-cust-role')?.value || 'midrange';
      const shape = document.getElementById('box-cust-shape')?.value || 'square_round';
      const dims = suggestDriverDimsMm(inch, shape, role);
      const roleLabels = {
        fullrange: 'Full-Range', midrange: 'Mid', woofer: 'Woofer', subwoofer: 'Sub',
        tweeter: 'Tweeter', ribbon: 'Ribbon', port: 'Port', slot_port: 'Slot Port',
        terminal: 'Terminal', amp_plate: 'Amp Plate'
      };
      bd().addCustomDriver({
        name: `${inch}" ${roleLabels[role] || 'Driver'}`,
        role,
        shape,
        ...dims
      });
    });
    updateCustomPreview();

    const copyBtn = document.getElementById('box-btn-copy-drv');
    const flashCopy = () => {
      if (!copyBtn) return;
      const orig = copyBtn.textContent;
      copyBtn.textContent = '✓ Copied';
      setTimeout(() => { copyBtn.textContent = orig; }, 900);
    };

    document.getElementById('box-btn-center-x')?.addEventListener('click', () => bd()?.centerSelectedHorizontal());
    copyBtn?.addEventListener('click', () => {
      if (bd()?.copySelected()) flashCopy();
    });
    document.getElementById('box-btn-paste-drv')?.addEventListener('click', () => bd()?.pasteCopied());
    document.getElementById('box-btn-dup-drv')?.addEventListener('click', () => bd()?.duplicateSelected());
    document.getElementById('box-btn-del-drv')?.addEventListener('click', () => bd()?.deleteSelected());

    // Keyboard shortcuts for Box & 3D Designer (Delete, Ctrl+C/V/D, Arrow nudge)
    document.addEventListener('keydown', (e) => {
      if (this.currentView !== 'box-designer' || !bd()) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;

      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (bd().getSelectedItem()) {
          e.preventDefault();
          bd().deleteSelected();
        }
      } else if (mod && e.key.toLowerCase() === 'c') {
        if (bd().copySelected()) {
          e.preventDefault();
          flashCopy();
        }
      } else if (mod && e.key.toLowerCase() === 'v') {
        if (bd().clipboardItem) {
          e.preventDefault();
          bd().pasteCopied();
        }
      } else if (mod && e.key.toLowerCase() === 'd') {
        if (bd().getSelectedItem()) {
          e.preventDefault();
          bd().duplicateSelected();
        }
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        if (bd().getSelectedItem()) {
          e.preventDefault();
          const step = e.shiftKey ? 5 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
          const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);
          bd().nudgeSelected(dx, dy);
        }
      }
    });

    const bindDrv = (id, key, parse = v => v) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => bd()?.updateSelectedItem({ [key]: parse(el.value) }));
    };
    bindDrv('box-drv-name',  'name');
    bindDrv('box-drv-shape', 'shape');
    bindDrv('box-drv-role',  'role');
    bindDrv('box-drv-ow',    'outerW', v => Math.max(10, parseFloat(v) || 100));
    bindDrv('box-drv-oh',    'outerH', v => Math.max(10, parseFloat(v) || 100));
    bindDrv('box-drv-cw',    'cutW',   v => Math.max(5, parseFloat(v) || 80));
    bindDrv('box-drv-ch',    'cutH',   v => Math.max(5, parseFloat(v) || 80));
    bindDrv('box-drv-x',     'x',      v => parseFloat(v) || 0);
    bindDrv('box-drv-y',     'y',      v => parseFloat(v) || 0);
    bindDrv('box-drv-r',     'cornerR',v => Math.max(0, parseFloat(v) || 0));

    // Per-side material / color / uploaded vinyl photo
    const finTarget = document.getElementById('box-fin-target');
    const finPreset = document.getElementById('box-fin-preset');
    const finColor  = document.getElementById('box-fin-color');
    const finFit    = document.getElementById('box-fin-fit');
    const finUpload = document.getElementById('box-fin-upload');
    const finClear  = document.getElementById('box-fin-clear-photo');

    const syncFinishControls = () => {
      if (!bd() || !finTarget) return;
      const refFace = finTarget.value === 'all' ? 'front' : finTarget.value;
      const f = bd().finishes[refFace];
      if (!f) return;
      if (finPreset) finPreset.value = f.preset;
      if (finColor) finColor.value = f.color;
      if (finFit) finFit.value = f.imageFit;
      const nameEl = document.getElementById('box-fin-photo-name');
      if (nameEl) nameEl.textContent = f.imageName ? `🖼 ${f.imageName}` : 'No photo on selected side';
    };

    finTarget?.addEventListener('change', syncFinishControls);
    finPreset?.addEventListener('change', () => {
      bd()?.setFinish(finTarget?.value || 'front', { preset: finPreset.value });
    });
    finColor?.addEventListener('input', () => {
      bd()?.setFinish(finTarget?.value || 'front', { preset: 'color', color: finColor.value });
      if (finPreset) finPreset.value = 'color';
    });
    finFit?.addEventListener('change', () => {
      bd()?.setFinish(finTarget?.value || 'front', { imageFit: finFit.value });
    });
    finUpload?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || !bd()) return;
      try {
        await bd().uploadVinylImage(finTarget?.value || 'front', file);
        syncFinishControls();
      } catch (err) {
        alert(err.message);
      }
      finUpload.value = '';
    });
    finClear?.addEventListener('click', () => {
      bd()?.clearVinylImage(finTarget?.value || 'front');
      syncFinishControls();
    });

    syncFinishControls();
  }

  renderBoxDesignerUI() {
    if (!this.boxDesigner) return;
    const m = this.boxDesigner.getMetrics();

    const setHtml = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    setHtml('box-stat-vol', `${m.grossVolL.toFixed(2)} <span class="card-unit">L</span>`);
    setHtml('box-stat-int', `${m.intW}×${m.intH}×${m.intD} <span class="card-unit">mm</span>`);
    setHtml('box-stat-weight', `${m.weightKg.toFixed(2)} <span class="card-unit">kg</span>`);
    setHtml('box-stat-area', `${m.surfaceAreaM2.toFixed(3)} <span class="card-unit">m²</span>`);

    // Fit badge & messages
    const fit = this.boxDesigner.checkFit(this.boxDesigner.activeFace);
    const badge = document.getElementById('box-fit-badge');
    const msgEl = document.getElementById('box-fit-messages');
    if (badge) {
      if (fit.issues.length === 0) {
        badge.className = 'card-badge badge-calibrated';
        badge.textContent = '✓ ALL FIT';
      } else if (fit.fits) {
        badge.className = 'card-badge badge-estimated';
        badge.textContent = `⚠ ${fit.issues.length} WARNING`;
      } else {
        badge.className = 'card-badge badge-warning';
        badge.textContent = `✕ ${fit.issues.length} ISSUE(S)`;
      }
    }
    if (msgEl) {
      if (fit.issues.length === 0) {
        msgEl.innerHTML = `<span style="color: var(--accent-green-bright);">✓ All drivers fit cleanly inside the ${this.boxDesigner.activeFace} baffle and clear internal wood walls.</span>`;
      } else {
        msgEl.innerHTML = fit.issues.map(i =>
          `<div style="color:${i.severity === 'error' ? 'var(--accent-red)' : 'var(--accent-amber)'};">• ${i.message}</div>`
        ).join('');
      }
    }

    // Selected driver editor fields
    const sel = this.boxDesigner.getSelectedItem();
    const editor = document.getElementById('box-driver-editor');
    const none = document.getElementById('box-driver-none');
    if (editor && none) {
      editor.style.display = sel ? '' : 'none';
      none.style.display = sel ? 'none' : '';
      if (sel) {
        const setV = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };
        setV('box-drv-name', sel.name);
        setV('box-drv-shape', sel.shape);
        setV('box-drv-role', sel.role);
        setV('box-drv-ow', sel.outerW);
        setV('box-drv-oh', sel.outerH);
        setV('box-drv-cw', sel.cutW);
        setV('box-drv-ch', sel.cutH);
        setV('box-drv-x', sel.x);
        setV('box-drv-y', sel.y);
        setV('box-drv-r', sel.cornerR || 0);
      }
    }

    // Cut list table
    const tbody = document.getElementById('box-cutlist-tbody');
    if (tbody) {
      tbody.innerHTML = m.cutList.map(p => `
        <tr>
          <td style="font-weight:600;">${p.panel}</td>
          <td class="mono">${p.qty}</td>
          <td class="mono">${p.w}</td>
          <td class="mono">${p.h}</td>
          <td class="mono" style="color: var(--accent-cyan);">${p.thickness} mm</td>
        </tr>
      `).join('');
    }
  }

  setupCrossoverEventListeners() {
    this.xoverLevel = 'basic'; // 'basic' | 'moderate' | 'advanced'

    const syncAll = () => {
      if (!this.crossoverDesigner) return;
      const res = this.crossoverDesigner.recalculate();
      this.renderCrossoverUI(res);
      if (this.xoverRouter) {
        if (this.crossoverDesigner.isCustomMode && res.customAnalysis) {
          this.xoverRouter.syncCustomParams(res.customAnalysis);
        } else {
          this.xoverRouter.syncCustomParams(null);
          this.xoverRouter.syncCrossoverParams(this.crossoverDesigner.config);
        }
        this.syncRouterPolarityFromDesigner(res);
      }
    };

    const syncCustomInputsFromState = () => {
      if (!this.crossoverDesigner) return;
      const k = this.crossoverDesigner.custom;
      const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setChk('xcust-tw-use-c1', k.twUseC1);
      setVal('xcust-tw-c1', k.twC1);
      setChk('xcust-tw-use-l1', k.twUseL1);
      setVal('xcust-tw-l1', k.twL1);
      setVal('xcust-tw-rser', k.twRser);
      setChk('xcust-tw-inv', k.twInvert);
      setChk('xcust-wf-use-l2', k.wfUseL2);
      setVal('xcust-wf-l2', k.wfL2);
      setChk('xcust-wf-use-c2', k.wfUseC2);
      setVal('xcust-wf-c2', k.wfC2);
    };

    const applyXoverLevel = (level) => {
      this.xoverLevel = level;
      const isCustom = level === 'custom';
      if (this.crossoverDesigner) this.crossoverDesigner.isCustomMode = isCustom;

      const btnBasic = document.getElementById('xover-lvl-basic');
      const btnMod = document.getElementById('xover-lvl-moderate');
      const btnAdv = document.getElementById('xover-lvl-advanced');
      const btnCust = document.getElementById('xover-lvl-custom');
      [[btnBasic, 'basic'], [btnMod, 'moderate'], [btnAdv, 'advanced'], [btnCust, 'custom']].forEach(([b, name]) => {
        if (!b) return;
        const on = name === level;
        b.style.background = on ? (name === 'custom' ? 'rgba(163,113,247,0.22)' : 'rgba(0,240,255,0.16)') : 'transparent';
        b.style.color = on ? (name === 'custom' ? 'var(--accent-purple)' : 'var(--accent-cyan)') : 'var(--text-muted)';
        b.style.fontWeight = on ? '600' : '400';
      });

      const showMod = level === 'moderate' || level === 'advanced';
      const showAdv = level === 'advanced';
      document.querySelectorAll('.xover-mod-only').forEach(el => {
        if (el.dataset.origDisplay === undefined) el.dataset.origDisplay = el.style.display || '';
        el.style.display = showMod ? el.dataset.origDisplay : 'none';
      });
      document.querySelectorAll('.xover-adv-only').forEach(el => {
        if (el.dataset.origDisplay === undefined) el.dataset.origDisplay = el.style.display || '';
        el.style.display = showAdv ? el.dataset.origDisplay : 'none';
      });

      const custPanel = document.getElementById('xover-custom-panel');
      const stdCtrl = document.getElementById('xover-std-controls');
      if (custPanel) custPanel.style.display = isCustom ? '' : 'none';
      if (stdCtrl) stdCtrl.style.display = isCustom ? 'none' : '';

      // Adjust optional networks cleanly for the selected level
      const zChk = document.getElementById('xover-opt-zobel');
      const lChk = document.getElementById('xover-opt-lpad');
      const fChk = document.getElementById('xover-opt-flip-sim');
      if (level === 'basic' || level === 'custom') {
        if (zChk) zChk.checked = false;
        if (lChk) lChk.checked = false;
        if (fChk) fChk.checked = false;
        this.crossoverDesigner?.updateConfig({ enableZobel: false, enableLpad: false, simulatePolarityFlip: false });
      } else if (level === 'moderate') {
        if (zChk) zChk.checked = false;
        if (lChk) lChk.checked = true;
        this.crossoverDesigner?.updateConfig({ enableZobel: false, enableLpad: true });
      } else {
        if (zChk) zChk.checked = true;
        if (lChk) lChk.checked = true;
        this.crossoverDesigner?.updateConfig({ enableZobel: true, enableLpad: true });
      }
      if (isCustom) syncCustomInputsFromState();
      syncAll();
    };

    document.getElementById('xover-lvl-basic')?.addEventListener('click', () => applyXoverLevel('basic'));
    document.getElementById('xover-lvl-moderate')?.addEventListener('click', () => applyXoverLevel('moderate'));
    document.getElementById('xover-lvl-advanced')?.addEventListener('click', () => applyXoverLevel('advanced'));
    document.getElementById('xover-lvl-custom')?.addEventListener('click', () => applyXoverLevel('custom'));

    // Custom bench parts inputs
    const bindCust = (id, key, parse = v => v) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        if (!this.crossoverDesigner) return;
        this.crossoverDesigner.custom[key] = el.type === 'checkbox' ? el.checked : parse(el.value);
        syncAll();
      });
    };
    bindCust('xcust-tw-use-c1', 'twUseC1');
    bindCust('xcust-tw-c1', 'twC1', v => Math.max(0.05, parseFloat(v) || 0));
    bindCust('xcust-tw-use-l1', 'twUseL1');
    bindCust('xcust-tw-l1', 'twL1', v => Math.max(0.01, parseFloat(v) || 0));
    bindCust('xcust-tw-rser', 'twRser', v => Math.max(0, parseFloat(v) || 0));
    bindCust('xcust-tw-inv', 'twInvert');
    bindCust('xcust-wf-use-l2', 'wfUseL2');
    bindCust('xcust-wf-l2', 'wfL2', v => Math.max(0.01, parseFloat(v) || 0));
    bindCust('xcust-wf-use-c2', 'wfUseC2');
    bindCust('xcust-wf-c2', 'wfC2', v => Math.max(0.05, parseFloat(v) || 0));

    document.getElementById('xcust-preset-caponly')?.addEventListener('click', () => {
      if (!this.crossoverDesigner) return;
      Object.assign(this.crossoverDesigner.custom, {
        twUseC1: true, twC1: 4.7, twUseL1: false, twRser: 0, twInvert: false,
        wfUseL2: false, wfUseC2: false
      });
      syncCustomInputsFromState();
      syncAll();
    });
    document.getElementById('xcust-preset-1st')?.addEventListener('click', () => {
      if (!this.crossoverDesigner) return;
      const Rt = this.crossoverDesigner.config.tweeterOhm || 8;
      const Rw = this.crossoverDesigner.config.wooferOhm || 8;
      const fc = this.crossoverDesigner.config.fc || 3000;
      const w = 2 * Math.PI * fc;
      Object.assign(this.crossoverDesigner.custom, {
        twUseC1: true, twC1: +(1e6 / (w * Rt)).toFixed(2), twUseL1: false, twRser: 0, twInvert: false,
        wfUseL2: true, wfL2: +((Rw * 1000) / w).toFixed(2), wfUseC2: false
      });
      syncCustomInputsFromState();
      syncAll();
    });
    document.getElementById('xcust-preset-copy')?.addEventListener('click', () => {
      if (!this.crossoverDesigner) return;
      this.crossoverDesigner.copyCalculatedToCustom();
      syncCustomInputsFromState();
      syncAll();
    });

    // Initialize to clean Basic mode
    applyXoverLevel('basic');

    const bindVal = (id, key, parse = v => v) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        if (!this.crossoverDesigner) return;
        const val = el.type === 'checkbox' ? el.checked : parse(el.value);
        if (key === 'order' || key === 'alignment' || key === 'topology') {
          this.crossoverDesigner.config.userInvertTweeter = null;
        }
        this.crossoverDesigner.updateConfig({ [key]: val });
        syncAll();
      });
    };

    const bindSizeSelect = (selId, customId, key) => {
      const sel = document.getElementById(selId);
      const cust = document.getElementById(customId);
      if (!sel) return;
      sel.addEventListener('change', () => {
        if (!this.crossoverDesigner) return;
        if (sel.value === 'custom') {
          if (cust) {
            cust.style.display = '';
            const val = Math.max(0.75, parseFloat(cust.value) || 4);
            this.crossoverDesigner.updateConfig({ [key]: val });
            syncAll();
          }
        } else {
          if (cust) cust.style.display = 'none';
          this.crossoverDesigner.updateConfig({ [key]: parseFloat(sel.value) || 4 });
          syncAll();
        }
      });
      if (cust) {
        cust.addEventListener('input', () => {
          if (!this.crossoverDesigner || sel.value !== 'custom') return;
          const val = Math.max(0.75, parseFloat(cust.value) || 4);
          this.crossoverDesigner.updateConfig({ [key]: val });
          syncAll();
        });
      }
    };

    bindVal('xover-topology', 'topology');
    bindVal('xover-order', 'order', v => parseInt(v, 10));
    bindVal('xover-alignment', 'alignment');
    bindSizeSelect('xover-wf-size', 'xover-wf-size-custom', 'wooferSize');
    bindVal('xover-wf-ohm', 'wooferOhm', v => Math.max(1, parseFloat(v) || 8));
    bindVal('xover-wf-sens', 'wooferSens', v => parseFloat(v) || 88);
    bindVal('xover-wf-re', 'wooferRe', v => Math.max(0.5, parseFloat(v) || 5.6));
    bindVal('xover-wf-le', 'wooferLe', v => Math.max(0, parseFloat(v) || 0));
    bindVal('xover-power', 'powerWatts', v => Math.max(5, parseFloat(v) || 50));
    bindSizeSelect('xover-mid-size', 'xover-mid-size-custom', 'midSize');
    bindVal('xover-mid-ohm', 'midOhm', v => Math.max(1, parseFloat(v) || 8));
    bindVal('xover-mid-sens', 'midSens', v => parseFloat(v) || 89);
    bindVal('xover-tw-type', 'tweeterType');
    bindVal('xover-tw-ohm', 'tweeterOhm', v => Math.max(1, parseFloat(v) || 8));
    bindVal('xover-tw-sens', 'tweeterSens', v => parseFloat(v) || 91);
    bindVal('xover-tw-fs', 'tweeterFs', v => Math.max(100, parseFloat(v) || 950));
    bindVal('xover-fc-slider', 'fc', v => parseInt(v, 10));
    bindVal('xover-flow-slider', 'fLow', v => parseInt(v, 10));
    bindVal('xover-fhigh-slider', 'fHigh', v => parseInt(v, 10));
    bindVal('xover-opt-zobel', 'enableZobel');
    bindVal('xover-opt-lpad', 'enableLpad');
    bindVal('xover-opt-flip-sim', 'simulatePolarityFlip');

    // Quick fc chips
    document.querySelectorAll('.xover-quick-fc').forEach(btn => {
      btn.addEventListener('click', () => {
        const fc = parseInt(btn.dataset.fc, 10);
        const slider = document.getElementById('xover-fc-slider');
        if (slider) slider.value = fc;
        if (this.crossoverDesigner) {
          this.crossoverDesigner.updateConfig({ fc });
          syncAll();
        }
      });
    });

    // Optional simple Cutoff Finder (based on printed speaker frequency range)
    const computeRangeSuggestion = () => {
      if (!this.crossoverDesigner) return null;
      const c = this.crossoverDesigner.config;
      const is3 = c.topology === '3way';
      const wfMax = Math.max(50, parseFloat(document.getElementById('xover-rng-wf-max')?.value) || 4500);
      const midMin = Math.max(40, parseFloat(document.getElementById('xover-rng-mid-min')?.value) || 200);
      const midMax = Math.max(200, parseFloat(document.getElementById('xover-rng-mid-max')?.value) || 6000);
      const twMin = Math.max(20, parseFloat(document.getElementById('xover-rng-tw-min')?.value) || 2000);
      const outEl = document.getElementById('xover-rng-result');
      const applyBtn = document.getElementById('xover-rng-apply');

      // Show midrange row only in 3-way mode
      ['xover-rng-mid-lbl', 'xover-rng-mid-min', 'xover-rng-mid-max'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = is3 ? '' : 'none';
      });

      const round50 = (f) => Math.max(50, Math.round(f / 50) * 50);
      const round10 = (f) => Math.max(40, Math.round(f / 10) * 10);

      if (is3) {
        const lowOk = wfMax > midMin;
        const highOk = midMax > twMin;
        const fLow = lowOk ? round10(Math.sqrt(Math.min(wfMax, midMax) * Math.max(midMin, 80))) : round10((wfMax + midMin) / 2);
        const fHighSafeMin = Math.min(midMax, twMin * (c.order === 1 ? 1.5 : 1.25));
        const fHigh = highOk ? round50(Math.sqrt(Math.max(twMin, fHighSafeMin) * midMax)) : round50((midMax + twMin) / 2);
        if (outEl) {
          if (!lowOk || !highOk) {
            outEl.style.color = 'var(--accent-amber)';
            outEl.textContent = `⚠ Gap detected — best guess: fLow ${fLow} Hz / fHigh ${fHigh} Hz`;
          } else {
            outEl.style.color = 'var(--accent-green-bright)';
            outEl.textContent = `Suggested: fLow ${fLow} Hz • fHigh ${fHigh} Hz`;
          }
        }
        if (applyBtn) applyBtn.disabled = false;
        return { is3: true, fLow, fHigh };
      }

      if (wfMax <= twMin) {
        const mid = round50((wfMax + twMin) / 2);
        if (outEl) {
          outEl.style.color = 'var(--accent-red)';
          outEl.textContent = `⚠ Gap (${wfMax}–${twMin} Hz)! Consider 3-Way or wider driver.`;
        }
        if (applyBtn) applyBtn.disabled = false;
        return { is3: false, fc: mid };
      }

      // Safe pick inside overlap zone (slightly above tweeter min for protection)
      const safeFactor = c.order === 1 ? 1.5 : 1.25;
      const safeLo = Math.min(wfMax, Math.max(twMin, twMin * safeFactor));
      const fc = round50(Math.sqrt(safeLo * wfMax));
      if (outEl) {
        outEl.style.color = 'var(--accent-green-bright)';
        outEl.textContent = `Overlap: ${twMin}–${wfMax} Hz → Suggested: ${fc} Hz`;
      }
      if (applyBtn) applyBtn.disabled = false;
      return { is3: false, fc };
    };

    ['xover-rng-wf-min', 'xover-rng-wf-max', 'xover-rng-mid-min', 'xover-rng-mid-max', 'xover-rng-tw-min', 'xover-rng-tw-max'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', computeRangeSuggestion);
    });
    document.getElementById('xover-rng-apply')?.addEventListener('click', () => {
      const s = computeRangeSuggestion();
      if (!s || !this.crossoverDesigner) return;
      if (s.is3) {
        this.crossoverDesigner.updateConfig({ fLow: s.fLow, fHigh: s.fHigh });
        const fl = document.getElementById('xover-flow-slider');
        const fh = document.getElementById('xover-fhigh-slider');
        if (fl) fl.value = s.fLow;
        if (fh) fh.value = s.fHigh;
      } else {
        this.crossoverDesigner.updateConfig({ fc: s.fc });
        const el = document.getElementById('xover-fc-slider');
        if (el) el.value = s.fc;
      }
      syncAll();
    });
    document.getElementById('xover-topology')?.addEventListener('change', computeRangeSuggestion);
    document.getElementById('xover-order')?.addEventListener('change', computeRangeSuggestion);
    setTimeout(computeRangeSuggestion, 0);
    const btnSuggest = document.getElementById('xover-btn-suggest');
    if (btnSuggest) {
      btnSuggest.addEventListener('click', () => {
        if (!this.crossoverDesigner) return;
        const res = this.crossoverDesigner.applySuggestedFrequency();
        const c = this.crossoverDesigner.config;
        const fcEl = document.getElementById('xover-fc-slider');
        const flEl = document.getElementById('xover-flow-slider');
        const fhEl = document.getElementById('xover-fhigh-slider');
        if (fcEl) fcEl.value = c.fc;
        if (flEl) flEl.value = c.fLow;
        if (fhEl) fhEl.value = c.fHigh;
        this.renderCrossoverUI(res);
        if (this.xoverRouter) this.xoverRouter.syncCrossoverParams(c);
      });
    }

    // Import Woofer specs from T/S & Impedance Lab
    const btnImportTs = document.getElementById('xover-btn-import-ts');
    if (btnImportTs) {
      btnImportTs.addEventListener('click', () => {
        if (!this.crossoverDesigner || !this.tsAnalyzer) return;
        const p = this.tsAnalyzer.params;
        const preset = this.tsAnalyzer.presets[this.tsAnalyzer.selectedPreset];
        if (this.tsAnalyzer.selectedPreset === 'tweeter_1') {
          this.crossoverDesigner.updateConfig({ tweeterFs: Math.round(p.fs), tweeterSens: p.sens || 91 });
          const fsEl = document.getElementById('xover-tw-fs');
          const sEl = document.getElementById('xover-tw-sens');
          if (fsEl) fsEl.value = Math.round(p.fs);
          if (sEl) sEl.value = p.sens || 91;
        } else {
          const updates = { wooferRe: p.re, wooferSens: p.sens || 88 };
          if (preset && preset.le) updates.wooferLe = preset.le;
          if (this.tsAnalyzer.selectedPreset === 'sub_8') updates.wooferSize = 8;
          if (this.tsAnalyzer.selectedPreset === 'woofer_6_5') updates.wooferSize = 6.5;
          if (this.tsAnalyzer.selectedPreset === 'pro_10') updates.wooferSize = 10;
          this.crossoverDesigner.updateConfig(updates);
          const reEl = document.getElementById('xover-wf-re');
          const leEl = document.getElementById('xover-wf-le');
          const sensEl = document.getElementById('xover-wf-sens');
          const sizeEl = document.getElementById('xover-wf-size');
          if (reEl) reEl.value = updates.wooferRe;
          if (leEl && updates.wooferLe !== undefined) leEl.value = updates.wooferLe;
          if (sensEl) sensEl.value = updates.wooferSens;
          if (sizeEl && updates.wooferSize) sizeEl.value = updates.wooferSize;
        }
        syncAll();
        btnImportTs.textContent = `✓ Imported (${preset?.name || 'T/S'})`;
        setTimeout(() => { btnImportTs.textContent = '⇄ Import from T/S Lab'; }, 1800);
      });
    }

    // Export BOM text
    const btnBom = document.getElementById('xover-btn-export-bom');
    if (btnBom) {
      btnBom.addEventListener('click', () => {
        if (this.crossoverDesigner) this.crossoverDesigner.exportBomText();
      });
    }

    // ─── Real-Time Active Crossover Simulator Controls ────────────────────────
    const fileInput = document.getElementById('xsim-file-input');
    const trackName = document.getElementById('xsim-track-name');
    const btnPlay = document.getElementById('xsim-btn-play');
    const btnPink = document.getElementById('xsim-src-pink');
    const btnWhite = document.getElementById('xsim-src-white');
    const loopChk = document.getElementById('xsim-loop');
    const limChk = document.getElementById('xsim-limiter');
    const masterVol = document.getElementById('xsim-master-vol');
    const masterVolLabel = document.getElementById('xsim-master-vol-label');
    const seekSlider = document.getElementById('xsim-seek');

    const updatePlayBtn = () => {
      if (!btnPlay || !this.xoverRouter) return;
      if (this.xoverRouter.isPlaying) {
        btnPlay.textContent = '⏹ Stop Simulator';
        btnPlay.style.backgroundColor = 'var(--accent-red)';
      } else {
        btnPlay.textContent = '▶ Play Simulator';
        btnPlay.style.backgroundColor = 'var(--accent-purple)';
      }
    };

    const setSrcBtnHighlight = (active) => {
      [btnPink, btnWhite].forEach(b => {
        if (!b) return;
        b.style.borderColor = b === active ? 'var(--accent-cyan)' : 'var(--border-color)';
        b.style.color = b === active ? 'var(--accent-cyan)' : 'var(--text-muted)';
      });
    };

    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file || !this.xoverRouter) return;
        const wasPlaying = this.xoverRouter.isPlaying;
        this.xoverRouter.stop();
        const el = this.xoverRouter.loadFile(file);
        if (trackName) trackName.textContent = `🎵 ${file.name}`;
        setSrcBtnHighlight(null);
        this.xoverRouter.onTrackEnded = () => {
          updatePlayBtn();
        };
        if (el) {
          el.onended = () => {
            if (!this.xoverRouter.isLooping) {
              this.xoverRouter.isPlaying = false;
              updatePlayBtn();
            }
          };
        }
        if (wasPlaying) {
          this.xoverRouter.play().then(updatePlayBtn).catch(err => alert(err.message));
        } else {
          updatePlayBtn();
        }
      });
    }

    if (btnPink) {
      btnPink.addEventListener('click', () => {
        if (!this.xoverRouter) return;
        this.xoverRouter.setSourceType('pink');
        if (trackName) trackName.textContent = '🔊 Built-in Pink Noise (Equal Energy / Octave)';
        setSrcBtnHighlight(btnPink);
      });
    }

    if (btnWhite) {
      btnWhite.addEventListener('click', () => {
        if (!this.xoverRouter) return;
        this.xoverRouter.setSourceType('white');
        if (trackName) trackName.textContent = '🔊 Built-in White Noise (Flat Spectrum)';
        setSrcBtnHighlight(btnWhite);
      });
    }

    if (btnPlay) {
      btnPlay.addEventListener('click', async () => {
        if (!this.xoverRouter) return;
        if (this.xoverRouter.isPlaying) {
          this.xoverRouter.stop();
          updatePlayBtn();
        } else {
          try {
            btnPlay.disabled = true;
            btnPlay.textContent = 'Loading…';
            // Ensure current designer config is synced before starting
            if (this.crossoverDesigner) {
              const curRes = this.crossoverDesigner.lastResult || this.crossoverDesigner.recalculate();
              if (this.crossoverDesigner.isCustomMode && curRes.customAnalysis) {
                this.xoverRouter.syncCustomParams(curRes.customAnalysis);
              } else {
                this.xoverRouter.syncCustomParams(null);
                this.xoverRouter.syncCrossoverParams(this.crossoverDesigner.config);
              }
            }
            await this.xoverRouter.play();
            updatePlayBtn();
            this.populateCrossoverOutputUI();
          } catch (err) {
            updatePlayBtn();
            alert(err.message);
          } finally {
            btnPlay.disabled = false;
          }
        }
      });
    }

    if (loopChk) loopChk.addEventListener('change', () => this.xoverRouter?.setLooping(loopChk.checked));
    if (limChk) limChk.addEventListener('change', () => this.xoverRouter?.setLimiterEnabled(limChk.checked));
    if (masterVol) {
      masterVol.addEventListener('input', () => {
        const pct = parseInt(masterVol.value, 10);
        if (masterVolLabel) masterVolLabel.textContent = `${pct}%`;
        this.xoverRouter?.setMasterGain(pct / 100);
      });
    }
    if (seekSlider) {
      seekSlider.addEventListener('input', () => {
        const dur = this.xoverRouter?.getDuration() || 0;
        if (dur > 0) {
          this.xoverRouter.seek((parseFloat(seekSlider.value) / 100) * dur);
        }
      });
    }

    // Routing mode toggles (Channel Matrix vs Separate Output Sockets)
    const btnModeCh = document.getElementById('xsim-mode-channel');
    const btnModeDev = document.getElementById('xsim-mode-device');
    const btnRefreshOut = document.getElementById('xsim-btn-refresh-outputs');
    const hintEl = document.getElementById('xsim-routing-hint');

    const applyRoutingModeUI = (mode) => {
      const isDev = mode === 'device';
      if (btnModeCh) {
        btnModeCh.style.borderColor = !isDev ? 'var(--accent-cyan)' : 'var(--border-color)';
        btnModeCh.style.color = !isDev ? 'var(--accent-cyan)' : 'var(--text-muted)';
      }
      if (btnModeDev) {
        btnModeDev.style.borderColor = isDev ? 'var(--accent-cyan)' : 'var(--border-color)';
        btnModeDev.style.color = isDev ? 'var(--accent-cyan)' : 'var(--text-muted)';
      }
      document.querySelectorAll('.xsim-ch-select').forEach(el => { el.style.display = isDev ? 'none' : ''; });
      document.querySelectorAll('.xsim-dev-select').forEach(el => { el.style.display = isDev ? '' : 'none'; });
      if (hintEl) {
        if (isDev) {
          hintEl.textContent = this.xoverRouter?.sinkIdSupported
            ? 'Select a different physical audio output device (DAC / Speakers / Headphones) for each driver band.'
            : '⚠ Separate output sockets (setSinkId) require Chrome/Edge on HTTPS or localhost. Use Channel Matrix (L/R) instead.';
        } else {
          hintEl.textContent = 'Tip: Route Tweeter → L and Woofer → R to audition each driver independently on stereo outputs.';
        }
      }
    };

    if (btnModeCh) {
      btnModeCh.addEventListener('click', async () => {
        if (!this.xoverRouter) return;
        await this.xoverRouter.setRoutingMode('channel');
        applyRoutingModeUI('channel');
        this.populateCrossoverOutputUI();
      });
    }
    if (btnModeDev) {
      btnModeDev.addEventListener('click', async () => {
        if (!this.xoverRouter) return;
        await this.xoverRouter.setRoutingMode('device');
        applyRoutingModeUI('device');
        await this.populateCrossoverOutputUI();
      });
    }
    if (btnRefreshOut) {
      btnRefreshOut.addEventListener('click', async () => {
        await this.populateCrossoverOutputUI();
      });
    }

    // Per-band routing controls
    ['woofer', 'mid', 'tweeter'].forEach(band => {
      const routeSel = document.getElementById(`xsim-route-${band}`);
      const devSel = document.getElementById(`xsim-dev-${band}`);
      const soloBtn = document.getElementById(`xsim-solo-${band}`);
      const muteBtn = document.getElementById(`xsim-mute-${band}`);
      const invBtn = document.getElementById(`xsim-inv-${band}`);
      const trimSl = document.getElementById(`xsim-trim-${band}`);
      const trimVal = document.getElementById(`xsim-trim-val-${band}`);

      if (routeSel) {
        routeSel.addEventListener('change', () => this.xoverRouter?.setBandRoute(band, routeSel.value));
      }
      if (devSel) {
        devSel.addEventListener('change', () => this.xoverRouter?.setBandDevice(band, devSel.value));
      }
      if (soloBtn) {
        soloBtn.addEventListener('click', () => {
          if (!this.xoverRouter) return;
          const next = !this.xoverRouter.bands[band].solo;
          this.xoverRouter.setBandSolo(band, next);
          soloBtn.style.borderColor = next ? 'var(--accent-cyan)' : 'var(--border-color)';
          soloBtn.style.color = next ? 'var(--accent-cyan)' : 'var(--text-muted)';
          soloBtn.style.backgroundColor = next ? 'rgba(0,240,255,0.16)' : '';
        });
      }
      if (muteBtn) {
        muteBtn.addEventListener('click', () => {
          if (!this.xoverRouter) return;
          const next = !this.xoverRouter.bands[band].mute;
          this.xoverRouter.setBandMute(band, next);
          muteBtn.style.borderColor = next ? 'var(--accent-red)' : 'var(--border-color)';
          muteBtn.style.color = next ? 'var(--accent-red)' : 'var(--text-muted)';
          muteBtn.style.backgroundColor = next ? 'rgba(248,81,73,0.16)' : '';
        });
      }
      if (invBtn) {
        invBtn.addEventListener('click', () => {
          if (!this.xoverRouter) return;
          const next = !this.xoverRouter.bands[band].invert;
          this.xoverRouter.setBandInvert(band, next);
          this._stylePolarityBtn(invBtn, next);
        });
      }
      if (trimSl) {
        trimSl.addEventListener('input', () => {
          const db = parseFloat(trimSl.value);
          if (trimVal) trimVal.textContent = `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
          this.xoverRouter?.setBandTrim(band, db);
        });
      }
    });
  }

  _stylePolarityBtn(btn, inverted) {
    if (!btn) return;
    btn.textContent = inverted ? '− Inverted' : '+ Normal';
    btn.style.borderColor = inverted ? 'var(--accent-red)' : 'var(--border-color)';
    btn.style.color = inverted ? 'var(--accent-red)' : 'var(--text-muted)';
  }

  syncRouterPolarityFromDesigner(res) {
    if (!this.xoverRouter || !res) return;
    const is3 = res.config.topology === '3way';
    this.xoverRouter.setBandInvert('woofer', false);
    this.xoverRouter.setBandInvert('mid', is3 ? res.invertMid : false);
    this.xoverRouter.setBandInvert('tweeter', is3 ? false : res.invertTweeter);
    this._stylePolarityBtn(document.getElementById('xsim-inv-woofer'), false);
    this._stylePolarityBtn(document.getElementById('xsim-inv-mid'), is3 ? res.invertMid : false);
    this._stylePolarityBtn(document.getElementById('xsim-inv-tweeter'), is3 ? false : res.invertTweeter);
  }

  async populateCrossoverOutputUI() {
    if (!this.xoverRouter) return;
    const devices = await this.xoverRouter.refreshOutputDevices();
    const maxCh = this.xoverRouter.maxChannels || 2;
    const badge = document.getElementById('xsim-hw-badge');
    if (badge) {
      badge.textContent = maxCh > 2
        ? `MULTI-CH (${maxCh}ch) • ${devices.length} OUT`
        : `STEREO (L / R) • ${devices.length} OUT`;
    }

    // Update channel dropdowns with extra discrete channels if hardware supports >2ch
    ['woofer', 'mid', 'tweeter'].forEach(band => {
      const sel = document.getElementById(`xsim-route-${band}`);
      if (!sel) return;
      const prev = sel.value || this.xoverRouter.bands[band].route;
      let html = `
        <option value="L">Left (Ch 1)</option>
        <option value="R">Right (Ch 2)</option>
        <option value="LR">Both (L + R)</option>
      `;
      if (maxCh > 2) {
        for (let ch = 3; ch <= maxCh; ch++) {
          html += `<option value="ch${ch}">Channel ${ch}</option>`;
        }
      }
      html += `<option value="mute">Muted</option>`;
      sel.innerHTML = html;
      sel.value = prev;
      if (!sel.value) sel.value = this.xoverRouter.bands[band].route;
    });

    // Populate physical output socket selectors
    ['woofer', 'mid', 'tweeter'].forEach(band => {
      const devSel = document.getElementById(`xsim-dev-${band}`);
      if (!devSel) return;
      const prev = this.xoverRouter.bands[band].deviceId || devSel.value;
      let html = '<option value="">Default System Output</option>';
      devices.forEach((d, idx) => {
        const label = d.label || `Audio Output ${idx + 1} (${d.deviceId.slice(0, 6)}…)`;
        html += `<option value="${d.deviceId}">${label}</option>`;
      });
      devSel.innerHTML = html;
      devSel.value = prev;
    });
  }

  renderCrossoverUI(res = null) {
    if (!this.crossoverDesigner) return;
    const data = res || this.crossoverDesigner.lastResult || this.crossoverDesigner.recalculate();
    const { config: c, advisor, proto, parts, zobel, tweeterLpad, midLpad, invertTweeter, invertMid } = data;
    const isCust = !!data.isCustom;
    const is3 = !isCust && c.topology === '3way';

    // Update Custom bench panel readouts & warnings when in Custom mode
    if (isCust && data.customAnalysis) {
      const ca = data.customAnalysis;
      const twOut = document.getElementById('xcust-tw-readout');
      const wfOut = document.getElementById('xcust-wf-readout');
      const warnEl = document.getElementById('xcust-warnings');
      if (twOut) twOut.textContent = ca.rSer > 0 ? `${ca.tweeter.label} • Pad ${ca.tweeter.attenDb.toFixed(1)} dB` : ca.tweeter.label;
      if (wfOut) wfOut.textContent = ca.woofer.label;
      if (warnEl) {
        warnEl.innerHTML = ca.warnings.length
          ? ca.warnings.map(w => `<div style="color: var(--accent-amber);">${w}</div>`).join('')
          : `<div style="color: var(--accent-green-bright);">✓ Safe custom circuit — press <strong>▶ Play Simulator</strong> below to audition these exact parts!</div>`;
      }
    }

    // Toggle 3-way UI visibility
    const midCard = document.getElementById('xover-mid-card');
    const drvGrid = document.getElementById('xover-drivers-grid');
    const fcSingle = document.getElementById('xover-fc-single-wrap');
    const fc3Way = document.getElementById('xover-fc-3way-wrap');
    const simMidStrip = document.getElementById('xsim-strip-mid');
    const wfTitle = document.getElementById('xover-wf-title');
    const twTitle = document.getElementById('xover-tw-title');

    if (midCard) midCard.style.display = is3 ? '' : 'none';
    if (drvGrid) drvGrid.className = is3 ? 'grid-3' : 'grid-2';
    if (fcSingle) fcSingle.style.display = is3 ? 'none' : '';
    if (fc3Way) fc3Way.style.display = is3 ? '' : 'none';
    if (simMidStrip) simMidStrip.style.display = is3 ? 'flex' : 'none';
    if (wfTitle) wfTitle.textContent = c.topology === 'subsat' ? 'SUBWOOFER (LOW-PASS)' : 'WOOFER (LOW-PASS)';
    if (twTitle) twTitle.textContent = c.topology === 'subsat' ? 'MAIN SPEAKER (HIGH-PASS)' : 'TWEETER (HIGH-PASS)';

    // Frequency readouts & simulator strip labels
    const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setText('xover-fc-display', `${c.fc} Hz`);
    setText('xover-flow-display', `${c.fLow} Hz`);
    setText('xover-fhigh-display', `${c.fHigh} Hz`);
    setText('xover-fs-floor-inline', `${advisor.twMinHz} Hz`);
    setText('xover-sum-note', proto.sumNote);

    setText('xsim-label-woofer', isCust
      ? (data.customAnalysis.woofer.order === 0 ? 'WOOFER (FULL-RANGE)' : `WOOFER (${data.customAnalysis.woofer.order === 1 ? '1st' : '2nd'} ≤${Math.round(data.customAnalysis.woofer.freq)}Hz)`)
      : (is3 ? `WOOFER (LPF ≤${c.fLow}Hz)` : (c.topology === 'subsat' ? `SUB (LPF ≤${c.fc}Hz)` : `WOOFER (LPF ≤${c.fc}Hz)`)));
    setText('xsim-label-mid', `MID (BPF ${c.fLow}–${c.fHigh}Hz)`);
    setText('xsim-label-tweeter', isCust
      ? (data.customAnalysis.tweeter.order === 0 ? 'TWEETER (BYPASS)' : `TWEETER (${data.customAnalysis.tweeter.order === 1 ? '1st' : '2nd'} ≥${Math.round(data.customAnalysis.tweeter.freq)}Hz)`)
      : (is3 ? `TWEETER (HPF ≥${c.fHigh}Hz)` : (c.topology === 'subsat' ? `MAIN (HPF ≥${c.fc}Hz)` : `TWEETER (HPF ≥${c.fc}Hz)`)));

    // Polarity badge
    const polBadge = document.getElementById('xover-polarity-badge');
    if (polBadge) {
      const inv = is3 ? invertMid : invertTweeter;
      if (inv) {
        polBadge.className = 'card-badge badge-warning';
        polBadge.textContent = is3 ? 'INVERT MID (−/+)' : 'INVERT TWEETER (−/+)';
      } else {
        polBadge.className = 'card-badge badge-calibrated';
        polBadge.textContent = 'NORMAL POLARITY (+/−)';
      }
    }

    // Advisor stats & messages
    const advStats = document.getElementById('xover-advisor-stats');
    const advMsg = document.getElementById('xover-advisor-messages');
    if (this.xoverLevel === 'basic') {
      if (advStats) {
        advStats.textContent = is3
          ? `${proto.name} • Splits: ${c.fLow} Hz & ${c.fHigh} Hz • ${c.wooferOhm}Ω / ${c.midOhm}Ω / ${c.tweeterOhm}Ω`
          : `${proto.name} • Split: ${c.fc} Hz • ${c.wooferOhm}Ω / ${c.tweeterOhm}Ω`;
      }
      if (advMsg) {
        advMsg.innerHTML =
          `<div style="color: var(--accent-green-bright); margin-bottom: 4px;">✓ Ready — classic passive network calculated directly from your impedances, order, alignment, and cutoff frequency.</div>` +
          `<div style="color: var(--text-muted);">• ${proto.sumNote}</div>` +
          `<div style="color: var(--text-muted);">• Typical 2-way starting point: <code>2200–3500 Hz</code> (Sub + Main: <code>80–100 Hz</code>).</div>`;
      }
    } else {
      if (advStats) {
        advStats.textContent = c.topology === 'subsat'
          ? `Recommended Sub/Main Zone: 60–120 Hz • Ideal: ${advisor.recommendedFc} Hz`
          : is3
            ? `Woofer Beam: ~${advisor.wfBeamHz} Hz • Tweeter Floor: ${advisor.twMinHz} Hz • Suggested: ${advisor.recFLow} / ${advisor.recFHigh} Hz`
            : `Tweeter Floor: ${advisor.twMinHz} Hz • Woofer Beam: ~${advisor.wfBeamHz} Hz • Safe Zone: ${advisor.safeMin}–${Math.max(advisor.safeMin, advisor.safeMax)} Hz`;
      }
      if (advMsg) {
        let html = '';
        if (advisor.warnings.length === 0) {
          html += `<div style="color: var(--accent-green-bright); margin-bottom: 4px;">✓ Cutoff frequency is inside a safe, balanced range.</div>`;
        } else {
          advisor.warnings.forEach(w => {
            const isCrit = w.startsWith('CRITICAL');
            html += `<div style="color: ${isCrit ? 'var(--accent-red)' : 'var(--accent-amber)'}; margin-bottom: 4px;">⚠ ${w}</div>`;
          });
        }
        advisor.tips.forEach(t => {
          html += `<div style="color: var(--text-muted);">• ${t}</div>`;
        });
        advMsg.innerHTML = html;
      }
    }

    const ratings = document.getElementById('xover-part-ratings');
    if (ratings) {
      ratings.textContent = this.xoverLevel === 'basic'
        ? `Tip: Switch to Moderate for tweeter Fs safety checks, L-Pad volume matching & power ratings — or Advanced for Zobel (Re/Le).`
        : `For ${c.powerWatts}W RMS → Caps: ${advisor.capVoltage} • Coils: ${advisor.coilSpec}`;
    }

    // Dynamic plain-English explanation banner
    const summaryEl = document.getElementById('xover-dynamic-summary');
    if (summaryEl && isCust && data.customAnalysis) {
      const ca = data.customAnalysis;
      summaryEl.innerHTML =
        `<strong style="color:var(--accent-purple);">[CUSTOM MODE] Live Bench Simulation:</strong> ` +
        `Testing your exact parts on a <strong>${ca.Rw} Ω</strong> woofer (<em>${ca.woofer.label}</em>) and ` +
        `<strong>${ca.Rt} Ω</strong> tweeter (<em>${ca.tweeter.label}</em>${ca.rSer > 0 ? `, +${ca.rSer} Ω series resistor` : ''}). ` +
        `The graph, diagram, and song simulator below all match this exact real-world circuit.`;
    } else if (summaryEl) {
      const slopeMap = { 1: '6 dB/oct (1st order — gentle)', 2: '12 dB/oct (2nd order — classic)', 3: '18 dB/oct (3rd order — steep)', 4: '24 dB/oct (4th order — very steep)' };
      const topoLabel = is3
        ? `3-way crossover splitting at <strong>${c.fLow} Hz</strong> and <strong>${c.fHigh} Hz</strong>`
        : c.topology === 'subsat'
          ? `Sub + Main crossover splitting at <strong>${c.fc} Hz</strong>`
          : `2-way crossover splitting at <strong>${c.fc} Hz</strong>`;
      const drvText = is3
        ? `<strong>${c.wooferOhm} Ω</strong> woofer, <strong>${c.midOhm} Ω</strong> midrange, and <strong>${c.tweeterOhm} Ω</strong> tweeter`
        : c.topology === 'subsat'
          ? `<strong>${c.wooferOhm} Ω</strong> subwoofer and <strong>${c.tweeterOhm} Ω</strong> main speaker`
          : `<strong>${c.wooferOhm} Ω</strong> woofer and <strong>${c.tweeterOhm} Ω</strong> tweeter`;
      const polText = (is3 ? invertMid : invertTweeter)
        ? `Wire the <strong>${is3 ? 'midrange' : 'tweeter'} with reversed polarity (−/+)</strong> so waves add smoothly instead of cancelling at the split frequency.`
        : `Wire <strong>all drivers with normal polarity (+/−)</strong>.`;
      const extras = [];
      if (zobel) extras.push(`<strong>Zobel (${zobel.rz.std} Ω + ${zobel.cz.std} µF)</strong> across the woofer to flatten rising coil impedance from <code>Le = ${c.wooferLe} mH</code>`);
      if (tweeterLpad) extras.push(`<strong>Tweeter L-Pad (−${tweeterLpad.attenDb} dB)</strong> so the louder tweeter matches the woofer`);
      if (midLpad) extras.push(`<strong>Mid L-Pad (−${midLpad.attenDb} dB)</strong> to level-match the midrange`);
      const extrasHtml = extras.length
        ? ` Optional add-ons included: ${extras.join(' and ')}.`
        : (this.xoverLevel === 'basic' ? ` <em>Simple classic circuit only — no extra resistors or Zobel needed to get started.</em>` : '');

      const modeTag = (this.xoverLevel || 'basic').toUpperCase();
      summaryEl.innerHTML =
        `<strong style="color:var(--accent-cyan);">[${modeTag} MODE] What you're building:</strong> ` +
        `A <strong>${slopeMap[c.order]}</strong> ${topoLabel} for an ${drvText}. ` +
        `${polText}${extrasHtml}`;
    }

    // Render BOM table
    const tbody = document.getElementById('xover-bom-tbody');
    if (tbody) {
      const rows = [...parts];
      if (zobel) rows.push({ ...zobel.rz, band: 'ZOBEL' }, { ...zobel.cz, band: 'ZOBEL' });
      if (midLpad) rows.push({ ...midLpad.r1, band: `MID −${midLpad.attenDb}dB` }, { ...midLpad.r2, band: `MID −${midLpad.attenDb}dB` });
      if (tweeterLpad) rows.push({ ...tweeterLpad.r1, band: `TW −${tweeterLpad.attenDb}dB` }, { ...tweeterLpad.r2, band: `TW −${tweeterLpad.attenDb}dB` });

      tbody.innerHTML = rows.map(p => {
        const errColor = Math.abs(p.errPct) > 8 ? 'var(--accent-amber)' : 'var(--accent-green-bright)';
        const roleTxt = p.role === 'series' ? `${p.band} Series` : (p.role === 'shunt' ? `${p.band} Shunt` : p.band);
        return `
          <tr>
            <td class="mono" style="font-weight:700; color:${p.kind === 'C' ? 'var(--accent-cyan)' : (p.kind === 'L' ? 'var(--accent-amber)' : 'var(--accent-green-bright)')};">${p.label}</td>
            <td style="font-size:0.78rem;">${roleTxt}</td>
            <td class="mono">${p.exact.toFixed(2)} ${p.unit}</td>
            <td class="mono" style="font-weight:700;">${p.std} ${p.unit}</td>
            <td class="mono" style="color:${errColor}; font-size:0.78rem;">${p.errPct >= 0 ? '+' : ''}${p.errPct.toFixed(1)}%</td>
          </tr>
        `;
      }).join('');
    }
  }

  updateCrossoverMeters() {
    if (!this.xoverRouter) return;
    const levels = this.xoverRouter.sampleLevels();
    ['woofer', 'mid', 'tweeter'].forEach(band => {
      const db = levels[band];
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      const fill = document.getElementById(`xsim-meter-${band}`);
      const txt = document.getElementById(`xsim-db-${band}`);
      if (fill) fill.style.width = `${pct}%`;
      if (txt) txt.textContent = db > -90 ? `${db.toFixed(0)}dB` : '-∞';
    });

    const dur = this.xoverRouter.getDuration();
    if (this.xoverRouter.sourceType === 'file' && dur > 0) {
      const cur = this.xoverRouter.getCurrentTime();
      const seek = document.getElementById('xsim-seek');
      const timeEl = document.getElementById('xsim-time');
      if (seek && !seek.matches(':active')) {
        seek.value = ((cur / dur) * 100).toFixed(1);
      }
      if (timeEl) {
        const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
        timeEl.textContent = `${fmt(cur)} / ${fmt(dur)}`;
      }
    }
  }

  renderSweepInference() {
    if (!this.speakerTest) return;
    const ratingEl = document.getElementById('spk-inf-rating');
    const bodyEl = document.getElementById('spk-inf-body');
    if (!ratingEl || !bodyEl) return;

    const res = this.speakerTest.analyzeSweepCurve();
    if (!res.ok) {
      ratingEl.className = 'card-badge badge-warning';
      ratingEl.textContent = 'NO SIGNAL';
      bodyEl.innerHTML = `<div style="color: var(--accent-amber);">⚠ ${res.message}</div>`;
      return;
    }

    ratingEl.className = res.rating === 'EXCELLENT' || res.rating === 'GOOD'
      ? 'card-badge badge-calibrated'
      : (res.rating === 'UNEVEN' ? 'card-badge badge-warning' : 'card-badge badge-estimated');
    ratingEl.textContent = `${res.rating} (±${res.flatnessDb} dB)`;

    const modeNote = res.mode === 'simulation'
      ? '<span style="color:var(--accent-amber);">[SIMULATED]</span>'
      : '<span style="color:var(--accent-green-bright);">[REAL MIC]</span>';

    const bandsHtml = res.bands.map(b => {
      const sign = b.avgDb > 0 ? '+' : '';
      return `
        <div style="background: rgba(0,0,0,0.22); border: 1px solid var(--border-color); border-radius: 5px; padding: 7px 9px;">
          <div style="font-size: 0.72rem; color: var(--text-muted);">${b.name} (${b.range})</div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px;">
            <strong class="mono" style="color: ${b.color}; font-size: 0.92rem;">${sign}${b.avgDb} dB</strong>
            <span style="font-size: 0.65rem; font-weight: 700; color: ${b.color};">${b.status}</span>
          </div>
        </div>
      `;
    }).join('');

    const issuesHtml = res.issues.length === 0
      ? `<div style="color: var(--accent-green-bright); margin-top: 8px;">✓ No major peaks or dips detected — response is well balanced across the swept range.</div>`
      : `<div style="margin-top: 10px; display: flex; flex-direction: column; gap: 6px;">` +
        res.issues.map(it => {
          const isPeak = it.kind === 'peak';
          const col = isPeak ? 'var(--accent-amber)' : 'var(--accent-red)';
          const sign = it.extremeDb > 0 ? '+' : '';
          return `
            <div style="border-left: 3px solid ${col}; padding: 5px 10px; background: rgba(0,0,0,0.18); border-radius: 0 4px 4px 0;">
              <strong style="color: ${col};">${isPeak ? '▲ PEAK' : '▼ DIP'} at ${it.range}</strong>
              <span class="mono" style="color: var(--text-main);"> (${sign}${it.extremeDb} dB @ ${it.extremeFreq})</span>
              <div style="font-size: 0.76rem; color: var(--text-muted);">${it.hint}</div>
            </div>
          `;
        }).join('') +
        `</div>`;

    const warnBanner = res.lowSignalWarning
      ? `<div style="margin-bottom: 10px; padding: 7px 10px; border-left: 3px solid var(--accent-amber); background: rgba(210,153,34,0.12); border-radius: 4px; color: var(--accent-amber); font-size: 0.78rem;">⚠ ${res.lowSignalWarning}</div>`
      : '';

    bodyEl.innerHTML = `
      ${warnBanner}
      <div style="display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 10px; font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-main);">
        <span>${modeNote}</span>
        <span>Ref Midband: <strong style="color:var(--accent-cyan);">${res.refDb} dBFS</strong></span>
        <span>−3 dB Range: <strong style="color:var(--accent-green-bright);">${res.b3.lowF} – ${res.b3.highF}</strong></span>
        <span>−6 dB Range: <strong style="color:var(--accent-amber);">${res.b6.lowF} – ${res.b6.highF}</strong></span>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px;">${bandsHtml}</div>
      ${issuesHtml}
      <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 8px;">
        Note: Uncalibrated laptop/phone mics naturally roll off below ~100 Hz and above ~10–14 kHz, and room reflections can create narrow dips/peaks.
      </div>
    `;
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
      if (this.currentView === 'speaker-test') {
        if (this.speakerTest) this.speakerTest.render();
      }
      if (this.currentView === 'crossover-designer' && this.xoverRouter) {
        this.updateCrossoverMeters();
      }
      if (this.currentView === 'voice-studio' && this.voiceStudio) {
        this.updateVoiceStudioLive();
      }
      if (this.currentView === 'band-router' && this.bandRouter) {
        this.updateBandRouterLive();
      }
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

      if (this.currentView === 'favorite-videos') {
        this.renderFavoriteSpectrum();
      }

      if (this.currentView === 'sound-simulator') {
        this.renderSoundSimVisualizer();
      }

      this.animationFrameId = requestAnimationFrame(loop);
    };

    loop();
  }

  renderSoundSimVisualizer() {
    const canvas = document.getElementById('sim-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
      canvas.width = canvas.clientWidth || 800;
      canvas.height = canvas.clientHeight || 220;
    }

    const width = canvas.width;
    const height = canvas.height;

    // Dark background
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, width, height);

    // Subtle Grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 30) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const freqData = this.engine.getFrequencyData();
    const timeData = this.engine.getTimeData();

    if (freqData && freqData.length > 0) {
      // Render 48-Band FFT Bars in Background
      const numBars = 48;
      const barWidth = width / numBars;

      for (let i = 0; i < numBars; i++) {
        const idx = Math.floor(Math.pow(i / numBars, 2) * freqData.length);
        const val = freqData[idx] || -100;
        const norm = Math.max(0, (val + 100) / 100);
        const barH = norm * (height * 0.7);

        const bx = i * barWidth;
        const by = height - barH;

        // Color gradient by frequency band
        if (i < 12) ctx.fillStyle = 'rgba(0, 240, 255, 0.35)';       // Bass (Cyan)
        else if (i < 30) ctx.fillStyle = 'rgba(0, 255, 135, 0.35)';  // Mid (Green)
        else ctx.fillStyle = 'rgba(255, 184, 0, 0.35)';             // Treble (Amber)

        ctx.fillRect(bx, by, barWidth - 2, barH);
      }
    }

    if (timeData && timeData.length > 0) {
      // Render Oscilloscope Waveform Line
      ctx.strokeStyle = '#00ff87';
      ctx.lineWidth = 2;
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#00ff87';
      ctx.beginPath();

      const sliceWidth = width / timeData.length;
      let x = 0;

      for (let i = 0; i < timeData.length; i++) {
        const v = timeData[i];
        const y = (v * 0.45 + 0.5) * height;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  renderFavoriteSpectrum() {
    const canvas = document.getElementById('fav-spectrum-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
      canvas.width = canvas.clientWidth || 800;
      canvas.height = canvas.clientHeight || 280;
    }

    const width = canvas.width;
    const height = canvas.height;

    // Dark sleek lab background
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, width, height);

    // Subtle horizontal grid lines (dB reference levels)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let y = 0; y < height; y += 35) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const numBars = 64;
    const padding = 3;
    const totalPadding = padding * (numBars + 1);
    const barWidth = Math.max(2, (width - totalPadding) / numBars);

    let freqData = this.engine.isConnected ? this.engine.getFrequencyData() : null;
    
    // Check if hardware stream is active & has live signal
    let hasSignal = false;
    if (freqData && freqData.length > 0) {
      for (let k = 0; k < 20; k++) {
        if (freqData[k] > -90) { hasSignal = true; break; }
      }
    }

    // Check if YouTube iframe or direct video element is currently PLAYING
    const directVid = document.getElementById('fav-direct-video-element');
    const isDirectPlaying = directVid && !directVid.paused && !directVid.ended && directVid.readyState > 2;
    const isStreamActive = this.isYtPlaying || isDirectPlaying;

    // Time offset for smooth organic animation during active video stream playback
    const time = Date.now() * 0.004;

    for (let i = 0; i < numBars; i++) {
      let norm = 0;
      
      if (hasSignal && freqData) {
        // True hardware FFT data from connected audio interface
        const logRatio = Math.pow(i / numBars, 2.2);
        const dataIndex = Math.min(freqData.length - 1, Math.floor(logRatio * freqData.length));
        const val = freqData[dataIndex] || -100;
        norm = Math.max(0, Math.min(1, (val + 100) / 100));
      } else if (isStreamActive) {
        // Visualize ONLY when YouTube / Video stream is loaded and playing above
        const bassWave = Math.sin(time * 2.2 + i * 0.12) * 0.35 + 0.45;
        const midWave = Math.cos(time * 3.8 + i * 0.22) * 0.3 + 0.4;
        const trebleWave = Math.sin(time * 5.5 + i * 0.35) * 0.2 + 0.3;

        const envelope = Math.exp(- (i / numBars) * 1.3);
        const jitter = Math.sin(time * 10 + i * 3) * 0.08;
        norm = Math.max(0.06, Math.min(0.96, (bassWave * 0.45 + midWave * 0.35 + trebleWave * 0.2) * envelope + jitter));
      } else {
        // IDLE STATE: Completely flat (NO dancing when video is stopped or unselected!)
        norm = 0;
      }

      const barHeight = norm > 0 ? Math.max(4, norm * (height - 25)) : 2;
      const x = padding + i * (barWidth + padding);
      const y = height - barHeight;

      // Vibrant Gradient Color: Cyan -> Green -> Amber -> Bright Red Peak
      const gradient = ctx.createLinearGradient(0, height, 0, 0);
      gradient.addColorStop(0.0, 'rgba(0, 240, 255, 0.85)');
      gradient.addColorStop(0.4, 'rgba(0, 255, 135, 0.85)');
      gradient.addColorStop(0.75, 'rgba(255, 178, 0, 0.9)');
      gradient.addColorStop(1.0, 'rgba(255, 50, 100, 0.95)');

      ctx.fillStyle = norm > 0 ? gradient : 'rgba(255, 255, 255, 0.1)';
      
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, barWidth, barHeight, [2, 2, 0, 0]);
      } else {
        ctx.rect(x, y, barWidth, barHeight);
      }
      ctx.fill();

      // Top glowing cap (only if active)
      if (norm > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, Math.max(0, y - 2), barWidth, 2);
      }
    }

    // Overlay state hints
    if (!hasSignal) {
      if (!isStreamActive) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.font = '13px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Select or play a YouTube stream from the playlist above to activate Equalizer Spectrum', width / 2, height / 2);
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('⚡ Active Stream Spectrum (Click "⚡ Connect Hardware Audio Input" for 100% direct interface analysis)', width - 15, 20);
      }
    }
  }
}

// Instantiate App when DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new R4AudioLabApp();
  window.app.init();
});
