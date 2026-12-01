// Larry in the real app (release exe, real Rust/IPC/SQLite/WebView2), driven over CDP.
//   npm run build:app && npm run test:app
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { closeNativeDialog, EXE, launch, memoryMB, ROOT, scrollBench, waitRendered } from './lib.mjs';

const results = [];
async function check(name, fn) {
  const t = Date.now();
  try {
    const d = await fn();
    results.push(`PASS ${name} (${Date.now() - t} ms)${d ? ` — ${d}` : ''}`);
  } catch (err) {
    results.push(`FAIL ${name}: ${String(err?.message || err).split('\n')[0]}`);
    process.exitCode = 1;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a local OpenAI-compatible provider that streams a canned answer
const aiRequests = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'fake-model' }] })); return; }
    aiRequests.push({ url: req.url, auth: req.headers.authorization ?? '', body: JSON.parse(body || '{}') });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const tokens = ['Epistemology ', 'is the study ', 'of knowledge ', '[p. 2]', '.'];
    let i = 0;
    const timer = setInterval(() => {
      if (i < tokens.length) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: tokens[i++] } }] })}\n\n`);
      else { res.write('data: [DONE]\n\n'); res.end(); clearInterval(timer); }
    }, 60);
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));

const app = await launch({ pdf: path.join(ROOT, 'test-pdfs', 'textbook.pdf') });
const { page, child } = app;
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const key = (k) => page.keyboard.press(k);

try {
  await check('argv PDF opens and page 1 is drawn', async () => {
    await waitRendered(page, 1, 30000);
    const ink = await page.evaluate(() => {
      const c = document.querySelector('[data-page-wrapper="1"] canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let dark = 0; let light = 0;
      for (let i = 0; i < d.length; i += 4 * 97) { const v = d[i] + d[i + 1] + d[i + 2]; if (v < 200) dark++; else if (v > 500) light++; }
      return { dark, light };
    });
    assert.ok(ink.dark > 0 && ink.light > 0, JSON.stringify(ink));
  });

  await check('clicking a word shows its meaning', async () => {
    await page.waitForSelector('[data-testid="text-layer-1"] span', { timeout: 15000 });
    await sleep(500);
    // find "epistemology" on the page and click the middle of that word
    const pt = await page.evaluate(() => {
      for (let n = 1; n <= 12; n++) {
        const layer = document.querySelector(`[data-testid="text-layer-${n}"]`);
        if (!layer) continue;
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          const i = t.nodeValue.toLowerCase().indexOf('epistemology');
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(t, i + 3);
          r.setEnd(t, i + 6);
          const b = r.getBoundingClientRect();
          if (b.width && b.top > 0 && b.bottom < innerHeight) return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        }
      }
      return null;
    });
    assert.ok(pt, '"epistemology" not visible on screen');
    await page.mouse.click(pt.x, pt.y);
    await page.waitForSelector('[data-testid="definition-popup"]', { timeout: 5000 });
    await page.waitForFunction(() => !/LOOKING IT UP/.test(document.querySelector('[data-testid="definition-popup"]')?.textContent ?? ''), null, { timeout: 8000 });
    const word = await page.textContent('[data-testid="definition-word"]');
    const text = await page.textContent('[data-testid="definition-popup"]');
    assert.equal(word.trim(), 'EPISTEMOLOGY');
    assert.ok(/knowledge/i.test(text), `no definition: ${text}`);
    await key('Escape');
    return text.replace(/\s+/g, ' ').slice(0, 80);
  });

  await check('dragging across text selects it and offers Define / Ask / Copy', async () => {
    const spans = page.locator('[data-testid="text-layer-1"] span');
    let box = null;
    for (let i = 0; i < (await spans.count()); i++) {
      if ((((await spans.nth(i).textContent()) || '').trim()).length > 30) { box = await spans.nth(i).boundingBox(); break; }
    }
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForSelector('[data-testid="selection-bubble"]', { timeout: 3000 });
    await page.mouse.click(10, 300);
  });

  await check('keys: J next page, Ctrl+G go to page, Alt+← back, g g first', async () => {
    await page.mouse.click(30, 400);
    await key('j');
    await page.waitForFunction(() => /PG 0*2\//.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
    await key('Control+g');
    await page.fill('[data-testid="goto-input"]', '9');
    await key('Enter');
    await page.waitForFunction(() => /PG 0*9\//.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
    await key('Alt+ArrowLeft');
    await page.waitForFunction(() => /PG 0*2\//.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
    await key('g'); await key('g');
    await page.waitForFunction(() => /PG 0*1\//.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
  });

  await check('Ctrl+K palette runs a command; ? opens the cheat sheet', async () => {
    const before = await page.evaluate(() => document.querySelector('[data-testid="mode-switch"] .on')?.textContent);
    await key('Control+k');
    await page.waitForSelector('[data-testid="command-palette"]');
    await page.fill('[data-testid="palette-input"]', 'sepia');
    await key('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid="mode-switch"] .on')?.textContent === 'Sepia', null, { timeout: 3000 });
    await key('d');
    await page.waitForFunction(() => document.querySelector('[data-testid="mode-switch"] .on')?.textContent === 'Light', null, { timeout: 3000 });
    await key('d');
    await key('?');
    await page.waitForSelector('[data-testid="cheat-sheet"]');
    await key('Escape');
    return `mode was ${before}`;
  });

  await check('F hides everything but the page; Esc brings it back', async () => {
    await key('f');
    await page.waitForFunction(() => !document.querySelector('[data-testid="status-bar"]') && !document.querySelector('header'), null, { timeout: 3000 });
    await key('Escape');
    await page.waitForSelector('[data-testid="status-bar"]', { timeout: 3000 });
  });

  await check('Open button shows the native file dialog', async () => {
    await page.click('[data-testid="open-button"]');
    assert.ok(closeNativeDialog(child.pid, 8000), 'no native dialog');
  });

  await check('second PDF via double-click opens a tab; Ctrl+W closes; Ctrl+Shift+T reopens', async () => {
    const second = spawn(EXE, [path.join(ROOT, 'test-pdfs', 'normal.pdf')], { env: { ...process.env, LARRY_DATA_DIR: app.dataDir }, stdio: 'ignore' });
    await new Promise((r) => { const t = setTimeout(r, 10000); second.on('exit', () => { clearTimeout(t); r(); }); });
    await page.waitForSelector('[data-testid="file-tabs"]', { timeout: 15000 });
    await page.click('[data-testid="file-tab-2"]', { button: 'right' });
    await page.waitForSelector('[data-testid="tab-menu"]');
    await key('Escape');
    await page.mouse.click(30, 400);
    const tabs = () => page.locator('[data-testid="file-tabs"] [role="tab"]').count();
    assert.equal(await tabs(), 2);
    await key('Control+w');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 1, null, { timeout: 5000 });
    await key('Control+Shift+t');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 2, null, { timeout: 10000 });
    await key('Control+1');
  });

  await check('AI: your API key + an OpenAI-compatible model answer with a clickable citation', async () => {
    await page.click('[data-testid="settings-button"]');
    await page.click('[data-testid="settings-ai"]');
    await page.selectOption('[data-testid="setting-provider"]', 'openai');
    // a Gemini-style base path: the request must go to <base>/chat/completions, not <base>/v1/…
    await page.fill('[data-testid="setting-base-url"]', `http://127.0.0.1:${fake.address().port}/v1beta/openai`);
    await page.fill('[data-testid="setting-model"]', 'fake-model');
    await page.fill('[data-testid="setting-api-key"]', 'test-key-123');
    await page.click('[data-testid="save-settings"]');
    await page.mouse.click(30, 400);
    await key('a');
    await page.waitForSelector('[data-testid="ai-health"][data-state="ok"]', { timeout: 15000 });
    await page.fill('[data-testid="chat-input"]', 'What does the book say about epistemology?');
    await page.click('[data-testid="chat-send"]');
    await page.waitForFunction(() => /study\s+of knowledge/.test(document.querySelector('[data-testid="chat-log"]')?.textContent ?? ''), null, { timeout: 15000 });
    assert.equal(aiRequests[0]?.auth, 'Bearer test-key-123');
    assert.equal(aiRequests[0]?.url, '/v1beta/openai/chat/completions');
    assert.ok(/epistemology/i.test(aiRequests[0].body.messages.at(-1).content), 'document context missing');
    // the answer text follows the AI panel text setting (it used to be fixed at 12px)
    const sizes = await page.evaluate(() => ({
      answer: parseFloat(getComputedStyle(document.querySelector('[data-testid="chat-log"] .answer p, [data-testid="chat-log"] .answer')).fontSize),
      setting: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chat-font')),
      question: parseFloat(getComputedStyle(document.querySelector('[data-testid="chat-user"]')).fontSize),
    }));
    assert.ok(sizes.answer === sizes.question && Math.abs(sizes.answer - sizes.setting) < 0.6, `answer ${sizes.answer}px, question ${sizes.question}px, setting ${sizes.setting}px`);
    await page.locator('[data-testid="chat-log"] .cite').first().click();
    await page.waitForFunction(() => /PG 0*2\//.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
  });

  assert.equal(errors.length, 0, errors[0]);
} finally {
  try { await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('delete_credential', { service: 'larry-ai', username: 'openai' })); } catch { /* best effort */ }
  await app.close();
  fake.close();
}

