import { beforeEach, describe, expect, it } from 'vitest';
import { clampFloat, clampWidth, defaultLayout, maxWidth, sanitizeLayout, usePanelLayout } from '../src/lib/panelLayout';
import { configureChat, useChatStore, type Message } from '../src/ai/chatStore';
import type { AIChatRequest } from '../src/types';

// ---- panel layout ----

describe('clampWidth', () => {
  it('keeps the docked width between 260 and the window limit', () => {
    expect(clampWidth(10, 1200)).toBe(260);
    expect(clampWidth(900, 1200)).toBe(600); // half of 1200
    expect(clampWidth(900, 1000)).toBe(500);
    expect(clampWidth(320, 1200)).toBe(320);
  });

  it('leaves at least 400 px for the PDF on narrower windows, but never goes below 260', () => {
    expect(maxWidth(1000)).toBe(500);
    expect(maxWidth(700)).toBe(300); // min(350, 300)
    expect(clampWidth(900, 600)).toBe(260); // min(300, 200) is below 260, so the floor wins
  });

  it('falls back to the default width for junk', () => {
    expect(clampWidth(Number.NaN, 1200)).toBe(340);
    expect(clampWidth(Number.POSITIVE_INFINITY, 1200)).toBe(340);
  });
});

describe('clampFloat', () => {
  it('keeps a usable size inside the window', () => {
    expect(clampFloat({ w: 100, h: 100 }, 1000, 800)).toMatchObject({ w: 280, h: 240 });
    expect(clampFloat({ w: 5000, h: 5000 }, 1000, 800)).toMatchObject({ w: 960, h: 760 });
  });

  it('keeps the whole floating panel inside the window', () => {
    const far = clampFloat({ x: 5000, y: 90, w: 380, h: 560 }, 1000, 800);
    expect(far.x).toBe(620); // window − w
    expect(clampFloat({ x: -5000, y: 90, w: 380, h: 560 }, 1000, 800).x).toBe(0);
    expect(clampFloat({ x: 0, y: -50, w: 380, h: 560 }, 1000, 800).y).toBe(0);
    expect(clampFloat({ x: 0, y: 5000, w: 380, h: 560 }, 1000, 800).y).toBe(240); // window − h
    // XL (1.3) on a 1366×768 window: the panel's own px are window ÷ scale
    const xl = clampFloat({ x: 900, y: 90, w: 380, h: 560 }, 1366 / 1.3, 768 / 1.3);
    expect(xl.y + xl.h).toBeLessThanOrEqual(768 / 1.3);
  });

  it('keeps a rect that is already on screen where it is', () => {
    expect(clampFloat({ x: 300, y: 120, w: 380, h: 500 }, 1200, 900)).toEqual({ x: 300, y: 120, w: 380, h: 500 });
  });

  it('does not throw on a window too small for the minimum size', () => {
    const r = clampFloat({ x: 0, y: 0, w: 380, h: 560 }, 200, 150);
    expect(r.w).toBe(280);
    expect(r.h).toBe(240);
  });
});

describe('stored layout', () => {
  it('defaults to docked right, 340 wide, floating near the top right', () => {
    expect(defaultLayout(1280)).toEqual({ dock: 'right', width: 340, float: { x: 860, y: 90, w: 380, h: 560 } });
  });

  it('sanitises a stored value field by field', () => {
    const fixed = sanitizeLayout({ dock: 'sideways', width: 'wide', float: { x: Number.NaN, y: 90 } }, 1200, 800);
    expect(fixed.dock).toBe('right');
    expect(fixed.width).toBe(340);
    expect(fixed.float.x).toBe(780); // default x for a 1200 window, then clamped
    expect(fixed.float.w).toBe(380);
  });

  it('accepts a valid stored layout and clamps it to the window', () => {
    const fixed = sanitizeLayout({ dock: 'left', width: 2000, float: { x: 100, y: 100, w: 300, h: 300 } }, 1000, 800);
    expect(fixed).toEqual({ dock: 'left', width: 500, float: { x: 100, y: 100, w: 300, h: 300 } });
  });

  it('turns junk into the defaults', () => {
    expect(sanitizeLayout(null, 1000, 800).dock).toBe('right');
    expect(sanitizeLayout('nope', 1000, 800).width).toBe(340);
  });
});

