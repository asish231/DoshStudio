/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Spelling T Engine: Pure-algorithm, zero-heavy-model pixel & differential segmentation + 2.5D/3D relief.
 *
 * Pipeline:
 * 1. Structure Tensor & Opponent-Chromaticity Barrier Field (shadow-tolerant edges, coherence, junctions, anime ink).
 * 2. Adaptive Quadtree Decomposition (recursively splits empty/busy regions into 4 quadrants by variance & edge energy).
 * 3. Directed Eikonal Fast Marching Fluid Flow (slides outward from seeds, expands search crop on border overflow,
 *    recovers enclosed specular highlights, and respects ink/edge barriers).
 * 4. Fast Guided Filter Differential Alpha Matte (O(N) linear-time sub-pixel anti-aliased fading edges).
 * 5. Differential 2.5D/3D Surface Relief (exact Euclidean Distance Transform silhouette inflation + Lumo-style normals
 *    + directional Lambert/specular shading for interactive 360° reference inspection).
 */
import { rgbToLab } from './pixel-plotter';
import { computeMaskBounds, traceSharpMaskContour } from './pixel-matte';
import type { NormalizedBox, NormalizedPoint } from './types';

export interface SpellingTField {
  width: number;
  height: number;
  labL: Float32Array;
  labA: Float32Array;
  labB: Float32Array;
  edgeEnergy: Float32Array; // sqrt(lambda1), normalized 0..1
  junctionEnergy: Float32Array; // sqrt(lambda2), normalized 0..1
  coherence: Float32Array; // (l1 - l2) / (l1 + l2 + eps), 0..1
  inkMask: Uint8Array; // 1 = thin dark line / anime ink stroke
  inkBoundaryMask: Uint8Array; // 1 = outer ink separating DIFFERENT materials/colors, 0 = internal strand ink
  densityMap: Float32Array; // fused salience/detail field 0..1
}

export interface QuadtreeNode {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  variance: number;
  edgeMean: number;
  densityMean: number;
  isLeaf: boolean;
}

export interface SpellingTFlowResult {
  width: number;
  height: number;
  binaryMask: Uint8Array; // 0 or 1
  alphaMatte: Float32Array; // 0..1 Guided-Filter differential sub-pixel matte
  arrivalTime: Float32Array; // normalized Eikonal geodesic distance
  expandedBounds: { x0: number; y0: number; x1: number; y1: number };
  expansionSteps: number;
  recoveredHighlights: number;
  contour: NormalizedPoint[];
  bbox: NormalizedBox | null;
}

export interface BackgroundContrastResult {
  width: number;
  height: number;
  binaryMask: Uint8Array;
  alphaMatte: Float32Array;
  fgLikelihood: Float32Array; // 0..1 geodesic background-exclusion probability
  contour: NormalizedPoint[];
  bbox: NormalizedBox | null;
}

export interface Relief3DField {
  width: number;
  height: number;
  heightMap: Float32Array; // 0..1 inflated elevation
  normals: Float32Array; // packed (nx, ny, nz) * width * height
  mask: Float32Array; // 0..1 alpha
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Separable O(N) box blur on Float32Array via sliding prefix window.
 */
export function boxFilterFloat(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(width - 1, r); x++) {
      sum += src[row + x];
      count++;
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / Math.max(1, count);
      const addIdx = x + r + 1;
      if (addIdx < width) {
        sum += src[row + addIdx];
        count++;
      }
      const remIdx = x - r;
      if (remIdx >= 0) {
        sum -= src[row + remIdx];
        count--;
      }
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(height - 1, r); y++) {
      sum += tmp[y * width + x];
      count++;
    }
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = sum / Math.max(1, count);
      const addY = y + r + 1;
      if (addY < height) {
        sum += tmp[addY * width + x];
        count++;
      }
      const remY = y - r;
      if (remY >= 0) {
        sum -= tmp[remY * width + x];
        count--;
      }
    }
  }
  return dst;
}

/**
 * 1. Computes opponent-chromaticity CIELAB channels, local Structure Tensor eigenvalues,
 *    coherence, thin dark ink detector, and fused pixel density map.
 */
