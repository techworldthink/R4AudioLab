/**
 * R4 AudioLab - Passive Crossover Designer & Cutoff Advisor
 * - Supports 2-Way (Woofer + Tweeter), 3-Way (Woofer + Midrange + Tweeter), and Sub + Satellite
 * - 1st (6 dB/oct), 2nd (12 dB/oct), 3rd (18 dB/oct), 4th (24 dB/oct)
 * - Alignments: Linkwitz-Riley (LR2/LR4), Butterworth (B1/B2/B3/B4), Bessel (Be2/Be3/Be4)
 * - Exact singly-terminated passive ladder formulas + nearest commercial E12/audio values
 * - Auto-generated SVG final connection diagram with labeled component values, Zobel, L-Pad, & polarity
 * - Real-time Cutoff Frequency Advisor (Tweeter Fs safety, Woofer beaming limit, safe overlap zone)
 * - Combined frequency response plot with polarity-inversion phase-null simulation
 */

// Standard commercial film capacitor values (µF) commonly stocked for audio crossovers
const STANDARD_CAPS_UF = [
  0.1, 0.15, 0.22, 0.33, 0.47, 0.56, 0.68, 0.82,
  1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.0, 3.3, 3.9, 4.7, 5.6, 6.2, 6.8, 8.2,
  10, 12, 15, 18, 20, 22, 27, 30, 33, 39, 47, 56, 68, 82,
  100, 120, 150, 180, 220, 270, 330, 470, 680, 1000
];

// Standard commercial audio inductor values (mH)
const STANDARD_INDUCTORS_MH = [
  0.05, 0.08, 0.10, 0.12, 0.15, 0.18, 0.22, 0.25, 0.27, 0.30, 0.33, 0.39,
  0.43, 0.47, 0.50, 0.56, 0.60, 0.68, 0.75, 0.82, 0.90, 1.0, 1.2, 1.5,
  1.8, 2.0, 2.2, 2.5, 2.7, 3.0, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2,
  10, 12, 15, 18, 22, 27, 33
];

// Standard non-inductive resistor values (Ω)
const STANDARD_RESISTORS_OHM = [
  0.5, 0.75, 1.0, 1.2, 1.5, 1.8, 2.0, 2.2, 2.7, 3.0, 3.3, 3.9, 4.7, 5.1, 5.6,
  6.2, 6.8, 7.5, 8.2, 10, 12, 15, 18, 20, 22, 27, 33, 39, 47, 56, 68, 82, 100
];

// Normalized singly-terminated passive LPF ladder prototypes (source Rs=0, load RL=1, ωc=1)
// Series L1 -> Shunt C1 -> [Series L2 -> Shunt C2] -> Load R
// HPF dual: substitute L_i -> C_i = 1 / L_i, C_i -> L_i = 1 / C_i
const PROTOTYPES = {
  1: {
    butterworth: { name: '1st-Order Butterworth (6 dB/oct)', lpf: [1.0], poles: [1], invertTweeter: false, invertMid: false, sumNote: '0°/90° quadrature — flat power sum, normal polarity (+/+).' },
    lr:          { name: '1st-Order Butterworth (LR N/A for 1st)', lpf: [1.0], poles: [1], invertTweeter: false, invertMid: false, sumNote: 'Linkwitz-Riley only exists for even orders (2nd/4th). Using 1st-order Butterworth.' },
    bessel:      { name: '1st-Order Butterworth (Bessel = 1st)', lpf: [1.0], poles: [1], invertTweeter: false, invertMid: false, sumNote: '1st-order Bessel and Butterworth are identical.' }
  },
  2: {
    lr:          { name: '2nd-Order Linkwitz-Riley (LR2, 12 dB/oct)', lpf: [2.0, 0.5], Q: 0.5, invertTweeter: true, invertMid: true, sumNote: '−6 dB at fc. MUST invert tweeter (or mid in 3-way) polarity for flat summed response!' },
    butterworth: { name: '2nd-Order Butterworth (B2, 12 dB/oct)', lpf: [Math.SQRT2, Math.SQRT1_2], Q: Math.SQRT1_2, invertTweeter: true, invertMid: true, sumNote: '−3 dB at fc. Invert tweeter polarity to avoid deep null (+3 dB bump at fc).' },
    bessel:      { name: '2nd-Order Bessel (Be2, 12 dB/oct)', lpf: [Math.sqrt(3), 1 / Math.sqrt(3)], Q: 1 / Math.sqrt(3), invertTweeter: true, invertMid: true, sumNote: 'Smooth phase/transient response. Invert tweeter polarity to eliminate cancellation dip.' }
  },
  3: {
    butterworth: { name: '3rd-Order Butterworth (B3, 18 dB/oct)', lpf: [1.5, 4 / 3, 0.5], invertTweeter: false, invertMid: false, sumNote: '−3 dB at fc. Normal polarity (+/+) gives flat power sum (90° phase shift).' },
    lr:          { name: '3rd-Order Butterworth (LR N/A for 3rd)', lpf: [1.5, 4 / 3, 0.5], invertTweeter: false, invertMid: false, sumNote: 'Linkwitz-Riley is defined for even orders (2nd/4th). Using 3rd-order Butterworth.' },
    bessel:      { name: '3rd-Order Bessel (Be3, 18 dB/oct)', lpf: [1.4631, 0.8427, 0.2926], invertTweeter: false, invertMid: false, sumNote: '−3 dB at fc. Maximally flat group delay with normal polarity (+/+).' }
  },
  4: {
    lr:          { name: '4th-Order Linkwitz-Riley (LR4, 24 dB/oct)', lpf: [1.8856, 1.5910, 0.9428, 0.3536], Q: [Math.SQRT1_2, Math.SQRT1_2], invertTweeter: false, invertMid: false, sumNote: '−6 dB at fc. In-phase (0° difference) — normal polarity (+/+) gives dead-flat sum!' },
    butterworth: { name: '4th-Order Butterworth (B4, 24 dB/oct)', lpf: [1.5307, 1.5772, 1.0824, 0.3827], Q: [0.5412, 1.3066], invertTweeter: false, invertMid: false, sumNote: '−3 dB at fc. Steep rolloff, normal polarity (+/+).' },
    bessel:      { name: '4th-Order Bessel (Be4, 24 dB/oct)', lpf: [1.5012, 0.9781, 0.6127, 0.2114], Q: [0.5219, 0.8055], invertTweeter: false, invertMid: false, sumNote: '−3 dB at fc. Best step response of 4th-order filters.' }
  }
};

export function findNearestStandard(val, table) {
  if (!Number.isFinite(val) || val <= 0) return { std: table[0], errPct: 0 };
  let best = table[0];
  let bestDiff = Math.abs(val - best);
  for (let i = 1; i < table.length; i++) {
    const diff = Math.abs(val - table[i]);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = table[i];
    }
  }
  const errPct = ((best - val) / val) * 100;
  return { std: best, errPct };
}

export class CrossoverDesigner {
  constructor() {
    this.config = {
      topology: '2way',        // '2way' | '3way' | 'subsat'
      order: 2,                // 1 | 2 | 3 | 4
      alignment: 'lr',         // 'lr' | 'butterworth' | 'bessel'
      fc: 3000,                // 2-way / subsat crossover frequency (Hz)
      fLow: 400,               // 3-way woofer/mid crossover (Hz)
      fHigh: 3000,             // 3-way mid/tweeter crossover (Hz)

      // Drivers
      wooferType: 'cone',      // 'sub' | 'cone'
      wooferSize: 6.5,         // inches
      wooferOhm: 8,
      wooferSens: 88,          // dB SPL @ 1W/1m
      wooferRe: 5.6,           // Ω (for Zobel)
      wooferLe: 0.65,          // mH (for Zobel)

      midType: 'cone',
      midSize: 4.0,
      midOhm: 8,
      midSens: 89,

      tweeterType: 'dome',     // 'dome' | 'horn' | 'ribbon'
      tweeterSize: 1.0,
      tweeterOhm: 8,
      tweeterSens: 91,
      tweeterFs: 950,          // Hz

      // Options (default off for Basic mode; auto-enabled in Moderate/Advanced)
      powerWatts: 50,
      enableZobel: false,
      enableLpad: false,
      simulatePolarityFlip: false, // Visually flip tweeter polarity to show phase null
      userInvertTweeter: null      // null = follow alignment recommendation
    };

    // Custom Parts Bench Simulator (test your own C / L / R parts!)
    this.isCustomMode = false;
    this.custom = {
      twUseC1: true,
      twC1: 4.7,       // µF series cap on tweeter
      twUseL1: false,
      twL1: 0.39,      // mH shunt coil on tweeter
      twRser: 0,       // Ω optional series resistor on tweeter
      twInvert: false, // tweeter polarity invert
      wfUseL2: false,
      wfL2: 0.50,      // mH series coil on woofer
      wfUseC2: false,
      wfC2: 4.0        // µF shunt cap on woofer
    };

    this.lastResult = null;
    this.canvas = null;
    this.ctx = null;
    this.svgContainer = null;
  }

