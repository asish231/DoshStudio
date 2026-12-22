/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { blendModeToCanvasOp, buildCssFilterString } from './blend-and-color';
import { buildFallbackContour, computePolygonBounds } from './segmentation';
import type {
  AdjustmentParams,
  BlendMode,
  NormalizedBox,
  NormalizedPoint,
  StudioLayer,
  StudioSegment,
} from './types';
import type { PixelBuffer } from './verification';

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Traces a smooth closed curve through normalized polygon vertices in pixel space
 * using midpoint quadratic interpolation so cutouts follow organic silhouettes.
 */
export function traceSmoothPolygonPath(
  ctx: CanvasRenderingContext2D,
  polygon: NormalizedPoint[],
  width: number,
  height: number
): void {
  const n = polygon.length;
  if (n < 3) return;
  const startMidX = ((polygon[n - 1].x + polygon[0].x) / 2) * width;
  const startMidY = ((polygon[n - 1].y + polygon[0].y) / 2) * height;
  ctx.beginPath();
  ctx.moveTo(startMidX, startMidY);
  for (let i = 0; i < n; i++) {
    const curr = polygon[i];
    const next = polygon[(i + 1) % n];
    const midX = ((curr.x + next.x) / 2) * width;
    const midY = ((curr.y + next.y) / 2) * height;
    ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
  }
  ctx.closePath();
}

function getEffectivePolygon(box: NormalizedBox, polygon?: NormalizedPoint[]): NormalizedPoint[] {
  if (polygon && polygon.length >= 3) return polygon;
  return buildFallbackContour(box, 16);
}

/**
 * Extracts a tightly cropped TRANSPARENT silhouette PNG cutout thumbnail of an object
 * (NOT a square/rectangular crop).
 */