export function computeSpellingTField(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): SpellingTField {
  const n = width * height;
  const labL = new Float32Array(n);
  const labA = new Float32Array(n);
  const labB = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const { L, a, b } = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
    labL[i] = L;
    labA[i] = a;
    labB[i] = b;
  }

  // Vector Sobel weighted toward chromaticity so cel shadows don't create false hard walls
  const jxx = new Float32Array(n);
  const jxy = new Float32Array(n);
  const jyy = new Float32Array(n);
  const wL = 0.62;
  const wC = 1.38;

  for (let y = 1; y < height - 1; y++) {
    const ym = (y - 1) * width;
    const y0 = y * width;
    const yp = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const gxL =
        -labL[ym + x - 1] + labL[ym + x + 1] -
        2 * labL[y0 + x - 1] + 2 * labL[y0 + x + 1] -
        labL[yp + x - 1] + labL[yp + x + 1];
      const gyL =
        -labL[ym + x - 1] - 2 * labL[ym + x] - labL[ym + x + 1] +
        labL[yp + x - 1] + 2 * labL[yp + x] + labL[yp + x + 1];

      const gxA =
        -labA[ym + x - 1] + labA[ym + x + 1] -
        2 * labA[y0 + x - 1] + 2 * labA[y0 + x + 1] -
        labA[yp + x - 1] + labA[yp + x + 1];
      const gyA =
        -labA[ym + x - 1] - 2 * labA[ym + x] - labA[ym + x + 1] +
        labA[yp + x - 1] + 2 * labA[yp + x] + labA[yp + x + 1];

      const gxB =
        -labB[ym + x - 1] + labB[ym + x + 1] -
        2 * labB[y0 + x - 1] + 2 * labB[y0 + x + 1] -
        labB[yp + x - 1] + labB[yp + x + 1];
      const gyB =
        -labB[ym + x - 1] - 2 * labB[ym + x] - labB[ym + x + 1] +
        labB[yp + x - 1] + 2 * labB[yp + x] + labB[yp + x + 1];

      const idx = y0 + x;
      jxx[idx] = (wL * gxL) ** 2 + (wC * gxA) ** 2 + (wC * gxB) ** 2;
      jyy[idx] = (wL * gyL) ** 2 + (wC * gyA) ** 2 + (wC * gyB) ** 2;
      jxy[idx] = wL * wL * gxL * gyL + wC * wC * (gxA * gyA + gxB * gyB);
    }
  }

  const sxx = boxFilterFloat(jxx, width, height, 1);
  const syy = boxFilterFloat(jyy, width, height, 1);
  const sxy = boxFilterFloat(jxy, width, height, 1);

  const edgeEnergy = new Float32Array(n);
  const junctionEnergy = new Float32Array(n);
  const coherence = new Float32Array(n);
  let maxEdge = 1e-3;
  let maxJunc = 1e-3;

  for (let i = 0; i < n; i++) {
    const tr = sxx[i] + syy[i];
    const diff = sxx[i] - syy[i];
    const disc = Math.sqrt(Math.max(0, diff * diff + 4 * sxy[i] * sxy[i]));
    const l1 = 0.5 * (tr + disc);
    const l2 = Math.max(0, 0.5 * (tr - disc));
    const e = Math.sqrt(l1);
    const j = Math.sqrt(l2);
    edgeEnergy[i] = e;
    junctionEnergy[i] = j;
    coherence[i] = (l1 - l2) / (l1 + l2 + 1e-3);
    if (e > maxEdge) maxEdge = e;
    if (j > maxJunc) maxJunc = j;
  }

  // Robust percentile-ish scaling so a single bright edge never crushes subtle boundaries
  const normEdgeScale = Math.max(24, Math.min(maxEdge, 220));
  const normJuncScale = Math.max(16, Math.min(maxJunc, 140));
  for (let i = 0; i < n; i++) {
    edgeEnergy[i] = clamp(edgeEnergy[i] / normEdgeScale, 0, 1);
    junctionEnergy[i] = clamp(junctionEnergy[i] / normJuncScale, 0, 1);
  }

  // Thin dark anime ink detector + Boundary-vs-Internal Ink Classifier:
  // Checks opposite sides of each ink pixel along 4 axes.
  // - Same color/hue on both sides -> INTERNAL strand/crease line (bridgeable!)
  // - Different color/hue across sides -> OUTER object contour (hard impenetrable wall!)
  const localMeanL = boxFilterFloat(labL, width, height, 3);
  const inkMask = new Uint8Array(n);
  const inkBoundaryMask = new Uint8Array(n);
  const densityMap = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const darkDrop = localMeanL[i] - labL[i];
    const isInk = labL[i] < 36 && darkDrop > 14 && edgeEnergy[i] > 0.22;
    inkMask[i] = isInk ? 1 : 0;
    const chromaMag = Math.min(1, Math.hypot(labA[i], labB[i]) / 65);
    densityMap[i] = clamp(0.55 * edgeEnergy[i] + 0.25 * junctionEnergy[i] + 0.2 * chromaMag, 0, 1);
  }
  const sampleR = 3;
  const axes: ReadonlyArray<[number, number]> = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (let y = sampleR; y < height - sampleR; y++) {
    for (let x = sampleR; x < width - sampleR; x++) {
      const i = y * width + x;
      if (!inkMask[i]) continue;
      let maxOppDiff = 0;
      for (const [ax, ay] of axes) {
        const p1 = (y + ay * sampleR) * width + (x + ax * sampleR);
        const p2 = (y - ay * sampleR) * width + (x - ax * sampleR);
        const dL = labL[p1] - labL[p2];
        const dA = labA[p1] - labA[p2];
        const dB = labB[p1] - labB[p2];
        const diff = Math.sqrt(0.35 * dL * dL + 1.6 * (dA * dA + dB * dB));
        if (diff > maxOppDiff) maxOppDiff = diff;
      }
      // Different material on opposite sides -> hard outer boundary ink
      if (maxOppDiff > 22) {
        inkBoundaryMask[i] = 1;
      }
    }
  }

  return {
    width,
    height,
    labL,
    labA,
    labB,
    edgeEnergy,
    junctionEnergy,
    coherence,
    inkMask,
    inkBoundaryMask,
    densityMap,
  };
}

/**
 * 2. Adaptive Quadtree Decomposition: recursively divides cells into 4 quadrants
 *    when color variance or edge/density energy exceeds threshold.
 */
