/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Color-Code Pixel-Tracking & Boundary-Expansion Segmentation Refiner ("Plotter"):
 * 1. Computes a Sobel edge-barrier magnitude field (GPU WebGL2 GLSL shader when
 *    available in the browser, with exact pure-TS fallback for headless / Node tests).
 * 2. Estimates the object's true dominant CIELAB color cluster(s) INSIDE the rough
 *    vision-LLM seed polygon while excluding background colors sampled along the frame border.
 * 3. Runs multi-seed color-tracked region growing + expansion outward past rough blob
 *    boundaries (so spiky anime hair tips and hoodie sleeves are captured completely!),
 *    halting cleanly at hard ink/contrast edges and background color barriers.
 * 4. Executes an iterative self-check verification loop (tighten ΔE if border/sky color
 *    leaks in; expand if connected matching pixels sit right outside the boundary).
 * 5. Extracts a crisp high-resolution outer contour via Moore-Neighbor boundary tracing
 *    + Ramer-Douglas-Peucker simplification (24-64 accurate vertices).
 */
import type { NormalizedBox, NormalizedPoint, StudioSegment } from './types';

export interface PixelPlotterStats {
  engine: 'webgl2' | 'cpu';
  iterations: number;
  purityScore: number; // 0..1 fraction matching target color vs background border
  expandedPixels: number;
  vertexCount: number;
  refined: boolean;
}

interface LabColor {
  L: number;
  a: number;
  b: number;
}