export function extractSegmentThumbnail(
  img: HTMLImageElement,
  box: NormalizedBox,
  size = 84,
  polygon?: NormalizedPoint[]
): string {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const poly = getEffectivePolygon(box, polygon);
  const tightBox = computePolygonBounds(poly);

  // Full silhouette masked on a compact scratch canvas
  const scratchScale = Math.min(1, 512 / Math.max(w, h));
  const swFull = Math.max(16, Math.round(w * scratchScale));
  const shFull = Math.max(16, Math.round(h * scratchScale));

  const masked = document.createElement('canvas');
  masked.width = swFull;
  masked.height = shFull;
  const mctx = masked.getContext('2d');
  if (!mctx) return '';

  // Draw smooth antialiased feathered silhouette mask
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = swFull;
  maskCanvas.height = shFull;
  const alphaCtx = maskCanvas.getContext('2d');
  if (!alphaCtx) return '';

  alphaCtx.fillStyle = '#000000';
  alphaCtx.filter = 'blur(1.2px)';
  traceSmoothPolygonPath(alphaCtx, poly, swFull, shFull);
  alphaCtx.fill();
  alphaCtx.filter = 'none';

  mctx.drawImage(img, 0, 0, swFull, shFull);
  mctx.globalCompositeOperation = 'destination-in';
  mctx.drawImage(maskCanvas, 0, 0);
  mctx.globalCompositeOperation = 'source-over';

  const pad = 0.01;
  const sx = Math.max(0, Math.floor((tightBox.x - pad) * swFull));
  const sy = Math.max(0, Math.floor((tightBox.y - pad) * shFull));
  const sw = Math.max(4, Math.min(swFull - sx, Math.ceil((tightBox.w + pad * 2) * swFull)));
  const sh = Math.max(4, Math.min(shFull - sy, Math.ceil((tightBox.h + pad * 2) * shFull)));

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  if (!octx) return '';

  // Clear transparent canvas — no solid square background
  octx.clearRect(0, 0, size, size);
  const inset = 4;
  const avail = size - inset * 2;
  const scale = Math.min(avail / sw, avail / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (size - dw) / 2;
  const dy = (size - dh) / 2;
  octx.drawImage(masked, sx, sy, sw, sh, dx, dy, dw, dh);
  return out.toDataURL('image/png');
}

/**
 * Generates a full-canvas-aligned transparent PNG layer containing only the
 * object silhouette cutout so it stacks accurately over the base canvas.
 */
export function extractAlignedSegmentLayerDataUrl(
  img: HTMLImageElement,
  seg: StudioSegment,
  maxDim = 1024
): string {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const cw = Math.max(16, Math.round(img.naturalWidth * scale));
  const ch = Math.max(16, Math.round(img.naturalHeight * scale));

  const poly = getEffectivePolygon(seg.bbox, seg.polygon);
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = cw;
  maskCanvas.height = ch;
  const alphaCtx = maskCanvas.getContext('2d');
  if (!alphaCtx) return '';

  alphaCtx.fillStyle = '#000000';
  alphaCtx.filter = 'blur(1.5px)';
  traceSmoothPolygonPath(alphaCtx, poly, cw, ch);
  alphaCtx.fill();
  alphaCtx.filter = 'none';

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d');
  if (!octx) return '';
  octx.drawImage(img, 0, 0, cw, ch);
  octx.globalCompositeOperation = 'destination-in';
  octx.drawImage(maskCanvas, 0, 0);
  octx.globalCompositeOperation = 'source-over';
  return out.toDataURL('image/png');
}

/**
 * Tightly crops the object silhouette as a transparent PNG for download / export.
 */
export async function cropImageToSilhouette(
  imageDataUrl: string,
  box: NormalizedBox,
  polygon?: NormalizedPoint[],
  featherPx = 1.5
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const poly = getEffectivePolygon(box, polygon);
  const tightBox = computePolygonBounds(poly);

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const alphaCtx = maskCanvas.getContext('2d');
  if (!alphaCtx) return imageDataUrl;

  alphaCtx.fillStyle = '#000000';
  if (featherPx > 0) alphaCtx.filter = `blur(${featherPx}px)`;
  traceSmoothPolygonPath(alphaCtx, poly, w, h);
  alphaCtx.fill();
  alphaCtx.filter = 'none';

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fctx = full.getContext('2d');
  if (!fctx) return imageDataUrl;

  fctx.drawImage(img, 0, 0, w, h);
  fctx.globalCompositeOperation = 'destination-in';
  fctx.drawImage(maskCanvas, 0, 0);
  fctx.globalCompositeOperation = 'source-over';

  const pad = Math.max(4, Math.round(Math.min(w, h) * 0.008));
  const sx = Math.max(0, Math.floor(tightBox.x * w) - pad);
  const sy = Math.max(0, Math.floor(tightBox.y * h) - pad);
  const sw = Math.max(16, Math.min(w - sx, Math.ceil(tightBox.w * w) + pad * 2));
  const sh = Math.max(16, Math.min(h - sy, Math.ceil(tightBox.h * h) + pad * 2));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const octx = out.getContext('2d');
  if (!octx) return imageDataUrl;
  octx.clearRect(0, 0, sw, sh);
  octx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
  return out.toDataURL('image/png');
}

export async function cropImageToBox(imageDataUrl: string, box: NormalizedBox): Promise<string> {
  return cropImageToSilhouette(imageDataUrl, box);
}

export async function isolateSegmentDataUrl(imageDataUrl: string, segment: StudioSegment): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  return extractAlignedSegmentLayerDataUrl(img, segment, 1280);
}

export function imageToPixelBuffer(img: HTMLImageElement, maxDim = 480): PixelBuffer {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return { data: imgData.data, width: w, height: h };
}

export function samplePixelColorHex(img: HTMLImageElement, nx: number, ny: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#111111';
  const sx = Math.max(0, Math.min(img.naturalWidth - 1, Math.floor(nx * img.naturalWidth)));
  const sy = Math.max(0, Math.min(img.naturalHeight - 1, Math.floor(ny * img.naturalHeight)));
  ctx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Surgical non-generative segment recolor clipped strictly to the smooth polygon silhouette.
 */
export async function applySegmentColorReplace(
  imageDataUrl: string,
  box: NormalizedBox,
  hexColor: string,
  blendMode: BlendMode = 'color',
  opacity = 0.78,
  featherPx = 8,
  polygon?: NormalizedPoint[]
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.drawImage(img, 0, 0);

  const poly = getEffectivePolygon(box, polygon);
  const overlay = document.createElement('canvas');
  overlay.width = canvas.width;
  overlay.height = canvas.height;
  const octx = overlay.getContext('2d');
  if (!octx) return imageDataUrl;

  octx.save();
  octx.filter = `blur(${Math.max(1.5, featherPx)}px)`;
  octx.fillStyle = hexColor;
  traceSmoothPolygonPath(octx, poly, canvas.width, canvas.height);
  octx.fill();
  octx.restore();

  ctx.save();
  ctx.globalCompositeOperation = blendModeToCanvasOp(blendMode);
  ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));
  ctx.drawImage(overlay, 0, 0);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

