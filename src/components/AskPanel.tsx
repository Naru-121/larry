import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { aiModels, hasCredential } from '../lib/tauri';
import { buildContext } from '../ai/context';
import { SYSTEM_PROMPT } from '../ai/client';
import { AI_SERVICE, getProvider } from '../ai/providers';
import { configureChat, EMPTY_QUEUE, useChatStore, type Message } from '../ai/chatStore';
import type { AIChatRequest } from '../types';
import { AiMarkdown } from './AiMarkdown';

const EMPTY_MESSAGES: Message[] = [];

const QUICK = [
  ['Summarise page', 'Summarise the key points of the current page in 3-5 bullets.'],
  ['Explain simply', 'Explain the main idea of the current page in plain language.'],
  ['Key terms', 'List the important technical terms on this page and define each briefly.'],
  ['Quiz me', 'Ask me 3 short questions about this page to check I understood it. Give the answers at the end, hidden under "Answers".'],
];

/**
 * Builds the provider request for one document. Runs from the chat store, possibly long after
 * this panel unmounted, so it reads the document and settings at call time, not from props.
 * `history` ends with the question.
 */
async function buildRequest(hash: string, history: Message[]): Promise<AIChatRequest> {
  const state = useStore.getState();
  const file = state.files.find((f) => f.hash === hash);
  if (!file) throw new Error('that document is no longer open');
  const settings = state.settings;
  const provider = getProvider(settings?.ai_provider ?? 'openai');
  const baseUrl = settings?.ai_base_url || provider.defaultBaseUrl;
  const model = settings?.ai_model || provider.defaultModel;

  const question = history[history.length - 1]?.content ?? '';
  const docText = file.markdown ?? Object.entries(file.pageMarkdown ?? {})
    .sort(([a], [b]) => Number(a) - Number(b)).map(([p, t]) => `<!-- page ${p} -->\n\n${t}`).join('\n\n');
  const ctx = buildContext(docText, file.page || 1, question, { contextLimit: settings?.ai_context_limit ?? 8192 });
  // The key stays in Rust: an empty key tells the backend to read it from the credential store.
  const recent = history.slice(-8).map((m) => ({ role: m.role, content: m.content }));
  return {
    provider: provider.id,
    base_url: baseUrl,
    api_key: '',
    model,
    stream: true,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...recent.slice(0, -1),
      { role: 'user', content: `${ctx.text}\n\nQUESTION: ${question}` },
    ],
  };
}

configureChat({ build: buildRequest });

