/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Universal Pixel Heat-Map Depth & Solid Carved Stone 3D Engine.
 * Works identically on ANY image (watch, anime character, jacket, stacked props, scenery)
 * with ZERO hardcoded primitives, ZERO fake templates, and ZERO heavy models:
 *
 * 1. Computes multi-cue normalized Depth Heat Map (0..1) from real image pixels:
 *    - Silhouette Inflation (exact Euclidean Distance Transform dome from mask/subject)
 *    - Fine Shading Engraving (Shape-from-Shading luminance + high-pass detail pop)
 *    - Warm/Chromatic Aerial Lift (subtle natural depth bias for vivid foreground hues)
 *    - Edge-Aware Fast Guided Filter Grading (silky smooth stone curves, crisp bezel/hair edges)
 * 2. Scientific Turbo Heat-Map colorizer for inspecting depth gradients clearly.
 * 3. Builds a WATER-TIGHT solid double-sided Three.js BufferGeometry mesh
 *    (carved real front relief + sculpted rounded solid backside + sealed edge wall)
 *    mapped 1:1 to the real image texture — rotating 360° never looks hollow or fake!
 */
import * as THREE from 'three';
import {
  applyFastGuidedFilterAlpha,
  boxFilterFloat,
  computeSpellingTField,
  runBackgroundExclusionObjectFlow,
} from './spelling-t';

export interface DepthHeatmapParams {
  depthCarve: number; // 0.1..1.4 overall front relief height
  engraveStrength: number; // 0..1 fine luminance engraving into the carved surface
  smoothness: number; // 1..8 guided filter smoothing radius
  backThickness: number; // 0.05..1.0 solid rounded backside volume
  silhouetteCutoff: number; // 0.05..0.5 mask threshold (0 = full-frame sculpted slab)
}

export interface DepthHeatmapResult {
  width: number;
  height: number;
  depthMap: Float32Array; // 0..1 smooth graded depth heat map
  mask: Float32Array; // 0..1 subject mask (1 everywhere when full-frame)
  backDepthMap: Float32Array; // 0..1 rounded solid rear depth profile
  rgba: Uint8ClampedArray;
}

export const DEFAULT_HEATMAP_PARAMS: DepthHeatmapParams = {
  depthCarve: 0.42,
  engraveStrength: 0.28,
  smoothness: 5,
  backThickness: 0.46,
  silhouetteCutoff: 0.14,
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Exact O(N) squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher).
 */
function computeEDT(mask: Float32Array | Uint8Array, width: number, height: number, cutoff: number): Float32Array {
  const n = width * height;
  const INF = 1e12;
  const grid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    grid[i] = mask[i] >= cutoff ? INF : 0;
  }

  const maxDim = Math.max(width, height);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  const f = new Float32Array(maxDim);

  const edt1d = (len: number): Float32Array => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    const d = new Float32Array(len);
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const dx = q - v[k];
      d[q] = dx * dx + f[v[k]];
    }
    return d;
  };

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    const col = edt1d(height);
    for (let y = 0; y < height; y++) grid[y * width + x] = col[y];
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = grid[row + x];
    const line = edt1d(width);
    for (let x = 0; x < width; x++) grid[row + x] = Math.sqrt(line[x]);
  }
  return grid;
}

/**
 * Computes a silky-smooth, multi-cue Depth Heat Map from ANY real image + optional mask.
 */
