/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { decisionsAi, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  QUALITY_RUBRIC_LABELS,
  combineReviewVerdict,
  evaluateToolContract,
  type DecisionActionKind,
  type DecisionDetectedIssue,
  type DecisionRecommendedTool,
  type DecisionReviewAction,
} from '@/lib/decision-harness';
import type { ImageEditModelId, TextToImageModelId } from '@/lib/models';

export const runtime = 'nodejs';

type RouteRequestBody = {
  mode: 'route';
  prompt: string;
  hasCanvasImage?: boolean;
  hasReferenceImage?: boolean;
  hasSelectedSegment?: boolean;
  selectedSegmentNames?: string[];
  userConfirmedStyle?: boolean;
  recentContext?: string;
};

type ReviewRequestBody = {
  mode: 'review';
  prompt: string;
  previousImageUrl?: string;
  newImageUrl: string;
  isEdit?: boolean;
  protectedSSIM?: number;
  iteration?: number;
  maxIterations?: number;
};

type ContractCheckRequestBody = {
  mode: 'contract_check';
  prompt: string;
  requirements: Array<{
    id: string;
    label: string;
    strategy?: string;
    targetSegment?: string;
    artifactPrompt?: string;
  }>;
  hasCanvasImage?: boolean;
  hasSelectedSegment?: boolean;
  selectedSegmentNames?: string[];
};

async function resolveImageForDecision(
  rawUrl: string
): Promise<{ base64: string; mimeType: string } | null> {
  const parsed = parseDataUrl(rawUrl);
  if (parsed) return parsed;
  if (!/^https:\/\//i.test(rawUrl)) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  const allowedRemote =
    host.endsWith('.fal.media') ||
    host === 'fal.media' ||
    host.endsWith('.fal.run') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.fotographer.ai');
  if (!allowedRemote) {
    return null;
  }
  const res = await fetch(parsedUrl.toString(), { redirect: 'error' });
  if (!res.ok) return null;
  const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(contentType)) {
    return null;
  }
  const arr = await res.arrayBuffer();
  if (arr.byteLength === 0 || arr.byteLength > 12 * 1024 * 1024) return null;
  return {
    base64: Buffer.from(arr).toString('base64'),
    mimeType: contentType,
  };
}

