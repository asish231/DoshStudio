import type { ImageAnalysisMetrics, NormalizedBox, VerificationScoreReport } from './types';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function clampBox(box: NormalizedBox, width: number, height: number) {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(box.x * width)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(box.y * height)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((box.x + box.w) * width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((box.y + box.h) * height)));
  return { x0, y0, x1, y1 };
}

/**
 * Computes luminance SSIM (Structural Similarity Index) over a protected region.
 */
export function computeRegionSSIM(before: PixelBuffer, after: PixelBuffer, box: NormalizedBox): number {
  if (before.width !== after.width || before.height !== after.height) return 0;
  const { x0, y0, x1, y1 } = clampBox(box, before.width, before.height);
  const stepX = Math.max(1, Math.floor((x1 - x0) / 64));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 64));

  let n = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;

  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const idx = (y * before.width + x) * 4;
      const vx = luma(before.data[idx], before.data[idx + 1], before.data[idx + 2]);
      const vy = luma(after.data[idx], after.data[idx + 1], after.data[idx + 2]);
      sumX += vx;
      sumY += vy;
      sumXX += vx * vx;
      sumYY += vy * vy;
      sumXY += vx * vy;
      n += 1;
    }
  }

  if (n === 0) return 1;
  const muX = sumX / n;
  const muY = sumY / n;
  const varX = Math.max(0, sumXX / n - muX * muX);
  const varY = Math.max(0, sumYY / n - muY * muY);
  const covXY = sumXY / n - muX * muY;

  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const numerator = (2 * muX * muY + c1) * (2 * covXY + c2);
  const denominator = (muX * muX + muY * muY + c1) * (varX + varY + c2);
  if (denominator === 0) return 1;
  return Math.max(0, Math.min(1, numerator / denominator));
}

/**
 * Computes edge-magnitude cosine similarity inside a region (approximating structure preservation).
 */
export function computeEdgeSimilarity(before: PixelBuffer, after: PixelBuffer, box: NormalizedBox): number {
  if (before.width !== after.width || before.height !== after.height) return 0;
  const { x0, y0, x1, y1 } = clampBox(box, before.width, before.height);
  const sx = Math.max(1, Math.floor((x1 - x0) / 48));
  const sy = Math.max(1, Math.floor((y1 - y0) / 48));

  let dot = 0;
  let magA = 0;
  let magB = 0;

  const sampleLuma = (buf: PixelBuffer, x: number, y: number) => {
    const cx = Math.max(0, Math.min(buf.width - 1, x));
    const cy = Math.max(0, Math.min(buf.height - 1, y));
    const i = (cy * buf.width + cx) * 4;
    return luma(buf.data[i], buf.data[i + 1], buf.data[i + 2]);
  };

  for (let y = y0 + 1; y < y1 - 1; y += sy) {
    for (let x = x0 + 1; x < x1 - 1; x += sx) {
      const gxA = sampleLuma(before, x + 1, y) - sampleLuma(before, x - 1, y);
      const gyA = sampleLuma(before, x, y + 1) - sampleLuma(before, x, y - 1);
      const eA = Math.hypot(gxA, gyA);

      const gxB = sampleLuma(after, x + 1, y) - sampleLuma(after, x - 1, y);
      const gyB = sampleLuma(after, x, y + 1) - sampleLuma(after, x, y - 1);
      const eB = Math.hypot(gxB, gyB);

      dot += eA * eB;
      magA += eA * eA;
      magB += eB * eB;
    }
  }

  if (magA === 0 && magB === 0) return 1;
  if (magA === 0 || magB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(magA) * Math.sqrt(magB))));
}

/**
 * Computes color histogram similarity (Bhattacharyya coefficient) for lighting consistency.
 */
export function computeHistogramSimilarity(before: PixelBuffer, after: PixelBuffer, box: NormalizedBox): number {
  if (before.width !== after.width || before.height !== after.height) return 0;
  const { x0, y0, x1, y1 } = clampBox(box, before.width, before.height);
  const bins = 16;
  const hA = new Float64Array(bins);
  const hB = new Float64Array(bins);
  const stepX = Math.max(1, Math.floor((x1 - x0) / 64));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 64));
  let total = 0;

  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const idx = (y * before.width + x) * 4;
      const bA = Math.min(bins - 1, Math.floor((luma(before.data[idx], before.data[idx + 1], before.data[idx + 2]) / 256) * bins));
      const bB = Math.min(bins - 1, Math.floor((luma(after.data[idx], after.data[idx + 1], after.data[idx + 2]) / 256) * bins));
      hA[bA] += 1;
      hB[bB] += 1;
      total += 1;
    }
  }

  if (total === 0) return 1;
  let bc = 0;
  for (let i = 0; i < bins; i++) {
    bc += Math.sqrt((hA[i] / total) * (hB[i] / total));
  }
  return Math.max(0, Math.min(1, bc));
}

