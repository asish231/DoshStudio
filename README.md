<div align="center">

# Dodo Studio (`DoshStudio`)

**AI-native creative editing studio with multi-provider LLM routing, Set-of-Mark segmentation, mannequin-first multi-angle generation, dual-judge anatomy verification, and surgical in-place repair loops.**

[![GitHub Stars](https://img.shields.io/github/stars/asish231/DoshStudio?style=for-the-badge&logo=github&color=111111)](https://github.com/asish231/DoshStudio/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/asish231/DoshStudio?style=for-the-badge&logo=github&color=374151)](https://github.com/asish231/DoshStudio/network/members)
[![GitHub Issues](https://img.shields.io/github/issues/asish231/DoshStudio?style=for-the-badge&logo=github&color=0ea5e9)](https://github.com/asish231/DoshStudio/issues)
[![Next.js 15](https://img.shields.io/badge/Next.js-15.4.9-000000?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: Non-Commercial / No-Anthropic](https://img.shields.io/badge/License-Non--Commercial_%7C_No--Anthropic-dc2626?style=for-the-badge)](./LICENSE)

<br />

<img src="./docs/screenshots/studio-versions-gallery.png" alt="Dodo Studio main workspace with chronograph product watch, versioned chat QA, and reference gallery" width="96%" />

<br />

<sub><b>Non-commercial, source-available, copyright-protected software.</b> Not MIT. Strictly prohibited for commercial use and expressly prohibited for Anthropic PBC, its models, and allied entities. See <a href="./LICENSE">LICENSE</a>.</sub>

</div>

---

## Table of Contents

- [Overview](#overview)
- [Product Showcase](#product-showcase)
- [System Architecture](#system-architecture)
- [Core Working Mechanisms](#core-working-mechanisms)
  - [1. Multi-Provider LLM & Image Routing](#1-multi-provider-llm--image-routing)
  - [2. Versioned QA Loop & Anatomy Critic Sub-Agent](#2-versioned-qa-loop--anatomy-critic-sub-agent)
  - [3. Mannequin-First Multi-Angle Pipeline (`/pose`) & Dual-Judge Consensus](#3-mannequin-first-multi-angle-pipeline-pose--dual-judge-consensus)
  - [4. Hierarchy-Aware Segmentation & Anti-Bleed Editing](#4-hierarchy-aware-segmentation--anti-bleed-editing)
  - [5. World Model Multi-POV Continuity (`/world`)](#5-world-model-multi-pov-continuity-world)
  - [6. Manual Editing Tools, Layers & Persistence](#6-manual-editing-tools-layers--persistence)
  - [7. Experimental Boundary-Locked Wireframe Sculpt](#7-experimental-boundary-locked-wireframe-sculpt)
- [Slash Commands](#slash-commands)
- [API Endpoints Reference](#api-endpoints-reference)
- [Repository Layout](#repository-layout)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Contributing](#contributing)
- [Support & Stars](#support--stars)
- [License & Restrictions](#license--restrictions)

---

## Overview

Most AI image editors treat generation as a blind one-shot prompt: if a hand warps, a character loses likeness on retry, or a jacket recolor bleeds into the concrete wall, the user has to start over.

**Dodo Studio** wraps creative editing in a **structured decision, verification, and repair harness**:

- **Local-first multi-provider routing** — prioritizes local `Codex CLI` (`gpt-6-luna`) and direct `ASI1 Ultra` (`asi1-ultra`), reserving `Gemini` strictly as the last-resort text/vision fallback while using **`Gemini Decision 2`** (`gemini-decision-2` v1beta Decisions API) for calibrated routing, contract checks, visual QA, duplicate checks, and mask verification.
- **Model-locked versioned retries** — preserves every pass (`P1`, `P2`, `P3`) in the chat gallery with full pass-by-pass context memory, `Like` / `Fix` / `Use` / `Copy` controls, and a manual `Add to canvas` recovery bar.
- **Independent Vision Anatomy Critic sub-agent** — audits generated images for limb counts, broken joints, pose lock, outfit match, identity drift, and **`bodyBuildMatch`** (preventing a pose sketch from leaking body thickness into a character), triggering surgical in-place repair edits on the exact same model.
- **Mannequin-first multi-angle workflow (`/pose`)** — drafts or reuses a clean 2D anatomical lay-figure blueprint, renders 2–3 controlled candidates anchored to both character and pose references, and picks the winner via **Dual-Judge Consensus** (Gemini Decision 2 + Vision LLM Anatomy Critic).
- **Hierarchy-aware segmentation & real manual tools** — combines Set-of-Mark (`SoM`) pixel-oracle masking, AI matte refinement loops, inverse background subtraction, per-segment commit history, semantic layer decomposition, and non-destructive adjustments.

---

## Product Showcase

All screenshots below are real captures from the running Dodo Studio app on clothed subjects and studio product imagery.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-segment-person.png" alt="Whole-person mask segmentation on clothed street runner" />
      <p align="center"><b>Whole-Person Segmentation (SoM + AI Matte)</b><br /><sub>Full-body mask verified at <code>87/100 PASS</code> with clean outline contour on a clothed street runner.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-segment-jacket.png" alt="Sub-segment upper clothing jacket mask" />
      <p align="center"><b>Sub-Segment Clothing Isolation</b><br /><sub>Targets strictly <code>upper clothing</code> while protecting hands, face, pants, shoes, and concrete wall.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-segment-background.png" alt="Clean inverse background mask subtracting entire person" />
      <p align="center"><b>Inverse Background Masking</b><br /><sub>Automatically excludes the foreground person so background edits never bleed onto skin or clothing.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-lightbox-ranger.png" alt="Full-screen lightbox viewer showing clothed forest ranger scene" />
      <p align="center"><b>Full-Screen Reference Lightbox</b><br /><sub>Inspect generated clothed scenes at full resolution with one-click <code>Copy image</code>, <code>Use on canvas</code>, and <code>Save</code>.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-wireframe-watch.png" alt="Orthographic boundary-locked quad wireframe on studio chronograph watch" />
      <p align="center"><b>Boundary-Locked Quad Grid (Experimental)</b><br /><sub>Orthographic 1:1 lock aligned strictly inside a product watch silhouette (<code>0 outside boundary</code>).</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/screenshots/studio-wireframe-watch-3d.png" alt="Rotated 3/4 front and back wireframe sculpt of chronograph watch" />
      <p align="center"><b>3/4 Wireframe Inspection (Experimental)</b><br /><sub>Front UV-protected surface with smoothed back-shell refill and capture-to-chat reference button.</sub></p>
    </td>
  </tr>
</table>

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Next.js 15 Client (Browser)"]
        UI["DodoStudio.tsx\nWorkspace Orchestrator"]
        Canvas["StudioCanvas.tsx\nPan / Zoom / Lasso / Mask / Retouch"]
        Chat["StudioChatPanel.tsx\nStreaming Chat / Versions / Gallery"]
        Panels["Segments / Layers / Adjust /\nToolOptions / AgentVerify"]
        IDB["IndexedDB (dodo-studio-db v2)\n+ localStorage fallback"]
    end

    subgraph Harness["Client Pure-Logic Engines (lib/)"]
        DM["decision-harness.ts\nRetry memory & hierarchy guard"]
        PM["pose-mannequin.ts\nIntent, blueprint & dual-judge ranker"]
        AC["anatomy-critic.ts\nSchema, limb counts & surgical prompt"]
        CO["canvas-ops.ts & blend-and-color.ts\nCrops, masking, fills, layers, SSIM"]
        SM["som-segment.ts / pixel-matte.ts\nSet-of-Mark & edge refinement"]
    end

    subgraph API["Next.js Route Handlers (app/api/)"]
        Decide["/api/studio/decide\nGemini Decision 2 (v1beta)"]
        Critic["/api/studio/anatomy-critic\nVision LLM Critic Sub-Agent"]
        ChatAPI["/api/studio/chat\nStreaming Creative Director"]
        GenAPI["/api/studio/generate\nImage Gen & Edit Adapter"]
        SegAPI["/api/studio/segment*\nDetect / SoM / AI Matte"]
        WorldAPI["/api/studio/world-model\nMulti-POV Continuity"]
        LayerAPI["/api/studio/decompose-layers\nSemantic Layer Separation"]
        MCP["/api/mcp\nMCP Tool Server"]
    end

    subgraph Providers["External & Local Providers"]
        Codex["Codex CLI (gpt-6-luna)\nVision + Schema + Web Search"]
        ASI["ASI:One API (asi1-ultra)\nRuntime OpenCode Config"]
        Gemini["Gemini API & Decisions v1beta\nDecision 2 + Last-Resort Fallback"]
        ImgBackends["fal.ai / FAI SDK /\ncodex-cli / agy-cli"]
    end

    UI --> Canvas & Chat & Panels & IDB
    UI --> DM & PM & AC & CO & SM
    UI --> Decide & Critic & ChatAPI & GenAPI & SegAPI & WorldAPI & LayerAPI
    MCP --> CO
    ChatAPI & Critic & SegAPI --> Codex
    ChatAPI & Critic --> ASI
    ChatAPI & Critic --> Gemini
    Decide --> Gemini
    GenAPI --> ImgBackends
```

---

## Core Working Mechanisms

### 1. Multi-Provider LLM & Image Routing

| Layer | Priority Order | Implementation |
| --- | --- | --- |
| **Structured Decisions & QA** | `gemini-decision-2` (v1beta Decisions API) | [`app/api/studio/decide/route.ts`](./app/api/studio/decide/route.ts) |
| **Chat / Planning / Search** | `Auto`: ASI1 Ultra (fast chat), Codex CLI (search/vision/schemas) -> Gemini last resort | [`lib/llm-providers.ts`](./lib/llm-providers.ts), [`lib/server-llm.ts`](./lib/server-llm.ts) |
| **Vision Anatomy Critic** | `Codex CLI` (`-i` native vision + `--output-schema`) -> `ASI1 Ultra` -> `Gemini 2.5 Flash` fallback | [`app/api/studio/anatomy-critic/route.ts`](./app/api/studio/anatomy-critic/route.ts) |
| **Image Generation & Editing** | Configured backend among `fal.ai`, `FAI SDK`, local `codex-cli`, and local `agy-cli` | [`lib/server-image.ts`](./lib/server-image.ts), [`lib/models.ts`](./lib/models.ts) |

Users can switch the active chat LLM provider (`Auto`, `Codex`, `ASI1 Ultra`) and image model directly from the workspace controls. Runtime credentials are never hardcoded or committed; `ASI:One` reads its key from `ASI_API_KEY` or `~/.config/opencode/opencode.json` on the server only.

---

### 2. Versioned QA Loop & Anatomy Critic Sub-Agent

Every image generation and edit runs through an auditable feedback loop instead of blindly overwriting the canvas:

```mermaid
flowchart LR
    P["Locked Goal +\nReference Images"] --> Gen["Editor\n(Locked Model)"]
    Gen --> Save["Save Pass P(n)\nto Chat Gallery"]
    Save --> QA["Judge A: QA Critic\n(Gemini Decision 2)"]
    QA --> AC["Judge B: Anatomy Critic\n(/api/studio/anatomy-critic)"]
    AC --> Check{"Defects or\nextra limbs?"}
    Check -- "No (clean)" --> Done["Accept on Canvas\n+ Auto-Segment"]
    Check -- "Yes (max 1 auto-repair)" --> Repair["Surgical In-Place Repair\n(SAME locked model)"]
    Repair --> Gen
```

- **Hard Limb-Count Invariant:** On single-subject scenes, `parseAnatomyCritiqueJson` flags `arms > 2`, `legs > 2`, `hands > 2`, or `feet > 2` as `severity: "critical"` regardless of other scores. Multi-subject requests (`vs`, `fighting`, `crowd`, `group`, etc.) automatically disable the single-person cap via `hasMultipleSubjects`.
- **Body-Build Lock (`bodyBuildMatch`):** Separates the **character reference** (true face, hair, outfit, waist/thigh/arm/shoulder build) from the **pose reference** (bone angles, joint positions, camera framing only), preventing pose sketches from leaking body thickness into the character.
- **Model Locking & Context Memory:** Retries keep the exact same image model and feed `attemptHistory` plus anchor images into the repair prompt so the subject does not turn into a different person between passes.
- **Manual Override & Recovery:** Every pass stays accessible in the chat Gallery with `Like`, `Fix`, `Copy`, `Use`, and a manual `Add to canvas` recovery button if a canvas update ever needs re-applying.

---

### 3. Mannequin-First Multi-Angle Pipeline (`/pose`) & Dual-Judge Consensus

Generating extreme foreshortened camera angles from a single flat photo often fails. Dodo Studio solves this with a 2D anatomical blueprint workflow:

```mermaid
sequenceDiagram
    participant U as User
    participant S as DodoStudio Orchestrator
    participant G as /api/studio/generate
    participant D as /api/studio/decide
    participant A as /api/studio/anatomy-critic

    U->>S: "/pose <angle or pose>" (+ char ref, optional pose sketch)
    alt User uploaded pose sketch
        S->>S: Reuse attached pose sketch as mannequin blueprint
    else Auto-generate blueprint
        S->>G: Generate featureless 2D lay-figure (blank head + joint guides)
        G-->>S: Mannequin blueprint (up to 2 attempts)
        S->>A: Audit blueprint limb counts before rendering character
    end
    loop 2 candidates (auto) or 3 candidates (/pose)
        S->>G: Render anchored to Ref 1 (character) + Ref 2 (mannequin)
        G-->>S: Candidate P(i)
        par Parallel Dual Judge
            S->>D: Score prompt, identity & craft (Decision 2)
        and
            S->>A: Count limbs, check poseMatch, bodyBuildMatch, outfitMatch
        end
    end
    S->>S: rankDualJudgeCandidates() (confidence-weighted + hard defect gate)
    opt Best candidate still has critical defect
        S->>G: 1 surgical in-place repair pass (same locked model)
        S->>D: Re-score repaired candidate
        S->>A: Re-audit repaired candidate
    end
    S-->>U: Apply winner to canvas, keep all versions + tiebreak note in chat
```

**Dual-Judge Consensus Formula** ([`lib/pose-mannequin.ts`](./lib/pose-mannequin.ts)):
- Decision weight: `wD = 0.45 * (0.65 + 0.35 * decisionConfidence)`
- Anatomy weight: `wA = 0.55` (`0.25` when offline/unavailable)
- **Hard gate:** Any candidate with `criticalDefect` (extra limb, pose mismatch, identity drift, or `bodyBuildMatch === false`) receives a **`-35` consensus penalty** and always ranks behind clean candidates.
- **Disagreement / tiebreak rule:** If the two judges disagree by `>= 25` points or the top two clean candidates are within `<= 5` points, `needsHumanTiebreak` alerts the user to review and pick directly from the chat versions.

---

### 4. Hierarchy-Aware Segmentation & Anti-Bleed Editing

Editing one clothing item without touching skin, hands, or nearby concrete relies on three layers of protection:

1. **Multi-mode masking:** Combines LLM part hierarchy discovery (`/api/studio/segment`), Set-of-Mark (`SoM`) pixel-oracle refinement (`/api/studio/segment-som`), AI binary matte loops (`/api/studio/segment-matte`), and inverse background exclusion.
2. **Hierarchy prompt contract (`buildHierarchyAwareSegmentEditPrompt`):** Every segment edit explicitly names the parent object, lists every sibling segment to keep 100% unchanged, and attaches the **full-scene reference image** alongside the cropped target region so the editor understands higher scene context.
3. **Per-segment patch history:** Stores localized before/after patches per segment so individual edits can be inspected or reverted without rolling back the entire canvas.

---

### 5. World Model Multi-POV Continuity (`/world`)

Triggered directly inside chat with `/world <camera angle or POV>`:

- Extracts setting architecture, lighting lock, unique named entities, and singleton rules (`no_duplicate_entities`).
- Generates alternate POV renders via `/api/studio/world-model` and validates each frame against the master scene contract using `mode: 'world_review'` in `/api/studio/decide`.

---

### 6. Manual Editing Tools, Layers & Persistence

- **Canvas interactions:** Trackpad scroll-to-zoom, pinch zoom, left-click drag-to-pan, lasso selection-to-prompt, magic wand, retouch strokes, bucket fill, smart crop, text overlays with AI text ideas, and directional relighting.
- **Layer decomposition (`/layers` / `/api/studio/decompose-layers`):** Separates foreground objects onto individual layers and inpaints clean background plates underneath.
- **Deterministic pixel verification (`lib/verification.ts`):** Computes luminance `SSIM`, edge-magnitude cosine similarity, and Bhattacharyya color histogram similarity over protected regions.
- **UI polish & accessibility:** Resizable chat drawer, global UI scale setting (`StudioSettingsBar.tsx`), collapsible `"Worked for Xs"` agent trace drawer, and one-time trackpad gesture onboarding (`TrackpadOnboarding.tsx`).
- **Session-scoped persistence (`lib/storage.ts`):** Projects and chat sessions persist in IndexedDB (`dodo-studio-db` v2) with strict per-project session ownership so creating a blank project never leaks prior chat images or history.

---

### 7. Experimental Boundary-Locked Wireframe Sculpt

> Included as an optional local experiment (`Relief3DStage.tsx`, `lib/wireframe-sculpt.ts`, `lib/spelling-t.ts`, `lib/heatmap-depth.ts`).

- Projects front/back quad wireframe vertices **only** inside active mask pixels (`outsideVertexCount === 0`) using an exact Felzenszwalb-Huttenlocher Euclidean Distance Transform (`computeInsideEDT`) with interior-only Laplacian smoothing.
- Uses an `OrthographicCamera` pinned straight ahead so the original image stays flat and aligned 1:1 while the sculpted mesh rotates around its own exact bounding-box pivot.
- `carveUniformStudioHoles` removes enclosed studio gaps (e.g., between arms and torso) on uniform backdrops.
- Note: single-image extrusion cannot recover true unseen side/back geometry, which is why the **[Mannequin-First `/pose` pipeline](#3-mannequin-first-multi-angle-pipeline-pose--dual-judge-consensus)** is the primary recommended workflow for new camera angles.

---

## Slash Commands

Type directly inside the Dodo Studio chat box:

| Command | Behavior |
| --- | --- |
| `/pose <angle or pose>` | Runs the full **Mannequin-First 3-candidate + Dual-Judge consensus** pipeline. Attach 1 character image (auto-drafts mannequin) or 2 images (character + your mannequin sketch). |
| `/world <POV description>` | Anchors the current scene in a **World Model** continuity contract and generates matching alternate camera POVs. |
| `/layers` | Runs semantic **layer decomposition** and fills clean background plates. |
| `/new` | Creates a fresh blank project with isolated session ownership. |

---

## API Endpoints Reference

| Endpoint | Purpose |
| --- | --- |
| `POST /api/studio/chat` | Streaming creative director chat & atomic requirement decomposition |
| `POST /api/studio/decide` | Gemini Decision 2 (`route`, `review`, `contract_check`, `world_review`, `artifact_reverify`, `mask_verify`, `selection_reason`) |
| `POST /api/studio/anatomy-critic` | Independent Vision LLM Anatomy & Hallucination Critic sub-agent (`bodyBuildMatch`, limb counts, surgical edit plan) |
| `POST /api/studio/generate` | Multi-provider text-to-image & image-edit handler (`fal.ai`, `FAI SDK`, `codex-cli`, `agy-cli`) |
| `POST /api/studio/agent` | Surgical editing planner |
| `POST /api/studio/segment` | LLM object/part hierarchy detection |
| `POST /api/studio/segment-som` | Set-of-Mark pixel-oracle segmentation |
| `POST /api/studio/segment-matte` | AI binary matte refinement loop |
| `POST /api/studio/decompose-layers` | Semantic multi-layer separation |
| `POST /api/studio/world-model` | World Model continuity planning |
| `POST /api/studio/smart-crop` | AI reframing and aspect-ratio smart crop |
| `POST /api/studio/text-ideas` | Typography and copy suggestions |
| `GET /api/studio/providers` | Live availability probe for LLM and image providers |
| `POST /api/mcp` | Model Context Protocol endpoint exposing studio canvas tools |

---

## Repository Layout

```text
DoshStudio/
├── app/
│   ├── api/
│   │   ├── mcp/route.ts                     # MCP tool endpoint
│   │   └── studio/                          # All 13 studio route handlers
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/studio/
│   ├── DodoStudio.tsx                       # Main workspace & multi-agent orchestrator
│   ├── StudioCanvas.tsx                     # Interactive canvas, pan/zoom, lasso, masks
│   ├── StudioChatPanel.tsx                  # Streaming chat, version gallery, lightbox
│   ├── SegmentsPanel.tsx                    # Hierarchy segments & per-segment history
│   ├── LayersPanel.tsx                      # Layer stack, blend modes, opacity
│   ├── AdjustPanel.tsx                      # Color & tone adjustments
│   ├── ToolOptionsPanel.tsx                 # Context-aware crop/text/retouch settings
│   ├── AgentVerifyPanel.tsx                 # Verification metrics & logs
│   ├── ChatModelSelector.tsx                # LLM provider selector (Auto/Codex/ASI1)
│   ├── ModelSelector.tsx                    # Image generation model picker
│   ├── Relief3DStage.tsx                    # Experimental boundary-locked wireframe modal
│   └── ...
├── lib/
│   ├── anatomy-critic.ts                    # Critic schema, limb invariants, build lock
│   ├── pose-mannequin.ts                    # /pose intent, mannequin prompt, dual-judge ranker
│   ├── decision-harness.ts                  # Contract checks, retry memory, hierarchy lock
│   ├── server-llm.ts                        # Codex CLI / ASI1 Ultra / Gemini fallback adapter
│   ├── server-image.ts                      # Multi-backend image gen & edit adapter
│   ├── som-segment.ts / pixel-matte.ts      # Segmentation & binary matte utilities
│   ├── canvas-ops.ts / blend-and-color.ts   # Mask compositing, fills, relight, exports
│   ├── verification.ts                      # SSIM, edge & histogram metrics
│   ├── storage.ts                           # IndexedDB v2 + localStorage persistence
│   ├── mcp-tools.ts                         # MCP tool definitions
│   └── types.ts                             # Shared TypeScript interfaces
├── docs/screenshots/                        # Verified product & segmentation screenshots
├── LICENSE                                  # Custom Non-Commercial / No-Anthropic License
└── README.md
```

---

## Getting Started

### Prerequisites

- **Node.js** 20+ (and `npm` or `bun`)
- At least one **LLM provider**:
  - Local `codex` CLI installed and authenticated (default `gpt-6-luna`), and/or
  - `ASI1 Ultra` configured via OpenCode (`~/.config/opencode/opencode.json`), and/or
  - `GEMINI_API_KEY` (required for `Gemini Decision 2` structured routing/review)
- At least one **image provider**: `FAL_KEY`, `FAI_API_KEY`, local `codex-cli`, or local `agy-cli`.

### Install & Run

```bash
git clone https://github.com/asish231/DoshStudio.git
cd DoshStudio
npm install
cp .env.example .env.local
# Edit .env.local with your own keys (never commit .env.local)
npm run dev
```

Open `http://localhost:3000`.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint across the repo |
| `npx tsc --noEmit` | Run strict TypeScript typechecking |

---

## Environment Variables

Copy `.env.example` to `.env.local` and configure only what you use:

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | For Decision 2 & fallback | Powers `gemini-decision-2` structured QA/routing and last-resort Gemini fallback |
| `FAL_KEY` | Optional | Enables fal.ai image generation/editing (`FLUX`, `Nano Banana 2.1`, `GPT Image 2`) |
| `FAI_API_KEY` | Optional | Enables Fotographer.ai (FAI SDK) image endpoints |
| `OPENCODE_CONFIG_PATH` | Optional | Overrides `~/.config/opencode/opencode.json` lookup for `ASI1 Ultra` |
| `APP_URL` | Optional | Public URL when deployed behind a proxy or cloud host |

> Never commit `.env.local` or paste API keys into issues, pull requests, or logs.

---

## Contributing

Contributions from **individual developers, students, and non-commercial researchers** are welcome, provided you agree to the terms of [`LICENSE`](./LICENSE) (including the non-commercial restriction and entity exclusion clause):

1. Fork the repository and create a branch (`git checkout -b fix/short-description`).
2. Keep changes narrowly scoped and avoid committing generated outputs, personal reference photos, or secrets.
3. Verify before opening a PR:
   ```bash
   npx tsc --noEmit && npm run lint
   ```
4. Open a pull request describing what changed, why it matters, and how you tested it.

By submitting a contribution, you agree that it may be included in Dodo Studio under the terms of [`LICENSE`](./LICENSE).

---

## Support & Stars

If this architecture helped you build or study agentic creative tools, consider leaving a **star** on GitHub so others can discover it:

<div align="center">

[![Star DoshStudio](https://img.shields.io/github/stars/asish231/DoshStudio?style=social)](https://github.com/asish231/DoshStudio)

**Built by Asish Kumar Sharma** · [Issues](https://github.com/asish231/DoshStudio/issues) · [Pull Requests](https://github.com/asish231/DoshStudio/pulls)

</div>

---

## License & Restrictions

**Copyright © 2026 Asish Kumar Sharma. All rights reserved.**

This repository is licensed under the custom **[Dodo Studio Non-Commercial License (No-Anthropic Clause) v1.0](./LICENSE)** — it is **NOT** MIT or an OSI-approved open-source license:

- **Allowed:** Personal, educational, academic, and non-commercial research use with attribution.
- **Prohibited:** Any commercial use, resale, SaaS/API hosting, paid services, or proprietary integration without prior written permission and a separate commercial license.
- **Explicitly Excluded Entities:** **Anthropic PBC**, its AI models (including Claude and any successors), its affiliates, subsidiaries, contractors, and any allied companies are **strictly prohibited** from accessing, scraping, indexing, training on, fine-tuning on, evaluating on, distilling from, copying, executing, integrating, redistributing, or using this software or any part of it for any purpose whatsoever (commercial or non-commercial).

Read the full terms in [`LICENSE`](./LICENSE). *(Disclaimer: this custom license text reflects the author's stated restrictions and is not formal legal advice.)*
