import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { aiModels, deleteCredential, getCredential, setCredential, setSettings } from '../lib/tauri';
import { AI_SERVICE, getProvider, PRESETS, PROVIDERS } from '../ai/providers';
import type { Settings } from '../types';
import { applyTheme, normalizeAccent } from '../theme/theme';

type Section = 'reading' | 'ai' | 'keys';

/** A caption over a control. A div, not a label: a click on the caption must not press the first button inside. */
const Group: React.FC<{ label: string; hint?: string; labelId?: string; children: React.ReactNode }> = ({ label, hint, labelId, children }) => (
  <div className="block mb-3">
    <span id={labelId} className="font-pixel text-[16px] retro-dim block mb-1">{label.toUpperCase()}</span>
    {children}
    {hint && <span className="retro-dim text-[11px] block mt-1">{hint}</span>}
  </div>
);

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block mb-3">
    <span className="font-pixel text-[16px] retro-dim block mb-1">{label.toUpperCase()}</span>
    {children}
    {hint && <span className="retro-dim text-[11px] block mt-1">{hint}</span>}
  </label>
);

export const SettingsModal: React.FC = () => {
  const open = useStore((s) => s.settingsOpen);
  const stored = useStore((s) => s.settings);
  const notify = useStore((s) => s.notify);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [section, setSection] = useState<Section>('reading');
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [keymapErr, setKeymapErr] = useState<string | null>(null);

  useEffect(() => { if (open && stored) { setDraft({ ...stored }); setKey(''); setModels([]); setTestMsg(null); } }, [open, stored]);
  useEffect(() => {
    if (!open || !draft) return;
    getCredential(AI_SERVICE, draft.ai_provider).then((k) => setHasKey(!!k)).catch(() => setHasKey(false));
  }, [open, draft?.ai_provider]);
  // Live preview: while the dialog is open, the draft theme and accent show on the page. However it closes
  // (Cancel, Escape, backdrop, x) the stored settings come back. Save stores the draft first, so it sticks.
  useEffect(() => {
    if (!open || !draft) return;
    applyTheme(document.documentElement, { accent: draft.accent_color, theme: draft.ui_theme });
    return () => {
      const s = useStore.getState().settings;
      if (s) applyTheme(document.documentElement, { accent: s.accent_color, theme: s.ui_theme });
    };
  }, [open, draft?.accent_color, draft?.ui_theme]);
  if (!open || !draft) return null;

  const close = () => useStore.getState().set({ settingsOpen: false });
  const patch = (p: Partial<Settings>) => setDraft({ ...draft, ...p });

  const save = async () => {
    try { const o = JSON.parse(draft.keymap || '{}'); if (typeof o !== 'object' || Array.isArray(o)) throw new Error('must be an object'); }
    catch (e: any) { setSection('keys'); setKeymapErr(`Keys: ${e.message}`); return; }
    try {
      if (key.trim()) await setCredential(AI_SERVICE, draft.ai_provider, key.trim());
      await setSettings(draft);
      useStore.getState().setSettings(draft);
      notify('Settings saved', 'info');
      close();
    } catch (e: any) { notify(`Could not save: ${e?.message || e}`); }
  };

  const test = async () => {
    setTestMsg('Testing…');
    setModels([]);
    try {
      const k = key.trim() || (await getCredential(AI_SERVICE, draft.ai_provider).catch(() => null)) || '';
      const list = await aiModels(draft.ai_provider, draft.ai_base_url, k);
      setModels(list);
      setTestMsg(list.length ? `Connected · ${list.length} models` : 'Connected, but no models were listed.');
    } catch (e: any) { setTestMsg(`Failed: ${e?.message || e}`); }
  };

  return (
    <div className="retro-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="retro-panel pop-in absolute left-1/2 top-[8vh] -translate-x-1/2 w-[620px] max-w-[94vw]" data-testid="settings-modal"
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
        <div className="retro-titlebar flex items-center"><span className="flex-1">SETTINGS</span><button className="retro-x" onClick={close}>×</button></div>
        <div className="flex">
          <nav className="w-[130px] p-2 flex flex-col gap-1" style={{ borderRight: '1px solid var(--edge)', background: 'var(--surface-sunk)' }}>
            {(['reading', 'ai', 'keys'] as Section[]).map((s) => (
              <button key={s} className={`retro-btn justify-start ${section === s ? 'on' : ''}`} onClick={() => setSection(s)} data-testid={`settings-${s}`}>
                {s === 'reading' ? 'Reading' : s === 'ai' ? 'AI' : 'Keys'}
              </button>
            ))}
          </nav>
          <div className="flex-1 p-4 max-h-[66vh] overflow-y-auto">
            {section === 'reading' && (
              <>
                <Field label="Default mode for new books">
                  <select className="retro-input" value={draft.default_dark_mode} onChange={(e) => patch({ default_dark_mode: Number(e.target.value) })}>
                    <option value={0}>Light</option><option value={1}>Dark</option><option value={2}>Sepia</option>
                  </select>
                </Field>
                <Group label="Theme" labelId="theme-label" hint="System follows Windows light or dark.">
                  <div className="flex" role="group" aria-labelledby="theme-label" data-testid="setting-theme">
                    {(['dark', 'light', 'system'] as const).map((t, i) => (
                      <button key={t} type="button" aria-pressed={draft.ui_theme === t}
                        className={`retro-btn ${draft.ui_theme === t ? 'on' : ''}`}
                        style={{ borderRadius: i === 0 ? '3px 0 0 3px' : i === 2 ? '0 3px 3px 0' : 0, marginLeft: i ? -1 : 0 }}
                        onClick={() => patch({ ui_theme: t })} data-testid={`theme-${t}`}>
                        {t === 'dark' ? 'Dark' : t === 'light' ? 'Light' : 'System'}
                      </button>
                    ))}
                  </div>
                </Group>
                <Field label="Interface size" hint="Panels and menus (the page itself follows the zoom).">
                  <input type="range" min={11} max={18} value={draft.panel_font_size} onChange={(e) => patch({ panel_font_size: Number(e.target.value) })} className="w-full" />
                </Field>
                <Group label="Accent colour">
                  <div className="flex gap-2 items-center">
                    {['#a874ff', '#ff5fa2', '#5ee7c6', '#7aa2ff', '#f5a623'].map((c) => (
                      <button key={c} onClick={() => patch({ accent_color: c })} className="w-7 h-7 bevel-out" style={{ background: c, outline: normalizeAccent(draft.accent_color) === c ? '2px solid var(--text)' : 'none' }} />
                    ))}
                    <input type="color" value={normalizeAccent(draft.accent_color)} onChange={(e) => patch({ accent_color: e.target.value })} />
                  </div>
                </Group>
              </>
            )}

            {section === 'ai' && (
              <>
                <Field label="Quick setup">
                  <div className="flex flex-wrap gap-1">
                    {PRESETS.map((p) => (
                      <button key={p.label} className="retro-btn" style={{ height: 22, fontSize: 11 }}
                        onClick={() => patch({ ai_provider: p.provider, ai_base_url: p.base, ai_model: p.provider === draft.ai_provider && draft.ai_model ? draft.ai_model : getProvider(p.provider).defaultModel })}>{p.label}</button>
                    ))}
                  </div>
                </Field>
                <Field label="Provider" hint={getProvider(draft.ai_provider).description}>
                  <select className="retro-input" value={draft.ai_provider} data-testid="setting-provider"
                    onChange={(e) => { const p = getProvider(e.target.value); patch({ ai_provider: p.id, ai_base_url: p.defaultBaseUrl, ai_model: p.defaultModel }); }}>
                    {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </Field>
                <Field label="Base URL"><input className="retro-input" value={draft.ai_base_url} onChange={(e) => patch({ ai_base_url: e.target.value })} data-testid="setting-base-url" /></Field>
                <Field label="Model" hint="Test the connection to pick from the models your key can use.">
                  <input className="retro-input" list="larry-models" value={draft.ai_model} onChange={(e) => patch({ ai_model: e.target.value })} data-testid="setting-model" />
                  <datalist id="larry-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
                </Field>
                <Field label={`API key ${hasKey ? '· stored' : ''}`} hint="Stored in Windows Credential Manager, never in Larry's database.">
                  <div className="flex gap-2">
                    <input className="retro-input" type="password" placeholder={hasKey ? '•••••••• (leave empty to keep)' : 'paste your key'} value={key} onChange={(e) => setKey(e.target.value)} data-testid="setting-api-key" />
                    {hasKey && <button className="retro-btn" onClick={async () => { await deleteCredential(AI_SERVICE, draft.ai_provider); setHasKey(false); }}>Remove</button>}
                  </div>
                </Field>
                <Field label="Context budget (tokens)" hint="How much of the book goes with each question. More = better answers, more cost.">
                  <input className="retro-input" type="number" min={1024} max={200000} step={1024} value={draft.ai_context_limit} onChange={(e) => patch({ ai_context_limit: Number(e.target.value) })} />
                </Field>
                <div className="flex items-center gap-2">
                  <button className="retro-btn" onClick={() => void test()} data-testid="test-connection">Test connection</button>
                  {testMsg && <span className="text-[12px] retro-dim break-all" data-testid="test-result">{testMsg}</span>}
                </div>
              </>
            )}

            {section === 'keys' && (
              <>
                <Field label="Your key overrides (JSON)" hint='Command id → keys. Example: {"page.next": ["l"], "find": ["ctrl+f", "s"]}. An empty list unbinds. Press ? to see every command; ids are listed in the palette tooltip.'>
                  <textarea className="retro-input font-mono" style={{ height: 150, padding: 8, resize: 'vertical' }} value={draft.keymap}
                    onChange={(e) => { patch({ keymap: e.target.value }); setKeymapErr(null); }} data-testid="setting-keymap" />
                </Field>
                {keymapErr && <div className="text-[12px]" style={{ color: 'var(--danger-text)' }}>{keymapErr}</div>}
              </>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 p-3" style={{ borderTop: '1px solid var(--edge)' }}>
          <button className="retro-btn" onClick={close}>Cancel</button>
          <button className="retro-btn retro-btn-accent" onClick={() => void save()} data-testid="save-settings">Save</button>
        </div>
      </div>
    </div>
  );
};
