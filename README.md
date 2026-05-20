# Scheduler

AI-powered CalDAV schedule generator. Input your task list, get a time-blocked schedule appended back to the same file.

---

## 1. Set your API key

Open `src-tauri/src/main.rs` and replace the placeholder on line 7:

```rust
const API_KEY: &str = "YOUR_API_KEY_HERE";
```

with your Anthropic API key:

```rust
const API_KEY: &str = "sk-ant-...";
```

Save the file. That's the only configuration needed.

---

## 2. Prerequisites

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) v16+
- OS-specific Tauri dependencies:

**macOS**
```bash
xcode-select --install
```

**Linux (Ubuntu/Debian)**
```bash
sudo apt install libwebkit2gtk-4.0-dev build-essential curl wget \
  libssl-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
```

**Windows**
- Microsoft Visual Studio C++ Build Tools
- [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

---

## 3. Run / Build

```bash
# Install Tauri CLI
npm install

# Development (hot-reload window)
npm run dev

# Production binary → src-tauri/target/release/scheduler
npm run build
```

---

## Usage

1. **Task File** — Select your CalDAV-exported CSV from BusyCal (or any CalDAV client).
2. **Current State** — Date/time is auto-filled. Add mood, energy (1–5), location, constraints.
3. **Planning Window** — How much total time to schedule. List any unmovable commitments.
4. **Additional Context** — Anything else relevant.
5. **Options** — Toggle reasoning to embed a brief explanation in each event's Notes field.
6. **Generate Schedule** — Calls Claude, parses the response, opens a Save dialog.

The output file is your original CSV with the new scheduled events appended under `Calendar = Scheduling`. Import it into BusyCal to add the events without touching anything else.

---

## Local data

Stored in your OS app data directory (`~/Library/Application Support/com.scheduler.app/` on macOS):

- `metadata_profile.json` — Aggregated session signals (task categories, avg energy, pacing, mood history). Used to improve future schedules. No raw task content is stored.
