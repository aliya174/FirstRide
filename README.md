# FirstRide

FirstRide helps someone driving a road-crash victim choose which hospital to go to first.

> **Important:** Sample hospitals in `data/hospitals.json` (last checked: `2026-12-20`) are **SAMPLE DATA** for demonstration and testing. Nearby hospitals fetched via OpenStreetMap Overpass are strictly marked **"Capability not verified"** and are never matched as trauma-capable. Always call **108** in a real emergency.

---

## Run Locally (One Command)

Requires **Node.js 22.5+** (tested on **Node.js v24.14.0**).

```bash
npm start
```

Open:
- **Driver Screen (mobile-first):** http://localhost:3000/
- **Hospital Control Screen (dark theme):** http://localhost:3000/hospital *(Demo PIN: `1080`)*
- **Operations Dashboard (dark theme):** http://localhost:3000/dashboard
- **Family Tracking Link (read-only):** `/track/<token>` generated on the Driver result screen

Run automated tests:

```bash
npm test
```

---

## Architecture Diagram

```mermaid
flowchart LR
  Driver["Driver Mobile PWA (/)<br/>Call 108 • CPR Coach • 3 Questions • Map"]
  Hospital["Hospital Desk (/hospital)<br/>PIN Auth • Capability Toggles • Ready / Can't Take"]
  Family["Family Read-Only Link (/track/:token)<br/>Expiring Live Map & ETA"]
  Dash["Operations Dashboard (/dashboard)<br/>Response Time • Refusals • Reroutes • Timeline"]

  Server["Node.js + Express + Socket.IO Server"]
  DB[("SQLite (node:sqlite)<br/>Hospitals • Incidents • Events • Overpass Cache")]
  OSRM["OSRM Road Routing API<br/>(Straight-line fallback if offline)"]
  Overpass["OpenStreetMap Overpass API<br/>(Unverified nearby hospitals only)"]

  Driver <-->|"REST + Socket.IO"| Server
  Hospital <-->|"REST + Socket.IO + PIN"| Server
  Family <-->|"REST + Socket.IO (Expiring Token)"| Server
  Dash <-->|"REST + Socket.IO"| Server
  Server <--> DB
  Server --> OSRM
  Server --> Overpass
```

---

## Key Features

1. **Driver Screen (`/`):**
   - **Call 108 first** with clear safety instructions.
   - **Three picture questions** (breathing normally? awake? heavy bleeding?). *"Not sure"* counts as the serious answer. Heavy bleeding shows a **"Press firmly on the wound"** reminder.
   - **CPR Coach (Passenger-Only):** When not breathing normally, keeps **Call 108** pinned on top and provides a **110 BPM Web Audio beat**, animated hands, short Tamil/English voice cues, Adult vs. Child guidance (directing child cases to the 108 operator), and a Stop button without delaying the driver.
   - **Live Leaflet + OpenStreetMap Map & Simulate Drive:** Shows vehicle movement and live ETA, plus a clearly labelled **Simulate drive (Demo)** button.
   - **Family Share Link:** Expiring read-only tracking link (`/track/:token`, 2-hour TTL).
   - **Nearby OpenStreetMap Finder:** Queries Overpass API (cached in SQLite), always labelled **"Capability not verified"** and never matched as trauma-capable.
   - **Offline & Bilingual:** Works offline via Service Worker + `localStorage` + straight-line fallback + **SMS** button, in **English** and **Tamil (தமிழ்)** with Web Speech voice readout when supported.

2. **Hospital Screen (`/hospital`):**
   - Protected by a **Hospital PIN** (default demo PIN `1080`, configurable via `HOSPITAL_PIN`).
   - Live capability toggles for **CT, Neurosurgery, Surgery, and Blood** (`Available` / `Not now`) stored in SQLite; disabling a needed capability immediately updates matching and reroutes active waiting incidents.
   - Incoming alerts play a **Web Audio chime** with an **Acknowledge** button.
   - **"Can't take"** requires choosing a reason and **automatically reroutes** the driver to the next matching hospital.
   - **30-second timeout:** If there is no reply in 30 seconds, the driver is advised to phone the hospital and keep going.

3. **Operations Dashboard (`/dashboard`):**
   - Tracks average & median response time, refusals by reason, total reroutes, and the incident timeline (demo records clearly labelled `DEMO DATA`).

---

## Free Online Hosting Steps (Render.com)

This repository includes a ready-to-deploy [`render.yaml`](./render.yaml) blueprint and binds to `0.0.0.0` using `process.env.PORT`.

1. Push this repository to a GitHub account (public or private).
2. Create a free account at [Render](https://render.com) and click **New + → Blueprint** (or **Web Service**).
3. Connect your GitHub repository. Render will automatically read `render.yaml` (or set **Build Command:** `npm install && npm run build` and **Start Command:** `node server/index.js`).
4. Set environment variables if desired:
   - `HOSPITAL_PIN` (change from demo `1080`)
   - `MAX_EXTRA_MINUTES` (default `20`)
   - `NODE_VERSION` = `24` (if not using default Node 22.5+ runtime; on Render, set environment variable `NODE_VERSION=24.14.0`).
5. Click **Create Web Service**. Once deployed, Render gives you an `https://...onrender.com` URL where PWA installation, GPS, Socket.IO, `/hospital`, and `/dashboard` all work over HTTPS.

*(Note: On Render's free tier, local disk resets when the instance spins down or redeploys, so the SQLite database re-seeds cleanly from `data/hospitals.json` on restart.)*

---

## Credits & Libraries Used

- **React** (`react`, `react-dom`) — UI components
- **Vite** (`vite`, `@vitejs/plugin-react`) — Frontend build tool
- **Express** (`express`) — HTTP server and REST API
- **Socket.IO** (`socket.io`, `socket.io-client`) — Real-time bidirectional vehicle, alert, and capability updates
- **Leaflet** (`leaflet`) + **OpenStreetMap** tiles — Interactive live tracking map (`© OpenStreetMap contributors`)
- **Node.js built-in `node:sqlite` & `node:test`** — Embedded SQLite storage and test runner
- **OSRM (`router.project-osrm.org`)** — Road travel time estimation
- **OpenStreetMap Overpass API (`overpass-api.de`)** — Nearby unverified hospital discovery
- **Browser Web Audio API & Web Speech API** — Original synthesized 110 BPM CPR beat, hospital desk chime, and optional bilingual voice cues

---

## Limitations & Safety Disclaimers

- **Sample Data & Unverified Overpass Hospitals:** Curated hospitals in `data/hospitals.json` use sample coordinates and placeholder phone numbers (`044-0000-100x`). Real deployment requires verified local hospital data and phone numbers.
- **20-Minute Threshold:** `MAX_EXTRA_MINUTES` defaults to `20` and requires local emergency physician review.
- **No Names, No Diagnosis, No Bed Counts:** FirstRide collects no victim or driver names, makes no medical diagnosis, and displays no fake bed availability.
- **Public API Limits:** OSRM and Overpass are public community servers; if unreachable or rate-limited, FirstRide falls back to straight-line estimates and cached Overpass data.
- **Free Hosting Persistence:** Ephemeral free-tier disks reset between container restarts unless paired with a persistent volume.
