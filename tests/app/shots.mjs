// Screenshots of every screen for a visual review: node tests/app/shots.mjs
import path from 'node:path';
import fs from 'node:fs';
import { launch, resizeWindow, ROOT, waitRendered } from './lib.mjs';
const OUT = path.join(ROOT, 'reports');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app = await launch({});
resizeWindow(app.child.pid, 1366, 768);
await sleep(2000);
await app.page.screenshot({ path: path.join(OUT, '1-start.png') });
await app.close();
const BIG = path.join(ROOT, '..', 'Lumen', 'test-pdfs', 'large', 'audit-textbook-450p.pdf');
app = await launch({ pdf: fs.existsSync(BIG) ? BIG : path.join(ROOT, 'test-pdfs', 'textbook.pdf') });
const p = app.page;
resizeWindow(app.child.pid, 1366, 768);
await waitRendered(p, 1, 60000);
await p.waitForSelector('[data-testid="text-layer-1"] span');
await sleep(1200);
const pt = await p.evaluate(() => {
  const layer = document.querySelector('[data-testid="text-layer-1"]');
  const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const i = t.nodeValue.indexOf('perfunctory');
    if (i >= 0) { const r = document.createRange(); r.setStart(t, i + 2); r.setEnd(t, i + 5); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }
  }
  return { x: 400, y: 400 };
});
await p.mouse.click(pt.x, pt.y);
await sleep(900);
await p.screenshot({ path: path.join(OUT, '2-reading-define.png') });
await p.keyboard.press('Escape');
await p.keyboard.press('Control+k');
await p.keyboard.type('zo');
await sleep(400);
await p.screenshot({ path: path.join(OUT, '3-palette.png') });
await p.keyboard.press('Escape');
await p.keyboard.press('?');
await sleep(400);
await p.screenshot({ path: path.join(OUT, '4-cheatsheet.png') });
await p.keyboard.press('Escape');
await p.click('[data-testid="settings-button"]');
await p.click('[data-testid="settings-ai"]');
await sleep(300);
await p.screenshot({ path: path.join(OUT, '5-settings-ai.png') });
await p.keyboard.press('Escape');
await p.mouse.click(30, 400);
await p.keyboard.press('a');
await sleep(2500);
await p.screenshot({ path: path.join(OUT, '6-ask-setup.png') });
await p.keyboard.press('f');
await sleep(800);
await p.screenshot({ path: path.join(OUT, '7-read-mode.png') });
await app.close();
