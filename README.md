# StudioMesh — Collaborative Student Coding Workspace

StudioMesh is a browser-based collaborative IDE designed for student engineering teams. It combines real-time multi-cursor code editing, team presence and chat, specialized project-aware AI agents, a live static-analysis architecture diagram, and project deliverable generators (README/SRS/reports and `.pptx`/PDF slide decks).

> **Scope note:** Deploying StudioMesh hosts this collaborative workspace platform so teammates in different cities can join rooms online. It does **not** include cloud publishing/hosting of users' own project apps outside the in-browser sandboxed preview.

---

## Core Features

- **Real-Time Collaborative Rooms:** Cryptographically random room IDs (`rm_...`) and invite tokens (`inv_...`), live Yjs CRDT synchronization (`yjs` + `y-websocket` + `y-monaco`), remote cursors, online collaborator presence, team chat, and atomic disk persistence (`DATA_DIR`).
- **Role-Based Access Control:** Server- and WebSocket-enforced `Owner`, `Editor`, and `Viewer` roles, configurable invite access, invite link rotation/revocation, and instant member removal.
- **5 Specialized AI Agents (Separate Histories + New Chat):**
  1. **Coding Agent:** Reads live workspace files, shows clickable `Files used`, proposes edits, and requires explicit user approval before applying changes into the shared `Y.Doc`.
  2. **Research Agent:** Grounded search + uploaded reference material support (`.txt`, `.md`, `.json`, `.csv`), clearly separating **Sourced Findings** (with clickable citations) from **Generated Explanation**.
  3. **Documentation Agent:** Drafts `README`, `SRS`, `Project Report`, and `Notes` from the real codebase with review-before-save, workspace file writing, `.md` export, and printable PDF export.
  4. **Presentation Agent:** Synthesizes structured slide decks from project code and docs, with review-before-apply and `.pptx` + printable PDF exports.
  5. **Architect Agent:** Answers system design questions grounded in the deterministic static dependency graph.
- **Live Architecture Diagram:** Deterministic static import/asset/package analyzer (`shared/src/architectureAnalyzer.ts`) with `700ms` debounced auto-refresh on code edits, layer view, node inspector, and **SVG** / **PNG** export.
- **Sandboxed Web Preview:** Null-origin `iframe` (`sandbox="allow-scripts"`) for HTML/CSS/JS workspaces with viewport presets and captured `postMessage` console output.

---

## Local Development Setup

