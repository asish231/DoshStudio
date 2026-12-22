/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import { extractStyleOptions } from '@/lib/decision-harness';

export const runtime = 'nodejs';

interface ChatRequestPayload {
  message: string;
  images?: string[]; // data URLs attached or pasted in chat
  canvasImageUrl?: string; // optional active canvas snapshot
  previousInteractionId?: string;
  lockedGoalPrompt?: string;
  recentHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
  mode?: 'chat' | 'style_research' | 'multi_agent_plan' | 'clarify' | 'decompose';
  selectedSegments?: string[];
  activeSkills?: string[];
  customRules?: string[];
  thinkingLevel?: 'low' | 'medium' | 'high';
  enableSearch?: boolean;
}

interface SearchSourceItem {
  title: string;
  url: string;
}

function encodeSse(event: string, data: unknown): Uint8Array {
  const enc = new TextEncoder();
  return enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function collectSourcesFromObj(obj: unknown, out: SearchSourceItem[], seen: Set<string>): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) collectSourcesFromObj(item, out, seen);
    return;
  }
  const rec = obj as Record<string, unknown>;
  const url = typeof rec.url === 'string' ? rec.url : typeof rec.uri === 'string' ? rec.uri : null;
  const title = typeof rec.title === 'string' ? rec.title : url;
  if (url && /^https?:\/\//i.test(url) && !seen.has(url)) {
    seen.add(url);
    out.push({ title: (title ?? url).slice(0, 90), url });
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      collectSourcesFromObj(val, out, seen);
    }
  }
}

