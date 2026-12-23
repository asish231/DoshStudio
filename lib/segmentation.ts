import type { NormalizedBox, NormalizedPoint, StudioSegment } from './types';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function sanitizePolygon(points: unknown): NormalizedPoint[] | undefined {
  if (!Array.isArray(points) || points.length < 3) return undefined;
  const cleaned: NormalizedPoint[] = [];
  for (const pt of points) {
    if (Array.isArray(pt) && pt.length >= 2) {
      cleaned.push({ x: clamp01(Number(pt[0])), y: clamp01(Number(pt[1])) });
    } else if (pt && typeof pt === 'object' && 'x' in pt && 'y' in pt) {
      const rec = pt as { x: unknown; y: unknown };
      cleaned.push({ x: clamp01(Number(rec.x)), y: clamp01(Number(rec.y)) });
    }
  }
  if (cleaned.length < 3) return undefined;
  return cleaned;
}

export function computePolygonBounds(polygon: NormalizedPoint[]): NormalizedBox {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const pt of polygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const x = clamp01(minX);
  const y = clamp01(minY);
  const w = Math.max(0.02, Math.min(1 - x, maxX - minX));
  const h = Math.max(0.02, Math.min(1 - y, maxY - minY));
  return { x, y, w, h };
}

/**
 * Generates a fallback organic ellipse-ish silhouette contour inside a bounding box
 * when no polygon contour was supplied.
 */
export function buildFallbackContour(box: NormalizedBox, steps = 16): NormalizedPoint[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rx = box.w * 0.46;
  const ry = box.h * 0.46;
  const pts: NormalizedPoint[] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    pts.push({
      x: clamp01(cx + Math.cos(angle) * rx),
      y: clamp01(cy + Math.sin(angle) * ry),
    });
  }
  return pts;
}