export function computeDepthHeatmap(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  externalMask?: Float32Array | Uint8Array;
  sculptParams?: Partial<DepthHeatmapParams>;
}): DepthHeatmapResult {
  const { rgba, width, height, externalMask } = params;
  const cfg = { ...DEFAULT_HEATMAP_PARAMS, ...params.sculptParams };
  const n = width * height;

  // Determine foreground mask (explicit segment mask, else Spelling T BG-exclusion flow)
  let mask: Float32Array = new Float32Array(n);
  if (externalMask && externalMask.length === n) {
    for (let i = 0; i < n; i++) {
      const v = externalMask[i];
      mask[i] = v > 1 ? v / 255 : clamp(v, 0, 1);
    }
  } else {
    const field = computeSpellingTField(rgba, width, height);
    const obj = runBackgroundExclusionObjectFlow({ rgba, field });
    mask = obj.alphaMatte;
  }

  // Fallback to clean full-frame carved stone slab if:
  // (a) mask covers almost nothing, OR
  // (b) mask hits > 55% of image / touches 3+ borders (typical scenic landscape/portrait frames)
  let activeCount = 0;
  for (let i = 0; i < n; i++) if (mask[i] >= cfg.silhouetteCutoff) activeCount++;
  let borderTouches = 0;
  if (!externalMask) {
    let topH = 0, botH = 0, leftH = 0, rightH = 0;
    for (let x = 0; x < width; x++) {
      if (mask[x] >= cfg.silhouetteCutoff) topH++;
      if (mask[(height - 1) * width + x] >= cfg.silhouetteCutoff) botH++;
    }
    for (let y = 0; y < height; y++) {
      if (mask[y * width] >= cfg.silhouetteCutoff) leftH++;
      if (mask[y * width + (width - 1)] >= cfg.silhouetteCutoff) rightH++;
    }
    if (topH > width * 0.18) borderTouches++;
    if (botH > width * 0.18) borderTouches++;
    if (leftH > height * 0.18) borderTouches++;
    if (rightH > height * 0.18) borderTouches++;
  }
  const isFullFrame =
    activeCount < n * 0.025 ||
    (!externalMask && (activeCount > n * 0.58 || borderTouches >= 3));
  if (isFullFrame) {
    mask.fill(1);
  }

  // 1. Silhouette Inflation Dome (carved volume thickness)
  const edt = computeEDT(mask, width, height, cfg.silhouetteCutoff);
  let maxD = 1;
  for (let i = 0; i < n; i++) {
    if (edt[i] > maxD) maxD = edt[i];
  }

  // 2. Luminance, high-pass engraving relief & warm/chroma aerial lift
  const lum = new Float32Array(n);
  const chromaLift = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = rgba[o] / 255;
    const g = rgba[o + 1] / 255;
    const b = rgba[o + 2] / 255;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 1e-4 ? (maxC - minC) / maxC : 0;
    const warmth = r - b; // warm hues pop subtly forward vs cool skies
    chromaLift[i] = clamp(0.5 + warmth * 0.22 + sat * 0.18, 0, 1);
  }

  const macroLum = boxFilterFloat(lum, width, height, 6);
  const smoothMacroLum = boxFilterFloat(macroLum, width, height, 4);
  const smoothChroma = boxFilterFloat(chromaLift, width, height, 5);
  // Subtle rounded edge pillow for full-frame slabs (looks like a beveled carved stone tablet!)
  const slabBevel = new Float32Array(n);
  if (isFullFrame) {
    const padX = Math.max(4, width * 0.06);
    const padY = Math.max(4, height * 0.06);
    for (let y = 0; y < height; y++) {
      const dy = Math.min(y, height - 1 - y) / padY;
      for (let x = 0; x < width; x++) {
        const dx = Math.min(x, width - 1 - x) / padX;
        const edge = clamp(Math.min(dx, dy), 0, 1);
        slabBevel[y * width + x] = edge * edge * (3 - 2 * edge); // smoothstep bevel
      }
    }
  }

  // Separate MACRO sculptural depth (silky smooth vertices, zero porcupine spikes!)
  // from MICRO engraving (crisp fine detail clamped softly for bumpMap + gentle relief).
  const rawFront = new Float32Array(n);
  const rawBack = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const m = mask[i];
    if (!isFullFrame && m < cfg.silhouetteCutoff * 0.6) {
      rawFront[i] = 0;
      rawBack[i] = 0;
      continue;
    }

    const nd = isFullFrame ? slabBevel[i] : clamp(edt[i] / maxD, 0, 1);
    const dome = isFullFrame
      ? 0.34 + 0.16 * nd + 0.12 * smoothChroma[i]
      : Math.sqrt(Math.max(0, 1 - (1 - nd) * (1 - nd)));

    // Gentle clamped macro shading keeps bezels/cheeks/shoulders rounded & watch hands spike-free!
    const macroShade = clamp((smoothMacroLum[i] - 0.45) * 0.28, -0.14, 0.14);
    const microHighPass = clamp((lum[i] - macroLum[i]) * 0.16, -0.055, 0.055);
    // Natural aerial perspective for full-frame scenes (lower foreground closer, upper sky further)
    const yIdx = Math.floor(i / width);
    const verticalLift = isFullFrame ? (yIdx / Math.max(1, height - 1) - 0.35) * 0.28 : 0;

    const depthVal =
      dome * 0.78 +
      smoothChroma[i] * 0.12 +
      verticalLift +
      (macroShade + microHighPass) * cfg.engraveStrength * (isFullFrame ? 1.0 : 0.35 + 0.65 * nd);

    rawFront[i] = clamp(depthVal, 0, 1) * (isFullFrame ? 1 : clamp(m * 1.15, 0, 1));
    // Solid rounded backside volume mirrors the silhouette dome cleanly!
    const backDome = isFullFrame ? 0.38 + 0.12 * nd : Math.pow(dome, 0.85) * 0.78;
    rawBack[i] = backDome * cfg.backThickness * (isFullFrame ? 1 : clamp(m * 1.15, 0, 1));
  }

  // 3. Edge-aware Fast Guided Filter grades depth onto real edges, then TWO silky macro
  //    stone-smoothing passes eliminate EVERY jagged triangle spike on watch dials & anime hair!
  const smoothR = Math.max(2, Math.round(cfg.smoothness));
  const guided = applyFastGuidedFilterAlpha(rgba, rawFront, width, height, {
    radius: smoothR,
    eps: 0.02,
  });
  const marblePass1 = boxFilterFloat(guided, width, height, Math.max(2, Math.round(smoothR * 0.75)));
  const marblePass2 = boxFilterFloat(marblePass1, width, height, Math.max(1, Math.round(smoothR * 0.45)));
  const backGraded = boxFilterFloat(rawBack, width, height, Math.max(3, smoothR));

  // Normalize active foreground depth cleanly across 0.04..1.0 for vivid heat-map contrast
  let minF = 1;
  let maxF = 0;
  for (let i = 0; i < n; i++) {
    if (mask[i] >= cfg.silhouetteCutoff) {
      if (marblePass2[i] < minF) minF = marblePass2[i];
      if (marblePass2[i] > maxF) maxF = marblePass2[i];
    }
  }
  const span = Math.max(0.08, maxF - minF);
  const depthMap = new Float32Array(n);
  const backDepthMap = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!isFullFrame && mask[i] < cfg.silhouetteCutoff * 0.7) {
      depthMap[i] = 0;
      backDepthMap[i] = 0;
    } else {
      depthMap[i] = clamp((marblePass2[i] - minF) / span, 0, 1);
      backDepthMap[i] = clamp(backGraded[i], 0, 1);
    }
  }

  return {
    width,
    height,
    depthMap,
    mask,
    backDepthMap,
    rgba: new Uint8ClampedArray(rgba),
  };
}

