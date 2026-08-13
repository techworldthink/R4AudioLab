/**
 * R4 AudioLab Auxiliary Analysis Modules
 * Handles Noise & SNR, Clipping Detection, Voltage Calibration, Output Power Calculation,
 * Channel Balance, and Crosstalk testing.
 */

import { StorageManager } from './storage.js';

export class AuxiliaryAnalyzers {
  // --- Clipping Detector ---
  static detectClipping(timeData, threshold = 0.99) {
    if (!timeData || timeData.length === 0) return { detected: false, peakDbFS: -120, clipCount: 0 };

    let peak = 0;
    let clipCount = 0;

    for (let i = 0; i < timeData.length; i++) {
      const absVal = Math.abs(timeData[i]);
      if (absVal > peak) peak = absVal;
      if (absVal >= threshold) clipCount++;
    }

    const peakDbFS = peak > 0 ? 20 * Math.log10(peak) : -120;
    return {
      detected: clipCount > 0,
      peakDbFS: peakDbFS,
      clipCount: clipCount
    };
  }

  // --- RMS and Peak Meters ---
  static calculateMeters(timeData) {
    if (!timeData || timeData.length === 0) {
      return { rmsDbFS: -120, peakDbFS: -120, peakToPeak: 0, crestFactorDb: 0, vRms: null };
    }

    let sumSquares = 0;
    let maxVal = -1;
    let minVal = 1;

    for (let i = 0; i < timeData.length; i++) {
      const v = timeData[i];
      sumSquares += v * v;
      if (v > maxVal) maxVal = v;
      if (v < minVal) minVal = v;
    }

    const rms = Math.sqrt(sumSquares / timeData.length);
    const peak = Math.max(Math.abs(maxVal), Math.abs(minVal));
    const peakToPeak = maxVal - minVal;

    const rmsDbFS = rms > 0 ? 20 * Math.log10(rms) : -120;
    const peakDbFS = peak > 0 ? 20 * Math.log10(peak) : -120;
    const crestFactorDb = peakDbFS - rmsDbFS;

    // Voltage conversion if calibrated
    const calibration = StorageManager.getCalibration();
    let vRms = null;
    if (calibration.isCalibrated && calibration.voltsPerFs) {
      vRms = rms * calibration.voltsPerFs;
    }

    return {
      rmsDbFS: rmsDbFS,
      peakDbFS: peakDbFS,
      peakToPeak: peakToPeak,
      crestFactorDb: crestFactorDb,
      vRms: vRms,
      isCalibrated: calibration.isCalibrated
    };
  }

  // --- Output Power Calculator ---
  static calculateOutputPower(vRms, loadImpedanceOhms) {
    if (!vRms || !loadImpedanceOhms || loadImpedanceOhms <= 0) return 0;
    // P = Vrms^2 / R
    const powerWatts = (vRms * vRms) / loadImpedanceOhms;
    return powerWatts;
  }

  // --- Noise & SNR Analyzer ---
  static analyzeNoiseAndSNR(timeData, freqData) {
    const meters = this.calculateMeters(timeData);
    const signalLevelDb = meters.rmsDbFS;

    // Estimate Noise Floor (Average of lowest bins in FFT)
    let noiseFloorDb = -120;
    if (freqData && freqData.length > 0) {
      const sorted = Array.from(freqData).sort((a, b) => a - b);
      // Take lower 20% average
      const lowerSlice = sorted.slice(0, Math.floor(sorted.length * 0.2));
      const sum = lowerSlice.reduce((acc, val) => acc + val, 0);
      noiseFloorDb = sum / lowerSlice.length;
    }

    const snrDb = signalLevelDb - noiseFloorDb;

    return {
      signalLevelDbFS: signalLevelDb,
      noiseFloorDbFS: noiseFloorDb,
      snrDb: Math.max(0, snrDb)
    };
  }
}
