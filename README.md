# FirstRide
## Quick Start for Reviewers
Needs a current Node.js version.

    npm install
    npm run build
    npm start

Then open http://localhost:3000

- `/` Front page
- `/help` Driver screen
- `/hospital` Hospital screen
- `/dashboard` Dashboard

Live demo: https://first-ride-bay.vercel.app

**Status:** Theme: Emergency Care that Saves Crash Victims. Prototype with sample data, not yet tested with real hospitals or drivers.

FirstRide helps someone driving a road-crash victim choose which hospital to go to first.

> **Important:** Sample hospitals in `data/hospitals.json` (last checked: `2026-12-20`) are **SAMPLE DATA** for demonstration and testing. Nearby hospitals fetched via OpenStreetMap Overpass are strictly marked **"Capability not verified"** and are never matched as trauma-capable. Always call **108** in a real emergency.

---

## Architecture Diagram

```mermaid
flowchart LR
  Driver["Driver Mobile PWA (/)<br/>Call 108 • CPR Coach • 3 Questions • Map"]
  Hospital["Hospital Desk (/hospital)<br/>PIN Auth • Capability Toggles • Ready / Can't Take"]
  Family["Family Read-Only Link (/track/:token)<br/>Expiring Live Map & ETA"]
  Dash["Operations Dashboard (/dashboard)<br/>Response Time • Refusals • Reroutes • Timeline"]

  Vercel["Vercel Fluid Compute (api/index.js)<br/>Express + Socket.IO (WebSocket Transport)"]
  DB[("Hosted PostgreSQL (Neon / Supabase)<br/>Hospitals • Incidents • Events • Overpass Cache")]
  OSRM["OSRM Road Routing API<br/>(Straight-line fallback if offline)"]
  Overpass["OpenStreetMap Overpass API<br/>(Unverified nearby hospitals only)"]

  Driver <-->|"HTTPS + WebSocket (Auto-Reconnect)"| Vercel
  Hospital <-->|"HTTPS + WebSocket + PIN"| Vercel
  Family <-->|"HTTPS + WebSocket (Expiring Token)"| Vercel
  Dash <-->|"HTTPS + WebSocket"| Vercel
  Vercel <-->|"Shared State + Atomic 30s Timeout + Change Relay"| DB
  Vercel --> OSRM
  Vercel --> Overpass
```

---

## Deploy to Vercel from GitHub (Step-by-Step)

FirstRide uses **Vercel Fluid Compute** with **Socket.IO over WebSocket** (`transports: ['websocket']`) and a **hosted PostgreSQL database** (such as **Neon**, free tier) so all hospital toggles, incidents, 30-second timeouts, and live alerts are shared across serverless instances.

1. **Create a Free Hosted PostgreSQL Database (Neon):**
   - Go to [neon.tech](https://neon.tech) (or add **Neon** directly inside Vercel **Storage / Marketplace**) and create a free project.
   - Copy your Postgres connection string (`DATABASE_URL`, starting with `postgresql://...`).
2. **Push Your Code to GitHub:**
   - Never commit `.env` or database passwords to GitHub (`.gitignore` already excludes `.env`).
   - Push this repository to GitHub (`git push -u origin main` or `master`).
3. **Import into Vercel:**
   - Go to [vercel.com](https://vercel.com), log in with GitHub, and click **Add New → Project**.
   - Select your `FirstRide` GitHub repository. Vercel automatically detects `vercel.json` (`buildCommand: npm run build`, `outputDirectory: dist`, rewrites for `/api/*`, `/socket.io/*`, and SPA routes `/hospital`, `/dashboard`, `/track/*`).
4. **Add Environment Variables in Vercel (Keep Secrets Out of GitHub):**
   - In **Project Settings → Environment Variables**, add:
     - `DATABASE_URL` = your Neon PostgreSQL connection string
     - `HOSPITAL_PIN` = your chosen hospital desk PIN (e.g. `1080` for demo, or a private PIN)
     - `MAX_EXTRA_MINUTES` = `20` (optional; needs doctor review)
5. **Enable Fluid Compute (if not already enabled by default):**
   - In **Project Settings → Functions**, ensure **Fluid Compute** is enabled so WebSocket upgrades on `/socket.io/*` are supported.
6. **Deploy!** Click **Deploy**. Your app will be live at `https://your-project.vercel.app`.

---

## Run Locally

```bash
npm start
```

*(Locally without `DATABASE_URL`, FirstRide uses `pg-mem` in-memory Postgres for development; in production/Vercel, `DATABASE_URL` is required.)*

Run automated tests:

```bash
npm test
```

---

## Credits & Libraries Used

- **React** (`react`, `react-dom`) — User interface
- **Vite** (`vite`, `@vitejs/plugin-react`) — Production static build
- **Express** (`express`) — HTTP API server
- **Socket.IO** (`socket.io`, `socket.io-client`) — Real-time updates (`websocket` transport + automatic reconnection)
- **PostgreSQL (`pg`)** & **`pg-mem`** (dev/tests) — Shared persistent state and atomic 30-second timeouts
- **Leaflet** (`leaflet`) + **OpenStreetMap** tiles — Live vehicle tracking map (`© OpenStreetMap contributors`)
- **OSRM (`router.project-osrm.org`)** — Road travel time estimation with straight-line fallback
- **OpenStreetMap Overpass API (`overpass-api.de`)** — Nearby unverified hospital discovery
- **Browser Web Audio API & Web Speech API** — Original 110 BPM CPR beat, hospital chime, and bilingual voice cues

---

## Limitations & Safety Disclaimers

- **Sample Data & Unverified Overpass Hospitals:** Curated hospitals in `data/hospitals.json` use sample coordinates and placeholder phone numbers (`044-0000-100x`). Real deployment requires verified local hospital data.
- **20-Minute Threshold:** `MAX_EXTRA_MINUTES` defaults to `20` and requires local emergency physician review.
- **Vercel Fluid Compute WebSocket Limits:** Long-lived WebSocket connections close when a serverless function reaches its max duration limit. FirstRide configures automatic infinite WebSocket reconnection and refreshes state from PostgreSQL on every reconnect.
- **No Names, No Diagnosis, No Bed Counts:** FirstRide collects no victim or driver names, makes no medical diagnosis, and displays no fake bed availability.