describe('usePanelLayout', () => {
  beforeEach(() => {
    usePanelLayout.setState({ ...defaultLayout(1280), dock: 'right', width: 340 });
  });

  it('floats the panel next to where the docked panel was', () => {
    usePanelLayout.getState().setDock('float');
    const { dock, float } = usePanelLayout.getState();
    expect(dock).toBe('float');
    expect(float.x).toBe(1280 - 340 - 16);
    expect(float.y).toBe(90);
    expect(float.w).toBe(340);
  });

  it('docks to a side without moving the floating rect', () => {
    usePanelLayout.getState().setDock('float');
    const before = usePanelLayout.getState().float;
    usePanelLayout.getState().setDock('left');
    expect(usePanelLayout.getState().dock).toBe('left');
    expect(usePanelLayout.getState().float).toEqual(before);
  });

  it('clamps widths it is given', () => {
    usePanelLayout.getState().setWidth(9999);
    expect(usePanelLayout.getState().width).toBe(640); // half of the 1280 test window
    usePanelLayout.getState().setWidth(1);
    expect(usePanelLayout.getState().width).toBe(260);
  });
});

// ---- chat store ----

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

interface Call {
  req: AIChatRequest;
  requestId: string;
  onToken: (t: string) => void;
  resolve: (s: string) => void;
  reject: (e: Error) => void;
}

/** A runner the test drives by hand: each call waits until the test resolves or rejects it. */
function manualRunner() {
  const calls: Call[] = [];
  const cancelled: string[] = [];
  configureChat({
    build: async (hash, history: Message[]) => ({
      provider: 'openai', base_url: '', api_key: '', model: `m-${hash}`, stream: true,
      messages: history.map((m) => ({ role: m.role, content: m.content })),
    }),
    run: (req, onToken, requestId) => new Promise<string>((resolve, reject) => {
      calls.push({ req, requestId, onToken, resolve, reject });
    }),
    cancel: (requestId) => { cancelled.push(requestId); },
  });
  return { calls, cancelled };
}

const contents = (hash: string) => (useChatStore.getState().chats[hash] ?? []).map((m) => m.content);

