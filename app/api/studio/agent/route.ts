import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured } from '@/lib/gemini';
import { validateSolidColorRule } from '@/lib/blend-and-color';
import { MCP_TOOL_REGISTRY } from '@/lib/mcp-tools';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      instruction?: string;
      selectedSegments?: string[];
      availableSegments?: Array<{ id: string; name: string; protected: boolean }>;
      allowGradient?: boolean;
    };

    const instruction = (body.instruction ?? '').trim();
    if (!instruction) {
      return NextResponse.json({ error: 'Instruction is required.' }, { status: 400 });
    }

    const colorRule = validateSolidColorRule(instruction, Boolean(body.allowGradient));
    if (!colorRule.passed) {
      return NextResponse.json({
        decision: 'rejected',
        reason: colorRule.reason,
        toolCalls: [],
      });
    }

    if (!isGeminiKeyConfigured()) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' },
        { status: 503 }
      );
    }

    const compactTools = MCP_TOOL_REGISTRY.slice(0, 48).map((tool) => ({
      name: tool.name,
      tier: tool.tier,
      description: tool.description,
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: [
        'You are the Dodo studio surgical editing planner.',
        'Always prefer non-generative manual tools (tier: "manual") first, then masked segment edits (tier: "segment_gen"), and full regeneration (tier: "full_gen") only as a last resort.',
        'Protect face, posture, and identity by default.',
        'Enforce solid intentional colors rather than muddy gradients or purple glow.',
        'Return a JSON object with a concise rationale and 1 to 3 concrete toolCalls referencing the available tool names.',
      ].join(' '),
      input: JSON.stringify({
        instruction,
        selectedSegments: body.selectedSegments ?? [],
        availableSegments: body.availableSegments ?? [],
        tools: compactTools,
      }),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            rationale: { type: 'string' },
            toolCalls: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  toolName: { type: 'string' },
                  tier: { type: 'string', enum: ['manual', 'segment_gen', 'full_gen'] },
                  argsJson: { type: 'string' },
                },
                required: ['toolName', 'tier', 'argsJson'],
              },
            },
          },
          required: ['rationale', 'toolCalls'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() ?? '{"rationale":"","toolCalls":[]}') as {
      rationale: string;
      toolCalls: Array<{ toolName: string; tier: 'manual' | 'segment_gen' | 'full_gen'; argsJson: string }>;
    };

    return NextResponse.json({
      decision: 'planned',
      rationale: parsed.rationale,
      toolCalls: parsed.toolCalls.map((c) => {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(c.argsJson) as Record<string, unknown>;
        } catch {
          args = {};
        }
        return { toolName: c.toolName, tier: c.tier, args };
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Agent planning failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
