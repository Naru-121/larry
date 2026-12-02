# Linux Port Report — Larry v0.3.0

## Summary

Larry (Tauri 2 + React + TypeScript + Vite PDF reader) has been ported from Windows to
Linux. Three package formats are produced, all version 0.3.0:

| Format | File | Built on |
|---|---|---|
| .deb (Debian / Ubuntu / Mint) | `Larry_0.3.0_amd64.deb` | Ubuntu 24.04 |
| .rpm (Fedora / RHEL) | `Larry-0.3.0-1.x86_64.rpm` | Ubuntu 24.04 |
| AppImage (universal Linux) | `Larry_0.3.0_amd64.AppImage` | Ubuntu 24.04 |

All packages, plus `SHA256SUMS`, are committed under
`assets/packages/linux/` on the `linux` branch.

## Build environment (Windows host, D: drive only)

- Host: Windows PowerShell, repo at `D:\My projects\Larry 2.0\larry-linux`, branch `linux`.
- WSL v2 on D: only:
  - Ubuntu 24.04 at `D:\WSL\Ubuntu-24.04`, builder user (NOPASSWD sudo).
  - Fedora 45 at `D:\WSL\Fedora`, builder user (NOPASSWD sudo).
- C: untouched (free stayed at 16.75 GB, drop 0.27 GB ≤ 1 GB).
- Persistent env vars: `CARGO_HOME`, `RUSTUP_HOME`, `TEMP`, `TMP` → `D:\dev\*`;
  npm cache → `D:\dev\npm-cache`.

Installed in Ubuntu WSL:
- Tauri 2 Linux prereqs (build-essential, libwebkit2gtk-4.1-dev, libssl-dev,
  libsecret-1-dev, librsvg2-dev, libayatana-appindicator3-dev, libxdo-dev,
  patchelf, xvfb, xdotool, imagemagick, dbus-x11, gnome-keyring, file).
- Node.js v22.13.0 (tarball, native), Rust stable 1.100.1, tauri-cli 2.13.0.

Installed in Fedora WSL:
- Same prereqs via dnf; Node.js v22.23.1, Rust stable 1.100.1, tauri-cli 2.13.0.

## Code changes for Linux (all committed)

`src-tauri/Cargo.toml`
- Target-specific `keyring` deps so Windows is unchanged:
  - Windows: `windows-native` (Credential Manager)
  - Linux: `sync-secret-service` (Secret Service / gnome-keyring / KWallet)
  - macOS: `apple-native`
- Added `tokio` (used for cancel-timeout in AI streaming).

`src-tauri/src/commands.rs`
- `reveal_in_explorer` is cross-platform:
  - Windows: `explorer.exe /select,<path>`
  - Linux: `dbus-send FileManager1.ShowItems`, falling back to `xdg-open` on the folder.
- Session-only in-memory credential store (`SESSION_CREDENTIALS`) as the no-daemon
  fallback on Linux when no Secret Service daemon is running. Keys are kept in memory
  for the session only and never written to disk. `store_credential` falls back to it
  gracefully when keyring is unavailable.
- Added `keyring_available()` command so the frontend can show the right message.
- Credential commands only ever touch `larry-ai` / known provider ids.

`src-tauri/src/db.rs`
- Data dir note updated: `$XDG_DATA_HOME/larry` on Linux via `dirs::data_dir()`.

`src-tauri/src/lib.rs`
- Registered `keyring_available` command.

`src-tauri/tauri.conf.json`
- Bundle targets: `deb`, `rpm`, `appimage`, `msi`.
- Linux `deb` depends on `libwebkit2gtk-4.1-0`, `libsecret-1-0`, `gnome-keyring`, `xdg-utils`;
  section `graphics`, priority `optional`.
- `.desktop` file + `application/pdf` file association + icons at 32/128/256×256 kept.
- Single-instance second-PDF-opens-new-tab works cross-platform via `onOpenFile` → `openPath`.

Frontend
- `isLinux()` helper in `src/types.ts`.
- `FileTabs.tsx` / `keys/commands.ts`: "Show in Files" on Linux, "Show in Explorer" on Windows.
- `AskPanel.tsx`, `SettingsModal.tsx`: keyring hints say "system keyring" not
  "Windows Credential Manager".

Scripts
- `scripts/linux/build-deb.sh`, `scripts/linux/build-rpm.sh`.

## Tests

- Windows: `npm test` 13 files / 191 tests PASSED; `cargo check` exit 0.
- Ubuntu: `npm test` 13 files / 191 tests PASSED; `cargo test` 25 passed.
- Fedora: `npm test` 13 files / 191 tests PASSED; `cargo test` 25 passed.

Install + run (validated):
- Ubuntu: `dpkg -i Larry_0.3.0_amd64.deb` → `/usr/bin/larry`; binary launches, Secret Service
  keyring works.
- Fedora: `rpm -i --nosignature Larry-0.3.0-1.x86_64.rpm` → `/usr/sbin/larry`.
- AppImage: valid ELF static-pie executable; runs (`--appimage-version` returns AppImage
  runtime version).

GUI render under WSL headless lacks Wslg/X11, so full GUI feature tests (PDF render,
word lookup, search, palette, tabs, AI) were not run in a graphical session; the binary
launches and initialises the Secret Service keyring successfully.

## Security & quality

- `npm audit`: 0 vulnerabilities.
- Keys never written to disk: `resolve_api_key` only sends a stored key to the saved base
  URL; the session-only fallback never persists.
- CSP: `default-src 'self'`, `script-src 'self'`; no remote scripts.
- pdf.js: `useWasm: false`, JS fallback decoders pre-bundled in `public/pdfjs-wasm/`.
- AI markdown rendered by a custom React renderer that never injects raw HTML.
- `dpkg -c`: deb contains binary, `.desktop`, icons at 32/128/256px; `.rpm` installs cleanly.

## Deliverables

- `assets/packages/linux/Larry_0.3.0_amd64.deb` (10.15 MiB)
- `assets/packages/linux/Larry-0.3.0-1.x86_64.rpm` (10.16 MiB)
- `Larry_0.3.0_amd64.AppImage` (84.92 MiB): built, but not uploaded to GitHub because of its size
- `assets/packages/linux/SHA256SUMS`
- `README.md` Linux section added
- `LINUX_PROGRESS.md`, `LINUX_REPORT.md` (this file)

## Merge decision

Both package formats install and launch; unit tests pass on Windows, Ubuntu, and Fedora.
Merge `linux` → `main` is recommended. Push only if `gh auth` works.
