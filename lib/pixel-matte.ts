/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * High-Precision Binary Matte & Multi-Seed Pixel-Flow Ink-Bridge Tracker:
 * 1. Converts AI binary masks (white-on-black or green-on-black) into exact pixel
 *    alpha bitmaps + razor-sharp corner-preserving contours (no rounded Q-curve blobs!).
 * 2. Provides a local multi-seed CIELAB pixel-flow tracker that bridges 1-3px dark
 *    anime ink lines separating hair tufts while halting cleanly at skin/sky/clothing.
 */
import { rgbToLab, hexToRgb } from './pixel-plotter';
import type { NormalizedBox, NormalizedPoint } from './types';

export interface BinaryMaskResult {
  binary: Uint8Array;
  width: number;
  height: number;
  polygon: NormalizedPoint[];
  bbox: NormalizedBox;
  fgCount: number;
  fgRatio: number;
  maskDataUrl?: string;
}

function perpDistance(p: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpOpen(pts: NormalizedPoint[], eps: number): NormalizedPoint[] {
  if (pts.length <= 2) return pts;
  let maxDist = -1;
  let idx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpOpen(pts.slice(0, idx + 1), eps);
    const right = rdpOpen(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Corner-preserving closed Moore-Neighbor boundary tracer for sharp anime spikes.
 * Uses tight RDP simplification (default eps 0.0022, up to 220 vertices) so spike tips stay sharp!
 */
export function traceSharpMaskContour(
  mask: Uint8Array,
  w: number,
  h: number,
  maxVertices = 220,
  eps = 0.0022
): NormalizedPoint[] {
  const isOn = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let sx = -1;
  let sy = -1;
  outer: for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isOn(x, y)) {
        sx = x;
        sy = y;
        break outer;
      }
    }
  }
  if (sx === -1) return [];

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
  const raw: NormalizedPoint[] = [];
  let cx = sx;
  let cy = sy;
  const initBx = sx - 1;
  const initBy = sy;
  let bx = initBx;
  let by = initBy;
  const maxSteps = Math.min(16000, Math.max(512, (w + h) * 16));
  const visitedEdges = new Set<number>();
  for (let step = 0; step < maxSteps; step++) {
    raw.push({ x: (cx + 0.5) / w, y: (cy + 0.5) / h });
    let backIdx = 0;
    for (let d = 0; d < 8; d++) {
      if (cx + dirs[d][0] === bx && cy + dirs[d][1] === by) {
        backIdx = d;
        break;
      }
    }
    let found = false;
    for (let i = 1; i <= 8; i++) {
      const idx = (backIdx + i) % 8;
      const nx = cx + dirs[idx][0];
      const ny = cy + dirs[idx][1];
      if (isOn(nx, ny)) {
        const edgeKey = ((cy * w + cx) << 3) | idx;
        if (step > 4 && visitedEdges.has(edgeKey)) {
          found = false;
          break;
        }
        visitedEdges.add(edgeKey);
        const prevIdx = (idx + 7) % 8;
        bx = cx + dirs[prevIdx][0];
        by = cy + dirs[prevIdx][1];
        cx = nx;
        cy = ny;
        found = true;
        break;
      }
    }
    if (!found || (cx === sx && cy === sy && step > 2 && bx === initBx && by === initBy)) break;
  }
  if (raw.length < 4) return raw;

  // Split closed loop at farthest vertex from start so RDP preserves every spike tip cleanly
  let farIdx = 0;
  let farDist = -1;
  for (let i = 1; i < raw.length; i++) {
    const d = Math.hypot(raw[i].x - raw[0].x, raw[i].y - raw[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const half1 = rdpOpen(raw.slice(0, farIdx + 1), eps);
  const half2 = rdpOpen([...raw.slice(farIdx), raw[0]], eps);
  let merged = [...half1.slice(0, -1), ...half2.slice(0, -1)];
  let curEps = eps;
  while (merged.length > maxVertices && curEps < 0.03) {
    curEps *= 1.35;
    const h1 = rdpOpen(raw.slice(0, farIdx + 1), curEps);
    const h2 = rdpOpen([...raw.slice(farIdx), raw[0]], curEps);
    merged = [...h1.slice(0, -1), ...h2.slice(0, -1)];
  }
  return merged;
}

/**
 * Removes tiny disconnected dust specks (keeps components >= minFraction of largest component)
 * and fills tiny interior pinholes.
 */
export function cleanBinaryMask(
  mask: Uint8Array,
  w: number,
  h: number,
  minFraction = 0.015
): Uint8Array {
  const n = w * h;
  const visited = new Int32Array(n);
  const compSizes: number[] = [0];
  let compId = 0;
  const stack = new Int32Array(n);

  for (let i = 0; i < n; i++) {
    if (!mask[i] || visited[i]) continue;
    compId += 1;
    let sp = 0;
    stack[sp++] = i;
    visited[i] = compId;
    let size = 0;
    while (sp > 0) {
      const p = stack[--sp];
      size += 1;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && mask[p - 1] && !visited[p - 1]) { visited[p - 1] = compId; stack[sp++] = p - 1; }
      if (x + 1 < w && mask[p + 1] && !visited[p + 1]) { visited[p + 1] = compId; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !visited[p - w]) { visited[p - w] = compId; stack[sp++] = p - w; }
      if (y + 1 < h && mask[p + w] && !visited[p + w]) { visited[p + w] = compId; stack[sp++] = p + w; }
    }
    compSizes.push(size);
  }

  let maxComp = 0;
  for (let c = 1; c < compSizes.length; c++) {
    if (compSizes[c] > maxComp) maxComp = compSizes[c];
  }
  const threshold = Math.max(8, Math.floor(maxComp * minFraction));
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (visited[i] > 0 && compSizes[visited[i]] >= threshold) {
      out[i] = 1;
    }
  }

  // Fill tiny 1px pinholes without closing real gaps between spikes
  const filled = new Uint8Array(out);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (!out[p] && out[p - 1] + out[p + 1] + out[p - w] + out[p + w] >= 3) {
        filled[p] = 1;
      }
    }
  }
  return filled;
}

