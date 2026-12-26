# FirstRide

FirstRide helps someone driving a road-crash victim choose which hospital to go to first.

> **Important:** This app currently uses **SAMPLE hospital data** (last checked: `2026-12-20`) for demonstration and testing. Always call **108** in a real emergency and follow the operator.

---

## How to Run (One Command)

Make sure **Node.js** (version 20 or newer) is installed, then run:

```bash
npm start
```

Open in your browser:
- **Driver Screen (mobile-friendly):** http://localhost:3000/
- **Hospital Screen:** http://localhost:3000/hospital

To run the automated tests:

```bash
npm test
```

---

## What It Does

### 1. Driver Screen (`/`)
- **Call 108 first** with calm safety guidance: follow the operator, wait if an ambulance is coming, and do not move an injured person unless they are in immediate danger.
- **Three picture questions** (one per screen, huge high-contrast buttons):
  1. Is the person breathing normally?
  2. Is the person awake?
  3. Is there heavy bleeding?
  - *"Not sure"* always counts as the serious answer.
  - If heavy bleeding is reported, the screen tells you to **press firmly on the wound**.
- **Hospital matching rules**:
  - **Not breathing normally:** Get CPR help from 108 immediately and go to the nearest emergency hospital.
  - **Not awake:** Matches a hospital with **CT** and **neurosurgery**.
  - **Heavy bleeding:** Matches a hospital with **surgery** and **blood**.
  - **Both not awake and heavy bleeding:** Matches a hospital with **all four**.
  - **20-minute detour rule (configurable, needs doctor review):** If the capable hospital is more than 20 minutes farther than the nearest emergency hospital, FirstRide chooses the nearest emergency hospital and explains why.
  - **No serious signs:** Chooses the nearest emergency hospital.
- **Navigate, Call & SMS:** Shows the chosen hospital, travel time, plain-language reason, **Navigate**, **Call Hospital**, and an **SMS** button.
- **Offline support:** Saves the hospital list on your device and works offline with straight-line time estimates and an SMS button.
- **Languages & Voice:** Switch between **English** and **Tamil (தமிழ்)** anytime, with spoken read-aloud when supported by the device.

### 2. Hospital Screen (`/hospital`)
- Shows incoming crash alerts with **observed signs**, **driver location**, and **time** (with a 30-second timer).
- Two clear actions:
  - **Ready** — confirms to the driver that the hospital is ready.
  - **Can't take** — immediately reroutes the driver to the next best hospital.
- If there is **no reply within 30 seconds**, the driver is told to phone the hospital directly and keep going.

---

## Configuration

- `PORT` (default `3000`): Server port.
- `MAX_EXTRA_MINUTES` (default `20`): Maximum extra minutes over the nearest emergency hospital before choosing the nearest hospital. **Must be reviewed by local emergency doctors before real-world use.**

---

## Credits

- **OSRM (Open Source Routing Machine)** — Public driving-time estimates (`router.project-osrm.org`), with automatic straight-line fallback when offline or unavailable.
- **React & Vite** — Installable web app (PWA) user interface.
- **Node.js & Express** — Lightweight server and live Server-Sent Events (SSE) alert updates.

---

## Limitations & Safety Notes

1. **Sample Data Only:** `data/hospitals.json` contains sample locations and placeholder phone numbers (`044-0000-100x`), last checked `2026-12-20`. Real deployment requires verified local hospital capabilities and phone numbers.
2. **20-Minute Threshold Needs Doctor Review:** The 20-minute cap (`MAX_EXTRA_MINUTES`) is a starting default and must be approved by local trauma/emergency physicians.
3. **Travel Time Estimates:** When OSRM is unreachable or offline, FirstRide falls back to straight-line distance estimates (clearly labelled in the app). Traffic, road closures, and weather are not guaranteed.
4. **No Privacy-Sensitive Data & No Bed Counts:** FirstRide never asks for or stores victim/driver names, never gives a medical diagnosis, and never displays fake bed availability.
5. **In-Memory Alerts:** Hospital alert state is stored in server memory for simplicity; restarting the server clears active demo alerts.
