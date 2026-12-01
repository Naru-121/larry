import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (rel: string) => readFileSync(root + rel, 'utf8');

describe('content security policy', () => {
  const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
  const csp = conf.app.security.csp as Record<string, string>;
  const devCsp = conf.app.security.devCsp as Record<string, string>;

  it('production policy allows no eval and no dev server', () => {
    const all = Object.values(csp).join(' ');
    expect(all).not.toContain('unsafe-eval');
    expect(all).not.toContain('localhost:');
    expect(all).not.toContain('ws:');
    expect(all).not.toContain('wasm-unsafe-eval');
  });

  it('production script policy is self only', () => {
    expect(csp['script-src']).toBe("'self'");
    expect(csp['default-src']).toBe("'self'");
  });

  it('dev server origins live in devCsp only', () => {
    expect(devCsp['script-src']).toContain('http://localhost:5173');
    expect(devCsp['script-src']).toContain("'unsafe-eval'");
  });
});

describe('capabilities', () => {
  const caps = JSON.parse(read('src-tauri/capabilities/default.json'));

  it('the webview cannot open save dialogs (saving goes through save_text_as)', () => {
    expect(caps.permissions).not.toContain('dialog:allow-save');
    expect(caps.permissions).toContain('dialog:allow-open');
  });

  it('fullscreen is granted for the real window', () => {
    expect(caps.permissions).toContain('core:window:allow-set-fullscreen');
    expect(caps.permissions).toContain('core:window:allow-is-fullscreen');
  });
});

describe('no path or secret commands reach the webview', () => {
  const lib = read('src-tauri/src/lib.rs');
  const tauriTs = read('src/lib/tauri.ts');

  it('file-writing and raw-read commands are not registered', () => {
    for (const name of ['save_file', 'read_text_file', 'hash_file', 'get_credential']) {
      expect(lib).not.toContain(`commands::${name},`);
    }
    expect(lib).toContain('commands::save_text_as,');
    expect(lib).toContain('commands::has_credential,');
  });

  it('tauri.ts does not expose a key reader', () => {
    expect(tauriTs).not.toMatch(/getCredential/);
    expect(tauriTs).not.toMatch(/'get_credential'/);
    expect(tauriTs).toMatch(/hasCredential/);
  });

  it('the frontend never sends a stored key', () => {
    for (const file of ['src/ai/chatStore.ts', 'src/components/AskPanel.tsx']) {
      expect(read(file), file).not.toMatch(/getCredential/);
    }
    expect(read('src/components/AskPanel.tsx')).toMatch(/api_key: ''/);
  });
});

describe('pdf.js and dead code', () => {
  it('pdf.js is loaded without WebAssembly (no eval allowance needed)', () => {
    expect(read('src/lib/pdfjs.ts')).toMatch(/useWasm:\s*false/);
  });

  it('streamAnswer is gone, SYSTEM_PROMPT stays', () => {
    const client = read('src/ai/client.ts');
    expect(client).not.toMatch(/streamAnswer/);
    expect(client).toMatch(/export const SYSTEM_PROMPT/);
  });
});