export async function POST(req: NextRequest) {
  try {
    if (!isGeminiKeyConfigured()) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' },
        { status: 503 }
      );
    }

    const body = (await req.json()) as
      | RouteRequestBody
      | ReviewRequestBody
      | ContractCheckRequestBody;

    if (body.mode === 'contract_check') {
      const reqs = Array.isArray(body.requirements) ? body.requirements.slice(0, 6) : [];
      if (reqs.length === 0) {
        return NextResponse.json({ error: 'At least one requirement is required.' }, { status: 400 });
      }
      const evaluations = await Promise.all(
        reqs.map(async (item) => {
          const evalRes = await decisionsAi.decisions.create({
            model: 'gemini-decision-2',
            input: [
              {
                type: 'text',
                text: JSON.stringify({
                  fullUserPrompt: body.prompt,
                  requirement: item.label,
                  proposedStrategy: item.strategy ?? null,
                  targetSegment: item.targetSegment ?? null,
                  hasCanvasImage: Boolean(body.hasCanvasImage),
                  selectedSegmentNames: body.selectedSegmentNames ?? [],
                }),
              },
            ],
            questions: {
              best_strategy: {
                type: 'choice',
                instructions:
                  'Choose the cleanest, most controllable strategy to execute this single atomic requirement without unnecessarily regenerating the entire image.',
                criteria: {
                  manual_surgical:
                    'Zero-cost non-generative adjustment (recolor, relight, grayscale, vignette, remove object, auto-segment).',
                  generate_layer_artifact:
                    'Adding a new distinct object/element/prop — generate it as a separate transparent layer artifact and composite onto the canvas.',
                  segment_inpaint:
                    'Changing an existing object/clothing/region strictly in-place at its exact segment bounds using a masked crop.',
                  global_edit:
                    'Whole-scene lighting/atmosphere/composition change that truly affects the entire frame.',
                },
              },
              is_clear_enough: {
                type: 'noul',
                instructions: 'Is this single requirement specific enough to execute right away?',
                criteria: {
                  true_description: 'Concrete object, color, location, or visual change.',
                  false_description: 'Vague or missing key detail.',
                },
              },
            },
          });
          const ans = evalRes.answers;
          const strat = ans?.best_strategy;
          const clear = ans?.is_clear_enough;
          const chosenStrategy =
            strat?.type === 'choice'
              ? (strat.choice as
                  | 'manual_surgical'
                  | 'generate_layer_artifact'
                  | 'segment_inpaint'
                  | 'global_edit')
              : 'segment_inpaint';
          const clearProb = clear?.type === 'noul' ? clear.noul : 0.7;
          return {
            id: item.id,
            label: item.label,
            strategy: chosenStrategy,
            targetSegment: item.targetSegment,
            artifactPrompt: item.artifactPrompt,
            satisfied: clearProb >= 0.45,
            status: 'pending' as const,
            note:
              strat?.type === 'choice'
                ? `Decision 2 → ${chosenStrategy.replace(/_/g, ' ')} (${Math.round(strat.confidence * 100)}%)`
                : 'Validated',
          };
        })
      );
      return NextResponse.json({ requirements: evaluations });
    }

    if (body.mode === 'review') {
      const newParsed = await resolveImageForDecision(body.newImageUrl ?? '');
      if (!newParsed) {
        return NextResponse.json(
          { error: 'A valid PNG/JPEG/WebP data URL or HTTPS image URL is required for review.' },
          { status: 400 }
        );
      }
      const prevParsed = body.previousImageUrl
        ? await resolveImageForDecision(body.previousImageUrl)
        : null;
      const isEdit = Boolean(body.isEdit && prevParsed);

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mime_type: string; resolution: 'low' | 'medium' }
      > = [
        {
          type: 'text',
          text: JSON.stringify({
            task: 'Evaluate the newly generated/edited image against the user request and previous image (if provided).',
            userRequest: body.prompt,
            isEdit,
            protectedSSIM: body.protectedSSIM ?? null,
          }) + '\n',
        },
      ];

      if (prevParsed) {
        inputBlocks.push(
          { type: 'text', text: 'PREVIOUS IMAGE (before edit):\n' },
          {
            type: 'image',
            data: prevParsed.base64,
            mime_type: prevParsed.mimeType,
            resolution: 'low',
          }
        );
      }

      inputBlocks.push(
        { type: 'text', text: '\nNEW IMAGE (after generation/edit):\n' },
        {
          type: 'image',
          data: newParsed.base64,
          mime_type: newParsed.mimeType,
          resolution: 'low',
        }
      );

      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: inputBlocks,
        questions: {
          meets_request: {
            type: 'noul',
            instructions: 'Does the new image accurately satisfy the user request with intentional, clean visual quality?',
            criteria: {
              true_description: 'Requested subject, color, edit, or style is clearly visible and accurate.',
              false_description: 'Missing requested changes, wrong subject, muddy colors, or major defects.',
            },
          },
          identity_preserved: {
            type: 'noul',
            instructions: isEdit
              ? 'Are the primary subject identity, face, hair structure, and body posture preserved compared to the previous image?'
              : 'Is the primary subject anatomy, face, and proportions coherent and natural with no warping?',
            criteria: {
              true_description: 'Face, pose, and proportions look consistent and natural.',
              false_description: 'Face changed, distorted anatomy, extra limbs, or posture drifted.',
            },
          },
          quality_score: {
            type: 'score',
            instructions: 'Rate the overall visual craft and clarity of the new image from broken to magazine-grade.',
            criteria: [...QUALITY_RUBRIC_LABELS],
          },
          detected_issue: {
            type: 'choice',
            instructions: 'What is the single biggest issue in the new image, if any?',
            criteria: {
              none: 'Clean output with no significant visual flaw.',
              identity_drift: 'Face, identity, or body pose shifted unnaturally from the previous image.',
              prompt_mismatch: 'Key requested object, color, or instruction was missed or wrong.',
              artifacts_blur: 'Blurry regions, distorted anatomy, weird text, or generative artifacts.',
              bad_lighting_color: 'Muddy color cast, flat exposure, or unrequested purple/neon gradient.',
              unwanted_background_change: 'Background was altered unintentionally when only part of the image should change.',
            },
          },
          next_action: {
            type: 'choice',
            instructions: 'What is the smartest next step for the editing agent?',
            criteria: {
              accept: 'Output meets quality and prompt requirements; accept it.',
              surgical_crop_edit: 'Only a specific region failed; crop/isolate that part and run a targeted edit.',
              revert_and_retry: 'Major mismatch or artifacts; revert to the previous version and retry with refined prompt.',
              switch_manual_tool: 'Lighting, tint, or identity drift is better fixed non-generatively with manual overlays.',
              ask_user: 'Intent is ambiguous and needs user confirmation.',
            },
          },
        },
      });

      const answers = result.answers;
      if (!answers) {
        return NextResponse.json(
          { error: 'Decisions API returned no answers.', feedback: result.prompt_feedback ?? null },
          { status: 502 }
        );
      }

      const meetsAns = answers.meets_request;
      const idAns = answers.identity_preserved;
      const qualAns = answers.quality_score;
      const issueAns = answers.detected_issue;
      const nextAns = answers.next_action;

      const verdict = combineReviewVerdict({
        meetsRequestProb: meetsAns?.type === 'noul' ? meetsAns.noul : 0.5,
        identityProb: idAns?.type === 'noul' ? idAns.noul : 0.5,
        qualityScore: qualAns?.type === 'score' ? qualAns.score : 2,
        detectedIssue: (issueAns?.type === 'choice'
          ? issueAns.choice
          : 'none') as DecisionDetectedIssue,
        issueConfidence: issueAns?.type === 'choice' ? issueAns.confidence : 0.5,
        modelNextAction: (nextAns?.type === 'choice'
          ? nextAns.choice
          : 'ask_user') as DecisionReviewAction,
        nextActionConfidence: nextAns?.type === 'choice' ? nextAns.confidence : 0.5,
        isEdit,
        protectedSSIM: body.protectedSSIM,
        iteration: body.iteration ?? 1,
        maxIterations: body.maxIterations ?? 3,
      });

      return NextResponse.json({ verdict });
    }

    // Mode: 'route' (Pre-flight Decision 2 Tool Contract)
    const prompt = (body.prompt ?? '').trim();
    if (!prompt) {
      return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });
    }

    const contextPayload = {
      prompt,
      hasCanvasImage: Boolean(body.hasCanvasImage),
      hasReferenceImage: Boolean(body.hasReferenceImage),
      hasSelectedSegment: Boolean(body.hasSelectedSegment),
      selectedSegmentNames: body.selectedSegmentNames ?? [],
      userConfirmedStyle: Boolean(body.userConfirmedStyle),
      recentContext: (body.recentContext ?? '').slice(-800),
    };

    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-2',
      input: [
        {
          type: 'text',
          text: `Studio routing context:\n${JSON.stringify(contextPayload)}`,
        },
      ],
      questions: {
        needs_tool: {
          type: 'noul',
          instructions:
            'Does the user request require executing an editing tool, web reference research, or image generation instead of only sending a brief chat reply?',
          criteria: {
            true_description: 'Wants to create, edit, recolor, remove, segment, relight, or research visual styles for an image.',
            false_description: 'Pure greeting, general question, explanation, or casual chat.',
          },
        },
        action_kind: {
          type: 'choice',
          instructions:
            'Pick the single best, cheapest capable action for this request given the studio context.',
          criteria: {
            chat_reply: 'Pure conversational response without modifying or generating an image.',
            ask_clarifying_details: 'Prompt is vague, half-finished, or missing key visual details (like "make it better", "edit this", "cool car") — ask 2–3 concise questions before editing.',
            ask_style_with_refs: 'User wants to generate a new image with NO reference image and NO confirmed style yet — research references first and ask which style they want.',
            manual_surgical_tool: 'Zero-cost non-generative edit (solid color tint, remove object, relight overlay, grayscale/color grade, background remove, auto-segment) on an existing canvas image.',
            segment_image_edit: 'Localized or instruction-driven generative edit on an existing canvas image.',
            text_to_image: 'Generate a brand new image immediately because the user attached a reference image OR explicitly confirmed a style choice.',
          },
        },
        is_underspecified: {
          type: 'noul',
          instructions:
            'Is this request too vague, incomplete, or half-finished to safely execute an edit or generation without asking the user clarifying details first?',
          criteria: {
            true_description: 'Short vague command missing concrete subject, color, style, or target (e.g. "make it better", "add something", "cool image", "fix this").',
            false_description: 'Clear specific instruction, greeting, question, or direct confirmation of a style option.',
          },
        },
        should_search_references: {
          type: 'noul',
          instructions:
            'Should the assistant use web search to study visual/style references before presenting style ideas or generating?',
          criteria: {
            true_description: 'No reference image was provided and the request involves visual design, photography, art style, fashion, product shoot, or branding.',
            false_description: 'Simple manual tweak, existing image edit, or user already supplied reference images.',
          },
        },
        needs_multi_agent: {
          type: 'noul',
          instructions:
            'Is this a complex multi-part creative request that benefits from multi-agent coordination (researcher, planner, surgical editor, QA critic)?',
          criteria: {
            true_description: 'Involves multiple segments, style research + generation + refinement, or multi-step editing.',
            false_description: 'Single quick adjustment, question, or simple one-step operation.',
          },
        },
        cost_tier: {
          type: 'score',
          instructions: 'Estimate the compute/generation cost required to fulfill this request properly.',
          criteria: [
            'Chat reply or asking clarifying style question only',
            'Zero-cost non-generative manual or surgical tool',
            'Low-cost masked or segment-level image edit',
            'Full text-to-image generation plus verification loop',
          ],
        },
        recommended_tool: {
          type: 'choice',
          instructions: 'Which specific tool category best matches the request?',
          criteria: {
            none: 'No image tool needed yet (chat or ask style first).',
            recolor_segment: 'Recolor a selected segment with solid color preserving shading.',
            remove_segment: 'Remove an object/segment via classical fill.',
            remove_background: 'Remove background preserving subject silhouette.',
            relight_image: 'Apply directional soft-light overlay preserving face.',
            color_grade: 'Apply grayscale or non-destructive color look.',
            auto_segment: 'Detect and segment image parts into silhouette layers.',
            image_edit: 'Generative edit on an existing image.',
            text_to_image: 'Generate a new image from scratch.',
          },
        },
        recommended_t2i_model: {
          type: 'choice',
          instructions: 'If text-to-image generation is needed, which model best matches the prompt?',
          criteria: {
            'google/nano-banana-2.1': 'Crisp intentional colors, editorial photography, graphic composition.',
            'openai/gpt-image-2': 'Prompt-faithful photorealism, complex text-in-image, intricate scenes.',
            'fal-ai/flux/schnell': 'Quick rough draft or rapid ideation explicitly requested as fast.',
            'fal-ai/flux/dev': 'Balanced high-detail stylized artwork or illustration.',
          },
        },
        recommended_edit_model: {
          type: 'choice',
          instructions: 'If image editing is needed, which editing model best matches the request?',
          criteria: {
            'google/nano-banana-2.1/edit': 'Identity-aware surgical edits, clothing/color changes, portraits.',
            'openai/gpt-image-2/edit': 'Complex instruction-driven scene edits or inserting new objects/text.',
          },
        },
      },
    });

    const answers = result.answers;
    if (!answers) {
      return NextResponse.json(
        { error: 'Decisions API returned no answers.', feedback: result.prompt_feedback ?? null },
        { status: 502 }
      );
    }

    const needsToolAns = answers.needs_tool;
    const actionAns = answers.action_kind;
    const underAns = answers.is_underspecified;
    const searchAns = answers.should_search_references;
    const multiAns = answers.needs_multi_agent;
    const costAns = answers.cost_tier;
    const toolAns = answers.recommended_tool;
    const t2iAns = answers.recommended_t2i_model;
    const editAns = answers.recommended_edit_model;

    const decision = evaluateToolContract({
      hasCanvasImage: Boolean(body.hasCanvasImage),
      hasReferenceImage: Boolean(body.hasReferenceImage),
      hasSelectedSegment: Boolean(body.hasSelectedSegment),
      userConfirmedStyle: Boolean(body.userConfirmedStyle),
      prompt,
      needsToolProb: needsToolAns?.type === 'noul' ? needsToolAns.noul : 0.5,
      rawActionKind: (actionAns?.type === 'choice'
        ? actionAns.choice
        : 'chat_reply') as DecisionActionKind,
      actionConfidence: actionAns?.type === 'choice' ? actionAns.confidence : 0.5,
      actionProbabilities: actionAns?.type === 'choice' ? actionAns.probabilities : {},
      underspecifiedProb: underAns?.type === 'noul' ? underAns.noul : 0,
      searchProb: searchAns?.type === 'noul' ? searchAns.noul : 0,
      multiAgentProb: multiAns?.type === 'noul' ? multiAns.noul : 0,
      costScore: costAns?.type === 'score' ? costAns.score : 0,
      recommendedTool: (toolAns?.type === 'choice'
        ? toolAns.choice
        : 'none') as DecisionRecommendedTool,
      recommendedT2iModel: (t2iAns?.type === 'choice'
        ? t2iAns.choice
        : 'google/nano-banana-2.1') as TextToImageModelId,
      recommendedEditModel: (editAns?.type === 'choice'
        ? editAns.choice
        : 'google/nano-banana-2.1/edit') as ImageEditModelId,
    });

    return NextResponse.json({ decision });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Decision evaluation failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
