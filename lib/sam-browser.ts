/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Real In-Browser Neural Segmentation using Meta's SlimSAM (`Xenova/slimsam-77-uniform`,
 * ~38 MB quantized ONNX via `@huggingface/transformers`).
 * - Runs locally on WebGPU when available, falling back automatically to WASM.
 * - Downloads model weights ONCE into browser Cache API; zero API key needed.
 * - Never fabricates masks: if the neural engine cannot load, returns null/throws so callers
 *   can fall back cleanly and log honestly.
 */
import { buildBinaryMaskDataUrl, traceSharpMaskContour } from './pixel-matte';
import type { NormalizedBox, NormalizedPoint, StudioSegment } from './types';

export type SamProgressCallback = (info: { status: string; progress?: number }) => void;

interface LoadedSamBundle {
  model: any;
  processor: any;
  RawImage: any;
  device: 'webgpu' | 'wasm';
}

interface CachedEmbedding {
  imageKey: string;
  processedImage: any;
  embeddings: any;
  width: number;
  height: number;
}

const MODEL_ID = 'Xenova/slimsam-77-uniform';
let samPromise: Promise<LoadedSamBundle> | null = null;
let lastEmbedding: CachedEmbedding | null = null;

export function isBrowserSamLoaded(): boolean {
  return Boolean(samPromise && lastEmbedding);
}

export async function loadBrowserSam(onProgress?: SamProgressCallback): Promise<LoadedSamBundle> {
  if (typeof window === 'undefined') {
    throw new Error('SlimSAM runs only in the browser.');
  }
  if (samPromise) return samPromise;

  samPromise = (async () => {
    onProgress?.({ status: 'Loading SlimSAM runtime...' });
    const transformers = await import('@huggingface/transformers');
    const { SamModel, AutoProcessor, RawImage, env } = transformers;

    // Browser-only caching; never touch local filesystem
    if (env) {
      env.allowLocalModels = false;
      env.useBrowserCache = true;
    }

    // Probe for a real WebGPU adapter BEFORE loading weights:
    // Transformers.js v4 chains createInferenceSession calls onto a module-level webInitChain
    // promise that stays rejected if WebGPU fails first, breaking any subsequent WASM fallback!
    let webGpuAdapter: { features?: { has?: (f: string) => boolean } } | null = null;
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<{ features?: { has?: (f: string) => boolean } } | null> } }).gpu;
        if (gpu?.requestAdapter) {
          webGpuAdapter = await gpu.requestAdapter();
        }
      } catch {
        webGpuAdapter = null;
      }
    }

    const loadOnDevice = async (device: 'webgpu' | 'wasm'): Promise<LoadedSamBundle> => {
      const useFp16 = device === 'webgpu' && Boolean(webGpuAdapter?.features?.has?.('shader-f16'));
      const dtype = device === 'webgpu' ? (useFp16 ? 'fp16' : 'fp32') : 'q8';
      onProgress?.({ status: `Loading SlimSAM (${device.toUpperCase()} ${dtype})...`, progress: 0 });
      const processor = await AutoProcessor.from_pretrained(MODEL_ID);
      const model = await SamModel.from_pretrained(MODEL_ID, {
        device,
        dtype,
        progress_callback: (evt: { status?: string; progress?: number; file?: string }) => {
          if (typeof evt.progress === 'number') {
            onProgress?.({
              status: `Downloading SlimSAM ${evt.file ? `(${evt.file.split('/').pop()})` : ''}...`,
              progress: Math.round(evt.progress),
            });
          } else if (evt.status) {
            onProgress?.({ status: `SlimSAM: ${evt.status}` });
          }
        },
      });
      return { model, processor, RawImage, device };
    };

    return loadOnDevice(webGpuAdapter ? 'webgpu' : 'wasm');
  })().catch((err) => {
    samPromise = null;
    throw err;
  });

  return samPromise;
}

async function ensureEmbedding(
  bundle: LoadedSamBundle,
  imageDataUrl: string,
  onProgress?: SamProgressCallback
): Promise<CachedEmbedding> {
  const key = `${imageDataUrl.length}:${imageDataUrl.slice(0, 64)}:${imageDataUrl.slice(-32)}`;
  if (lastEmbedding && lastEmbedding.imageKey === key) return lastEmbedding;

  onProgress?.({ status: `Encoding image with SlimSAM (${bundle.device.toUpperCase()})...` });
  const rawImage = await bundle.RawImage.fromURL(imageDataUrl);
  const processedImage = await bundle.processor(rawImage);
  const embeddings = await bundle.model.get_image_embeddings(processedImage);

  lastEmbedding = {
    imageKey: key,
    processedImage,
    embeddings,
    width: rawImage.width,
    height: rawImage.height,
  };
  return lastEmbedding;
}

/**
 * Computes a pixel-accurate neural mask contour from a single click point (normalized 0..1)
 * and optional bounding box / negative exclusion points via SlimSAM.
 */
