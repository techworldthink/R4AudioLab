/**
 * R4 AudioLab - Pure WebGL 3D Speaker Box Renderer (Zero External Dependencies)
 * - True perspective-correct per-face texture mapping (supports uploaded vinyl/wrap photos)
 * - Real-time orbit drag, touch drag, scroll zoom, auto-spin turntable, camera presets
 * - Studio lighting (ambient + key directional + rim light + subtle specular sheen)
 * - One-click PNG snapshot export + graceful 2D Canvas fallback if WebGL is unavailable
 */

// Tiny column-major 4x4 matrix helpers
function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, (2 * far * near) * nf, 0
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Translate(tx, ty, tz) {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1
  ]);
}

function mat4RotateX(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4RotateY(rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4NormalFromModel(m) {
  // Upper-left 3x3 is pure rotation (orthonormal), so normal matrix = upper 3x3
  return new Float32Array([
    m[0], m[1], m[2],
    m[4], m[5], m[6],
    m[8], m[9], m[10]
  ]);
}

const VS_SRC = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec2 aUv;
  uniform mat4 uMvp;
  uniform mat3 uNormMat;
  uniform mat4 uModel;
  varying vec3 vNorm;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    gl_Position = uMvp * vec4(aPos, 1.0);
    vNorm = normalize(uNormMat * aNorm);
    vUv = aUv;
    vWorldPos = (uModel * vec4(aPos, 1.0)).xyz;
  }
`;

const FS_SRC = `
  precision mediump float;
  uniform sampler2D uTex;
  varying vec3 vNorm;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vec3 n = normalize(vNorm);
    vec3 texColor = texture2D(uTex, vUv).rgb;
    vec3 viewDir = normalize(vec3(0.0, 0.2, 3.2) - vWorldPos);

    // Key studio light (top-right-front)
    vec3 keyDir = normalize(vec3(0.65, 0.85, 0.75));
    float keyDiff = max(dot(n, keyDir), 0.0);
    vec3 halfVec = normalize(keyDir + viewDir);
    float spec = pow(max(dot(n, halfVec), 0.0), 28.0) * 0.20;

    // Soft cool fill/rim light (left-back)
    vec3 rimDir = normalize(vec3(-0.75, 0.35, -0.6));
    float rimDiff = max(dot(n, rimDir), 0.0) * 0.32;

    float ambient = 0.44;
    vec3 lit = texColor * (ambient + keyDiff * 0.62 + rimDiff) + vec3(spec);
    gl_FragColor = vec4(lit, 1.0);
  }
