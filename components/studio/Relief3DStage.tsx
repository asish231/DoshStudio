/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Strict Boundary-Locked 3D Wireframe Sculpting Studio.
 * Zero floating tubes, zero hardcoded presets, zero lines spilling outside the drawing!
 *
 * Core invariant:
 * - The camera & original canvas stay 100% STRAIGHT and FLAT (Orthographic 1:1 locked!).
 * - ONLY the boundary-locked 3D object turns & tilts around its own exact mask center pivot.
 * - Top/bottom/left/right boundary box marks the exact locked image bounds on the straight canvas.
 */
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Camera,
  Loader2,
  Maximize2,
  RotateCcw,
  Sparkles,
  Waypoints,
  X,
} from 'lucide-react';
import {
  DEFAULT_LOCKED_OPTIONS,
  buildSilhouetteLockedWireframeMesh,
  type SilhouetteLockedOptions,
} from '@/lib/wireframe-sculpt';
import { computeSpellingTField, runBackgroundExclusionObjectFlow } from '@/lib/spelling-t';
import { extractMaskFromBinaryMatte } from '@/lib/pixel-matte';
import type { StudioSegment } from '@/lib/types';

type LockedViewMode = 'wireframe_only' | 'wireframe_clay' | 'pixel_protected' | 'normals';

interface Relief3DStageProps {
  imageUrl: string;
  selectedSegment?: StudioSegment | null;
  onCaptureReference: (dataUrl: string, label: string) => void;
}

const VIEW_MODES: Array<{ id: LockedViewMode; label: string }> = [
  { id: 'wireframe_only', label: 'Locked Grid' },
  { id: 'wireframe_clay', label: 'Wire + Clay' },
  { id: 'pixel_protected', label: 'Front + Back' },
  { id: 'normals', label: 'Normals' },
];

const ANGLES: Array<{ label: string; yaw: number; pitch: number }> = [
  { label: 'Front 0°', yaw: 0, pitch: 0 },
  { label: '3/4 L', yaw: -34, pitch: 0 },
  { label: '3/4 R', yaw: 34, pitch: 0 },
  { label: 'Side 90°', yaw: 90, pitch: 0 },
  { label: 'Back 180°', yaw: 180, pitch: 0 },
  { label: 'Tilt Up', yaw: 18, pitch: -24 },
  { label: 'Tilt Down', yaw: 18, pitch: 24 },
];

function addLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight('#F8FAFC', '#475569', 1.15));
  const key = new THREE.DirectionalLight('#FFFFFF', 1.25);
  key.position.set(3.2, 4.0, 5.5);
  scene.add(key);
  const backKey = new THREE.DirectionalLight('#F1F5F9', 1.1);
  backKey.position.set(-2.5, 2.5, -5.5);
  scene.add(backKey);
  const rim = new THREE.DirectionalLight('#BAE6FD', 0.65);
  rim.position.set(-3.5, 1.5, 3.0);
  scene.add(rim);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapYaw(deg: number): number {
  let y = deg;
  while (y > 180) y -= 360;
  while (y < -180) y += 360;
  return Math.round(y);
}

/**
 * On clean studio backdrops, carves out enclosed background holes (e.g., elbow/waist gap,
 * gaps between thighs or fingers) that border-only flood fill leaves behind inside the mask.
 */
function carveUniformStudioHoles(
  mask: Float32Array,
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): Float32Array {
  const out = new Float32Array(mask);
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let x = 0; x < w; x++) {
    for (const y of [0, 1, h - 2, h - 1]) {
      const i = y * w + x;
      if (out[i] >= 0.5) continue;
      const o = i * 4;
      rs.push(rgba[o]);
      gs.push(rgba[o + 1]);
      bs.push(rgba[o + 2]);
    }
  }
  for (let y = 2; y < h - 2; y++) {
    for (const x of [0, 1, w - 2, w - 1]) {
      const i = y * w + x;
      if (out[i] >= 0.5) continue;
      const o = i * 4;
      rs.push(rgba[o]);
      gs.push(rgba[o + 1]);
      bs.push(rgba[o + 2]);
    }
  }
  if (rs.length < 24) return out;
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  const bgR = rs[mid];
  const bgG = gs[mid];
  const bgB = bs[mid];
  let sumVar = 0;
  for (let k = 0; k < rs.length; k++) {
    sumVar += Math.abs(rs[k] - bgR) + Math.abs(gs[k] - bgG) + Math.abs(bs[k] - bgB);
  }
  const avgDev = sumVar / rs.length;
  // Only carve enclosed holes when the backdrop is genuinely uniform (studio backdrop!)
  if (avgDev > 22) return out;

  for (let i = 0; i < w * h; i++) {
    if (out[i] < 0.25) continue;
    const o = i * 4;
    const dr = rgba[o] - bgR;
    const dg = rgba[o + 1] - bgG;
    const db = rgba[o + 2] - bgB;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist < 18) out[i] = 0;
  }
  return out;
}

