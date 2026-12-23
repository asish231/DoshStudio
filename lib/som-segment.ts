/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Set-of-Mark (SoM) Superpixel + gemini-decision-2 Trimap Segmenter (per idea.md):
 * 1. Local CIELAB SLIC superpixels split the image into ~25-40 edge-hugging regions (~20ms, pure JS).
 * 2. Draws crisp high-contrast numbered tags (1..K) inside each region centroid.
 * 3. Sends [original, somOverlay] to /api/studio/segment-som (1 shared-image gemini-decision-2 call).
 * 4. Converts calibrated probabilities / class choices into a 3-state trimap
 *    (FG >= 0.72, BG <= 0.25, uncertain 0.25..0.72) with optional Pass 2 zoom on the uncertain band.
 * 5. Snaps uncertain pixels by local CIELAB color affinity + extracts sharp contours via pixel-matte.
 */
import { rgbToLab } from './pixel-plotter';
import {
  buildBinaryMaskDataUrl,
  cleanBinaryMask,
  computeMaskBounds,
  traceSharpMaskContour,
} from './pixel-matte';
import type { NormalizedBox, NormalizedPoint, StudioSegment } from './types';

export const STUDIO_SOM_TAXONOMY: Record<
  string,
  { label: string; category: StudioSegment['category']; protectDefault?: boolean }
> = {
  face: { label: 'face', category: 'body', protectDefault: true },
  hair: { label: 'hair', category: 'body', protectDefault: true },
  body_skin: { label: 'body', category: 'body' },
  upper_clothing: { label: 'upper clothing', category: 'clothing' },
  lower_clothing: { label: 'lower clothing', category: 'clothing' },
  footwear: { label: 'footwear', category: 'clothing' },
  accessory: { label: 'accessory', category: 'prop' },
  held_prop: { label: 'prop', category: 'prop' },
  plant: { label: 'plant', category: 'object' },
  furniture: { label: 'furniture', category: 'object' },
  product: { label: 'product', category: 'subject' },
  animal: { label: 'animal', category: 'subject' },
  wall_backdrop: { label: 'background', category: 'background' },
  sky_ground: { label: 'ground', category: 'background' },
  other_fg: { label: 'object', category: 'object' },
};

export interface SuperpixelRegion {
  id: number; // 1-indexed matching SoM label
  pixelCount: number;
  bbox: NormalizedBox;
  center: NormalizedPoint; // Guaranteed interior pixel center for tag readability
  meanLab: [number, number, number];
  dominantColor: string;
}