export function polygonToSvgPoints(polygon: NormalizedPoint[]): string {
  return polygon.map((p) => `${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join(' ');
}

export function polygonToSvgPath(polygon: NormalizedPoint[], sharp = false): string {
  if (polygon.length < 3) return '';
  if (sharp) {
    const first = polygon[0];
    let d = `M ${(first.x * 100).toFixed(2)} ${(first.y * 100).toFixed(2)}`;
    for (let i = 1; i < polygon.length; i++) {
      d += ` L ${(polygon[i].x * 100).toFixed(2)} ${(polygon[i].y * 100).toFixed(2)}`;
    }
    return `${d} Z`;
  }
  const n = polygon.length;
  const startMidX = ((polygon[n - 1].x + polygon[0].x) / 2) * 100;
  const startMidY = ((polygon[n - 1].y + polygon[0].y) / 2) * 100;
  let d = `M ${startMidX.toFixed(2)} ${startMidY.toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const curr = polygon[i];
    const next = polygon[(i + 1) % n];
    const midX = ((curr.x + next.x) / 2) * 100;
    const midY = ((curr.y + next.y) / 2) * 100;
    d += ` Q ${(curr.x * 100).toFixed(2)} ${(curr.y * 100).toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  return `${d} Z`;
}

export function findPolygonLabelAnchor(polygon: NormalizedPoint[], fallbackBox: NormalizedBox): NormalizedPoint {
  if (polygon.length === 0) {
    return { x: fallbackBox.x + fallbackBox.w * 0.5, y: fallbackBox.y };
  }
  let topPt = polygon[0];
  for (const pt of polygon) {
    if (pt.y < topPt.y) topPt = pt;
  }
  return { x: clamp01(topPt.x), y: clamp01(topPt.y) };
}

/**
 * Groups repeated detected objects (e.g. multiple "mossy tree trunks") under a
 * collapsible parent group row with indented children matching the Grok panel.
 */
export function groupRepeatedSegments(
  rawSegments: Array<StudioSegment & { groupName?: string }>
): StudioSegment[] {
  const counts = new Map<string, number>();
  for (const seg of rawSegments) {
    const key = (seg.groupName?.trim() || seg.name.trim()).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const result: StudioSegment[] = [];
  const emittedGroupIds = new Map<string, string>();
  const groupMembers = new Map<string, Array<StudioSegment & { groupName?: string }>>();

  for (const seg of rawSegments) {
    const key = (seg.groupName?.trim() || seg.name.trim()).toLowerCase();
    const total = counts.get(key) ?? 1;
    if (total > 1) {
      const members = groupMembers.get(key) ?? [];
      members.push(seg);
      groupMembers.set(key, members);
    }
  }

  const stripGroupName = (seg: StudioSegment & { groupName?: string }): StudioSegment => {
    const copy = { ...seg };
    delete copy.groupName;
    return copy;
  };

  for (const seg of rawSegments) {
    const key = (seg.groupName?.trim() || seg.name.trim()).toLowerCase();
    const total = counts.get(key) ?? 1;
    if (total <= 1) {
      result.push(stripGroupName(seg));
      continue;
    }

    let groupId = emittedGroupIds.get(key);
    if (!groupId) {
      const members = groupMembers.get(key) ?? [seg];
      const allPts = members.flatMap((m) => m.polygon ?? buildFallbackContour(m.bbox, 8));
      const unionBox = computePolygonBounds(allPts);
      groupId = `grp_${key.replace(/[^a-z0-9]+/g, '_')}_${members[0].id}`;
      emittedGroupIds.set(key, groupId);
      result.push({
        id: groupId,
        name: seg.groupName?.trim() || seg.name.trim(),
        category: seg.category,
        bbox: unionBox,
        polygon: members[0].polygon,
        isGroup: true,
        childrenIds: members.map((m) => m.id),
        protected: members.some((m) => m.protected),
        locked: false,
        visible: true,
        selected: false,
        confidence: Math.max(...members.map((m) => m.confidence)),
        dominantColor: members[0].dominantColor,
      });
    }

    result.push({
      ...stripGroupName(seg),
      parentId: groupId,
    });
  }

  return result;
}

/**
 * Sorts non-group segments so large background shapes sit BEHIND smaller
 * foreground parts (hair, face, clothing, props) in the SVG overlay.
 */
export function sortSegmentsForOverlay(segments: StudioSegment[]): StudioSegment[] {
  return [...segments].sort((a, b) => {
    const aIsBg = a.category === 'background' ? 0 : 1;
    const bIsBg = b.category === 'background' ? 0 : 1;
    if (aIsBg !== bIsBg) return aIsBg - bIsBg;
    const areaA = a.bbox.w * a.bbox.h;
    const areaB = b.bbox.w * b.bbox.h;
    return areaB - areaA;
  });
}

/**
 * Returns true when an AI segmentation pass collapsed into just a background
 * slab (or too few segments), indicating the backend should retry with a
 * stronger vision pass.
 */
export function isSegmentationResultInsufficient(segments: StudioSegment[]): boolean {
  const leaf = segments.filter((s) => !s.isGroup);
  if (leaf.length === 0) return true;
  if (leaf.length === 1) return true;
  const nonBg = leaf.filter((s) => s.category !== 'background');
  if (nonBg.length === 0) return true;
  if (leaf.length === 2 && leaf.every((s) => s.bbox.w * s.bbox.h > 0.65)) return true;
  return false;
}

/**
 * Keeps floating canvas segment labels safely inside the image frame even when
 * the polygon anchor sits near the left, right, or top edge.
 */
export function getSegmentLabelPlacement(anchor: NormalizedPoint): {
  left?: string;
  right?: string;
  top: string;
  transform: string;
} {
  const xPct = clamp01(anchor.x) * 100;
  const yPct = clamp01(anchor.y) * 100;

  let left: string | undefined;
  let right: string | undefined;
  let tx = '-50%';

  if (xPct < 20) {
    left = '8px';
    tx = '0%';
  } else if (xPct > 80) {
    right = '8px';
    tx = '0%';
  } else {
    left = `${xPct.toFixed(1)}%`;
    tx = '-50%';
  }

  let top: string;
  let ty: string;
  if (yPct < 9) {
    top = '8px';
    ty = '0%';
  } else {
    top = `${Math.min(92, yPct - 1).toFixed(1)}%`;
    ty = '-100%';
  }

  return {
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
    top,
    transform: `translate(${tx}, ${ty})`,
  };
}