/**
 * Helper to synthesize a seamless multi-directional surrounding background patch
 * inside one polygon silhouette by sampling opaque pixels around the actual contour
 * boundary and running inverse-distance-weighted color interpolation + subtle grain.
 */
function paintInpaintFillOverPolygon(
  ctx: CanvasRenderingContext2D,
  sourceImg: HTMLImageElement,
  box: NormalizedBox,
  polygon: NormalizedPoint[] | undefined,
  featherPx = 6
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const poly = getEffectivePolygon(box, polygon);
  const bounds = computePolygonBounds(poly);

  const padPx = Math.max(12, Math.round(Math.max(bounds.w * cw, bounds.h * ch) * 0.14));
  const rx = Math.max(0, Math.floor(bounds.x * cw) - padPx);
  const ry = Math.max(0, Math.floor(bounds.y * ch) - padPx);
  const rw = Math.max(16, Math.min(cw - rx, Math.ceil(bounds.w * cw) + padPx * 2));
  const rh = Math.max(16, Math.min(ch - ry, Math.ceil(bounds.h * ch) + padPx * 2));

  // Build local binary mask (1 = inside polygon to fill, 0 = known surrounding pixels)
  const localW = Math.min(180, rw);
  const localH = Math.min(180, rh);
  const sx = localW / rw;
  const sy = localH / rh;

  const maskSmall = document.createElement('canvas');
  maskSmall.width = localW;
  maskSmall.height = localH;
  const msCtx = maskSmall.getContext('2d');
  if (!msCtx) return;

  const shiftedPoly = poly.map((p) => ({
    x: (p.x * cw - rx) * sx,
    y: (p.y * ch - ry) * sy,
  }));
  msCtx.fillStyle = '#ffffff';
  msCtx.beginPath();
  if (shiftedPoly.length >= 3) {
    const n = shiftedPoly.length;
    msCtx.moveTo((shiftedPoly[n - 1].x + shiftedPoly[0].x) / 2, (shiftedPoly[n - 1].y + shiftedPoly[0].y) / 2);
    for (let i = 0; i < n; i++) {
      const c = shiftedPoly[i];
      const next = shiftedPoly[(i + 1) % n];
      msCtx.quadraticCurveTo(c.x, c.y, (c.x + next.x) / 2, (c.y + next.y) / 2);
    }
    msCtx.closePath();
  }
  msCtx.fill();
  const maskData = msCtx.getImageData(0, 0, localW, localH).data;

  // Read local region pixels from source image
  const srcSmall = document.createElement('canvas');
  srcSmall.width = localW;
  srcSmall.height = localH;
  const ssCtx = srcSmall.getContext('2d');
  if (!ssCtx) return;
  ssCtx.drawImage(sourceImg, rx, ry, rw, rh, 0, 0, localW, localH);
  const srcImgData = ssCtx.getImageData(0, 0, localW, localH);
  const d = srcImgData.data;

  // Collect opaque boundary ring samples right outside the polygon edge
  const samples: Array<{ x: number; y: number; r: number; g: number; b: number; a: number }> = [];
  const stride = Math.max(1, Math.floor(Math.max(localW, localH) / 60));
  for (let y = 0; y < localH; y += stride) {
    for (let x = 0; x < localW; x += stride) {
      const idx = (y * localW + x) * 4;
      const isInside = maskData[idx + 3] > 60;
      if (isInside) continue;
      // Check if within a narrow outer ring near the mask boundary
      let nearEdge = false;
      for (let dy = -3; dy <= 3 && !nearEdge; dy += 2) {
        for (let dx = -3; dx <= 3 && !nearEdge; dx += 2) {
          const nx = x + dx * stride;
          const ny = y + dy * stride;
          if (nx < 0 || ny < 0 || nx >= localW || ny >= localH) continue;
          if (maskData[(ny * localW + nx) * 4 + 3] > 60) nearEdge = true;
        }
      }
      if (nearEdge && d[idx + 3] > 180) {
        samples.push({ x, y, r: d[idx], g: d[idx + 1], b: d[idx + 2], a: 255 });
      }
    }
  }

  // Fallback to all opaque pixels in the border if polygon sits near edge
  if (samples.length < 6) {
    for (let y = 0; y < localH; y += Math.max(2, stride * 2)) {
      for (let x = 0; x < localW; x += Math.max(2, stride * 2)) {
        const idx = (y * localW + x) * 4;
        if (maskData[idx + 3] <= 60 && d[idx + 3] > 180) {
          samples.push({ x, y, r: d[idx], g: d[idx + 1], b: d[idx + 2], a: 255 });
        }
      }
    }
  }
  if (samples.length === 0) return;

  // Estimate subtle local grain amplitude from boundary variation
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (const s of samples) {
    sumR += s.r;
    sumG += s.g;
    sumB += s.b;
  }
  const meanR = sumR / samples.length;
  const meanG = sumG / samples.length;
  const meanB = sumB / samples.length;
  let variance = 0;
  for (const s of samples) {
    variance += Math.abs(s.r - meanR) + Math.abs(s.g - meanG) + Math.abs(s.b - meanB);
  }
  const grainAmp = Math.min(4, (variance / (samples.length * 3)) * 0.14);

  // Fill every inside pixel using smooth inverse-distance weighting (power = 2.6)
  for (let y = 0; y < localH; y++) {
    for (let x = 0; x < localW; x++) {
      const idx = (y * localW + x) * 4;
      if (maskData[idx + 3] <= 10) continue;
      let wr = 0;
      let wg = 0;
      let wb = 0;
      let wSum = 0;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const dx = x - s.x;
        const dy = y - s.y;
        const dist2 = dx * dx + dy * dy + 2.5;
        const w = 1 / (dist2 * Math.sqrt(dist2));
        wr += s.r * w;
        wg += s.g * w;
        wb += s.b * w;
        wSum += w;
      }
      if (wSum > 0) {
        const noise = grainAmp > 0.2 ? (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 : 0;
        const nDelta = (noise - 0.5) * grainAmp * 2;
        d[idx] = Math.max(0, Math.min(255, Math.round(wr / wSum + nDelta)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round(wg / wSum + nDelta)));
        d[idx + 2] = Math.max(0, Math.min(255, Math.round(wb / wSum + nDelta)));
        d[idx + 3] = 255;
      }
    }
  }
  ssCtx.putImageData(srcImgData, 0, 0);

  // Clip strictly to the smooth feathered full-res polygon contour (zero rectangular spill!)
  const fullMask = document.createElement('canvas');
  fullMask.width = cw;
  fullMask.height = ch;
  const fmCtx = fullMask.getContext('2d');
  if (!fmCtx) return;
  fmCtx.fillStyle = '#000000';
  fmCtx.filter = `blur(${Math.max(1.5, Math.min(10, featherPx))}px)`;
  traceSmoothPolygonPath(fmCtx, poly, cw, ch);
  fmCtx.fill();
  fmCtx.filter = 'none';

  const patchFull = document.createElement('canvas');
  patchFull.width = cw;
  patchFull.height = ch;
  const pfCtx = patchFull.getContext('2d');
  if (!pfCtx) return;
  pfCtx.imageSmoothingEnabled = true;
  pfCtx.imageSmoothingQuality = 'high';
  pfCtx.drawImage(srcSmall, 0, 0, localW, localH, rx, ry, rw, rh);
  pfCtx.globalCompositeOperation = 'destination-in';
  pfCtx.drawImage(fullMask, 0, 0);
  pfCtx.globalCompositeOperation = 'source-over';

  ctx.drawImage(patchFull, 0, 0);
}