export interface SuperpixelResult {
  labelMap: Int32Array; // 1..K per pixel
  width: number;
  height: number;
  regions: SuperpixelRegion[];
  rgba: Uint8ClampedArray;
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * Computes compact CIELAB SLIC superpixels and enforces contiguous connected components
 * so each numbered SoM tag corresponds to one clean, edge-hugging visual region.
 */
export function computeSlicSuperpixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  targetRegions = 38,
  compactness = 14,
  lumaWeight = 0.56,
  chromaWeight = 1.45
): SuperpixelResult {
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

  const S = Math.max(8, Math.round(Math.sqrt(n / Math.max(6, Math.min(48, targetRegions)))));
  const seedsX: number[] = [];
  const seedsY: number[] = [];
  const seedsL: number[] = [];
  const seedsA: number[] = [];
  const seedsB: number[] = [];

  for (let gy = Math.floor(S / 2); gy < height; gy += S) {
    for (let gx = Math.floor(S / 2); gx < width; gx += S) {
      // Nudge seed to lowest-gradient pixel inside a 3x3 window so seeds avoid edges
      let bestX = gx;
      let bestY = gy;
      let bestGrad = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = Math.max(1, Math.min(width - 2, gx + dx));
          const y = Math.max(1, Math.min(height - 2, gy + dy));
          const p = y * width + x;
          const g =
            Math.abs(labL[p + 1] - labL[p - 1]) +
            Math.abs(labL[p + width] - labL[p - width]) +
            Math.abs(labA[p + 1] - labA[p - 1]) +
            Math.abs(labB[p + width] - labB[p - width]);
          if (g < bestGrad) {
            bestGrad = g;
            bestX = x;
            bestY = y;
          }
        }
      }
      const p = bestY * width + bestX;
      seedsX.push(bestX);
      seedsY.push(bestY);
      seedsL.push(labL[p]);
      seedsA.push(labA[p]);
      seedsB.push(labB[p]);
    }
  }

  const K = seedsX.length;
  const labels = new Int32Array(n).fill(-1);
  const dists = new Float32Array(n);
  const invS2 = (compactness / S) * (compactness / S);
  const searchR = Math.ceil(S * 1.4);

  const sumL = new Float64Array(K);
  const sumA = new Float64Array(K);
  const sumB = new Float64Array(K);
  const sumX = new Float64Array(K);
  const sumY = new Float64Array(K);
  const cnt = new Int32Array(K);

  for (let iter = 0; iter < 5; iter++) {
    dists.fill(Infinity);
    for (let k = 0; k < K; k++) {
      const cx = Math.round(seedsX[k]);
      const cy = Math.round(seedsY[k]);
      const cL = seedsL[k];
      const cA = seedsA[k];
      const cB = seedsB[k];
      const y0 = Math.max(0, cy - searchR);
      const y1 = Math.min(height - 1, cy + searchR);
      const x0 = Math.max(0, cx - searchR);
      const x1 = Math.min(width - 1, cx + searchR);
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        const dy2 = dy * dy;
        const row = y * width;
        for (let x = x0; x <= x1; x++) {
          const p = row + x;
          const dL = labL[p] - cL;
          const dA = labA[p] - cA;
          const dB = labB[p] - cB;
          const dx = x - cx;
          // Illumination-invariant CIELAB distance: keeps sunlit & shaded fabric together
          const d =
            lumaWeight * dL * dL +
            chromaWeight * (dA * dA + dB * dB) +
            (dx * dx + dy2) * invS2;
          if (d < dists[p]) {
            dists[p] = d;
            labels[p] = k;
          }
        }
      }
    }

    sumL.fill(0);
    sumA.fill(0);
    sumB.fill(0);
    sumX.fill(0);
    sumY.fill(0);
    cnt.fill(0);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const p = row + x;
        const k = labels[p];
        if (k < 0) continue;
        sumL[k] += labL[p];
        sumA[k] += labA[p];
        sumB[k] += labB[p];
        sumX[k] += x;
        sumY[k] += y;
        cnt[k] += 1;
      }
    }
    for (let k = 0; k < K; k++) {
      if (cnt[k] > 0) {
        seedsL[k] = sumL[k] / cnt[k];
        seedsA[k] = sumA[k] / cnt[k];
        seedsB[k] = sumB[k] / cnt[k];
        seedsX[k] = sumX[k] / cnt[k];
        seedsY[k] = sumY[k] / cnt[k];
      }
    }
  }

  // Assign any unassigned pixels to nearest neighbor
  for (let i = 0; i < n; i++) {
    if (labels[i] < 0) labels[i] = 0;
  }

  // Enforce connectivity and merge tiny islands into adjacent label
  const minCompSize = Math.max(12, Math.floor(n / (targetRegions * 4.5)));
  const relabel = new Int32Array(n).fill(0);
  const stack = new Int32Array(n);
  let nextId = 0;

  for (let i = 0; i < n; i++) {
    if (relabel[i] !== 0) continue;
    const orig = labels[i];
    let sp = 0;
    stack[sp++] = i;
    const members: number[] = [];
    relabel[i] = -1;
    let adjLabel = 0;

    while (sp > 0) {
      const p = stack[--sp];
      members.push(p);
      const x = p % width;
      const y = (p - x) / width;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x + 1 < width ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y + 1 < height ? p + width : -1,
      ];
      for (const nb of neighbors) {
        if (nb < 0) continue;
        if (relabel[nb] > 0 && adjLabel === 0) adjLabel = relabel[nb];
        if (relabel[nb] === 0 && labels[nb] === orig) {
          relabel[nb] = -1;
          stack[sp++] = nb;
        }
      }
    }

    if (members.length < minCompSize && adjLabel > 0) {
      for (const p of members) relabel[p] = adjLabel;
    } else {
      nextId += 1;
      for (const p of members) relabel[p] = nextId;
    }
  }

  // Merge excess regions (> 40) by smallest-area-to-most-similar-neighbor so SoM tags stay readable
  const MAX_REGIONS = Math.min(40, Math.max(12, targetRegions + 8));
  let regionCount = nextId;
  const computeStats = () => {
    const px = new Int32Array(regionCount + 1);
    const sL = new Float64Array(regionCount + 1);
    const sA = new Float64Array(regionCount + 1);
    const sB = new Float64Array(regionCount + 1);
    const sR = new Float64Array(regionCount + 1);
    const sG = new Float64Array(regionCount + 1);
    const sBl = new Float64Array(regionCount + 1);
    const adj: Array<Set<number>> = Array.from({ length: regionCount + 1 }, () => new Set<number>());
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const p = row + x;
        const id = relabel[p];
        const o = p * 4;
        px[id] += 1;
        sL[id] += labL[p];
        sA[id] += labA[p];
        sB[id] += labB[p];
        sR[id] += rgba[o];
        sG[id] += rgba[o + 1];
        sBl[id] += rgba[o + 2];
        if (x + 1 < width) {
          const rid = relabel[p + 1];
          if (rid !== id) {
            adj[id].add(rid);
            adj[rid].add(id);
          }
        }
        if (y + 1 < height) {
          const bid = relabel[p + width];
          if (bid !== id) {
            adj[id].add(bid);
            adj[bid].add(id);
          }
        }
      }
    }
    return { px, sL, sA, sB, sR, sG, sBl, adj };
  };

  let alive = 0;
  {
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) seen.add(relabel[i]);
    alive = seen.size;
  }

  let safety = 0;
  while (alive > MAX_REGIONS && safety < 80) {
    safety += 1;
    const { px, sL, sA, sB, adj } = computeStats();
    let smallest = -1;
    let smallestSize = Infinity;
    for (let id = 1; id <= regionCount; id++) {
      if (px[id] > 0 && px[id] < smallestSize && adj[id].size > 0) {
        smallestSize = px[id];
        smallest = id;
      }
    }
    if (smallest === -1) break;
    const l0 = sL[smallest] / px[smallest];
    const a0 = sA[smallest] / px[smallest];
    const b0 = sB[smallest] / px[smallest];
    let bestNb = -1;
    let bestDist = Infinity;
    for (const nb of adj[smallest]) {
      if (px[nb] <= 0) continue;
      const dL = sL[nb] / px[nb] - l0;
      const dA = sA[nb] / px[nb] - a0;
      const dB = sB[nb] / px[nb] - b0;
      const d = dL * dL + dA * dA + dB * dB;
      if (d < bestDist) {
        bestDist = d;
        bestNb = nb;
      }
    }
    if (bestNb === -1) break;
    for (let i = 0; i < n; i++) {
      if (relabel[i] === smallest) relabel[i] = bestNb;
    }
    alive -= 1;
  }

  // Compact IDs to dense 1..M
  const remap = new Map<number, number>();
  let finalCount = 0;
  for (let i = 0; i < n; i++) {
    const old = relabel[i];
    let mapped = remap.get(old);
    if (!mapped) {
      finalCount += 1;
      mapped = finalCount;
      remap.set(old, mapped);
    }
    relabel[i] = mapped;
  }
  regionCount = finalCount;

  const minX = new Int32Array(regionCount + 1).fill(width);
  const minY = new Int32Array(regionCount + 1).fill(height);
  const maxX = new Int32Array(regionCount + 1).fill(-1);
  const maxY = new Int32Array(regionCount + 1).fill(-1);
  const sumPxX = new Float64Array(regionCount + 1);
  const sumPxY = new Float64Array(regionCount + 1);
  const finalStats = computeStats();

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const id = relabel[row + x];
      sumPxX[id] += x;
      sumPxY[id] += y;
      if (x < minX[id]) minX[id] = x;
      if (y < minY[id]) minY[id] = y;
      if (x > maxX[id]) maxX[id] = x;
      if (y > maxY[id]) maxY[id] = y;
    }
  }

  // Compute an interior label point for each region (closest pixel inside the region to its mean centroid)
  const bestDistSq = new Float64Array(regionCount + 1).fill(Infinity);
  const labelX = new Int32Array(regionCount + 1);
  const labelY = new Int32Array(regionCount + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const id = relabel[row + x];
      const count = finalStats.px[id] || 1;
      const mx = sumPxX[id] / count;
      const my = sumPxY[id] / count;
      // Prefer pixels strictly inside the region (all 4 neighbors share the same label)
      const interior =
        x > 0 &&
        x + 1 < width &&
        y > 0 &&
        y + 1 < height &&
        relabel[row + x - 1] === id &&
        relabel[row + x + 1] === id &&
        relabel[row + x - width] === id &&
        relabel[row + x + width] === id;
      const d = (x - mx) * (x - mx) + (y - my) * (y - my) + (interior ? 0 : 1200);
      if (d < bestDistSq[id]) {
        bestDistSq[id] = d;
        labelX[id] = x;
        labelY[id] = y;
      }
    }
  }

  const regions: SuperpixelRegion[] = [];
  for (let id = 1; id <= regionCount; id++) {
    const count = finalStats.px[id];
    if (count <= 0) continue;
    const bx = minX[id] / width;
    const by = minY[id] / height;
    regions.push({
      id,
      pixelCount: count,
      bbox: {
        x: Math.max(0, bx),
        y: Math.max(0, by),
        w: Math.max(0.01, Math.min(1 - bx, (maxX[id] + 1 - minX[id]) / width)),
        h: Math.max(0.01, Math.min(1 - by, (maxY[id] + 1 - minY[id]) / height)),
      },
      center: {
        x: (labelX[id] + 0.5) / width,
        y: (labelY[id] + 0.5) / height,
      },
      meanLab: [
        finalStats.sL[id] / count,
        finalStats.sA[id] / count,
        finalStats.sB[id] / count,
      ],
      dominantColor: rgbToHex(
        finalStats.sR[id] / count,
        finalStats.sG[id] / count,
        finalStats.sBl[id] / count
      ),
    });
  }

  return { labelMap: relabel, width, height, regions, rgba };
}

