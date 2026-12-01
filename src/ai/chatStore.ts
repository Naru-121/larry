// Ask Larry conversations, keyed by document hash. The store outlives the panel, so an answer
// keeps streaming (and lands in the right document) when the user switches tabs or panels.
import { create } from 'zustand';
import type { AIChatRequest } from '../types';
import { aiCancel, aiChatStream } from '../lib/tauri';

export interface Message { role: 'user' | 'assistant'; content: string; stopped?: boolean }
export interface Busy { requestId: string; text: string }

/** Streams one request; resolves with the full answer. */
export type Runner = (req: AIChatRequest, onToken: (token: string) => void, requestId: string) => Promise<string>;
/** Builds the provider request for a document from its conversation so far (last item = the question). */
export type Builder = (hash: string, history: Message[]) => Promise<AIChatRequest>;

interface Deps {
  build: Builder;
  run: Runner;
  cancel: (requestId: string) => void;
}

// Module constants, so selectors that fall back to "nothing yet" return the same reference every time.
const EMPTY_MESSAGES: Message[] = [];
export const EMPTY_QUEUE: string[] = [];

const notConfigured: Builder = async () => { throw new Error('Larry is not set up to answer yet'); };
let deps: Deps = {
  build: notConfigured,
  run: (req, onToken, requestId) => aiChatStream(req, onToken, requestId),
  cancel: (requestId) => { void aiCancel(requestId).catch(() => {}); },
};

/** AskPanel registers how to build a request; tests replace the runner and the cancel call. */
export function configureChat(patch: Partial<Deps>): void {
  deps = { ...deps, ...patch };
}

interface ChatState {
  chats: Record<string, Message[]>;
  busy: Record<string, Busy | null>;
  queue: Record<string, string[]>;
  errors: Record<string, string | null>;
  /** Sends now, or queues the prompt behind the answer in progress for this document. */
  send(hash: string, prompt: string): Promise<void>;
  /** Stops the answer in progress: keeps the partial text, cancels the request, frees the document. */
  stop(hash: string): void;
  clear(hash: string): void;
}

/**
 * The history a provider request is built from. An empty answer (a Stop before the first token keeps one,
 * so the panel can show "(stopped)") is left out: providers reject empty message content.
 */
const sendable = (history: Message[]): Message[] => history.filter((m) => m.role === 'user' || m.content.trim());

const newId = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const useChatStore = create<ChatState>()((set, get) => {
  /** True while `requestId` is still the answer in progress for `hash` (not stopped, not superseded). */
  const isCurrent = (hash: string, requestId: string) => get().busy[hash]?.requestId === requestId;

  async function runPrompt(hash: string, prompt: string): Promise<void> {
    const requestId = newId();
    set((s) => ({
      chats: { ...s.chats, [hash]: [...(s.chats[hash] ?? EMPTY_MESSAGES), { role: 'user', content: prompt }] },
      busy: { ...s.busy, [hash]: { requestId, text: '' } },
    }));
    try {
      const req = await deps.build(hash, sendable(get().chats[hash] ?? EMPTY_MESSAGES));
      if (!isCurrent(hash, requestId)) return; // stopped while the key was being read
      const answer = await deps.run(req, (token) => {
        set((s) => {
          const b = s.busy[hash];
          return b?.requestId === requestId ? { busy: { ...s.busy, [hash]: { requestId, text: b.text + token } } } : {};
        });
      }, requestId);
      if (!isCurrent(hash, requestId)) return; // stopped: Stop already kept the partial text
      if (!answer) throw new Error('the provider sent no text');
      set((s) => ({
        chats: { ...s.chats, [hash]: [...(s.chats[hash] ?? EMPTY_MESSAGES), { role: 'assistant', content: answer }] },
        busy: { ...s.busy, [hash]: null },
      }));
    } catch (e: any) {
      if (!isCurrent(hash, requestId)) return;
      set((s) => ({
        busy: { ...s.busy, [hash]: null },
        errors: { ...s.errors, [hash]: `Larry couldn't get an answer: ${e?.message || e}` },
      }));
    }
    return startNext(hash);
  }

  /** Sends the next queued prompt for `hash`, if the document is free. */
  function startNext(hash: string): Promise<void> {
    const queue = get().queue[hash] ?? EMPTY_QUEUE;
    if (!queue.length || get().busy[hash]) return Promise.resolve();
    const [next, ...rest] = queue;
    set((s) => ({ queue: { ...s.queue, [hash]: rest } }));
    return runPrompt(hash, next);
  }

  return {
    chats: {},
    busy: {},
    queue: {},
    errors: {},

    send(hash, prompt) {
      const text = prompt.trim();
      if (!text) return Promise.resolve();
      // only a prompt the user sends clears the last error; a queued prompt starting does not
      set((s) => ({ errors: { ...s.errors, [hash]: null } }));
      if (get().busy[hash]) {
        set((s) => ({ queue: { ...s.queue, [hash]: [...(s.queue[hash] ?? EMPTY_QUEUE), text] } }));
        return Promise.resolve();
      }
      return runPrompt(hash, text);
    },

    stop(hash) {
      const b = get().busy[hash];
      if (!b) return;
      deps.cancel(b.requestId);
      set((s) => ({
        busy: { ...s.busy, [hash]: null },
        // Stop ends the document's queue too: the queued prompts are dropped, not sent on
        queue: { ...s.queue, [hash]: EMPTY_QUEUE },
        // keeps the partial answer; empty when stopped before the first token (shown as "(stopped)", never sent)
        chats: { ...s.chats, [hash]: [...(s.chats[hash] ?? EMPTY_MESSAGES), { role: 'assistant', content: b.text, stopped: true }] },
      }));
    },

    clear(hash) {
      if (get().busy[hash]) get().stop(hash);
      set((s) => ({
        chats: { ...s.chats, [hash]: EMPTY_MESSAGES },
        queue: { ...s.queue, [hash]: EMPTY_QUEUE },
        errors: { ...s.errors, [hash]: null },
      }));
    },
  };
});