export function computeMaskBounds(mask: Uint8Array, w: number, h: number): { bbox: NormalizedBox; fgCount: number } {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let fgCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        fgCount += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (fgCount === 0) {
    return { bbox: { x: 0, y: 0, w: 0.05, h: 0.05 }, fgCount: 0 };
  }
  const bx = minX / w;
  const by = minY / h;
  return {
    bbox: {
      x: Math.max(0, bx),
      y: Math.max(0, by),
      w: Math.max(0.02, Math.min(1 - bx, (maxX + 1 - minX) / w)),
      h: Math.max(0.02, Math.min(1 - by, (maxY + 1 - minY) / h)),
    },
    fgCount,
  };
}

/**
 * Renders a crisp white alpha PNG data URL aligned to the image dimensions for
 * pixel-exact CSS `mask-image` overlays and exact transparent cutouts.
 */
export function buildBinaryMaskDataUrl(mask: Uint8Array, w: number, h: number): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return undefined;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const on = mask[i] ? 255 : 0;
    img.data[o] = 255;
    img.data[o + 1] = 255;
    img.data[o + 2] = 255;
    img.data[o + 3] = on;
  }
  ctx.putImageData(img, 0, 0);
  return cvs.toDataURL('image/png');
}

/**
 * Converts a generated binary matte image (pure white on black, or pure green #00FF00 on black)
 * into a clean, noise-free pixel alpha bitmap + sharp spike-preserving polygon contour.
 */