/**
 * Turbo-like scientific heat map palette (deep blue = far -> cyan -> green -> yellow -> red = closest).
 */
export function sampleHeatmapRgb(t: number): [number, number, number] {
  const x = clamp(t, 0, 1);
  // Smooth polynomial approximation of perceptual Turbo colormap
  const r = clamp(0.1357 + x * (4.6153 + x * (-42.6603 + x * (132.1310 + x * (-152.9423 + x * 59.2863)))), 0, 1);
  const g = clamp(0.0914 + x * (2.1941 + x * (4.8429 + x * (-14.1850 + x * (4.2772 + x * 2.8295)))), 0, 1);
  const b = clamp(0.1066 + x * (12.6419 + x * (-60.5820 + x * (110.3627 + x * (-89.9031 + x * 27.3482)))), 0, 1);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

/**
 * Renders the normalized depth heat map into an RGBA canvas data URL (used as 3D texture or chat ref!).
 */
export function buildHeatmapTextureCanvas(res: DepthHeatmapResult, mode: 'heatmap' | 'grayscale'): HTMLCanvasElement {
  const { width, height, depthMap, mask } = res;
  const cvs = document.createElement('canvas');
  cvs.width = width;
  cvs.height = height;
  const ctx = cvs.getContext('2d');
  if (!ctx) return cvs;
  const img = ctx.createImageData(width, height);
  const d = img.data;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (mask[i] < 0.08) {
      d[o] = 16;
      d[o + 1] = 20;
      d[o + 2] = 28;
      d[o + 3] = 255;
      continue;
    }
    const v = depthMap[i];
    if (mode === 'grayscale') {
      const g = Math.round(v * 255);
      d[o] = g;
      d[o + 1] = g;
      d[o + 2] = g;
    } else {
      const [r, g, b] = sampleHeatmapRgb(v);
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
    }
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cvs;
}

/**
 * Builds a solid, double-sided, carved Three.js BufferGeometry directly from the image's
 * graded depth heat map! Includes:
 * - Front carved surface (1:1 UV mapped to the REAL photo/artwork)
 * - Solid tapered rounded backside (mirrors the exact silhouette so 180° back view is solid!)
 * - Sealed side perimeter walls connecting front rim to back rim (zero hollow gap edges!)
 */
export function buildCarvedSolidGeometry(
  res: DepthHeatmapResult,
  depthScale = 0.68,
  cutoff = 0.12
): { geometry: THREE.BufferGeometry; aspect: number; triangleCount: number } {
  const { width: w, height: h, depthMap, backDepthMap, mask } = res;
  const aspect = w / Math.max(1, h);
  const spanX = aspect >= 1 ? 2.4 : 2.4 * aspect;
  const spanY = aspect >= 1 ? 2.4 / aspect : 2.4;
  const n = w * h;

  const active = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    active[i] = mask[i] >= cutoff ? 1 : 0;
  }

  // Front vertices: [0..n-1], Back vertices: [n..2n-1]
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);

  for (let y = 0; y < h; y++) {
    const v = 1 - y / Math.max(1, h - 1);
    const py = (0.5 - y / Math.max(1, h - 1)) * spanY;
    for (let x = 0; x < w; x++) {
      const u = x / Math.max(1, w - 1);
      const px = (x / Math.max(1, w - 1) - 0.5) * spanX;
      const i = y * w + x;

      const fz = depthMap[i] * depthScale;
      const bz = -Math.max(0.03, backDepthMap[i]) * depthScale * 0.85;

      // Front vertex
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = active[i] ? fz : 0;
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;

      // Back vertex (exact same silhouette X,Y, negative sculpted Z)
      const bi = n + i;
      positions[bi * 3] = px;
      positions[bi * 3 + 1] = py;
      positions[bi * 3 + 2] = active[i] ? bz : 0;
      uvs[bi * 2] = u;
      uvs[bi * 2 + 1] = v;
    }
  }

  const indices: number[] = [];
  const isCellActive = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < w - 1 &&
    y < h - 1 &&
    active[y * w + x] === 1 &&
    active[y * w + x + 1] === 1 &&
    active[(y + 1) * w + x] === 1 &&
    active[(y + 1) * w + x + 1] === 1;

  // Front carved faces + mirrored Back solid faces
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      if (!isCellActive(x, y)) continue;
      const a = y * w + x;
      const b = a + 1;
      const c = a + w;
      const d = c + 1;
      // Front CCW (+Z facing)
      indices.push(a, c, b, b, c, d);
      // Back CW (-Z facing)
      indices.push(n + a, n + b, n + c, n + b, n + d, n + c);

      // Seal outer silhouette side walls wherever adjacent cell is empty!
      if (!isCellActive(x, y - 1)) {
        // Top rim
        indices.push(a, b, n + a, b, n + b, n + a);
      }
      if (!isCellActive(x, y + 1)) {
        // Bottom rim
        indices.push(c, n + c, d, d, n + c, n + d);
      }
      if (!isCellActive(x - 1, y)) {
        // Left rim
        indices.push(a, n + a, c, c, n + a, n + c);
      }
      if (!isCellActive(x + 1, y)) {
        // Right rim
        indices.push(b, d, n + b, d, n + d, n + b);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return { geometry, aspect, triangleCount: Math.floor(indices.length / 3) };
}