`;

export class Box3DRenderer {
  constructor(boxDesigner) {
    this.designer = boxDesigner;
    this.canvas = null;
    this.gl = null;
    this.fallbackCtx = null;
    this.program = null;
    this.faceBuffers = {};
    this.faceTextures = {};

    // Orbit camera state
    this.yaw = -0.58;      // radians (classic 3/4 view)
    this.pitch = 0.28;
    this.distance = 2.6;
    this.autoSpin = false;
    this._dragging = false;
    this._lastPtr = { x: 0, y: 0 };
    this._texturesDirty = true;
    this._rafId = null;
    this._active = false;
  }

  init(canvasId = 'box-3d-canvas') {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;

    this.resize();
    window.addEventListener('resize', () => this.resize());

    try {
      this.gl = this.canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, alpha: true })
             || this.canvas.getContext('experimental-webgl', { antialias: true, preserveDrawingBuffer: true, alpha: true });
    } catch (e) {
      this.gl = null;
    }

    if (this.gl) {
      this._initWebGL();
    } else {
      this.fallbackCtx = this.canvas.getContext('2d');
    }

    this._bindInteractions();
    this.markDirty();
    this.render();
  }

  resize() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(rect.width) || 480;
    const h = 380;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.gl) this.gl.viewport(0, 0, w, h);
    }
    this.render();
  }

  setActive(active) {
    this._active = !!active;
    if (this._active) {
      this.resize();
      this.markDirty();
      this._startLoop();
    } else if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  setAutoSpin(on) {
    this.autoSpin = !!on;
  }

  setPresetView(name) {
    const map = {
      'iso':   { yaw: -0.58, pitch: 0.28, dist: 2.6 },
      'front': { yaw: 0.0,   pitch: 0.0,  dist: 2.4 },
      'back':  { yaw: Math.PI, pitch: 0.0, dist: 2.4 },
      'left':  { yaw: Math.PI / 2, pitch: 0.05, dist: 2.5 },
      'right': { yaw: -Math.PI / 2, pitch: 0.05, dist: 2.5 },
      'top':   { yaw: 0.0,   pitch: 1.38, dist: 2.6 }
    };
    const v = map[name] || map.iso;
    this.yaw = v.yaw;
    this.pitch = v.pitch;
    this.distance = v.dist;
    this.render();
  }

  markDirty() {
    this._texturesDirty = true;
    this.render();
  }

  saveSnapshot() {
    if (!this.canvas) return;
    this.render();
    const url = this.canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    const m = this.designer.getMetrics();
    a.download = `r4_speaker_3d_${m.W}x${m.H}x${m.D}mm.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ─── WebGL Setup ─────────────────────────────────────────────────────────────

  _compileShader(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  _initWebGL() {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, VS_SRC);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, FS_SRC);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    this.program = prog;
    gl.useProgram(prog);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    this.locs = {
      aPos: gl.getAttribLocation(prog, 'aPos'),
      aNorm: gl.getAttribLocation(prog, 'aNorm'),
      aUv: gl.getAttribLocation(prog, 'aUv'),
      uMvp: gl.getUniformLocation(prog, 'uMvp'),
      uModel: gl.getUniformLocation(prog, 'uModel'),
      uNormMat: gl.getUniformLocation(prog, 'uNormMat'),
      uTex: gl.getUniformLocation(prog, 'uTex')
    };

    ['front', 'back', 'left', 'right', 'top', 'bottom'].forEach(f => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.faceTextures[f] = tex;
      this.faceBuffers[f] = gl.createBuffer();
    });
  }

  _uploadGeometryAndTextures() {
    const gl = this.gl;
    const m = this.designer.getMetrics();
    const maxDim = Math.max(m.W, m.H, m.D);
    const hx = (m.W / maxDim) * 0.82;
    const hy = (m.H / maxDim) * 0.82;
    const hz = (m.D / maxDim) * 0.82;

    // 6 faces with CCW outward winding: [pos.xyz, norm.xyz, uv.xy]
    const faces = {
      front: [
        -hx, -hy,  hz,  0, 0, 1,  0, 0,
         hx, -hy,  hz,  0, 0, 1,  1, 0,
         hx,  hy,  hz,  0, 0, 1,  1, 1,
        -hx,  hy,  hz,  0, 0, 1,  0, 1
      ],
      back: [
         hx, -hy, -hz,  0, 0, -1,  0, 0,
        -hx, -hy, -hz,  0, 0, -1,  1, 0,
        -hx,  hy, -hz,  0, 0, -1,  1, 1,
         hx,  hy, -hz,  0, 0, -1,  0, 1
      ],
      right: [
         hx, -hy,  hz,  1, 0, 0,  0, 0,
         hx, -hy, -hz,  1, 0, 0,  1, 0,
         hx,  hy, -hz,  1, 0, 0,  1, 1,
         hx,  hy,  hz,  1, 0, 0,  0, 1
      ],
      left: [
        -hx, -hy, -hz,  -1, 0, 0,  0, 0,
        -hx, -hy,  hz,  -1, 0, 0,  1, 0,
        -hx,  hy,  hz,  -1, 0, 0,  1, 1,
        -hx,  hy, -hz,  -1, 0, 0,  0, 1
      ],
      top: [
        -hx,  hy,  hz,  0, 1, 0,  0, 0,
         hx,  hy,  hz,  0, 1, 0,  1, 0,
         hx,  hy, -hz,  0, 1, 0,  1, 1,
        -hx,  hy, -hz,  0, 1, 0,  0, 1
      ],
      bottom: [
        -hx, -hy, -hz,  0, -1, 0,  0, 0,
         hx, -hy, -hz,  0, -1, 0,  1, 0,
         hx, -hy,  hz,  0, -1, 0,  1, 1,
        -hx, -hy,  hz,  0, -1, 0,  0, 1
      ]
    };

    const texSizeFor = (wMm, hMm) => {
      const mx = Math.max(wMm, hMm);
      const scale = 512 / mx;
      return [
        Math.max(128, Math.round((wMm * scale) / 2) * 2),
        Math.max(128, Math.round((hMm * scale) / 2) * 2)
      ];
    };

    const faceDims = {
      front:  texSizeFor(m.W, m.H),
      back:   texSizeFor(m.W, m.H),
      left:   texSizeFor(m.D, m.H),
      right:  texSizeFor(m.D, m.H),
      top:    texSizeFor(m.W, m.D),
      bottom: texSizeFor(m.W, m.D)
    };

    Object.entries(faces).forEach(([name, verts]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.faceBuffers[name]);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);

      const [tw, th] = faceDims[name];
      const texCanvas = this.designer.drawFaceTextureCanvas(name, tw, th);
      gl.bindTexture(gl.TEXTURE_2D, this.faceTextures[name]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texCanvas);
    });

    this._texturesDirty = false;
  }

  // ─── Render Frame ────────────────────────────────────────────────────────────

  render() {
    if (!this.canvas) return;
    if (this.gl) {
      if (this._texturesDirty) this._uploadGeometryAndTextures();
      this._renderWebGL();
    } else if (this.fallbackCtx) {
      this._renderFallback2D();
    }
  }

  _renderWebGL() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.035, 0.051, 0.075, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.program);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const proj = mat4Perspective((38 * Math.PI) / 180, aspect, 0.1, 20.0);
    const view = mat4Translate(0, 0, -this.distance);
    const rot = mat4Multiply(mat4RotateX(this.pitch), mat4RotateY(this.yaw));
    const model = rot;
    const mvp = mat4Multiply(proj, mat4Multiply(view, model));
    const normMat = mat4NormalFromModel(model);

    gl.uniformMatrix4fv(this.locs.uMvp, false, mvp);
    gl.uniformMatrix4fv(this.locs.uModel, false, model);
    gl.uniformMatrix3fv(this.locs.uNormMat, false, normMat);
    gl.uniform1i(this.locs.uTex, 0);

    const stride = 8 * 4;
    ['front', 'back', 'left', 'right', 'top', 'bottom'].forEach(name => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.faceBuffers[name]);
      gl.enableVertexAttribArray(this.locs.aPos);
      gl.vertexAttribPointer(this.locs.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.locs.aNorm);
      gl.vertexAttribPointer(this.locs.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      gl.enableVertexAttribArray(this.locs.aUv);
      gl.vertexAttribPointer(this.locs.aUv, 2, gl.FLOAT, false, stride, 6 * 4);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.faceTextures[name]);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
    });
  }

  _renderFallback2D() {
    const ctx = this.fallbackCtx;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.fillStyle = '#090d13';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#8b949e';
    ctx.font = '13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WebGL unavailable — showing simplified 3D box preview', w / 2, 26);

    const front = this.designer.drawFaceTextureCanvas('front', 200, Math.round(200 * (this.designer.height / this.designer.width)));
    const fx = (w - front.width) / 2;
    const fy = (h - front.height) / 2 + 10;
    const depthPx = Math.min(110, front.width * (this.designer.depth / this.designer.width) * 0.55);

    // Side & top isometric slabs
    ctx.fillStyle = this.designer.finishes.right?.color || '#5a3822';
    ctx.beginPath();
    ctx.moveTo(fx + front.width, fy);
    ctx.lineTo(fx + front.width + depthPx, fy - depthPx * 0.45);
    ctx.lineTo(fx + front.width + depthPx, fy + front.height - depthPx * 0.45);
    ctx.lineTo(fx + front.width, fy + front.height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = this.designer.finishes.top?.color || '#6d452c';
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + depthPx, fy - depthPx * 0.45);
    ctx.lineTo(fx + front.width + depthPx, fy - depthPx * 0.45);
    ctx.lineTo(fx + front.width, fy);
    ctx.closePath();
    ctx.fill();

    ctx.drawImage(front, fx, fy);
  }

  _startLoop() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    const tick = () => {
      if (!this._active) return;
      if (this.autoSpin && !this._dragging) {
        this.yaw += 0.008;
        this.render();
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _bindInteractions() {
    const startDrag = (x, y) => {
      this._dragging = true;
      this._lastPtr = { x, y };
    };
    const moveDrag = (x, y) => {
      if (!this._dragging) return;
      const dx = x - this._lastPtr.x;
      const dy = y - this._lastPtr.y;
      this._lastPtr = { x, y };
      this.yaw += dx * 0.01;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.01));
      this.render();
    };
    const endDrag = () => { this._dragging = false; };

    this.canvas.addEventListener('mousedown', e => startDrag(e.clientX, e.clientY));
    window.addEventListener('mousemove', e => moveDrag(e.clientX, e.clientY));
    window.addEventListener('mouseup', endDrag);

    this.canvas.addEventListener('touchstart', e => {
      if (e.touches.length === 1) {
        startDrag(e.touches[0].clientX, e.touches[0].clientY);
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });
    this.canvas.addEventListener('touchmove', e => {
      if (this._dragging && e.touches.length === 1) {
        moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });
    this.canvas.addEventListener('touchend', endDrag);

    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this.distance = Math.max(1.3, Math.min(5.0, this.distance + e.deltaY * 0.002));
      this.render();
    }, { passive: false });
  }
}