export function extractMaskFromBinaryMatte(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  polarity?: 'white_on_black' | 'green_on_black' | 'auto';
  emitDataUrl?: boolean;
}): BinaryMaskResult {
  const { rgba, width: w, height: h } = params;
  const n = w * h;
  const pol = params.polarity ?? 'auto';
  let mode: 'white_on_black' | 'green_on_black' =
    pol === 'auto' ? 'white_on_black' : pol;

  if (pol === 'auto') {
    let greenDom = 0;
    for (let i = 0; i < n; i += 4) {
      const o = i * 4;
      if (rgba[o + 1] > 140 && rgba[o + 1] - Math.max(rgba[o], rgba[o + 2]) > 55) {
        greenDom += 1;
      }
    }
    if (greenDom > n * 0.005) mode = 'green_on_black';
  }

  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    if (mode === 'green_on_black') {
      const score = g - Math.max(r, b);
      raw[i] = g > 95 && score > 35 ? 1 : 0;
    } else {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      raw[i] = lum > 128 ? 1 : 0;
    }
  }

  const cleaned = cleanBinaryMask(raw, w, h, 0.012);
  const { bbox, fgCount } = computeMaskBounds(cleaned, w, h);
  // Iterative-safe contour trace on max 256px copy if image is huge so RDP is instant (<5ms)
  let traceMask = cleaned;
  let tw = w;
  let th = h;
  if (Math.max(w, h) > 256) {
    const sc = 256 / Math.max(w, h);
    tw = Math.max(24, Math.round(w * sc));
    th = Math.max(24, Math.round(h * sc));
    traceMask = new Uint8Array(tw * th);
    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.floor((y / th) * h));
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.floor((x / tw) * w));
        traceMask[y * tw + x] = cleaned[sy * w + sx];
      }
    }
  }
  const polygon = traceSharpMaskContour(traceMask, tw, th, 220, 0.0022);
  return {
    binary: cleaned,
    width: w,
    height: h,
    polygon,
    bbox,
    fgCount,
    fgRatio: fgCount / Math.max(1, n),
    maskDataUrl: params.emitDataUrl !== false ? buildBinaryMaskDataUrl(cleaned, w, h) : undefined,
  };
}

function dilateBinary(src: Uint8Array, w: number, h: number, radius = 1): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -radius; dy <= radius && !on; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (src[ny * w + nx]) { on = 1; break; }
        }
      }
      out[y * w + x] = on;
    }
  }
  return out;
}

function erodeBinary(src: Uint8Array, w: number, h: number, radius = 1): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let all = 1;
      for (let dy = -radius; dy <= radius && all; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) { all = 0; break; }
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || !src[ny * w + nx]) { all = 0; break; }
        }
      }
      out[y * w + x] = all;
    }
  }
  return out;
}

/**
 * Multi-Seed Pixel-Flow Ink-Bridge Tracker:
 * Clusters foreground CIELAB colors from positive seed points, excludes negative
 * seed colors (face skin, sky, hoodie, background), bridges thin 1-3px dark anime
 * ink lines via morphological closing, and keeps the connected component(s) tied
 * to the positive seeds with sharp spike-preserving contours.
 */
