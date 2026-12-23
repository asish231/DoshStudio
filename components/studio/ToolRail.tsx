/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React from 'react';
import type { StudioTool } from '@/lib/types';
import { ClayToolGlyph } from './ClayIcon';

interface ToolRailProps {
  activeTool: StudioTool;
  onSelectTool: (tool: StudioTool) => void;
}

const TOOL_GROUPS: Array<Array<{ id: StudioTool; label: string; shortcut: string }>> = [
  [
    { id: 'select', label: 'Select & Move', shortcut: 'V' },
    { id: 'marquee-rect', label: 'Rect Marquee', shortcut: 'M' },
    { id: 'marquee-ellipse', label: 'Ellipse Marquee', shortcut: 'L' },
    { id: 'lasso', label: 'Freehand Lasso', shortcut: 'F' },
    { id: 'magic-wand', label: 'Magic Wand', shortcut: 'W' },
    { id: 'sam-point', label: 'SoM Point Select', shortcut: 'S' },
  ],
  [
    { id: 'brush', label: 'Brush', shortcut: 'B' },
    { id: 'eraser', label: 'Eraser', shortcut: 'E' },
    { id: 'clone', label: 'Clone Stamp', shortcut: 'K' },
    { id: 'heal', label: 'Spot Heal', shortcut: 'J' },
    { id: 'dodge', label: 'Dodge / Burn', shortcut: 'O' },
    { id: 'fill', label: 'Solid Fill', shortcut: 'G' },
  ],
  [
    { id: 'shape-rect', label: 'Shape', shortcut: 'U' },
    { id: 'text', label: 'Text Layer', shortcut: 'T' },
    { id: 'crop', label: 'Crop Canvas', shortcut: 'C' },
    { id: 'pan', label: 'Pan View', shortcut: 'H' },
  ],
];

export default function ToolRail({ activeTool, onSelectTool }: ToolRailProps) {
  return (
    <aside
      aria-label="Editing tools"
      className="flex w-[54px] shrink-0 flex-col items-center overflow-y-auto border-r border-[#E5E5E7] bg-[#FAFAFB] py-2.5"
    >
      {TOOL_GROUPS.map((group, gIdx) => (
        <React.Fragment key={gIdx}>
          {gIdx > 0 && <div className="my-2 h-px w-6 bg-[#E5E5E7]" aria-hidden="true" />}
          <div className="flex flex-col items-center gap-1.5">
            {group.map((tool) => {
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  aria-label={`${tool.label} (${tool.shortcut})`}
                  aria-pressed={isActive}
                  title={`${tool.label} (${tool.shortcut})`}
                  className={`flex h-9 w-9 items-center justify-center rounded-[11px] ${
                    isActive ? 'clay-tile-active' : 'clay-tile text-[#27272A]'
                  }`}
                >
                  <ClayToolGlyph tool={tool.id} active={isActive} />
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </aside>
  );
}
