# Lumen

**Lumen** is a dark-mode PDF reader for Windows, built for long study sessions with
law, audit and company-secretarial textbooks and scanned notes.

- **Left:** the PDF. It opens at fit-width and is virtualised, so 400+ page books open in
  about 1.4 s and stay under about 1 GB. The **Dark** mode keeps hue and uses a soft palette
  (not pure black/white), photos keep their colours, and scanned pages (including colour
  phone photos) also turn dark. **Sepia** is also available.
- **Right:** **Words** lists the hard words on the page, with the WordNet meaning that fits
  the context. **Ask** is an AI assistant that already has the document (Markdown + BM25
  retrieval, clickable `[p. N]` citations). Also **Notes** (highlights and bookmarks) and
  **Pages** (contents and thumbnails).
- **Scanned PDFs** are OCR'd automatically and offline in the background, nearest page
  first (two workers on 8+ core machines). The text becomes selectable and searchable and
  is cached.
- Everything except the AI works offline. AI providers: Ollama (local), any
  OpenAI-compatible API (OmniRoute, Groq, OpenRouter, Gemini, LM Studio), Anthropic.
  API keys live in Windows Credential Manager.

## Tech stack

| Layer | Choice |
|---|---|
| Shell | Tauri 2 (Rust) + WebView2 |
| Frontend | React 19 + TypeScript + Vite 8, Tailwind v4, Zustand |
| PDF | pdfjs-dist 6 (worker), own virtualised viewer (`src/viewer/layout.ts`) |
| OCR | tesseract.js 7, bundled `eng.traineddata`, 300 DPI |
| Database | SQLite via `rusqlite` (bundled) |
| Credentials | `keyring` crate with the `windows-native` backend |
| AI transport | Rust `reqwest` (no CORS), streaming via Tauri events |
| Tests | Vitest (unit), Playwright (mocked browser e2e), **real-app tests over CDP**, `cargo test` |

## Prerequisites

- Node.js LTS + npm
- Rust (MSVC toolchain) and the Tauri CLI: `cargo install tauri-cli`
- Visual Studio C++ Build Tools (MSVC linker; WiX is fetched by Tauri for the MSI)
- WebView2 runtime (preinstalled on Windows 11)
- Only for regenerating the large test PDFs: Python 3 with `pip install reportlab pymupdf pillow`

## Build and run

```powershell
npm install

npm run tauri dev          # the real desktop app with hot reload
npm run dev                # browser-only build with a mocked Tauri backend (UI work)

npm run build:app          # production frontend + release exe (no installer):
                           #   src-tauri\target\release\app.exe
npm run tauri build        # release exe + MSI:
                           #   src-tauri\target\release\bundle\msi\Lumen_<version>_x64_en-US.msi

src-tauri\target\release\app.exe "C:\path\to\book.pdf"   # open a PDF from the command line
```

## Tests

```powershell
npm test                   # Vitest unit tests (layout, reading modes, words, converter, BM25, ...)
npx playwright test        # UI e2e in Chromium with the mocked backend (starts vite itself)
cd src-tauri; cargo test   # Rust: file I/O, argv parsing, SQLite caches, keychain round trip

# Real desktop app (release exe, real Rust/IPC/SQLite/WebView2). Build first: npm run build:app
python scripts\gen_realistic_pdfs.py   # once: 424-p textbook, dense statute, 60-p scan, phone scan
npm run test:realapp                   # smoke.mjs + gates.mjs + phonescan.mjs: the non-mocked
                                       # e2e tests, the upgrade check and the performance gates
node tests\realapp\measure.mjs <label> [textbook|legal|scanned|all] [dpr]   # perf + screenshots
node tests\realapp\workflow.mjs <label> # side-panel timings + screenshots of every panel
node tests\realapp\soak.mjs            # cover-to-cover read, reopen, OCR cache
node tests\realapp\memory.mjs          # per-process memory during OCR
```