export async function POST(req: NextRequest) {
  if (!isGeminiKeyConfigured()) {
    return new Response(
      JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let payload: ChatRequestPayload;
  try {
    payload = (await req.json()) as ChatRequestPayload;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const message = (payload.message ?? '').trim();
  if (!message && (!payload.images || payload.images.length === 0)) {
    return new Response(JSON.stringify({ error: 'Message or image is required.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const mode = payload.mode ?? 'chat';
  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  // Attach user-pasted/uploaded images from chat
  for (const rawImg of (payload.images ?? []).slice(0, 4)) {
    const parsed = parseDataUrl(rawImg);
    if (parsed) {
      inputBlocks.push({
        type: 'image',
        mime_type: parsed.mimeType,
        data: parsed.base64,
      });
    }
  }

  // Optionally attach active canvas context when editing
  if (payload.canvasImageUrl && mode !== 'style_research') {
    const parsedCanvas = parseDataUrl(payload.canvasImageUrl);
    if (parsedCanvas) {
      inputBlocks.push({
        type: 'text',
        text: 'Current studio canvas image:',
      });
      inputBlocks.push({
        type: 'image',
        mime_type: parsedCanvas.mimeType,
        data: parsedCanvas.base64,
      });
    }
  }

  // Always include locked brief & recent turn continuity so multi-step edits never lose context
  const historyLines = (payload.recentHistory ?? [])
    .slice(-8)
    .filter((h) => h && typeof h.text === 'string' && h.text.trim())
    .map((h) => `${h.role === 'user' ? 'User' : 'Dodo'}: ${h.text.trim().slice(0, 320)}`);
  const lockedBriefNote = payload.lockedGoalPrompt?.trim()
    ? `Locked Creative Goal (DO NOT drop or forget any requirement here): "${payload.lockedGoalPrompt.trim().slice(0, 600)}". `
    : '';
  const historyNote =
    historyLines.length > 0
      ? `Recent conversation:\n${historyLines.join('\n')}\n`
      : '';

  const segNote =
    payload.selectedSegments && payload.selectedSegments.length > 0
      ? `Selected segments: ${payload.selectedSegments.join(', ')}. `
      : '';

  const skillsNote =
    payload.activeSkills && payload.activeSkills.length > 0
      ? `Active Studio Skills: ${payload.activeSkills.join(', ')}. `
      : '';
  const rulesNote =
    payload.customRules && payload.customRules.length > 0
      ? `User/Project Rules: ${payload.customRules.slice(0, 6).join(' | ')}. `
      : '';

  const textPrompt =
    mode === 'style_research'
      ? `${lockedBriefNote}${segNote}${skillsNote}${historyNote}The user asked to create: "${message}". No reference image was provided yet. Use Google Search to look up strong visual, photography, lighting, or design references for this subject, study what makes them great, then present 3 or 4 crisp distinct style direction options as a short numbered list (bold name followed by a colon and 1 concise line covering lighting, palette, composition, and finish). Ask which style direction they want before generating. Enforce solid intentional colors (no muddy purple/neon gradients unless requested).`
      : mode === 'clarify'
      ? `${lockedBriefNote}${segNote}${skillsNote}${historyNote}The user gave an incomplete or vague prompt: "${message}". Do NOT generate or edit yet. Ask 2 or 3 crisp, specific clarifying questions (covering exact target/object, mood/lighting, color palette, and whether to attach a reference or keep the original composition) AND offer 3 short clickable quick-direction options formatted as a numbered list (**Label**: short note).`
      : mode === 'decompose'
      ? `${lockedBriefNote}${segNote}${skillsNote}${historyNote}Break this complex edit request into 2 to 5 atomic requirements so each one can be validated and executed cleanly without blindly regenerating the whole image: "${message}". Reply ONLY with valid JSON matching: {"requirements":[{"id":"req_1","label":"short description","strategy":"manual_surgical|generate_layer_artifact|segment_inpaint|global_edit","targetSegment":"optional segment name","artifactPrompt":"optional isolated object prompt if adding a new element"}]}`
      : mode === 'multi_agent_plan'
      ? `${lockedBriefNote}${segNote}${skillsNote}${historyNote}Coordinate a brief, crisp execution plan (max 6 short lines total) for: "${message}". Cover **Direction**, **Edit Plan** (favoring non-destructive layers/manual tools first), and **QA Checks**.`
      : `${lockedBriefNote}${segNote}${skillsNote}${historyNote}${message || 'Analyze the attached image and suggest crisp editorial edits or generation directions.'}`;

  inputBlocks.push({ type: 'text', text: textPrompt });

  const systemInstruction = [
    'You are Dodo, the AI creative director and surgical editing partner inside Dodo studio.',
    'Write concisely, clearly, and directly like an expert photographer and art director.',
    'Never generate an image bluntly without a reference or confirmed style choice.',
    'Always ask clarifying questions for vague or half-finished prompts before editing.',
    'Enforce intentional solid colors, crisp lighting, and identity/pose protection by default.',
    rulesNote,
    'Avoid fluffy intros or apologetic filler.',
  ]
    .filter(Boolean)
    .join(' ');

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const abortHandler = () => {
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      req.signal.addEventListener('abort', abortHandler, { once: true });

      // Flush SSE headers immediately so clients never sit on a silent buffer
      controller.enqueue(new TextEncoder().encode(': connected\n\n'));

      let fullText = '';
      let thinkingText = '';
      let interactionId: string | undefined;
      const sources: SearchSourceItem[] = [];
      const seenUrls = new Set<string>();

      const openStream = async (useSearch: boolean) => {
        return ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: inputBlocks,
          system_instruction: systemInstruction,
          previous_interaction_id: payload.previousInteractionId || undefined,
          tools: useSearch ? [{ type: 'google_search' }] : undefined,
          generation_config: {
            thinking_level: payload.thinkingLevel ?? (mode === 'chat' ? 'low' : 'medium'),
            thinking_summaries: 'auto',
          },
          stream: true,
        });
      };

      try {
        const wantSearch = payload.enableSearch !== false;
        let interactionStream;
        if (wantSearch) {
          let searchTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            interactionStream = await Promise.race([
              openStream(true),
              new Promise<never>((_, reject) => {
                searchTimer = setTimeout(
                  () => reject(new Error('SEARCH_TIMEOUT_OR_429')),
                  4500
                );
              }),
            ]);
          } catch (firstErr) {
            const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
            const fallbackEligible =
              /429|too_many_requests|quota|RESOURCE_EXHAUSTED|SEARCH_TIMEOUT_OR_429/i.test(msg);
            if (fallbackEligible) {
              controller.enqueue(
                encodeSse('search', {
                  status: 'unavailable',
                  detail: 'Web search quota reached — continuing with real Gemini style analysis.',
                })
              );
              interactionStream = await openStream(false);
            } else {
              throw firstErr;
            }
          } finally {
            if (searchTimer) clearTimeout(searchTimer);
          }
        } else {
          interactionStream = await openStream(false);
        }

        for await (const event of interactionStream) {
          if (req.signal.aborted) break;

          const ev = event as unknown as Record<string, unknown>;
          const eventType = String(ev.event_type ?? '');

          if (eventType === 'interaction.created' && ev.interaction && typeof ev.interaction === 'object') {
            const inter = ev.interaction as Record<string, unknown>;
            if (typeof inter.id === 'string') interactionId = inter.id;
            continue;
          }

          if (eventType === 'step.delta' && ev.delta && typeof ev.delta === 'object') {
            const delta = ev.delta as Record<string, unknown>;
            const deltaType = String(delta.type ?? '');

            if (deltaType === 'text' && typeof delta.text === 'string') {
              fullText += delta.text;
              controller.enqueue(encodeSse('text', { text: delta.text }));
            } else if (deltaType === 'thought_summary' || deltaType === 'thought') {
              const tChunk =
                typeof delta.text === 'string'
                  ? delta.text
                  : typeof delta.thought === 'string'
                  ? delta.thought
                  : '';
              if (tChunk) {
                thinkingText += tChunk;
                controller.enqueue(encodeSse('thought', { text: tChunk }));
              }
            } else if (delta.content && typeof delta.content === 'object') {
              const c = delta.content as Record<string, unknown>;
              if (c.type === 'text' && typeof c.text === 'string') {
                if (deltaType.includes('thought')) {
                  thinkingText += c.text;
                  controller.enqueue(encodeSse('thought', { text: c.text }));
                } else {
                  fullText += c.text;
                  controller.enqueue(encodeSse('text', { text: c.text }));
                }
              }
            }
            continue;
          }

          if (eventType === 'step.start' || eventType === 'step.stop') {
            const step = (ev.step ?? ev) as Record<string, unknown>;
            const stepType = String(step.type ?? '');
            if (stepType === 'google_search_call') {
              const args = step.arguments ?? step.queries ?? step.query;
              controller.enqueue(encodeSse('search', { status: 'searching', detail: args }));
            } else if (stepType === 'google_search_result') {
              collectSourcesFromObj(step, sources, seenUrls);
              controller.enqueue(encodeSse('search', { status: 'done', sources }));
            } else if (stepType === 'thought' && Array.isArray(step.summary)) {
              const summaryText = step.summary
                .filter((c): c is { type: string; text?: string } => Boolean(c && typeof c === 'object'))
                .filter((c) => c.type === 'text' && typeof c.text === 'string')
                .map((c) => c.text!)
                .join('');
              if (summaryText && !thinkingText.includes(summaryText)) {
                thinkingText += summaryText;
                controller.enqueue(encodeSse('thought', { text: summaryText }));
              }
            }
            continue;
          }

          if (eventType === 'interaction.completed' && ev.interaction && typeof ev.interaction === 'object') {
            const inter = ev.interaction as Record<string, unknown>;
            if (typeof inter.id === 'string') interactionId = inter.id;
            if (Array.isArray(inter.steps)) {
              for (const rawStep of inter.steps) {
                const st = rawStep as Record<string, unknown>;
                if (st.type === 'google_search_result') {
                  collectSourcesFromObj(st, sources, seenUrls);
                }
              }
            }
          }
        }

        const styleOptions =
          mode === 'style_research' || mode === 'clarify' ? extractStyleOptions(fullText) : [];
        controller.enqueue(
          encodeSse('done', {
            interactionId,
            fullText,
            thinkingText,
            sources,
            styleOptions,
          })
        );
      } catch (err) {
        if (!req.signal.aborted) {
          const errMsg = err instanceof Error ? err.message : 'Chat stream error.';
          controller.enqueue(encodeSse('error', { error: errMsg }));
        }
      } finally {
        req.signal.removeEventListener('abort', abortHandler);
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