export async function segmentWithBrowserSamPrompt(params: {
  imageDataUrl: string;
  positivePoints: NormalizedPoint[];
  negativePoints?: NormalizedPoint[];
  box?: NormalizedBox;
  onProgress?: SamProgressCallback;
}): Promise<{
  polygon: NormalizedPoint[];
  maskDataUrl?: string;
  bbox: NormalizedBox;
  score: number;
  boxIoU: number;
  areaRatio: number;
  device: 'webgpu' | 'wasm';
} | null> {
  const bundle = await loadBrowserSam(params.onProgress);
  const emb = await ensureEmbedding(bundle, params.imageDataUrl, params.onProgress);

  const rawPts = [
    ...params.positivePoints.map((p) => [p.x * emb.width, p.y * emb.height]),
    ...(params.negativePoints ?? []).map((p) => [p.x * emb.width, p.y * emb.height]),
  ];
  const rawLabels = [
    ...params.positivePoints.map(() => 1),
    ...(params.negativePoints ?? []).map(() => 0),
  ];
  // SlimSAM ONNX prompt_encoder_mask_decoder accepts point labels 2 (box top-left) and 3 (box bottom-right)
  // rather than a separate input_boxes tensor in many exports; encode optional box as corner points for broad compatibility.
  if (params.box) {
    rawPts.push(
      [params.box.x * emb.width, params.box.y * emb.height],
      [(params.box.x + params.box.w) * emb.width, (params.box.y + params.box.h) * emb.height]
    );
    rawLabels.push(2, 3);
  }
  if (rawPts.length === 0) return null;

  const imgProc = bundle.processor.image_processor ?? bundle.processor;
  const origSizes = emb.processedImage.original_sizes;
  const reshapedSizes = emb.processedImage.reshaped_input_sizes;

  const inputPoints = imgProc.reshape_input_points([rawPts], origSizes, reshapedSizes);
  const inputLabels = imgProc.add_input_labels([rawLabels], inputPoints);

  const outputs = await bundle.model({
    ...emb.embeddings,
    input_points: inputPoints,
    input_labels: inputLabels,
  });

  const masks = await bundle.processor.post_process_masks(
    outputs.pred_masks,
    origSizes,
    reshapedSizes
  );

  const maskTensor = masks[0];
  const dims: number[] = maskTensor.dims; // [batch, numMasks, H, W] or [numMasks, H, W]
  const numMasks = dims.length === 4 ? dims[1] : dims[0];
  const mh = dims[dims.length - 2];
  const mw = dims[dims.length - 1];
  const rawData = maskTensor.data as Uint8Array | Float32Array | Int32Array | boolean[];
  const planeSize = mw * mh;

  // Pick among SAM's 3 candidate granularities (sub-part / part / whole object).
  // When a target box is supplied, blend predicted SAM IoU with box IoU so part masks
  // (e.g. hair only) are preferred over whole-head masks.
  const iouData = outputs.iou_scores?.data as Float32Array | undefined;
  let bestIdx = 0;
  let bestScore = -1;
  let bestBoxIoU = 1;
  let bestAreaRatio = 1;
  let bestRank = -1;
  const candidateCount = Math.min(3, numMasks);
  for (let i = 0; i < candidateCount; i++) {
    const samIou = iouData && i < iouData.length ? iouData[i] : 0.8;
    let rank = samIou;
    let boxIou = 1;
    let areaRatio = 1;
    if (params.box) {
      const off = i * planeSize;
      let fg = 0;
      let inter = 0;
      const bx1 = params.box.x;
      const by1 = params.box.y;
      const bx2 = bx1 + params.box.w;
      const by2 = by1 + params.box.h;
      const stepY = Math.max(1, Math.floor(mh / 48));
      const stepX = Math.max(1, Math.floor(mw / 48));
      const cellArea = stepX * stepY;
      for (let y = 0; y < mh; y += stepY) {
        const ny = (y + 0.5) / mh;
        const inY = ny >= by1 && ny <= by2;
        for (let x = 0; x < mw; x += stepX) {
          const val = rawData[off + y * mw + x];
          if (typeof val === 'boolean' ? val : Number(val) > 0) {
            fg += cellArea;
            if (inY) {
              const nx = (x + 0.5) / mw;
              if (nx >= bx1 && nx <= bx2) inter += cellArea;
            }
          }
        }
      }
      const boxArea = params.box.w * params.box.h * planeSize;
      const union = fg + boxArea - inter;
      boxIou = union > 0 ? inter / union : 0;
      areaRatio = boxArea > 0 ? fg / boxArea : 1;
      rank = 0.45 * samIou + 0.55 * boxIou;
    }
    if (rank > bestRank) {
      bestRank = rank;
      bestScore = samIou;
      bestBoxIoU = boxIou;
      bestAreaRatio = areaRatio;
      bestIdx = i;
    }
  }

  const pick = Math.min(bestIdx, Math.max(0, numMasks - 1));
  const offset = pick * planeSize;

  // Downsample mask plane to max 220px for crisp fast contour tracing
  const scale = Math.min(1, 220 / Math.max(mw, mh));
  const tw = Math.max(24, Math.round(mw * scale));
  const th = Math.max(24, Math.round(mh * scale));
  const binary = new Uint8Array(tw * th);
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let fgCount = 0;

  for (let y = 0; y < th; y++) {
    const sy = Math.min(mh - 1, Math.floor((y / th) * mh));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(mw - 1, Math.floor((x / tw) * mw));
      const val = rawData[offset + sy * mw + sx];
      const on = typeof val === 'boolean' ? val : Number(val) > 0;
      if (on) {
        binary[y * tw + x] = 1;
        fgCount += 1;
        const nx = (x + 0.5) / tw;
        const ny = (y + 0.5) / th;
        if (nx < minX) minX = nx;
        if (ny < minY) minY = ny;
        if (nx > maxX) maxX = nx;
        if (ny > maxY) maxY = ny;
      }
    }
  }

  if (fgCount < 10) return null;
  const polygon = traceSharpMaskContour(binary, tw, th, 180, 0.0024);
  if (polygon.length < 4) return null;

  return {
    polygon,
    maskDataUrl: buildBinaryMaskDataUrl(binary, tw, th),
    bbox: {
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      w: Math.max(0.025, Math.min(1 - minX, maxX - minX)),
      h: Math.max(0.025, Math.min(1 - minY, maxY - minY)),
    },
    score: bestScore >= 0 ? Number(bestScore.toFixed(3)) : 0.9,
    boxIoU: Number(bestBoxIoU.toFixed(3)),
    areaRatio: Number(bestAreaRatio.toFixed(3)),
    device: bundle.device,
  };
}

