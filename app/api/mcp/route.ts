import { NextResponse } from 'next/server';
import { MCP_TOOL_REGISTRY, getToolsByPriority } from '@/lib/mcp-tools';
import { IMAGE_EDIT_MODELS, TEXT_TO_IMAGE_MODELS } from '@/lib/models';

export async function GET() {
  const priority = getToolsByPriority();
  return NextResponse.json({
    protocol: 'mcp/1.0',
    server: 'dodo-studio',
    totalTools: MCP_TOOL_REGISTRY.length,
    priorityOrder: ['manual', 'segment_gen', 'full_gen'],
    models: {
      textToImage: TEXT_TO_IMAGE_MODELS,
      imageEdit: IMAGE_EDIT_MODELS,
    },
    counts: {
      manual: priority.manual.length,
      segment_gen: priority.segment_gen.length,
      full_gen: priority.full_gen.length,
    },
    tools: MCP_TOOL_REGISTRY,
  });
}