export function buildQuadtreeRegions(
  field: SpellingTField,
  options?: {
    maxDepth?: number;
    minCellSize?: number;
    varianceThreshold?: number;
    edgeThreshold?: number;
  }
): { nodes: QuadtreeNode[]; leaves: QuadtreeNode[] } {
  const maxDepth = options?.maxDepth ?? 5;
  const minCellSize = options?.minCellSize ?? 14;
  const varianceThreshold = options?.varianceThreshold ?? 145;
  const edgeThreshold = options?.edgeThreshold ?? 0.14;
  const { width, height, labL, labA, labB, edgeEnergy, densityMap } = field;

  const nodes: QuadtreeNode[] = [];
  const leaves: QuadtreeNode[] = [];

  const evalBox = (x: number, y: number, w: number, h: number) => {
    const x1 = Math.min(width, x + w);
    const y1 = Math.min(height, y + h);
    let count = 0;
    let sumL = 0;
    let sumA = 0;
    let sumB = 0;
    let sqL = 0;
    let sqA = 0;
    let sqB = 0;
    let sumE = 0;
    let sumD = 0;
    const step = w * h > 4096 ? 2 : 1;
    for (let yy = y; yy < y1; yy += step) {
      const row = yy * width;
      for (let xx = x; xx < x1; xx += step) {
        const i = row + xx;
        const L = labL[i];
        const a = labA[i];
        const b = labB[i];
        sumL += L;
        sumA += a;
        sumB += b;
        sqL += L * L;
        sqA += a * a;
        sqB += b * b;
        sumE += edgeEnergy[i];
        sumD += densityMap[i];
        count++;
      }
    }
    if (count === 0) return { variance: 0, edgeMean: 0, densityMean: 0 };
    const mL = sumL / count;
    const mA = sumA / count;
    const mB = sumB / count;
    const variance =
      Math.max(0, sqL / count - mL * mL) * 0.55 +
      Math.max(0, sqA / count - mA * mA) * 1.2 +
      Math.max(0, sqB / count - mB * mB) * 1.2;
    return {
      variance,
      edgeMean: sumE / count,
      densityMean: sumD / count,
    };
  };

  const recurse = (x: number, y: number, w: number, h: number, depth: number) => {
    const stats = evalBox(x, y, w, h);
    const canSplit =
      depth < maxDepth &&
      w >= minCellSize * 2 &&
      h >= minCellSize * 2 &&
      (stats.variance > varianceThreshold || stats.edgeMean > edgeThreshold);
    const node: QuadtreeNode = {
      x,
      y,
      w,
      h,
      depth,
      variance: stats.variance,
      edgeMean: stats.edgeMean,
      densityMean: stats.densityMean,
      isLeaf: !canSplit,
    };
    nodes.push(node);
    if (!canSplit) {
      leaves.push(node);
      return;
    }
    const hw = Math.floor(w / 2);
    const hh = Math.floor(h / 2);
    recurse(x, y, hw, hh, depth + 1);
    recurse(x + hw, y, w - hw, hh, depth + 1);
    recurse(x, y + hh, hw, h - hh, depth + 1);
    recurse(x + hw, y + hh, w - hw, h - hh, depth + 1);
  };

  recurse(0, 0, width, height, 0);
  return { nodes, leaves };
}

/**
 * Simple binary min-heap for O(N log N) Fast Marching / geodesic Dijkstra flow.
 */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    let i = this.keys.length;
    this.keys.push(key);
    this.vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      [this.keys[p], this.keys[i]] = [this.keys[i], this.keys[p]];
      [this.vals[p], this.vals[i]] = [this.vals[i], this.vals[p]];
      i = p;
    }
  }
  pop(): { key: number; val: number } | null {
    if (this.keys.length === 0) return null;
    const topKey = this.keys[0];
    const topVal = this.vals[0];
    const lastKey = this.keys.pop()!;
    const lastVal = this.vals.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.vals[0] = lastVal;
      let i = 0;
      const n = this.keys.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && this.keys[l] < this.keys[best]) best = l;
        if (r < n && this.keys[r] < this.keys[best]) best = r;
        if (best === i) break;
        [this.keys[i], this.keys[best]] = [this.keys[best], this.keys[i]];
        [this.vals[i], this.vals[best]] = [this.vals[best], this.vals[i]];
        i = best;
      }
    }
    return { key: topKey, val: topVal };
  }
}

/**
 * 3. Fast Guided Filter (He et al.) using color RGB guidance for O(N) sub-pixel alpha smoothing.
 *    Locks soft fading transitions directly onto real image edges without blurring anime tips.
 */