/**
 * Renders the crisp Set-of-Mark (SoM) overlay with high-contrast boundary outlines
 * and bold numbered tags centered inside each region.
 */
export function renderSomOverlayDataUrl(
  sp: SuperpixelResult,
  sourceDrawable: CanvasImageSource,
  sourceCrop?: { sx: number; sy: number; sw: number; sh: number },
  outputMaxDim = 896
): string {
  const aspect = sp.width / Math.max(1, sp.height);
  const outW = aspect >= 1 ? outputMaxDim : Math.max(240, Math.round(outputMaxDim * aspect));
  const outH = aspect >= 1 ? Math.max(240, Math.round(outputMaxDim / aspect)) : outputMaxDim;

  const cvs = document.createElement('canvas');
  cvs.width = outW;
  cvs.height = outH;
  const ctx = cvs.getContext('2d');
  if (!ctx) return '';

  if (sourceCrop) {
    ctx.drawImage(sourceDrawable, sourceCrop.sx, sourceCrop.sy, sourceCrop.sw, sourceCrop.sh, 0, 0, outW, outH);
  } else {
    ctx.drawImage(sourceDrawable, 0, 0, outW, outH);
  }

  // Draw crisp dual-tone boundaries on an offscreen mask buffer scaled cleanly
  const edgeCvs = document.createElement('canvas');
  edgeCvs.width = sp.width;
  edgeCvs.height = sp.height;
  const edgeCtx = edgeCvs.getContext('2d');
  if (edgeCtx) {
    const img = edgeCtx.createImageData(sp.width, sp.height);
    for (let y = 0; y < sp.height; y++) {
      for (let x = 0; x < sp.width; x++) {
        const p = y * sp.width + x;
        const id = sp.labelMap[p];
        const isEdge =
          (x + 1 < sp.width && sp.labelMap[p + 1] !== id) ||
          (y + 1 < sp.height && sp.labelMap[p + sp.width] !== id);
        if (isEdge) {
          const o = p * 4;
          // Bright cyan-white halo stroke reads cleanly over BOTH dark hair and bright sky
          img.data[o] = 255;
          img.data[o + 1] = 255;
          img.data[o + 2] = 0;
          img.data[o + 3] = 235;
        }
      }
    }
    edgeCtx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(edgeCvs, 0, 0, outW, outH);
    ctx.restore();
  }

  // Bold high-contrast numbered pill tags
  const fontSize = Math.max(13, Math.min(20, Math.round(Math.min(outW, outH) / 36)));
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const reg of sp.regions) {
    const cx = Math.round(reg.center.x * outW);
    const cy = Math.round(reg.center.y * outH);
    const label = String(reg.id);
    const tw = ctx.measureText(label).width;
    const padX = Math.max(5, Math.round(fontSize * 0.38));
    const bw = Math.max(fontSize + 4, tw + padX * 2);
    const bh = fontSize + 6;
    const x = Math.max(2, Math.min(outW - bw - 2, cx - bw / 2));
    const y = Math.max(2, Math.min(outH - bh - 2, cy - bh / 2));

    ctx.fillStyle = 'rgba(17, 17, 24, 0.88)';
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, 6);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, x + bw / 2, y + bh / 2 + 0.5);
  }

  return cvs.toDataURL('image/jpeg', 0.86);
}

