import type { ResolvedLlmProvider } from './llm-providers';
import type { SearchSourceItem, StudioChatSession } from './types';

export interface ChatStreamCallbacks {
  onThought?: (delta: string) => void;
  onText?: (delta: string) => void;
  onSearch?: (status: string, sources?: SearchSourceItem[]) => void;
  onDone?: (payload: {
    interactionId?: string;
    fullText: string;
    thinkingText: string;
    sources: SearchSourceItem[];
    styleOptions: string[];
    provider?: ResolvedLlmProvider;
    model?: string;
    fallbackUsed?: boolean;
  }) => void;
  onError?: (error: string) => void;
}

export async function consumeStudioChatStream(
  res: Response,
  callbacks: ChatStreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  if (!res.body) {
    throw new Error('Chat stream response has no readable body.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    let dataStr = '';
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataStr += line.slice(5).trim();
      }
    }
    if (!dataStr) return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(dataStr) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'thought' && typeof parsed.text === 'string') {
      callbacks.onThought?.(parsed.text);
    } else if (eventName === 'text' && typeof parsed.text === 'string') {
      callbacks.onText?.(parsed.text);
    } else if (eventName === 'search') {
      const srcs = Array.isArray(parsed.sources) ? (parsed.sources as SearchSourceItem[]) : undefined;
      callbacks.onSearch?.(String(parsed.status ?? 'searching'), srcs);
    } else if (eventName === 'done') {
      callbacks.onDone?.({
        interactionId: typeof parsed.interactionId === 'string' ? parsed.interactionId : undefined,
        fullText: typeof parsed.fullText === 'string' ? parsed.fullText : '',
        thinkingText: typeof parsed.thinkingText === 'string' ? parsed.thinkingText : '',
        sources: Array.isArray(parsed.sources) ? (parsed.sources as SearchSourceItem[]) : [],
        styleOptions: Array.isArray(parsed.styleOptions) ? (parsed.styleOptions as string[]) : [],
        provider:
          parsed.provider === 'codex' || parsed.provider === 'asi-ultra' || parsed.provider === 'gemini'
            ? parsed.provider
            : undefined,
        model: typeof parsed.model === 'string' ? parsed.model : undefined,
        fallbackUsed: typeof parsed.fallbackUsed === 'boolean' ? parsed.fallbackUsed : undefined,
      });
    } else if (eventName === 'error') {
      callbacks.onError?.(typeof parsed.error === 'string' ? parsed.error : 'Stream error.');
    }
  };

  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      return;
    }
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf('\n\n');
    while (sep !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (block.trim()) dispatchBlock(block);
      sep = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) dispatchBlock(buffer);
}

const CHAT_STORAGE_KEY = 'dodo_studio_chats_v1';

export function createEmptyChatSession(title = 'New chat'): StudioChatSession {
  const ts = Date.now();
  return {
    id: `chat_${ts}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    messages: [],
    updatedAt: ts,
  };
}

export function loadChatSessionsLocal(): StudioChatSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StudioChatSession[];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function saveChatSessionsLocal(sessions: StudioChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Store lightweight metadata index in localStorage as a fallback only;
    // full images & blobs live in IndexedDB (`saveChatSessionsIdb`).
    const compact = sessions.slice(0, 15).map((s) => ({
      ...s,
      messages: s.messages.slice(-40).map((m) => ({
        ...m,
        isStreaming: false,
        generatedImageUrl:
          m.generatedImageUrl && m.generatedImageUrl.length <= 220_000
            ? m.generatedImageUrl
            : undefined,
        images: m.images?.map((img) =>
          img.dataUrl.length > 180_000 ? { ...img, dataUrl: '' } : img
        ),
        worldModel: m.worldModel
          ? {
              ...m.worldModel,
              establishingShotUrl:
                m.worldModel.establishingShotUrl &&
                m.worldModel.establishingShotUrl.length > 180_000
                  ? undefined
                  : m.worldModel.establishingShotUrl,
              cameraShots: m.worldModel.cameraShots.map((shot) => ({
                ...shot,
                imageUrl:
                  shot.imageUrl && shot.imageUrl.length > 180_000 ? undefined : shot.imageUrl,
              })),
            }
          : undefined,
      })),
    }));
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
