/**
 * R4 AudioLab - Speaker Box / Enclosure Designer & 2D Baffle Layout Engine
 * - Rectangular cabinet dimensions (W x H x D in mm) + per-side board thickness
 * - Board materials with density for weight estimates + panel cut list + surface area (m^2)
 * - Add/drag/edit Circle, Rounded Rect, Oval/Ellipse, and Capsule drivers & ports
 * - Live fit & collision checks (outer baffle bounds, inner board-wall clearance, overlap)
 * - Procedural material textures (Wood, MDF, Carbon, Fabric, Matte Black, White, Custom Color)
 * - Custom vinyl/wrap photo upload per side or all sides (composited underneath drivers)
 */

export const BOARD_MATERIALS = {
  mdf:           { name: 'MDF (Medium Density Fiberboard)', density: 720, defaultPreset: 'mdf' },
  plywood:       { name: 'Birch Plywood',                   density: 680, defaultPreset: 'birch' },
  solid_wood:    { name: 'Solid Hardwood (Oak/Walnut)',     density: 620, defaultPreset: 'walnut' },
  particleboard: { name: 'Particleboard / Chipboard',       density: 650, defaultPreset: 'oak' },
  acrylic:       { name: 'Cast Acrylic / Plexiglass',       density: 1180, defaultPreset: 'satin_white' }
};

export const FINISH_PRESETS = {
  matte_black:   { label: 'Matte Black Vinyl', base: '#181c22', accent: '#242a33' },
  walnut:        { label: 'Dark Walnut Wood',  base: '#5a3822', accent: '#3d2415' },
  oak:           { label: 'Natural Oak Wood',  base: '#b88b58', accent: '#946a3e' },
  birch:         { label: 'Birch Plywood',     base: '#d8be96', accent: '#be9f74' },
  mdf:           { label: 'Raw MDF',           base: '#b3956e', accent: '#9d7f5b' },
  satin_white:   { label: 'Satin White',       base: '#e8ecf0', accent: '#cfd6de' },
  carbon:        { label: 'Carbon Fiber Wrap', base: '#1d2228', accent: '#2d343e' },
  brushed_metal: { label: 'Brushed Aluminum',  base: '#9ba4ad', accent: '#b7c0c9' },
  fabric:        { label: 'Acoustic Fabric',   base: '#2b3038', accent: '#3a414c' },
  color:         { label: 'Custom Solid Color',base: '#2c5282', accent: '#1e3a5f' }
};

export const DRIVER_TEMPLATES = {
  woofer_65:  { name: '6.5" Woofer',   role: 'woofer',    shape: 'circle',  outerW: 168, outerH: 168, cutW: 144, cutH: 144, cornerR: 0 },
  woofer_8:   { name: '8" Woofer',     role: 'woofer',    shape: 'circle',  outerW: 210, outerH: 210, cutW: 182, cutH: 182, cornerR: 0 },
  woofer_10:  { name: '10" Woofer',    role: 'woofer',    shape: 'circle',  outerW: 260, outerH: 260, cutW: 232, cutH: 232, cornerR: 0 },
  mid_4:      { name: '4" Midrange',   role: 'midrange',  shape: 'circle',  outerW: 116, outerH: 116, cutW: 94,  cutH: 94,  cornerR: 0 },
  tweeter_1:  { name: '1" Dome Tw',   role: 'tweeter',   shape: 'circle',  outerW: 104, outerH: 104, cutW: 76,  cutH: 76,  cornerR: 0 },
  oval_6x9:   { name: '6×9" Oval',     role: 'woofer',    shape: 'oval',    outerW: 238, outerH: 168, cutW: 216, cutH: 148, cornerR: 0 },
  port_round: { name: 'Round Port',    role: 'port',      shape: 'circle',  outerW: 68,  outerH: 68,  cutW: 52,  cutH: 52,  cornerR: 0 },
  slot_port:  { name: 'Slot Port',     role: 'slot_port', shape: 'capsule', outerW: 160, outerH: 36,  cutW: 152, cutH: 28,  cornerR: 14 },
  terminal:   { name: 'Terminal Cup',  role: 'terminal',  shape: 'rect',    outerW: 92,  outerH: 78,  cutW: 72,  cutH: 58,  cornerR: 8 },
  amp_plate:  { name: 'Amp Plate',     role: 'amp_plate', shape: 'rect',    outerW: 180, outerH: 200, cutW: 160, cutH: 180, cornerR: 6 }
};