/**
 * Builds up to K compact CIELAB color prototypes from masked pixels via deterministic k-means.
 */
function buildLabPrototypes(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  wantVal: 0 | 1,
  k = 4
): Array<[number, number, number]> {
  const samples: Array<[number, number, number]> = [];
  const total = mask.length;
  const stride = Math.max(1, Math.floor(total / 1400));
  for (let i = 0; i < total; i += stride) {
    if (mask[i] === wantVal) {
      const o = i * 4;
      const { L, a, b } = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
      samples.push([L, a, b]);
    }
  }
  if (samples.length === 0) return [];
  const count = Math.min(k, samples.length);
  const centers: Array<[number, number, number]> = [];
  for (let c = 0; c < count; c++) {
    const idx = Math.floor((c * (samples.length - 1)) / Math.max(1, count - 1));
    centers.push([...samples[idx]]);
  }
  const assign = new Int32Array(samples.length);
  for (let iter = 0; iter < 5; iter++) {
    for (let s = 0; s < samples.length; s++) {
      const [L, a, b] = samples[s];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < count; c++) {
        const d =
          0.45 * (L - centers[c][0]) ** 2 +
          1.45 * ((a - centers[c][1]) ** 2 + (b - centers[c][2]) ** 2);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      assign[s] = best;
    }
    const sumL = new Float64Array(count);
    const sumA = new Float64Array(count);
    const sumB = new Float64Array(count);
    const cnt = new Int32Array(count);
    for (let s = 0; s < samples.length; s++) {
      const c = assign[s];
      sumL[c] += samples[s][0];
      sumA[c] += samples[s][1];
      sumB[c] += samples[s][2];
      cnt[c] += 1;
    }
    for (let c = 0; c < count; c++) {
      if (cnt[c] > 0) {
        centers[c] = [sumL[c] / cnt[c], sumA[c] / cnt[c], sumB[c] / cnt[c]];
      }
    }
  }
  return centers;
}