export function applyFastGuidedFilterAlpha(
  rgba: Uint8ClampedArray,
  coarseMask: Float32Array | Uint8Array,
  width: number,
  height: number,
  options?: { radius?: number; eps?: number }
): Float32Array {
  const n = width * height;
  const r = options?.radius ?? 4;
  const eps = options?.eps ?? 0.0025;

  const gR = new Float32Array(n);
  const gG = new Float32Array(n);
  const gB = new Float32Array(n);
  const p = new Float32Array(n);
  const rr = new Float32Array(n);
  const rg = new Float32Array(n);
  const rb = new Float32Array(n);
  const gg = new Float32Array(n);
  const gb = new Float32Array(n);
  const bb = new Float32Array(n);
  const rp = new Float32Array(n);
  const gp = new Float32Array(n);
  const bp = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const R = rgba[o] / 255;
    const G = rgba[o + 1] / 255;
    const B = rgba[o + 2] / 255;
    const P = coarseMask[i] > 1 ? coarseMask[i] / 255 : coarseMask[i];
    gR[i] = R;
    gG[i] = G;
    gB[i] = B;
    p[i] = P;
    rr[i] = R * R;
    rg[i] = R * G;
    rb[i] = R * B;
    gg[i] = G * G;
    gb[i] = G * B;
    bb[i] = B * B;
    rp[i] = R * P;
    gp[i] = G * P;
    bp[i] = B * P;
  }

  const mR = boxFilterFloat(gR, width, height, r);
  const mG = boxFilterFloat(gG, width, height, r);
  const mB = boxFilterFloat(gB, width, height, r);
  const mP = boxFilterFloat(p, width, height, r);
  const mRR = boxFilterFloat(rr, width, height, r);
  const mRG = boxFilterFloat(rg, width, height, r);
  const mRB = boxFilterFloat(rb, width, height, r);
  const mGG = boxFilterFloat(gg, width, height, r);
  const mGB = boxFilterFloat(gb, width, height, r);
  const mBB = boxFilterFloat(bb, width, height, r);
  const mRP = boxFilterFloat(rp, width, height, r);
  const mGP = boxFilterFloat(gp, width, height, r);
  const mBP = boxFilterFloat(bp, width, height, r);

  const aR = new Float32Array(n);
  const aG = new Float32Array(n);
  const aB = new Float32Array(n);
  const bArr = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const sRR = mRR[i] - mR[i] * mR[i] + eps;
    const sRG = mRG[i] - mR[i] * mG[i];
    const sRB = mRB[i] - mR[i] * mB[i];
    const sGG = mGG[i] - mG[i] * mG[i] + eps;
    const sGB = mGB[i] - mG[i] * mB[i];
    const sBB = mBB[i] - mB[i] * mB[i] + eps;

    const cR = mRP[i] - mR[i] * mP[i];
    const cG = mGP[i] - mG[i] * mP[i];
    const cB = mBP[i] - mB[i] * mP[i];

    // Exact 3x3 symmetric positive-definite inverse via cofactors
    const co00 = sGG * sBB - sGB * sGB;
    const co01 = -(sRG * sBB - sGB * sRB);
    const co02 = sRG * sGB - sGG * sRB;
    const co11 = sRR * sBB - sRB * sRB;
    const co12 = -(sRR * sGB - sRG * sRB);
    const co22 = sRR * sGG - sRG * sRG;
    const det = sRR * co00 + sRG * co01 + sRB * co02;

    if (Math.abs(det) > 1e-12) {
      const inv = 1 / det;
      aR[i] = (co00 * cR + co01 * cG + co02 * cB) * inv;
      aG[i] = (co01 * cR + co11 * cG + co12 * cB) * inv;
      aB[i] = (co02 * cR + co12 * cG + co22 * cB) * inv;
    }
    bArr[i] = mP[i] - (aR[i] * mR[i] + aG[i] * mG[i] + aB[i] * mB[i]);
  }

  const maR = boxFilterFloat(aR, width, height, r);
  const maG = boxFilterFloat(aG, width, height, r);
  const maB = boxFilterFloat(aB, width, height, r);
  const mb = boxFilterFloat(bArr, width, height, r);

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = clamp(maR[i] * gR[i] + maG[i] * gG[i] + maB[i] * gB[i] + mb[i], 0, 1);
  }
  return out;
}

/**
 * Recovers enclosed interior holes (such as bright white anime specular hair highlights)
 * AND near-enclosed bright highlights surrounded predominantly by foreground pixels.
 */
function recoverInteriorHighlights(
  binary: Uint8Array,
  field: SpellingTField,
  seedL: number,
  seedA: number,
  seedB: number
): number {
  const { width, height, labL, labA, labB, inkMask } = field;
  const n = width * height;
  const outside = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;

  const tryPushBg = (idx: number) => {
    if (outside[idx] || binary[idx]) return;
    outside[idx] = 1;
    queue[qTail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    tryPushBg(x);
    tryPushBg((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    tryPushBg(y * width);
    tryPushBg(y * width + (width - 1));
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryPushBg(idx - 1);
    if (x + 1 < width) tryPushBg(idx + 1);
    if (y > 0) tryPushBg(idx - width);
    if (y + 1 < height) tryPushBg(idx + width);
  }

  let recovered = 0;
  for (let i = 0; i < n; i++) {
    if (!binary[i] && !outside[i]) {
      // Strictly enclosed hole (specular highlight, tiny strand gap, watch reflection)
      binary[i] = 1;
      recovered++;
    }
  }

  // Also absorb tiny high-luminance specular glare spots touching foreground >= 5 of 8 neighbors
  // (e.g. anime hair shine kissing the outer ink line without leaking onto sky/wall).
  const addIdx: number[] = [];
  for (let pass = 0; pass < 3; pass++) {
    addIdx.length = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (binary[i] || inkMask[i]) continue;
        // Must be visibly brighter than seed (specular highlight) or closely matching chroma
        const chromaDist = Math.hypot(labA[i] - seedA, labB[i] - seedB);
        const isGlare = labL[i] > Math.max(76, seedL + 16) && chromaDist < 24;
        const isCloseStrand = chromaDist < 12 && Math.abs(labL[i] - seedL) < 28;
        if (!isGlare && !isCloseStrand) continue;
        let fgNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (binary[(y + dy) * width + (x + dx)]) fgNeighbors++;
          }
        }
        if (fgNeighbors >= 5) addIdx.push(i);
      }
    }
    for (const i of addIdx) {
      binary[i] = 1;
      recovered++;
    }
    if (addIdx.length === 0) break;
  }

  return recovered;
}

/**
 * 4. Spelling T Directed Eikonal Fluid Flow with dynamic directional crop expansion.
 *
 * Flows from one or more normalized seeds across shadow-tolerant CIELAB space while stopping at
 * Structure Tensor barriers & thin ink edges. When fluid reaches the edge of its active window
 * at low arrival cost, the window automatically slides outward in that direction (up to maxExpansions)
 * so partially clipped items (shaded back hair, watch crown, jacket sleeves) are recovered intact.
 */