// performance gate on a 424-page book (generated by Lumen's scripts; skipped if absent)
const BIG = path.join(ROOT, '..', 'Lumen', 'test-pdfs', 'large', 'audit-textbook-450p.pdf');
if (fs.existsSync(BIG)) {
  const big = await launch({ pdf: BIG });
  try {
    await check('424-page book: first page < 3 s, smooth scroll, bounded canvases + memory', async () => {
      await waitRendered(big.page, 1, 60000);
      const first = Date.now() - big.t0;
      const s = await scrollBench(big.page, { frames: 240, px: 40 });
      await scrollBench(big.page, { frames: 300, px: 400 });
      await sleep(1500);
      const canvases = await big.page.evaluate(() => [...document.querySelectorAll('[data-page-wrapper] canvas')].filter((c) => c.width > 1).length);
      const mb = memoryMB(big.child.pid);
      assert.ok(first < 3000, `first page ${first} ms`);
      assert.ok(s.blankPct <= 2, `blank ${s.blankPct}%`);
      assert.ok(canvases <= 10 && mb < 1600, `${canvases} canvases, ${mb} MB`);
      return `first page ${first} ms, p95 frame ${s.p95Ms} ms, ${canvases} canvases, ${mb} MB`;
    });
  } finally {
    await big.close();
  }
} else results.push('SKIP 424-page gate (no ../Lumen/test-pdfs/large)');

console.log(results.join('\n'));