  initUI(canvasId = 'xover-response-canvas', svgContainerId = 'xover-schematic-container') {
    this.canvas = document.getElementById(canvasId);
    if (this.canvas) this.ctx = this.canvas.getContext('2d');
    this.svgContainer = document.getElementById(svgContainerId);
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
    this.recalculate();
  }

  resizeCanvas() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(rect.width) || 640;
    const h = 290;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.lastResult) this.drawResponsePlot();
    }
  }

  updateConfig(partial) {
    Object.assign(this.config, partial);
    // Keep 3-way fLow < fHigh with sane separation
    if (this.config.topology === '3way') {
      if (this.config.fLow >= this.config.fHigh - 100) {
        this.config.fHigh = Math.min(12000, this.config.fLow + 400);
      }
    }
    return this.recalculate();
  }

  // ─── Cutoff Frequency Advisor ────────────────────────────────────────────────

  computeAdvisor() {
    const c = this.config;
    const warnings = [];
    const tips = [];

    // Tweeter Fs floor rule
    const fsMultMin = c.order === 1 ? 3.0 : 2.0;
    const fsMultIdeal = c.order === 1 ? 4.0 : 2.5;
    const twMinHz = Math.round(c.tweeterFs * fsMultMin);
    const twIdealHz = Math.round(c.tweeterFs * fsMultIdeal);

    // Tweeter type adjustment
    let twMaxCap = 6000;
    if (c.tweeterType === 'ribbon') twMaxCap = 8000;
    if (c.tweeterType === 'horn') twMaxCap = 4500;

    // Woofer beaming limit: f_beam ≈ 13500 / diameter_in (speed of sound / diameter)
    const wfBeamHz = Math.round(13500 / Math.max(2, c.wooferSize));
    const wfUsableMaxHz = Math.round(wfBeamHz * 1.45); // practical upper limit before severe beaming

    let recommendedFc = 2500;
    let safeMin = 1800;
    let safeMax = 3500;
    let recFLow = 400;
    let recFHigh = 3000;

    if (c.topology === 'subsat') {
      safeMin = 60;
      safeMax = 120;
      recommendedFc = c.wooferSize >= 10 ? 80 : 100;
      const activeFc = c.fc;
      if (activeFc < 50) warnings.push(`Crossover (${activeFc} Hz) is very low — subwoofer may feel disconnected.`);
      if (activeFc > 140) warnings.push(`Crossover (${activeFc} Hz) is high — bass becomes directional/locatable.`);
      tips.push(`Sub + Satellite typically sounds best between 80–100 Hz with a 2nd or 4th order slope.`);
    } else if (c.topology === '3way') {
      const midBeamHz = Math.round(13500 / Math.max(1.5, c.midSize));
      recFLow = Math.max(220, Math.min(800, Math.round(wfBeamHz * 0.45 / 10) * 10));
      const hiLow = Math.max(twMinHz, 2000);
      const hiHigh = Math.min(twMaxCap, Math.round(midBeamHz * 1.15));
      recFHigh = Math.round(((hiLow + Math.max(hiLow + 400, hiHigh)) / 2) / 50) * 50;
      safeMin = twMinHz;
      safeMax = Math.max(twMinHz + 400, hiHigh);

      if (c.fLow > wfBeamHz) {
        warnings.push(`Woofer/Mid split (${c.fLow} Hz) exceeds the ${c.wooferSize}" woofer beaming start (~${wfBeamHz} Hz).`);
      }
      if (c.fHigh < twMinHz) {
        warnings.push(`CRITICAL: Mid/Tweeter split (${c.fHigh} Hz) is below tweeter safety floor (${twMinHz} Hz = ${fsMultMin}×Fs). Risk of distortion or damage!`);
      }
      if (c.fHigh / c.fLow < 4) {
        warnings.push(`Midrange band (${c.fLow}–${c.fHigh} Hz) is narrow (< 2 octaves). Widening it gives smoother vocal cohesion.`);
      }
      tips.push(`For a ${c.wooferSize}" + ${c.midSize}" + ${c.tweeterType}, try fLow ≈ ${recFLow} Hz and fHigh ≈ ${recFHigh} Hz.`);
    } else {
      // 2-Way Woofer + Tweeter
      safeMin = twMinHz;
      safeMax = Math.min(twMaxCap, wfUsableMaxHz);
      if (safeMax <= safeMin) {
        recommendedFc = Math.round(((twMinHz + wfUsableMaxHz) / 2) / 50) * 50;
        warnings.push(`Tight overlap: ${c.wooferSize}" woofer beams around ${wfBeamHz} Hz while tweeter needs ≥${twMinHz} Hz. Consider a 3rd/4th order filter or a 3-way midrange!`);
      } else {
        recommendedFc = Math.round((Math.max(twIdealHz, safeMin) + safeMax) / 2 / 50) * 50;
        recommendedFc = Math.max(safeMin, Math.min(safeMax, recommendedFc));
      }

      if (c.fc < twMinHz) {
        warnings.push(`CRITICAL: ${c.fc} Hz is below tweeter safety floor (${twMinHz} Hz = ${fsMultMin}×Fs of ${c.tweeterFs} Hz). Tweeter may distort or burn out!`);
      } else if (c.fc < twIdealHz) {
        warnings.push(`Caution: ${c.fc} Hz is close to tweeter resonance (ideal ≥ ${twIdealHz} Hz). Higher slope (3rd/4th order) advised.`);
      }

      if (c.fc > wfUsableMaxHz) {
        warnings.push(`Off-axis warning: ${c.fc} Hz is well above the ${c.wooferSize}" woofer beaming limit (~${wfBeamHz} Hz). Sound may narrow off-axis.`);
      } else if (c.fc > wfBeamHz) {
        tips.push(`Woofer starts beaming around ~${wfBeamHz} Hz — crossing at ${c.fc} Hz is common, though slightly lower helps dispersion.`);
      }

      tips.push(`Safe 2-way overlap zone for ${c.wooferSize}" woofer + ${c.tweeterFs} Hz Fs tweeter: ${safeMin}–${Math.max(safeMin, safeMax)} Hz.`);
    }

    // Power / parts recommendation
    let capVoltage = '100V DC (Polypropylene Film)';
    let coilSpec = 'Air-core 18–20 AWG (low distortion)';
    if (c.powerWatts >= 150) {
      capVoltage = '250V–400V DC (Metallized Polypropylene)';
      coilSpec = 'Heavy 14–16 AWG air-core (or laminated iron-core for >2 mH)';
    } else if (c.powerWatts >= 60) {
      capVoltage = '160V–250V DC (Polypropylene Film)';
      coilSpec = '16–18 AWG air-core (or iron-core for bass >3 mH)';
    }

    return {
      twMinHz,
      twIdealHz,
      wfBeamHz,
      wfUsableMaxHz,
      safeMin,
      safeMax,
      recommendedFc,
      recFLow,
      recFHigh,
      warnings,
      tips,
      capVoltage,
      coilSpec
    };
  }

  applySuggestedFrequency() {
    const adv = this.computeAdvisor();
    if (this.config.topology === '3way') {
      this.config.fLow = adv.recFLow;
      this.config.fHigh = adv.recFHigh;
    } else {
      this.config.fc = adv.recommendedFc;
    }
    return this.recalculate();
  }

  // ─── Passive Filter Element Calculations ─────────────────────────────────────

  /**
   * Build Low-Pass ladder elements (L/C alternating starting with series L)
   * Returns array of { label, kind: 'L'|'C', role: 'series'|'shunt', exact, unit, std, errPct }
   */
  _calcLPF(freq, R, prefix = 'L') {
    const proto = PROTOTYPES[this.config.order][this.config.alignment] || PROTOTYPES[2].lr;
    const w = 2 * Math.PI * freq;
    const parts = [];
    proto.lpf.forEach((k, idx) => {
      const isSeriesL = idx % 2 === 0;
      if (isSeriesL) {
        const mH = (k * R / w) * 1000;
        const { std, errPct } = findNearestStandard(mH, STANDARD_INDUCTORS_MH);
        parts.push({
          label: `${prefix}${Math.floor(idx / 2) + 1}`,
          kind: 'L',
          role: 'series',
          band: 'LPF',
          exact: mH,
          unit: 'mH',
          std,
          errPct
        });
      } else {
        const uF = (k / (w * R)) * 1e6;
        const { std, errPct } = findNearestStandard(uF, STANDARD_CAPS_UF);
        parts.push({
          label: `C_${prefix}${Math.floor(idx / 2) + 1}`,
          kind: 'C',
          role: 'shunt',
          band: 'LPF',
          exact: uF,
          unit: 'µF',
          std,
          errPct
        });
      }
    });
    return parts;
  }

  /**
   * Build High-Pass ladder elements (C/L alternating starting with series C)
   * Exact dual of LPF: C_i = 1 / (L_norm * w * R), L_i = R / (C_norm * w)
   */
  _calcHPF(freq, R, prefix = 'H') {
    const proto = PROTOTYPES[this.config.order][this.config.alignment] || PROTOTYPES[2].lr;
    const w = 2 * Math.PI * freq;
    const parts = [];
    proto.lpf.forEach((k, idx) => {
      const isSeriesC = idx % 2 === 0;
      if (isSeriesC) {
        const uF = ((1 / k) / (w * R)) * 1e6;
        const { std, errPct } = findNearestStandard(uF, STANDARD_CAPS_UF);
        parts.push({
          label: `C_${prefix}${Math.floor(idx / 2) + 1}`,
          kind: 'C',
          role: 'series',
          band: 'HPF',
          exact: uF,
          unit: 'µF',
          std,
          errPct
        });
      } else {
        const mH = (((1 / k) * R) / w) * 1000;
        const { std, errPct } = findNearestStandard(mH, STANDARD_INDUCTORS_MH);
        parts.push({
          label: `L_${prefix}${Math.floor(idx / 2) + 1}`,
          kind: 'L',
          role: 'shunt',
          band: 'HPF',
          exact: mH,
          unit: 'mH',
          std,
          errPct
        });
      }
    });
    return parts;
  }

  _calcZobel(re, leMh) {
    if (!re || !leMh || leMh <= 0) return null;
    const rzExact = 1.25 * re;
    const czExact = ((leMh * 1e-3) / (rzExact * rzExact)) * 1e6; // µF
    const rz = findNearestStandard(rzExact, STANDARD_RESISTORS_OHM);
    const cz = findNearestStandard(czExact, STANDARD_CAPS_UF);
    return {
      rz: { label: 'Rz', kind: 'R', role: 'zobel-series', exact: rzExact, unit: 'Ω', std: rz.std, errPct: rz.errPct },
      cz: { label: 'Cz', kind: 'C', role: 'zobel-series', exact: czExact, unit: 'µF', std: cz.std, errPct: cz.errPct }
    };
  }

  _calcLpad(R, attenDb) {
    if (!attenDb || attenDb <= 0.4) return null;
    const ratio = Math.pow(10, attenDb / 20);
    const r1Exact = R * (ratio - 1) / ratio; // Series resistor
    const r2Exact = R / (ratio - 1);         // Parallel resistor
    const r1 = findNearestStandard(r1Exact, STANDARD_RESISTORS_OHM);
    const r2 = findNearestStandard(r2Exact, STANDARD_RESISTORS_OHM);
    return {
      attenDb: Math.round(attenDb * 10) / 10,
      r1: { label: 'R1', kind: 'R', role: 'lpad-series', exact: r1Exact, unit: 'Ω', std: r1.std, errPct: r1.errPct },
      r2: { label: 'R2', kind: 'R', role: 'lpad-shunt', exact: r2Exact, unit: 'Ω', std: r2.std, errPct: r2.errPct }
    };
  }

  /**
   * Analyze user's custom bench parts (exact analog transfer function params + warnings)
   */
  analyzeCustom() {
    const k = this.custom;
    const Rt = Math.max(1, parseFloat(this.config.tweeterOhm) || 8);
    const Rw = Math.max(1, parseFloat(this.config.wooferOhm) || 8);
    const rSer = Math.max(0, parseFloat(k.twRser) || 0);
    const Reff = Rt + rSer;
    const twGainLin = Rt / Reff;
    const twAttenDb = 20 * Math.log10(twGainLin);
    const warnings = [];

    // ── Tweeter HPF branch ──
    const hasC1 = k.twUseC1 && k.twC1 > 0;
    const hasL1 = k.twUseL1 && k.twL1 > 0;
    let tweeter;
    if (hasC1 && hasL1) {
      const C = k.twC1 * 1e-6;
      const L = k.twL1 * 1e-3;
      const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
      const w0 = 2 * Math.PI * f0;
      const q = Reff / (w0 * L);
      tweeter = {
        order: 2, type: 'hp', freq: f0, q,
        gainLin: twGainLin, attenDb: twAttenDb, invert: !!k.twInvert,
        label: `2nd-Order HPF • f₀=${Math.round(f0)} Hz, Q=${q.toFixed(2)}`
      };
      if (q > 0.85) warnings.push(`Tweeter Q=${q.toFixed(2)} is underdamped — expect a resonant peak near ${Math.round(f0)} Hz.`);
    } else if (hasC1) {
      const C = k.twC1 * 1e-6;
      const fc = 1 / (2 * Math.PI * Reff * C);
      tweeter = {
        order: 1, type: 'hp', freq: fc, q: null,
        gainLin: twGainLin, attenDb: twAttenDb, invert: !!k.twInvert,
        label: `1st-Order HPF (Cap only) • fc=${Math.round(fc)} Hz (6 dB/oct)`
      };
    } else if (hasL1) {
      warnings.push('⚠ Shunt L1 on tweeter WITHOUT series C1 shorts bass into your amplifier! Add C1 or turn L1 off.');
      tweeter = {
        order: 0, type: 'hp', freq: 0, q: null,
        gainLin: twGainLin, attenDb: twAttenDb, invert: !!k.twInvert,
        label: 'UNSAFE: L1 shunt with no C1 (simulated as Bypass)'
      };
    } else {
      tweeter = {
        order: 0, type: 'hp', freq: 0, q: null,
        gainLin: twGainLin, attenDb: twAttenDb, invert: !!k.twInvert,
        label: 'Full-Range (Bypass — no tweeter filter!)'
      };
      warnings.push('⚠ No capacitor on tweeter — full bass signal passes through! Keep volume very low on real tweeters.');
    }

    // ── Woofer LPF branch ──
    const hasL2 = k.wfUseL2 && k.wfL2 > 0;
    const hasC2 = k.wfUseC2 && k.wfC2 > 0;
    let woofer;
    if (hasL2 && hasC2) {
      const L = k.wfL2 * 1e-3;
      const C = k.wfC2 * 1e-6;
      const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
      const w0 = 2 * Math.PI * f0;
      const q = Rw / (w0 * L);
      woofer = {
        order: 2, type: 'lp', freq: f0, q,
        gainLin: 1, attenDb: 0, invert: false,
        label: `2nd-Order LPF • f₀=${Math.round(f0)} Hz, Q=${q.toFixed(2)}`
      };
      if (q > 0.85) warnings.push(`Woofer Q=${q.toFixed(2)} is underdamped — expect a resonant hump near ${Math.round(f0)} Hz.`);
    } else if (hasL2) {
      const L = k.wfL2 * 1e-3;
      const fc = Rw / (2 * Math.PI * L);
      woofer = {
        order: 1, type: 'lp', freq: fc, q: null,
        gainLin: 1, attenDb: 0, invert: false,
        label: `1st-Order LPF (Coil only) • fc=${Math.round(fc)} Hz (6 dB/oct)`
      };
    } else if (hasC2) {
      warnings.push('⚠ Shunt C2 on woofer WITHOUT series L2 shorts treble into your amplifier! Add L2 or turn C2 off.');
      woofer = {
        order: 0, type: 'lp', freq: 0, q: null,
        gainLin: 1, attenDb: 0, invert: false,
        label: 'UNSAFE: C2 shunt with no L2 (simulated as Bypass)'
      };
    } else {
      woofer = {
        order: 0, type: 'lp', freq: 0, q: null,
        gainLin: 1, attenDb: 0, invert: false,
        label: 'Full-Range (Bypass — no woofer filter)'
      };
    }

    return { tweeter, woofer, rSer, Rt, Rw, warnings };
  }

  copyCalculatedToCustom() {
    const prev = this.isCustomMode;
    this.isCustomMode = false;
    const calc = this.recalculate();
    const twP = calc.bands?.tweeter?.parts || [];
    const wfP = calc.bands?.woofer?.parts || [];
    const c1 = twP.find(p => p.kind === 'C' && p.role === 'series');
    const l1 = twP.find(p => p.kind === 'L' && p.role === 'shunt');
    const l2 = wfP.find(p => p.kind === 'L' && p.role === 'series');
    const c2 = wfP.find(p => p.kind === 'C' && p.role === 'shunt');

    this.custom = {
      twUseC1: !!c1,
      twC1: c1 ? c1.std : 4.7,
      twUseL1: !!l1,
      twL1: l1 ? l1.std : 0.39,
      twRser: 0,
      twInvert: !!calc.invertTweeter,
      wfUseL2: !!l2,
      wfL2: l2 ? l2.std : 0.5,
      wfUseC2: !!c2,
      wfC2: c2 ? c2.std : 4.0
    };
    this.isCustomMode = prev;
    return this.custom;
  }

  _customTransfer(spec, f) {
    if (spec.order === 0) return [spec.gainLin, 0];
    const r = f / spec.freq;
    const s = spec.type === 'lp' ? [0, r] : [0, -1 / r];
    const coeffs = spec.order === 1 ? [1, 1] : [1, 1 / Math.max(0.1, spec.q), 1];
    const h = this._complexDiv([1, 0], this._evalPoly(coeffs, s));
    return [h[0] * spec.gainLin, h[1] * spec.gainLin];
  }

  recalculate() {
    if (this.isCustomMode) {
      const cust = this.analyzeCustom();
      const twParts = [];
      const wfParts = [];
      if (this.custom.twUseC1 && this.custom.twC1 > 0) {
        twParts.push({ label: 'C1', kind: 'C', role: 'series', band: 'HPF', exact: this.custom.twC1, unit: 'µF', std: this.custom.twC1, errPct: 0 });
      }
      if (this.custom.twUseL1 && this.custom.twL1 > 0) {
        twParts.push({ label: 'L1', kind: 'L', role: 'shunt', band: 'HPF', exact: this.custom.twL1, unit: 'mH', std: this.custom.twL1, errPct: 0 });
      }
      if (this.custom.wfUseL2 && this.custom.wfL2 > 0) {
        wfParts.push({ label: 'L2', kind: 'L', role: 'series', band: 'LPF', exact: this.custom.wfL2, unit: 'mH', std: this.custom.wfL2, errPct: 0 });
      }
      if (this.custom.wfUseC2 && this.custom.wfC2 > 0) {
        wfParts.push({ label: 'C2', kind: 'C', role: 'shunt', band: 'LPF', exact: this.custom.wfC2, unit: 'µF', std: this.custom.wfC2, errPct: 0 });
      }

      const customParts = [...twParts, ...wfParts];
      if (cust.rSer > 0) {
        customParts.push({ label: 'Rser', kind: 'R', role: 'series', band: 'TW PAD', exact: cust.rSer, unit: 'Ω', std: cust.rSer, errPct: 0 });
      }

      this.lastResult = {
        config: { ...this.config },
        isCustom: true,
        customAnalysis: cust,
        proto: { name: 'Custom Bench Crossover', sumNote: 'Simulating your exact custom C / L / R parts and driver impedances.' },
        advisor: this.computeAdvisor(),
        bands: {
          woofer:  { parts: wfParts, freq: Math.round(cust.woofer.freq || 0), ohm: cust.Rw, invert: false },
          tweeter: { parts: twParts, freq: Math.round(cust.tweeter.freq || 0), ohm: cust.Rt, invert: cust.tweeter.invert }
        },
        parts: customParts,
        zobel: null,
        tweeterLpad: null,
        midLpad: null,
        invertTweeter: cust.tweeter.invert,
        invertMid: false
      };

      this.renderSchematicSVG();
      this.drawResponsePlot();
      return this.lastResult;
    }

    const c = this.config;
    const proto = PROTOTYPES[c.order][c.alignment] || PROTOTYPES[2].lr;
    const advisor = this.computeAdvisor();

    const invertTweeter = c.userInvertTweeter !== null ? c.userInvertTweeter : proto.invertTweeter;
    const invertMid = proto.invertMid;

    let parts = [];
    let bands = {};
    let zobel = null;
    let tweeterLpad = null;
    let midLpad = null;

    if (c.topology === '3way') {
      const wfParts = this._calcLPF(c.fLow, c.wooferOhm, 'W');
      const midHpParts = this._calcHPF(c.fLow, c.midOhm, 'MH');
      const midLpParts = this._calcLPF(c.fHigh, c.midOhm, 'ML');
      const twParts = this._calcHPF(c.fHigh, c.tweeterOhm, 'T');

      // Assign clean readable labels matching classic schematics
      wfParts.forEach((p, i) => p.label = p.kind === 'L' ? `LW${Math.floor(i / 2) + 1}` : `CW${Math.floor(i / 2) + 1}`);
      midHpParts.forEach((p, i) => p.label = p.kind === 'C' ? `CMH${Math.floor(i / 2) + 1}` : `LMH${Math.floor(i / 2) + 1}`);
      midLpParts.forEach((p, i) => p.label = p.kind === 'L' ? `LML${Math.floor(i / 2) + 1}` : `CML${Math.floor(i / 2) + 1}`);
      twParts.forEach((p, i) => p.label = p.kind === 'C' ? `CT${Math.floor(i / 2) + 1}` : `LT${Math.floor(i / 2) + 1}`);

      bands = {
        woofer: { parts: wfParts, freq: c.fLow, ohm: c.wooferOhm, invert: false },
        mid:    { hpParts: midHpParts, lpParts: midLpParts, fLow: c.fLow, fHigh: c.fHigh, ohm: c.midOhm, invert: invertMid },
        tweeter:{ parts: twParts, freq: c.fHigh, ohm: c.tweeterOhm, invert: false }
      };
      parts = [...wfParts, ...midHpParts, ...midLpParts, ...twParts];

      // Match louder drivers down to the quietest driver
      const targetSens = Math.min(c.wooferSens, c.midSens, c.tweeterSens);
      if (c.enableLpad) {
        if (c.midSens - targetSens > 0.5) midLpad = this._calcLpad(c.midOhm, c.midSens - targetSens);
        if (c.tweeterSens - targetSens > 0.5) tweeterLpad = this._calcLpad(c.tweeterOhm, c.tweeterSens - targetSens);
      }
    } else {
      // 2-Way or Sub + Satellite
      const wfParts = this._calcLPF(c.fc, c.wooferOhm, 'W');
      const twParts = this._calcHPF(c.fc, c.tweeterOhm, 'T');

      // Match the exact naming style from classic 2-way schematic (C1, L1 on HF; L2, C2 on LF)
      if (c.order === 2) {
        twParts[0].label = 'C1';
        twParts[1].label = 'L1';
        wfParts[0].label = 'L2';
        wfParts[1].label = 'C2';
      } else {
        twParts.forEach((p, i) => p.label = p.kind === 'C' ? `CH${Math.floor(i / 2) + 1}` : `LH${Math.floor(i / 2) + 1}`);
        wfParts.forEach((p, i) => p.label = p.kind === 'L' ? `LL${Math.floor(i / 2) + 1}` : `CL${Math.floor(i / 2) + 1}`);
      }

      bands = {
        woofer:  { parts: wfParts, freq: c.fc, ohm: c.wooferOhm, invert: false },
        tweeter: { parts: twParts, freq: c.fc, ohm: c.tweeterOhm, invert: invertTweeter }
      };
      parts = [...twParts, ...wfParts];

      if (c.enableLpad && c.tweeterSens > c.wooferSens + 0.5) {
        tweeterLpad = this._calcLpad(c.tweeterOhm, c.tweeterSens - c.wooferSens);
      }
    }

    if (c.enableZobel) {
      zobel = this._calcZobel(c.wooferRe, c.wooferLe);
    }

    this.lastResult = {
      config: { ...c },
      proto,
      advisor,
      bands,
      parts,
      zobel,
      tweeterLpad,
      midLpad,
      invertTweeter,
      invertMid
    };

    this.renderSchematicSVG();
    this.drawResponsePlot();
    return this.lastResult;
  }

  // ─── Complex Transfer Function Evaluator (exact match to active/passive math) ─

  _complexMul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
  _complexDiv(a, b) {
    const d = b[0] * b[0] + b[1] * b[1] || 1e-30;
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  }
  _complexAdd(a, b) { return [a[0] + b[0], a[1] + b[1]]; }

  _evalPoly(coeffsDesc, s) {
    // Horner evaluation for descending powers of s
    let acc = [0, 0];
    for (const k of coeffsDesc) {
      acc = this._complexAdd(this._complexMul(acc, s), [k, 0]);
    }
    return acc;
  }

  _filterTransfer(type, order, align, f, fc) {
    // Exact normalized analog transfer function H(j*w/wc)
    const r = f / fc;
    const s = type === 'lp' ? [0, r] : [0, -1 / r]; // HP is exact s -> 1/s transform

    // Normalized denominator coefficients matching our PROTOTYPES
    let coeffs;
    if (order === 1) {
      coeffs = [1, 1];
    } else if (order === 2) {
      const q = align === 'lr' ? 0.5 : (align === 'bessel' ? 1 / Math.sqrt(3) : Math.SQRT1_2);
      coeffs = [1, 1 / q, 1];
    } else if (order === 3) {
      coeffs = align === 'bessel' ? [0.3608, 1.2330, 1.7557, 1] : [1, 2, 2, 1];
    } else {
      if (align === 'lr') coeffs = [1, 2.8284, 4.0, 2.8284, 1];
      else if (align === 'bessel') coeffs = [0.1902, 0.8997, 1.9151, 2.1139, 1];
      else coeffs = [1, 2.6131, 3.4142, 2.6131, 1];
    }

    return this._complexDiv([1, 0], this._evalPoly(coeffs, s));
  }

  // ─── Frequency Response Plot (Canvas) ────────────────────────────────────────

  drawResponsePlot() {
    if (!this.canvas || !this.ctx || !this.lastResult) return;
    const { config: c, bands, invertTweeter, invertMid } = this.lastResult;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    const padL = 48, padR = 20, padT = 28, padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.fillStyle = '#06090e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b0f16';
    ctx.fillRect(padL, padT, plotW, plotH);
    ctx.strokeStyle = '#1b2432';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);

    const minF = 20, maxF = 20000;
    const logMin = Math.log10(minF), logMax = Math.log10(maxF);
    const fToX = (f) => padL + ((Math.log10(f) - logMin) / (logMax - logMin)) * plotW;

    const minDb = -30, maxDb = 6;
    const dbToY = (db) => padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * plotH;

    // Grid: Frequency
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => {
      const x = fToX(f);
      ctx.strokeStyle = '#141d28';
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
      ctx.fillStyle = '#6b7a90';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, padT + plotH + 15);
    });

    // Grid: dB
    ctx.textAlign = 'right';
    [6, 0, -3, -6, -12, -18, -24, -30].forEach(db => {
      const y = dbToY(db);
      ctx.strokeStyle = db === 0 ? '#304054' : (db === -6 || db === -3 ? '#1e2c3e' : '#131b26');
      ctx.setLineDash(db === 0 ? [] : [2, 3]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = db === 0 ? '#e6edf3' : '#6b7a90';
      ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padL - 6, y + 3);
    });

    // Safe overlap zone highlight for 2-way (calculated mode only)
    const adv = this.lastResult.advisor;
    if (!this.lastResult.isCustom && adv.safeMax > adv.safeMin && c.topology !== '3way') {
      const x1 = fToX(Math.max(minF, adv.safeMin));
      const x2 = fToX(Math.min(maxF, adv.safeMax));
      ctx.fillStyle = 'rgba(63, 185, 80, 0.08)';
      ctx.fillRect(x1, padT, x2 - x1, plotH);
    }

    // Evaluate curve points
    const samples = 240;
    const lpPts = [], bpPts = [], hpPts = [], sumPts = [], flipSumPts = [];
    const effInvertTw = c.simulatePolarityFlip ? !invertTweeter : invertTweeter;

    for (let i = 0; i <= samples; i++) {
      const f = minF * Math.pow(maxF / minF, i / samples);
      const x = fToX(f);

      if (this.lastResult.isCustom) {
        const ca = this.lastResult.customAnalysis;
        const hW = this._customTransfer(ca.woofer, f);
        const hTraw = this._customTransfer(ca.tweeter, f);
        const hT = ca.tweeter.invert ? [-hTraw[0], -hTraw[1]] : hTraw;
        const sum = this._complexAdd(hW, hT);
        lpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hW[0], hW[1]) + 1e-6))]);
        hpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hT[0], hT[1]) + 1e-6))]);
        sumPts.push([x, dbToY(20 * Math.log10(Math.hypot(sum[0], sum[1]) + 1e-6))]);
      } else if (c.topology === '3way') {
        const hW = this._filterTransfer('lp', c.order, c.alignment, f, c.fLow);
        const hM1 = this._filterTransfer('hp', c.order, c.alignment, f, c.fLow);
        const hM2 = this._filterTransfer('lp', c.order, c.alignment, f, c.fHigh);
        const hMraw = this._complexMul(hM1, hM2);
        const hM = invertMid ? [-hMraw[0], -hMraw[1]] : hMraw;
        const hT = this._filterTransfer('hp', c.order, c.alignment, f, c.fHigh);

        const sum = this._complexAdd(this._complexAdd(hW, hM), hT);
        const sumFlip = this._complexAdd(this._complexAdd(hW, [-hM[0], -hM[1]]), hT);

        lpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hW[0], hW[1]) + 1e-6))]);
        bpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hM[0], hM[1]) + 1e-6))]);
        hpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hT[0], hT[1]) + 1e-6))]);
        sumPts.push([x, dbToY(20 * Math.log10(Math.hypot(sum[0], sum[1]) + 1e-6))]);
        flipSumPts.push([x, dbToY(20 * Math.log10(Math.hypot(sumFlip[0], sumFlip[1]) + 1e-6))]);
      } else {
        const hW = this._filterTransfer('lp', c.order, c.alignment, f, c.fc);
        const hTraw = this._filterTransfer('hp', c.order, c.alignment, f, c.fc);
        const hT = effInvertTw ? [-hTraw[0], -hTraw[1]] : hTraw;
        const hTopp = effInvertTw ? hTraw : [-hTraw[0], -hTraw[1]];

        const sum = this._complexAdd(hW, hT);
        const sumOpp = this._complexAdd(hW, hTopp);

        lpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hW[0], hW[1]) + 1e-6))]);
        hpPts.push([x, dbToY(20 * Math.log10(Math.hypot(hT[0], hT[1]) + 1e-6))]);
        sumPts.push([x, dbToY(20 * Math.log10(Math.hypot(sum[0], sum[1]) + 1e-6))]);
        flipSumPts.push([x, dbToY(20 * Math.log10(Math.hypot(sumOpp[0], sumOpp[1]) + 1e-6))]);
      }
    }

    const strokeCurve = (pts, color, width = 2, dash = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
    };

    // Crossover frequency marker(s)
    const drawMarker = (freq, label) => {
      const mx = fToX(freq);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(mx, padT); ctx.lineTo(mx, padT + plotH); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e6edf3';
      ctx.textAlign = 'center';
      ctx.fillText(label, mx, padT - 8);
    };

    if (this.lastResult.isCustom) {
      const ca = this.lastResult.customAnalysis;
      if (ca.woofer.freq > 20) drawMarker(Math.round(ca.woofer.freq), `WF: ${Math.round(ca.woofer.freq)}Hz`);
      if (ca.tweeter.freq > 20) drawMarker(Math.round(ca.tweeter.freq), `TW: ${Math.round(ca.tweeter.freq)}Hz`);
    } else if (c.topology === '3way') {
      drawMarker(c.fLow, `fLow: ${c.fLow}Hz`);
      drawMarker(c.fHigh, `fHigh: ${c.fHigh}Hz`);
    } else {
      drawMarker(c.fc, `fc: ${c.fc} Hz`);
    }

    // Plot curves
    if (c.simulatePolarityFlip) {
      strokeCurve(flipSumPts, '#f8514955', 1.4, [3, 3]);
    }
    strokeCurve(lpPts, '#00f0ff', 2.2);
    if (bpPts.length) strokeCurve(bpPts, '#a371f7', 2.2);
    strokeCurve(hpPts, '#ffaa00', 2.2);
    strokeCurve(sumPts, c.simulatePolarityFlip ? '#f85149' : '#3fb950', 2.5);

    // Legend
    ctx.textAlign = 'left';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#00f0ff'; ctx.fillText('— Woofer (LPF)', padL + 10, padT + 16);
    if (c.topology === '3way') {
      ctx.fillStyle = '#a371f7'; ctx.fillText('— Mid (BPF)', padL + 105, padT + 16);
      ctx.fillStyle = '#ffaa00'; ctx.fillText('— Tweeter (HPF)', padL + 180, padT + 16);
      ctx.fillStyle = '#3fb950'; ctx.fillText('— Summed Total', padL + 275, padT + 16);
    } else {
      ctx.fillStyle = '#ffaa00'; ctx.fillText('— Tweeter (HPF)', padL + 105, padT + 16);
      ctx.fillStyle = c.simulatePolarityFlip ? '#f85149' : '#3fb950';
      ctx.fillText(c.simulatePolarityFlip ? '— Summed (POLARITY FLIPPED!)' : '— Summed Total', padL + 205, padT + 16);
    }
  }

  // ─── Auto-Generated SVG Final Connection Diagram ────────────────────────────

  _svgCapH(x, y, label, val) {
    return `
      <line x1="${x}" y1="${y}" x2="${x + 14}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <line x1="${x + 14}" y1="${y - 12}" x2="${x + 14}" y2="${y + 12}" stroke="#00f0ff" stroke-width="2.5"/>
      <line x1="${x + 22}" y1="${y - 12}" x2="${x + 22}" y2="${y + 12}" stroke="#00f0ff" stroke-width="2.5"/>
      <line x1="${x + 22}" y1="${y}" x2="${x + 36}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${x + 18}" y="${y - 18}" fill="#00f0ff" font-size="11" font-family="JetBrains Mono, monospace" text-anchor="middle" font-weight="700">${label}</text>
      <text x="${x + 18}" y="${y + 26}" fill="#e6edf3" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="middle">${val}</text>
    `;
  }

  _svgCapV(x, y, label, val, side = 'right') {
    const tx = side === 'right' ? x + 16 : x - 16;
    const anchor = side === 'right' ? 'start' : 'end';
    return `
      <line x1="${x}" y1="${y}" x2="${x}" y2="${y + 16}" stroke="#e6edf3" stroke-width="2"/>
      <line x1="${x - 12}" y1="${y + 16}" x2="${x + 12}" y2="${y + 16}" stroke="#00f0ff" stroke-width="2.5"/>
      <line x1="${x - 12}" y1="${y + 24}" x2="${x + 12}" y2="${y + 24}" stroke="#00f0ff" stroke-width="2.5"/>
      <line x1="${x}" y1="${y + 24}" x2="${x}" y2="${y + 40}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${tx}" y="${y + 18}" fill="#00f0ff" font-size="11" font-family="JetBrains Mono, monospace" text-anchor="${anchor}" font-weight="700">${label}</text>
      <text x="${tx}" y="${y + 31}" fill="#e6edf3" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="${anchor}">${val}</text>
    `;
  }

  _svgIndH(x, y, label, val) {
    return `
      <line x1="${x}" y1="${y}" x2="${x + 6}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <path d="M ${x + 6} ${y} a 5 6 0 0 1 10 0 a 5 6 0 0 1 10 0 a 5 6 0 0 1 10 0 a 5 6 0 0 1 10 0" fill="none" stroke="#ffaa00" stroke-width="2.4"/>
      <line x1="${x + 46}" y1="${y}" x2="${x + 52}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${x + 26}" y="${y - 14}" fill="#ffaa00" font-size="11" font-family="JetBrains Mono, monospace" text-anchor="middle" font-weight="700">${label}</text>
      <text x="${x + 26}" y="${y + 18}" fill="#e6edf3" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="middle">${val}</text>
    `;
  }

  _svgIndV(x, y, label, val, side = 'right') {
    const tx = side === 'right' ? x + 14 : x - 14;
    const anchor = side === 'right' ? 'start' : 'end';
    return `
      <line x1="${x}" y1="${y}" x2="${x}" y2="${y + 5}" stroke="#e6edf3" stroke-width="2"/>
      <path d="M ${x} ${y + 5} a 6 4 0 0 1 0 8 a 6 4 0 0 1 0 8 a 6 4 0 0 1 0 8 a 6 4 0 0 1 0 8" fill="none" stroke="#ffaa00" stroke-width="2.4"/>
      <line x1="${x}" y1="${y + 37}" x2="${x}" y2="${y + 42}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${tx}" y="${y + 18}" fill="#ffaa00" font-size="11" font-family="JetBrains Mono, monospace" text-anchor="${anchor}" font-weight="700">${label}</text>
      <text x="${tx}" y="${y + 31}" fill="#e6edf3" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="${anchor}">${val}</text>
    `;
  }

  _svgResH(x, y, label, val) {
    return `
      <line x1="${x}" y1="${y}" x2="${x + 8}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <rect x="${x + 8}" y="${y - 6}" width="32" height="12" rx="2" fill="#0d1117" stroke="#3fb950" stroke-width="2"/>
      <line x1="${x + 40}" y1="${y}" x2="${x + 48}" y2="${y}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${x + 24}" y="${y - 11}" fill="#3fb950" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="middle" font-weight="700">${label}</text>
      <text x="${x + 24}" y="${y + 19}" fill="#e6edf3" font-size="9.5" font-family="JetBrains Mono, monospace" text-anchor="middle">${val}</text>
    `;
  }

  _svgResV(x, y, label, val, side = 'right') {
    const tx = side === 'right' ? x + 12 : x - 12;
    const anchor = side === 'right' ? 'start' : 'end';
    return `
      <line x1="${x}" y1="${y}" x2="${x}" y2="${y + 7}" stroke="#e6edf3" stroke-width="2"/>
      <rect x="${x - 6}" y="${y + 7}" width="12" height="28" rx="2" fill="#0d1117" stroke="#3fb950" stroke-width="2"/>
      <line x1="${x}" y1="${y + 35}" x2="${x}" y2="${y + 42}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${tx}" y="${y + 18}" fill="#3fb950" font-size="10" font-family="JetBrains Mono, monospace" text-anchor="${anchor}" font-weight="700">${label}</text>
      <text x="${tx}" y="${y + 31}" fill="#e6edf3" font-size="9.5" font-family="JetBrains Mono, monospace" text-anchor="${anchor}">${val}</text>
    `;
  }

  _svgDriver(x, topY, botY, title, ohmLabel, invert = false, color = '#00f0ff') {
    const midY = (topY + botY) / 2;
    const topSign = invert ? '−' : '+';
    const botSign = invert ? '+' : '−';
    const signColor = invert ? '#f85149' : '#3fb950';
    return `
      <rect x="${x}" y="${midY - 24}" width="26" height="48" rx="3" fill="#161b22" stroke="${color}" stroke-width="2"/>
      <polygon points="${x + 26},${midY - 16} ${x + 48},${midY - 30} ${x + 48},${midY + 30} ${x + 26},${midY + 16}" fill="#0b1018" stroke="${color}" stroke-width="2"/>
      <line x1="${x}" y1="${topY}" x2="${x}" y2="${midY - 24}" stroke="#e6edf3" stroke-width="2"/>
      <line x1="${x}" y1="${midY + 24}" x2="${x}" y2="${botY}" stroke="#e6edf3" stroke-width="2"/>
      <text x="${x - 10}" y="${topY + 14}" fill="${signColor}" font-size="13" font-family="JetBrains Mono, monospace" font-weight="700" text-anchor="end">${topSign}</text>
      <text x="${x - 10}" y="${botY - 6}" fill="${signColor}" font-size="13" font-family="JetBrains Mono, monospace" font-weight="700" text-anchor="end">${botSign}</text>
      <text x="${x + 58}" y="${midY - 4}" fill="#e6edf3" font-size="12" font-family="Inter, sans-serif" font-weight="600">${title}</text>
      <text x="${x + 58}" y="${midY + 12}" fill="${color}" font-size="10.5" font-family="JetBrains Mono, monospace">${ohmLabel}</text>
      ${invert ? `<text x="${x + 58}" y="${midY + 26}" fill="#f85149" font-size="9.5" font-family="JetBrains Mono, monospace" font-weight="700">⚠ INVERT POLARITY</text>` : ''}
    `;
  }

  _svgBranch(parts, startX, topY, botY, lpad, zobel, driverInfo) {
    let out = '';
    let x = startX;
    const h = botY - topY;
    const shuntY = topY + (h - 42) / 2;

    parts.forEach((p, idx) => {
      const valStr = `${p.std}${p.unit}`;
      if (p.role === 'series') {
        if (p.kind === 'C') {
          out += this._svgCapH(x, topY, p.label, valStr);
          x += 36;
        } else if (p.kind === 'R') {
          out += this._svgResH(x, topY, p.label, valStr);
          x += 48;
        } else {
          out += this._svgIndH(x, topY, p.label, valStr);
          x += 52;
        }
        // spacing
        out += `<line x1="${x}" y1="${topY}" x2="${x + 36}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;
        x += 36;
      } else {
        // shunt component between topY and botY
        out += `<circle cx="${x}" cy="${topY}" r="3" fill="#e6edf3"/>`;
        out += `<circle cx="${x}" cy="${botY}" r="3" fill="#e6edf3"/>`;
        out += `<line x1="${x}" y1="${topY}" x2="${x}" y2="${shuntY}" stroke="#e6edf3" stroke-width="2"/>`;
        out += p.kind === 'L'
          ? this._svgIndV(x, shuntY, p.label, valStr, 'right')
          : this._svgCapV(x, shuntY, p.label, valStr, 'right');
        out += `<line x1="${x}" y1="${shuntY + 42}" x2="${x}" y2="${botY}" stroke="#e6edf3" stroke-width="2"/>`;
        const step = 62;
        out += `<line x1="${x}" y1="${topY}" x2="${x + step}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;
        x += step;
      }
    });

    // Optional Zobel network across woofer
    if (zobel) {
      out += `<circle cx="${x}" cy="${topY}" r="3" fill="#3fb950"/>`;
      out += `<circle cx="${x}" cy="${botY}" r="3" fill="#3fb950"/>`;
      const rY = topY + 8;
      const cY = botY - 48;
      out += `<line x1="${x}" y1="${topY}" x2="${x}" y2="${rY}" stroke="#e6edf3" stroke-width="1.6"/>`;
      out += this._svgResV(x, rY, 'Rz', `${zobel.rz.std}Ω`, 'right');
      out += `<line x1="${x}" y1="${rY + 42}" x2="${x}" y2="${cY}" stroke="#e6edf3" stroke-width="1.6"/>`;
      out += this._svgCapV(x, cY, 'Cz', `${zobel.cz.std}µF`, 'right');
      out += `<line x1="${x}" y1="${cY + 40}" x2="${x}" y2="${botY}" stroke="#e6edf3" stroke-width="1.6"/>`;
      out += `<text x="${x}" y="${botY + 14}" fill="#3fb950" font-size="9" font-family="JetBrains Mono, monospace" text-anchor="middle">ZOBEL</text>`;
      out += `<line x1="${x}" y1="${topY}" x2="${x + 70}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;
      x += 70;
    }

    // Optional L-Pad attenuator
    if (lpad) {
      out += this._svgResH(x, topY, 'R1', `${lpad.r1.std}Ω`);
      x += 48;
      out += `<line x1="${x}" y1="${topY}" x2="${x + 20}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;
      x += 20;
      out += `<circle cx="${x}" cy="${topY}" r="3" fill="#3fb950"/>`;
      out += `<circle cx="${x}" cy="${botY}" r="3" fill="#3fb950"/>`;
      out += `<line x1="${x}" y1="${topY}" x2="${x}" y2="${shuntY}" stroke="#e6edf3" stroke-width="1.6"/>`;
      out += this._svgResV(x, shuntY, 'R2', `${lpad.r2.std}Ω`, 'right');
      out += `<line x1="${x}" y1="${shuntY + 42}" x2="${x}" y2="${botY}" stroke="#e6edf3" stroke-width="1.6"/>`;
      out += `<text x="${x}" y="${botY + 14}" fill="#3fb950" font-size="9" font-family="JetBrains Mono, monospace" text-anchor="middle">L-PAD (−${lpad.attenDb}dB)</text>`;
      out += `<line x1="${x}" y1="${topY}" x2="${x + 68}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;
      x += 68;
    }

    // Complete bottom ground return rail
    out += `<line x1="${startX}" y1="${botY}" x2="${x + 22}" y2="${botY}" stroke="#e6edf3" stroke-width="2"/>`;
    out += `<line x1="${x}" y1="${topY}" x2="${x + 22}" y2="${topY}" stroke="#e6edf3" stroke-width="2"/>`;

    // Driver symbol
    out += this._svgDriver(x + 22, topY, botY, driverInfo.title, driverInfo.ohmLabel, driverInfo.invert, driverInfo.color);

    return { svg: out, maxX: x + 175 };
  }

  renderSchematicSVG() {
    if (!this.svgContainer || !this.lastResult) return;
    const { config: c, bands, zobel, tweeterLpad, midLpad, proto } = this.lastResult;

    const is3 = !this.lastResult.isCustom && c.topology === '3way';
    const busX = 82;
    let branches = '';
    let maxW = 740;
    let height = is3 ? 470 : 320;

    if (this.lastResult.isCustom) {
      const ca = this.lastResult.customAnalysis;
      const twExtra = ca.rSer > 0
        ? [{ label: 'Rser', kind: 'R', role: 'series', std: ca.rSer, unit: 'Ω' }]
        : [];
      const twParts = [...twExtra, ...bands.tweeter.parts];
      const twLabel = ca.tweeter.order === 0
        ? 'Tweeter (BYPASS)'
        : `Tweeter (${ca.tweeter.order === 1 ? '1st' : '2nd'} @ ${Math.round(ca.tweeter.freq)}Hz)`;
      const wfLabel = ca.woofer.order === 0
        ? 'Woofer (FULL-RANGE)'
        : `Woofer (${ca.woofer.order === 1 ? '1st' : '2nd'} @ ${Math.round(ca.woofer.freq)}Hz)`;

      const twB = this._svgBranch(twParts, busX, 50, 156, null, null, {
        title: twLabel, ohmLabel: `${c.tweeterOhm} Ω`, invert: bands.tweeter.invert, color: '#ffaa00'
      });
      const wfB = this._svgBranch(bands.woofer.parts, busX, 198, 304, null, null, {
        title: wfLabel, ohmLabel: `${c.wooferOhm} Ω`, invert: false, color: '#00f0ff'
      });
      branches = twB.svg + wfB.svg;
      maxW = Math.max(740, twB.maxX, wfB.maxX);
    } else if (is3) {
      const twB = this._svgBranch(bands.tweeter.parts, busX, 46, 152, tweeterLpad, null, {
        title: `Tweeter (HPF ≥${c.fHigh}Hz)`, ohmLabel: `${c.tweeterOhm} Ω`, invert: false, color: '#ffaa00'
      });
      const midParts = [...bands.mid.hpParts, ...bands.mid.lpParts];
      const midB = this._svgBranch(midParts, busX, 196, 302, midLpad, null, {
        title: `Midrange (${c.fLow}–${c.fHigh}Hz)`, ohmLabel: `${c.midOhm} Ω`, invert: bands.mid.invert, color: '#a371f7'
      });
      const wfB = this._svgBranch(bands.woofer.parts, busX, 346, 452, null, zobel, {
        title: `Woofer (LPF ≤${c.fLow}Hz)`, ohmLabel: `${c.wooferOhm} Ω`, invert: false, color: '#00f0ff'
      });
      branches = twB.svg + midB.svg + wfB.svg;
      maxW = Math.max(760, twB.maxX, midB.maxX, wfB.maxX);
    } else {
      const hfTitle = c.topology === 'subsat' ? `Main Speaker (HPF ≥${c.fc}Hz)` : `Tweeter (HF ≥${c.fc}Hz)`;
      const lfTitle = c.topology === 'subsat' ? `Subwoofer (LPF ≤${c.fc}Hz)` : `Woofer (LF ≤${c.fc}Hz)`;

      const twB = this._svgBranch(bands.tweeter.parts, busX, 50, 156, tweeterLpad, null, {
        title: hfTitle, ohmLabel: `${c.tweeterOhm} Ω`, invert: bands.tweeter.invert, color: '#ffaa00'
      });
      const wfB = this._svgBranch(bands.woofer.parts, busX, 198, 304, null, zobel, {
        title: lfTitle, ohmLabel: `${c.wooferOhm} Ω`, invert: false, color: '#00f0ff'
      });
      branches = twB.svg + wfB.svg;
      maxW = Math.max(740, twB.maxX, wfB.maxX);
    }

    const firstTop = is3 ? 46 : 50;
    const lastTop = is3 ? 346 : 198;
    const firstBot = is3 ? 152 : 156;
    const lastBot = is3 ? 452 : 304;
    const gndBusX = busX - 24;

    const svg = `
      <svg viewBox="0 0 ${maxW} ${height}" width="100%" style="max-height:${height}px; background:#06090e; border-radius:6px; border:1px solid #1b2432;">
        <text x="16" y="22" fill="#8b949e" font-size="11" font-family="JetBrains Mono, monospace">
          FINAL CONNECTION DIAGRAM — ${proto.name.toUpperCase()} (STANDARD COMMERCIAL VALUES)
        </text>
        <!-- VIN (+) input terminal and rail -->
        <text x="12" y="${firstTop + 4}" fill="#00f0ff" font-size="12" font-family="JetBrains Mono, monospace" font-weight="700">AMP +</text>
        <circle cx="62" cy="${firstTop}" r="4" fill="#00f0ff"/>
        <line x1="62" y1="${firstTop}" x2="${busX}" y2="${firstTop}" stroke="#e6edf3" stroke-width="2"/>
        <line x1="${busX}" y1="${firstTop}" x2="${busX}" y2="${lastTop}" stroke="#e6edf3" stroke-width="2"/>
        <circle cx="${busX}" cy="${firstTop}" r="3" fill="#e6edf3"/>
        ${is3 ? `<circle cx="${busX}" cy="196" r="3" fill="#e6edf3"/>` : ''}
        <circle cx="${busX}" cy="${lastTop}" r="3" fill="#e6edf3"/>

        <!-- 0V (-) ground return terminal and rail -->
        <text x="12" y="${firstBot - 40}" fill="#8b949e" font-size="12" font-family="JetBrains Mono, monospace" font-weight="700">AMP −</text>
        <circle cx="${gndBusX}" cy="${firstBot - 44}" r="4" fill="#8b949e"/>
        <line x1="${gndBusX}" y1="${firstBot - 44}" x2="${gndBusX}" y2="${lastBot}" stroke="#8b949e" stroke-width="2"/>
        <line x1="${gndBusX}" y1="${firstBot}" x2="${busX}" y2="${firstBot}" stroke="#8b949e" stroke-width="2"/>
        ${is3 ? `<line x1="${gndBusX}" y1="302" x2="${busX}" y2="302" stroke="#8b949e" stroke-width="2"/>` : ''}
        <line x1="${gndBusX}" y1="${lastBot}" x2="${busX}" y2="${lastBot}" stroke="#8b949e" stroke-width="2"/>

        ${branches}
      </svg>
    `;

    this.svgContainer.innerHTML = svg;
  }

  // ─── Export Parts List / BOM ──────────────────────────────────────────────────

  exportBomText() {
    if (!this.lastResult) return;
    const { config: c, proto, parts, zobel, tweeterLpad, midLpad, advisor, invertTweeter, invertMid } = this.lastResult;
    const lines = [
      `R4 AudioLab — Passive Crossover Parts List (BOM)`,
      `=================================================`,
      `Topology: ${c.topology.toUpperCase()}`,
      `Filter: ${proto.name}`,
      c.topology === '3way' ? `Crossovers: fLow = ${c.fLow} Hz, fHigh = ${c.fHigh} Hz` : `Crossover: fc = ${c.fc} Hz`,
      `Drivers: Woofer ${c.wooferSize}" (${c.wooferOhm}Ω, ${c.wooferSens}dB)` +
        (c.topology === '3way' ? ` | Mid ${c.midSize}" (${c.midOhm}Ω, ${c.midSens}dB)` : '') +
        ` | Tweeter ${c.tweeterType} (${c.tweeterOhm}Ω, ${c.tweeterSens}dB, Fs=${c.tweeterFs}Hz)`,
      `Power Rating: ${c.powerWatts}W RMS`,
      `Recommended Caps: ${advisor.capVoltage}`,
      `Recommended Coils: ${advisor.coilSpec}`,
      ``,
      `POLARITY:`,
      c.topology === '3way'
        ? `  Woofer: Normal (+/−) | Midrange: ${invertMid ? 'INVERTED (−/+)' : 'Normal (+/−)'} | Tweeter: Normal (+/−)`
        : `  Woofer: Normal (+/−) | Tweeter: ${invertTweeter ? 'INVERTED (−/+)' : 'Normal (+/−)'}`,
      ``,
      `COMPONENTS (PER SPEAKER — DOUBLE FOR STEREO PAIR):`,
      ...parts.map(p => `  ${p.label.padEnd(6)} ${p.band} ${p.role.padEnd(6)}  Exact: ${p.exact.toFixed(3)} ${p.unit}  ->  Standard: ${p.std} ${p.unit} (${p.errPct >= 0 ? '+' : ''}${p.errPct.toFixed(1)}%)`)
    ];
    if (zobel) {
      lines.push(``, `WOOFER ZOBEL NETWORK:`);
      lines.push(`  Rz     Exact: ${zobel.rz.exact.toFixed(2)} Ω  ->  Standard: ${zobel.rz.std} Ω (10W non-inductive)`);
      lines.push(`  Cz     Exact: ${zobel.cz.exact.toFixed(2)} µF ->  Standard: ${zobel.cz.std} µF`);
    }
    if (tweeterLpad) {
      lines.push(``, `TWEETER L-PAD ATTENUATOR (−${tweeterLpad.attenDb} dB):`);
      lines.push(`  R1 (series)  Exact: ${tweeterLpad.r1.exact.toFixed(2)} Ω -> Standard: ${tweeterLpad.r1.std} Ω (10W)`);
      lines.push(`  R2 (shunt)   Exact: ${tweeterLpad.r2.exact.toFixed(2)} Ω -> Standard: ${tweeterLpad.r2.std} Ω (10W)`);
    }
    if (midLpad) {
      lines.push(``, `MIDRANGE L-PAD ATTENUATOR (−${midLpad.attenDb} dB):`);
      lines.push(`  R1 (series)  Exact: ${midLpad.r1.exact.toFixed(2)} Ω -> Standard: ${midLpad.r1.std} Ω (10W)`);
      lines.push(`  R2 (shunt)   Exact: ${midLpad.r2.exact.toFixed(2)} Ω -> Standard: ${midLpad.r2.std} Ω (10W)`);
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `r4_crossover_${c.topology}_${c.topology === '3way' ? c.fLow + '-' + c.fHigh : c.fc}Hz.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
