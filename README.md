# R4 AudioLab — Audio Measurement & Amplifier Testing Lab

**by R4Acoustics**

R4 AudioLab is a practical, browser-based laboratory tool designed for audio amplifier creators, electronics hobbyists, DIY audio builders, speaker builders, and audio engineers.

## Features

- **Two-Way Speaker & Acoustic Lab**: Simultaneous signal transmission & microphone acoustic response testing with 4 live visualizers (Source Waveform, Received Waveform, Frequency Response Transfer Curve, and Acoustic FFT Spectrum).
- **Real-Time Oscilloscope**: Time-domain waveform visualizer with freeze capability.
- **Spectrum FFT Analyzer**: Logarithmic frequency spectrum visualizer (20 Hz - 20 kHz) with configurable FFT sizes.
- **Signal Generator**: Synthesizes Sine, Square, Triangle, Sawtooth, White Noise, and Pink Noise.
- **Automated Frequency Response**: Logarithmic frequency sweep generator with -3dB bandwidth calculations.
- **THD & Harmonics Analyzer**: Real-time extraction of fundamental and 2nd - 5th harmonics.
- **Voltage Calibration**: Calibrate audio interface dBFS levels to absolute Vrms readings.
- **Amplifier Test Wizard & History**: Protocol to run test sequences, save measurements to LocalStorage, compare amplifiers, and render print/PDF reports.

## Local Development & Usage

1. Clone or download this repository.
2. Serve the static files using any local HTTP server (e.g. `npx serve` or Python `python -m http.server 8000`).
3. Open the browser and allow microphone / line-in permissions when prompted.

## User Guide & How-To-Use Instructions

### 1. Hardware Connection & Safety Setup (CRITICAL)
> **WARNING**: Never connect a power amplifier output directly to a computer microphone or audio-interface input! High speaker voltages will damage audio equipment. Always use an 8Ω dummy load resistor and an attenuator (-30 dB voltage divider) circuit.

```text
[Amplifier Speaker Posts] ➔ [8Ω Dummy Load + Attenuator Circuit] ➔ [USB Audio Interface Input] ➔ [R4 AudioLab]
```

### 2. Audio Input Connection
1. Select your **USB Audio Interface** or microphone device from the top right dropdown menu.
2. Click **Connect Input** and grant microphone permissions when prompted by your browser.

### 3. Generating Signal Test Tones
1. Go to the **Signal Generator** tab in the sidebar.
2. Select **Sine Wave** (recommended for THD & frequency tests), set frequency to **1 kHz** (or click frequency presets), and level to **-12 dBFS**.
3. Click **Start Generator** to send the audio tone into your amplifier input.

### 4. Taking Measurements
- **Oscilloscope**: Inspect live waveform shapes for clipping or crossover distortion. Use the *Freeze* button to capture waveforms.
- **FFT Analyzer**: Analyze spectral peaks, harmonics, and noise floor from 20 Hz to 20 kHz. Adjust FFT resolution up to 16384 bins.
- **Frequency Response**: Click *Start Frequency Sweep* to run an automated 20 Hz → 20 kHz log sweep.
- **THD Analyzer**: Measures 1 kHz fundamental tone and extracts 2nd, 3rd, 4th, and 5th harmonic distortion percentages.

### 5. Amplifier Wizard & Reports
- Use **Amplifier Wizard** to execute automated measurement sequences.
- View saved tests in **Test History**, compare two amplifier models under **Compare Tests**, and generate print/PDF reports under **Test Reports**.

## GitHub Pages Deployment

R4 AudioLab is designed as a zero-dependency static web application built with vanilla HTML5, CSS3, and ES6+ Web Audio API.

To deploy on GitHub Pages:
1. Push this repository to GitHub.
2. Go to **Settings -> Pages**.
3. Set the source branch to `main` and root directory `/`.