export function runSpellingTFlow(params: {
  rgba: Uint8ClampedArray;
  field: SpellingTField;
  seeds: NormalizedPoint[];
  initialBox?: NormalizedBox;
  maxArrivalCost?: number;
  edgeWeight?: number;
  chromaWeight?: number;
  lumaWeight?: number;
  seedDriftWeight?: number;
  allowSpecularBridge?: boolean;
  guidedRadius?: number;
  guidedEps?: number;
  maxExpansions?: number;
}): SpellingTFlowResult {
  const {
    rgba,
    field,
    seeds,
    initialBox,
    maxArrivalCost = 42,
    edgeWeight = 22,
    chromaWeight = 1.45,
    lumaWeight = 0.48,
    seedDriftWeight = 0.42,
    allowSpecularBridge = true,
    guidedRadius = 4,
    guidedEps = 0.002,
    maxExpansions = 6,
  } = params;
  const { width, height, labL, labA, labB, edgeEnergy, junctionEnergy, inkMask, inkBoundaryMask } = field;
  const n = width * height;

  // Build per-seed color prototypes so multi-tone/shaded regions compare against the NEAREST seed
  // instead of collapsing into one muddy average.
  const seedIndices: number[] = [];
  const seedProtos: Array<[number, number, number]> = [];
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let seedCount = 0;
  for (const s of seeds) {
    const sx = clamp(Math.round(s.x * (width - 1)), 0, width - 1);
    const sy = clamp(Math.round(s.y * (height - 1)), 0, height - 1);
    let psL = 0;
    let psA = 0;
    let psB = 0;
    let psN = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = clamp(sx + dx, 0, width - 1);
        const ny = clamp(sy + dy, 0, height - 1);
        const idx = ny * width + nx;
        if (!inkBoundaryMask[idx] || (dx === 0 && dy === 0)) {
          seedIndices.push(idx);
          psL += labL[idx];
          psA += labA[idx];
          psB += labB[idx];
          psN++;
          sumL += labL[idx];
          sumA += labA[idx];
          sumB += labB[idx];
          seedCount++;
        }
      }
    }
    if (psN > 0) seedProtos.push([psL / psN, psA / psN, psB / psN]);
  }
  const seedL = seedCount > 0 ? sumL / seedCount : 50;
  const seedA = seedCount > 0 ? sumA / seedCount : 0;
  const seedB = seedCount > 0 ? sumB / seedCount : 0;
  if (seedProtos.length === 0) seedProtos.push([seedL, seedA, seedB]);

  // Active fluid window (starts tight around initialBox or seeds, slides outward on overflow!)
  let x0 = initialBox ? clamp(Math.floor(initialBox.x * width) - 8, 0, width - 1) : 0;
  let y0 = initialBox ? clamp(Math.floor(initialBox.y * height) - 8, 0, height - 1) : 0;
  let x1 = initialBox ? clamp(Math.ceil((initialBox.x + initialBox.w) * width) + 8, 0, width - 1) : width - 1;
  let y1 = initialBox ? clamp(Math.ceil((initialBox.y + initialBox.h) * height) + 8, 0, height - 1) : height - 1;

  const arrival = new Float32Array(n);
  const visited = new Uint8Array(n);
  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  let expansionSteps = 0;
  const expandMargin = Math.max(18, Math.round(Math.max(width, height) * 0.14));

  for (let step = 0; step <= maxExpansions; step++) {
    arrival.fill(Infinity);
    visited.fill(0);
    const heap = new MinHeap();
    for (const idx of seedIndices) {
      arrival[idx] = 0;
      heap.push(0, idx);
    }

    while (heap.size > 0) {
      const top = heap.pop()!;
      const cur = top.val;
      if (visited[cur]) continue;
      if (top.key > maxArrivalCost) break;
      visited[cur] = 1;

      const cx = cur % width;
      const cy = (cur - cx) / width;

      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        const ni = ny * width + nx;
        if (visited[ni]) continue;

        const dL = labL[ni] - labL[cur];
        const dA = labA[ni] - labA[cur];
        const dB = labB[ni] - labB[cur];
        const stepColor = Math.sqrt(
          lumaWeight * lumaWeight * dL * dL +
            chromaWeight * chromaWeight * (dA * dA + dB * dB)
        );

        // Compare pixel against NEAREST seed prototype (multi-tone/shaded robustness!)
        let bestSeedL = seedL;
        let bestSeedA = seedA;
        let bestSeedB = seedB;
        let bestProtoDist = Infinity;
        for (let p = 0; p < seedProtos.length; p++) {
          const pl = seedProtos[p][0];
          const pa = seedProtos[p][1];
          const pb = seedProtos[p][2];
          const d =
            0.3 * (labL[ni] - pl) ** 2 +
            1.45 * ((labA[ni] - pa) ** 2 + (labB[ni] - pb) ** 2);
          if (d < bestProtoDist) {
            bestProtoDist = d;
            bestSeedL = pl;
            bestSeedA = pa;
            bestSeedB = pb;
          }
        }

        // Physics-based shadow invariance: under cel-shading or real shadows, CIELAB L and chroma
        // magnitude shrink while HUE ANGLE atan2(b, a) stays nearly constant!
        const curC = Math.hypot(labA[cur], labB[cur]);
        const nextC = Math.hypot(labA[ni], labB[ni]);
        const seedC = Math.hypot(bestSeedA, bestSeedB);
        let hueDeltaSeed = 0;
        if (nextC > 6 && seedC > 6) {
          const dot = (labA[ni] * bestSeedA + labB[ni] * bestSeedB) / (nextC * seedC);
          hueDeltaSeed = Math.acos(clamp(dot, -1, 1)); // 0..pi radians
        }
        let hueDeltaStep = 0;
        if (nextC > 6 && curC > 6) {
          const dot = (labA[ni] * labA[cur] + labB[ni] * labB[cur]) / (nextC * curC);
          hueDeltaStep = Math.acos(clamp(dot, -1, 1));
        }
        // True shadow sibling: same hue family (< 36 deg from nearest seed & step), not hard outer ink
        const isShadowSibling =
          seedC > 8 &&
          nextC > 6 &&
          hueDeltaSeed < 0.64 &&
          hueDeltaStep < 0.58 &&
          labL[ni] > 14 &&
          !inkBoundaryMask[ni];

        const seedChroma = Math.hypot(labA[ni] - bestSeedA, labB[ni] - bestSeedB);
        const seedLuma = Math.abs(labL[ni] - bestSeedL);
        const seedDrift = Math.sqrt(
          0.32 * seedLuma * seedLuma + 1.45 * seedChroma * seedChroma
        );
        const isInternalHighlight =
          allowSpecularBridge && labL[ni] > Math.max(76, bestSeedL + 15) && seedChroma < 22;

        // Neutral/low-chroma guard tuned to block concrete/wall bleed while keeping jacket shadow folds
        const seedLowChroma = seedC < 18;
        const lowChromaDrift = seedLowChroma
          ? Math.max(0, Math.hypot(labA[ni] - bestSeedA, labB[ni] - bestSeedB) - 2.5) * 1.35 +
            Math.max(0, seedLuma - 18) * 0.48
          : 0;

        const barrier = Math.max(edgeEnergy[ni], edgeEnergy[cur] * 0.55);
        // Hard wall ONLY for boundary ink separating different materials; internal hair strands stay crossable!
        const inkPenalty = inkBoundaryMask[ni] ? 28.0 : inkMask[ni] ? 1.1 : 0;
        const juncPenalty = isShadowSibling ? junctionEnergy[ni] * 0.35 : junctionEnergy[ni] * 2.4;
        // Dead-zone hue tax: zero cumulative drag inside the same hue family (cel/natural shadows),
        // steep wall whenever hue genuinely departs (> ~28 deg from nearest seed).
        const hueExcess = Math.max(0, hueDeltaSeed - 0.5);
        const huePenalty =
          seedC > 8 && nextC > 6 ? hueExcess * 40 + Math.max(0, hueDeltaStep - 0.25) * 8 : 0;

        const edgeTerm = isInternalHighlight
          ? barrier * edgeWeight * 0.25
          : isShadowSibling
          ? barrier * edgeWeight * 0.09
          : barrier * edgeWeight * (seedLowChroma ? 1.05 : 0.88);
        const colorTerm = isInternalHighlight
          ? stepColor * 0.18
          : isShadowSibling
          ? stepColor * 0.05
          : stepColor * (seedLowChroma ? 0.44 : 0.35);
        const driftTerm = isInternalHighlight
          ? seedDrift * 0.08
          : isShadowSibling
          ? seedDrift * seedDriftWeight * 0.04
          : seedDrift * seedDriftWeight * 0.22;

        const baseDrag = isShadowSibling ? 0.08 : 0.14;
        const moveCost =
          dirs[d][2] *
          (baseDrag + colorTerm + edgeTerm + driftTerm + lowChromaDrift + huePenalty + inkPenalty + juncPenalty);
        const nextArrival = top.key + moveCost;
        if (nextArrival < arrival[ni] && nextArrival <= maxArrivalCost) {
          arrival[ni] = nextArrival;
          heap.push(nextArrival, ni);
        }
      }
    }

    // Check directional overflow along all 4 active window borders ("fluid sliding outward")
    if (!initialBox || step === maxExpansions) break;
    const borderThresh = maxArrivalCost * 0.72;
    let hitL = 0;
    let hitR = 0;
    let hitT = 0;
    let hitB = 0;
    for (let y = y0; y <= y1; y++) {
      if (arrival[y * width + x0] <= borderThresh) hitL++;
      if (arrival[y * width + x1] <= borderThresh) hitR++;
    }
    for (let x = x0; x <= x1; x++) {
      if (arrival[y0 * width + x] <= borderThresh) hitT++;
      if (arrival[y1 * width + x] <= borderThresh) hitB++;
    }

    let expanded = false;
    if (hitL >= 3 && x0 > 0) {
      x0 = Math.max(0, x0 - expandMargin);
      expanded = true;
    }
    if (hitR >= 3 && x1 < width - 1) {
      x1 = Math.min(width - 1, x1 + expandMargin);
      expanded = true;
    }
    if (hitT >= 3 && y0 > 0) {
      y0 = Math.max(0, y0 - expandMargin);
      expanded = true;
    }
    if (hitB >= 3 && y1 < height - 1) {
      y1 = Math.min(height - 1, y1 + expandMargin);
      expanded = true;
    }
    if (!expanded) break;
    expansionSteps++;
  }

  // Build binary mask & remove isolated 1px speckles while preserving connected tips
  const binary = new Uint8Array(n);
  const normArrival = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (arrival[i] <= maxArrivalCost) {
      binary[i] = 1;
      normArrival[i] = clamp(arrival[i] / maxArrivalCost, 0, 1);
    } else {
      normArrival[i] = 1;
    }
  }

  // Recover interior specular highlights & tiny strand gaps without leaking outside
  const recoveredHighlights = recoverInteriorHighlights(binary, field, seedL, seedA, seedB);

  // Differential Fast Guided Filter sub-pixel alpha smoothing
  const alphaMatte = applyFastGuidedFilterAlpha(rgba, binary, width, height, {
    radius: guidedRadius,
    eps: guidedEps,
  });

  // Final snapped binary mask from guided alpha >= 0.5
  const finalBinary = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    finalBinary[i] = alphaMatte[i] >= 0.48 ? 1 : 0;
  }

  const contour = traceSharpMaskContour(finalBinary, width, height, 240, 0.0016);
  const bboxInfo = computeMaskBounds(finalBinary, width, height);

  return {
    width,
    height,
    binaryMask: finalBinary,
    alphaMatte,
    arrivalTime: normArrival,
    expandedBounds: { x0, y0, x1, y1 },
    expansionSteps,
    recoveredHighlights,
    contour,
    bbox: bboxInfo?.bbox ?? null,
  };
}

