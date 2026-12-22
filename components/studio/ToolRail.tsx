'use client';

import React from 'react';
import {
  MousePointer2,
  SquareDashed,
  CircleDashed,
  Lasso,
  Wand2,
  Crosshair,
  Paintbrush,
  Eraser,
  Stamp,
  Bandage,
  SunMedium,
  PaintBucket,
  Square,
  Type,
  Crop,
  Hand,
} from 'lucide-react';
import type { StudioTool } from '@/lib/types';

interface ToolRailProps {
  activeTool: StudioTool;
  onSelectTool: (tool: StudioTool) => void;
}

const TOOL_GROUPS: Array<Array<{ id: StudioTool; label: string; shortcut: string; icon: React.ComponentType<{ className?: string }> }>> = [
  [
    { id: 'select', label: 'Select & Move', shortcut: 'V', icon: MousePointer2 },
    { id: 'marquee-rect', label: 'Rect Marquee', shortcut: 'M', icon: SquareDashed },
    { id: 'marquee-ellipse', label: 'Ellipse Marquee', shortcut: 'L', icon: CircleDashed },
    { id: 'lasso', label: 'Freehand Lasso', shortcut: 'F', icon: Lasso },
    { id: 'magic-wand', label: 'Magic Wand', shortcut: 'W', icon: Wand2 },
    { id: 'sam-point', label: 'SAM Point Select', shortcut: 'S', icon: Crosshair },
  ],
  [
    { id: 'brush', label: 'Brush', shortcut: 'B', icon: Paintbrush },
    { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
    { id: 'clone', label: 'Clone Stamp', shortcut: 'K', icon: Stamp },
    { id: 'heal', label: 'Spot Heal', shortcut: 'J', icon: Bandage },
    { id: 'dodge', label: 'Dodge / Burn', shortcut: 'O', icon: SunMedium },
    { id: 'fill', label: 'Solid Fill', shortcut: 'G', icon: PaintBucket },
  ],
  [
    { id: 'shape-rect', label: 'Shape', shortcut: 'U', icon: Square },
    { id: 'text', label: 'Text Layer', shortcut: 'T', icon: Type },
    { id: 'crop', label: 'Crop Canvas', shortcut: 'C', icon: Crop },
    { id: 'pan', label: 'Pan View', shortcut: 'H', icon: Hand },
  ],
];

export default function ToolRail({ activeTool, onSelectTool }: ToolRailProps) {
  return (
    <aside
      aria-label="Editing tools"
      className="flex w-[48px] shrink-0 flex-col items-center border-r border-[#E5E5E7] bg-white py-2.5 overflow-y-auto"
    >
      {TOOL_GROUPS.map((group, gIdx) => (
        <React.Fragment key={gIdx}>
          {gIdx > 0 && <div className="my-2 h-px w-6 bg-[#E5E5E7]" aria-hidden="true" />}
          <div className="flex flex-col items-center gap-1">
            {group.map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  aria-label={`${tool.label} (${tool.shortcut})`}
                  aria-pressed={isActive}
                  title={`${tool.label} (${tool.shortcut})`}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    isActive
                      ? 'bg-[#111111] text-white'
                      : 'text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]'
                  }`}
                >
                  <Icon className="h-[17px] w-[17px]" />
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </aside>
  );
}
