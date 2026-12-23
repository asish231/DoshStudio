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
 * Extracts a razor-sharp transparent cutout thumbnail directly from a binary
 * pixel alpha matte (`maskDataUrl`) aligned to the source image.
 */
export async function extractSegmentThumbnailFromMask(
  img: HTMLImageElement,
  maskDataUrl: string,
  box: NormalizedBox,
  size = 84
): Promise<string> {
  const maskImg = await loadImageElement(maskDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const scale = Math.min(1, 512 / Math.max(w, h));
  const swFull = Math.max(16, Math.round(w * scale));
  const shFull = Math.max(16, Math.round(h * scale));

  const masked = document.createElement('canvas');
  masked.width = swFull;
  masked.height = shFull;
  const mctx = masked.getContext('2d');
  if (!mctx) return '';
  mctx.drawImage(img, 0, 0, swFull, shFull);
  mctx.globalCompositeOperation = 'destination-in';
  mctx.drawImage(maskImg, 0, 0, swFull, shFull);
  mctx.globalCompositeOperation = 'source-over';

  const pad = 0.01;
  const sx = Math.max(0, Math.floor((box.x - pad) * swFull));
  const sy = Math.max(0, Math.floor((box.y - pad) * shFull));
  const sw = Math.max(4, Math.min(swFull - sx, Math.ceil((box.w + pad * 2) * swFull)));
  const sh = Math.max(4, Math.min(shFull - sy, Math.ceil((box.h + pad * 2) * shFull)));

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  if (!octx) return '';
  octx.clearRect(0, 0, size, size);
  const inset = 4;
  const avail = size - inset * 2;
  const fit = Math.min(avail / sw, avail / sh);
  const dw = sw * fit;
  const dh = sh * fit;
  octx.drawImage(masked, sx, sy, sw, sh, (size - dw) / 2, (size - dh) / 2, dw, dh);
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
  maskDataUrl?: string;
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
    return {
      cropDataUrl: imageDataUrl,
      px,
      py,
      pw,
      ph,
      fullWidth,
      fullHeight,
      polygon,
      maskDataUrl: segment.maskDataUrl,
    };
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
    maskDataUrl: segment.maskDataUrl,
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
  if (ctxInfo.maskDataUrl) {
    const matteImg = await loadImageElement(ctxInfo.maskDataUrl);
    if (featherPx > 0) mctx.filter = `blur(${Math.min(2, featherPx * 0.5)}px)`;
    mctx.drawImage(matteImg, 0, 0, fullW, fullH);
    mctx.filter = 'none';
  } else {
    if (featherPx > 0) mctx.filter = `blur(${featherPx}px)`;
    traceSmoothPolygonPath(mctx, ctxInfo.polygon, fullW, fullH);
    mctx.fill();
    mctx.filter = 'none';
  }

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
 * Despilled chroma-key alpha matte extraction for pure solid green (`#00FF00`) or
 * magenta (`#FF00FF`) isolated object renders. Handles internal holes (like watch
 * buckle openings) cleanly and suppresses screen-color spill along anti-aliased edges.
 */
export function applyChromaKeyToBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  keyColor: 'green' | 'magenta' = 'green'
): Uint8ClampedArray {
  // Sample average key color from the 4 corner patches (adapt to slight model tint shifts)
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let cnt = 0;
  const patch = Math.max(2, Math.min(12, Math.floor(Math.min(width, height) * 0.04)));
  const corners: Array<[number, number]> = [
    [0, 0],
    [width - patch, 0],
    [0, height - patch],
    [width - patch, height - patch],
  ];
  for (const [cx, cy] of corners) {
    for (let y = cy; y < Math.min(height, cy + patch); y += 2) {
      for (let x = cx; x < Math.min(width, cx + patch); x += 2) {
        const i = (y * width + x) * 4;
        sumR += data[i];
        sumG += data[i + 1];
        sumB += data[i + 2];
        cnt += 1;
      }
    }
  }
  const refR = cnt > 0 ? sumR / cnt : keyColor === 'green' ? 0 : 255;
  const refG = cnt > 0 ? sumG / cnt : keyColor === 'green' ? 255 : 0;
  const refB = cnt > 0 ? sumB / cnt : keyColor === 'green' ? 0 : 255;

  const out = new Uint8ClampedArray(data);
  const total = width * height;

  // Pass 1: Key out pure screen pixels and feather anti-aliased edge alpha.
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];

    const dist = Math.hypot(r - refR, g - refG, b - refB);
    const dominance =
      keyColor === 'green'
        ? g - Math.max(r, b)
        : Math.min(r, b) - g;

    if (dominance > 46 && dist < 175) {
      // Pure screen background -> fully transparent
      out[i + 3] = 0;
    } else if (dominance > 14 && dist < 245) {
      // Anti-aliased edge (including bright beige/stone blended with screen) -> soft alpha ramp + despill
      const tDom = Math.max(0, Math.min(1, (dominance - 14) / 32));
      const tDist = Math.max(0, Math.min(1, 1 - Math.max(0, dist - 105) / 140));
      const keyAlpha = 1 - tDom * tDist;
      out[i + 3] = Math.round(out[i + 3] * Math.max(0, Math.min(1, keyAlpha)));
      if (keyColor === 'green') {
        out[i + 1] = Math.min(g, Math.max(r, b) + 2);
      } else {
        const cap = g + 2;
        out[i] = Math.min(r, cap);
        out[i + 2] = Math.min(b, cap);
      }
    }
  }

  // Pass 2: 2px boundary despill so bright stone/metal edges next to transparency keep zero color halo.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (out[i + 3] === 0) continue;
      let nearTransparent = false;
      const y0 = Math.max(0, y - 2);
      const y1 = Math.min(height - 1, y + 2);
      const x0 = Math.max(0, x - 2);
      const x1 = Math.min(width - 1, x + 2);
      for (let ny = y0; ny <= y1 && !nearTransparent; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (out[(ny * width + nx) * 4 + 3] < 40) {
            nearTransparent = true;
            break;
          }
        }
      }
      if (!nearTransparent) continue;
      const r = out[i];
      const g = out[i + 1];
      const b = out[i + 2];
      const dominance =
        keyColor === 'green'
          ? g - Math.max(r, b)
          : Math.min(r, b) - g;
      if (dominance > 6) {
        if (keyColor === 'green') {
          out[i + 1] = Math.min(g, Math.max(r, b));
          out[i + 3] = Math.round(out[i + 3] * Math.max(0.35, 1 - dominance / 70));
        } else {
          out[i] = Math.min(r, g);
          out[i + 2] = Math.min(b, g);
          out[i + 3] = Math.round(out[i + 3] * Math.max(0.35, 1 - dominance / 70));
        }
      }
    }
  }
  return out;
}