/**
 * 4B. Geodesic Background-Exclusion Flow (pure math multi-material object extractor!).
 *     Perfect for composite objects like a watch (black dial + silver bezel + white hands + leather strap)
 *     or stacked props resting on a contrasting surface. Flows inward from the border of a crop window
 *     to label all connected background pixels, then runs Fast Guided Filter on the inverse object silhouette.
 */
export function runBackgroundExclusionObjectFlow(params: {
  rgba: Uint8ClampedArray;
  field: SpellingTField;
  box?: NormalizedBox;
  guidedRadius?: number;
  guidedEps?: number;
  bgBarrierStrength?: number;
  bgColorThreshold?: number;
}): BackgroundContrastResult {
  const {
    rgba,
    field,
    box,
    guidedRadius = 3,
    guidedEps = 0.002,
    bgBarrierStrength = 34,
    bgColorThreshold = 15,
  } = params;
  const { width, height, labL, labA, labB, edgeEnergy, inkBoundaryMask } = field;
  const n = width * height;

  const x0 = box ? clamp(Math.floor(box.x * width), 0, width - 1) : 0;
  const y0 = box ? clamp(Math.floor(box.y * height), 0, height - 1) : 0;
  const x1 = box ? clamp(Math.ceil((box.x + box.w) * width), 0, width - 1) : width - 1;
  const y1 = box ? clamp(Math.ceil((box.y + box.h) * height), 0, height - 1) : height - 1;

  // Sample border ring prototypes (up to 16 clustered colors along the 4 edges of the box)
  const bgSeeds: number[] = [];
  const prototypes: Array<[number, number, number]> = [];
  const addBgSeed = (idx: number) => {
    bgSeeds.push(idx);
    const L = labL[idx];
    const a = labA[idx];
    const b = labB[idx];
    for (const pr of prototypes) {
      if (Math.hypot((L - pr[0]) * 0.7, a - pr[1], b - pr[2]) < 11) return;
    }
    if (prototypes.length < 18) prototypes.push([L, a, b]);
  };
  const stepX = Math.max(1, Math.floor((x1 - x0) / 32));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 32));
  for (let x = x0; x <= x1; x += stepX) {
    addBgSeed(y0 * width + x);
    addBgSeed(y1 * width + x);
  }
  for (let y = y0; y <= y1; y += stepY) {
    addBgSeed(y * width + x0);
    addBgSeed(y * width + x1);
  }

  // Min distance in CIELAB to any background border prototype
  const minBgDist = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let best = 1e6;
    const L = labL[i];
    const a = labA[i];
    const b = labB[i];
    for (let p = 0; p < prototypes.length; p++) {
      const pr = prototypes[p];
      const d = Math.hypot((L - pr[0]) * 0.85, (a - pr[1]) * 1.25, (b - pr[2]) * 1.25);
      if (d < best) best = d;
    }
    minBgDist[i] = best;
  }

  // Geodesic Minimum-Barrier Fast Marching from ALL background border pixels INWARD:
  // Uses low flat-region drag so wide cream walls & stone backdrops stay ~0 cost right up to the object,
  // while real object boundaries (high edgeEnergy + strong prototype departure) form a steep wall!
  const bgArrival = new Float32Array(n);
  bgArrival.fill(Infinity);
  const visited = new Uint8Array(n);
  const heap = new MinHeap();
  for (const idx of bgSeeds) {
    bgArrival[idx] = 0;
    heap.push(0, idx);
  }
  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  while (heap.size > 0) {
    const top = heap.pop()!;
    const cur = top.val;
    if (visited[cur]) continue;
    visited[cur] = 1;
    const cx = cur % width;
    const cy = (cur - cx) / width;

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
      const ni = ny * width + nx;
      if (visited[ni]) continue;

      const dL = labL[ni] - labL[cur];
      const dA = labA[ni] - labA[cur];
      const dB = labB[ni] - labB[cur];
      const stepColor = Math.hypot(dL * 0.78, dA * 1.3, dB * 1.3);
      const excessBg = Math.max(0, minBgDist[ni] - bgColorThreshold);
      const onEdge = edgeEnergy[ni] > 0.24;
      const edgeWall = (onEdge ? edgeEnergy[ni] * bgBarrierStrength : edgeEnergy[ni] * 1.2) + (inkBoundaryMask[ni] ? 32 : 0);
      // Bottleneck-style update: don't accumulate drift across flat background pixels!
      const localJump = stepColor * (stepColor > 7 ? 1.45 : 0.08) + excessBg * 1.85 + edgeWall;
      const na = Math.max(top.key + 0.015, top.key * 0.92 + localJump);
      if (na < bgArrival[ni]) {
        bgArrival[ni] = na;
        heap.push(na, ni);
      }
    }
  }

  // Convert geodesic BG distance into soft FG likelihood & binary cutout
  const fgLikelihood = new Float32Array(n);
  const rawBinary = new Uint8Array(n);
  const fgThreshold = 20;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * width + x;
      const a = bgArrival[i];
      const p = clamp(a / 36, 0, 1);
      fgLikelihood[i] = p;
      // Object pixel if genuinely blocked from border OR clearly distinct from border prototypes
      if (a >= fgThreshold || minBgDist[i] >= bgColorThreshold * 1.85) {
        rawBinary[i] = 1;
      }
    }
  }

  // Remove tiny isolated speckle blobs (e.g. stone pits/dust) while preserving the main object silhouette
  const compVisited = new Uint8Array(n);
  const compQueue = new Int32Array(n);
  const comps: Array<{ pixels: number[]; area: number }> = [];
  let maxArea = 0;
  for (let i = 0; i < n; i++) {
    if (!rawBinary[i] || compVisited[i]) continue;
    let qh = 0;
    let qt = 0;
    compVisited[i] = 1;
    compQueue[qt++] = i;
    const pixels: number[] = [];
    while (qh < qt) {
      const cur = compQueue[qh++];
      pixels.push(cur);
      const cx = cur % width;
      const cy = (cur - cx) / width;
      if (cx > 0 && rawBinary[cur - 1] && !compVisited[cur - 1]) {
        compVisited[cur - 1] = 1;
        compQueue[qt++] = cur - 1;
      }
      if (cx + 1 < width && rawBinary[cur + 1] && !compVisited[cur + 1]) {
        compVisited[cur + 1] = 1;
        compQueue[qt++] = cur + 1;
      }
      if (cy > 0 && rawBinary[cur - width] && !compVisited[cur - width]) {
        compVisited[cur - width] = 1;
        compQueue[qt++] = cur - width;
      }
      if (cy + 1 < height && rawBinary[cur + width] && !compVisited[cur + width]) {
        compVisited[cur + width] = 1;
        compQueue[qt++] = cur + width;
      }
    }
    if (pixels.length > maxArea) maxArea = pixels.length;
    comps.push({ pixels, area: pixels.length });
  }
  const minKeep = Math.max(12, Math.round(maxArea * 0.04));
  for (const c of comps) {
    if (c.area < minKeep) {
      for (const idx of c.pixels) rawBinary[idx] = 0;
    }
  }

  // Fill strictly enclosed interior holes (silver hands, dial reflections, bright logos)
  const dummyField = { ...field };
  recoverInteriorHighlights(rawBinary, dummyField, 50, 0, 0);

  const alphaMatte = applyFastGuidedFilterAlpha(rgba, rawBinary, width, height, {
    radius: guidedRadius,
    eps: guidedEps,
  });
  const binaryMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    binaryMask[i] = alphaMatte[i] >= 0.48 ? 1 : 0;
  }

  const contour = traceSharpMaskContour(binaryMask, width, height, 240, 0.0016);
  const bboxInfo = computeMaskBounds(binaryMask, width, height);
  return {
    width,
    height,
    binaryMask,
    alphaMatte,
    fgLikelihood,
    contour,
    bbox: bboxInfo?.bbox ?? null,
  };
}