### Prerequisites
- Node.js `>= 22.0.0` (`v22.20.0` verified)
- `npm` `>= 10`

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables (Option A — Recommended)
Copy `.env.example` to `.env` in the repository root and set your Gemini API key once:
```bash
cp .env.example .env
```
Edit `.env`:
```env
PORT=4000
GEMINI_API_KEY=your_google_ai_studio_api_key
GEMINI_MODEL=gemini-4-hydrogen
DATA_DIR=data/rooms
```
Get a key from [Google AI Studio](https://aistudio.google.com/apikey). With `GEMINI_API_KEY` set on the server, teammates never need to enter an API key in the browser. (A session-only BYOK option is also available in the AI panel's key button.)

### 3. Run in Development
```bash
npm run dev
```
- Client Vite dev server: `http://localhost:5173` (proxies `/api` and `/ws` to `http://localhost:4000`)
- Backend HTTP + WebSocket server: `http://localhost:4000`

---

## Production Build & Automated Verification

```bash
npm run build
npm run typecheck
npm test
```

Individual test suites (in `server/`):
- `npm run test:collab --workspace=server` — two-client Yjs sync, presence, chat, persistence/restart recovery, invite rotation, and viewer write blocking
- `npm run test:coding --workspace=server` — Coding agent context, approval flow, Yjs broadcast, provider error handling
- `npm run test:phase4 --workspace=server` — Research citations, Documentation SRS saving, Presentation `.pptx` export
- `npm run test:phase5 --workspace=server` — Deterministic static analyzer, live graph update, Architect agent
- `npm run test:phase6 --workspace=server` — Owner/Editor/Viewer permissions & WebSocket kick enforcement
- `npm run test:e2e --workspace=server` — Production entrypoint (`node server/dist/index.js`) single-origin SPA + WS + export verification

---

## Internet Deployment Guide (For Teammates in Different Cities)

StudioMesh requires a **persistent Node.js + WebSocket-capable host** with a mounted disk for room files (`DATA_DIR`). Serverless-only platforms (like standard Vercel Functions) do **not** keep long-lived WebSocket connections open.

### Option 1: Deploy Free to Render + Free Permanent Neon Postgres
1. Create a free PostgreSQL database at [neon.tech](https://neon.tech) (0.5 GB free forever, no card required) and copy its `DATABASE_URL` connection string.
2. Push this repository to GitHub/GitLab.
3. In Render, choose **New -> Blueprint** (or **New -> Web Service**) and select the repo (`plan: free` requires no payment card).
4. Paste your `GEMINI_API_KEY` and `DATABASE_URL` into Environment Variables.
5. Render builds `shared`, `client`, and `server`, and serves both HTTPS and WSS (`wss://<your-app>.onrender.com/ws/rooms/...`) on a single domain. With `DATABASE_URL` set, rooms, code, chat, docs, slides, and AI histories survive Render Free sleeps and redeploys permanently! *(Without `DATABASE_URL`, rooms fall back to ephemeral `/tmp/studiomesh` disk storage.)*

### Option 2: Deploy via Docker (`Dockerfile` — Railway / Fly.io / VPS)
```bash
docker build -t studiomesh .
docker run -d \
  -p 4000:4000 \
  -e GEMINI_API_KEY=your_key_here \
  -e DATA_DIR=/var/data/studiomesh \
  -v studiomesh_rooms:/var/data/studiomesh \
  studiomesh
```
If deploying behind Nginx or Caddy on a VPS, ensure WebSocket upgrade headers (`Upgrade`, `Connection: upgrade`) are forwarded for `/ws/` paths and TLS (`wss://`) is enabled.

### Joining a Deployed Room
1. Open the deployed StudioMesh URL and click **New Room**.
2. Click **Share** in the top bar (or open the **Access** tab on the left) to copy the invite link (`https://<host>/?room=rm_...&token=inv_...`).
3. Send that link to teammates in another city. They open it, enter their display name, and collaborate immediately.
4. Use **Access -> Rotate & Revoke Old Link** or change member roles (`Editor` / `Viewer`) at any time.

---

## Environment Variables Reference

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP + WebSocket listen port |
| `GEMINI_API_KEY` | For live AI | — | Server-side Gemini API key (Option A) |
| `GEMINI_MODEL` | No | `gemini-4-hydrogen` | Default Gemini model (`interactions.create`) |
| `DATA_DIR` | No | `data/rooms` | Persistent directory for room JSON & Yjs state |
| `CLIENT_ORIGIN` | Only if split origin | — | Comma-separated CORS origins |
| `VITE_API_BASE` | Only if split origin | `""` | Frontend API base URL override at build time |
| `VITE_WS_BASE` | Only if split origin | auto | Frontend WS base URL override at build time |

---

## Known Limitations
- **AI Execution:** Requires a valid `GEMINI_API_KEY` (or session BYOK key). Without a key, AI agents return clear `MISSING_API_KEY` notices.
- **In-Browser Preview:** The `Preview` tab executes static HTML/CSS/JS inside a sandboxed `iframe`; Python (`python-ml`) and Node backend (`node-api`) templates do not execute server/Python runtimes in the browser.
- **Persistence Backend:** Rooms persist atomically as JSON + Yjs update snapshots on disk (`DATA_DIR`). Multi-replica horizontal scaling would require replacing `RoomStore` with a shared database/pub-sub layer (e.g., PostgreSQL + Redis).