export class BoxDesigner {
  constructor() {
    this.nextId = 1;
    this.width = 230;   // External width (mm)
    this.height = 380;  // External height (mm)
    this.depth = 270;   // External depth / breadth (mm)

    this.boardMaterial = 'mdf';
    this.lockThickness = true;
    this.thickness = {
      front: 18,
      back: 18,
      left: 18,
      right: 18,
      top: 18,
      bottom: 18
    };

    // Active 2D editing face ('front' | 'back')
    this.activeFace = 'front';
    this.selectedId = null;
    this.snapGridMm = 5;
    this.snapCenter = true;
    this.showInnerWalls = true;
    this.showDimensions = true;

    // Drivers & cutouts placed on front or back face
    this.items = [
      { id: this.nextId++, face: 'front', name: '1" Dome Tw', role: 'tweeter', shape: 'circle',  x: 115, y: 82,  outerW: 104, outerH: 104, cutW: 76,  cutH: 76,  cornerR: 0 },
      { id: this.nextId++, face: 'front', name: '6.5" Woofer', role: 'woofer',  shape: 'circle',  x: 115, y: 230, outerW: 168, outerH: 168, cutW: 144, cutH: 144, cornerR: 0 },
      { id: this.nextId++, face: 'back',  name: 'Terminal Cup',role: 'terminal',shape: 'rect',    x: 115, y: 280, outerW: 92,  outerH: 78,  cutW: 72,  cutH: 58,  cornerR: 8 }
    ];
    this.selectedId = this.items[1].id;

    // Per-side 3D finishes & optional uploaded vinyl photos
    this.finishes = {};
    ['front', 'back', 'left', 'right', 'top', 'bottom'].forEach(f => {
      this.finishes[f] = {
        preset: f === 'front' ? 'matte_black' : 'walnut',
        color: '#222831',
        imageUrl: null,
        imageEl: null,
        imageFit: 'cover',
        imageName: ''
      };
    });

    // Cached layout metrics for 2D pointer dragging
    this.canvas = null;
    this.ctx = null;
    this._layout = null;
    this._dragging = false;
    this._dragOffset = { dx: 0, dy: 0 };

    // Callback when anything changes (used to refresh 3D view & UI stats)
    this.onChange = null;
    this.lastIssues = [];
  }

  // ─── Calculations: Internal Volume, Cut List, Weight, Surface Area ───────────

  getMetrics() {
    const t = this.thickness;
    const W = Math.max(40, this.width);
    const H = Math.max(40, this.height);
    const D = Math.max(40, this.depth);

    const intW = Math.max(0, W - t.left - t.right);
    const intH = Math.max(0, H - t.top - t.bottom);
    const intD = Math.max(0, D - t.front - t.back);

    const grossVolL = (intW * intH * intD) / 1e6; // mm^3 -> Liters

    // Butt-joint cut list (Top/Bottom cover full WxD; Left/Right fit between T/B; Front/Back fit inside walls)
    const cutList = [
      { panel: 'Top',    qty: 1, w: W,    h: D,    thickness: t.top },
      { panel: 'Bottom', qty: 1, w: W,    h: D,    thickness: t.bottom },
      { panel: 'Left',   qty: 1, w: D,    h: intH, thickness: t.left },
      { panel: 'Right',  qty: 1, w: D,    h: intH, thickness: t.right },
      { panel: 'Front',  qty: 1, w: intW, h: intH, thickness: t.front },
      { panel: 'Back',   qty: 1, w: intW, h: intH, thickness: t.back }
    ];

    // Total wood volume in m^3 -> estimated weight in kg
    const mat = BOARD_MATERIALS[this.boardMaterial] || BOARD_MATERIALS.mdf;
    const totalWoodMm3 = cutList.reduce((acc, p) => acc + p.w * p.h * p.thickness * p.qty, 0);
    const weightKg = (totalWoodMm3 / 1e9) * mat.density;

    // External surface area in m^2 (for vinyl wrap estimation)
    const surfaceAreaM2 = (2 * (W * H + W * D + H * D)) / 1e6;

    return { W, H, D, intW, intH, intD, grossVolL, cutList, weightKg, surfaceAreaM2, mat };
  }

  // ─── Item CRUD ───────────────────────────────────────────────────────────────

  getFaceItems(face = this.activeFace) {
    return this.items.filter(it => it.face === face);
  }

