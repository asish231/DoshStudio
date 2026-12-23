/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
export type AspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:2' | '3:4' | 'custom';

export type QualityPreset = 'draft' | 'standard' | 'high' | '2k' | '4k';

export type BlendMode =
  | 'normal'
  | 'dissolve'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'linear-burn'
  | 'darker-color'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'linear-dodge'
  | 'lighter-color'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'hard-mix'
  | 'difference'
  | 'exclusion'
  | 'subtract'
  | 'divide'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type StudioTool =
  | 'select'
  | 'marquee-rect'
  | 'marquee-ellipse'
  | 'lasso'
  | 'magic-wand'
  | 'sam-point'
  | 'brush'
  | 'eraser'
  | 'clone'
  | 'heal'
  | 'dodge'
  | 'burn'
  | 'fill'
  | 'shape-rect'
  | 'shape-ellipse'
  | 'text'
  | 'crop'
  | 'pan'
  | 'zoom';

export type RightPanelTab = 'chat' | 'segments' | 'layers' | 'adjust' | 'agent';

export type SegmentEngineMode = 'fal-matte' | 'pixel-flow' | 'decision-som';
export type MaskDisplayMode = 'both' | 'mask' | 'outline';
export type ScrollBehaviorMode = 'pan' | 'zoom';

export type NormalizedPoint = {
  x: number; // 0..1
  y: number; // 0..1
};

export type NormalizedBox = {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
};

export interface StudioSegment {
  id: string;
  name: string;
  category: 'subject' | 'body' | 'clothing' | 'prop' | 'background' | 'object';
  bbox: NormalizedBox;
  polygon?: NormalizedPoint[];
  maskDataUrl?: string;
  contourStyle?: 'smooth' | 'sharp';
  maskEngine?: 'fal-matte' | 'decision-som' | 'pixel-flow' | 'llm';
  parentId?: string;
  isGroup?: boolean;
  childrenIds?: string[];
  protected: boolean;
  locked: boolean;
  visible: boolean;
  selected: boolean;
  thumbnailDataUrl?: string;
  cutoutDataUrl?: string;
  dominantColor?: string;
  confidence: number;
  editHistoryCount?: number;
  appliedTint?: {
    color: string;
    blendMode: BlendMode;
    opacity: number;
  };
  removed?: boolean;
  maskFeather?: number;
  ownerProjectId?: string;
  imageVersionId?: string;
  isCustomLasso?: boolean;
  editHistory?: SegmentHistoryCommit[];
}

export interface SegmentHistoryCommit {
  id: string;
  label: string;
  timestamp: number;
  patchDataUrl: string;
  thumbnailDataUrl?: string;
  appliedTint?: {
    color: string;
    blendMode: BlendMode;
    opacity: number;
  };
}

export interface AdjustmentParams {
  brightness: number; // -100..100
  contrast: number; // -100..100
  exposure: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  temperature: number; // -100..100
  tint: number; // -100..100
  hue: number; // -180..180
  sharpness: number; // 0..100
  blur: number; // 0..30
  grain: number; // 0..100
  vignette: number; // 0..100
  grayscale: boolean;
  invert: boolean;
  posterize: number; // 0 (off) or 2..16
  emboss: boolean;
  edgeDetect: boolean;
}

export type LayerType = 'image' | 'solid' | 'adjustment' | 'text' | 'shape' | 'group';

export interface LayerStyle {
  dropShadow?: { enabled: boolean; color: string; blur: number; offsetX: number; offsetY: number; opacity: number };
  stroke?: { enabled: boolean; color: string; width: number };
  outerGlow?: { enabled: boolean; color: string; blur: number; opacity: number };
  innerShadow?: { enabled: boolean; color: string; blur: number; opacity: number };
}