export async function extractTransparentMatteFromChroma(
  imageDataUrl: string,
  keyColor: 'green' | 'magenta' = 'green'
): Promise<{ cutoutDataUrl: string; thumbnailDataUrl: string }> {
  const img = await loadImageElement(imageDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { cutoutDataUrl: imageDataUrl, thumbnailDataUrl: imageDataUrl };

  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, w, h);
  const keyed = applyChromaKeyToBuffer(imgData.data, w, h, keyColor);
  imgData.data.set(keyed);
  ctx.putImageData(imgData, 0, 0);

  const cutoutDataUrl = canvas.toDataURL('image/png');

  // Tightly fit thumbnail around opaque pixels
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  const stride = Math.max(1, Math.floor(Math.max(w, h) / 256));
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      if (keyed[(y * w + x) * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const thumbSize = 96;
  const thumb = document.createElement('canvas');
  thumb.width = thumbSize;
  thumb.height = thumbSize;
  const tctx = thumb.getContext('2d');
  if (!tctx) return { cutoutDataUrl, thumbnailDataUrl: cutoutDataUrl };
  tctx.clearRect(0, 0, thumbSize, thumbSize);
  if (maxX > minX && maxY > minY) {
    const sw = maxX - minX;
    const sh = maxY - minY;
    const scale = Math.min((thumbSize - 8) / sw, (thumbSize - 8) / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    tctx.drawImage(canvas, minX, minY, sw, sh, (thumbSize - dw) / 2, (thumbSize - dh) / 2, dw, dh);
  } else {
    tctx.drawImage(canvas, 0, 0, thumbSize, thumbSize);
  }
  return { cutoutDataUrl, thumbnailDataUrl: thumb.toDataURL('image/png') };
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
      const aligned = extractAlignedSegmentLayerDataUrl(img, seg, 640);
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
      const fontWeight = layer.textBold === false ? '400' : '700';
      const fontStyle = layer.textItalic ? 'italic ' : '';
      const fontFamily =
        layer.textFont === 'serif'
          ? 'Georgia, "Times New Roman", serif'
          : layer.textFont === 'mono'
          ? '"SF Mono", ui-monospace, monospace'
          : layer.textFont === 'display'
          ? '"Arial Black", "Plus Jakarta Sans", sans-serif'
          : '"Plus Jakarta Sans", system-ui, sans-serif';
      ctx.font = `${fontStyle}${fontWeight} ${Math.round(fontSize)}px ${fontFamily}`;
      ctx.fillStyle = layer.textColor ?? '#111111';
      ctx.textAlign = layer.textAlign ?? 'left';
      if (layer.textShadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.2));
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(2, Math.round(fontSize * 0.08));
      }
      const px = (layer.textPos?.x ?? 0.08) * canvas.width + layer.transform.x;
      const py = (layer.textPos?.y ?? 0.16) * canvas.height + layer.transform.y;
      ctx.fillText(layer.textContent, px, py);
    } else if (layer.type === 'shape') {
      ctx.fillStyle = layer.solidColor ?? '#111111';
      if (layer.styles?.dropShadow?.enabled) {
        const ds = layer.styles.dropShadow;
        ctx.shadowColor = hexToRgba(ds.color, ds.opacity / 100);
        ctx.shadowBlur = ds.blur;
        ctx.shadowOffsetX = ds.offsetX;
        ctx.shadowOffsetY = ds.offsetY;
      }
      const sb = layer.shapeBox ?? { x: 0.25, y: 0.25, w: 0.2, h: 0.2 };
      const sx = sb.x * canvas.width + layer.transform.x;
      const sy = sb.y * canvas.height + layer.transform.y;
      const sw = sb.w * canvas.width;
      const sh = sb.h * canvas.height;
      if (layer.shapeKind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(sx + sw / 2, sy + sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = Math.min(layer.shapeRadius ?? 10, sw / 2, sh / 2);
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, r);
        ctx.fill();
      }
    } else if (layer.type === 'image' && layer.imageDataUrl) {
      const lImg = await loadImageElement(layer.imageDataUrl);
      const filterParts: string[] = [];
      const ladj = layer.adjustment;
      if (ladj) {
        const b = Math.max(0.1, 1 + (ladj.brightness ?? 0) / 100);
        const c = Math.max(0.1, 1 + (ladj.contrast ?? 0) / 100);
        const s = Math.max(0, 1 + (ladj.saturation ?? 0) / 100);
        filterParts.push(`brightness(${b.toFixed(3)})`, `contrast(${c.toFixed(3)})`, `saturate(${s.toFixed(3)})`);
        if ((ladj.blur ?? 0) > 0) filterParts.push(`blur(${(ladj.blur ?? 0).toFixed(1)}px)`);
        if (ladj.grayscale) filterParts.push('grayscale(1)');
      }
      if (layer.styles?.dropShadow?.enabled) {
        const ds = layer.styles.dropShadow;
        filterParts.push(
          `drop-shadow(${ds.offsetX}px ${ds.offsetY}px ${ds.blur}px ${hexToRgba(ds.color, ds.opacity / 100)})`
        );
      }
      if (filterParts.length > 0) ctx.filter = filterParts.join(' ');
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

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export function buildLayerFilterCss(layer: StudioLayer): string {
  const parts: string[] = [];
  const ladj = layer.adjustment;
  if (ladj) {
    if ((ladj.brightness ?? 0) !== 0) parts.push(`brightness(${Math.max(0.1, 1 + (ladj.brightness ?? 0) / 100).toFixed(3)})`);
    if ((ladj.contrast ?? 0) !== 0) parts.push(`contrast(${Math.max(0.1, 1 + (ladj.contrast ?? 0) / 100).toFixed(3)})`);
    if ((ladj.saturation ?? 0) !== 0) parts.push(`saturate(${Math.max(0, 1 + (ladj.saturation ?? 0) / 100).toFixed(3)})`);
    if ((ladj.blur ?? 0) > 0) parts.push(`blur(${(ladj.blur ?? 0).toFixed(1)}px)`);
    if (ladj.grayscale) parts.push('grayscale(1)');
  }
  if (layer.styles?.dropShadow?.enabled) {
    const ds = layer.styles.dropShadow;
    parts.push(`drop-shadow(${ds.offsetX}px ${ds.offsetY}px ${ds.blur}px ${hexToRgba(ds.color, ds.opacity / 100)})`);
  }
  return parts.join(' ');
}

/**
 * Extracts a compact masked PNG patch strictly covering a segment's polygon bounds
 * for per-segment Git-like edit history.
 */
export async function extractSegmentPatch(
  imageDataUrl: string,
  segment: StudioSegment,
  maxDim = 480
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const fullW = img.naturalWidth;
  const fullH = img.naturalHeight;
  const poly = getEffectivePolygon(segment.bbox, segment.polygon);
  const tight = computePolygonBounds(poly);
  const pad = 0.03;
  const px = Math.max(0, Math.floor((tight.x - pad) * fullW));
  const py = Math.max(0, Math.floor((tight.y - pad) * fullH));
  const pw = Math.max(16, Math.min(fullW - px, Math.ceil((tight.w + pad * 2) * fullW)));
  const ph = Math.max(16, Math.min(fullH - py, Math.ceil((tight.h + pad * 2) * fullH)));

  const scale = Math.min(1, maxDim / Math.max(pw, ph));
  const cw = Math.max(16, Math.round(pw * scale));
  const ch = Math.max(16, Math.round(ph * scale));
  const cvs = document.createElement('canvas');
  cvs.width = cw;
  cvs.height = ch;
  const ctx = cvs.getContext('2d');
  if (!ctx) return '';

  // Draw tightly cropped image pixels (clipped strictly via polygon on restore)
  ctx.drawImage(img, px, py, pw, ph, 0, 0, cw, ch);
  return cvs.toDataURL('image/png');
}

/**
 * Restores a single segment's saved patch strictly through its feathered polygon mask,
 * leaving every edit made to other segments 100% untouched.
 */
export async function restoreSegmentPatch(
  baseImageUrl: string,
  segment: StudioSegment,
  patchDataUrl: string,
  featherPx = 3
): Promise<string> {
  const [baseImg, patchImg] = await Promise.all([
    loadImageElement(baseImageUrl),
    loadImageElement(patchDataUrl),
  ]);
  const fullW = baseImg.naturalWidth;
  const fullH = baseImg.naturalHeight;
  const poly = getEffectivePolygon(segment.bbox, segment.polygon);
  const tight = computePolygonBounds(poly);
  const pad = 0.03;
  const px = Math.max(0, Math.floor((tight.x - pad) * fullW));
  const py = Math.max(0, Math.floor((tight.y - pad) * fullH));
  const pw = Math.max(16, Math.min(fullW - px, Math.ceil((tight.w + pad * 2) * fullW)));
  const ph = Math.max(16, Math.min(fullH - py, Math.ceil((tight.h + pad * 2) * fullH)));

  const patch = document.createElement('canvas');
  patch.width = fullW;
  patch.height = fullH;
  const pctx = patch.getContext('2d');
  if (!pctx) return baseImageUrl;
  pctx.drawImage(patchImg, px, py, pw, ph);

  const mask = document.createElement('canvas');
  mask.width = fullW;
  mask.height = fullH;
  const mctx = mask.getContext('2d');
  if (!mctx) return baseImageUrl;
  mctx.fillStyle = '#000000';
  if (featherPx > 0) mctx.filter = `blur(${featherPx}px)`;
  traceSmoothPolygonPath(mctx, poly, fullW, fullH);
  mctx.fill();
  mctx.filter = 'none';

  pctx.globalCompositeOperation = 'destination-in';
  pctx.drawImage(mask, 0, 0);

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
 * Crops the image strictly to a normalized box {x,y,w,h}.
 */
export async function applyCanvasCrop(
  imageDataUrl: string,
  box: NormalizedBox
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageElement(imageDataUrl);
  const fullW = img.naturalWidth;
  const fullH = img.naturalHeight;
  const sx = Math.max(0, Math.round(box.x * fullW));
  const sy = Math.max(0, Math.round(box.y * fullH));
  const sw = Math.max(32, Math.min(fullW - sx, Math.round(box.w * fullW)));
  const sh = Math.max(32, Math.min(fullH - sy, Math.round(box.h * fullH)));
  const cvs = document.createElement('canvas');
  cvs.width = sw;
  cvs.height = sh;
  const ctx = cvs.getContext('2d');
  if (!ctx) return { dataUrl: imageDataUrl, width: fullW, height: fullH };
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return { dataUrl: cvs.toDataURL('image/png'), width: sw, height: sh };
}

/**
 * Real manual pixel-level stroke tools operating directly on the canvas image:
 * - eraser: removes pixels cleanly revealing transparency (destination-out on actual image)
 * - clone: stamps pixels copied from cloneOrigin (with matching delta offset)
 * - heal: neighbor-ring color blend erasing spots/dust seamlessly
 * - dodge / burn: real luminance lightening or darkening
 */
export async function applyManualRetouchStroke(params: {
  imageDataUrl: string;
  tool: 'eraser' | 'clone' | 'heal' | 'dodge' | 'burn';
  points: NormalizedPoint[];
  brushSizePx: number;
  strength?: number;
  cloneOrigin?: NormalizedPoint;
}): Promise<string> {
  const { imageDataUrl, tool, points, brushSizePx, strength = 0.5, cloneOrigin } = params;
  if (points.length === 0) return imageDataUrl;
  const img = await loadImageElement(imageDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return imageDataUrl;
  ctx.drawImage(img, 0, 0);

  const srcCvs = document.createElement('canvas');
  srcCvs.width = w;
  srcCvs.height = h;
  const sctx = srcCvs.getContext('2d');
  sctx?.drawImage(img, 0, 0);

  const radius = Math.max(4, Math.round((brushSizePx / 1024) * Math.max(w, h) * 1.4));

  if (tool === 'eraser') {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = radius * 2;
    ctx.beginPath();
    ctx.moveTo(points[0].x * w, points[0].y * h);
    for (const pt of points.slice(1)) ctx.lineTo(pt.x * w, pt.y * h);
    if (points.length === 1) ctx.lineTo(points[0].x * w + 0.5, points[0].y * h + 0.5);
    ctx.stroke();
    ctx.restore();
    return cvs.toDataURL('image/png');
  }

  if (tool === 'clone' && cloneOrigin && sctx) {
    const startDst = points[0];
    for (const pt of points) {
      const dx = pt.x - startDst.x;
      const dy = pt.y - startDst.y;
      const sx = Math.max(0, Math.min(w - 1, (cloneOrigin.x + dx) * w));
      const sy = Math.max(0, Math.min(h - 1, (cloneOrigin.y + dy) * h));
      const tx = pt.x * w;
      const ty = pt.y * h;
      ctx.save();
      ctx.beginPath();
      ctx.arc(tx, ty, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = Math.max(0.25, Math.min(1, strength));
      ctx.drawImage(srcCvs, sx - radius, sy - radius, radius * 2, radius * 2, tx - radius, ty - radius, radius * 2, radius * 2);
      ctx.restore();
    }
    return cvs.toDataURL('image/png');
  }

  if (tool === 'heal' && sctx) {
    const srcData = sctx.getImageData(0, 0, w, h).data;
    for (const pt of points) {
      const cx = Math.round(pt.x * w);
      const cy = Math.round(pt.y * h);
      // Sample 12 points along outer ring (1.6x radius) for surrounding skin/surface average
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let cnt = 0;
      const ring = Math.round(radius * 1.65);
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const rx = Math.max(0, Math.min(w - 1, Math.round(cx + Math.cos(ang) * ring)));
        const ry = Math.max(0, Math.min(h - 1, Math.round(cy + Math.sin(ang) * ring)));
        const idx = (ry * w + rx) * 4;
        sumR += srcData[idx];
        sumG += srcData[idx + 1];
        sumB += srcData[idx + 2];
        cnt += 1;
      }
      if (cnt === 0) continue;
      const r = Math.round(sumR / cnt);
      const g = Math.round(sumG / cnt);
      const b = Math.round(sumB / cnt);
      const grad = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius);
      grad.addColorStop(0, `rgba(${r},${g},${b},${Math.min(0.85, strength).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    return cvs.toDataURL('image/png');
  }

  // Dodge (lighten) or Burn (darken) real radial exposure blend
  const isBurn = tool === 'burn';
  ctx.save();
  ctx.globalCompositeOperation = isBurn ? 'multiply' : 'screen';
  const alpha = Math.max(0.06, Math.min(0.45, strength * 0.35));
  for (const pt of points) {
    const cx = pt.x * w;
    const cy = pt.y * h;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    if (isBurn) {
      grad.addColorStop(0, `rgba(95,95,95,${alpha.toFixed(2)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
    } else {
      grad.addColorStop(0, `rgba(215,215,215,${alpha.toFixed(2)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return cvs.toDataURL('image/png');
}

/**
 * Flood-fills connected similar pixels starting at normalized point (Bucket Fill).
 */
export async function applyBucketFill(params: {
  imageDataUrl: string;
  point: NormalizedPoint;
  fillHex: string;
  tolerance?: number;
  selectionBox?: NormalizedBox;
}): Promise<string> {
  const { imageDataUrl, point, fillHex, tolerance = 32, selectionBox } = params;
  const img = await loadImageElement(imageDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return imageDataUrl;
  ctx.drawImage(img, 0, 0);

  if (selectionBox && selectionBox.w >= 0.01 && selectionBox.h >= 0.01) {
    ctx.save();
    ctx.fillStyle = hexToRgba(fillHex, 0.85);
    ctx.fillRect(
      selectionBox.x * w,
      selectionBox.y * h,
      selectionBox.w * w,
      selectionBox.h * h
    );
    ctx.restore();
    return cvs.toDataURL('image/png');
  }

  const clean = fillHex.replace('#', '');
  const fr = parseInt(clean.slice(0, 2), 16) || 0;
  const fg = parseInt(clean.slice(2, 4), 16) || 0;
  const fb = parseInt(clean.slice(4, 6), 16) || 0;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const sx = Math.max(0, Math.min(w - 1, Math.floor(point.x * w)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(point.y * h)));
  const startIdx = (sy * w + sx) * 4;
  const tr = data[startIdx];
  const tg = data[startIdx + 1];
  const tb = data[startIdx + 2];
  const visited = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  const tolSq = tolerance * tolerance * 3;
  let filled = 0;

  while (stack.length > 0 && filled < w * h) {
    const p = stack.pop()!;
    if (visited[p]) continue;
    visited[p] = 1;
    const i = p * 4;
    const dr = data[i] - tr;
    const dg = data[i + 1] - tg;
    const db = data[i + 2] - tb;
    if (dr * dr + dg * dg + db * db > tolSq) continue;
    data[i] = fr;
    data[i + 1] = fg;
    data[i + 2] = fb;
    data[i + 3] = 255;
    filled += 1;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x + 1 < w) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y + 1 < h) stack.push(p + w);
  }
  ctx.putImageData(imgData, 0, 0);
  return cvs.toDataURL('image/png');
}

/**
 * Magic Wand: computes a real color-similarity connected region polygon & bounding box
 * around the clicked point so the user can edit, recolor, fill, or remove that region.
 */
export async function computeMagicWandPolygon(params: {
  imageDataUrl: string;
  point: NormalizedPoint;
  tolerance?: number;
}): Promise<{ bbox: NormalizedBox; polygon: NormalizedPoint[] } | null> {
  const { imageDataUrl, point, tolerance = 28 } = params;
  const img = await loadImageElement(imageDataUrl);
  const scale = Math.min(1, 200 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(24, Math.round(img.naturalWidth * scale));
  const h = Math.max(24, Math.round(img.naturalHeight * scale));
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const sx = Math.max(0, Math.min(w - 1, Math.floor(point.x * w)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(point.y * h)));
  const si = (sy * w + sx) * 4;
  const tr = data[si];
  const tg = data[si + 1];
  const tb = data[si + 2];

  const visited = new Uint8Array(w * h);
  const mask = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  const tolSq = tolerance * tolerance * 3;
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let count = 0;

  while (stack.length > 0) {
    const p = stack.pop()!;
    if (visited[p]) continue;
    visited[p] = 1;
    const i = p * 4;
    const dr = data[i] - tr;
    const dg = data[i + 1] - tg;
    const db = data[i + 2] - tb;
    if (dr * dr + dg * dg + db * db > tolSq) continue;
    mask[p] = 1;
    count += 1;
    const x = p % w;
    const y = (p - x) / w;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (x > 0) stack.push(p - 1);
    if (x + 1 < w) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y + 1 < h) stack.push(p + w);
  }
  if (count < 8) return null;

  // Build radial 16-point silhouette hull around the centroid of matched pixels
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const bins = 16;
  const maxR = new Float32Array(bins);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!mask[y * w + x]) continue;
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      let ang = Math.atan2(dy, dx);
      if (ang < 0) ang += Math.PI * 2;
      const bin = Math.min(bins - 1, Math.floor((ang / (Math.PI * 2)) * bins));
      if (r > maxR[bin]) maxR[bin] = r;
    }
  }
  const polygon: NormalizedPoint[] = [];
  for (let b = 0; b < bins; b++) {
    const r = maxR[b] > 0 ? maxR[b] : Math.max(2, Math.min(maxX - minX, maxY - minY) * 0.25);
    const ang = ((b + 0.5) / bins) * Math.PI * 2;
    polygon.push({
      x: Math.max(0, Math.min(1, (cx + Math.cos(ang) * r) / w)),
      y: Math.max(0, Math.min(1, (cy + Math.sin(ang) * r) / h)),
    });
  }
  return {
    bbox: {
      x: minX / w,
      y: minY / h,
      w: Math.max(0.02, (maxX - minX) / w),
      h: Math.max(0.02, (maxY - minY) / h),
    },
    polygon,
  };
}
