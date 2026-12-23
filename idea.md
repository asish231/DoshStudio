Yes — that actually works really well if you **don't** ask `gemini-decision-2` to invent raw pixel coordinates directly. Instead, let **classical pixel CV draw the exact edges** and let **`gemini-decision-2` act as a batched probability oracle** (turning its calibrated `noul` probabilities into an **automatic GrabCut trimap** or **Set-of-Mark region classifier**).

Because `decisions.create` evaluates the shared `input` image prefix **once** across all questions in a call, you can ask dozens of region questions in parallel per round.

---

### The Best Algorithm: Set-of-Mark Superpixels → Decision Trimap → Pixel Snap

```mermaid
flowchart LR
  A["1. Local CV (0 API calls)<br/>SLIC superpixels / edge regions<br/>(25-40 clean shapes)"] --> B["2. Render SoM overlay<br/>Draw bold IDs 1..N<br/>on region centers"]
  B --> C["3. gemini-decision-2 batch<br/>(1 shared-image call)<br/>noul/choice per region ID"]
  C --> D["4. Auto-Trimap + Merge<br/>p > 0.80 = FG<br/>p < 0.20 = BG<br/>0.20-0.80 = uncertain"]
  D --> E{"Uncertain border<br/>still large?"}
  E -- Yes (max 2-3 passes) --> F["Crop to uncertain band<br/>Re-split finer w/ bold IDs"]
  F --> C
  E -- No --> G["5. Local GrabCut / matting<br/>+ Marching Squares contour<br/>+ Douglas-Peucker simplify"]
```

#### Step 1 — Local Pixel Pre-Segmentation (~20 ms, pure JS on Canvas)
Run **SLIC superpixels** (or edge-aware color region merging) in the browser to split the image into **~25–40 pixel-accurate regions**. Every boundary already hugs real color/edge transitions — far sharper than an LLM guessing 12 `(x, y)` points.

#### Step 2 — Set-of-Mark (SoM) Overlay (Critical!)
Vision models are bad at guessing blind coordinates, but **much** better at reading big visual labels. Draw crisp, high-contrast numbered tags (`1`, `2`, `3`, …) at each region's interior centroid, with thin outline borders, and send `[original, numbered_overlay]` as the shared `input`.

#### Step 3 — Batched `gemini-decision-2` Questions (1 call per pass)
Depending on the mode:
- **Mode A — Target a specific object** (e.g. `"jacket"`, `"watch"`, or user prompt/click):
  - Ask one `noul` per region: `"Is region #i part of <target>?"`
  - Every region returns a calibrated probability `p_i ∈ [0, 1]`.
- **Mode B — Full-scene auto-segment (no LLM naming):**
  - Ask one `choice` per region over a **closed studio taxonomy** (e.g. `face`, `hair`, `body_skin`, `upper_clothing`, `lower_clothing`, `footwear`, `accessory`, `held_prop`, `plant`, `furniture`, `product`, `animal`, `wall_backdrop`, `sky_ground`, `other_fg` — `choice` supports up to 255 options!).
  - Ask one `noul` per region: `"Is region #i a protected face/identity area?"`
  - For touching regions that share a class (or `"other_fg"`), optionally ask batched pairwise `noul`: `"Do adjacent regions #i and #j belong to the same physical object?"` → merge connected components.

#### Step 4 — Iterative Zoom / Quadtree Refinement (Only on Uncertain Borders)
Use `p_i` directly as a **3-state trimap**:
- **`p_i >= 0.80`** → locked **foreground** (don't re-query!)
- **`p_i <= 0.20`** → locked **background** (don't re-query!)
- **`0.20 < p_i < 0.80`** → **uncertain band**

Only crop tightly around the uncertain zone (with ~15% padding), subdivide *just that strip* into finer superpixels (or a 4×4 labeled grid), re-draw big readable IDs, and re-run `gemini-decision-2`.
- Pass 1 = whole frame (coarse lock)
- Pass 2 = zoomed uncertain border (effective 3–4× sharper resolution)
- Pass 3 (optional) = hair/thin-edge cleanup

*(Alternative pure-grid variant when you don't want superpixels first: Pass 1 = 4×4 grid `A1..D4` → `noul` per cell → crop to active cells → Pass 2 = 4×4 sub-grid → 16×16 effective resolution in 2 calls, then snap inside the uncertain cells.)*

#### Step 5 — Classical Pixel Edge Snap + Polygon Export
Run local **GrabCut / guided filter / color-affinity flood-fill** seeded strictly by the locked FG (`p >= 0.80`) and BG (`p <= 0.20`) pixels, extract the smooth vector outline with **Marching Squares + Douglas-Peucker simplification**, and feed that straight into DoshStudio's existing `StudioSegment.polygon` format.

*(And for `"other_fg"` objects that don't fit the fixed taxonomy, you still get the exact cutout mask — if you want a nice human name like `"chronograph watch"`, you only send that tiny cropped PNG to a cheap captioner once, or just name it `"Object 1"`.)*

---

### Why This Beats Both Extremes
- **vs. asking an LLM for polygon points:** LLMs hallucinate floating-point vertices and cut off arms/hair; here **pixels define the edges** and the model only answers yes/no/which-class on big numbered chunks.
- **vs. raw grid-only decision calls:** Pure grids look blocky; pairing with **SLIC + GrabCut** turns coarse probabilities into smooth, sub-pixel cutouts.
- **Bonus:** Zero new ML weights, zero GPU needed, runs client-side in Canvas except the tiny batched decision calls.

### Real Limits & What to Benchmark First
1. **Number clutter:** Don't put 150 tiny IDs on one image — keep it around **25–40 regions per call** (or **16 grid cells** per zoom pass) so the decision model can actually read the tags.
2. **Resolution & latency:** We haven't yet tested how accurately `gemini-decision-2` reads SoM tags at `low` vs `medium` resolution, or whether there's an undocumented question-count / latency sweet spot per request (SDK types don't state a hard max on `questions` keys).
3. **Hair / thin transparent strands / dark-on-dark:** Color-based SLIC + GrabCut still struggles there compared to a dedicated segmentation model (e.g. SAM 2 / BiRefNet), though the zoomed Pass 2–3 trimap helps a lot.

If you want to explore this after the current task finishes, the cleanest first test is a standalone prototype script on `studio-watch.jpg` and `street-runner.jpg` (SLIC + numbered overlay + 1–2 `gemini-decision-2` passes + contour overlay image) to see accuracy, token cost, and speed side-by-side against Codex CLI polygons. *(No files were touched.)*