export interface StudioLayer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..100
  fillOpacity: number; // 0..100
  blendMode: BlendMode;
  clippingMask: boolean;
  maskEnabled: boolean;
  maskInverted: boolean;
  maskLinked: boolean;
  maskFeather: number;
  maskRegion?: NormalizedBox;
  maskPolygon?: NormalizedPoint[];
  segmentId?: string;
  thumbnailDataUrl?: string;
  isAutoLayer?: boolean;
  isAiDecomposed?: boolean;
  aiLayerRole?: 'background' | 'object';
  solidColor?: string;
  imageDataUrl?: string;
  textContent?: string;
  textColor?: string;
  textSize?: number;
  textBold?: boolean;
  textItalic?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  textFont?: 'sans' | 'serif' | 'mono' | 'display';
  textShadow?: boolean;
  textPos?: NormalizedPoint;
  shapeKind?: 'rect' | 'ellipse';
  shapeBox?: NormalizedBox;
  shapeRadius?: number;
  transform: {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
    flipX: boolean;
    flipY: boolean;
  };
  adjustment?: Partial<AdjustmentParams>;
  styles?: LayerStyle;
  isLook?: boolean;
  isTemporaryAgentLayer?: boolean;
  isArtifactLayer?: boolean;
  ownerProjectId?: string;
  imageVersionId?: string;
}

export interface CustomLook {
  id: string;
  name: string;
  description: string;
  overlayColor: string;
  overlayBlend: BlendMode;
  overlayOpacity: number;
  adjustments: Partial<AdjustmentParams>;
}

export interface ActiveSelection {
  type: 'rect' | 'ellipse' | 'lasso' | 'segment' | 'magic-wand';
  box: NormalizedBox;
  feather: number;
  inverted: boolean;
  points?: Array<{ x: number; y: number }>;
  tolerance?: number;
}

export interface HistorySnapshot {
  id: string;
  label: string;
  tier: 'manual' | 'segment_gen' | 'full_gen' | 'system';
  timestamp: number;
  imageDataUrl: string;
  layers: StudioLayer[];
  segments: StudioSegment[];
  adjustments: AdjustmentParams;
}

export interface ImageAnalysisMetrics {
  exposureMean: number; // 0..255
  contrastStd: number;
  shadowClippingPct: number;
  highlightClippingPct: number;
  sharpnessScore: number; // 0..100
  colorCast: 'neutral' | 'warm' | 'cool' | 'green' | 'magenta';
  histogramR: number[]; // 16 bins
  histogramG: number[];
  histogramB: number[];
}

export interface VerificationScoreReport {
  id: string;
  timestamp: number;
  iteration: number;
  maxIterations: number;
  protectedSSIM: number; // 0..1
  edgeSimilarity: number; // 0..1
  histogramSimilarity: number; // 0..1
  postureDriftPct: number; // 0..100 (lower is better)
  overallScore: number; // 0..100
  identityPreserved: boolean;
  decision: 'accept' | 'targeted_reedit' | 'switch_non_generative';
  reason: string;
  editLabel: string;
  colorRulePassed: boolean;
}

export interface ReferenceImageSlot {
  id: string;
  name: string;
  dataUrl: string;
}

export interface StudioProject {
  id: string;
  name: string;
  updatedAt: number;
  aspectRatio: AspectRatio;
  qualityPreset: QualityPreset;
  baseWidth: number;
  baseHeight: number;
  originalImageDataUrl: string;
  currentImageDataUrl: string;
  layers: StudioLayer[];
  segments: StudioSegment[];
  adjustments: AdjustmentParams;
  customLooks: CustomLook[];
  referenceSlots: ReferenceImageSlot[];
  verificationLog: VerificationScoreReport[];
  imageVersionId?: string;
  customRules?: string[];
}

export type ToolTier = 'manual' | 'segment_gen' | 'full_gen';

export interface MCPToolDefinition {
  name: string;
  category:
    | 'Generation & AI'
    | 'Segmentation'
    | 'Selection & Masking'
    | 'Layers & Compositing'
    | 'Transform & Geometry'
    | 'Paint & Retouch'
    | 'Color & Tone'
    | 'Filters & Effects'
    | 'Analysis & Verification'
    | 'Project & Export';
  tier: ToolTier;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] | number[]; default?: unknown }>;
    required?: string[];
  };
}

export interface AgentToolLogEntry {
  id: string;
  toolName: string;
  tier: ToolTier;
  args: Record<string, unknown>;
  status: 'ok' | 'rejected' | 'error';
  message: string;
  timestamp: number;
}

export interface ChatImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
}

export interface SearchSourceItem {
  title: string;
  url: string;
}

export interface MultiAgentTraceItem {
  agent:
    | 'Router'
    | 'Skill Router'
    | 'Researcher'
    | 'Planner'
    | 'Mannequin'
    | 'Editor'
    | 'QA Critic'
    | 'Anatomy Critic'
    | 'Dual Judge'
    | 'Surgical Repair'
    | 'Self-Heal'
    | 'World Model';
  status: 'running' | 'done' | 'stopped' | 'error';
  summary: string;
}

