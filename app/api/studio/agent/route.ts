/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured } from '@/lib/gemini';
import { validateSolidColorRule } from '@/lib/blend-and-color';
import {
  normalizeLlmProviderPreference,
  type LlmProviderPreference,
} from '@/lib/llm-providers';
import {
  CODEX_AGENT_OUTPUT_SCHEMA,
  extractJsonBlock,
  getProviderAvailability,
  runWithProviderFallback,
  sanitizeSecretError,
} from '@/lib/server-llm';
import { MCP_TOOL_REGISTRY } from '@/lib/mcp-tools';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: {
    instruction?: string;
    selectedSegments?: string[];
    availableSegments?: Array<{ id: string; name: string; protected: boolean }>;
    availableLayers?: Array<{ id: string; name: string; type: string; aiLayerRole?: string; visible: boolean }>;
    activeTool?: string;
    allowGradient?: boolean;
    llmProvider?: LlmProviderPreference;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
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

    const avail = getProviderAvailability();
    if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
      return NextResponse.json(
        {
          error:
            'No LLM provider is available. Install Codex CLI, configure asi-one in ~/.config/opencode/opencode.json, or set GEMINI_API_KEY as fallback.',
        },
        { status: 503 }
      );
    }

    const executableStudioTools = [
      { name: 'set_layer_shadow', tier: 'manual', description: 'Enable/configure drop shadow on a layer. args: {"layerName":string,"enabled":boolean,"blur":number,"offsetX":number,"offsetY":number,"opacity":number,"color":"#000000"}' },
      { name: 'set_layer_adjustments', tier: 'manual', description: 'Adjust brightness/contrast/saturation/blur on ONE specific layer. args: {"layerName":string,"brightness":-100..100,"contrast":-100..100,"saturation":-100..100,"blur":0..20}' },
      { name: 'set_layer_opacity', tier: 'manual', description: 'Set opacity (0-100) on a layer. args: {"layerName":string,"opacity":number}' },
      { name: 'set_layer_blend_mode', tier: 'manual', description: 'Set blendMode on a layer. args: {"layerName":string,"blendMode":string}' },
      { name: 'set_layer_visibility', tier: 'manual', description: 'Show/hide a layer. args: {"layerName":string,"visible":boolean}' },
      { name: 'add_text_layer', tier: 'manual', description: 'Add a styled text layer on canvas. args: {"text":string,"size":number,"bold":boolean,"italic":boolean,"color":"#111111","shadow":boolean,"align":"left"|"center"|"right"}' },
      { name: 'set_global_adjustments', tier: 'manual', description: 'Adjust overall canvas color/tone. args: {"brightness":number,"contrast":number,"exposure":number,"saturation":number,"temperature":number,"vignette":number,"grain":number,"grayscale":boolean}' },
      { name: 'smart_crop', tier: 'manual', description: 'Run AI smart crop on canvas. args: {"aspectRatio":"free"|"1:1"|"16:9"|"4:3"|"3:4"|"9:16"}' },
    ];
    const compactTools = [
      ...executableStudioTools,
      ...MCP_TOOL_REGISTRY.slice(0, 32).map((tool) => ({
        name: tool.name,
        tier: tool.tier,
        description: tool.description,
      })),
    ];

    const systemInstruction = [
      'You are the Dodo studio surgical editing planner.',
      'Always prefer non-generative manual tools (tier: "manual") first, then masked segment edits (tier: "segment_gen"), and full regeneration (tier: "full_gen") only as a last resort.',
      'Use set_layer_shadow / set_layer_adjustments / add_text_layer / set_global_adjustments / smart_crop directly when the user asks for those edits.',
      'Protect face, posture, and identity by default.',
      'Enforce solid intentional colors rather than muddy gradients or purple glow.',
      'Return ONLY a valid JSON object matching {"rationale":string,"toolCalls":[{"toolName":string,"tier":"manual"|"segment_gen"|"full_gen","argsJson":string}]} with 1 to 3 concrete toolCalls referencing the available tool names.',
    ].join(' ');

    const userInput = JSON.stringify({
      instruction,
      activeTool: body.activeTool ?? 'select',
      selectedSegments: body.selectedSegments ?? [],
      availableSegments: body.availableSegments ?? [],
      availableLayers: body.availableLayers ?? [],
      tools: compactTools,
    });

    const result = await runWithProviderFallback({
      options: {
        task: 'agent',
        preference: normalizeLlmProviderPreference(body.llmProvider),
        systemInstruction,
        prompt: userInput,
        reasoningLevel: 'low',
        outputSchema: CODEX_AGENT_OUTPUT_SCHEMA,
        maxTokens: 1600,
        signal: req.signal,
      },
      stream: false,
      responseFormatJson: true,
      geminiRunner: async () => {
        if (!isGeminiKeyConfigured()) {
          throw new Error('GEMINI_API_KEY is not configured.');
        }
        const interaction = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          system_instruction: systemInstruction,
          input: userInput,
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
        return {
          text: interaction.output_text?.trim() ?? '{"rationale":"","toolCalls":[]}',
          thinkingText: '',
          sources: [],
          model: 'gemini-3.5-flash-lite',
        };
      },
    });

    const rawJson = extractJsonBlock(result.text) || '{"rationale":"","toolCalls":[]}';
    let parsed: {
      rationale?: string;
      toolCalls?: Array<{
        toolName?: string;
        tier?: 'manual' | 'segment_gen' | 'full_gen';
        argsJson?: string;
        args?: Record<string, unknown>;
      }>;
    } = {};
    try {
      const direct = JSON.parse(rawJson) as unknown;
      if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
        parsed = direct as typeof parsed;
      }
    } catch {
      const objStart = rawJson.indexOf('{');
      const objEnd = rawJson.lastIndexOf('}');
      if (objStart !== -1 && objEnd > objStart) {
        const sliced = JSON.parse(rawJson.slice(objStart, objEnd + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          parsed = sliced as typeof parsed;
        }
      }
    }

    const safeToolCalls = Array.isArray(parsed.toolCalls) ? parsed.toolCalls : [];

    return NextResponse.json({
      decision: 'planned',
      rationale: typeof parsed.rationale === 'string' ? parsed.rationale : '',
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
      toolCalls: safeToolCalls
        .filter((c) => c && typeof c.toolName === 'string' && c.toolName.trim())
        .map((c) => {
          let args: Record<string, unknown> = {};
          if (c.args && typeof c.args === 'object' && !Array.isArray(c.args)) {
            args = c.args;
          } else if (typeof c.argsJson === 'string') {
            try {
              const parsedArgs = JSON.parse(c.argsJson) as unknown;
              if (parsedArgs && typeof parsedArgs === 'object' && !Array.isArray(parsedArgs)) {
                args = parsedArgs as Record<string, unknown>;
              }
            } catch {
              args = {};
            }
          }
          const tier =
            c.tier === 'manual' || c.tier === 'segment_gen' || c.tier === 'full_gen'
              ? c.tier
              : 'manual';
          return { toolName: c.toolName!.trim(), tier, args };
        }),
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'Agent planning cancelled.' }, { status: 499 });
    }
    const message = sanitizeSecretError(
      err instanceof Error ? err.message : 'Agent planning failed.'
    );
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