/**
 * Classical patch-border fill for surgical object/segment removal following the exact silhouette.
 */
export async function applyClassicalSegmentRemove(
  imageDataUrl: string,
  box: NormalizedBox,
  featherPx = 12,
  polygon?: NormalizedPoint[]
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.drawImage(img, 0, 0);
  paintInpaintFillOverPolygon(ctx, img, box, polygon, featherPx);
  return canvas.toDataURL('image/png');
}

/**
 * Auto-fills the background beneath multiple foreground segment polygons so hiding
 * or dragging auto-created layers reveals a cleanly filled base plate.
 */
export async function applyAutoFillBackground(
  imageDataUrl: string,
  segments: StudioSegment[],
  featherPx = 14
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.drawImage(img, 0, 0);
  const foreground = segments.filter((s) => !s.isGroup && s.category !== 'background');
  for (const seg of foreground) {
    paintInpaintFillOverPolygon(ctx, img, seg.bbox, seg.polygon, featherPx);
  }
  return canvas.toDataURL('image/png');
}

/**
 * Smart background removal preserving protected subject silhouette with soft feathered transparency.
 */
export async function applyBackgroundRemove(
  imageDataUrl: string,
  subjectBox?: NormalizedBox,
  featherPx = 4,
  subjectPolygon?: NormalizedPoint[]
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.drawImage(img, 0, 0);

  if (subjectBox || (subjectPolygon && subjectPolygon.length >= 3)) {
    const poly = subjectPolygon && subjectPolygon.length >= 3
      ? subjectPolygon
      : buildFallbackContour(subjectBox!, 18);
    const mask = document.createElement('canvas');
    mask.width = canvas.width;
    mask.height = canvas.height;
    const mctx = mask.getContext('2d');
    if (mctx) {
      mctx.filter = `blur(${featherPx}px)`;
      mctx.fillStyle = '#000000';
      traceSmoothPolygonPath(mctx, poly, canvas.width, canvas.height);
      mctx.fill();

      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(mask, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    return canvas.toDataURL('image/png');
  }

  // Fallback border-color matte when no subject segment is present
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const br = d[0];
  const bg = d[1];
  const bb = d[2];
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    if (dist < 48) {
      d[i + 3] = Math.round((dist / 48) * 120);
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function applyDirectionalRelight(
  imageDataUrl: string,
  direction: 'left' | 'right' | 'top' | 'rim' | 'soft-front',
  intensityPct = 32,
  color = '#fff4de'
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.drawImage(img, 0, 0);
  const alpha = Math.max(0.05, Math.min(0.85, intensityPct / 100));

  let grad: CanvasGradient;
  if (direction === 'left') {
    grad = ctx.createLinearGradient(0, 0, canvas.width * 0.78, 0);
  } else if (direction === 'right') {
    grad = ctx.createLinearGradient(canvas.width, 0, canvas.width * 0.22, 0);
  } else if (direction === 'top') {
    grad = ctx.createLinearGradient(0, 0, 0, canvas.height * 0.8);
  } else if (direction === 'rim') {
    grad = ctx.createRadialGradient(
      canvas.width * 0.5,
      canvas.height * 0.45,
      canvas.width * 0.1,
      canvas.width * 0.5,
      canvas.height * 0.45,
      canvas.width * 0.7
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, color);
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    return canvas.toDataURL('image/png');
  } else {
    grad = ctx.createRadialGradient(
      canvas.width * 0.5,
      canvas.height * 0.42,
      10,
      canvas.width * 0.5,
      canvas.height * 0.42,
      canvas.width * 0.65
    );
  }

  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

export async function applyUpscaleCanvas(imageDataUrl: string, factor: 2 | 4 = 2): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const maxAllowed = 2800;
  const targetW = Math.min(maxAllowed, img.naturalWidth * factor);
  const targetH = Math.min(maxAllowed, Math.round((targetW / img.naturalWidth) * img.naturalHeight));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.filter = 'contrast(1.04) saturate(1.02)';
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/png');
}

export interface SegmentCropContext {
  cropDataUrl: string;
  px: number;
  py: number;
  pw: number;
  ph: number;
  fullWidth: number;
  fullHeight: number;
  polygon: NormalizedPoint[];
}

/**
 * Crops strictly around a segment's polygon bounds (with small blending margin)
 * so generative editing operates exclusively on that object's exact dimensions.
 */
export async function cropSegmentRegionForEdit(
  imageDataUrl: string,
  segment: StudioSegment,
  marginFrac = 0.04
): Promise<SegmentCropContext> {
  const img = await loadImageElement(imageDataUrl);
  const fullWidth = img.naturalWidth;
  const fullHeight = img.naturalHeight;
  const polygon = getEffectivePolygon(segment.bbox, segment.polygon);
  const tight = computePolygonBounds(polygon);

  const px = Math.max(0, Math.floor((tight.x - marginFrac) * fullWidth));
  const py = Math.max(0, Math.floor((tight.y - marginFrac) * fullHeight));
  const right = Math.min(fullWidth, Math.ceil((tight.x + tight.w + marginFrac) * fullWidth));
  const bottom = Math.min(fullHeight, Math.ceil((tight.y + tight.h + marginFrac) * fullHeight));
  const pw = Math.max(32, right - px);
  const ph = Math.max(32, bottom - py);

  const cvs = document.createElement('canvas');
  cvs.width = pw;
  cvs.height = ph;
  const ctx = cvs.getContext('2d');
  if (!ctx) {
    return { cropDataUrl: imageDataUrl, px, py, pw, ph, fullWidth, fullHeight, polygon };
  }
  ctx.drawImage(img, px, py, pw, ph, 0, 0, pw, ph);
  return {
    cropDataUrl: cvs.toDataURL('image/png'),
    px,
    py,
    pw,
    ph,
    fullWidth,
    fullHeight,
    polygon,
  };
}

/**
 * Composites an edited segment crop back into the EXACT original image coordinates
 * through a smooth feathered polygon mask so every pixel outside the segment stays unchanged.
 */
export async function compositeEditedCropWithMask(
  baseImageUrl: string,
  editedCropUrl: string,
  ctxInfo: SegmentCropContext,
  featherPx = 4
): Promise<string> {
  const [baseImg, cropImg] = await Promise.all([
    loadImageElement(baseImageUrl),
    loadImageElement(editedCropUrl),
  ]);
  const fullW = baseImg.naturalWidth;
  const fullH = baseImg.naturalHeight;

  const patch = document.createElement('canvas');
  patch.width = fullW;
  patch.height = fullH;
  const pctx = patch.getContext('2d');
  if (!pctx) return baseImageUrl;
  pctx.drawImage(cropImg, ctxInfo.px, ctxInfo.py, ctxInfo.pw, ctxInfo.ph);

  const mask = document.createElement('canvas');
  mask.width = fullW;
  mask.height = fullH;
  const mctx = mask.getContext('2d');
  if (!mctx) return baseImageUrl;
  mctx.fillStyle = '#000000';
  if (featherPx > 0) mctx.filter = `blur(${featherPx}px)`;
  traceSmoothPolygonPath(mctx, ctxInfo.polygon, fullW, fullH);
  mctx.fill();
  mctx.filter = 'none';

  pctx.globalCompositeOperation = 'destination-in';
  pctx.drawImage(mask, 0, 0);
  pctx.globalCompositeOperation = 'source-over';

  const out = document.createElement('canvas');
  out.width = fullW;
  out.height = fullH;
  const octx = out.getContext('2d');
  if (!octx) return baseImageUrl;
  octx.drawImage(baseImg, 0, 0, fullW, fullH);
  octx.drawImage(patch, 0, 0);
  return out.toDataURL('image/png');
}

/**
 * Generates stacked transparent silhouette image layers for all detected non-group
 * segments, preserving thumbnails and strict project/image ownership IDs.
 */
export function buildAutoLayersFromSegments(
  img: HTMLImageElement,
  segments: StudioSegment[],
  ownership?: { ownerProjectId: string; imageVersionId: string },
  visibleByDefault = false
): StudioLayer[] {
  return segments
    .filter((s) => !s.isGroup && !s.removed)
    .map((seg) => {
      const aligned = extractAlignedSegmentLayerDataUrl(img, seg, 1024);
      const thumb = seg.thumbnailDataUrl || extractSegmentThumbnail(img, seg.bbox, 84, seg.polygon);
      return {
        id: `layer_seg_${seg.id}`,
        name: seg.name,
        type: 'image',
        visible: visibleByDefault,
        locked: seg.locked,
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        maskEnabled: true,
        maskInverted: false,
        maskLinked: true,
        maskFeather: 2,
        maskRegion: seg.bbox,
        maskPolygon: seg.polygon,
        segmentId: seg.id,
        thumbnailDataUrl: thumb,
        imageDataUrl: aligned,
        isAutoLayer: true,
        ownerProjectId: ownership?.ownerProjectId ?? seg.ownerProjectId,
        imageVersionId: ownership?.imageVersionId ?? seg.imageVersionId,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      };
    });
}

/**
 * Renders full flattened composite with layers, blend modes, masks, adjustments, grain, and vignette.
 */
export async function renderFlattenedExport(params: {
  baseImageUrl: string;
  layers: StudioLayer[];
  adjustments: AdjustmentParams;
  width: number;
  height: number;
  format: 'png' | 'jpeg' | 'webp';
  quality: number;
}): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = params.width;
  canvas.height = params.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.baseImageUrl;

  if (params.format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const baseLayer = params.layers[0];
  if (!baseLayer || baseLayer.visible) {
    ctx.save();
    ctx.filter = buildCssFilterString(params.adjustments);
    const baseImg = await loadImageElement(params.baseImageUrl);
    ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  for (const layer of params.layers.slice(1)) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (layer.opacity / 100) * (layer.fillOpacity / 100)));
    ctx.globalCompositeOperation = blendModeToCanvasOp(layer.blendMode);

    if (layer.type === 'solid' && layer.solidColor) {
      ctx.fillStyle = layer.solidColor;
      if (layer.maskEnabled && layer.maskPolygon && layer.maskPolygon.length >= 3) {
        traceSmoothPolygonPath(ctx, layer.maskPolygon, canvas.width, canvas.height);
        ctx.fill();
      } else if (layer.maskEnabled && layer.maskRegion) {
        const mr = layer.maskRegion;
        ctx.fillRect(mr.x * canvas.width, mr.y * canvas.height, mr.w * canvas.width, mr.h * canvas.height);
      } else {
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    } else if (layer.type === 'text' && layer.textContent) {
      const fontSize = (layer.textSize ?? 42) * (canvas.width / 1000);
      ctx.font = `600 ${Math.round(fontSize)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = layer.textColor ?? '#111111';
      ctx.fillText(layer.textContent, canvas.width * 0.08 + layer.transform.x, canvas.height * 0.16 + layer.transform.y);
    } else if (layer.type === 'shape') {
      ctx.fillStyle = layer.solidColor ?? '#111111';
      ctx.fillRect(canvas.width * 0.25 + layer.transform.x, canvas.height * 0.25 + layer.transform.y, canvas.width * 0.2, canvas.height * 0.2);
    } else if (layer.type === 'image' && layer.imageDataUrl) {
      const lImg = await loadImageElement(layer.imageDataUrl);
      ctx.translate(canvas.width / 2 + layer.transform.x, canvas.height / 2 + layer.transform.y);
      ctx.rotate((layer.transform.rotation * Math.PI) / 180);
      ctx.scale(
        layer.transform.scaleX * (layer.transform.flipX ? -1 : 1),
        layer.transform.scaleY * (layer.transform.flipY ? -1 : 1)
      );
      ctx.drawImage(lImg, -canvas.width / 2, -canvas.height / 2, canvas.width, canvas.height);
    }
    ctx.restore();
  }

  // Subtle radial vignette
  if (params.adjustments.vignette > 0) {
    const grad = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      Math.min(canvas.width, canvas.height) * 0.3,
      canvas.width / 2,
      canvas.height / 2,
      Math.max(canvas.width, canvas.height) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(params.adjustments.vignette / 140).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Analog film grain overlay
  if (params.adjustments.grain > 0) {
    const step = 4;
    const alpha = Math.min(0.28, params.adjustments.grain / 320);
    for (let y = 0; y < canvas.height; y += step) {
      for (let x = 0; x < canvas.width; x += step) {
        const v = Math.random() > 0.5 ? 255 : 0;
        ctx.fillStyle = `rgba(${v},${v},${v},${(Math.random() * alpha).toFixed(3)})`;
        ctx.fillRect(x, y, step, step);
      }
    }
  }

  const mime = params.format === 'jpeg' ? 'image/jpeg' : params.format === 'webp' ? 'image/webp' : 'image/png';
  return canvas.toDataURL(mime, params.quality);
}
