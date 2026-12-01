# How Larry Was Built

*A short account of the process: what was built, in what order, by whom, and why it took as long as it did.*

---

## 1. What Larry is

Larry is a lean, keyboard-first PDF reader for Windows with a dark, old-school character. Its job is narrow:

- **Read PDFs fast.** It is virtualised, so a 424-page book shows its first page in about 1 s.
- **Click any word for its meaning.** An offline dictionary picks the sense that fits the page.
- **Ask an AI about the document.** You bring your own API key and model (Gemini, Groq, OpenRouter, Anthropic…). Answers cite pages you can click.
- **Export to Markdown.**
- **Stay out of the way.** Tabs, a dockable AI panel, light and dark themes, an interface-size setting, and a shortcut for almost everything.

It is a **Tauri 2** desktop app:

| Layer | What it does | Tech |
|---|---|---|
| Shell | Window, files, database, keychain, network | Rust (Tauri 2), SQLite, Windows Credential Manager |
| Interface | Everything you see | React 19 + TypeScript, Tailwind v4, zustand |
| PDF engine | Rendering and text | pdf.js 6 |
| AI | Streaming answers, Stop, citations | Rust HTTP streaming → events to the interface |

The final size is about **8,000 lines of app code**, **2,600 lines of tests** and a **9.4 MB installer**.

---

## 2. Where it came from: Lumen first

Larry did not start from zero. It was the **second** app.

The first was **Lumen**, an experimental, feature-rich PDF reader. Lumen had OCR, a local AI model, highlights and notes, PDF tools, and much more. That project used roughly **200 million tokens** of AI work. Most of the cost was its breadth: every feature also had to be wired up, tested and fixed.

You then asked for something different:

> *"I want a lightweight one… no OCR… remove local AI… the glossary appears for the text which I click… keybindings to make it faster… do this as a separate project… I want a lean build."*

So Larry was planned as a **deliberate subtraction**:

| Kept from Lumen (ideas, not code) | Dropped on purpose |
|---|---|
| The virtualised viewer and its performance tricks | OCR |
| Markdown conversion and export | Local AI models |
| Cloud AI with a key in the OS keychain | Highlights and notes |
| The real-app testing approach | The PDF tools page |

The look took inspiration from **PdfCraft**, a portable app you pointed to: compact, dark, utilitarian. Larry was then given its own "character" layer on top: a pixel display font for labels, bevelled retro buttons, scanline title bars and a cat mascot.

---

## 3. Who did the work: three kinds of AI working together

The build used a **team of models**, each in the role it is best at. You asked for this explicitly ("sub-agent to Haiku, take advice from Opus").

| Role | Model | What it did |
|---|---|---|
| **Lead / integrator** | Sonnet | Planned the phases, wrote the tricky parts, merged everyone's work, ran every test, made the final calls, wrote reports |
| **Builders** | Haiku (several runs) | Built well-specified pieces in parallel: the tab strip, panel docking, settings controls, review fixes R4–R12, the README |
| **Reviewers / auditors** | Opus | Read-only audits of the whole codebase, plus a review of the final diff. They found bugs that tests did not catch |

Why split it this way:

- **Haiku is fast and cheap**, but needs a precise brief. Each brief listed the files it could touch ("do not edit `src-tauri/`…"), so two agents never edited the same file at the same time.
- **Opus is slower and costlier**, but much better at spotting what is *wrong*. It was used only to review, never to type code.
- **Sonnet held the whole picture.** It decided what to build, checked every agent's claims against the code, and ran the real app.

---

## 4. The build, phase by phase

Everything below happened on **1 December 2026**, in about **11 commits**.

### Phase 1: Larry 0.1.0 (lean core)
- New project in its own folder; nothing shared with Lumen at runtime.
- Viewer, click-to-define, the keymap engine (sequences like `g g`, a command palette, a cheat sheet), Markdown export and cloud AI.
- The first real-app smoke test.
- **Output:** a working MSI and a README.

### Phase 2: 0.2.0 (identity)
- You supplied a gothic cat image (5.2 MB). It was optimised to a **74 KB** master and an **11 KB** in-app image, and the theme was shifted to violet to match.
- A fix shipped for a real field bug: a blank settings row collapsed the whole window after install.

### Phase 3: "Core Improvements" (the big one)
Your seven-part spec: tabs, a resizable and draggable AI panel, interface font size, the accent-colour system, a new logo, bottom-bar readability and a bug audit.

1. **Audit first.** Opus read the code and produced a numbered bug list (B1–B18). Example: "a page jump in one tab can move another tab".
2. **Foundations by the lead.** The colour system was rebuilt on design tokens, with the accent computed in one place. An "interface size" mechanism was added that scales the interface but not the PDF. Small saved-state commands were added.
3. **Features by Haiku, in parallel.** Each agent had its own files.
4. **Integration and real-app tests** by the lead.

### Phase 4: Review, fix, re-verify
- A second Opus review of the whole change found **12 more issues**. One was critical: **the window could not be closed.**
- Fixes were split up again. The lead took the critical and security items; Haiku took the rest.
- Every fix got a regression test, and the full suite was run again.

### Phase 5: Follow-ups from you
- "Make the AI panel text bigger." A setting existed in the database but nothing used it. It was wired up with a Settings control.
- Then your screenshot showed answers still stuck at 12px. That was a second, hidden hardcoded size, now fixed and asserted in the test.