export function rgbToLab(r: number, g: number, b: number): LabColor {
  let rl = r / 255;
  let gl = g / 255;
  let bl = b / 255;
  rl = rl > 0.04045 ? Math.pow((rl + 0.055) / 1.055, 2.4) : rl / 12.92;
  gl = gl > 0.04045 ? Math.pow((gl + 0.055) / 1.055, 2.4) : gl / 12.92;
  bl = bl > 0.04045 ? Math.pow((bl + 0.055) / 1.055, 2.4) : bl / 12.92;

  const x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
  const y = (rl * 0.2126 + gl * 0.7152 + bl * 0.0722) / 1.0;
  const z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

export function hexToRgb(hex?: string): [number, number, number] | null {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function deltaE(c1: LabColor, c2: LabColor): number {
  return Math.hypot(c1.L - c2.L, c1.a - c2.a, c1.b - c2.b);
}

function pointInPolygon(x: number, y: number, poly: NormalizedPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Computes a normalized Sobel edge-magnitude map [0..1] using WebGL2 GLSL shader
 * when available in the browser, seamlessly falling back to typed-array CPU Sobel.
 */
function computeEdgeMap(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): { edges: Float32Array; engine: 'webgl2' | 'cpu' } {
  if (typeof document !== 'undefined') {
    try {
      const glCanvas = document.createElement('canvas');
      glCanvas.width = w;
      glCanvas.height = h;
      const gl = glCanvas.getContext('webgl2', { preserveDrawingBuffer: true });
      if (gl) {
        const vsSrc = `#version 300 es
          in vec2 a_pos;
          out vec2 v_uv;
          void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;
        const fsSrc = `#version 300 es
          precision mediump float;
          in vec2 v_uv;
          uniform sampler2D u_tex;
          uniform vec2 u_step;
          out vec4 o_col;
          float lum(vec2 uv) { vec3 c = texture(u_tex, uv).rgb; return dot(c, vec3(0.299, 0.587, 0.114)); }
          void main() {
            float tl = lum(v_uv + vec2(-u_step.x, -u_step.y));
            float t  = lum(v_uv + vec2(0.0, -u_step.y));
            float tr = lum(v_uv + vec2(u_step.x, -u_step.y));
            float l  = lum(v_uv + vec2(-u_step.x, 0.0));
            float r  = lum(v_uv + vec2(u_step.x, 0.0));
            float bl = lum(v_uv + vec2(-u_step.x, u_step.y));
            float b  = lum(v_uv + vec2(0.0, u_step.y));
            float br = lum(v_uv + vec2(u_step.x, u_step.y));
            float gx = -tl - 2.0*l - bl + tr + 2.0*r + br;
            float gy = -tl - 2.0*t - tr + bl + 2.0*b + br;
            float mag = clamp(length(vec2(gx, gy)), 0.0, 1.0);
            o_col = vec4(mag, mag, mag, 1.0);
          }`;
        const compile = (type: number, src: string) => {
          const sh = gl.createShader(type);
          if (!sh) return null;
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
        };
        const vs = compile(gl.VERTEX_SHADER, vsSrc);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        const prog = gl.createProgram();
        if (vs && fs && prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.useProgram(prog);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
              gl.STATIC_DRAW
            );
            const posLoc = gl.getAttribLocation(prog, 'a_pos');
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);

            gl.uniform2f(gl.getUniformLocation(prog, 'u_step'), 1 / w, 1 / h);
            gl.viewport(0, 0, w, h);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            const outPx = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, outPx);
            const edges = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++) edges[i] = outPx[i * 4] / 255;
            gl.deleteTexture(tex);
            gl.deleteBuffer(buf);
            gl.deleteProgram(prog);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            return { edges, engine: 'webgl2' };
          }
        }
      }
    } catch {
      // Fallback cleanly to CPU Sobel below
    }
  }

  // Exact CPU Sobel fallback
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    luma[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255;
  }
  const edges = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const tl = luma[(y - 1) * w + (x - 1)];
      const t = luma[(y - 1) * w + x];
      const tr = luma[(y - 1) * w + (x + 1)];
      const l = luma[y * w + (x - 1)];
      const r = luma[y * w + (x + 1)];
      const bl = luma[(y + 1) * w + (x - 1)];
      const b = luma[(y + 1) * w + x];
      const br = luma[(y + 1) * w + (x + 1)];
      const gx = -tl - 2 * l - bl + tr + 2 * r + br;
      const gy = -tl - 2 * t - tr + bl + 2 * b + br;
      edges[y * w + x] = Math.min(1, Math.hypot(gx, gy));
    }
  }
  return { edges, engine: 'cpu' };
}

function perpendicularDistance(pt: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return Math.hypot(pt.x - a.x, pt.y - a.y);
  return Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x) / len;
}

function simplifyRdp(points: NormalizedPoint[], epsilon: number): NormalizedPoint[] {
  if (points.length <= 3) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyRdp(points.slice(0, index + 1), epsilon);
    const right = simplifyRdp(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/**
 * Moore-Neighbor outer boundary tracer returning normalized ordered silhouette vertices.
 */
export function traceMaskOuterContour(mask: Uint8Array, w: number, h: number, maxVertices = 64): NormalizedPoint[] {
  // Find first foreground pixel scanning top-left -> bottom-right
  let startX = -1;
  let startY = -1;
  for (let y = 0; y < h && startY === -1; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        startX = x;
        startY = y;
        break;
      }
    }
  }
  if (startY === -1) return [];

  // 8-connected clockwise offsets starting West
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];
  const rawPts: NormalizedPoint[] = [];
  let cx = startX;
  let cy = startY;
  let backDir = 0; // entered from West
  const maxSteps = w * h * 2;

  for (let step = 0; step < maxSteps; step++) {
    rawPts.push({ x: (cx + 0.5) / w, y: (cy + 0.5) / h });
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const idx = (backDir + k) % 8;
      const nx = cx + dirs[idx][0];
      const ny = cy + dirs[idx][1];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny * w + nx]) {
        cx = nx;
        cy = ny;
        backDir = (idx + 4) % 8;
        found = true;
        break;
      }
    }
    if (!found || (cx === startX && cy === startY && step > 2)) break;
  }

  if (rawPts.length < 4) return [];
  // Split closed loop at the vertex farthest from rawPts[0] so RDP never collapses the loop
  let farIdx = Math.floor(rawPts.length / 2);
  let maxD = -1;
  for (let i = 1; i < rawPts.length; i++) {
    const d = Math.hypot(rawPts[i].x - rawPts[0].x, rawPts[i].y - rawPts[0].y);
    if (d > maxD) {
      maxD = d;
      farIdx = i;
    }
  }
  const firstHalf = rawPts.slice(0, farIdx + 1);
  const secondHalf = [...rawPts.slice(farIdx), rawPts[0]];
  let eps = 0.004;
  let simplified = [
    ...simplifyRdp(firstHalf, eps).slice(0, -1),
    ...simplifyRdp(secondHalf, eps).slice(0, -1),
  ];
  while (simplified.length > maxVertices && eps < 0.04) {
    eps *= 1.35;
    simplified = [
      ...simplifyRdp(firstHalf, eps).slice(0, -1),
      ...simplifyRdp(secondHalf, eps).slice(0, -1),
    ];
  }
  return simplified.slice(0, maxVertices);
}

/**
 * Pure deterministic Color-Code Pixel-Tracking & Expansion Refiner operating directly
 * on RGBA pixel buffers. Safe to call both in the browser and in Node unit tests.
 */
export function refineSegmentPolygonFromPixels(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  seedPolygon: NormalizedPoint[];
  bbox: NormalizedBox;
  hintHex?: string;
  category?: StudioSegment['category'];
  edgeMap?: Float32Array;
}): { polygon: NormalizedPoint[]; bbox: NormalizedBox; stats: PixelPlotterStats } {
  const { rgba, width: w, height: h, seedPolygon, bbox, hintHex, category } = params;

  // Never tighten full-scene background segments
  if (category === 'background') {
    return {
      polygon: seedPolygon,
      bbox,
      stats: { engine: 'cpu', iterations: 0, purityScore: 1, expandedPixels: 0, vertexCount: seedPolygon.length, refined: false },
    };
  }

  const edgeResult = params.edgeMap ? { edges: params.edgeMap, engine: 'cpu' as const } : computeEdgeMap(rgba, w, h);
  const edges = edgeResult.edges;

  // 1. Sample background colors around the outer expanded ring of the rough bbox
  const padX = Math.max(2, Math.round(bbox.w * w * 0.25));
  const padY = Math.max(2, Math.round(bbox.h * h * 0.25));
  const bx0 = Math.max(0, Math.floor(bbox.x * w) - padX);
  const by0 = Math.max(0, Math.floor(bbox.y * h) - padY);
  const bx1 = Math.min(w - 1, Math.ceil((bbox.x + bbox.w) * w) + padX);
  const by1 = Math.min(h - 1, Math.ceil((bbox.y + bbox.h) * h) + padY);

  const labCache = new Array<LabColor | null>(w * h).fill(null);
  const getLab = (p: number): LabColor => {
    let v = labCache[p];
    if (!v) {
      const i = p * 4;
      v = rgbToLab(rgba[i], rgba[i + 1], rgba[i + 2]);
      labCache[p] = v;
    }
    return v;
  };

  // Sample ONLY the outer perimeter of the expanded box (so spikes crossing inner padding
  // never pollute background samples!). Keep colors distinct from hintLab when given.
  const hintRgb = hexToRgb(hintHex);
  const hintLab = hintRgb ? rgbToLab(hintRgb[0], hintRgb[1], hintRgb[2]) : null;
  const rawBorderSamples: LabColor[] = [];
  for (let x = bx0; x <= bx1; x += 2) {
    rawBorderSamples.push(getLab(by0 * w + x));
    rawBorderSamples.push(getLab(by1 * w + x));
  }
  for (let y = by0 + 2; y < by1; y += 2) {
    rawBorderSamples.push(getLab(y * w + bx0));
    rawBorderSamples.push(getLab(y * w + bx1));
  }
  // Reject minority spikes crossing the perimeter (keep only colors that are non-hint)
  const bgSamples: LabColor[] = rawBorderSamples.filter(
    (c) => !hintLab || deltaE(c, hintLab) > 22
  );

  // 2. Gather candidate foreground seed colors inside the rough polygon (weighted toward hintHex if given)
  const fgSamples: LabColor[] = [];
  const seedPixels: number[] = [];

  for (let y = Math.floor(bbox.y * h); y <= Math.min(h - 1, Math.ceil((bbox.y + bbox.h) * h)); y++) {
    for (let x = Math.floor(bbox.x * w); x <= Math.min(w - 1, Math.ceil((bbox.x + bbox.w) * w)); x++) {
      const nx = (x + 0.5) / w;
      const ny = (y + 0.5) / h;
      if (!pointInPolygon(nx, ny, seedPolygon)) continue;
      const p = y * w + x;
      const c = getLab(p);
      // Skip pixels clearly matching outer perimeter background colors (unless close to hintHex)
      if (!hintLab || deltaE(c, hintLab) > 24) {
        let minBgDist = Infinity;
        for (let b = 0; b < bgSamples.length; b += 2) {
          const d = deltaE(c, bgSamples[b]);
          if (d < minBgDist) minBgDist = d;
        }
        if (bgSamples.length >= 6 && minBgDist < 12) continue;
      }
      fgSamples.push(c);
      seedPixels.push(p);
    }
  }

  if (seedPixels.length < 6) {
    return {
      polygon: seedPolygon,
      bbox,
      stats: { engine: edgeResult.engine, iterations: 1, purityScore: 0, expandedPixels: 0, vertexCount: seedPolygon.length, refined: false },
    };
  }

  // Choose primary object target color cluster (closest to hintHex if provided, else densest interior cluster)
  let targetLab: LabColor = hintLab ?? fgSamples[0];
  if (!hintLab || fgSamples.length > 0) {
    let bestScore = -1;
    let best = targetLab;
    const step = Math.max(1, Math.floor(fgSamples.length / 60));
    for (let i = 0; i < fgSamples.length; i += step) {
      const cand = fgSamples[i];
      let hits = 0;
      for (let j = 0; j < fgSamples.length; j += step) {
        if (deltaE(cand, fgSamples[j]) < 18) hits += 1;
      }
      const hintBonus = hintLab ? Math.max(0, 1 - deltaE(cand, hintLab) / 45) * (fgSamples.length / step) * 0.65 : 0;
      const score = hits + hintBonus;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    targetLab = best;
  }

  // Compute secondary cluster average (for anime cel-shaded highlights + shadow of same object!)
  const closeFg = fgSamples.filter((c) => deltaE(c, targetLab) < 26);
  const avgLab: LabColor = closeFg.length
    ? {
        L: closeFg.reduce((s, c) => s + c.L, 0) / closeFg.length,
        a: closeFg.reduce((s, c) => s + c.a, 0) / closeFg.length,
        b: closeFg.reduce((s, c) => s + c.b, 0) / closeFg.length,
      }
    : targetLab;

  // 3. Iterative Color-Code Verification & Expansion Loop (up to 3 passes)
  let tol = 22;
  let bestMask = new Uint8Array(w * h);
  let bestPurity = 0;
  let expandedPixels = 0;
  let iterations = 0;
  const maxAllowedPixels = Math.min(w * h * 0.65, Math.max(40, (bx1 - bx0 + 1) * (by1 - by0 + 1) * 0.92));

  for (let iter = 0; iter < 3; iter++) {
    iterations += 1;
    const mask = new Uint8Array(w * h);
    const queue: number[] = [];

    // Allow expanding into matching color pixels (even if Sobel edge is high right AT the
    // outer ink boundary, wait: stop crossing OUT of the object into different-colored sky/skin!).
    for (const p of seedPixels) {
      const d = deltaE(getLab(p), avgLab);
      if (d <= tol * 0.9 && edges[p] < 0.85) {
        mask[p] = 1;
        queue.push(p);
      }
    }
    if (queue.length < 4) {
      tol += 8;
      continue;
    }

    let head = 0;
    let count = queue.length;
    while (head < queue.length && count < maxAllowedPixels) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      const neighbors = [
        x > bx0 ? p - 1 : -1,
        x < bx1 ? p + 1 : -1,
        y > by0 ? p - w : -1,
        y < by1 ? p + w : -1,
      ];
      for (const np of neighbors) {
        if (np < 0 || mask[np]) continue;
        const nc = getLab(np);
        const fgDist = deltaE(nc, avgLab);
        if (fgDist > tol) continue;
        // Hard Sobel ink barrier stops bleeding into same-luminance neighbors unless very close in color
        if (edges[np] > 0.42 && fgDist > 10) continue;
        // Verify pixel is genuinely closer to foreground color code than border background colors
        let bgDist = Infinity;
        for (let b = 0; b < bgSamples.length; b += 3) {
          const d = deltaE(nc, bgSamples[b]);
          if (d < bgDist) bgDist = d;
        }
        if (bgSamples.length >= 6 && bgDist + 4 < fgDist) continue;
        mask[np] = 1;
        queue.push(np);
        count += 1;
      }
    }

    // Color-code purity verification check
    let matchCount = 0;
    let expanded = 0;
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const p = y * w + x;
        if (!mask[p]) continue;
        if (deltaE(getLab(p), avgLab) <= tol * 0.95) matchCount += 1;
        if (!pointInPolygon((x + 0.5) / w, (y + 0.5) / h, seedPolygon)) expanded += 1;
      }
    }
    const purity = count > 0 ? matchCount / count : 0;
    if (purity >= bestPurity && count >= 12) {
      bestMask = mask;
      bestPurity = purity;
      expandedPixels = expanded;
    }

    if (purity < 0.72) {
      // Background leaked in -> tighten ΔE tolerance & re-run
      tol = Math.max(12, tol - 5);
    } else if (expanded === 0 && iter === 0) {
      // Try gently expanding once to capture shaded/highlighted outer spikes
      tol = Math.min(34, tol + 6);
    } else {
      break;
    }
  }

  // Fill tiny 1px interior holes so ink highlight dots don't punch Swiss cheese in the mask
  const filled = new Uint8Array(bestMask);
  for (let y = by0 + 1; y < by1; y++) {
    for (let x = bx0 + 1; x < bx1; x++) {
      const p = y * w + x;
      if (bestMask[p]) continue;
      const nb = bestMask[p - 1] + bestMask[p + 1] + bestMask[p - w] + bestMask[p + w];
      if (nb >= 3) filled[p] = 1;
    }
  }

  const contour = traceMaskOuterContour(filled, w, h, 48);
  if (contour.length < 4) {
    return {
      polygon: seedPolygon,
      bbox,
      stats: { engine: edgeResult.engine, iterations, purityScore: bestPurity, expandedPixels, vertexCount: seedPolygon.length, refined: false },
    };
  }

  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const pt of contour) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const refinedBox: NormalizedBox = {
    x: Math.max(0, minX),
    y: Math.max(0, minY),
    w: Math.max(0.025, Math.min(1 - minX, maxX - minX)),
    h: Math.max(0.025, Math.min(1 - minY, maxY - minY)),
  };

  return {
    polygon: contour,
    bbox: refinedBox,
    stats: {
      engine: edgeResult.engine,
      iterations,
      purityScore: Number(bestPurity.toFixed(3)),
      expandedPixels,
      vertexCount: contour.length,
      refined: true,
    },
  };
}

/**
 * Browser entrypoint: computes one shared GPU WebGL2 edge map for the active image
 * and refines every detected non-background segment to pixel-accurate color-tracked contours.
 */
export function refineSegmentsWithPixelPlotter(
  img: HTMLImageElement,
  segments: StudioSegment[],
  maxDim = 256
): { segments: StudioSegment[]; engine: 'webgl2' | 'cpu'; refinedCount: number } {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(32, Math.round(img.naturalWidth * scale));
  const h = Math.max(32, Math.round(img.naturalHeight * scale));
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return { segments, engine: 'cpu', refinedCount: 0 };

  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const sharedEdges = computeEdgeMap(rgba, w, h);
  let refinedCount = 0;

  const next = segments.map((seg) => {
    if (seg.isGroup || seg.category === 'background' || !seg.polygon || seg.polygon.length < 3) {
      return seg;
    }
    const res = refineSegmentPolygonFromPixels({
      rgba,
      width: w,
      height: h,
      seedPolygon: seg.polygon,
      bbox: seg.bbox,
      hintHex: seg.dominantColor,
      category: seg.category,
      edgeMap: sharedEdges.edges,
    });
    if (res.stats.refined && res.polygon.length >= 6) {
      refinedCount += 1;
      return { ...seg, polygon: res.polygon, bbox: res.bbox };
    }
    return seg;
  });

  return { segments: next, engine: sharedEdges.engine, refinedCount };
}