/**
 * Local GrabCut-inspired border-band refinement with illumination-invariant CIELAB
 * multi-cluster color models + 8-neighbor smoothness to snap coarse superpixel edges
 * cleanly onto real sleeves, collars, straps, and object silhouettes.
 */
export function refineBinaryMaskWithGrabCut(params: {
  binary: Uint8Array;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  borderRadius?: number;
  iterations?: number;
  extraBandMask?: Uint8Array;
  protectMask?: Uint8Array;
}): Uint8Array {
  const {
    binary,
    rgba,
    width,
    height,
    borderRadius = 6,
    iterations = 3,
    extraBandMask,
    protectMask,
  } = params;
  const n = width * height;
  const current = new Uint8Array(binary);

  // Build modifiable border band via Manhattan distance from boundary pixels
  const band = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (extraBandMask && extraBandMask[p]) {
        band[p] = 1;
        continue;
      }
      const v = binary[p];
      const isEdge =
        (x > 0 && binary[p - 1] !== v) ||
        (x + 1 < width && binary[p + 1] !== v) ||
        (y > 0 && binary[p - width] !== v) ||
        (y + 1 < height && binary[p + width] !== v);
      if (!isEdge) continue;
      const y0 = Math.max(0, y - borderRadius);
      const y1 = Math.min(height - 1, y + borderRadius);
      const x0 = Math.max(0, x - borderRadius);
      const x1 = Math.min(width - 1, x + borderRadius);
      for (let yy = y0; yy <= y1; yy++) {
        const dy = Math.abs(yy - y);
        for (let xx = x0; xx <= x1; xx++) {
          if (Math.abs(xx - x) + dy <= borderRadius + 1) {
            band[yy * width + xx] = 1;
          }
        }
      }
    }
  }

  // Strictly build FG model from interior confident pixels (outside band) when available
  const coreFg = new Uint8Array(n);
  const coreBg = new Uint8Array(n);
  let coreFgCount = 0;
  let coreBgCount = 0;
  for (let i = 0; i < n; i++) {
    if (protectMask && protectMask[i]) {
      coreBg[i] = 1;
      coreBgCount += 1;
      continue;
    }
    if (!band[i]) {
      if (current[i]) {
        coreFg[i] = 1;
        coreFgCount += 1;
      } else {
        coreBg[i] = 1;
        coreBgCount += 1;
      }
    }
  }
  const fgSource = coreFgCount >= 40 ? coreFg : current;
  const fgProtos = buildLabPrototypes(rgba, fgSource, 1, 4);
  const bgSource = coreBgCount >= 60 ? coreBg : current;
  const bgWant: 0 | 1 = coreBgCount >= 60 ? 1 : 0;
  const bgProtos = buildLabPrototypes(rgba, bgSource, bgWant, 4);
  if (fgProtos.length === 0 || bgProtos.length === 0) return current;

  const labL = new Float32Array(n);
  const labA = new Float32Array(n);
  const labB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!band[i]) continue;
    const o = i * 4;
    const { L, a, b } = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
    labL[i] = L;
    labA[i] = a;
    labB[i] = b;
  }

  const next = new Uint8Array(current);
  for (let iter = 0; iter < iterations; iter++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        if (!band[p] || (protectMask && protectMask[p])) continue;
        const L = labL[p];
        const a = labA[p];
        const b = labB[p];

        let dFg = Infinity;
        for (const m of fgProtos) {
          const d = 0.42 * (L - m[0]) ** 2 + 1.55 * ((a - m[1]) ** 2 + (b - m[2]) ** 2);
          if (d < dFg) dFg = d;
        }
        let dBg = Infinity;
        for (const m of bgProtos) {
          const d = 0.42 * (L - m[0]) ** 2 + 1.55 * ((a - m[1]) ** 2 + (b - m[2]) ** 2);
          if (d < dBg) dBg = d;
        }

        // 8-neighbor Potts smoothness removes jagged stair-steps & isolated speckles
        const fgNb =
          current[p - 1] +
          current[p + 1] +
          current[p - width] +
          current[p + width] +
          current[p - width - 1] +
          current[p - width + 1] +
          current[p + width - 1] +
          current[p + width + 1];
        const smoothBias = (fgNb - 4) * 18;
        next[p] = dFg - smoothBias < dBg ? 1 : 0;
      }
    }
    current.set(next);
  }

  // Final 3x3 majority polish on boundary pixels
  const smooth = new Uint8Array(current);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const p = row + x;
      if (!band[p] || (protectMask && protectMask[p])) continue;
      const sum =
        current[p] +
        current[p - 1] +
        current[p + 1] +
        current[p - width] +
        current[p + width] +
        current[p - width - 1] +
        current[p - width + 1] +
        current[p + width - 1] +
        current[p + width + 1];
      smooth[p] = sum >= 5 ? 1 : 0;
    }
  }
  return smooth;
}