How the real-app tests work: `tests/realapp/lib.mjs` starts the exe with
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` and attaches Playwright
with `connectOverCDP`. No tauri-driver or msedgedriver is needed. Notes:
- **No Lumen may be running** (including an installed copy). The single-instance plugin would
  swallow the test launch, so the harness refuses to start.
- Test runs set `LUMEN_DATA_DIR` to a temp folder, so they use their own SQLite database and
  a separate keychain service (`lumen-ai-test`) and never touch your reading history or API keys.
- Native dialogs are found by Win32 class `#32770` and closed by the harness.
- Results and screenshots go to `reports/` (git-ignored). The measured history is in `USABILITY_LOG.md`.

`test-pdfs/` holds the small e2e fixtures. `test-pdfs/large/` (generated) and
`test-pdfs/real/` (put your own PDFs here) are git-ignored.

## Connecting an AI provider

Open **Settings → AI** (or the **AI settings** button on the Ask tab). The Ask tab checks the
provider as soon as it opens: a green dot means connected. Otherwise a card explains exactly
what is missing (Ollama not running, model not pulled, key missing).

- **Ollama (local, free):** install from ollama.com, run `ollama pull llama3.2`, keep Ollama
  running. Provider *Ollama*, base URL `http://localhost:11434`, model `llama3.2`.
- **OpenAI-compatible** (OmniRoute, Groq, OpenRouter, Gemini, LM Studio): provider
  *OpenAI-compatible*, base URL e.g. `http://localhost:20128/v1` (OmniRoute) or
  `https://openrouter.ai/api/v1`, model name, then paste the key and press **Save** next to it.
  **Test connection** lists the models the key can use.
- **Anthropic:** provider *Anthropic*, store your `sk-ant-…` key, pick a model.

Keys are stored in Windows Credential Manager (service `lumen-ai`), never in the database.

## Keyboard

| Key | Action |
|---|---|
| Ctrl+O / Ctrl+W | open / close document |
| Ctrl+F, F3 / Shift+F3 | search, next / previous hit |
| ↓ ↑ | scroll a little |
| Space, PageDown / Shift+Space, PageUp | next / previous screen |
| → ← or J K | next / previous page |
| Home / End | first / last page |
| Ctrl+= / Ctrl+- / Ctrl+wheel | zoom in / out |
| Ctrl+0 | fit width |
| Ctrl+B | side panel |
| F11 | fullscreen |
| double-click a word | definition popup |

## Project layout

```
src/components/      Viewer, PageView, side-panel tabs, settings
src/viewer/          layout (virtualisation math), readingModes (dark/sepia pixels),
                     renderQueue, search, textMarks
src/lib/             pdfjs wrapper, OCR, Tauri facade + browser mock, store
src/words/           hard-word scoring (derivation-aware), WordNet lookup (Lesk senses)
src/ai/, src/pdf2md/ assistant context/BM25/providers, PDF -> Markdown
src-tauri/           Rust commands, SQLite, capabilities, tauri.conf.json
tests/*.test.ts      Vitest     tests/e2e/   Playwright (mocked)     tests/realapp/   real app
scripts/             gen_realistic_pdfs.py (large PDFs), gen-test-pdfs.mjs (small fixtures)
```

## How it works: interactive explainer

`explainer/` holds a 3D teardown of the reading engine. It imports the app's own
`src/viewer/layout.ts` and `readingModes.ts`, so every window, offset and dark-mode pixel on
screen is the shipped code. Build it with the `teardown` skill kit:
`node <teardown>/sims/build.mjs ./explainer/lumen-live ./explainer/lumen-film`. The output goes to
`teardown-out/dist/` (git-ignored).

## Status

- `PROGRESS.md`: feature status, each item tied to the test that proves it.
- `KNOWN_ISSUES.md`: what is still weak or unverified.
- `USABILITY_LOG.md`: what was tested, found, changed and measured.
- `FINAL_REPORT.md`: summary of the latest round of work.

## License

MIT
