'use client';

import React from 'react';
import {
  Plus,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  Layers,
  Type,
  Square,
  Scissors,
  SlidersHorizontal,
} from 'lucide-react';
import { BLEND_MODES } from '@/lib/blend-and-color';
import type { BlendMode, StudioLayer } from '@/lib/types';

interface LayersPanelProps {
  layers: StudioLayer[];
  activeLayerId: string;
  onSelectLayer: (id: string) => void;
  onAddLayer: (type: StudioLayer['type'], color?: string) => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onReorderLayer: (id: string, direction: 'up' | 'down') => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onFlattenLayers: () => void;
  onAutoFillBackground?: () => void;
  onAiDecomposeLayers?: () => void;
  isDecomposingLayers?: boolean;
  decomposeStatus?: string | null;
}

export default function LayersPanel({
  layers,
  activeLayerId,
  onSelectLayer,
  onAddLayer,
  onUpdateLayer,
  onReorderLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onFlattenLayers,
  onAutoFillBackground,
  onAiDecomposeLayers,
  isDecomposingLayers = false,
  decomposeStatus = null,
}: LayersPanelProps) {
  const activeLayer = layers.find((l) => l.id === activeLayerId) ?? layers[0];
  const displayOrder = [...layers].reverse();

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-[#111111]">Layers & Masks</h2>
          <span className="font-mono text-[12px] tabular-nums text-[#71717A]">{layers.length}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onAddLayer('solid', '#2c2f33')}
            title="New solid overlay layer"
            aria-label="Add solid color layer"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onAddLayer('text')}
            title="New text layer"
            aria-label="Add text layer"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <Type className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAddLayer('shape', '#111111')}
            title="New shape layer"
            aria-label="Add shape layer"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <Square className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Active Layer Controls */}
      {activeLayer && (
        <div className="border-y border-[#E5E5E7] bg-[#F7F7F8] px-4 py-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor="blend-mode-select" className="sr-only">
              Blend mode
            </label>
            <select
              id="blend-mode-select"
              value={activeLayer.blendMode}
              onChange={(e) =>
                onUpdateLayer(activeLayer.id, { blendMode: e.target.value as BlendMode })
              }
              className="h-8 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[12px] font-medium text-[#111111] outline-none"
            >
              {BLEND_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                onUpdateLayer(activeLayer.id, { clippingMask: !activeLayer.clippingMask })
              }
              title="Toggle clipping mask"
              aria-pressed={activeLayer.clippingMask}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                activeLayer.clippingMask
                  ? 'border-[#111111] bg-[#111111] text-white'
                  : 'border-[#E5E5E7] bg-white text-[#5F6368] hover:text-[#111111]'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[#5F6368]">Opacity</span>
              <span className="font-mono tabular-nums text-[#111111]">{activeLayer.opacity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={activeLayer.opacity}
              onChange={(e) => onUpdateLayer(activeLayer.id, { opacity: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          {activeLayer.type === 'solid' && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] font-medium text-[#5F6368]">Solid fill</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="Solid layer color"
                  value={activeLayer.solidColor ?? '#2c2f33'}
                  onChange={(e) => onUpdateLayer(activeLayer.id, { solidColor: e.target.value })}
                  className="h-6 w-8 cursor-pointer rounded border border-[#E5E5E7] bg-white p-0.5"
                />
                <span className="font-mono text-[11px] text-[#111111]">
                  {activeLayer.solidColor ?? '#2c2f33'}
                </span>
              </div>
            </div>
          )}

          {activeLayer.type === 'text' && (
            <input
              type="text"
              value={activeLayer.textContent ?? ''}
              onChange={(e) => onUpdateLayer(activeLayer.id, { textContent: e.target.value })}
              placeholder="Layer text..."
              className="h-8 w-full rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] text-[#111111]"
            />
          )}

          {layers.findIndex((l) => l.id === activeLayer.id) > 0 && activeLayer.type === 'image' && (
            <div className="space-y-1.5 border-t border-[#E5E5E7] pt-2">
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[#52525B]">
                <span>Transform</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLayer(activeLayer.id, {
                      transform: {
                        x: 0,
                        y: 0,
                        scaleX: 1,
                        scaleY: 1,
                        rotation: 0,
                        flipX: false,
                        flipY: false,
                      },
                    })
                  }
                  className="text-[#5F6368] hover:text-[#111111]"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                <label className="space-y-0.5 text-[#5F6368]">
                  X ({activeLayer.transform.x})
                  <input
                    type="range"
                    min={-240}
                    max={240}
                    value={activeLayer.transform.x}
                    onChange={(e) =>
                      onUpdateLayer(activeLayer.id, {
                        transform: { ...activeLayer.transform, x: Number(e.target.value) },
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
                <label className="space-y-0.5 text-[#5F6368]">
                  Y ({activeLayer.transform.y})
                  <input
                    type="range"
                    min={-240}
                    max={240}
                    value={activeLayer.transform.y}
                    onChange={(e) =>
                      onUpdateLayer(activeLayer.id, {
                        transform: { ...activeLayer.transform, y: Number(e.target.value) },
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
                <label className="space-y-0.5 text-[#5F6368]">
                  Scale ({Math.round(activeLayer.transform.scaleX * 100)}%)
                  <input
                    type="range"
                    min={40}
                    max={180}
                    value={Math.round(activeLayer.transform.scaleX * 100)}
                    onChange={(e) => {
                      const s = Number(e.target.value) / 100;
                      onUpdateLayer(activeLayer.id, {
                        transform: { ...activeLayer.transform, scaleX: s, scaleY: s },
                      });
                    }}
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Per-Layer Non-Destructive Adjustments & Drop Shadow */}
          {activeLayer.type !== 'solid' && (
            <details className="border-t border-[#E5E5E7] pt-2 group">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[10.5px] font-medium text-[#52525B] hover:text-[#111111]">
                <span>Adjust & Shadow</span>
                <span className="text-[10px] text-[#5F6368] group-open:hidden">Edit</span>
                <span className="text-[10px] text-[#5F6368] hidden group-open:inline">Hide</span>
              </summary>
              <div className="mt-2 space-y-2 text-[10.5px]">
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
                  <label className="space-y-0.5 text-[#5F6368]">
                    Brightness ({activeLayer.adjustment?.brightness ?? 0})
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      aria-label="Layer brightness"
                      value={activeLayer.adjustment?.brightness ?? 0}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, {
                          adjustment: {
                            ...activeLayer.adjustment,
                            brightness: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="space-y-0.5 text-[#5F6368]">
                    Contrast ({activeLayer.adjustment?.contrast ?? 0})
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      aria-label="Layer contrast"
                      value={activeLayer.adjustment?.contrast ?? 0}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, {
                          adjustment: {
                            ...activeLayer.adjustment,
                            contrast: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="space-y-0.5 text-[#5F6368]">
                    Saturation ({activeLayer.adjustment?.saturation ?? 0})
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      aria-label="Layer saturation"
                      value={activeLayer.adjustment?.saturation ?? 0}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, {
                          adjustment: {
                            ...activeLayer.adjustment,
                            saturation: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="space-y-0.5 text-[#5F6368]">
                    Blur ({activeLayer.adjustment?.blur ?? 0}px)
                    <input
                      type="range"
                      min={0}
                      max={20}
                      aria-label="Layer blur"
                      value={activeLayer.adjustment?.blur ?? 0}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, {
                          adjustment: {
                            ...activeLayer.adjustment,
                            blur: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 border-t border-[#ECECEF] pt-1.5">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-medium text-[#111111]">
                      <input
                        type="checkbox"
                        checked={Boolean(activeLayer.styles?.dropShadow?.enabled)}
                        onChange={(e) =>
                          onUpdateLayer(activeLayer.id, {
                            styles: {
                              ...activeLayer.styles,
                              dropShadow: {
                                color: activeLayer.styles?.dropShadow?.color ?? '#000000',
                                blur: activeLayer.styles?.dropShadow?.blur ?? 18,
                                offsetX: activeLayer.styles?.dropShadow?.offsetX ?? 0,
                                offsetY: activeLayer.styles?.dropShadow?.offsetY ?? 10,
                                opacity: activeLayer.styles?.dropShadow?.opacity ?? 38,
                                enabled: e.target.checked,
                              },
                            },
                          })
                        }
                      />
                      Drop shadow
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateLayer(activeLayer.id, {
                          adjustment: undefined,
                          styles: { ...activeLayer.styles, dropShadow: undefined },
                        })
                      }
                      className="text-[#5F6368] hover:text-[#111111]"
                    >
                      Reset
                    </button>
                  </div>
                  {activeLayer.styles?.dropShadow?.enabled && (
                    <div className="grid grid-cols-3 gap-1.5 text-[#5F6368]">
                      <label>
                        Blur ({activeLayer.styles.dropShadow.blur})
                        <input
                          type="range"
                          min={0}
                          max={48}
                          value={activeLayer.styles.dropShadow.blur}
                          onChange={(e) =>
                            onUpdateLayer(activeLayer.id, {
                              styles: {
                                ...activeLayer.styles,
                                dropShadow: {
                                  ...activeLayer.styles!.dropShadow!,
                                  blur: Number(e.target.value),
                                },
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </label>
                      <label>
                        Y ({activeLayer.styles.dropShadow.offsetY})
                        <input
                          type="range"
                          min={-32}
                          max={48}
                          value={activeLayer.styles.dropShadow.offsetY}
                          onChange={(e) =>
                            onUpdateLayer(activeLayer.id, {
                              styles: {
                                ...activeLayer.styles,
                                dropShadow: {
                                  ...activeLayer.styles!.dropShadow!,
                                  offsetY: Number(e.target.value),
                                },
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </label>
                      <label>
                        Op ({activeLayer.styles.dropShadow.opacity}%)
                        <input
                          type="range"
                          min={5}
                          max={100}
                          value={activeLayer.styles.dropShadow.opacity}
                          onChange={(e) =>
                            onUpdateLayer(activeLayer.id, {
                              styles: {
                                ...activeLayer.styles,
                                dropShadow: {
                                  ...activeLayer.styles!.dropShadow!,
                                  opacity: Number(e.target.value),
                                },
                              },
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </details>
          )}

          <div className="flex items-center justify-between pt-0.5 text-[11px] text-[#5F6368]">
            <button
              type="button"
              onClick={() =>
                onUpdateLayer(activeLayer.id, { maskEnabled: !activeLayer.maskEnabled })
              }
              className={`rounded-md px-2 py-1 font-medium transition-colors ${
                activeLayer.maskEnabled
                  ? 'bg-[#111111] text-white'
                  : 'border border-[#E5E5E7] bg-white text-[#111111] hover:bg-[#F2F2F3]'
              }`}
            >
              {activeLayer.maskEnabled ? 'Mask On' : '+ Layer Mask'}
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onReorderLayer(activeLayer.id, 'up')}
                aria-label="Move layer up"
                className="rounded p-1 hover:bg-[#E5E5E7] hover:text-[#111111]"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onReorderLayer(activeLayer.id, 'down')}
                aria-label="Move layer down"
                className="rounded p-1 hover:bg-[#E5E5E7] hover:text-[#111111]"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDuplicateLayer(activeLayer.id)}
                aria-label="Duplicate active layer"
                className="rounded p-1 hover:bg-[#E5E5E7] hover:text-[#111111]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteLayer(activeLayer.id)}
                aria-label="Delete active layer"
                disabled={layers.length <= 1}
                className="rounded p-1 hover:bg-[#FEE2E2] hover:text-[#DC2626] disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Layer Stack */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
        {displayOrder.map((layer) => {
          const isActive = layer.id === activeLayerId;
          return (
            <div
              key={layer.id}
              className={`flex items-center gap-2 rounded-lg px-2 py-2 transition-colors ${
                isActive ? 'bg-[#F0F0F2] ring-1 ring-[#111111]/15' : 'hover:bg-[#F7F7F8]'
              }`}
            >
              <button
                type="button"
                onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                className="text-[#5F6368] hover:text-[#111111]"
              >
                {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-40" />}
              </button>

              <button
                type="button"
                onClick={() => onSelectLayer(layer.id)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#E5E5E7] bg-[#F2F2F3] p-0.5">
                  {layer.thumbnailDataUrl?.trim() || layer.imageDataUrl?.trim() ? (
                    <img
                      src={layer.thumbnailDataUrl?.trim() || layer.imageDataUrl?.trim()}
                      alt=""
                      className="h-full w-full object-contain"
                    />
                  ) : layer.type === 'solid' ? (
                    <div className="h-full w-full rounded-sm" style={{ backgroundColor: layer.solidColor ?? '#2c2f33' }} />
                  ) : layer.type === 'text' ? (
                    <Type className="h-3.5 w-3.5 text-[#111111]" />
                  ) : layer.type === 'adjustment' ? (
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#111111]" />
                  ) : (
                    <Layers className="h-3.5 w-3.5 text-[#5F6368]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium text-[#111111]">
                    {layer.name}
                  </div>
                  <div className="text-[11px] text-[#5F6368] tabular-nums">
                    {layer.aiLayerRole === 'background'
                      ? 'Reconstructed background'
                      : layer.aiLayerRole === 'object'
                      ? 'Transparent object layer'
                      : `${layer.blendMode} · ${layer.opacity}%`}
                    {layer.isLook ? ' · look' : ''}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onUpdateLayer(layer.id, { locked: !layer.locked })}
                aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                className="text-[#71717A] hover:text-[#111111]"
              >
                {layer.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5 opacity-35" />}
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom Stack Actions */}
      <div className="border-t border-[#E5E5E7] bg-white p-3 space-y-2">
        {onAiDecomposeLayers && (
          <button
            type="button"
            data-testid="ai-decompose-layers-btn"
            onClick={onAiDecomposeLayers}
            disabled={layers.length === 0 || isDecomposingLayers}
            className="h-9 w-full rounded-xl bg-[#111111] px-3 text-[12px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40 transition-colors"
          >
            {isDecomposingLayers
              ? decomposeStatus || 'Decomposing layers...'
              : 'AI Decompose Layers'}
          </button>
        )}
        {onAutoFillBackground && (
          <button
            type="button"
            onClick={onAutoFillBackground}
            disabled={layers.length === 0 || isDecomposingLayers}
            className="h-8 w-full rounded-xl border border-[#E5E5E7] bg-white text-[11.5px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors"
          >
            Quick Silhouette Cutouts
          </button>
        )}
        <button
          type="button"
          onClick={onFlattenLayers}
          disabled={layers.length === 0 || isDecomposingLayers}
          className="h-8 w-full rounded-xl border border-[#E5E5E7] bg-white text-[11.5px] font-medium text-[#52525B] hover:bg-[#F7F7F8] hover:text-[#111111] disabled:opacity-40 transition-colors"
        >
          Flatten Visible Layers
        </button>
      </div>
    </div>
  );
}