/**
 * Light corner-preserving contour smoothing to remove low-res pixel stair-steps
 * while keeping real sharp corners (turn angle > 55 deg) crisp.
 */
export function smoothContourStaircases(poly: NormalizedPoint[], passes = 2): NormalizedPoint[] {
  if (poly.length < 6) return poly;
  let cur = poly;
  const n = poly.length;
  for (let pass = 0; pass < passes; pass++) {
    const next: NormalizedPoint[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const prev = cur[(i - 1 + n) % n];
      const curr = cur[i];
      const fwd = cur[(i + 1) % n];
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = fwd.x - curr.x;
      const v2y = fwd.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-5 || l2 < 1e-5) {
        next[i] = curr;
        continue;
      }
      const cosAngle = (v1x * v2x + v1y * v2y) / (l1 * l2);
      // Preserve genuine sharp tips (cos < 0.57 => turn > ~55 deg)
      if (cosAngle < 0.57) {
        next[i] = curr;
      } else {
        next[i] = {
          x: 0.25 * prev.x + 0.5 * curr.x + 0.25 * fwd.x,
          y: 0.25 * prev.y + 0.5 * curr.y + 0.25 * fwd.y,
        };
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Turns calibrated per-region probabilities into a 3-state trimap and snaps
 * uncertain pixels cleanly using multi-cluster GrabCut + illumination-invariant CIELAB.
 */
export function buildSnappedTargetMaskFromProbabilities(params: {
  superpixels: SuperpixelResult;
  probabilities: Record<string, number>;
  fgThreshold?: number;
  bgThreshold?: number;
}): {
  binary: Uint8Array;
  uncertainCount: number;
  uncertainBbox: NormalizedBox | null;
  fgCount: number;
  polygon: NormalizedPoint[];
  bbox: NormalizedBox;
  maskDataUrl?: string;
} {
  const {
    superpixels: sp,
    probabilities,
    fgThreshold = 0.72,
    bgThreshold = 0.25,
  } = params;
  const n = sp.width * sp.height;
  // 0 = BG, 1 = uncertain, 2 = FG
  const trimap = new Uint8Array(n);
  const uncertainMask = new Uint8Array(n);
  let uncertainCount = 0;
  let uMinX = sp.width;
  let uMinY = sp.height;
  let uMaxX = -1;
  let uMaxY = -1;
  const binary = new Uint8Array(n);

  for (let y = 0; y < sp.height; y++) {
    for (let x = 0; x < sp.width; x++) {
      const i = y * sp.width + x;
      const regId = sp.labelMap[i];
      const p = probabilities[String(regId)] ?? 0;
      if (p >= fgThreshold) {
        trimap[i] = 2;
        binary[i] = 1;
      } else if (p <= bgThreshold) {
        trimap[i] = 0;
      } else {
        trimap[i] = 1;
        uncertainMask[i] = 1;
        binary[i] = p >= 0.5 ? 1 : 0;
        uncertainCount += 1;
        if (x < uMinX) uMinX = x;
        if (y < uMinY) uMinY = y;
        if (x > uMaxX) uMaxX = x;
        if (y > uMaxY) uMaxY = y;
      }
    }
  }

  const grabCut = refineBinaryMaskWithGrabCut({
    binary,
    rgba: sp.rgba,
    width: sp.width,
    height: sp.height,
    borderRadius: Math.max(5, Math.round(Math.min(sp.width, sp.height) / 38)),
    iterations: 3,
    extraBandMask: uncertainMask,
  });

  const cleaned = cleanBinaryMask(grabCut, sp.width, sp.height, 0.015);
  const { bbox, fgCount } = computeMaskBounds(cleaned, sp.width, sp.height);
  const rawPoly = fgCount > 0 ? traceSharpMaskContour(cleaned, sp.width, sp.height, 260, 0.0018) : [];
  const polygon = rawPoly.length >= 6 ? smoothContourStaircases(rawPoly, 2) : rawPoly;
  const maskDataUrl = fgCount > 0 ? buildBinaryMaskDataUrl(cleaned, sp.width, sp.height) : undefined;

  const uncertainBbox: NormalizedBox | null =
    uMaxX >= uMinX && uMaxY >= uMinY
      ? {
          x: Math.max(0, uMinX / sp.width),
          y: Math.max(0, uMinY / sp.height),
          w: Math.max(0.05, Math.min(1, (uMaxX + 1 - uMinX) / sp.width)),
          h: Math.max(0.05, Math.min(1, (uMaxY + 1 - uMinY) / sp.height)),
        }
      : null;

  return { binary: cleaned, uncertainCount, uncertainBbox, fgCount, polygon, bbox, maskDataUrl };
}

/**
 * Merges touching superpixel regions that share the same classified taxonomy label
 * into contiguous StudioSegment objects, then runs per-segment border-band GrabCut
 * using ChoiceAnswer.probabilities so sunlit/shaded edges snap cleanly to real pixels.
 */
export function buildSegmentsFromTaxonomy(params: {
  superpixels: SuperpixelResult;
  choices: Record<string, string>;
  choiceProbabilities?: Record<string, Record<string, number>>;
  protectedFlags?: Record<string, number>;
  ownerProjectId?: string;
  imageVersionId?: string;
}): StudioSegment[] {
  const {
    superpixels: sp,
    choices,
    choiceProbabilities,
    protectedFlags,
    ownerProjectId,
    imageVersionId,
  } = params;
  const n = sp.width * sp.height;
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  const segments: StudioSegment[] = [];
  const minArea = Math.max(24, Math.floor(n * 0.006));
  const countsByClass = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    const regId = sp.labelMap[i];
    const cls = choices[String(regId)] ?? 'other_fg';
    const mask = new Uint8Array(n);
    let spTop = 0;
    stack[spTop++] = i;
    visited[i] = 1;
    let size = 0;
    let sR = 0;
    let sG = 0;
    let sB = 0;
    let protectSum = 0;
    let protectCnt = 0;

    while (spTop > 0) {
      const p = stack[--spTop];
      mask[p] = 1;
      size += 1;
      const o = p * 4;
      sR += sp.rgba[o];
      sG += sp.rgba[o + 1];
      sB += sp.rgba[o + 2];
      const rid = sp.labelMap[p];
      if (protectedFlags && typeof protectedFlags[String(rid)] === 'number') {
        protectSum += protectedFlags[String(rid)];
        protectCnt += 1;
      }
      const x = p % sp.width;
      const y = (p - x) / sp.width;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x + 1 < sp.width ? p + 1 : -1,
        y > 0 ? p - sp.width : -1,
        y + 1 < sp.height ? p + sp.width : -1,
      ];
      for (const nb of neighbors) {
        if (nb < 0 || visited[nb]) continue;
        const nbCls = choices[String(sp.labelMap[nb])] ?? 'other_fg';
        if (nbCls === cls) {
          visited[nb] = 1;
          stack[spTop++] = nb;
        }
      }
    }

    if (size < minArea) continue;
    const meta = STUDIO_SOM_TAXONOMY[cls] ?? STUDIO_SOM_TAXONOMY.other_fg;

    // For foreground segments, build an uncertain band from adjacent regions that gave >=18% prob to this class
    // AND protect face/skin pixels from bleeding into clothing masks!
    let refinedMask: Uint8Array = mask;
    if (meta.category !== 'background') {
      const extraBand = new Uint8Array(n);
      const protectMask = new Uint8Array(n);
      if (choiceProbabilities) {
        for (let p = 0; p < n; p++) {
          const rid = sp.labelMap[p];
          const rCls = choices[String(rid)] ?? 'other_fg';
          if (cls !== 'face' && cls !== 'body_skin' && (rCls === 'face' || rCls === 'body_skin')) {
            protectMask[p] = 1;
          }
          if (!mask[p]) {
            const pForCls = choiceProbabilities[String(rid)]?.[cls] ?? 0;
            if (pForCls >= 0.18) extraBand[p] = 1;
          }
        }
      }
      refinedMask = refineBinaryMaskWithGrabCut({
        binary: mask,
        rgba: sp.rgba,
        width: sp.width,
        height: sp.height,
        borderRadius: Math.max(5, Math.round(Math.min(sp.width, sp.height) / 38)),
        iterations: 3,
        extraBandMask: extraBand,
        protectMask,
      });
    }

    const cleaned = cleanBinaryMask(refinedMask, sp.width, sp.height, 0.02);
    const { bbox, fgCount } = computeMaskBounds(cleaned, sp.width, sp.height);
    if (fgCount < minArea) continue;
    const rawPoly = traceSharpMaskContour(cleaned, sp.width, sp.height, 240, 0.002);
    if (rawPoly.length < 4) continue;
    const polygon = rawPoly.length >= 6 ? smoothContourStaircases(rawPoly, 2) : rawPoly;

    const idx = (countsByClass.get(cls) ?? 0) + 1;
    countsByClass.set(cls, idx);
    const protectProb = protectCnt > 0 ? protectSum / protectCnt : 0;
    const isProtected = Boolean(meta.protectDefault) || protectProb >= 0.6;

    segments.push({
      id: `seg_som_${Date.now()}_${segments.length}`,
      name: idx > 1 ? `${meta.label} ${idx}` : meta.label,
      category: meta.category,
      bbox,
      polygon,
      maskDataUrl: buildBinaryMaskDataUrl(cleaned, sp.width, sp.height),
      maskEngine: 'decision-som',
      dominantColor: rgbToHex(sR / size, sG / size, sB / size),
      protected: isProtected,
      locked: cls === 'face',
      visible: true,
      selected: false,
      confidence: 0.92,
      ownerProjectId,
      imageVersionId,
    });
  }

  // Sort background last and smaller foreground details on top for clean click selection
  return segments.sort((a, b) => {
    const aBg = a.category === 'background' ? 1 : 0;
    const bBg = b.category === 'background' ? 1 : 0;
    if (aBg !== bBg) return aBg - bBg;
    return a.bbox.w * a.bbox.h - b.bbox.w * b.bbox.h;
  });
}

/**
 * Extracts a downscaled ImageData directly from an image drawable (browser only).
 */
export function extractRegionRgba(
  drawable: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxDim = 224,
  crop?: { sx: number; sy: number; sw: number; sh: number }
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const cw = crop?.sw ?? srcW;
  const ch = crop?.sh ?? srcH;
  const scale = Math.min(1, maxDim / Math.max(1, cw, ch));
  const w = Math.max(32, Math.round(cw * scale));
  const h = Math.max(32, Math.round(ch * scale));
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  if (crop) {
    ctx.drawImage(drawable, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
  } else {
    ctx.drawImage(drawable, 0, 0, w, h);
  }
  const data = ctx.getImageData(0, 0, w, h);
  return { rgba: data.data, width: w, height: h };
}