describe('chatStore', () => {
  beforeEach(() => {
    useChatStore.setState({ chats: {}, busy: {}, queue: {}, errors: {} });
  });

  it('streams and appends the answer to the document that asked', async () => {
    const { calls } = manualRunner();
    const p = useChatStore.getState().send('doc-1', 'hi');
    await tick();
    expect(calls).toHaveLength(1);
    calls[0].onToken('Hel');
    calls[0].onToken('lo');
    expect(useChatStore.getState().busy['doc-1']?.text).toBe('Hello');
    expect(useChatStore.getState().busy['doc-2']).toBeUndefined();
    calls[0].resolve('Hello');
    await p;
    expect(contents('doc-1')).toEqual(['hi', 'Hello']);
    expect(useChatStore.getState().busy['doc-1']).toBeNull();
    expect(contents('doc-2')).toEqual([]);
  });

  it('routes tokens to their own document while another document is open', async () => {
    const { calls } = manualRunner();
    const pa = useChatStore.getState().send('doc-a', 'question A');
    await tick();
    // the user switches to another document and asks something there too
    const pb = useChatStore.getState().send('doc-b', 'question B');
    await tick();
    calls[1].onToken('B-token');
    calls[0].onToken('A-token');
    calls[0].resolve('answer A');
    calls[1].resolve('answer B');
    await Promise.all([pa, pb]);
    expect(contents('doc-a')).toEqual(['question A', 'answer A']);
    expect(contents('doc-b')).toEqual(['question B', 'answer B']);
  });

  it('queues a prompt sent while busy and sends it, in order, after the answer', async () => {
    const { calls } = manualRunner();
    void useChatStore.getState().send('doc', 'first');
    await tick();
    void useChatStore.getState().send('doc', 'second');
    void useChatStore.getState().send('doc', 'third');
    expect(useChatStore.getState().queue.doc).toEqual(['second', 'third']);
    expect(calls).toHaveLength(1);
    calls[0].resolve('A1');
    await tick(); // the queue drains from the finished request, so there is no promise to await here
    expect(calls).toHaveLength(2);
    expect(contents('doc')).toEqual(['first', 'A1', 'second']);
    expect(useChatStore.getState().queue.doc).toEqual(['third']);
    calls[1].resolve('A2');
    await tick();
    expect(calls).toHaveLength(3);
    expect(calls[2].req.messages.at(-1)?.content).toBe('third');
  });

  it('stop keeps the partial text as a stopped answer, cancels, and frees the document', async () => {
    const { calls, cancelled } = manualRunner();
    const p = useChatStore.getState().send('doc', 'long one');
    await tick();
    calls[0].onToken('Hel');
    calls[0].onToken('lo');
    useChatStore.getState().stop('doc');
    expect(cancelled).toEqual([calls[0].requestId]);
    expect(useChatStore.getState().chats.doc).toEqual([
      { role: 'user', content: 'long one' },
      { role: 'assistant', content: 'Hello', stopped: true },
    ]);
    expect(useChatStore.getState().busy.doc).toBeNull();
    // tokens and the final result that arrive after the stop change nothing
    calls[0].onToken('late');
    calls[0].resolve('Hello late');
    await p;
    expect(contents('doc')).toEqual(['long one', 'Hello']);
  });

  it('stop on an idle document does nothing', () => {
    const { cancelled } = manualRunner();
    useChatStore.getState().stop('doc');
    expect(cancelled).toEqual([]);
    expect(useChatStore.getState().chats.doc).toBeUndefined();
  });

  it('a stop also drops the queued prompts for that document', async () => {
    const { calls } = manualRunner();
    void useChatStore.getState().send('doc', 'one');
    await tick();
    void useChatStore.getState().send('doc', 'two');
    useChatStore.getState().stop('doc');
    await tick();
    expect(calls).toHaveLength(1);
    expect(useChatStore.getState().queue.doc).toEqual([]);
  });

  it('a stop before the first token keeps a stopped note that is never sent back', async () => {
    const { calls } = manualRunner();
    const p = useChatStore.getState().send('doc', 'slow');
    await tick();
    useChatStore.getState().stop('doc');
    calls[0].resolve('');
    await p;
    expect(useChatStore.getState().chats.doc).toEqual([
      { role: 'user', content: 'slow' },
      { role: 'assistant', content: '', stopped: true },
    ]);
    void useChatStore.getState().send('doc', 'next');
    await tick();
    expect(calls[1].req.messages.map((m) => m.content)).toEqual(['slow', 'next']);
  });

  it('clear stops a running answer and empties the conversation', async () => {
    const { calls, cancelled } = manualRunner();
    void useChatStore.getState().send('doc', 'busy');
    await tick();
    calls[0].onToken('part');
    useChatStore.getState().clear('doc');
    expect(cancelled).toEqual([calls[0].requestId]);
    expect(useChatStore.getState().busy.doc).toBeNull();
    expect(useChatStore.getState().chats.doc).toEqual([]);
  });

  it('a queued prompt starting does not clear the error it follows', async () => {
    const { calls } = manualRunner();
    void useChatStore.getState().send('doc', 'first');
    await tick();
    void useChatStore.getState().send('doc', 'second');
    calls[0].reject(new Error('provider returned 500'));
    await tick();
    expect(calls).toHaveLength(2);
    expect(useChatStore.getState().errors.doc).toMatch(/500/);
  });

  it('keeps errors with their document', async () => {
    const { calls } = manualRunner();
    const p = useChatStore.getState().send('doc-a', 'boom');
    await tick();
    calls[0].reject(new Error('provider returned 500'));
    await p;
    expect(useChatStore.getState().errors['doc-a']).toContain('provider returned 500');
    expect(useChatStore.getState().errors['doc-b']).toBeUndefined();
    expect(useChatStore.getState().busy['doc-a']).toBeNull();
  });

  it('clear empties one document and its queue only', async () => {
    const { calls } = manualRunner();
    void useChatStore.getState().send('doc-a', 'q');
    await tick();
    void useChatStore.getState().send('doc-a', 'queued');
    calls[0].resolve('a');
    await tick();
    void useChatStore.getState().send('doc-b', 'other');
    await tick();
    useChatStore.getState().clear('doc-a');
    expect(useChatStore.getState().chats['doc-a']).toEqual([]);
    expect(useChatStore.getState().queue['doc-a']).toEqual([]);
    expect(contents('doc-b')).toEqual(['other']);
  });
});
