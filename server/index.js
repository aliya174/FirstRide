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
  connectionString = process.env.DATABASE_URL,
  pool = null,
  timeoutMs = DEFAULT_ALERT_TIMEOUT_MS,
  linkTtlMs = DEFAULT_INCIDENT_TTL_MS,
  maxExtraMinutes = Number(process.env.MAX_EXTRA_MINUTES || DEFAULT_MAX_EXTRA_MINUTES),
  hospitalPin,
  syncIntervalMs = 900,
  serveStatic = !process.env.VERCEL,
  fetchImpl = fetch
} = {}) {
  const app = express();
  app.use(express.json());

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
    transports: ['websocket', 'polling']
  });

  let db = null;
  const dbReady = createDatabase({
    connectionString,
    pool,
    hospitalPin
  }).then((created) => {
    db = created;
    return created;
  });

  // Ensure DB schema and seed data are ready before handling any request
  app.use(async (_req, res, next) => {
    try {
      await dbReady;
      next();
    } catch (err) {
      res.status(500).json({ error: err.message || 'Database initialization error' });
    }
  });

  io.use(async (_socket, next) => {
    try {
      await dbReady;
      next();
    } catch (err) {
      next(err);
    }
  });

  // Cross-instance change relay: whenever any Socket.IO client is pinned to this instance,
  // sync Postgres changes (from other Vercel instances) and atomic 30s timeouts.
  let lastIncidentSyncTs = Date.now();
  let lastHospitalSyncTs = Date.now();
  const localBroadcastKeys = new Set();

  function markLocalBroadcast(key) {
    localBroadcastKeys.add(key);
    if (localBroadcastKeys.size > 200) {
      const first = localBroadcastKeys.values().next().value;
      localBroadcastKeys.delete(first);
    }
  }

  function emitLocal(event, payload, dedupeKey = null) {
    if (dedupeKey) markLocalBroadcast(dedupeKey);
    io.emit(event, payload);
  }

  const syncTimer = setInterval(async () => {
    if (!db || io.engine.clientsCount === 0) return;
    try {
      const { expired, incidents, hospitals } = await db.listUpdatedSince(
        lastIncidentSyncTs,
        lastHospitalSyncTs
      );

      for (const inc of expired) {
        emitLocal('incident:updated', inc, `inc:${inc.id}:${inc.updatedAt}`);
      }

      for (const inc of incidents) {
        if (inc.updatedAt > lastIncidentSyncTs) lastIncidentSyncTs = inc.updatedAt;
        const key = `inc:${inc.id}:${inc.updatedAt}`;
        if (localBroadcastKeys.has(key)) continue;
        if (inc.createdAt === inc.updatedAt) {
          io.emit('incident:created', inc);
        } else {
          io.emit('incident:updated', inc);
        }
      }

      if (hospitals.length > 0) {
        let shouldEmitHosp = false;
        for (const h of hospitals) {
          if (h.updatedAt > lastHospitalSyncTs) lastHospitalSyncTs = h.updatedAt;
          const key = `hosp:${h.id}:${h.updatedAt}`;
          if (!localBroadcastKeys.has(key)) shouldEmitHosp = true;
        }
        if (shouldEmitHosp) {
          io.emit('hospitals:updated', await db.getHospitalMeta());
        }
      }
    } catch {
      // ignore transient poll hiccup; next tick retries
    }
  }, syncIntervalMs);
  if (typeof syncTimer.unref === 'function') syncTimer.unref();

  async function computeMatch({ origin, answers, excludedIds = [] }) {
    const meta = await db.getHospitalMeta();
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
    const existing = await db.getIncident(incidentId);
    if (!existing) return null;
    const nextExcluded = Array.from(new Set([...existing.excludedIds, existing.hospitalId]));
    const origin = existing.currentCoords || existing.originCoords;

    const match = await computeMatch({
      origin,
      answers: existing.answers,
      excludedIds: nextExcluded
    });

    const res = await db.recordRefusalAndReroute(incidentId, {
      reasonId,
      reasonNote,
      nextHospital: match.hospital,
      alertTimeoutMs: timeoutMs
    });

    if (res?.rerouted) {
      lastIncidentSyncTs = Math.max(lastIncidentSyncTs, res.incident.updatedAt);
      emitLocal(
        'incident:rerouted',
        { incident: res.incident, match },
        `inc:${res.incident.id}:${res.incident.updatedAt}`
      );
      emitLocal('incident:updated', res.incident);
    } else if (res?.incident) {
      lastIncidentSyncTs = Math.max(lastIncidentSyncTs, res.incident.updatedAt);
      emitLocal('incident:updated', res.incident, `inc:${res.incident.id}:${res.incident.updatedAt}`);
    }

    return { ...res, match };
  }

  async function requirePin(req, res, hospitalId = null) {
    const pin = req.get('x-hospital-pin') || req.body?.pin;
    const ok = await db.verifyPin(pin, hospitalId);
    if (!ok) {
      res.status(401).json({ error: 'Invalid or missing hospital PIN.' });
      return false;
    }
    return true;
  }

  // Health & Config
  app.get('/api/health', async (_req, res) => {
    await dbReady;
    res.json({ ok: true, mode: db.isInMemoryFallback ? 'local-pg-mem' : 'postgres' });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      maxExtraMinutes,
      alertTimeoutSeconds: Math.round(timeoutMs / 1000),
      refusalReasons: REFUSAL_REASONS
    });
  });

  // Hospitals & Capability Toggles
  app.get('/api/hospitals', async (_req, res) => {
    res.json(await db.getHospitalMeta());
  });

  app.post('/api/hospital/auth', async (req, res) => {
    const { pin, hospitalId } = req.body || {};
    const ok = await db.verifyPin(pin, hospitalId || null);
    if (!ok) {
      return res.status(401).json({ ok: false, error: 'Incorrect PIN.' });
    }
    res.json({ ok: true });
  });

  app.post('/api/hospitals/:id/toggle', async (req, res) => {
    if (!(await requirePin(req, res, req.params.id))) return;
    const check = validateCapabilityToggle(req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const updatedHospital = await db.toggleHospitalCapability(
      req.params.id,
      check.value.capability,
      check.value.available
    );
    if (!updatedHospital) return res.status(404).json({ error: 'Hospital not found.' });

    const meta = await db.getHospitalMeta();
    lastHospitalSyncTs = Math.max(lastHospitalSyncTs, updatedHospital.updatedAt);
    emitLocal('hospitals:updated', meta, `hosp:${updatedHospital.id}:${updatedHospital.updatedAt}`);

    // Re-evaluate active waiting incidents assigned to this hospital if capability disabled
    if (!check.value.available) {
      const allActive = await db.listIncidents(50);
      const active = allActive.filter(
        (inc) => inc.hospitalId === updatedHospital.id && inc.status === 'waiting'
      );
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
  app.get('/api/alerts', async (_req, res) => {
    res.json({ alerts: await db.listIncidents(30) });
  });

  app.post('/api/alerts', async (req, res) => {
    const body = req.body || {};
    if (!body.hospitalId || typeof body.hospitalId !== 'string' || !body.hospitalName) {
      return res.status(400).json({ error: 'hospitalId and hospitalName are required.' });
    }
    const originCheck = validateOrigin(body.locationCoords || { lat: 13.0068, lng: 80.2036 });
    if (!originCheck.ok) return res.status(400).json({ error: originCheck.error });

    const answersCheck = validateAnswers(body.answers || {});
    if (!answersCheck.ok) return res.status(400).json({ error: answersCheck.error });

    const incident = await db.createIncident({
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

    lastIncidentSyncTs = Math.max(lastIncidentSyncTs, incident.updatedAt);
    emitLocal('incident:created', incident, `inc:${incident.id}:${incident.updatedAt}`);
    res.status(201).json(incident);
  });

  app.get('/api/alerts/:id', async (req, res) => {
    const inc = await db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'Incident link has expired.' });
    }
    res.json(inc);
  });

  app.post('/api/alerts/:id/acknowledge', async (req, res) => {
    if (!(await requirePin(req, res))) return;
    const inc = await db.acknowledgeIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    lastIncidentSyncTs = Math.max(lastIncidentSyncTs, inc.updatedAt);
    emitLocal('incident:updated', inc, `inc:${inc.id}:${inc.updatedAt}`);
    res.json(inc);
  });

  app.post('/api/alerts/:id/respond', async (req, res) => {
    const inc = await db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (!(await requirePin(req, res, inc.hospitalId))) return;

    const check = validateResponsePayload(req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    if (check.value.status === 'ready') {
      const updated = await db.markIncidentReady(inc.id);
      lastIncidentSyncTs = Math.max(lastIncidentSyncTs, updated.updatedAt);
      emitLocal('incident:updated', updated, `inc:${updated.id}:${updated.updatedAt}`);
      return res.json(updated);
    }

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

    const inc = await db.getIncident(req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'Incident link has expired.' });
    }

    const hospital = await db.getHospital(inc.hospitalId);
    let travelMinutes = inc.travelMinutes;
    let timeSource = inc.timeSource;

    if (hospital) {
      const timed = await enrichHospitalsWithTravelTimes(originCheck.value, [hospital], fetchImpl);
      if (timed.hospitals[0]) {
        travelMinutes = timed.hospitals[0].travelMinutes;
        timeSource = timed.hospitals[0].timeSource;
      }
    }

    const updated = await db.updateIncidentLocation(inc.id, {
      lat: originCheck.value.lat,
      lng: originCheck.value.lng,
      travelMinutes,
      timeSource
    });

    if (updated?.incident) {
      lastIncidentSyncTs = Math.max(lastIncidentSyncTs, updated.incident.updatedAt);
      emitLocal(
        'incident:updated',
        updated.incident,
        `inc:${updated.incident.id}:${updated.incident.updatedAt}`
      );
      return res.json(updated.incident);
    }
    res.status(500).json({ error: 'Could not update location.' });
  });

  // Family read-only tracking link (expiring)
  app.get('/api/track/:token', async (req, res) => {
    const inc = await db.getIncidentByFamilyToken(req.params.token);
    if (!inc) return res.status(404).json({ error: 'Tracking link not found.' });
    if (Date.now() > inc.linkExpiresAt) {
      return res.status(410).json({ expired: true, error: 'This family tracking link has expired.' });
    }
    const hospital = await db.getHospital(inc.hospitalId);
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
  app.get('/api/dashboard', async (_req, res) => {
    res.json(await db.getDashboardMetrics());
  });

  app.post('/api/dashboard/seed-demo', async (_req, res) => {
    const metrics = await db.seedDemoDashboardIncidents();
    emitLocal('incident:updated', { refreshDashboard: true });
    res.json(metrics);
  });

  // Socket.IO realtime handlers
  io.on('connection', (socket) => {
    socket.on('driver:location', async (payload) => {
      if (!payload || typeof payload.incidentId !== 'string') return;
      const originCheck = validateOrigin(payload);
      if (!originCheck.ok) return;

      const inc = await db.getIncident(payload.incidentId);
      if (!inc || Date.now() > inc.linkExpiresAt) return;

      const hospital = await db.getHospital(inc.hospitalId);
      let travelMinutes = inc.travelMinutes;
      let timeSource = inc.timeSource;
      if (hospital) {
        const timed = await enrichHospitalsWithTravelTimes(originCheck.value, [hospital], fetchImpl);
        if (timed.hospitals[0]) {
          travelMinutes = timed.hospitals[0].travelMinutes;
          timeSource = timed.hospitals[0].timeSource;
        }
      }

      const updated = await db.updateIncidentLocation(inc.id, {
        lat: originCheck.value.lat,
        lng: originCheck.value.lng,
        travelMinutes,
        timeSource
      });
      if (updated?.incident) {
        lastIncidentSyncTs = Math.max(lastIncidentSyncTs, updated.incident.updatedAt);
        emitLocal(
          'incident:updated',
          updated.incident,
          `inc:${updated.incident.id}:${updated.incident.updatedAt}`
        );
      }
    });
  });

  // Serve built React app locally (on Vercel, CDN serves dist/ directly via vercel.json)
  if (serveStatic && fs.existsSync(DIST_DIR)) {
    app.get('/', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'welcome.html'));
    });
    app.use(express.static(DIST_DIR));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'app.html'));
    });
  }

  async function close() {
    clearInterval(syncTimer);
    io.disconnectSockets?.(true);
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => {
      if (!httpServer.listening) return resolve();
      io.close(() => resolve());
    });
    if (db) await db.close();
  }

  return { app, httpServer, io, getDb: () => db, dbReady, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  const { httpServer, dbReady } = createApp();
  await dbReady;
  httpServer.listen(PORT, HOST, () => {
    console.log(`FirstRide running at http://localhost:${PORT}`);
    console.log(`Driver screen:    http://localhost:${PORT}/`);
    console.log(`Hospital screen:  http://localhost:${PORT}/hospital`);
    console.log(`Dashboard screen: http://localhost:${PORT}/dashboard`);
  });
}