/**
 * Exact two-pass squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher, O(N)).
 */
function computeMaskEDT(mask: Uint8Array | Float32Array, width: number, height: number): Float32Array {
  const n = width * height;
  const INF = 1e12;
  const grid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const inside = mask[i] >= 0.5;
    grid[i] = inside ? INF : 0;
  }

  const maxDim = Math.max(width, height);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  const f = new Float32Array(maxDim);

  const edt1D = (len: number) => {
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

  // Vertical pass
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    const col = edt1D(height);
    for (let y = 0; y < height; y++) grid[y * width + x] = col[y];
  }
  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = grid[row + x];
    const line = edt1D(width);
    for (let x = 0; x < width; x++) grid[row + x] = Math.sqrt(line[x]);
  }
  return grid;
}

/**
 * 5. Pure-math 2.5D/3D Surface Relief reconstruction (Lumo / Teddy silhouette inflation + shading cue).
 *    Produces smooth height map & unit tangent-space normals directly from a mask & image, zero ML.
 */
export function buildDifferentialRelief3D(params: {
  rgba: Uint8ClampedArray;
  mask: Uint8Array | Float32Array;
  width: number;
  height: number;
  shadingStrength?: number;
  inflationPower?: number;
}): Relief3DField {
  const { rgba, mask, width, height, shadingStrength = 0.22, inflationPower = 0.58 } = params;
  const n = width * height;
  const edt = computeMaskEDT(mask, width, height);

  let maxD = 1;
  for (let i = 0; i < n; i++) {
    if (edt[i] > maxD) maxD = edt[i];
  }

  const lum = new Float32Array(n);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    lum[i] = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
    alpha[i] = mask[i] > 1 ? mask[i] / 255 : mask[i];
  }
  const smoothLum = boxFilterFloat(lum, width, height, 2);

  // Teddy/Lumo-style spherical dome profile + subtle Shape-from-Shading micro-relief
  const rawZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (alpha[i] <= 0.02) continue;
    const nd = clamp(edt[i] / maxD, 0, 1);
    const dome = Math.pow(Math.max(0, 1 - (1 - nd) * (1 - nd)), inflationPower);
    const shade = (smoothLum[i] - 0.5) * shadingStrength * nd;
    rawZ[i] = clamp(dome + shade, 0, 1.25) * alpha[i];
  }
  const heightMap = boxFilterFloat(rawZ, width, height, 2);

  // Differentiate height field -> unit surface normals (nx, ny, nz)
  const normals = new Float32Array(n * 3);
  const zScale = Math.max(width, height) * 0.22;
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const dx = (heightMap[y * width + xp] - heightMap[y * width + xm]) * 0.5 * zScale;
      const dy = (heightMap[yp * width + x] - heightMap[ym * width + x]) * 0.5 * zScale;
      const len = Math.hypot(-dx, -dy, 1) || 1;
      const o = (y * width + x) * 3;
      normals[o] = -dx / len;
      normals[o + 1] = -dy / len;
      normals[o + 2] = 1 / len;
    }
  }

  return { width, height, heightMap, normals, mask: alpha };
}
