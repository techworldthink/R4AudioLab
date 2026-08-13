/**
 * R4 AudioLab THD & Harmonic Analyzer
 * Performs FFT harmonic spectrum extraction (1k fundamental, 2nd, 3rd, 4th, 5th harmonics)
 * and calculates total harmonic distortion (THD) and THD+N accurately.
 */

export class THDAnalyzer {
  static analyzeHarmonics(freqData, sampleRate, fundamentalTargetFreq = 1000) {
    if (!freqData || freqData.length === 0 || !sampleRate) {
      return { reliable: false, message: 'No audio data' };
    }

    const nyquist = sampleRate / 2;
    const binCount = freqData.length;
    const binWidth = nyquist / binCount;

    // 1. Find exact Peak around fundamental target (e.g., 1000 Hz +/- 100 Hz)
    const searchBinStart = Math.floor((fundamentalTargetFreq - 150) / binWidth);
    const searchBinEnd = Math.ceil((fundamentalTargetFreq + 150) / binWidth);

    let maxDb = -999;
    let fundBin = -1;

    for (let i = Math.max(1, searchBinStart); i <= Math.min(binCount - 1, searchBinEnd); i++) {
      if (freqData[i] > maxDb) {
        maxDb = freqData[i];
        fundBin = i;
      }
    }

    // Check if fundamental is above noise floor
    if (maxDb < -60) {
      return {
        reliable: false,
        message: 'Signal level too low for THD measurement (Peak < -60 dBFS)',
        fundFreq: fundBin * binWidth,
        fundDb: maxDb
      };
    }

    const fundamentalFreq = fundBin * binWidth;
    const fundamentalValLinear = Math.pow(10, maxDb / 20);

    // 2. Locate Harmonics (2nd through 5th)
    const harmonics = [];
    let harmonicPowerSum = 0;

    for (let h = 2; h <= 5; h++) {
      const hTargetFreq = fundamentalFreq * h;
      if (hTargetFreq >= nyquist) break;

      const hBin = Math.round(hTargetFreq / binWidth);
      
      // Look around peak +- 2 bins
      let hMaxDb = -999;
      for (let offset = -2; offset <= 2; offset++) {
        const bin = hBin + offset;
        if (bin > 0 && bin < binCount) {
          if (freqData[bin] > hMaxDb) hMaxDb = freqData[bin];
        }
      }

      const hLinear = Math.pow(10, hMaxDb / 20);
      harmonics.push({
        order: h,
        freq: Math.round(hTargetFreq),
        dbFS: hMaxDb,
        relativeDb: hMaxDb - maxDb
      });

      harmonicPowerSum += Math.pow(hLinear, 2);
    }

    // 3. Calculate THD: sqrt(sum(V_h^2)) / V_fundamental
    const thdRatio = Math.sqrt(harmonicPowerSum) / fundamentalValLinear;
    const thdPercent = thdRatio * 100;

    // 4. Calculate THD+N
    // Total Power in Spectrum minus fundamental bin power
    let totalNoisePower = 0;
    for (let i = 1; i < binCount; i++) {
      if (Math.abs(i - fundBin) > 3) { // Exclude fundamental region
        const lin = Math.pow(10, freqData[i] / 20);
        totalNoisePower += Math.pow(lin, 2);
      }
    }
    const thdPlusNRatio = Math.sqrt(harmonicPowerSum + totalNoisePower) / fundamentalValLinear;
    const thdPlusNPercent = thdPlusNRatio * 100;

    const isReliable = maxDb > -45 && (fundamentalValLinear > Math.sqrt(totalNoisePower));

    return {
      reliable: isReliable,
      message: isReliable ? 'Valid Measurement' : 'THD measurement is below the reliable measurement range of the current input setup.',
      fundamental: {
        freq: Math.round(fundamentalFreq),
        dbFS: maxDb
      },
      harmonics: harmonics,
      thdPercent: thdPercent,
      thdDb: 20 * Math.log10(thdRatio),
      thdPlusNPercent: thdPlusNPercent,
      thdPlusNDb: 20 * Math.log10(thdPlusNRatio)
    };
  }
}
