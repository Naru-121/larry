import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { aiModels, getCredential } from '../lib/tauri';
import { buildContext } from '../ai/context';
import { streamAnswer, SYSTEM_PROMPT } from '../ai/client';
import { AI_SERVICE, getProvider } from '../ai/providers';
import { AiMarkdown } from './AiMarkdown';

interface Message { role: 'user' | 'assistant'; content: string }

// conversations live in memory, per document, for this session only
const chats = new Map<string, Message[]>();

const QUICK = [
  ['Summarise page', 'Summarise the key points of the current page in 3-5 bullets.'],
  ['Explain simply', 'Explain the main idea of the current page in plain language.'],
  ['Key terms', 'List the important technical terms on this page and define each briefly.'],
  ['Quiz me', 'Ask me 3 short questions about this page to check I understood it. Give the answers at the end, hidden under "Answers".'],
];

export const AskPanel: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const settings = useStore((s) => s.settings);
  const pending = useStore((s) => s.pendingPrompt);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const provider = getProvider(settings?.ai_provider ?? 'openai');
  const baseUrl = settings?.ai_base_url || provider.defaultBaseUrl;
  const model = settings?.ai_model || provider.defaultModel;

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<{ state: 'checking' | 'ok' | 'nokey' | 'down'; detail?: string }>({ state: 'checking' });
  const stopRef = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMessages(file ? chats.get(file.hash) ?? [] : []); setError(null); }, [file?.hash]);
  useEffect(() => { if (file) chats.set(file.hash, messages); }, [messages, file?.hash]);
  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages.length, streaming]);

  // check the key + endpoint before the first question
  useEffect(() => {
    if (settingsOpen) return;
    let cancelled = false;
    (async () => {
      setHealth({ state: 'checking' });
      const key = (await getCredential(AI_SERVICE, provider.id).catch(() => null)) ?? '';
      if (!key) { if (!cancelled) setHealth({ state: 'nokey' }); return; }
      try {
        await aiModels(provider.id, baseUrl, key);
        if (!cancelled) setHealth({ state: 'ok' });
      } catch (e: any) {
        if (!cancelled) setHealth({ state: 'down', detail: String(e?.message || e) });
      }
    })();
    return () => { cancelled = true; };
  }, [provider.id, baseUrl, settingsOpen]);

  const send = useCallback(async (raw: string) => {
    const q = raw.trim();
    if (!q || busy || !file) return;
    setError(null);
    setInput('');
    stopRef.current = false;
    setBusy(true);
    setStreaming('');
    const next: Message[] = [...messages, { role: 'user', content: q }];
    setMessages(next);
    const docText = file.markdown ?? Object.entries(file.pageMarkdown ?? {})
      .sort(([a], [b]) => Number(a) - Number(b)).map(([p, t]) => `<!-- page ${p} -->\n\n${t}`).join('\n\n');
    const ctx = buildContext(docText, file.page || 1, q, { contextLimit: settings?.ai_context_limit ?? 8192 });
    const key = (await getCredential(AI_SERVICE, provider.id).catch(() => null)) ?? '';
    const history = next.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    let answer = '';
    try {
      answer = await streamAnswer({ providerId: provider.id, baseUrl, model, apiKey: key },
        [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(0, -1), { role: 'user', content: `${ctx.text}\n\nQUESTION: ${q}` }],
        (tok) => { if (!stopRef.current) setStreaming((s) => s + tok); });
    } catch (e: any) {
      setError(`Larry couldn't get an answer: ${e?.message || e}`);
    } finally {
      setBusy(false);
      setStreaming('');
    }
    if (answer && !stopRef.current) setMessages((m) => [...m, { role: 'assistant', content: answer }]);
  }, [busy, file, messages, provider.id, baseUrl, model, settings?.ai_context_limit]);

  useEffect(() => {
    if (!pending) return;
    useStore.getState().clearPendingPrompt();
    void send(pending);
  }, [pending, send]);

  if (!file) return <div className="retro-dim p-2">Open a PDF and Larry will read it with you.</div>;
  const goSettings = () => useStore.getState().set({ settingsOpen: true });

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="ask-panel">
      <div className="flex items-center gap-2 pb-2 text-[12px]">
        <span className={`led ${health.state === 'ok' ? '' : 'busy'}`} style={health.state === 'nokey' || health.state === 'down' ? { background: 'var(--danger)', boxShadow: '0 0 6px var(--danger)', animation: 'none' } : undefined} data-testid="ai-health" data-state={health.state} />
        <span className="truncate">{provider.label}</span>
        <span className="retro-dim truncate">· {model}</span>
        <span className="flex-1" />
        <button className="retro-btn" style={{ height: 22 }} onClick={() => setMessages([])} title="Clear this conversation">Clear</button>
      </div>

      {(health.state === 'nokey' || health.state === 'down') && (
        <div className="retro-panel mb-2" data-testid="ai-setup" style={{ boxShadow: 'none' }}>
          <div className="retro-titlebar">{health.state === 'nokey' ? 'API KEY NEEDED' : 'NO CONNECTION'}</div>
          <div className="p-2.5 text-[12px] leading-snug">
            {health.state === 'nokey'
              ? <>Larry thinks with a cloud model of your choice. Add an API key in <b>Settings → AI</b> (Gemini and Groq have free tiers). Keys live in Windows Credential Manager.</>
              : <span className="break-words">{baseUrl}: {health.detail}</span>}
            <div className="mt-2"><button className="retro-btn retro-btn-accent" onClick={goSettings}>Open AI settings</button></div>
          </div>
        </div>
      )}

      <div ref={logRef} className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1" data-testid="chat-log">
        {messages.length === 0 && !busy && <div className="retro-dim text-[12px] p-1">Ask anything about this document. Larry cites pages as clickable [p. N].</div>}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'bevel-in p-2 text-[12.5px]' : 'p-2 text-[12.5px]'} style={{ background: m.role === 'user' ? 'var(--surface-sunk)' : 'transparent' }} data-testid={`chat-${m.role}`}>
            <div className="font-pixel text-[15px] retro-dim mb-0.5">{m.role === 'user' ? 'YOU' : 'LARRY'}</div>
            {m.role === 'assistant' ? <AiMarkdown content={m.content} onCite={(p) => useStore.getState().requestPage(p, true)} /> : <div className="whitespace-pre-wrap">{m.content}</div>}
          </div>
        ))}
        {busy && (
          <div className="p-2 text-[12.5px]" data-testid="chat-streaming">
            <div className="font-pixel text-[15px] retro-dim mb-0.5">LARRY</div>
            {streaming ? <AiMarkdown content={streaming} onCite={(p) => useStore.getState().requestPage(p, true)} /> : <span className="font-pixel retro-accent caret">THINKING</span>}
          </div>
        )}
        {error && <div className="p-2 text-[12px] bevel-in" style={{ background: 'var(--danger-bg)', color: 'var(--danger-text)' }} data-testid="chat-error">{error}</div>}
      </div>

      <div className="flex flex-wrap gap-1 pt-2">
        {QUICK.map(([label, prompt]) => (
          <button key={label} className="retro-btn" style={{ height: 22, fontSize: 11 }} disabled={busy} onClick={() => void send(prompt)}>{label}</button>
        ))}
      </div>
      <div className="flex items-end gap-1 pt-2">
        <textarea className="retro-input flex-1" style={{ height: 52, padding: 8, resize: 'none' }} placeholder="Ask about the document…  (Enter sends)"
          value={input} onChange={(e) => setInput(e.target.value)} data-testid="chat-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }} />
        {busy
          ? <button className="retro-btn" style={{ height: 52 }} onClick={() => { stopRef.current = true; setBusy(false); setStreaming(''); }} data-testid="chat-stop">Stop</button>
          : <button className="retro-btn retro-btn-accent" style={{ height: 52 }} disabled={!input.trim()} onClick={() => void send(input)} data-testid="chat-send">Send</button>}
      </div>
    </div>
  );
};