export const AskPanel: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const settings = useStore((s) => s.settings);
  const pending = useStore((s) => s.pendingPrompt);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const provider = getProvider(settings?.ai_provider ?? 'openai');
  const baseUrl = settings?.ai_base_url || provider.defaultBaseUrl;
  const model = settings?.ai_model || provider.defaultModel;

  // conversation state is per document and lives in the chat store, so it survives panel switches
  const hash = file?.hash ?? '';
  const messages = useChatStore((s) => (hash ? s.chats[hash] : undefined) ?? EMPTY_MESSAGES);
  const busy = useChatStore((s) => (hash ? s.busy[hash] : null) ?? null);
  const queued = useChatStore((s) => (hash ? s.queue[hash] : undefined) ?? EMPTY_QUEUE);
  const error = useChatStore((s) => (hash ? s.errors[hash] : null) ?? null);

  const [input, setInput] = useState('');
  const [health, setHealth] = useState<{ state: 'checking' | 'ok' | 'nokey' | 'down'; detail?: string }>({ state: 'checking' });
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages.length, busy?.text]);

  // check the key + endpoint before the first question
  useEffect(() => {
    if (settingsOpen) return;
    let cancelled = false;
    (async () => {
      setHealth({ state: 'checking' });
      const hasKey = await hasCredential(AI_SERVICE, provider.id).catch(() => false);
      if (!hasKey) { if (!cancelled) setHealth({ state: 'nokey' }); return; }
      try {
        await aiModels(provider.id, baseUrl);
        if (!cancelled) setHealth({ state: 'ok' });
      } catch (e: any) {
        if (!cancelled) setHealth({ state: 'down', detail: String(e?.message || e) });
      }
    })();
    return () => { cancelled = true; };
  }, [provider.id, baseUrl, settingsOpen]);

  // a prompt from elsewhere in the app (askAbout) goes to the document on screen
  useEffect(() => {
    if (!pending || !hash) return;
    useStore.getState().clearPendingPrompt();
    void useChatStore.getState().send(hash, pending);
  }, [pending, hash]);

  if (!file) return <div className="retro-dim p-2">Open a PDF and Larry will read it with you.</div>;
  const goSettings = () => useStore.getState().set({ settingsOpen: true });
  const submit = (text: string) => {
    setInput('');
    void useChatStore.getState().send(hash, text);
  };
  const onCite = (p: number) => useStore.getState().requestPage(p, true);

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="ask-panel">
      <div className="flex items-center gap-2 pb-2 text-[12px]">
        <span className={`led ${health.state === 'ok' ? '' : 'busy'}`} style={health.state === 'nokey' || health.state === 'down' ? { background: 'var(--danger)', boxShadow: '0 0 6px var(--danger)', animation: 'none' } : undefined} data-testid="ai-health" data-state={health.state} />
        <span className="truncate">{provider.label}</span>
        <span className="retro-dim truncate">· {model}</span>
        <span className="flex-1" />
        <button className="retro-btn" style={{ height: 22 }} onClick={() => useChatStore.getState().clear(hash)} title="Clear this conversation (stops a running answer first)">Clear</button>
      </div>

      {(health.state === 'nokey' || health.state === 'down') && (
        <div className="retro-panel mb-2" data-testid="ai-setup" style={{ boxShadow: 'none' }}>
          <div className="retro-titlebar">{health.state === 'nokey' ? 'API KEY NEEDED' : 'NO CONNECTION'}</div>
          <div className="p-2.5 text-[12px] leading-snug">
            {health.state === 'nokey'
              ? <>Larry thinks with a cloud model of your choice. Add an API key in <b>Settings → AI</b> (Gemini and Groq have free tiers). Keys live in your system keyring (Secret Service / gnome-keyring / KWallet).</>
              : <span className="break-words">{baseUrl}: {health.detail}</span>}
            <div className="mt-2"><button className="retro-btn retro-btn-accent" onClick={goSettings}>Open AI settings</button></div>
          </div>
        </div>
      )}

      <div ref={logRef} className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1" data-testid="chat-log">
        {messages.length === 0 && !busy && <div className="retro-dim text-[12px] p-1">Ask anything about this document. Larry cites pages as clickable [p. N].</div>}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'bevel-in p-2 chat-text' : 'p-2 chat-text'} style={{ background: m.role === 'user' ? 'var(--surface-sunk)' : 'transparent' }} data-testid={`chat-${m.role}`}>
            <div className="font-pixel chat-who retro-dim mb-0.5">{m.role === 'user' ? 'YOU' : 'LARRY'}</div>
            {m.role === 'assistant'
              ? <>
                  {m.content && <AiMarkdown content={m.content} onCite={onCite} />}
                  {m.stopped && <div className="font-pixel text-[14px] retro-dim" data-testid="chat-stopped">(stopped)</div>}
                </>
              : <div className="whitespace-pre-wrap">{m.content}</div>}
          </div>
        ))}
        {busy && (
          <div className="p-2 chat-text" data-testid="chat-streaming">
            <div className="font-pixel chat-who retro-dim mb-0.5">LARRY</div>
            {busy.text ? <AiMarkdown content={busy.text} onCite={onCite} /> : <span className="font-pixel retro-accent caret">THINKING</span>}
          </div>
        )}
        {error && <div className="p-2 text-[12px] bevel-in" style={{ background: 'var(--danger-bg)', color: 'var(--danger-text)' }} data-testid="chat-error">{error}</div>}
      </div>

      {queued.length > 0 && <div className="retro-dim text-[12px] pt-1" data-testid="chat-queued">{queued.length} queued: sent when the answer finishes</div>}

      <div className="flex flex-wrap gap-1 pt-2">
        {QUICK.map(([label, prompt]) => (
          <button key={label} className="retro-btn" style={{ height: 22, fontSize: 11 }} onClick={() => submit(prompt)}>{label}</button>
        ))}
      </div>
      <div className="flex items-end gap-1 pt-2">
        <textarea className="retro-input flex-1 chat-text" style={{ height: 'calc(var(--chat-font, 14px) * 3 + 10px)', minHeight: 52, padding: 8, resize: 'none', lineHeight: 1.3 }} placeholder="Ask about the document…  (Enter sends)"
          value={input} onChange={(e) => setInput(e.target.value)} data-testid="chat-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (input.trim()) submit(input); } }} />
        {busy && <button className="retro-btn" style={{ height: 52 }} onClick={() => useChatStore.getState().stop(hash)} data-testid="chat-stop">Stop</button>}
        <button className={`retro-btn ${busy ? '' : 'retro-btn-accent'}`} style={{ height: 52 }} disabled={!input.trim()} onClick={() => submit(input)} data-testid="chat-send"
          title={busy ? 'Larry is still answering: this will be sent after' : 'Send'}>
          {busy ? 'Queue' : 'Send'}
        </button>
      </div>
    </div>
  );
};