export interface ContractRequirementItem {
  id: string;
  label: string;
  strategy: 'manual_surgical' | 'generate_layer_artifact' | 'segment_inpaint' | 'global_edit';
  targetSegment?: string;
  artifactPrompt?: string;
  satisfied: boolean;
  status: 'pending' | 'running' | 'done' | 'failed';
  note?: string;
  artifactImageUrl?: string;
}

export interface SkillMatchBadge {
  id: string;
  name: string;
  category: string;
  reason: string;
}

export interface ChatMessageReviewCard {
  iteration: number;
  maxIterations: number;
  qualityNormalized: number;
  qualityLabel: string;
  meetsRequestProb: number;
  identityProb: number;
  noDuplicateProb?: number;
  duplicateDetected?: boolean;
  protectedSSIM?: number;
  detectedIssue: string;
  nextAction: string;
  reason: string;
  previewImageUrl?: string;
  healedWithSkill?: string;
}

export interface ChatArtifactItem {
  id: string;
  label: string;
  imageUrl: string;
  addedToCanvas?: boolean;
  reverify?: {
    passed: boolean;
    score: number;
    duplicateDetected: boolean;
    singletonProb: number;
    matchesContextProb: number;
    attempts: number;
    reason: string;
  };
}

export interface ChatGeneratedVersion {
  pass: number;
  imageUrl: string;
  model: string;
  prompt: string;
  score?: number;
  issue?: string;
  reason?: string;
  userFeedback?: 'liked' | 'disliked';
  userNote?: string;
  timestamp: number;
}

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: ChatImageAttachment[];
  thinking?: string;
  isStreaming?: boolean;
  startedAt?: number;
  finishedAt?: number;
  currentRound?: number;
  maxRounds?: number;
  activeStepLabel?: string;
  generatedImageUrl?: string;
  generatedVersions?: ChatGeneratedVersion[];
  imageGenModel?: string;
  imageGenPrompt?: string;
  artifactItems?: ChatArtifactItem[];
  sources?: SearchSourceItem[];
  styleOptions?: string[];
  originalPromptForStyle?: string;
  matchedSkills?: SkillMatchBadge[];
  requirements?: ContractRequirementItem[];
  needsClarification?: boolean;
  clarifyingQuestions?: string[];
  decisionSummary?: {
    actionKind: string;
    confidence: number;
    costTier: string;
    reason: string;
    contractEnforced: boolean;
    needsMultiAgent: boolean;
    isUnderspecified?: boolean;
  };
  agentTrace?: MultiAgentTraceItem[];
  review?: ChatMessageReviewCard;
  worldModel?: WorldModelState;
  llmProvider?: 'codex' | 'asi-ultra' | 'gemini';
  llmModel?: string;
  llmFallbackUsed?: boolean;
  error?: string;
  timestamp: number;
}

export interface StudioChatSession {
  id: string;
  title: string;
  projectId?: string;
  interactionId?: string;
  messages: StudioChatMessage[];
  awaitingStyleForPrompt?: string;
  lockedGoalPrompt?: string;
  activeContract?: string[];
  lastImageGenModel?: string;
  lastImageGenPrompt?: string;
  updatedAt: number;
}

export interface WorldModelEntity {
  id: string;
  name: string;
  role: 'character' | 'prop' | 'environment';
  identityNotes: string;
  poseOrState: string;
  worldPosition: string;
}

export interface WorldModelShot {
  id: string;
  label: string;
  cameraPlacement: string;
  prompt: string;
  imageUrl?: string;
  score?: number;
  worldMatchProb?: number;
  identityMatchProb?: number;
  povMatchProb?: number;
  singularityProb?: number;
  audienceSepProb?: number;
  duplicateDetected?: boolean;
  weakestEntity?: string;
  contractPassed?: boolean;
  reviewNote?: string;
  auditLog?: string[];
  refinementPasses?: number;
  status: 'pending' | 'generating' | 'reviewing' | 'refining' | 'done' | 'failed';
}

export interface WorldModelState {
  id: string;
  settingName: string;
  architecture: string;
  lightingLock: string;
  entities: WorldModelEntity[];
  contractRules: string[];
  establishingPrompt: string;
  establishingShotUrl?: string;
  cameraShots: WorldModelShot[];
  updatedAt: number;
}