  getSelectedItem() {
    return this.items.find(it => it.id === this.selectedId) || null;
  }

  addDriverFromTemplate(key, face = this.activeFace) {
    const tpl = DRIVER_TEMPLATES[key] || DRIVER_TEMPLATES.woofer_65;
    const yOffset = (this.getFaceItems(face).length * 24) % Math.max(60, this.height * 0.5);
    const item = {
      id: this.nextId++,
      face,
      name: tpl.name,
      role: tpl.role,
      shape: tpl.shape,
      x: Math.round(this.width / 2),
      y: Math.round(Math.min(this.height - tpl.outerH / 2 - 10, Math.max(tpl.outerH / 2 + 10, this.height / 2 + yOffset - 40))),
      outerW: tpl.outerW,
      outerH: tpl.outerH,
      cutW: tpl.cutW,
      cutH: tpl.cutH,
      cornerR: tpl.cornerR
    };
    this.items.push(item);
    this.selectedId = item.id;
    this._emitChange();
    return item;
  }

  updateSelectedItem(partial) {
    const it = this.getSelectedItem();
    if (!it) return null;
    Object.assign(it, partial);
    if (it.shape === 'circle') {
      if (partial.outerW !== undefined && partial.outerH === undefined) it.outerH = it.outerW;
      if (partial.cutW !== undefined && partial.cutH === undefined) it.cutH = it.cutW;
    }
    this._emitChange();
    return it;
  }

  centerSelectedHorizontal() {
    const it = this.getSelectedItem();
    if (!it) return;
    it.x = Math.round((this.width / 2) * 10) / 10;
    this._emitChange();
  }

  duplicateSelected() {
    const it = this.getSelectedItem();
    if (!it) return null;
    const copy = { ...it, id: this.nextId++, y: Math.min(this.height - 20, it.y + 40) };
    this.items.push(copy);
    this.selectedId = copy.id;
    this._emitChange();
    return copy;
  }

  deleteSelected() {
    if (this.selectedId === null) return;
    this.items = this.items.filter(it => it.id !== this.selectedId);
    const remaining = this.getFaceItems(this.activeFace);
    this.selectedId = remaining.length ? remaining[0].id : null;
    this._emitChange();
  }

  // ─── Fit & Collision Checker ─────────────────────────────────────────────────

  _itemsOverlap(a, b, useCutout = false) {
    const aw = (useCutout ? a.cutW : a.outerW) / 2;
    const ah = (useCutout ? a.cutH : a.outerH) / 2;
    const bw = (useCutout ? b.cutW : b.outerW) / 2;
    const bh = (useCutout ? b.cutH : b.outerH) / 2;
    const dx = Math.abs(a.x - b.x);
    const dy = Math.abs(a.y - b.y);

    // Exact circle-circle test
    if (a.shape === 'circle' && b.shape === 'circle') {
      return Math.hypot(dx, dy) < (aw + bw);
    }
    // Ellipse-ellipse approximate normalized distance
    if (a.shape === 'oval' && b.shape === 'oval') {
      return (dx / (aw + bw)) ** 2 + (dy / (ah + bh)) ** 2 < 1.0;
    }
    // General bounding box check (conservative & safe for woodworking!)
    return dx < (aw + bw) && dy < (ah + bh);
  }