export default function Relief3DStage({
  imageUrl,
  selectedSegment,
  onCaptureReference,
}: Relief3DStageProps) {
  const [expanded, setExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<LockedViewMode>('wireframe_only');
  const [opts, setOpts] = useState<SilhouetteLockedOptions>(DEFAULT_LOCKED_OPTIONS);
  const [showPhotoBehind, setShowPhotoBehind] = useState(true);
  const [showSeam, setShowSeam] = useState(true);
  const [showBoundaryBox, setShowBoundaryBox] = useState(true);
  const [yawDeg, setYawDeg] = useState(0);
  const [pitchDeg, setPitchDeg] = useState(0);
  const [isMaskingAi, setIsMaskingAi] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [maskSourceLabel, setMaskSourceLabel] = useState('Local Cutout');
  const [stats, setStats] = useState({ verts: 0, tris: 0, outside: 0 });

  const imgCacheRef = useRef<{
    w: number;
    h: number;
    aspect: number;
    rgba: Uint8ClampedArray;
    mask: Float32Array;
    texture: THREE.CanvasTexture;
    dataUrl: string;
  } | null>(null);
  const [cacheVer, setCacheVer] = useState(0);

  const miniHostRef = useRef<HTMLDivElement>(null);
  const modalHostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const orthoCamRef = useRef<THREE.OrthographicCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sculptRef = useRef<THREE.Group | null>(null);
  const bgMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const zoomRef = useRef(1.0);
  const spanRef = useRef({ x: 2.4, y: 2.4 });
  const rotRef = useRef({ yaw: 0, pitch: 0 });

  const updateOrthoFrustum = useCallback((vpW: number, vpH: number) => {
    const ortho = orthoCamRef.current;
    if (!ortho) return;
    const vpAspect = vpW / Math.max(1, vpH);
    const baseH = Math.max(spanRef.current.y * 1.14, (spanRef.current.x * 1.14) / vpAspect);
    const h = baseH / clamp(zoomRef.current, 0.65, 2.8);
    ortho.left = (-h * vpAspect) / 2;
    ortho.right = (h * vpAspect) / 2;
    ortho.top = h / 2;
    ortho.bottom = -h / 2;
    ortho.updateProjectionMatrix();
  }, []);

  // Sync rotation & straight-canvas backdrop opacity immediately
  useEffect(() => {
    rotRef.current = { yaw: yawDeg, pitch: pitchDeg };
    if (sculptRef.current) {
      sculptRef.current.rotation.set(
        (pitchDeg * Math.PI) / 180,
        (yawDeg * Math.PI) / 180,
        0,
        'YXZ'
      );
    }
    if (bgMatRef.current) {
      const turned = Math.abs(yawDeg) > 1 || Math.abs(pitchDeg) > 1;
      bgMatRef.current.opacity = turned
        ? 0.24
        : viewMode === 'wireframe_only'
        ? 0.96
        : 0.36;
    }
  }, [yawDeg, pitchDeg, viewMode]);

  // Decode source image + prepare exact pixel mask (selected segment mask preferred!)
  useEffect(() => {
    if (!imageUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const maxDim = 224;
      const aspect = (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1);
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(48, Math.round((img.naturalWidth || 224) * scale));
      const h = Math.max(48, Math.round((img.naturalHeight || 224) * scale));
      const cvs = document.createElement('canvas');
      cvs.width = w;
      cvs.height = h;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);

      const texCvs = document.createElement('canvas');
      texCvs.width = Math.min(960, img.naturalWidth || 960);
      texCvs.height = Math.max(32, Math.round(texCvs.width / aspect));
      const tctx = texCvs.getContext('2d');
      if (tctx) tctx.drawImage(img, 0, 0, texCvs.width, texCvs.height);
      const texture = new THREE.CanvasTexture(texCvs);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;

      const commit = (mask: Float32Array, label: string) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        imgCacheRef.current?.texture.dispose();
        imgCacheRef.current = { w, h, aspect, rgba, mask, texture, dataUrl: texCvs.toDataURL('image/png') };
        setMaskSourceLabel(label);
        setCacheVer((v) => v + 1);
      };

      if (selectedSegment?.maskDataUrl) {
        const mImg = new Image();
        mImg.onload = () => {
          if (cancelled) return;
          const mc = document.createElement('canvas');
          mc.width = w;
          mc.height = h;
          const mctx = mc.getContext('2d');
          if (!mctx) return;
          mctx.drawImage(mImg, 0, 0, w, h);
          const md = mctx.getImageData(0, 0, w, h).data;
          const mask = new Float32Array(w * h);
          for (let i = 0; i < w * h; i++) mask[i] = md[i * 4 + 3] / 255;
          commit(mask, selectedSegment.name);
        };
        mImg.onerror = () => {
          const field = computeSpellingTField(rgba, w, h);
          const obj = runBackgroundExclusionObjectFlow({ rgba, field });
          commit(new Float32Array(obj.alphaMatte), 'Local Cutout');
        };
        mImg.src = selectedSegment.maskDataUrl;
      } else {
        const field = computeSpellingTField(rgba, w, h);
        const obj = runBackgroundExclusionObjectFlow({ rgba, field });
        const cleaned = carveUniformStudioHoles(new Float32Array(obj.alphaMatte), rgba, w, h);
        commit(cleaned, 'Local Cutout');
      }
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [imageUrl, selectedSegment?.id, selectedSegment?.maskDataUrl, selectedSegment?.name]);

  // Top-right mini preview card: straight flat canvas + ONLY 3D object gently turning!
  useEffect(() => {
    const host = miniHostRef.current;
    const cache = imgCacheRef.current;
    if (!host || !cache) return;
    let raf = 0;
    const w = 132;
    const h = 88;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0F172A');
    addLights(scene);

    const built = buildSilhouetteLockedWireframeMesh({
      mask: cache.mask,
      width: cache.w,
      height: cache.h,
      renderMode: 'wireframe_clay',
      options: opts,
      frontTexture: cache.texture,
      imageRgba: cache.rgba,
    });
    scene.add(built.root);

    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(built.spanX, built.spanY),
      new THREE.MeshBasicMaterial({
        map: cache.texture,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    bg.position.z = -2.2;
    scene.add(bg);

    const vpAspect = w / h;
    const fitH = Math.max(built.spanY * 1.15, (built.spanX * 1.15) / vpAspect);
    const cam = new THREE.OrthographicCamera(
      (-fitH * vpAspect) / 2,
      (fitH * vpAspect) / 2,
      fitH / 2,
      -fitH / 2,
      0.05,
      40
    );
    cam.position.set(0, 0, 6);
    cam.lookAt(0, 0, 0);

    let ang = 0;
    const tick = () => {
      ang += 0.012;
      built.root.rotation.set(0.08, Math.sin(ang) * 0.65, 0, 'YXZ');
      renderer.render(scene, cam);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
      host.innerHTML = '';
    };
  }, [cacheVer, opts]);

  // Mount full-zoom modal with LOCKED straight OrthographicCamera + drag-to-turn-object
  useEffect(() => {
    if (!expanded || !modalHostRef.current) return;
    const host = modalHostRef.current;
    const w = host.clientWidth || 840;
    const h = host.clientHeight || 560;
    const vpAspect = w / Math.max(1, h);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B1120');
    addLights(scene);
    sceneRef.current = scene;

    const ortho = new THREE.OrthographicCamera(-vpAspect * 1.4, vpAspect * 1.4, 1.4, -1.4, 0.05, 40);
    ortho.position.set(0, 0, 6.0);
    ortho.lookAt(0, 0, 0);
    orthoCamRef.current = ortho;
    updateOrthoFrustum(w, h);

    // Drag canvas turns ONLY the 3D object; canvas stays 100% straight!
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const nextYaw = wrapYaw(rotRef.current.yaw + dx * 0.55);
      const nextPitch = Math.round(clamp(rotRef.current.pitch + dy * 0.4, -55, 55));
      rotRef.current = { yaw: nextYaw, pitch: nextPitch };
      setYawDeg(nextYaw);
      setPitchDeg(nextPitch);
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current = clamp(zoomRef.current * (e.deltaY > 0 ? 0.92 : 1.08), 0.65, 2.8);
      updateOrthoFrustum(host.clientWidth || w, host.clientHeight || h);
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    let raf = 0;
    const animate = () => {
      renderer.render(scene, ortho);
      raf = requestAnimationFrame(animate);
    };
    animate();

    const onResize = () => {
      const nw = host.clientWidth || w;
      const nh = host.clientHeight || h;
      updateOrthoFrustum(nw, nh);
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      orthoCamRef.current = null;
      sculptRef.current = null;
      bgMatRef.current = null;
      host.innerHTML = '';
    };
  }, [expanded, updateOrthoFrustum]);

  // Rebuild strictly boundary-locked object + fixed straight canvas backdrop + straight boundary box
  useEffect(() => {
    if (!expanded || !sceneRef.current) return;
    const cache = imgCacheRef.current;
    if (!cache) return;
    const scene = sceneRef.current;

    for (const name of ['__locked_sculpt__', '__locked_photo_bg__', '__boundary_box__']) {
      const old = scene.getObjectByName(name);
      if (old) scene.remove(old);
    }

    const built = buildSilhouetteLockedWireframeMesh({
      mask: cache.mask,
      width: cache.w,
      height: cache.h,
      renderMode: viewMode,
      options: opts,
      frontTexture: cache.texture,
      imageRgba: cache.rgba,
    });
    built.root.name = '__locked_sculpt__';
    built.seamLines.visible = showSeam;
    built.root.rotation.set(
      (rotRef.current.pitch * Math.PI) / 180,
      (rotRef.current.yaw * Math.PI) / 180,
      0,
      'YXZ'
    );
    scene.add(built.root);
    sculptRef.current = built.root;

    spanRef.current = { x: built.spanX, y: built.spanY };
    if (modalHostRef.current) {
      updateOrthoFrustum(modalHostRef.current.clientWidth || 840, modalHostRef.current.clientHeight || 560);
    }

    // Flat straight canvas backdrop at z = -2.2 (NEVER rotates, NEVER clips turning object!)
    const turned = Math.abs(rotRef.current.yaw) > 1 || Math.abs(rotRef.current.pitch) > 1;
    const bgMat = new THREE.MeshBasicMaterial({
      map: cache.texture,
      transparent: true,
      opacity: turned ? 0.24 : viewMode === 'wireframe_only' ? 0.96 : 0.36,
      depthWrite: false,
    });
    bgMatRef.current = bgMat;
    if (showPhotoBehind) {
      const bgPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(built.spanX, built.spanY),
        bgMat
      );
      bgPlane.position.z = -2.2;
      bgPlane.name = '__locked_photo_bg__';
      scene.add(bgPlane);
    }

    // Exact straight top/bottom/left/right boundary box around the subject
    if (showBoundaryBox) {
      built.boundaryBoxLines.name = '__boundary_box__';
      scene.add(built.boundaryBoxLines);
    }

    setStats({
      verts: built.totalVertices,
      tris: built.totalTriangles,
      outside: built.outsideVertexCount,
    });
  }, [cacheVer, expanded, opts, showBoundaryBox, showPhotoBehind, showSeam, updateOrthoFrustum, viewMode]);

  const setObjectAngle = useCallback((yaw: number, pitch: number) => {
    setYawDeg(wrapYaw(yaw));
    setPitchDeg(Math.round(clamp(pitch, -55, 55)));
  }, []);

  const handleExactMaskAI = useCallback(async () => {
    const cache = imgCacheRef.current;
    if (!cache || isMaskingAi) return;
    setIsMaskingAi(true);
    setErrorMsg(null);
    try {
      const targetName = selectedSegment?.name || 'whole person or main subject';
      const res = await fetch('/api/studio/segment-matte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: cache.dataUrl,
          targetName,
          pass: 1,
        }),
      });
      const data = (await res.json()) as { matteImageUrl?: string; error?: string };
      if (!res.ok || !data.matteImageUrl) throw new Error(data.error || 'Could not create exact mask.');

      const mImg = new Image();
      await new Promise<void>((resolve, reject) => {
        mImg.onload = () => resolve();
        mImg.onerror = () => reject(new Error('Could not decode AI matte image.'));
        mImg.src = data.matteImageUrl!;
      });
      const mc = document.createElement('canvas');
      mc.width = cache.w;
      mc.height = cache.h;
      const mctx = mc.getContext('2d');
      if (!mctx) throw new Error('Canvas unavailable.');
      mctx.drawImage(mImg, 0, 0, cache.w, cache.h);
      const bin = extractMaskFromBinaryMatte({
        rgba: mctx.getImageData(0, 0, cache.w, cache.h).data,
        width: cache.w,
        height: cache.h,
      });
      const mask = new Float32Array(cache.w * cache.h);
      for (let i = 0; i < mask.length; i++) mask[i] = bin.binary[i];
      cache.mask = mask;
      setMaskSourceLabel(`AI Exact (${targetName})`);
      setCacheVer((v) => v + 1);
      setViewMode('wireframe_only');
      setObjectAngle(0, 0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Exact mask failed.');
    } finally {
      setIsMaskingAi(false);
    }
  }, [isMaskingAi, selectedSegment, setObjectAngle]);

  const handleCaptureGuide = useCallback(() => {
    if (!rendererRef.current || !sceneRef.current || !orthoCamRef.current) return;
    rendererRef.current.render(sceneRef.current, orthoCamRef.current);
    onCaptureReference(
      rendererRef.current.domElement.toDataURL('image/png'),
      `Locked 3D (${maskSourceLabel} · ${yawDeg}°/${pitchDeg}°)`
    );
    setExpanded(false);
  }, [maskSourceLabel, onCaptureReference, pitchDeg, yawDeg]);

  if (!imageUrl) return null;

  return (
    <>
      <button
        type="button"
        data-testid="relief-3d-mini-card"
        onClick={() => setExpanded(true)}
        title="Open Boundary-Locked 3D Wireframe Studio"
        className="group absolute right-4 top-3 z-20 flex flex-col overflow-hidden rounded-xl border border-[#E5E5E7] bg-[#0F172A] shadow-md transition-transform hover:scale-[1.03] focus:outline-none focus:ring-2 focus:ring-[#111111]/40"
      >
        <div className="relative h-[88px] w-[132px]">
          <div ref={miniHostRef} className="h-full w-full" />
          <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-md bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
            <Maximize2 className="h-3 w-3" />
          </span>
        </div>
        <div className="flex items-center justify-between gap-1 bg-white px-2 py-1 text-[9.5px] font-medium text-[#111111]">
          <span className="flex items-center gap-1 truncate">
            <Waypoints className="h-2.5 w-2.5 shrink-0 text-cyan-600" />
            Wireframe
          </span>
          <span className="font-mono text-emerald-600">{stats.outside === 0 ? '0 out' : `${stats.outside}`}</span>
        </div>
      </button>

      {expanded && (
        <div
          data-testid="studio-3d-modal"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setExpanded(false)}
        >
          <div
            className="flex h-[88vh] max-h-[820px] w-full max-w-[1160px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0B1120] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Waypoints className="h-4 w-4 shrink-0 text-cyan-400" />
                <span className="truncate text-[13px] font-semibold">
                  Boundary-Locked Wireframe Sculpt
                </span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  {maskSourceLabel} · {stats.outside} outside boundary
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="exact-ai-mask-btn"
                  disabled={isMaskingAi}
                  onClick={() => void handleExactMaskAI()}
                  className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1 text-[11px] font-semibold text-[#082F49] hover:bg-cyan-400 disabled:opacity-50"
                >
                  {isMaskingAi ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {isMaskingAi ? 'Locking Exact Edge...' : 'Lock Exact Subject (AI)'}
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Close wireframe studio"
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Viewport + Controls */}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div className="relative flex min-w-0 flex-1 flex-col bg-[#0B1120]">
                <div ref={modalHostRef} className="h-full w-full flex-1 cursor-grab active:cursor-grabbing" />
                {errorMsg && (
                  <div className="absolute left-3 top-3 rounded-lg border border-red-400/40 bg-red-950/90 px-3 py-1.5 text-[11px] text-red-100">
                    {errorMsg}
                  </div>
                )}
                <span className="pointer-events-none absolute left-3 bottom-12 rounded-md bg-black/60 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                  Canvas locked straight · Object yaw {yawDeg}° tilt {pitchDeg}° · Drag to turn object
                </span>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0B1120] px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1">
                    {ANGLES.map((a) => {
                      const active = yawDeg === a.yaw && pitchDeg === a.pitch;
                      return (
                        <button
                          key={a.label}
                          type="button"
                          data-testid={`angle-3d-${a.yaw}-${a.pitch}`}
                          onClick={() => setObjectAngle(a.yaw, a.pitch)}
                          className={`rounded-md px-2 py-1 text-[10.5px] ${
                            active
                              ? 'bg-cyan-500 text-[#082F49] font-semibold'
                              : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                          }`}
                        >
                          {a.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        zoomRef.current = 1.0;
                        if (modalHostRef.current) {
                          updateOrthoFrustum(modalHostRef.current.clientWidth || 840, modalHostRef.current.clientHeight || 560);
                        }
                        setObjectAngle(0, 0);
                      }}
                      title="Reset object to Front 0°"
                      className="flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-zinc-200 hover:bg-white/20"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="relief-3d-capture-btn"
                    onClick={handleCaptureGuide}
                    className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[#111111] hover:bg-zinc-200"
                  >
                    <Camera className="h-3 w-3" />
                    Capture Guide
                  </button>
                </div>
              </div>

              <div className="flex w-[260px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-white/10 bg-[#0B1120] p-3 text-[11px]">
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    Sculpt View
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {VIEW_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`mode-3d-${m.id}`}
                        onClick={() => setViewMode(m.id)}
                        className={`rounded-md px-2 py-1.5 text-[10.5px] font-medium ${
                          viewMode === m.id
                            ? 'bg-white text-[#111111]'
                            : 'bg-white/5 text-zinc-300 hover:bg-white/15'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 text-[10.5px] text-zinc-300">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    Turn Object (Canvas Straight)
                  </div>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Turn (Yaw)</span>
                      <span className="font-mono text-cyan-300">{yawDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={yawDeg}
                      onChange={(e) => setYawDeg(Number(e.target.value))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Tilt (Pitch)</span>
                      <span className="font-mono text-cyan-300">{pitchDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-55}
                      max={55}
                      step={1}
                      value={pitchDeg}
                      onChange={(e) => setPitchDeg(Number(e.target.value))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                </div>

                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    Display
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => setShowPhotoBehind((v) => !v)}
                      className={`rounded-md px-2 py-1 text-left ${
                        showPhotoBehind ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40' : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      Original Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSeam((v) => !v)}
                      className={`rounded-md px-2 py-1 text-left ${
                        showSeam ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40' : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      Outline Seam
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBoundaryBox((v) => !v)}
                      className={`col-span-2 rounded-md px-2 py-1 text-left ${
                        showBoundaryBox ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40' : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      Top / Bottom Boundary Box
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 text-[10.5px] text-zinc-300">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">
                    Grid & Bulge
                  </div>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Bulge Depth</span>
                      <span className="font-mono text-zinc-400">{opts.depthScale.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.8}
                      step={0.05}
                      value={opts.depthScale}
                      onChange={(e) => setOpts((o) => ({ ...o, depthScale: Number(e.target.value) }))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Grid Spacing</span>
                      <span className="font-mono text-zinc-400">{opts.gridStep}px</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={8}
                      step={1}
                      value={opts.gridStep}
                      onChange={(e) => setOpts((o) => ({ ...o, gridStep: Number(e.target.value) }))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Back Thickness</span>
                      <span className="font-mono text-zinc-400">{Math.round(opts.backRatio * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1.0}
                      step={0.05}
                      value={opts.backRatio}
                      onChange={(e) => setOpts((o) => ({ ...o, backRatio: Number(e.target.value) }))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                  <label className="block">
                    <div className="mb-0.5 flex justify-between">
                      <span>Smoothness</span>
                      <span className="font-mono text-zinc-400">{opts.smoothPasses} passes</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={1}
                      value={opts.smoothPasses}
                      onChange={(e) => setOpts((o) => ({ ...o, smoothPasses: Number(e.target.value) }))}
                      className="h-1 w-full accent-cyan-400"
                    />
                  </label>
                </div>

                <div className="mt-auto rounded-lg bg-white/5 p-2 text-[10px] leading-relaxed text-zinc-400">
                  Canvas stays straight behind while ONLY the 3D object turns around its exact mask center (<span className="font-mono text-emerald-300">{stats.outside} outside</span>).
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