---

## 5. How it was verified

This is where most of the time went, on purpose. Larry is tested at three levels:

| Level | What it checks | Final count |
|---|---|---|
| **Unit tests** (Vitest) | Pure logic: tab and session handling, colour contrast maths, panel limits, keymap, security rules | 191 passing |
| **Rust tests** | Database migrations, URL handling for providers, keychain rules, Stop/cancel | 26 passing |
| **Real-app tests** | The **actual built `.exe`**, driven by a script like a user | 10 smoke + 15 feature checks passing |

The real-app tests matter most. They launch the real Windows app, attach to its embedded browser over a debugging port, and then:

- click, drag, type and press shortcuts;
- open native Windows dialogs and close them again;
- resize the window to 1024×640 and 1920×1080;
- close the window with the real X-button message;
- restart the app and check that tabs, page, theme, accent, panel position and text size all come back.

A rule throughout was to **say what was actually run and what wasn't.** For example, the final report states that the MSI install itself, a real scanned PDF and Stop timing against a live provider were *not* verified.

---

## 6. Why it took so much time

The short answer: **building features is fast; proving they work is slow.** The main reasons:

### 6.1 Every check needs a full rebuild
The real-app tests run the compiled program, not the source. So each round of fixes meant:

1. a Rust release build (about 45–60 s);
2. launching the app and running the suites (about 1–2 min);
3. reading the results, fixing, and repeating.

A release installer adds another build on top. Over a day this loop ran **dozens of times**.

### 6.2 Your own Larry was running
Your installed Larry was open throughout. Two copies of the same app clash on the single-instance lock and on shared browser data, and the tests must never touch your real data or API key. Rather than closing your app, a **separate test identity** ("Larry Test", with its own data folder and keychain name) was built, which cost setup time once.

### 6.3 Tests catch what demos don't
Several bugs only appeared when a script used the app the way a person would:

- **The window wouldn't close.** A permission was missing. The old tests killed the process, so they never saw it.
- **Arrow keys switched tabs after a click** instead of turning pages. This took two attempts: the first fix relied on a browser focus rule that changes the moment a key is pressed.
- **Dragging the panel edge silently disabled every shortcut** until you clicked elsewhere.
- **The floating panel could slide off-screen** at XL size.

Each meant: diagnose, fix, write a test, rebuild, re-run everything.

### 6.4 Reviews found real problems, including security
The two Opus reviews were slow (about 10 minutes each), but they caught issues no test was looking for:

- The app could have read or deleted **other programs'** saved passwords in Windows Credential Manager.
- Your API key could have been sent to **any** web address the interface asked for.
- Images in scanned PDFs would have rendered **blank**.

Fixing these properly meant adding rules in Rust, plus tests that prove the rules hold.

### 6.5 Accessibility and contrast were treated as requirements
"Works in light and dark" and "meets contrast" were measured, not eyeballed. For example, the mint accent had white title text at under 3:1 contrast. The fix computes the colour mixing exactly as the browser does, then picks dark ink or darkens the bar until **every** accent passes 4.5:1. That is accurate, but it takes maths, tests and more rebuilds.

### 6.6 Coordination overhead
- Several agents worked in parallel, so file ownership had to be planned and their reports checked against the code. One agent report was accurate but needed a follow-up: its hand-copied decoder files would have gone stale, so an automatic copy step was added.
- Windows-specific friction also cost retries: shell quoting, line endings (CRLF) and paths with spaces each broke a few automated edits.
- The conversation was long enough to need context compaction (summarising and continuing), which adds overhead.

### 6.7 "No placeholders, no dead buttons"
Your rules ruled out shortcuts. A button that looks right but does nothing would fail. One example surfaced late: the text-size setting existed in the database but was not connected to anything.

---

## 7. What it cost, and what that bought

| | Lumen (first app) | Larry (this app) |
|---|---|---|
| Scope | Everything: OCR, local AI, notes, tools | Lean: reading, defining, asking |
| Effort | ~200M tokens (your figure) | One working day, 11 commits |
| App code | ~8,900 lines | ~8,000 lines |
| Tests | Present | 191 unit + 26 Rust + 25 real-app checks |
| Result | Experiment | Daily-use reader with a 9.4 MB installer |

What the time bought:

- **Confidence.** Each feature you asked for has a test that drives the real app.
- **Safety.** Your API key stays in the Windows keychain, is only sent to the provider you saved, and the app cannot touch other programs' credentials.
- **Maintainability.** Colours, sizes and shortcuts each live in **one** place, so changes like "bigger AI text" are now a single setting.

---

## 8. Lessons for next time

1. **Write the real-app test before the feature.** The costliest bugs were the ones only a real click or keypress reveals.
2. **Keep the test build separate from day one.** It avoids fights with the installed copy.
3. **Use the expensive reviewer early.** Opus's audit at the start produced the bug list everything else was planned around.
4. **Scope is the biggest lever.** Larry is cheaper than Lumen mainly because of what it *doesn't* do.
5. **Search for hidden hardcoded values.** Both text-size bugs were fixed sizes buried in components. A guard test now rejects fixed palette colours; the same could be done for font sizes.

---

*Generated from the project history in `D:\My projects\Larry` (git log, test results and review reports), 1 December 2026.*