/**
 * Refines every vision-LLM named part (hair, face, hoodie, watch, stone, etc.) using
 * real neural SlimSAM masks prompted by each part's centroid + box + neighbor negative points!
 */
export async function refineAllSegmentsWithBrowserSam(params: {
  imageDataUrl: string;
  segments: StudioSegment[];
  onProgress?: SamProgressCallback;
}): Promise<{ segments: StudioSegment[]; refinedCount: number; device: 'webgpu' | 'wasm' }> {
  const bundle = await loadBrowserSam(params.onProgress);
  const foreground = params.segments.filter((s) => !s.isGroup && s.category !== 'background');
  const centroids = foreground.map((s) => ({
    id: s.id,
    x: s.bbox.x + s.bbox.w / 2,
    y: s.bbox.y + s.bbox.h / 2,
  }));

  let refinedCount = 0;
  const updated: StudioSegment[] = [];

  for (let idx = 0; idx < params.segments.length; idx++) {
    const seg = params.segments[idx];
    if (seg.isGroup || seg.category === 'background') {
      updated.push(seg);
      continue;
    }
    params.onProgress?.({
      status: `SlimSAM masking "${seg.name}" (${idx + 1}/${params.segments.length})...`,
    });
    const cx = seg.bbox.x + seg.bbox.w / 2;
    const cy = seg.bbox.y + seg.bbox.h / 2;
    // Use centroids of other distinct nearby parts (e.g. face when masking hair) as negative prompts
    const negs = centroids
      .filter((c) => {
        if (c.id === seg.id) return false;
        const dist = Math.hypot(c.x - cx, c.y - cy);
        return dist > 0.025 && dist < 0.35;
      })
      .sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))
      .slice(0, 4)
      .map((c) => ({ x: c.x, y: c.y }));

    try {
      const isSpikyPart = /\b(hair|mane|fur|spikes?|wings?|leaves|crown|flame|aura)\b/i.test(seg.name);
      // For spiky anime parts (hair, wings, etc.), test point-only FIRST so an undersized
      // LLM seed box never clamps SlimSAM inside the crown!
      const hitPointOnly = await segmentWithBrowserSamPrompt({
        imageDataUrl: params.imageDataUrl,
        positivePoints: [{ x: cx, y: cy }],
        negativePoints: negs,
      });
      const hitWithBox = isSpikyPart
        ? null
        : await segmentWithBrowserSamPrompt({
            imageDataUrl: params.imageDataUrl,
            positivePoints: [{ x: cx, y: cy }],
            negativePoints: negs,
            box: seg.bbox,
          });
      const hit = isSpikyPart
        ? hitPointOnly && hitPointOnly.areaRatio <= 4.5
          ? hitPointOnly
          : await segmentWithBrowserSamPrompt({
              imageDataUrl: params.imageDataUrl,
              positivePoints: [{ x: cx, y: cy }],
              negativePoints: negs,
              box: seg.bbox,
            })
        : hitWithBox ?? hitPointOnly;

      const okBounds = isSpikyPart
        ? Boolean(hit && hit.polygon.length >= 6 && hit.areaRatio <= 4.5)
        : Boolean(hit && hit.polygon.length >= 6 && hit.boxIoU >= 0.25 && hit.areaRatio <= 2.8);

      if (okBounds && hit) {
        refinedCount += 1;
        updated.push({
          ...seg,
          polygon: hit.polygon,
          maskDataUrl: hit.maskDataUrl,
          contourStyle: 'sharp',
          maskEngine: 'slimsam',
          bbox: hit.bbox,
          confidence: hit.score,
        });
        continue;
      }
    } catch {
      // Leave segment unchanged if one part fails
    }
    updated.push(seg);
  }

  return { segments: updated, refinedCount, device: bundle.device };
}