export function trackPixelsAcrossInkLines(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  positivePoints: NormalizedPoint[];
  negativePoints?: NormalizedPoint[];
  hintHex?: string;
  emitDataUrl?: boolean;
}): BinaryMaskResult {
  const { rgba, width: w, height: h } = params;
  const n = w * h;
  const labs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const c = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
    labs[i * 3] = c.L;
    labs[i * 3 + 1] = c.a;
    labs[i * 3 + 2] = c.b;
  }
  const distLab = (i: number, L: number, a: number, b: number) =>
    Math.hypot(labs[i * 3] - L, labs[i * 3 + 1] - a, labs[i * 3 + 2] - b);

  // Sample positive color prototypes around each positive seed (ignore black ink lines L < 18)
  const posSeeds: Array<[number, number, number]> = [];
  for (const pt of params.positivePoints) {
    const px = Math.max(0, Math.min(w - 1, Math.round(pt.x * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.round(pt.y * (h - 1))));
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = Math.max(0, Math.min(w - 1, px + dx));
        const y = Math.max(0, Math.min(h - 1, py + dy));
        const idx = y * w + x;
        const L = labs[idx * 3];
        if (L > 16) posSeeds.push([L, labs[idx * 3 + 1], labs[idx * 3 + 2]]);
      }
    }
  }
  const hint = hexToRgb(params.hintHex);
  if (hint) {
    const hl = rgbToLab(hint[0], hint[1], hint[2]);
    posSeeds.push([hl.L, hl.a, hl.b]);
  }
  if (posSeeds.length === 0) {
    return {
      binary: new Uint8Array(n),
      width: w,
      height: h,
      polygon: [],
      bbox: { x: 0, y: 0, w: 0.05, h: 0.05 },
      fgCount: 0,
      fgRatio: 0,
    };
  }

  // Sample negative color prototypes (explicit neg points + outer frame border)
  const negSeeds: Array<[number, number, number]> = [];
  for (const pt of params.negativePoints ?? []) {
    const px = Math.max(0, Math.min(w - 1, Math.round(pt.x * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.round(pt.y * (h - 1))));
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = Math.max(0, Math.min(w - 1, px + dx));
        const y = Math.max(0, Math.min(h - 1, py + dy));
        const idx = y * w + x;
        negSeeds.push([labs[idx * 3], labs[idx * 3 + 1], labs[idx * 3 + 2]]);
      }
    }
  }
  // Subsample outer perimeter to reject sky/background automatically
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 16))) {
    const t = x;
    const b = (h - 1) * w + x;
    negSeeds.push([labs[t * 3], labs[t * 3 + 1], labs[t * 3 + 2]]);
    negSeeds.push([labs[b * 3], labs[b * 3 + 1], labs[b * 3 + 2]]);
  }

  // Build color-similarity mask (closer to positive seeds than negative seeds)
  const candidate = new Uint8Array(n);
  const posTol = 28;
  for (let i = 0; i < n; i++) {
    let minPos = Infinity;
    for (let k = 0; k < posSeeds.length; k += 2) {
      const s = posSeeds[k];
      const d = distLab(i, s[0], s[1], s[2]);
      if (d < minPos) minPos = d;
    }
    if (minPos > posTol) continue;
    let minNeg = Infinity;
    for (let k = 0; k < negSeeds.length; k += 2) {
      const s = negSeeds[k];
      const d = distLab(i, s[0], s[1], s[2]);
      if (d < minNeg) minNeg = d;
    }
    if (negSeeds.length > 0 && minNeg + 3 < minPos) continue;
    candidate[i] = 1;
  }

  // Morphological close (radius 2) leaps cleanly across 1-3px dark anime ink lines between tufts!
  const bridged = erodeBinary(dilateBinary(candidate, w, h, 2), w, h, 2);
  // Keep ONLY connected component(s) that touch a positive seed region
  const kept = new Uint8Array(n);
  const queue = new Int32Array(n);
  for (const pt of params.positivePoints) {
    const sx = Math.max(0, Math.min(w - 1, Math.round(pt.x * (w - 1))));
    const sy = Math.max(0, Math.min(h - 1, Math.round(pt.y * (h - 1))));
    let seedIdx = -1;
    for (let r = 0; r <= 6 && seedIdx === -1; r++) {
      for (let dy = -r; dy <= r && seedIdx === -1; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = Math.max(0, Math.min(w - 1, sx + dx));
          const y = Math.max(0, Math.min(h - 1, sy + dy));
          if (bridged[y * w + x]) { seedIdx = y * w + x; break; }
        }
      }
    }
    if (seedIdx === -1 || kept[seedIdx]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = seedIdx;
    kept[seedIdx] = 1;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && bridged[p - 1] && !kept[p - 1]) { kept[p - 1] = 1; queue[tail++] = p - 1; }
      if (x + 1 < w && bridged[p + 1] && !kept[p + 1]) { kept[p + 1] = 1; queue[tail++] = p + 1; }
      if (y > 0 && bridged[p - w] && !kept[p - w]) { kept[p - w] = 1; queue[tail++] = p - w; }
      if (y + 1 < h && bridged[p + w] && !kept[p + w]) { kept[p + w] = 1; queue[tail++] = p + w; }
    }
  }

  // Intersect back against color-tight candidate dilated by 1px so ink-bridge doesn't bloat outer edge
  const edgeSafe = new Uint8Array(n);
  const softCand = dilateBinary(candidate, w, h, 1);
  for (let i = 0; i < n; i++) {
    edgeSafe[i] = kept[i] && softCand[i] ? 1 : 0;
  }

  const cleaned = cleanBinaryMask(edgeSafe, w, h, 0.02);
  const { bbox, fgCount } = computeMaskBounds(cleaned, w, h);
  // Iterative-safe contour trace on max 256px copy if image is huge so RDP is instant (<5ms)
  let traceMask = cleaned;
  let tw = w;
  let th = h;
  if (Math.max(w, h) > 256) {
    const sc = 256 / Math.max(w, h);
    tw = Math.max(24, Math.round(w * sc));
    th = Math.max(24, Math.round(h * sc));
    traceMask = new Uint8Array(tw * th);
    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.floor((y / th) * h));
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.floor((x / tw) * w));
        traceMask[y * tw + x] = cleaned[sy * w + sx];
      }
    }
  }
  const polygon = traceSharpMaskContour(traceMask, tw, th, 220, 0.0022);
  return {
    binary: cleaned,
    width: w,
    height: h,
    polygon,
    bbox,
    fgCount,
    fgRatio: fgCount / Math.max(1, n),
    maskDataUrl: params.emitDataUrl !== false ? buildBinaryMaskDataUrl(cleaned, w, h) : undefined,
  };
}

