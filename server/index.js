import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_EXTRA_MINUTES, matchHospital } from '../src/shared/matching.js';
import { enrichHospitalsWithTravelTimes } from './osrm.js';
import { createAlertStore, DEFAULT_ALERT_TIMEOUT_MS } from './alerts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT_DIR, 'data', 'hospitals.json');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

export function loadHospitalData() {
  const raw = fs.readFileSync(DATA_PATH, 'utf8');
  return JSON.parse(raw);
}

export function createApp({
  timeoutMs = DEFAULT_ALERT_TIMEOUT_MS,
  maxExtraMinutes = Number(process.env.MAX_EXTRA_MINUTES || DEFAULT_MAX_EXTRA_MINUTES),
  fetchImpl = fetch
} = {}) {
  const app = express();
  app.use(express.json());

  const sseClients = new Set();
  function broadcast(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      res.write(frame);
    }
  }

  const alertStore = createAlertStore({
    timeoutMs,
    onChange: (event, payload) => broadcast(event, payload)
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      maxExtraMinutes,
      alertTimeoutSeconds: Math.round(timeoutMs / 1000)
    });
  });

  app.get('/api/hospitals', (_req, res) => {
    res.json(loadHospitalData());
  });

  app.post('/api/match', async (req, res) => {
    try {
      const { origin, answers, excludedIds = [] } = req.body || {};
      if (!origin || typeof origin.lat !== 'number' || typeof origin.lng !== 'number') {
        return res.status(400).json({ error: 'Valid origin { lat, lng } is required.' });
      }
      const data = loadHospitalData();
      const { hospitals: timedHospitals, routingSource } = await enrichHospitalsWithTravelTimes(
        origin,
        data.hospitals,
        fetchImpl
      );
      const result = matchHospital({
        answers,
        hospitals: timedHospitals,
        origin,
        excludedIds,
        maxExtraMinutes
      });
      res.json({
        ...result,
        routingSource,
        isSampleData: data.isSampleData,
        lastChecked: data.lastChecked
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Matching error' });
    }
  });

  app.get('/api/alerts', (_req, res) => {
    res.json({ alerts: alertStore.listAlerts() });
  });

  app.post('/api/alerts', (req, res) => {
    const body = req.body || {};
    if (!body.hospitalId || !body.hospitalName) {
      return res.status(400).json({ error: 'hospitalId and hospitalName are required.' });
    }
    const alert = alertStore.createAlert({
      hospitalId: body.hospitalId,
      hospitalName: body.hospitalName,
      hospitalNameTa: body.hospitalNameTa,
      conditions: body.conditions,
      locationLabel: body.locationLabel,
      locationCoords: body.locationCoords,
      travelMinutes: body.travelMinutes,
      timeSource: body.timeSource
    });
    res.status(201).json(alert);
  });

  app.get('/api/alerts/:id', (req, res) => {
    const alert = alertStore.getAlert(req.params.id);
    if (!alert) return res.status(404).json({ error: 'Alert not found' });
    res.json(alert);
  });

  app.post('/api/alerts/:id/respond', (req, res) => {
    const { status } = req.body || {};
    if (status !== 'ready' && status !== 'cant_take') {
      return res.status(400).json({ error: 'status must be "ready" or "cant_take"' });
    }
    const updated = alertStore.respondToAlert(req.params.id, status);
    if (!updated) return res.status(404).json({ error: 'Alert not found' });
    res.json(updated);
  });

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: init\ndata: ${JSON.stringify({ alerts: alertStore.listAlerts() })}\n\n`);
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);
    if (typeof keepAlive.unref === 'function') keepAlive.unref();

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // Serve built React app + SPA fallback for /hospital and /
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return { app, alertStore };
}

// Start server when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT || 3000);
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`FirstRide running at http://localhost:${PORT}`);
    console.log(`Driver screen:   http://localhost:${PORT}/`);
    console.log(`Hospital screen: http://localhost:${PORT}/hospital`);
  });
}