  checkFit(face = this.activeFace) {
    const t = this.thickness;
    const W = this.width;
    const H = this.height;
    const list = this.getFaceItems(face);
    const issues = [];
    const badIds = new Set();
    const warnIds = new Set();

    list.forEach(it => {
      const ow = it.outerW / 2, oh = it.outerH / 2;
      const cw = it.cutW / 2, ch = it.cutH / 2;

      // 1. Outside baffle edge (flange)
      if (it.x - ow < 0 || it.x + ow > W || it.y - oh < 0 || it.y + oh > H) {
        badIds.add(it.id);
        issues.push({
          severity: 'error',
          message: `${it.name} flange extends past the ${face} baffle (${W}×${H} mm).`
        });
      }

      // 2. Cutout hits inner board wall thickness
      if (it.x - cw < t.left || it.x + cw > W - t.right || it.y - ch < t.top || it.y + ch > H - t.bottom) {
        badIds.add(it.id);
        issues.push({
          severity: 'error',
          message: `${it.name} cutout hits internal wood wall thickness (L:${t.left} R:${t.right} T:${t.top} B:${t.bottom} mm).`
        });
      }
    });

    // 3. Pairwise overlap checks
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (this._itemsOverlap(a, b, true)) {
          badIds.add(a.id); badIds.add(b.id);
          issues.push({
            severity: 'error',
            message: `Cutout overlap: "${a.name}" collides with "${b.name}".`
          });
        } else if (this._itemsOverlap(a, b, false)) {
          warnIds.add(a.id); warnIds.add(b.id);
          issues.push({
            severity: 'warning',
            message: `Flange overlap: "${a.name}" outer trim overlaps "${b.name}".`
          });
        }
      }
    }

    // Check internal depth / invalid dimensions
    const m = this.getMetrics();
    if (m.intW <= 10 || m.intH <= 10 || m.intD <= 10) {
      issues.push({
        severity: 'error',
        message: `Board thickness leaves almost no internal space (${m.intW}×${m.intH}×${m.intD} mm).`
      });
    }

    this.lastIssues = issues;
    return { issues, badIds, warnIds, fits: issues.every(i => i.severity !== 'error') };
  }

  // ─── Material Finish & Custom Vinyl Photo Upload ─────────────────────────────

  setFinish(targetFace, partial) {
    const faces = targetFace === 'all' ? ['front', 'back', 'left', 'right', 'top', 'bottom'] : [targetFace];
    faces.forEach(f => {
      if (this.finishes[f]) Object.assign(this.finishes[f], partial);
    });
    this._emitChange();
  }

  async uploadVinylImage(targetFace, file) {
    if (!file) return null;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const faces = targetFace === 'all' ? ['front', 'back', 'left', 'right', 'top', 'bottom'] : [targetFace];
          faces.forEach(f => {
            this.finishes[f].imageUrl = reader.result;
            this.finishes[f].imageEl = img;
            this.finishes[f].imageName = file.name;
          });
          this._emitChange();
          resolve(img);
        };
        img.onerror = () => reject(new Error('Could not load image file.'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    });
  }

  clearVinylImage(targetFace) {
    const faces = targetFace === 'all' ? ['front', 'back', 'left', 'right', 'top', 'bottom'] : [targetFace];
    faces.forEach(f => {
      this.finishes[f].imageUrl = null;
      this.finishes[f].imageEl = null;
      this.finishes[f].imageName = '';
    });
    this._emitChange();
  }

  // ─── Procedural Texture Generator (Used by 3D Renderer & 2D Preview) ─────────

  drawFaceTextureCanvas(face, pxW = 512, pxH = 512) {
    const c = document.createElement('canvas');
    c.width = pxW;
    c.height = pxH;
    const ctx = c.getContext('2d');
    const fin = this.finishes[face] || this.finishes.front;

    // 1. Draw uploaded vinyl photo if present, otherwise procedural material
    if (fin.imageEl && fin.imageEl.complete && fin.imageEl.naturalWidth > 0) {
      const img = fin.imageEl;
      if (fin.imageFit === 'stretch') {
        ctx.drawImage(img, 0, 0, pxW, pxH);
      } else if (fin.imageFit === 'tile') {
        const pat = ctx.createPattern(img, 'repeat');
        if (pat) {
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, pxW, pxH);
        }
      } else {
        // Cover (aspect-preserving fill)
        const ir = img.naturalWidth / img.naturalHeight;
        const cr = pxW / pxH;
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (ir > cr) {
          sw = img.naturalHeight * cr;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / cr;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, pxW, pxH);
      }
    } else {
      this._paintProceduralFinish(ctx, pxW, pxH, fin);
    }

    // Subtle chamfer/edge shading so box edges feel crisp in 3D
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = Math.max(2, pxW * 0.012);
    ctx.strokeRect(0, 0, pxW, pxH);

    // 2. On front & back faces, composite realistic drivers/ports/terminals
    if (face === 'front' || face === 'back') {
      const sx = pxW / this.width;
      const sy = pxH / this.height;
      this.getFaceItems(face).forEach(it => {
        this._drawRealisticDriver(ctx, it, sx, sy);
      });
    }
    return c;
  }

  _paintProceduralFinish(ctx, w, h, fin) {
    const p = FINISH_PRESETS[fin.preset] || FINISH_PRESETS.matte_black;
    const base = fin.preset === 'color' ? fin.color : p.base;

    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    if (fin.preset === 'walnut' || fin.preset === 'oak' || fin.preset === 'birch') {
      // Wood grain streaks
      const lineCount = fin.preset === 'birch' ? 55 : 95;
      for (let i = 0; i < lineCount; i++) {
        const y = (i / lineCount) * h;
        ctx.strokeStyle = i % 2 === 0 ? p.accent : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1 + (i % 4) * 1.1;
        ctx.globalAlpha = 0.25 + ((i * 37) % 100) / 260;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) {
          const wave = Math.sin(x * 0.014 + i * 0.7) * 5 + Math.cos(x * 0.005 + i * 1.9) * 3;
          ctx.lineTo(x, y + wave);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (fin.preset === 'mdf') {
      // Fine speckled MDF fiber look
      ctx.fillStyle = 'rgba(70,45,20,0.12)';
      for (let i = 0; i < 1600; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
        ctx.fillRect(Math.abs(x) * w, Math.abs(y) * h, 2, 2);
      }
    } else if (fin.preset === 'carbon') {
      // 2x2 twill carbon fiber weave
      const step = 12;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const odd = ((x / step + y / step) % 2) === 0;
          ctx.fillStyle = odd ? '#293038' : '#171b20';
          ctx.fillRect(x, y, step - 1, step / 2);
          ctx.fillStyle = odd ? '#1b2026' : '#303842';
          ctx.fillRect(x, y + step / 2, step - 1, step / 2);
        }
      }
    } else if (fin.preset === 'brushed_metal') {
      for (let y = 0; y < h; y += 2) {
        ctx.strokeStyle = y % 4 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    } else if (fin.preset === 'fabric') {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let y = 0; y < h; y += 6) {
        for (let x = (y % 12 === 0 ? 0 : 3); x < w; x += 6) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
    } else {
      // Subtle matte grain sheen
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, 'rgba(255,255,255,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _traceShape(ctx, shape, cx, cy, w, h, r = 0) {
    ctx.beginPath();
    if (shape === 'circle') {
      ctx.arc(cx, cy, w / 2, 0, Math.PI * 2);
    } else if (shape === 'oval') {
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (shape === 'capsule') {
      const rr = Math.min(w, h) / 2;
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, rr);
    } else {
      const rr = Math.min(r || 4, w / 2, h / 2);
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, rr);
    }
  }

  _drawRealisticDriver(ctx, it, sx, sy) {
    const cx = it.x * sx;
    const cy = it.y * sy;
    const ow = it.outerW * sx, oh = it.outerH * sy;
    const cw = it.cutW * sx, ch = it.cutH * sy;

    ctx.save();

    // Drop shadow behind bezel/frame
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = Math.max(4, Math.min(ow, oh) * 0.06);
    ctx.fillStyle = it.role === 'port' || it.role === 'slot_port' ? '#0e1116' : '#1b1f26';
    this._traceShape(ctx, it.shape, cx, cy, ow, oh, it.cornerR * sx);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Bezel rim highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(1, Math.min(ow, oh) * 0.018);
    ctx.stroke();

    if (it.role === 'port' || it.role === 'slot_port') {
      // Deep dark flared port tunnel
      const grad = ctx.createRadialGradient(cx, cy, Math.min(cw, ch) * 0.08, cx, cy, Math.max(cw, ch) * 0.55);
      grad.addColorStop(0, '#020305');
      grad.addColorStop(0.75, '#070a0f');
      grad.addColorStop(1, '#262d38');
      ctx.fillStyle = grad;
      this._traceShape(ctx, it.shape, cx, cy, cw, ch, it.cornerR * sx);
      ctx.fill();
    } else if (it.role === 'terminal') {
      // Recessed cup with red/black binding posts
      ctx.fillStyle = '#0f1318';
      this._traceShape(ctx, it.shape, cx, cy, cw, ch, it.cornerR * sx);
      ctx.fill();
      const offX = cw * 0.22;
      const postR = Math.max(4, Math.min(cw, ch) * 0.14);
      [[cx - offX, '#e53e3e'], [cx + offX, '#2d3748']].forEach(([px, col]) => {
        ctx.fillStyle = '#d69e2e';
        ctx.beginPath(); ctx.arc(px, cy, postR * 1.15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(px, cy, postR, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#080a0d';
        ctx.beginPath(); ctx.arc(px, cy, postR * 0.35, 0, Math.PI * 2); ctx.fill();
      });
    } else if (it.role === 'amp_plate') {
      ctx.fillStyle = '#111419';
      this._traceShape(ctx, it.shape, cx, cy, cw, ch, it.cornerR * sx);
      ctx.fill();
      // Heatsink fins at top
      ctx.fillStyle = '#20262f';
      const finCount = 9;
      for (let i = 0; i < finCount; i++) {
        const fy = cy - ch * 0.42 + i * (ch * 0.055);
        ctx.fillRect(cx - cw * 0.42, fy, cw * 0.84, Math.max(2, ch * 0.025));
      }
      // Control knobs
      ctx.fillStyle = '#4a5568';
      [-0.22, 0.22].forEach(k => {
        ctx.beginPath(); ctx.arc(cx + cw * k, cy + ch * 0.26, Math.min(cw, ch) * 0.075, 0, Math.PI * 2); ctx.fill();
      });
    } else if (it.role === 'tweeter') {
      // Waveguide + silk/metal dome
      const g = ctx.createRadialGradient(cx - cw * 0.08, cy - ch * 0.08, cw * 0.04, cx, cy, Math.max(cw, ch) * 0.5);
      g.addColorStop(0, '#444c58');
      g.addColorStop(0.55, '#191d24');
      g.addColorStop(1, '#0c0f14');
      ctx.fillStyle = g;
      this._traceShape(ctx, it.shape, cx, cy, cw, ch, 0);
      ctx.fill();

      const domeR = Math.min(cw, ch) * 0.28;
      const dg = ctx.createRadialGradient(cx - domeR * 0.3, cy - domeR * 0.3, domeR * 0.1, cx, cy, domeR);
      dg.addColorStop(0, '#6c7686');
      dg.addColorStop(0.7, '#222730');
      dg.addColorStop(1, '#0a0c10');
      ctx.fillStyle = dg;
      ctx.beginPath(); ctx.arc(cx, cy, domeR, 0, Math.PI * 2); ctx.fill();
    } else {
      // Woofer / Midrange realistic surround + paper/kevlar cone + dust cap
      ctx.fillStyle = '#111418'; // Rubber surround outer
      this._traceShape(ctx, it.shape, cx, cy, cw * 1.03, ch * 1.03, 0);
      ctx.fill();

      // Half-roll surround ring highlight
      ctx.strokeStyle = '#333b46';
      ctx.lineWidth = Math.max(2, Math.min(cw, ch) * 0.065);
      this._traceShape(ctx, it.shape, cx, cy, cw * 0.92, ch * 0.92, 0);
      ctx.stroke();

      // Cone gradient
      const cg = ctx.createRadialGradient(cx, cy, Math.min(cw, ch) * 0.08, cx, cy, Math.max(cw, ch) * 0.48);
      cg.addColorStop(0, '#14181e');
      cg.addColorStop(0.45, it.role === 'midrange' ? '#333a44' : '#282f38');
      cg.addColorStop(1, '#181c22');
      ctx.fillStyle = cg;
      this._traceShape(ctx, it.shape, cx, cy, cw * 0.82, ch * 0.82, 0);
      ctx.fill();

      // Dust cap
      const capR = Math.min(cw, ch) * 0.19;
      const dcg = ctx.createRadialGradient(cx - capR * 0.25, cy - capR * 0.25, capR * 0.1, cx, cy, capR);
      dcg.addColorStop(0, '#4f5866');
      dcg.addColorStop(0.7, '#191d24');
      dcg.addColorStop(1, '#090b0f');
      ctx.fillStyle = dcg;
      ctx.beginPath(); ctx.arc(cx, cy, capR, 0, Math.PI * 2); ctx.fill();
    }

    // Mounting screws on flange
    if (it.role !== 'slot_port' && it.role !== 'port') {
      const screwCount = (it.shape === 'circle' && it.outerW > 180) ? 6 : 4;
      ctx.fillStyle = '#9aa3ad';
      for (let i = 0; i < screwCount; i++) {
        const ang = (i / screwCount) * Math.PI * 2 + Math.PI / 4;
        const rx = (ow + cw) / 4;
        const ry = (oh + ch) / 4;
        const px = cx + Math.cos(ang) * rx;
        const py = cy + Math.sin(ang) * ry;
        ctx.beginPath(); ctx.arc(px, py, Math.max(1.5, Math.min(ow, oh) * 0.018), 0, Math.PI * 2); ctx.fill();
      }
    }

    ctx.restore();
  }

  // ─── Interactive 2D Blueprint Canvas ─────────────────────────────────────────

  initCanvas2D(canvasId = 'box-2d-canvas') {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.resizeCanvas2D();
    window.addEventListener('resize', () => this.resizeCanvas2D());

    // Pointer events for drag-and-drop driver placement
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: (clientX - rect.left) * (this.canvas.width / rect.width),
        y: (clientY - rect.top) * (this.canvas.height / rect.height)
      };
    };

    const onDown = (e) => {
      if (!this._layout) return;
      const p = getPos(e);
      const { ox, oy, scale } = this._layout;
      const mx = (p.x - ox) / scale;
      const my = (p.y - oy) / scale;

      const list = this.getFaceItems(this.activeFace);
      // Hit test topmost item first
      let hit = null;
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if (Math.abs(mx - it.x) <= it.outerW / 2 && Math.abs(my - it.y) <= it.outerH / 2) {
          hit = it;
          break;
        }
      }
      if (hit) {
        this.selectedId = hit.id;
        this._dragging = true;
        this._dragOffset = { dx: hit.x - mx, dy: hit.y - my };
        if (e.cancelable) e.preventDefault();
      } else {
        this.selectedId = null;
      }
      this._emitChange();
    };

    const onMove = (e) => {
      if (!this._dragging || !this._layout) return;
      const it = this.getSelectedItem();
      if (!it) return;
      const p = getPos(e);
      const { ox, oy, scale } = this._layout;
      let nx = (p.x - ox) / scale + this._dragOffset.dx;
      let ny = (p.y - oy) / scale + this._dragOffset.dy;

      // Grid snap
      if (this.snapGridMm > 0) {
        nx = Math.round(nx / this.snapGridMm) * this.snapGridMm;
        ny = Math.round(ny / this.snapGridMm) * this.snapGridMm;
      }
      // Magnetic snap to horizontal center
      if (this.snapCenter && Math.abs(nx - this.width / 2) <= 6) {
        nx = Math.round((this.width / 2) * 10) / 10;
      }

      it.x = nx;
      it.y = ny;
      if (e.cancelable) e.preventDefault();
      this._emitChange();
    };

    const onUp = () => { this._dragging = false; };

    this.canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    this.canvas.addEventListener('touchstart', onDown, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);

    this.render2D();
  }

  resizeCanvas2D() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(rect.width) || 480;
    const h = 380;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.render2D();
  }

  render2D() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const Wc = this.canvas.width, Hc = this.canvas.height;
    const { W, H } = this.getMetrics();
    const t = this.thickness;

    ctx.fillStyle = '#06090e';
    ctx.fillRect(0, 0, Wc, Hc);

    // Compute scale so baffle fits with generous margin for rulers
    const pad = 42;
    const scale = Math.min((Wc - pad * 2) / W, (Hc - pad * 2) / H);
    const drawW = W * scale, drawH = H * scale;
    const ox = (Wc - drawW) / 2;
    const oy = (Hc - drawH) / 2;
    this._layout = { ox, oy, scale, drawW, drawH };

    // Paint subtle background finish preview on baffle
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, drawW, drawH);
    ctx.clip();
    const fin = this.finishes[this.activeFace];
    if (fin && fin.imageEl && fin.imageEl.complete) {
      ctx.globalAlpha = 0.4;
      ctx.drawImage(fin.imageEl, ox, oy, drawW, drawH);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#0f1621';
      ctx.fillRect(ox, oy, drawW, drawH);
    }
    // Fine 20mm grid
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 20) {
      ctx.beginPath(); ctx.moveTo(ox + x * scale, oy); ctx.lineTo(ox + x * scale, oy + drawH); ctx.stroke();
    }
    for (let y = 20; y < H; y += 20) {
      ctx.beginPath(); ctx.moveTo(ox, oy + y * scale); ctx.lineTo(ox + drawW, oy + y * scale); ctx.stroke();
    }
    ctx.restore();

    // Outer baffle border
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, oy, drawW, drawH);

    // Internal wood wall boundary (dashed amber)
    if (this.showInnerWalls) {
      ctx.strokeStyle = 'rgba(255, 170, 0, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(
        ox + t.left * scale,
        oy + t.top * scale,
        Math.max(0, W - t.left - t.right) * scale,
        Math.max(0, H - t.top - t.bottom) * scale
      );
      ctx.setLineDash([]);
    }

    // Vertical centerline
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(ox + drawW / 2, oy); ctx.lineTo(ox + drawW / 2, oy + drawH); ctx.stroke();
    ctx.setLineDash([]);

    // Run collision / fit checks
    const fit = this.checkFit(this.activeFace);

    // Draw each cutout/driver
    this.getFaceItems(this.activeFace).forEach(it => {
      const cx = ox + it.x * scale;
      const cy = oy + it.y * scale;
      const ow = it.outerW * scale, oh = it.outerH * scale;
      const cw = it.cutW * scale, ch = it.cutH * scale;
      const isSel = it.id === this.selectedId;
      const isBad = fit.badIds.has(it.id);
      const isWarn = fit.warnIds.has(it.id);

      const strokeCol = isBad ? '#f85149' : (isWarn ? '#d29922' : (isSel ? '#00f0ff' : '#3fb950'));

      // Outer flange fill + outline
      ctx.fillStyle = isBad ? 'rgba(248, 81, 73, 0.16)' : (isSel ? 'rgba(0, 240, 255, 0.12)' : 'rgba(63, 185, 80, 0.08)');
      this._traceShape(ctx, it.shape, cx, cy, ow, oh, it.cornerR * scale);
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = isSel ? 2.4 : 1.6;
      ctx.stroke();

      // Inner cutout dashed ring
      ctx.strokeStyle = isBad ? '#f85149' : 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      this._traceShape(ctx, it.shape, cx, cy, cw, ch, it.cornerR * scale);
      ctx.stroke();
      ctx.setLineDash([]);

      // Label
      ctx.fillStyle = '#e6edf3';
      ctx.font = 'bold 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(it.name, cx, cy - 2);
      ctx.fillStyle = isBad ? '#f85149' : '#8b949e';
      ctx.font = '9.5px JetBrains Mono, monospace';
      const dimTxt = it.shape === 'circle'
        ? `Ø${it.outerW} / cut Ø${it.cutW}`
        : `${it.outerW}×${it.outerH} (cut ${it.cutW}×${it.cutH})`;
      ctx.fillText(dimTxt, cx, cy + 11);
    });

    // External dimension rulers
    if (this.showDimensions) {
      ctx.fillStyle = '#00f0ff';
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${W} mm  (${this.activeFace.toUpperCase()} FACE)`, ox + drawW / 2, oy - 12);
      ctx.fillStyle = '#8b949e';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(`Inner width: ${W - t.left - t.right} mm`, ox + drawW / 2, oy + drawH + 18);

      ctx.save();
      ctx.translate(ox - 16, oy + drawH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#00f0ff';
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.fillText(`${H} mm`, 0, 0);
      ctx.restore();
    }
  }

  exportCutListText() {
    const m = this.getMetrics();
    const lines = [
      `R4 AudioLab — Speaker Box Cut List & Layout`,
      `============================================`,
      `External Dimensions: ${m.W} (W) x ${m.H} (H) x ${m.D} (D) mm`,
      `Internal Dimensions: ${m.intW} (W) x ${m.intH} (H) x ${m.intD} (D) mm`,
      `Internal Gross Volume: ${m.grossVolL.toFixed(2)} Liters`,
      `Board Material: ${m.mat.name} (${m.mat.density} kg/m³)`,
      `Estimated Empty Weight: ${m.weightKg.toFixed(2)} kg`,
      `External Surface Area: ${m.surfaceAreaM2.toFixed(3)} m² (for vinyl/veneer)`,
      ``,
      `PANEL CUT LIST (Butt-Joint Flush Box):`,
      ...m.cutList.map(p => `  ${p.panel.padEnd(7)} Qty ${p.qty} :  ${p.w} x ${p.h} mm  (thickness ${p.thickness} mm)`),
      ``,
      `DRIVER & CUTOUT PLACEMENTS (origin: top-left of face):`,
      ...this.items.map(it =>
        `  [${it.face.toUpperCase()}] ${it.name.padEnd(14)} ${it.shape.padEnd(8)} center=(${it.x}, ${it.y}) mm  outer=${it.outerW}x${it.outerH}  cut=${it.cutW}x${it.cutH}`
      )
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `r4_box_cutlist_${m.W}x${m.H}x${m.D}mm.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  _emitChange() {
    this.render2D();
    if (typeof this.onChange === 'function') this.onChange();
  }
}
