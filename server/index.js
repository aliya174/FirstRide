import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server as SocketIOServer } from 'socket.io';
import { DEFAULT_MAX_EXTRA_MINUTES, matchHospital } from '../src/shared/matching.js';
import { enrichHospitalsWithTravelTimes } from './osrm.js';
import {
  DEFAULT_ALERT_TIMEOUT_MS,
  DEFAULT_INCIDENT_TTL_MS,
  createDatabase
} from './db.js';
import { findNearbyOsmHospitals } from './overpass.js';
import {
  REFUSAL_REASONS,
  sanitizeLocationLabel,
  validateAnswers,
  validateCapabilityToggle,
  validateOrigin,
  validateResponsePayload
} from './validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

export function createApp({
  dbPath,
  timeoutMs = DEFAULT_ALERT_TIMEOUT_MS,
  linkTtlMs = DEFAULT_INCIDENT_TTL_MS,
  maxExtraMinutes = Number(process.env.MAX_EXTRA_MINUTES || DEFAULT_MAX_EXTRA_MINUTES),
  hospitalPin,
  fetchImpl = fetch
} = {}) {
  const app = express();
  app.use(express.json());

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' }
  });

  const db = createDatabase({
    dbPath,
    hospitalPin
  });

  const timers = new Map();

  function clearAlertTimer(id) {
    const t = timers.get(id);
    if (t) {
      clearTimeout(t);
      timers.delete(id);
    }
  }

  function scheduleAlertTimeout(incident) {
    clearAlertTimer(incident.id);
    const delay = Math.max(10, incident.expiresAt - Date.now());
    const t = setTimeout(() => {
      timers.delete(incident.id);
      const updated = db.markIncidentTimeout(incident.id);
      if (updated && updated.status === 'timeout') {
        io.emit('incident:updated', updated);
      }
    }, delay);
    if (typeof t.unref === 'function') t.unref();
    timers.set(incident.id, t);
  }

  async function computeMatch({ origin, answers, excludedIds = [] }) {
    const meta = db.getHospitalMeta();
    const { hospitals: timedHospitals, routingSource } = await enrichHospitalsWithTravelTimes(
      origin,
      meta.hospitals,
      fetchImpl
    );
    const result = matchHospital({
      answers,
      hospitals: timedHospitals,
      origin,
      excludedIds,
      maxExtraMinutes
    });
    return {
      ...result,
      routingSource,
      isSampleData: meta.isSampleData,
      lastChecked: meta.lastChecked
    };
  }

  async function performReroute(incidentId, { reasonId, reasonNote = '' }) {
    const existing = db.getIncident(incidentId);
    if (!existing) return null;
    const nextExcluded = Array.from(new Set([...existing.excludedIds, existing.hospitalId]));
    const origin = existing.currentCoords || existing.originCoords;

    const match = await computeMatch({
      origin,
      answers: existing.answers,
      excludedIds: nextExcluded
    });

    clearAlertTimer(incidentId);
    const res = db.recordRefusalAndReroute(incidentId, {
      reasonId,
      reasonNote,
      nextHospital: match.hospital,
      alertTimeoutMs: timeoutMs
    });

    if (res?.rerouted) {
      scheduleAlertTimeout(res.incident);
      io.emit('incident:rerouted', {
        incident: res.incident,
        match
      });
      io.emit('incident:updated', res.incident);
    } else if (res?.incident) {
      io.emit('incident:updated', res.incident);
    }

    return { ...res, match };
  }

  function requirePin(req, res, hospitalId = null) {
    const pin = req.get('x-hospital-pin') || req.body?.pin;
    if (!db.verifyPin(pin, hospitalId)) {
      res.status(401).json({ error: 'Invalid or missing hospital PIN.' });
      return false;
    }
    return true;
  }

  // Health & Config
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      maxExtraMinutes,
      alertTimeoutSeconds: Math.round(timeoutMs / 1000),
      refusalReasons: REFUSAL_REASONS
    });
  });

  // Hospitals & Capability Toggles
  app.get('/api/hospitals', (_req, res) => {
    res.json(db.getHospitalMeta());
  });

  app.post('/api/hospital/auth', (req, res) => {
    const { pin, hospitalId } = req.body || {};
    if (!db.verifyPin(pin, hospitalId || null)) {
      return res.status(401).json({ ok: false, error: 'Incorrect PIN.' });
    }
    res.json({ ok: true });
  });

  app.post('/api/hospitals/:id/toggle', async (req, res) => {
    if (!requirePin(req, res, req.params.id)) return;
    const check = validateCapabilityToggle(req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const updatedHospital = db.toggleHospitalCapability(
      req.params.id,
      check.value.capability,
      check.value.available
    );
    if (!updatedHospital) return res.status(404).json({ error: 'Hospital not found.' });

    const meta = db.getHospitalMeta();
    io.emit('hospitals:updated', meta);

    // Automatically re-evaluate active waiting incidents assigned to this hospital
    // if a required capability was turned off.
    if (!check.value.available) {
      const active = db
        .listIncidents(50)
        .filter((inc) => inc.hospitalId === updatedHospital.id && inc.status === 'waiting');
      for (const inc of active) {
        const currentMatch = await computeMatch({
          origin: inc.currentCoords || inc.originCoords,
          answers: inc.answers,
          excludedIds: inc.excludedIds
        });
        if (!currentMatch.hospital || currentMatch.hospital.id !== updatedHospital.id) {
          await performReroute(inc.id, {
            reasonId: 'equipment_down',
            reasonNote: `${check.value.capability} marked unavailable`
          });
        }
      }
    }

    res.json({ hospital: updatedHospital, hospitals: meta.hospitals });
  });

  // Matching endpoint
  app.post('/api/match', async (req, res) => {
    const { origin, answers, excludedIds = [] } = req.body || {};
    const originCheck = validateOrigin(origin);
    if (!originCheck.ok) return res.status(400).json({ error: originCheck.error });

    const answersCheck = validateAnswers(answers || {});
    if (!answersCheck.ok) return res.status(400).json({ error: answersCheck.error });

    const cleanExcluded = Array.isArray(excludedIds)
      ? excludedIds.filter((x) => typeof x === 'string').slice(0, 30)
      : [];

    try {
      const result = await computeMatch({
        origin: originCheck.value,
        answers: answersCheck.value,
        excludedIds: cleanExcluded
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Matching error' });
    }
  });

  // OpenStreetMap Overpass nearby hospital finder (strictly unverified)
  app.get('/api/overpass', async (req, res) => {
    const originCheck = validateOrigin({ lat: req.query.lat, lng: req.query.lng });
    if (!originCheck.ok) return res.status(400).json({ error: originCheck.error });

    const result = await findNearbyOsmHospitals(originCheck.value, {
      db,
      fetchImpl
    });
    res.json(result);
  });

  // Alerts / Incidents
  app.get('/api/alerts', (_req, res) => {
    res.json({ alerts: db.listIncidents(30) });
  });

  app.post('/api/alerts', (req, res) => {
    const body = req.body || {};
    if (!body.hospitalId || typeof body.hospitalId !== 'string' || !body.hospitalName) {
      return res.status(400).json({ error: 'hospitalId and hospitalName are required.' });
    }
    const originCheck = validateOrigin(body.locationCoords || { lat: 13.0068, lng: 80.2036 });
    if (!originCheck.ok) return res.status(400).json({ error: originCheck.error });

    const answersCheck = validateAnswers(body.answers || {});
    if (!answersCheck.ok) return res.status(400).json({ error: answersCheck.error });

    const incident = db.createIncident({
      hospitalId: body.hospitalId,
      hospitalName: String(body.hospitalName).slice(0, 140),
      hospitalNameTa: String(body.hospitalNameTa || body.hospitalName).slice(0, 140),
      conditions: body.conditions || {},
      answers: answersCheck.value,
      excludedIds: Array.isArray(body.excludedIds) ? body.excludedIds : [],
      locationLabel: sanitizeLocationLabel(body.locationLabel),
      originCoords: originCheck.value,
      travelMinutes: body.travelMinutes,
      timeSource: body.timeSource || 'straight-line',
      alertTimeoutMs: timeoutMs,
      linkTtlMs,
      isDemo: Boolean(body.isDemo)
    });

    scheduleAlertTimeout(incident);
    io.emit('incident:created', incident);
    res.status(201).json(incident);
  });

  app.get('/api/alerts/:id', (req, res) => {
    const inc = db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'Incident link has expired.' });
    }
    res.json(inc);
  });

  app.post('/api/alerts/:id/acknowledge', (req, res) => {
    if (!requirePin(req, res)) return;
    const inc = db.acknowledgeIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    io.emit('incident:updated', inc);
    res.json(inc);
  });

  app.post('/api/alerts/:id/respond', async (req, res) => {
    const inc = db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (!requirePin(req, res, inc.hospitalId)) return;

    const check = validateResponsePayload(req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    if (check.value.status === 'ready') {
      clearAlertTimer(inc.id);
      const updated = db.markIncidentReady(inc.id);
      io.emit('incident:updated', updated);
      return res.json(updated);
    }

    // "Can't take" -> record refusal reason and automatically reroute
    const rerouteOutcome = await performReroute(inc.id, {
      reasonId: check.value.reasonId,
      reasonNote: check.value.reasonNote
    });
    res.json(rerouteOutcome);
  });

  // Live driver location update (REST + Socket.IO)
  app.post('/api/incidents/:id/location', async (req, res) => {
    const originCheck = validateOrigin(req.body);
    if (!originCheck.ok) return res.status(400).json({ error: originCheck.error });

    const inc = db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'Incident link has expired.' });
    }

    const hospital = db.getHospital(inc.hospitalId);
    let travelMinutes = inc.travelMinutes;
    let timeSource = inc.timeSource;

    if (hospital) {
      const timed = await enrichHospitalsWithTravelTimes(originCheck.value, [hospital], fetchImpl);
      if (timed.hospitals[0]) {
        travelMinutes = timed.hospitals[0].travelMinutes;
        timeSource = timed.hospitals[0].timeSource;
      }
    }

    const updated = db.updateIncidentLocation(inc.id, {
      lat: originCheck.value.lat,
      lng: originCheck.value.lng,
      travelMinutes,
      timeSource
    });

    if (updated?.incident) {
      io.emit('incident:updated', updated.incident);
      return res.json(updated.incident);
    }
    res.status(500).json({ error: 'Could not update location.' });
  });

  // Family read-only tracking link (expiring)
  app.get('/api/track/:token', (req, res) => {
    const inc = db.getIncidentByFamilyToken(req.params.token);
    if (!inc) return res.status(404).json({ error: 'Tracking link not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'This family tracking link has expired.' });
    }
    const hospital = db.getHospital(inc.hospitalId);
    res.json({
      id: inc.id,
      status: inc.status,
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      hospitalNameTa: inc.hospitalNameTa,
      hospitalCoords: hospital ? { lat: hospital.lat, lng: hospital.lng } : null,
      locationLabel: inc.locationLabel,
      currentCoords: inc.currentCoords,
      travelMinutes: inc.travelMinutes,
      timeSource: inc.timeSource,
      rerouteCount: inc.rerouteCount,
      createdAt: inc.createdAt,
      linkExpiresAt: inc.linkExpiresAt
    });
  });

  // Dashboard analytics
  app.get('/api/dashboard', (_req, res) => {
    res.json(db.getDashboardMetrics());
  });

  app.post('/api/dashboard/seed-demo', (_req, res) => {
    const metrics = db.seedDemoDashboardIncidents();
    io.emit('incident:updated', { refreshDashboard: true });
    res.json(metrics);
  });

  // Socket.IO realtime handlers
  io.on('connection', (socket) => {
    socket.on('driver:location', async (payload) => {
      if (!payload || typeof payload.incidentId !== 'string') return;
      const originCheck = validateOrigin(payload);
      if (!originCheck.ok) return;

      const inc = db.getIncident(payload.incidentId);
      if (!inc || Date.now() > inc.linkExpiresAt) return;

      const hospital = db.getHospital(inc.hospitalId);
      let travelMinutes = inc.travelMinutes;
      let timeSource = inc.timeSource;
      if (hospital) {
        const timed = await enrichHospitalsWithTravelTimes(originCheck.value, [hospital], fetchImpl);
        if (timed.hospitals[0]) {
          travelMinutes = timed.hospitals[0].travelMinutes;
          timeSource = timed.hospitals[0].timeSource;
        }
      }

      const updated = db.updateIncidentLocation(inc.id, {
        lat: originCheck.value.lat,
        lng: originCheck.value.lng,
        travelMinutes,
        timeSource
      });
      if (updated?.incident) {
        io.emit('incident:updated', updated.incident);
      }
    });
  });

  // Serve built React app + SPA fallback for /, /hospital, /dashboard, /track/*
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  async function close() {
    for (const id of timers.keys()) {
      clearAlertTimer(id);
    }
    io.disconnectSockets?.(true);
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => {
      if (!httpServer.listening) return resolve();
      io.close(() => resolve());
    });
    db.close();
  }

  return { app, httpServer, io, db, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  const { httpServer } = createApp();
  httpServer.listen(PORT, HOST, () => {
    console.log(`FirstRide running at http://localhost:${PORT}`);
    console.log(`Driver screen:    http://localhost:${PORT}/`);
    console.log(`Hospital screen:  http://localhost:${PORT}/hospital`);
    console.log(`Dashboard screen: http://localhost:${PORT}/dashboard`);
  });
}