export function analyzeImagePixels(buf: PixelBuffer): ImageAnalysisMetrics {
  const bins = 16;
  const histogramR = new Array(bins).fill(0);
  const histogramG = new Array(bins).fill(0);
  const histogramB = new Array(bins).fill(0);
  const step = Math.max(1, Math.floor((buf.width * buf.height) / 16000));

  let n = 0;
  let sumL = 0;
  let sumLL = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let shadowClip = 0;
  let highClip = 0;
  let edgeSum = 0;

  for (let p = 0; p < buf.width * buf.height; p += step) {
    const idx = p * 4;
    const r = buf.data[idx];
    const g = buf.data[idx + 1];
    const b = buf.data[idx + 2];
    const lv = luma(r, g, b);
    sumL += lv;
    sumLL += lv * lv;
    sumR += r;
    sumG += g;
    sumB += b;
    if (lv < 6) shadowClip += 1;
    if (lv > 249) highClip += 1;
    histogramR[Math.min(bins - 1, Math.floor((r / 256) * bins))] += 1;
    histogramG[Math.min(bins - 1, Math.floor((g / 256) * bins))] += 1;
    histogramB[Math.min(bins - 1, Math.floor((b / 256) * bins))] += 1;

    if (p + 1 < buf.width * buf.height) {
      const next = (p + 1) * 4;
      const lvNext = luma(buf.data[next], buf.data[next + 1], buf.data[next + 2]);
      edgeSum += Math.abs(lvNext - lv);
    }
    n += 1;
  }

  const safeN = Math.max(1, n);
  const exposureMean = sumL / safeN;
  const variance = Math.max(0, sumLL / safeN - exposureMean * exposureMean);
  const contrastStd = Math.sqrt(variance);
  const avgR = sumR / safeN;
  const avgG = sumG / safeN;
  const avgB = sumB / safeN;

  let colorCast: ImageAnalysisMetrics['colorCast'] = 'neutral';
  if (avgR - avgB > 18) colorCast = 'warm';
  else if (avgB - avgR > 18) colorCast = 'cool';
  else if (avgG - (avgR + avgB) / 2 > 14) colorCast = 'green';
  else if ((avgR + avgB) / 2 - avgG > 14) colorCast = 'magenta';

  return {
    exposureMean: Math.round(exposureMean * 10) / 10,
    contrastStd: Math.round(contrastStd * 10) / 10,
    shadowClippingPct: Math.round((shadowClip / safeN) * 1000) / 10,
    highlightClippingPct: Math.round((highClip / safeN) * 1000) / 10,
    sharpnessScore: Math.min(100, Math.round((edgeSum / safeN) * 4)),
    colorCast,
    histogramR: histogramR.map((v) => Math.round((v / safeN) * 1000) / 10),
    histogramG: histogramG.map((v) => Math.round((v / safeN) * 1000) / 10),
    histogramB: histogramB.map((v) => Math.round((v / safeN) * 1000) / 10),
  };
}

/**
 * Evaluates an edit against the protected reference and returns the self-check loop decision.
 */
export function evaluateEditVerification(params: {
  before: PixelBuffer;
  after: PixelBuffer;
  protectedBoxes: NormalizedBox[];
  editLabel: string;
  iteration: number;
  maxIterations?: number;
  colorRulePassed?: boolean;
}): VerificationScoreReport {
  const maxIterations = params.maxIterations ?? 3;
  const colorRulePassed = params.colorRulePassed ?? true;
  const boxes = params.protectedBoxes.length > 0 ? params.protectedBoxes : [{ x: 0, y: 0, w: 1, h: 1 }];

  const ssimValues = boxes.map((b) => computeRegionSSIM(params.before, params.after, b));
  const edgeValues = boxes.map((b) => computeEdgeSimilarity(params.before, params.after, b));
  const histValues = boxes.map((b) => computeHistogramSimilarity(params.before, params.after, b));

  const protectedSSIM = ssimValues.reduce((a, b) => a + b, 0) / ssimValues.length;
  const edgeSimilarity = edgeValues.reduce((a, b) => a + b, 0) / edgeValues.length;
  const histogramSimilarity = histValues.reduce((a, b) => a + b, 0) / histValues.length;
  const postureDriftPct = Math.round(Math.max(0, 1 - edgeSimilarity) * 1000) / 10;

  const overallRaw = (protectedSSIM * 0.45 + edgeSimilarity * 0.35 + histogramSimilarity * 0.2) * 100;
  const overallScore = Math.round(Math.max(0, Math.min(100, colorRulePassed ? overallRaw : overallRaw * 0.72)));

  const identityPreserved = protectedSSIM >= 0.85 && edgeSimilarity >= 0.82 && colorRulePassed;

  let decision: VerificationScoreReport['decision'] = 'accept';
  let reason = 'Protected regions stayed within SSIM and edge thresholds.';

  if (!colorRulePassed) {
    decision = 'switch_non_generative';
    reason = 'Rejected muddy gradient / disallowed palette; switch to solid color fill layer.';
  } else if (!identityPreserved) {
    if (params.iteration >= maxIterations) {
      decision = 'switch_non_generative';
      reason = `Max iterations (${maxIterations}) reached with identity drift (SSIM ${protectedSSIM.toFixed(2)}). Lock protected mask and use non-generative overlays.`;
    } else {
      decision = 'targeted_reedit';
      reason = `Protected region drifted (SSIM ${protectedSSIM.toFixed(2)}, Edge ${edgeSimilarity.toFixed(2)}). Tighten mask and re-edit inside segment only.`;
    }
  }

  return {
    id: `ver_${Date.now()}_${params.iteration}`,
    timestamp: Date.now(),
    iteration: params.iteration,
    maxIterations,
    protectedSSIM: Math.round(protectedSSIM * 1000) / 1000,
    edgeSimilarity: Math.round(edgeSimilarity * 1000) / 1000,
    histogramSimilarity: Math.round(histogramSimilarity * 1000) / 1000,
    postureDriftPct,
    overallScore,
    identityPreserved,
    decision,
    reason,
    editLabel: params.editLabel,
    colorRulePassed,
  };
}
