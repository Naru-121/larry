// Drives the REAL Lumen desktop app (release exe, real Rust + IPC + WebView2)
// through the WebView2 DevTools protocol. No tauri-driver / msedgedriver needed:
// WebView2 honours WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, so we start the exe
// with a remote-debugging port and attach Playwright with connectOverCDP.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The test build (npm run build:test) has its own identity, so an installed Larry can stay open.
export const EXE = process.env.LARRY_EXE || path.join(ROOT, 'src-tauri', 'target-test', 'release', 'larry.exe');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Any running Lumen would swallow our launch (single-instance plugin). */
export function assertNotRunning() {
  // Only another copy of the SAME exe would swallow our launch (single-instance).
  const ps = `(Get-Process -Name larry -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${EXE.replace(/'/g, "''")}' }).Count`;
  const n = Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim() || 0);
  if (n > 0) throw new Error(`${EXE} is already running; close it first`);
}

/** A fresh data folder for one test run, inside the project (reports/ is git-ignored). */
export function newDataDir(prefix = 'run') {
  const base = path.join(ROOT, 'reports', 'realapp', 'data');
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, `${prefix}-`));
}

export async function launch({ pdf, port = 9333, dataDir, scale } = {}) {
  if (!fs.existsSync(EXE)) throw new Error(`exe not found: ${EXE} (run npm run build:app)`);
  assertNotRunning();
  const dir = dataDir || newDataDir();
  const args = pdf ? [path.resolve(pdf)] : [];
  const t0 = Date.now();
  const child = spawn(EXE, args, {
    env: {
      ...process.env,
      LARRY_DATA_DIR: dir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`
        + (scale ? ` --force-device-scale-factor=${scale}` : ''),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });

  let browser = null;
  for (let i = 0; i < 150 && !browser; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch { /* not up yet */ }
    if (!browser) await sleep(100);
    if (child.exitCode != null) throw new Error(`app exited early (${child.exitCode}): ${log}`);
  }
  if (!browser) throw new Error('could not attach to WebView2 over CDP');
  let page = null;
  for (let i = 0; i < 100 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages())[0] ?? null;
    if (!page) await sleep(100);
  }
  if (!page) throw new Error('no page in WebView2');
  return {
    browser, page, child, dataDir: dir, t0,
    log: () => log,
    async close() {
      try { await browser.close(); } catch { /* ignore */ }
      try { child.kill(); } catch { /* ignore */ }
      await sleep(300);
    },
  };
}

/** Resize the app's top-level window (outer size) via Win32. */
export function resizeWindow(pid, width, height) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W { [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }
"@
$p = Get-Process -Id ${pid}
for ($i = 0; $i -lt 50 -and $p.MainWindowHandle -eq 0; $i++) { Start-Sleep -Milliseconds 100; $p.Refresh() }
[W]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
[W]::SetWindowPos($p.MainWindowHandle, [IntPtr]::Zero, 0, 0, ${width}, ${height}, 0x0040) | Out-Null
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
}

/** Private working set (MB) of app.exe plus all its WebView2 child processes. */
/**
 * Close the main window the way the title-bar X / Alt+F4 does (WM_CLOSE), then wait for the
 * process to exit. Returns true when it exited within `timeoutMs`.
 */
export function closeWindow(pid, timeoutMs = 8000) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class WC { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }
"@
$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
if ($p) { [WC]::PostMessage($p.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  if ($p.WaitForExit(${timeoutMs})) { 'exited' } else { 'running' } } else { 'exited' }
`;
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim() === 'exited';
}

export function memoryMB(pid) {
  const ps = `
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize
$ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add(${pid})
do { $added = $false; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { [void]$ids.Add([int]$p.ProcessId); $added = $true } } } while ($added)
$sum = 0; foreach ($p in $all) { if ($ids.Contains([int]$p.ProcessId)) { $sum += (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue).PrivateMemorySize64 } }
[math]::Round($sum / 1MB)
`;
  return Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim());
}

/** Wait until page N of the open document has rendered; returns ms since launch. */
export async function waitRendered(page, n, timeout = 60000) {
  await page.waitForSelector(`[data-page-wrapper="${n}"][data-rendered="true"]`, { timeout });
}

/**
 * Smooth-scroll the viewer by `px` per frame for `frames` frames and record
 * frame intervals. Returns { frames, avg, p95, longFrames(>50ms), pct>25ms }.
 */
export async function scrollBench(page, { frames = 240, px = 40 } = {}) {
  return page.evaluate(async ({ frames, px }) => {
    const el = document.querySelector('[data-testid="viewer-scroll"]');
    if (!el) throw new Error('no viewer');
    const times = [];
    let blank = 0;
    const centreRendered = () => {
      const r = el.getBoundingClientRect();
      const hit = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        .find((n) => n.hasAttribute && n.hasAttribute('data-page-wrapper'));
      return !hit || hit.getAttribute('data-rendered') === 'true';
    };
    let last = performance.now();
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      times.push(now - last);
      last = now;
      if (!centreRendered()) blank++;
      el.scrollTop += px;
    }
    const stop = performance.now();
    while (!centreRendered() && performance.now() - stop < 10000) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    const settleMs = Math.round(performance.now() - stop);
    const sorted = [...times].sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    return {
      frames: times.length,
      avgMs: Math.round(avg * 10) / 10,
      p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
      maxMs: Math.round(sorted[sorted.length - 1]),
      longFrames: times.filter((t) => t > 50).length,
      jankPct: Math.round((times.filter((t) => t > 25).length / times.length) * 100),
      blankPct: Math.round((blank / times.length) * 100),
      settleMs,
    };
  }, { frames, px });
}

/** Long tasks recorded since launch: { count, totalMs, maxMs }. */
export async function longTasks(page, sinceMs = 0) {
  return page.evaluate((since) => {
    const list = (window.__longTasks || []).filter((e) => e.t >= since);
    return {
      count: list.length,
      totalMs: list.reduce((a, e) => a + e.d, 0),
      maxMs: list.reduce((a, e) => Math.max(a, e.d), 0),
    };
  }, sinceMs);
}

/**
 * Find a native dialog (class #32770) owned by `pid` and close it.
 * Returns true if a dialog was found. Polls for up to `timeoutMs`.
 */
export function closeNativeDialog(pid, timeoutMs = 8000) {
  const ps = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class D {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static IntPtr Find(uint target) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == target && IsWindowVisible(h)) { var sb = new StringBuilder(64); GetClassName(h, sb, 64);
        if (sb.ToString() == "#32770") { found = h; return false; } }
      return true; }, IntPtr.Zero);
    return found;
  }
}
"@
$deadline = (Get-Date).AddMilliseconds(${timeoutMs})
while ((Get-Date) -lt $deadline) {
  $h = [D]::Find(${pid})
  if ($h -ne [IntPtr]::Zero) { [D]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; "closed"; exit }
  Start-Sleep -Milliseconds 150
}
"none"
`;
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim() === 'closed';
}

/**
 * Event-loop lag probe: a 20 ms heartbeat; any gap > 50 ms is a stall the user
 * would feel as frozen input. Install after the app has loaded (installing
 * during navigation is lost). longtask entries are not reported in WebView2 here.
 */
export async function installLagProbe(page) {
  await page.evaluate(() => {
    if (window.__lagTimer) return;
    window.__longTasks = [];
    let last = performance.now();
    window.__lagTimer = setInterval(() => {
      const now = performance.now();
      const gap = now - last - 20;
      if (gap > 50) window.__longTasks.push({ t: Math.round(last), d: Math.round(gap) });
      last = now;
    }, 20);
  });
}

/** Per-process memory breakdown (MB) for app.exe and its WebView2 children. */
export function memoryBreakdown(pid) {
  const ps = `
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine
$ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add(${pid})
do { $added = $false; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { [void]$ids.Add([int]$p.ProcessId); $added = $true } } } while ($added)
foreach ($p in $all) { if ($ids.Contains([int]$p.ProcessId)) {
  $t = if ($p.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'main' }
  $u = if ($p.CommandLine -match '--utility-sub-type=([A-Za-z.]+)') { $matches[1] } else { '' }
  $m = (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue).PrivateMemorySize64
  "{0} {1} {2} {3}" -f $p.Name, $t, $u, [math]::Round($m/1MB) } }
`;
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim();
}
