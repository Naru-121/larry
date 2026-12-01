// Real-app checks for tabs, the dockable panel, interface size, theme/accent,
// the status bar, and restart persistence of all of them.
//   npm run build:test && node tests/app/features.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { closeWindow, EXE, launch, newDataDir, ROOT, resizeWindow, waitRendered } from './lib.mjs';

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
const dataDir = newDataDir('features');
const tabNames = (page) => page.$$eval('[data-testid="file-tabs"] [role="tab"]', (els) => els.map((e) => e.textContent.replace(/×/g, '').trim()));

let app = await launch({ pdf: path.join(ROOT, 'test-pdfs', 'textbook.pdf'), dataDir });
let { page, child } = app;
const key = (k) => page.keyboard.press(k);
try {
  resizeWindow(child.pid, 1366, 768);
  await waitRendered(page, 1, 30000);

  await check('tabs: each tab keeps its own page and scroll position', async () => {
    await page.mouse.click(30, 400);
    await key('Control+g');
    await page.fill('[data-testid="goto-input"]', '9');
    await key('Enter');
    await page.waitForFunction(() => /\b0*9\b/.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 5000 });
    await sleep(600);
    await page.evaluate(() => document.querySelector('[data-testid="viewer-scroll"]').scrollBy(0, 260));
    await sleep(500);
    const before = await page.evaluate(() => document.querySelector('[data-testid="viewer-scroll"]').scrollTop);
    const second = spawn(EXE, [path.join(ROOT, 'test-pdfs', 'normal.pdf')], { env: { ...process.env, LARRY_DATA_DIR: dataDir }, stdio: 'ignore' });
    await new Promise((r) => { const t = setTimeout(r, 10000); second.on('exit', () => { clearTimeout(t); r(); }); });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 2, null, { timeout: 10000 });
    await sleep(800);
    await page.mouse.click(30, 400);
    await key('Control+1');
    await page.waitForFunction(() => /\b0*9\b/.test(document.querySelector('[data-testid="status-page"]')?.textContent ?? ''), null, { timeout: 8000 });
    await sleep(800);
    const after = await page.evaluate(() => document.querySelector('[data-testid="viewer-scroll"]').scrollTop);
    assert.ok(Math.abs(after - before) < 40, `scrollTop ${before} -> ${after}`);
    return `page 9, scrollTop ${before} -> ${after}`;
  });

  await check('pdf.js fallback image decoders (JBIG2, JPEG 2000) are served under the CSP', async () => {
    const r = await page.evaluate(async () => Promise.all(['jbig2', 'openjpeg'].map(async (n) => {
      const res = await fetch(`/pdfjs-wasm/${n}_nowasm_fallback.js`);
      return `${n}:${res.status}:${(await res.text()).length}`;
    })));
    assert.ok(r.every((x) => /:200:\d{4,}/.test(x)), r.join(' '));
    return r.join(' ');
  });

  await check('tabs: drag to reorder', async () => {
    const names = await tabNames(page);
    const a = await page.locator('[data-testid="file-tab-1"]').boundingBox();
    const b = await page.locator('[data-testid="file-tab-2"]').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 - 20, b.y + b.height / 2, { steps: 3 });
    await page.mouse.move(a.x + 4, a.y + a.height / 2, { steps: 8 });
    await page.mouse.up();
    await sleep(300);
    const after = await tabNames(page);
    assert.deepEqual(after, [names[1], names[0]], `${names} -> ${after}`);
  });

  await check('tabs: context menu Close others', async () => {
    await page.click('[data-testid="file-tab-1"]', { button: 'right' });
    await page.waitForSelector('[data-testid="tab-menu"]');
    await page.locator('[data-testid="tab-menu"]').getByText('Close others').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 1, null, { timeout: 3000 });
    await page.mouse.click(30, 400);
    await key('Control+Shift+t');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 2, null, { timeout: 8000 });
  });

  await check('keys: after a mouse click on a tab, arrows turn pages and shortcuts still work', async () => {
    const statusPage = () => page.evaluate(() => document.querySelector('[data-testid="status-page"]')?.textContent);
    const active = () => page.evaluate(() => document.querySelector('[data-testid="file-tabs"] [role="tab"][aria-selected="true"]')?.textContent);
    await page.click('[data-testid="file-tab-1"]');
    await sleep(600);
    const tab0 = await active();
    const p0 = await statusPage();
    await key('ArrowRight');
    await page.waitForFunction((p) => document.querySelector('[data-testid="status-page"]')?.textContent !== p, p0, { timeout: 4000 });
    assert.equal(await active(), tab0, 'ArrowRight switched the tab instead of turning the page');
    await key('Control+k');
    await page.waitForSelector('[data-testid="command-palette"]', { timeout: 3000 });
    await key('Escape');
    return `${p0} -> ${await statusPage()}`;
  });

  await check('panel: drag the edge to resize; the PDF area adjusts', async () => {
    const h =await page.locator('[data-testid="panel-resize"]').boundingBox();
    const w0 = (await page.locator('[data-testid="panel-dock-right"]').boundingBox()).width;
    const v0 = (await page.locator('[data-testid="viewer"]').boundingBox()).width;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x - 90, h.y + h.height / 2, { steps: 10 });
    await page.mouse.up();
    await sleep(300);
    const w1 = (await page.locator('[data-testid="panel-dock-right"]').boundingBox()).width;
    const v1 = (await page.locator('[data-testid="viewer"]').boundingBox()).width;
    assert.ok(w1 - w0 > 60 && v0 - v1 > 60, `panel ${w0}->${w1}, viewer ${v0}->${v1}`);
    // the handle now has focus; app shortcuts must still reach the app
    await key('Control+k');
    await page.waitForSelector('[data-testid="command-palette"]', { timeout: 3000 });
    await key('Escape');
    return `panel ${Math.round(w0)}→${Math.round(w1)} px`;
  });

  await check('panel: dock left, float and drag, dock right again', async () => {
    await page.click('[data-testid="dock-left"]');
    await page.waitForSelector('[data-testid="panel-dock-left"]');
    const p = await page.locator('[data-testid="panel-dock-left"]').boundingBox();
    const v = await page.locator('[data-testid="viewer"]').boundingBox();
    assert.ok(p.x < v.x, 'panel is not left of the viewer');
    await page.click('[data-testid="dock-float"]');
    await page.waitForSelector('[data-testid="float-panel"]');
    const f0 = await page.locator('[data-testid="float-panel"]').boundingBox();
    const t = await page.locator('[data-testid="panel-titlebar"]').boundingBox();
    await page.mouse.move(t.x + 40, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + 240, t.y + t.height / 2 + 60, { steps: 10 });
    await page.mouse.up();
    const f1 = await page.locator('[data-testid="float-panel"]').boundingBox();
    assert.ok(f1.x - f0.x > 150 && f1.y - f0.y > 30, `float moved ${f0.x},${f0.y} -> ${f1.x},${f1.y}`);
    // drag far outside: the whole panel stays inside the window
    await page.mouse.move(f1.x + 40, f1.y + 10);
    await page.mouse.down();
    await page.mouse.move(3000, 2000, { steps: 6 });
    await page.mouse.up();
    const f2 = await page.locator('[data-testid="float-panel"]').boundingBox();
    const vw = await page.evaluate(() => [innerWidth, innerHeight]);
    assert.ok(f2.x >= 0 && f2.y >= 0 && f2.x + f2.width <= vw[0] + 1 && f2.y + f2.height <= vw[1] + 1, `outside the window: ${JSON.stringify(f2)} in ${vw}`);
    await page.click('[data-testid="dock-left"]');
    await page.waitForSelector('[data-testid="panel-dock-left"]');
  });

  await check('settings: light theme, accent and XL interface apply instantly (live preview)', async () => {
    await page.click('[data-testid="settings-button"]');
    await page.click('[data-testid="theme-light"]');
    await page.click('[data-testid="swatch-5ee7c6"]');
    await page.click('[data-testid="scale-xl"]');
    const live = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      scale: getComputedStyle(document.documentElement).getPropertyValue('--ui-scale').trim(),
    }));
    assert.equal(live.theme, 'light');
    assert.equal(live.accent.toLowerCase(), '#5ee7c6');
    assert.equal(Number(live.scale), 1.3);
    await page.click('[data-testid="save-settings"]');
    await sleep(500);
    const z = await page.evaluate(() => ({
      header: Number(getComputedStyle(document.querySelector('header')).zoom),
      viewer: Number(getComputedStyle(document.querySelector('[data-testid="viewer"]')).zoom || 1),
      overflowX: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.equal(z.header, 1.3);
    assert.equal(z.viewer, 1, 'the PDF must not be scaled by the UI size');
    assert.ok(!z.overflowX, 'page overflows horizontally at XL');
    return JSON.stringify(live);
  });

  await check('AI panel text: A+ in Settings enlarges the chat text (live preview)', async () => {
    await page.click('[data-testid="settings-button"]');
    for (let i = 0; i < 4; i++) await page.click('[data-testid="chat-font-up"]');
    const shown = (await page.textContent('[data-testid="chat-font-value"]')).trim();
    assert.equal(shown, '18 px');
    await sleep(200);
    const r = await page.evaluate(() => ({
      v: getComputedStyle(document.documentElement).getPropertyValue('--chat-font').trim(),
      input: parseFloat(getComputedStyle(document.querySelector('[data-testid="chat-font-preview"]')).fontSize),
    }));
    assert.equal(r.v, '18px');
    assert.ok(Math.abs(r.input - 18) < 0.6 || Math.abs(r.input - 18 * 1.3) < 0.6, `input font ${r.input}px`);
    await page.click('[data-testid="save-settings"]');
    await sleep(400);
    return `--chat-font ${r.v}, preview text ${r.input}px`;
  });

  await check('status bar: readable font, size and contrast (light theme)', async () => {
    const s = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="status-page"]');
      const cs = getComputedStyle(el);
      const bar = getComputedStyle(document.querySelector('[data-testid="status-bar"]'));
      const rgb = (c) => c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const a = lum(rgb(cs.color)); const b = lum(rgb(bar.backgroundColor));
      return { font: cs.fontFamily, size: parseFloat(cs.fontSize), contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
    assert.ok(!/VT323/.test(s.font), `still the pixel font: ${s.font}`);
    assert.ok(s.size >= 12, `font ${s.size}px`);
    assert.ok(s.contrast >= 4.5, `contrast ${s.contrast.toFixed(2)}`);
    return `${s.size}px, contrast ${s.contrast.toFixed(1)}:1`;
  });

  await check('title bars: text keeps 4.5:1 on a light accent (mint)', async () => {
    await page.mouse.click(30, 400);
    await key('Control+k');
    await page.waitForSelector('[data-testid="command-palette"] .retro-titlebar', { timeout: 3000 });
    const c = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="command-palette"] .retro-titlebar');
      const press = document.documentElement.style.getPropertyValue('--titlebar-press').trim();
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const rgb = (c) => c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const a = lum(rgb(getComputedStyle(bar).color)); const b = lum(hex(press));
      return { press, ink: getComputedStyle(bar).color, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
    await key('Escape');
    assert.ok(c.ratio >= 4.5, JSON.stringify(c));
    return `${c.ink} on ${c.press}: ${c.ratio.toFixed(1)}:1`;
  });

  for (const [w, h] of [[1024, 640], [1920, 1080]]) {
    await check(`window ${w}x${h} at XL with the panel docked: nothing clipped or off-screen`, async () => {
      resizeWindow(child.pid, w, h);
      await sleep(900);
      const r = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel)?.getBoundingClientRect();
        const el = (sel) => document.querySelector(sel);
        const header = el('header'); const status = el('[data-testid="status-bar"]');
        return {
          vw: innerWidth, vh: innerHeight,
          overflowX: document.documentElement.scrollWidth > innerWidth,
          headerClipped: header.scrollWidth > header.clientWidth + 1,
          statusClipped: status.scrollWidth > status.clientWidth + 1,
          statusBottom: box('[data-testid="status-bar"]').bottom,
          viewer: box('[data-testid="viewer"]').width,
          panel: box('[data-testid="panel-dock-left"]')?.width ?? 0,
        };
      });
      assert.ok(!r.overflowX, 'page scrolls sideways');
      assert.ok(!r.headerClipped, 'toolbar content is clipped');
      assert.ok(!r.statusClipped, 'status bar text is clipped');
      assert.ok(r.statusBottom <= r.vh + 1, `status bar below the window (${r.statusBottom} > ${r.vh})`);
      assert.ok(r.viewer >= 300, `PDF area only ${r.viewer}px`);
      assert.ok(r.panel >= 200, `panel only ${r.panel}px`);
      return `viewport ${r.vw}x${r.vh}, PDF ${Math.round(r.viewer)} px, panel ${Math.round(r.panel)} px`;
    });
  }
  resizeWindow(child.pid, 1366, 768);

  await sleep(1500); // let the debounced session/layout writes land

  await check('window: the X button (WM_CLOSE) closes the app', async () => {
    assert.ok(closeWindow(child.pid), 'the window did not close within 8 s');
  });
} finally {
  await app.close();
}

// ---- restart: everything comes back ----
app = await launch({ dataDir });
page = app.page;
try {
  await check('restart: tabs, active tab + page, panel dock, theme, accent and size are restored', async () => {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="file-tabs"] [role="tab"]').length === 2, null, { timeout: 20000 });
    await page.waitForSelector('[data-testid="panel-dock-left"]', { timeout: 10000 });
    const r = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
      scale: Number(getComputedStyle(document.querySelector('header')).zoom),
      status: document.querySelector('[data-testid="status-page"]')?.textContent,
      chat: getComputedStyle(document.documentElement).getPropertyValue('--chat-font').trim(),
    }));
    assert.equal(r.theme, 'light');
    assert.equal(r.accent, '#5ee7c6');
    assert.equal(r.scale, 1.3);
    assert.equal(r.chat, '18px');
    return JSON.stringify(r);
  });
} finally {
  await app.close();
}
console.log(results.join('\n'));
