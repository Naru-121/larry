# Larry

Larry is a fast, keyboard-first, old-school dark-mode PDF reader for Windows and Linux. Open a book and
move with the keys. Click any word to see what it means: an offline WordNet dictionary picks
the sense that fits the sentence around the word. An optional AI assistant can answer
questions about the document, using your own API key. No OCR, no local AI, no accounts.

## Keys

Most keys do nothing until a PDF is open. `?` shows this list inside the app, and `Ctrl+K`
searches every command by name. Each command's id is shown on hover in the palette.

| Action | Keys | id |
|---|---|---|
| **Larry** | | |
| Command palette | Ctrl+K | `palette` |
| Keyboard cheat sheet | ? | `help` |
| Settings | Ctrl+, | `settings` |
| Export as Markdown | Ctrl+E | `export.md` |
| **Navigate** | | |
| Next page | J, → | `page.next` |
| Previous page | K, ← | `page.prev` |
| Scroll down | ↓ | `scroll.down` |
| Scroll up | ↑ | `scroll.up` |
| Next screen | Space, PageDown | `screen.down` |
| Previous screen | Shift+Space, PageUp | `screen.up` |
| First page | G G, Home | `page.first` |
| Last page | Shift+G, End | `page.last` |
| Go to page | Ctrl+G, : | `page.goto` |
| Back (where you jumped from) | Alt+← | `jump.back` |
| Forward | Alt+→ | `jump.forward` |
| **Find** | | |
| Find in document | /, Ctrl+F | `find` |
| Close find | Esc | `find.close` |
| Next match | N, F3 | `find.next` |
| Previous match | Shift+N, Shift+F3 | `find.prev` |
| **View** | | |
| Light → Dark → Sepia | D | `mode.cycle` |
| Read mode (hide everything) | F | `read.mode` |
| Leave read mode | Esc | `read.exit` |
| Zoom in | Ctrl+=, + | `zoom.in` |
| Zoom out | Ctrl+-, - | `zoom.out` |
| Fit width | Ctrl+0, W | `zoom.fit` |
| Two-page view | 2 | `view.double` |
| Rotate 90° | R | `rotate` |
| Side panel | Ctrl+B | `sidebar` |
| Contents | T | `contents` |
| Full screen | F11 | `fullscreen` |
| **Tabs** | | |
| Open PDF | Ctrl+O | `file.open` |
| Close tab | Ctrl+W | `tab.close` |
| Reopen closed tab | Ctrl+Shift+T | `tab.reopen` |
| Next tab | Ctrl+Tab | `tab.next` |
| Previous tab | Ctrl+Shift+Tab | `tab.prev` |
| Go to tab 1–9 | Ctrl+1 … Ctrl+9 | `tab.n` |
| Show file in Explorer / Files | Ctrl+Shift+E | `tab.reveal` |
| **AI** | | |
| Ask Larry | A | `ask` |
| Summarise this page | Shift+S | `ask.page` |
| Explain the selected text | Shift+A | `ask.selection` |

Escape appears twice because it closes find and leaves read mode, depending on what is open.
"Show file in Explorer" selects the open PDF in Windows Explorer.

## Remap keys

Open **Settings → Keys**. The box takes a JSON object that maps command ids to lists of keys:

```json
{"page.next": ["l"], "find": ["ctrl+f", "s"]}
```

Each listed command gets exactly those keys in place of its defaults, so the example above
makes `L` the only next-page key. An empty list unbinds a command (`{"zoom.fit": []}`).
Save refuses anything that is not a JSON object. Settings that are invalid when Larry loads
them fall back to no overrides.

## AI (optional)

Open **Settings → AI**. The **Quick setup** buttons fill in the provider, base URL and model:

- **Gemini** (free tier), the default
- **Groq** (free tier)
- **OpenRouter**
- **OmniRoute (local)**, at `http://localhost:20128/v1`
- **Anthropic**

The provider is either *OpenAI-compatible* (anything with `/v1/chat/completions`) or
*Anthropic* (the Messages API). Larry adds `/v1/chat/completions` or `/v1/messages` to the
base URL unless it already ends in `/v1`. The model is free text.

**Test connection** calls the provider's model list and reports `Connected · N models`. The
model field then suggests those names. It uses the key typed in the box, or the stored one.