/**
 * Computes an inverse background mask (`1` wherever NO foreground mask pixel is `1`).
 * Eliminates noisy `ground` / `ground 2` / `background 2` fragments.
 */
export function buildInverseBackgroundBinary(
  foregroundMasks: Uint8Array[],
  width: number,
  height: number
): Uint8Array {
  const n = width * height;
  const bg = new Uint8Array(n);
  bg.fill(1);
  for (const fg of foregroundMasks) {
    const len = Math.min(n, fg.length);
    for (let i = 0; i < len; i++) {
      if (fg[i]) bg[i] = 0;
    }
  }
  return bg;
}

/**
 * Renders a cyan translucent mask overlay + crisp white border directly over
 * the original image so `gemini-decision-2` (`mode: 'mask_verify'`) can audit
 * missed sleeves/collars/edges and background bleed pixel-by-pixel.
 */
export function renderMaskOverlayPreviewDataUrl(
  sourceDrawable: CanvasImageSource,
  binary: Uint8Array,
  maskW: number,
  maskH: number,
  maxDim = 896
): string {
  if (typeof document === 'undefined') return '';
  const aspect = maskW / Math.max(1, maskH);
  const outW = aspect >= 1 ? maxDim : Math.max(160, Math.round(maxDim * aspect));
  const outH = aspect >= 1 ? Math.max(160, Math.round(maxDim / aspect)) : maxDim;

  const cvs = document.createElement('canvas');
  cvs.width = outW;
  cvs.height = outH;
  const ctx = cvs.getContext('2d');
  if (!ctx) return '';

  ctx.drawImage(sourceDrawable, 0, 0, outW, outH);

  const ovCvs = document.createElement('canvas');
  ovCvs.width = maskW;
  ovCvs.height = maskH;
  const ovCtx = ovCvs.getContext('2d');
  if (ovCtx) {
    const img = ovCtx.createImageData(maskW, maskH);
    for (let y = 0; y < maskH; y++) {
      for (let x = 0; x < maskW; x++) {
        const p = y * maskW + x;
        if (!binary[p]) continue;
        const isEdge =
          x === 0 ||
          x + 1 === maskW ||
          y === 0 ||
          y + 1 === maskH ||
          !binary[p - 1] ||
          !binary[p + 1] ||
          !binary[p - maskW] ||
          !binary[p + maskW];
        const o = p * 4;
        if (isEdge) {
          img.data[o] = 255;
          img.data[o + 1] = 255;
          img.data[o + 2] = 255;
          img.data[o + 3] = 220;
        } else {
          img.data[o] = 6;
          img.data[o + 1] = 182;
          img.data[o + 2] = 212;
          img.data[o + 3] = 95;
        }
      }
    }
    ovCtx.putImageData(img, 0, 0);
    ctx.drawImage(ovCvs, 0, 0, outW, outH);
  }
  return cvs.toDataURL('image/jpeg', 0.86);
}
