/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { decisionsAi, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  QUALITY_RUBRIC_LABELS,
  allowsExplicitDuplicates,
  combineArtifactReverifyVerdict,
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
  studioContext?: Record<string, unknown>;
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
  activeContract?: string[];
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

type WorldReviewRequestBody = {
  mode: 'world_review';
  masterImageUrl: string;
  candidateImageUrl: string;
  settingName: string;
  architecture: string;
  lightingLock: string;
  entities: Array<{ name: string; role?: string; identityNotes: string; worldPosition: string }>;
  contractRules: string[];
  cameraLabel: string;
  cameraPlacement: string;
  allowDuplicates?: boolean;
};

type ArtifactReverifyRequestBody = {
  mode: 'artifact_reverify';
  artifactImageUrl: string;
  sceneContextImageUrl?: string;
  artifactLabel: string;
  prompt: string;
  activeContract?: string[];
  existingEntities?: string[];
  allowDuplicates?: boolean;
};

type MaskVerifyRequestBody = {
  mode: 'mask_verify';
  originalImageUrl: string;
  overlayImageUrl: string;
  targetName: string;
};

type SelectionReasonRequestBody = {
  mode: 'selection_reason';
  originalImageUrl: string;
  overlayImageUrl: string;
  targetName: string;
  targetCategory?: string;
  userPrompt: string;
  allSegmentNames?: string[];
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
      | ContractCheckRequestBody
      | WorldReviewRequestBody
      | ArtifactReverifyRequestBody
      | MaskVerifyRequestBody
      | SelectionReasonRequestBody;

    if (body.mode === 'selection_reason') {
      const [origParsed, overlayParsed] = await Promise.all([
        resolveImageForDecision(body.originalImageUrl ?? ''),
        resolveImageForDecision(body.overlayImageUrl ?? ''),
      ]);
      if (!origParsed || !overlayParsed) {
        return NextResponse.json(
          { error: 'Valid original and overlay images are required for selection reasoning.' },
          { status: 400 }
        );
      }
      const targetName = (body.targetName ?? 'selected region').trim().slice(0, 100);
      const userPrompt = (body.userPrompt ?? '').trim().slice(0, 400);
      const siblingList = (body.allSegmentNames ?? [])
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(0, 14)
        .join(', ');

      const res = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: [
          {
            type: 'text',
            text: `Image 1 is the FULL clean scene. Image 2 shows the currently selected mask "${targetName}" (${body.targetCategory ?? 'object'}) tinted light cyan over the scene. Other known segments: ${siblingList || 'none'}. User edit request: "${userPrompt}". Reason carefully about what is REALLY highlighted versus what the user wants edited.`,
          },
          { type: 'image', data: origParsed.base64, mime_type: origParsed.mimeType, resolution: 'medium' },
          { type: 'image', data: overlayParsed.base64, mime_type: overlayParsed.mimeType, resolution: 'medium' },
        ],
        questions: {
          matches_user_intent: {
            type: 'noul',
            instructions: `Does the cyan highlighted region accurately represent the exact object the user intends to edit for "${userPrompt}"?`,
            criteria: {
              true_description: 'The highlighted pixels match the intended target object.',
              false_description: 'The highlighted mask is the wrong object, mostly background, or severely corrupted.',
            },
          },
          has_unwanted_spill: {
            type: 'noul',
            instructions: 'Does the cyan highlight accidentally include non-target things that should NOT be edited (e.g. head/face, hands, concrete wall, floor, background, watch, shoes, or another garment)?',
            criteria: {
              true_description: 'Noticeable non-target pixels are inside the cyan mask.',
              false_description: 'Only the target object is inside the cyan mask.',
            },
          },
          missing_target_part: {
            type: 'noul',
            instructions: 'Is an essential part of the intended object missing from the cyan highlight (e.g. missing head/face on a person, missing sleeve/collar on a jacket, missing shoe)?',
            criteria: {
              true_description: 'Clear visible part of the target is unmasked.',
              false_description: 'Full target is covered.',
            },
          },
          edit_strategy: {
            type: 'choice',
            instructions: 'How should the AI execute this edit safely and accurately given the full picture vs the highlighted selection?',
            criteria: {
              safe_in_place: 'Selection is accurate; run normal masked edit in-place.',
              in_place_strict_guard: 'Selection is usable with minor edge/overlap; run masked edit with strict full-scene keep-unchanged rules.',
              full_scene_edit_guided: 'Selection spills onto wrong objects (e.g. background/hands/head) or misses key parts; edit using the FULL clean picture with explicit semantic target targeting instead of blind mask cropping.',
            },
          },
        },
      });
      const ans = res.answers;
      const noul = (k: string, fb = 0.5) => (ans?.[k]?.type === 'noul' ? ans[k].noul : fb);
      const matchesIntentProb = noul('matches_user_intent');
      const unwantedSpillProb = noul('has_unwanted_spill');
      const missingPartProb = noul('missing_target_part');
      const strategy = (
        ans?.edit_strategy?.type === 'choice' ? ans.edit_strategy.choice : 'in_place_strict_guard'
      ) as 'safe_in_place' | 'in_place_strict_guard' | 'full_scene_edit_guided';

      const useFullSceneGuided =
        strategy === 'full_scene_edit_guided' ||
        matchesIntentProb < 0.45 ||
        (unwantedSpillProb >= 0.72 && missingPartProb >= 0.55);

      const notes: string[] = [];
      if (unwantedSpillProb >= 0.55) {
        notes.push(
          `SELECTION AUDIT WARNING: The cyan highlight includes accidental spill pixels outside "${targetName}". Strictly preserve any spilled non-target elements (head/face, hands, skin, watch, shoes, concrete wall, floor, background) unchanged.`
        );
      }
      if (missingPartProb >= 0.55) {
        notes.push(
          `SELECTION AUDIT WARNING: Part of "${targetName}" is missing from the rough mask. Use the full clean reference image to edit the COMPLETE physical "${targetName}" (never chop off the head, collar, sleeve, or shoe).`
        );
      }
      if (matchesIntentProb < 0.45) {
        notes.push(
          `SELECTION MISMATCH: Do NOT blindly trust the raw mask shape; locate the exact real "${targetName}" / object requested in "${userPrompt}" using the full clean scene.`
        );
      }

      return NextResponse.json({
        selectionVerdict: {
          matchesIntentProb,
          unwantedSpillProb,
          missingPartProb,
          strategy: useFullSceneGuided ? 'full_scene_edit_guided' : strategy,
          reasoningSummary: `Intent ${Math.round(matchesIntentProb * 100)}% · Spill ${Math.round(unwantedSpillProb * 100)}% · Missing ${Math.round(missingPartProb * 100)}% → ${useFullSceneGuided ? 'Full-scene guided edit' : 'Masked in-place edit'}`,
          guardInstruction: notes.join(' '),
        },
      });
    }

    if (body.mode === 'mask_verify') {
      const [origParsed, overlayParsed] = await Promise.all([
        resolveImageForDecision(body.originalImageUrl ?? ''),
        resolveImageForDecision(body.overlayImageUrl ?? ''),
      ]);
      if (!origParsed || !overlayParsed) {
        return NextResponse.json(
          { error: 'Valid original and overlay images are required for mask verification.' },
          { status: 400 }
        );
      }
      const targetName = (body.targetName ?? 'target object').trim().slice(0, 100);
      const res = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: [
          {
            type: 'text',
            text: `Image 1 is the clean original image. Image 2 overlays the proposed segmentation mask for "${targetName}" in light translucent cyan with a 1px white boundary line (the 1px white line is just the border marker, NOT bleed). Inspect carefully for real coverage vs major spills.`,
          },
          { type: 'image', data: origParsed.base64, mime_type: origParsed.mimeType, resolution: 'medium' },
          { type: 'image', data: overlayParsed.base64, mime_type: overlayParsed.mimeType, resolution: 'medium' },
        ],
        questions: {
          covers_full_target: {
            type: 'noul',
            instructions: `Does the cyan mask cover EVERY visible pixel of "${targetName}" with zero missed sleeves, collars, cuffs, straps, bezel, lugs, crown, or edges?`,
            criteria: {
              true_description: '100% of the target object is covered edge-to-edge including sunlit/shaded areas and edges.',
              false_description: 'Part of the target object is left unmasked/outside the white border.',
            },
          },
          no_background_bleed: {
            type: 'noul',
            instructions: `Does the cyan mask stay strictly inside "${targetName}" without spilling onto background wall, concrete, floor, pedestal, sky, skin, face, hands, or other clothing?`,
            criteria: {
              true_description: 'Zero significant spill outside the object silhouette.',
              false_description: 'Noticeable background wall, shadow, skin, or neighboring object is tinted cyan.',
            },
          },
          clean_edges: {
            type: 'noul',
            instructions: 'Does the white contour hug the real object boundary smoothly and accurately (no jagged steps, offset shift, or holes)?',
            criteria: {
              true_description: 'Tight aligned boundary matching the actual silhouette.',
              false_description: 'Shifted, misaligned, blocky, or broken boundary.',
            },
          },
          missed_left: {
            type: 'noul',
            instructions: `Are pixels of "${targetName}" missed/left unmasked on the LEFT side of the object?`,
            criteria: { true_description: 'Visible part missing on left.', false_description: 'Left edge fully covered.' },
          },
          missed_right: {
            type: 'noul',
            instructions: `Are pixels of "${targetName}" missed/left unmasked on the RIGHT side (e.g. outer sleeve or strap)?`,
            criteria: { true_description: 'Visible part missing on right.', false_description: 'Right edge fully covered.' },
          },
          missed_top: {
            type: 'noul',
            instructions: `Are pixels of "${targetName}" missed/left unmasked at the TOP (e.g. collar, shoulder, crown, hair tips)?`,
            criteria: { true_description: 'Visible part missing at top.', false_description: 'Top edge fully covered.' },
          },
          missed_bottom: {
            type: 'noul',
            instructions: `Are pixels of "${targetName}" missed/left unmasked at the BOTTOM (e.g. hem, cuff, lower bezel)?`,
            criteria: { true_description: 'Visible part missing at bottom.', false_description: 'Bottom edge fully covered.' },
          },
          bleed_outside_top: {
            type: 'noul',
            instructions: `Does the cyan mask spill ABOVE "${targetName}" into background wall/sky/face?`,
            criteria: { true_description: 'Mask spills upward onto non-target pixels.', false_description: 'No upward bleed.' },
          },
          bleed_outside_bottom: {
            type: 'noul',
            instructions: `Does the cyan mask spill BELOW "${targetName}" onto pants, pedestal, table, or shadow?`,
            criteria: { true_description: 'Mask spills downward onto non-target pixels.', false_description: 'No downward bleed.' },
          },
          bleed_outside_sides: {
            type: 'noul',
            instructions: `Does the cyan mask spill LEFT or RIGHT past "${targetName}" into background wall, arms, or floor?`,
            criteria: { true_description: 'Mask spills sideways onto non-target pixels.', false_description: 'No side bleed.' },
          },
          detected_issue: {
            type: 'choice',
            instructions: 'Pick the single biggest problem with this mask overlay.',
            criteria: {
              none: 'Mask accurately covers the entire object with clean edges and no bleed.',
              missed_part: 'Significant part of the object (sleeve, collar, shoulder, strap, bezel) is unmasked.',
              background_bleed: 'Cyan mask spills noticeably onto background, wall, shadow, or neighboring object.',
              misaligned: 'Mask is shifted, stretched, or wrong scale compared to Image 1.',
              wrong_object: 'Mask selected the wrong object entirely.',
            },
          },
        },
      });
      const ans = res.answers;
      const noul = (k: string, fb = 0.5) => (ans?.[k]?.type === 'noul' ? ans[k].noul : fb);
      const coversProb = noul('covers_full_target');
      const noBleedProb = noul('no_background_bleed');
      const edgeProb = noul('clean_edges');
      const issue = ans?.detected_issue?.type === 'choice' ? ans.detected_issue.choice : 'none';

      const fixes: string[] = [];
      if (noul('missed_top', 0) >= 0.55) fixes.push(`EXPAND upward to include the full TOP edge/collar/shoulder/crown of "${targetName}".`);
      if (noul('missed_bottom', 0) >= 0.55) fixes.push(`EXPAND downward to include the full BOTTOM edge/hem/cuff of "${targetName}".`);
      if (noul('missed_left', 0) >= 0.55) fixes.push(`EXPAND leftward to include the full LEFT outer edge/sleeve/strap of "${targetName}".`);
      if (noul('missed_right', 0) >= 0.55) fixes.push(`EXPAND rightward to include the full RIGHT outer edge/sleeve/strap of "${targetName}".`);
      if (noul('bleed_outside_top', 0) >= 0.55) fixes.push(`TRIM/REMOVE all spilled pixels ABOVE "${targetName}" (turn background/wall/face/sky above it pure #000000 black).`);
      if (noul('bleed_outside_bottom', 0) >= 0.55) fixes.push(`TRIM/REMOVE all spilled pixels BELOW "${targetName}" (turn shadow/pedestal/table/pants below it pure #000000 black).`);
      if (noul('bleed_outside_sides', 0) >= 0.55) fixes.push(`TRIM/REMOVE all spilled pixels LEFT/RIGHT outside "${targetName}" (pure #000000 black).`);
      if (issue === 'misaligned') fixes.push('Keep EXACT 1:1 pixel registration with Image 1 — zero zoom, zero crop, zero shift.');
      if (issue === 'wrong_object') fixes.push(`Mask ONLY "${targetName}", nothing else.`);

      const score = Math.round((coversProb * 0.42 + noBleedProb * 0.38 + edgeProb * 0.2) * 100);
      const passed =
        coversProb >= 0.65 &&
        noBleedProb >= 0.62 &&
        edgeProb >= 0.55 &&
        (issue === 'none' || (coversProb >= 0.72 && noBleedProb >= 0.68));

      return NextResponse.json({
        maskVerdict: {
          passed,
          score,
          coversProb,
          noBleedProb,
          edgeProb,
          issue,
          fixes,
          correctionNote: fixes.length > 0
            ? fixes.join(' ')
            : passed
            ? 'Mask passed visual verification.'
            : `Tighten mask boundaries around "${targetName}" (issue: ${issue}).`,
        },
      });
    }

    if (body.mode === 'artifact_reverify') {
      const artParsed = await resolveImageForDecision(body.artifactImageUrl ?? '');
      if (!artParsed) {
        return NextResponse.json(
          { error: 'A valid artifact image is required for re-verification.' },
          { status: 400 }
        );
      }
      const sceneParsed = body.sceneContextImageUrl
        ? await resolveImageForDecision(body.sceneContextImageUrl)
        : null;
      const allowDup = Boolean(body.allowDuplicates) || allowsExplicitDuplicates(body.prompt ?? '');
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mime_type: string; resolution: 'low' | 'medium' }
      > = [
        {
          type: 'text',
          text:
            JSON.stringify({
              task: 'Re-verify this newly generated artifact against the user request, active scene context, and entity singularity rule (no duplicate copy of an existing unique character unless explicitly requested).',
              artifactLabel: body.artifactLabel,
              userRequest: body.prompt,
              activeContract: body.activeContract ?? [],
              existingEntities: body.existingEntities ?? [],
              duplicatesAllowed: allowDup,
            }) + '\n',
        },
      ];
      if (sceneParsed) {
        inputBlocks.push(
          { type: 'text', text: 'ACTIVE SCENE CONTEXT (existing canvas):\n' },
          { type: 'image', data: sceneParsed.base64, mime_type: sceneParsed.mimeType, resolution: 'low' }
        );
      }
      inputBlocks.push(
        { type: 'text', text: '\nGENERATED ARTIFACT TO RE-VERIFY:\n' },
        { type: 'image', data: artParsed.base64, mime_type: artParsed.mimeType, resolution: 'medium' }
      );

      const res = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: inputBlocks,
        questions: {
          matches_artifact_context: {
            type: 'noul',
            instructions: 'Does this artifact accurately depict the requested object/element and fit the visual style and context of the active scene?',
            criteria: {
              true_description: 'Right object/subject, right style, coherent proportions and lighting context.',
              false_description: 'Wrong object, mismatched style/universe, or misses the prompt.',
            },
          },
          no_duplicate_of_scene: {
            type: 'noul',
            instructions: allowDup
              ? 'Is the object rendered cleanly as requested (duplicates allowed by user)?'
              : 'Does the artifact avoid cloning itself twice AND avoid duplicating a unique fighter/character already listed in existingEntities or visible on the active canvas?',
            criteria: {
              true_description: 'Exactly one distinct artifact instance; zero accidental clones or repeated unique characters.',
              false_description: 'Contains two copies of the object or accidentally recreates an already-present unique character/fighter.',
            },
          },
          clean_isolation: {
            type: 'noul',
            instructions: 'Is the artifact cleanly framed, fully visible, and easy to composite onto the canvas without cut-off limbs/edges or distracting extra junk?',
            criteria: {
              true_description: 'Single crisp cutout-ready object centered with clean edges.',
              false_description: 'Cropped awkwardly, messy extra props, or garbled background.',
            },
          },
          quality_score: {
            type: 'score',
            instructions: 'Rate the craft quality of this artifact.',
            criteria: [...QUALITY_RUBRIC_LABELS],
          },
          detected_issue: {
            type: 'choice',
            instructions: 'Identify the single biggest issue with this artifact, if any.',
            criteria: {
              none: 'Clean, accurate, unique, and ready for compositing.',
              duplicate_entity: 'Cloned/duplicated object or recreates an existing unique scene character.',
              context_mismatch: 'Wrong subject, universe, or style relative to the prompt/scene.',
              cluttered_edges: 'Extra unwanted props, ground clutter, or cut-off silhouette.',
              artifacts_blur: 'Blurry, warped, or anatomically broken details.',
            },
          },
        },
      });
      const ans = res.answers;
      const artifactVerdict = combineArtifactReverifyVerdict({
        matchesContextProb:
          ans?.matches_artifact_context?.type === 'noul' ? ans.matches_artifact_context.noul : 0.5,
        singletonCleanProb:
          ans?.no_duplicate_of_scene?.type === 'noul' ? ans.no_duplicate_of_scene.noul : 0.5,
        cleanIsolationProb:
          ans?.clean_isolation?.type === 'noul' ? ans.clean_isolation.noul : 0.5,
        qualityScore: ans?.quality_score?.type === 'score' ? ans.quality_score.score : 2,
        detectedIssue: (ans?.detected_issue?.type === 'choice'
          ? ans.detected_issue.choice
          : 'none') as 'none' | 'duplicate_entity' | 'context_mismatch' | 'cluttered_edges' | 'artifacts_blur',
        artifactLabel: body.artifactLabel,
        existingEntities: body.existingEntities,
      });
      return NextResponse.json({ artifactVerdict });
    }

    if (body.mode === 'world_review') {
      const [masterParsed, candParsed] = await Promise.all([
        resolveImageForDecision(body.masterImageUrl ?? ''),
        resolveImageForDecision(body.candidateImageUrl ?? ''),
      ]);
      if (!masterParsed || !candParsed) {
        return NextResponse.json(
          { error: 'Valid master and candidate images are required for world review.' },
          { status: 400 }
        );
      }
      const allowDup =
        Boolean(body.allowDuplicates) ||
        allowsExplicitDuplicates(`${body.cameraLabel} ${body.cameraPlacement}`);
      const characterNames = (body.entities ?? [])
        .filter((e) => !e.role || e.role === 'character')
        .map((e) => e.name);
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: [
          {
            type: 'text',
            text:
              JSON.stringify({
                task: 'Audit whether CANDIDATE CAMERA SHOT stays faithful to MASTER WORLD ANCHOR, satisfies the requested camera placement/POV, keeps locked character identities, AND strictly prevents ANY unique fighter/character (e.g. Fighter A or Fighter B in the arena) from appearing TWICE or being cloned into the spectator audience/background.',
                settingName: body.settingName,
                architecture: body.architecture,
                lightingLock: body.lightingLock,
                lockedCharacters: characterNames,
                entities: body.entities,
                contractRules: body.contractRules,
                requestedCamera: `${body.cameraLabel}: ${body.cameraPlacement}`,
                duplicatesAllowed: allowDup,
              }) + '\n',
          },
          { type: 'text', text: 'MASTER WORLD ANCHOR:\n' },
          { type: 'image', data: masterParsed.base64, mime_type: masterParsed.mimeType, resolution: 'low' },
          { type: 'text', text: '\nCANDIDATE CAMERA SHOT:\n' },
          { type: 'image', data: candParsed.base64, mime_type: candParsed.mimeType, resolution: 'medium' },
        ],
        questions: {
          world_geometry_match: {
            type: 'noul',
            instructions: 'Does the candidate shot depict the same physical world/hall/architecture and lighting direction as the master anchor from a believable 3D viewpoint?',
            criteria: {
              true_description: 'Consistent hall/arena layout, lighting, palette, and art style.',
              false_description: 'Contradictory architecture, flat generic backdrop, or mismatched art style.',
            },
          },
          character_identity_match: {
            type: 'noul',
            instructions: 'Do the fighters/characters keep the exact same hair, faces, outfits, and colors as the master reference?',
            criteria: {
              true_description: 'Character designs, faces, hair, and clothing match consistently.',
              false_description: 'Swapped/distorted face, wrong hair color/style, or wrong outfit.',
            },
          },
          camera_pov_match: {
            type: 'noul',
            instructions: 'Does the candidate shot genuinely fulfill the requested camera placement/POV (e.g. seated shocked spectators looking at the fighters)?',
            criteria: {
              true_description: 'Exact POV/angle and foreground framing requested.',
              false_description: 'Same angle as before or missing requested POV perspective.',
            },
          },
          entity_singularity: {
            type: 'noul',
            instructions: allowDup
              ? 'Are the requested character duplicates clearly rendered?'
              : `Scan the ENTIRE image carefully, especially ALL foreground and bottom/side spectator seats row by row AND the center arena. Count how many times each locked character (${characterNames.join(', ') || 'Fighter A, Fighter B'}) appears by matching head shape, hair, cape, robe, or colors. Does EVERY locked character appear AT MOST ONCE?`,
            criteria: {
              true_description: 'Count is 0 or 1 for every locked fighter/deity; zero lookalikes sitting in the spectator stands.',
              false_description: 'Count is 2 or more for ANY locked fighter/deity (e.g., Zeno or Goku appearing both in the arena AND seated in the crowd/foreground).',
            },
          },
          audience_separation: {
            type: 'noul',
            instructions: 'If spectators/crowd/audience are visible, are they completely distinct characters from the combatants/main deities fighting in the arena?',
            criteria: {
              true_description: 'Spectators are distinct bystanders; no combatant or main deity is copied into the audience.',
              false_description: 'One or more arena combatants/deities look cloned or seated among the audience.',
            },
          },
          quality_score: {
            type: 'score',
            instructions: 'Rate overall visual craft and coherence of this shot.',
            criteria: [...QUALITY_RUBRIC_LABELS],
          },
          weakest_entity: {
            type: 'choice',
            instructions: 'If anything needs refinement, pick the single weakest aspect (prioritize duplicate_entity if any character appears twice).',
            criteria: {
              none: 'Consistent, accurate, unique entities, and high craft.',
              duplicate_entity: 'A locked fighter/deity/character appears more than once (e.g. cloned in the audience/crowd/background).',
              camera_angle: 'POV or foreground/background placement missed.',
              character_face: 'A character face, hair, or identity drifted from master.',
              world_architecture: 'Arena/room geometry contradicts the establishing anchor.',
              lighting_mismatch: 'Lighting direction or palette broke continuity.',
              action_pose: 'Action/conflict pose is too static or wrong.',
            },
          },
        },
      });
      const ans = result.answers;
      const worldProb = ans?.world_geometry_match?.type === 'noul' ? ans.world_geometry_match.noul : 0.5;
      const idProb = ans?.character_identity_match?.type === 'noul' ? ans.character_identity_match.noul : 0.5;
      const povProb = ans?.camera_pov_match?.type === 'noul' ? ans.camera_pov_match.noul : 0.5;
      const singProb = ans?.entity_singularity?.type === 'noul' ? ans.entity_singularity.noul : 0.5;
      const audProb = ans?.audience_separation?.type === 'noul' ? ans.audience_separation.noul : 0.5;
      const qScore = ans?.quality_score?.type === 'score' ? ans.quality_score.score : 2;
      const score = Math.round(Math.max(0, Math.min(100, (qScore / 4) * 100)));
      const rawWeakest = ans?.weakest_entity?.type === 'choice' ? ans.weakest_entity.choice : 'none';
      const duplicateDetected =
        !allowDup && (rawWeakest === 'duplicate_entity' || singProb < 0.65 || audProb < 0.6);
      const weakest = duplicateDetected ? 'duplicate_entity' : rawWeakest;
      const passed =
        !duplicateDetected &&
        worldProb >= 0.6 &&
        idProb >= 0.6 &&
        povProb >= 0.6 &&
        score >= 70;
      const stats = `World ${Math.round(worldProb * 100)}% · ID ${Math.round(idProb * 100)}% · POV ${Math.round(povProb * 100)}% · Unique ${Math.round(singProb * 100)}%`;
      return NextResponse.json({
        worldVerdict: {
          score,
          worldMatchProb: Number(worldProb.toFixed(3)),
          identityMatchProb: Number(idProb.toFixed(3)),
          povMatchProb: Number(povProb.toFixed(3)),
          singularityProb: Number(singProb.toFixed(3)),
          audienceSepProb: Number(audProb.toFixed(3)),
          duplicateDetected,
          weakestEntity: weakest,
          contractPassed: passed,
          reviewNote: passed
            ? `Passed: ${stats}`
            : duplicateDetected
            ? `Duplicate entity blocked: ${stats}`
            : `Needs refine (${weakest.replace(/_/g, ' ')}): ${stats}`,
        },
      });
    }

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
            task: 'Evaluate the newly generated/edited image against the user request, locked requirement contract, and previous image (if provided).',
            userRequest: body.prompt,
            activeContract: body.activeContract ?? [],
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
          resolution: 'medium',
        }
      );

      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: inputBlocks,
        questions: {
          meets_request: {
            type: 'noul',
            instructions: 'Does the new image accurately satisfy the user request AND every item in activeContract (especially dynamic actions like fighting/motion rather than calmly standing or smiling)?',
            criteria: {
              true_description: 'Every contract requirement, requested subject, action/pose, color, or edit is clearly depicted with crisp quality.',
              false_description: 'Missing requested action (e.g. standing still instead of fighting), wrong character/subject, muddy colors, or major defects.',
            },
          },
          contract_action_match: {
            type: 'noul',
            instructions: 'If activeContract specifies an action, pose, conflict, or concrete visual requirement, is it unmistakably visible right now?',
            criteria: {
              true_description: 'Action/conflict/pose visibly matches every contract requirement.',
              false_description: 'Static/passive pose, missing conflict, or missed requirement.',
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
          no_duplicate_entities: {
            type: 'noul',
            instructions: allowsExplicitDuplicates(body.prompt ?? '')
              ? 'Are the requested duplicate/cloned characters rendered clearly?'
              : 'Check the entire frame including any audience, crowd, foreground, and background. Does every unique named fighter/character appear AT MOST ONCE with zero cloned copies sitting in the stands or duplicated elsewhere?',
            criteria: {
              true_description: 'Every unique character appears at most once; spectators/crowd are distinct background characters.',
              false_description: 'A fighter/character appears twice (e.g. Fighter A or B cloned in the audience or background).',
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
              duplicate_entity: 'A unique character/fighter/deity appears duplicated or cloned inside the audience/crowd/background.',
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
      const contractAns = answers.contract_action_match;
      const idAns = answers.identity_preserved;
      const dupAns = answers.no_duplicate_entities;
      const qualAns = answers.quality_score;
      const issueAns = answers.detected_issue;
      const nextAns = answers.next_action;
      const rawMeets = meetsAns?.type === 'noul' ? meetsAns.noul : 0.5;
      const contractProb =
        Array.isArray(body.activeContract) && body.activeContract.length > 0 && contractAns?.type === 'noul'
          ? contractAns.noul
          : rawMeets;
      const noDupProb =
        !allowsExplicitDuplicates(body.prompt ?? '') && dupAns?.type === 'noul'
          ? dupAns.noul
          : 1;

      const verdict = combineReviewVerdict({
        meetsRequestProb: Math.min(rawMeets, contractProb),
        identityProb: idAns?.type === 'noul' ? idAns.noul : 0.5,
        noDuplicateProb: noDupProb,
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
      studioContext: body.studioContext ?? null,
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
            layer_adjust: 'Edit an individual layer directly (drop shadow, contrast, brightness, saturation, blur, opacity, visibility, blend mode).',
            add_text: 'Add or style an editable text layer on the canvas (content, bold, size, color, shadow).',
            smart_crop: 'Crop or reframe the canvas image using AI smart crop.',
            canvas_adjust: 'Adjust global contrast, brightness, exposure, saturation, warmth, grain, or vignette.',
            image_edit: 'Generative edit on an existing image (or inserting a new element on top of the scene).',
            text_to_image: 'Generate a brand new image from scratch when canvas is blank.',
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