The API key is stored in **Windows Credential Manager** under the service `larry-ai`, never
in the database. There is one key slot per provider type, so the Gemini, Groq, OpenRouter
and OmniRoute presets share a single key: change it when you switch between them. **Remove**
deletes the stored key. **Context budget** sets how much of the book goes with each question
(default 8192 tokens).

To ask, press **A** for the Ask panel. **Shift+S** summarises the current page, and selecting
text and pressing **Shift+A** explains that passage. Answers stream in. Citations written as
`[p. N]` are links that jump to that page.

## Where Larry keeps things

The database is `larry.db`. Larry picks its folder in this order:

1. **`LARRY_DATA_DIR`**, if set, is the folder used. The test harness sets this.
2. **Portable mode:** if an empty `portable.txt` sits next to `larry.exe` (Windows) / `larry` (Linux), data goes to `LarryData\` beside it.
3. **Default:** `%APPDATA%\Larry\larry.db` on Windows; `$XDG_DATA_HOME/larry/larry.db` on Linux (`~/.local/share/larry/larry.db`).

The database holds your settings and recent files, with the last page, zoom and dark mode of
each. API keys are never in it. They stay in the system keyring (Windows Credential Manager on
Windows; Secret Service / gnome-keyring / KWallet on Linux), even in portable mode.
Test runs (with `LARRY_DATA_DIR` set) use the credential service `larry-ai-test`, so they
never read or overwrite your real keys.

## Build & test

Prerequisites: Node.js LTS, Rust with the MSVC toolchain, `cargo install tauri-cli`, and the
Visual Studio C++ Build Tools.

```
npm install
npm run tauri dev      # run the app in development mode
npm test               # unit tests (vitest)
npm run build:app      # release exe, needed by the real-app tests
npm run test:app       # real-app tests; close Larry first
npm run tauri build    # MSI in src-tauri\target\release\bundle\msi\
npm run lint           # oxlint
```

`npm run test:app` drives the release exe over WebView2 (CDP). It sets `LARRY_DATA_DIR` to a
scratch folder, so it never touches your data. It checks that:

- a PDF passed on the command line opens and page 1 is drawn;
- clicking "epistemology" shows its definition;
- dragging across text selects it and shows the selection bubble;
- J, Ctrl+G, Alt+← and G G move between pages;
- Ctrl+K runs a command, `?` opens the cheat sheet, and F hides the chrome;
- Open shows the native file dialog;
- a second PDF opens as a tab, and Ctrl+W and Ctrl+Shift+T close and reopen it;
- the AI panel answers from a local fake OpenAI-compatible server, and a citation jumps to its page.

A 424-page performance gate runs only if `..\Lumen\test-pdfs\large\audit-textbook-450p.pdf`
exists beside this project. Otherwise it is skipped.

## Linux

Larry is built and distributed for Ubuntu/Debian/Mint, Fedora, and as an AppImage. Packages
are in `assets/packages/linux/` with `SHA256SUMS`.

| Package | File |
|---|---|
| Debian / Ubuntu / Mint | `Larry_0.3.0_amd64.deb` |
| Fedora / RHEL | `Larry-0.3.0-1.x86_64.rpm` |
| Universal Linux | `Larry_0.3.0_amd64.AppImage` |

Install:

```
# Ubuntu/Debian
sudo dpkg -i Larry_0.3.0_amd64.deb   # then: sudo apt-get install -f

# Fedora
sudo rpm -i --nosignature Larry-0.3.0-1.x86_64.rpm

# AppImage (run anywhere)
chmod +x Larry_0.3.0_amd64.AppImage
./Larry_0.3.0_amd64.AppImage
```

The `.deb` depends on `libwebkit2gtk-4.1-0`, `libsecret-1-0`, `gnome-keyring`, and `xdg-utils`.
API keys are stored in the system keyring via Secret Service (gnome-keyring / KWallet); if no
keyring daemon is running, keys are kept in memory for the session only and never written to
disk.

Build from source on Linux:

```
npm ci            # install Node dependencies inside the distro
npm run build     # frontend
cargo tauri build # deb + rpm + appimage (+ msi on Windows)
```

## Credits


- Dictionary: WordNet 3.1, Princeton University, under the WordNet licence.
- PDF rendering: pdf.js (`pdfjs-dist`).
- Pixel font: VT323, under the SIL Open Font License.
- Cat icon: an original drawing, `assets/larry.svg`.
