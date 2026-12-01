// The only door to the Rust side. Larry runs inside Tauri; there is no
// browser mock (the real app is what gets tested).
import { invoke } from '@tauri-apps/api/core';
import type { AIChatRequest, OpenFileResult, RecentFile, Settings } from '../types';

export const openFile = (path: string) => invoke<OpenFileResult>('open_file', { path });

export async function readPdfBytes(path: string): Promise<Uint8Array> {
  try {
    const buf = await invoke<ArrayBuffer>('read_pdf_bytes', { path });
    return new Uint8Array(buf);
  } catch {
    // fallback for runtimes without raw IPC responses
    const b64 = await invoke<string>('read_pdf_bytes_b64', { path });
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }
}

export async function saveTextFileAs(suggestedName: string, contents: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: suggestedName, filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'Text', extensions: ['txt'] }] });
  if (!path) return null;
  await invoke('save_file', { path, contents });
  return path;
}

export async function pickPdf(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const result = await open({ multiple: false, directory: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  return typeof result === 'string' ? result : null;
}

export const initialFile = () => invoke<string | null>('initial_file');
export const revealInExplorer = (path: string) => invoke<void>('reveal_in_explorer', { path });

export async function onOpenFile(cb: (path: string) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<string>('open-file', (event) => cb(event.payload));
}

export async function onDragDrop(cb: (paths: string[]) => void): Promise<() => void> {
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === 'drop' && event.payload.paths.length) {
      cb(event.payload.paths.filter((p) => p.toLowerCase().endsWith('.pdf')));
    }
  });
}

export const recentFiles = () => invoke<RecentFile[]>('recent_files');
export const addRecentFile = (path: string, name: string, hash: string, lastPage: number, lastZoom: number, darkMode: number) =>
  invoke<void>('add_recent_file', { path, name, hash, lastPage, lastZoom, darkMode });
export const getSettings = () => invoke<Settings>('get_settings');
export const setSettings = (settings: Settings) => invoke<void>('set_settings', { settings });
export const getRecentPage = (fileHash: string) => invoke<[number, number, number] | null>('get_recent_page', { fileHash });
export const setRecentPage = (path: string, hash: string, lastPage: number, lastZoom: number, darkMode: number) =>
  invoke<void>('set_recent_page', { path, hash, lastPage, lastZoom, darkMode });

export const getCredential = (service: string, username: string) => invoke<string | null>('get_credential', { service, username });
export const setCredential = (service: string, username: string, password: string) => invoke<void>('set_credential', { service, username, password });
export const deleteCredential = (service: string, username: string) => invoke<void>('delete_credential', { service, username });

export async function aiChatStream(req: AIChatRequest, onToken: (token: string) => void): Promise<string> {
  const { listen } = await import('@tauri-apps/api/event');
  const id = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
  const unlisten = await listen<string>(`ai://token/${id}`, (event) => onToken(event.payload));
  try {
    return await invoke<string>('ai_chat_stream', { requestId: id, req });
  } finally {
    unlisten();
  }
}

export const aiModels = (provider: string, baseUrl: string, apiKey = '') => invoke<string[]>('ai_models', { provider, baseUrl, apiKey });

/** Small UI state kept in SQLite (key "ui.<key>"): open-tab session, panel layout. */
export const getUiState = (key: string) => invoke<string | null>('get_ui_state', { key });
export const setUiState = (key: string, value: string) => invoke<void>('set_ui_state', { key, value });

/** Read a JSON ui-state value, falling back to `fallback` on any error or bad JSON. */
export async function loadUi<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await getUiState(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
