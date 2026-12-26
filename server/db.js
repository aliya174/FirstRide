import { Pool } from 'pg';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_PATH = path.resolve(__dirname, '..', 'data', 'hospitals.json');

export const DEFAULT_HOSPITAL_PIN = process.env.HOSPITAL_PIN || '1080';
export const DEFAULT_INCIDENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DEFAULT_ALERT_TIMEOUT_MS = 30_000;

/**
 * Creates a Postgres-backed database store (Neon / Supabase / any DATABASE_URL).
 * For local tests or local dev when DATABASE_URL is omitted, callers can pass
 * a pg-mem Pool or let createDatabase load pg-mem dynamically.
 */
export async function createDatabase({
  connectionString = process.env.DATABASE_URL,
  pool = null,
  seedJsonPath = DEFAULT_DATA_PATH,
  hospitalPin = DEFAULT_HOSPITAL_PIN
} = {}) {
  let activePool = pool;
  let ownsPool = false;
  let isInMemoryFallback = false;

  if (!activePool) {
    if (connectionString) {
      activePool = new Pool({
        connectionString,
        max: 5,
        ssl:
          connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
            ? false
            : { rejectUnauthorized: false }
      });
      ownsPool = true;
    } else {
      if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
        throw new Error(
          'DATABASE_URL environment variable is required in production/Vercel. Add a free Neon/Supabase Postgres URL in Vercel Environment Variables.'
        );
      }
      const { newDb } = await import('pg-mem');
      const mem = newDb();
      const adapter = mem.adapters.createPg();
      activePool = new adapter.Pool();
      ownsPool = true;
      isInMemoryFallback = true;
      console.warn(
        '[FirstRide] DATABASE_URL not set — using local pg-mem in-memory Postgres for local development.'
      );
    }
  }

  let tablesExist = false;
  try {
    await activePool.query('SELECT 1 FROM hospitals LIMIT 1');
    await activePool.query('SELECT 1 FROM incidents LIMIT 1');
    await activePool.query('SELECT 1 FROM incident_events LIMIT 1');
    await activePool.query('SELECT 1 FROM overpass_cache LIMIT 1');
    tablesExist = true;
  } catch {
    tablesExist = false;
  }

  if (!tablesExist) {
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS hospitals (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_ta TEXT NOT NULL,
        area TEXT NOT NULL,
        area_ta TEXT NOT NULL,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        phone TEXT NOT NULL,
        display_phone TEXT NOT NULL,
        last_checked TEXT NOT NULL,
        has_emergency BOOLEAN NOT NULL DEFAULT TRUE,
        has_ct BOOLEAN NOT NULL DEFAULT FALSE,
        has_neurosurgery BOOLEAN NOT NULL DEFAULT FALSE,
        has_surgery BOOLEAN NOT NULL DEFAULT FALSE,
        has_blood BOOLEAN NOT NULL DEFAULT FALSE,
        is_verified BOOLEAN NOT NULL DEFAULT TRUE,
        is_sample BOOLEAN NOT NULL DEFAULT TRUE,
        pin_code TEXT NOT NULL DEFAULT '1080',
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY,
        family_token TEXT UNIQUE NOT NULL,
        hospital_id TEXT NOT NULL,
        hospital_name TEXT NOT NULL,
        hospital_name_ta TEXT NOT NULL,
        conditions_json TEXT NOT NULL,
        answers_json TEXT NOT NULL,
        excluded_ids_json TEXT NOT NULL DEFAULT '[]',
        location_label TEXT NOT NULL,
        origin_lat DOUBLE PRECISION NOT NULL,
        origin_lng DOUBLE PRECISION NOT NULL,
        current_lat DOUBLE PRECISION NOT NULL,
        current_lng DOUBLE PRECISION NOT NULL,
        travel_minutes INTEGER NOT NULL,
        time_source TEXT NOT NULL,
        status TEXT NOT NULL,
        acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
        refusal_reason TEXT,
        refusal_note TEXT,
        reroute_count INTEGER NOT NULL DEFAULT 0,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at BIGINT NOT NULL,
        alert_expires_at BIGINT NOT NULL,
        responded_at BIGINT,
        link_expires_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS incident_events (
        id SERIAL PRIMARY KEY,
        incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        hospital_id TEXT,
        hospital_name TEXT,
        detail TEXT,
        created_at BIGINT NOT NULL,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE
      );

      CREATE TABLE IF NOT EXISTS overpass_cache (
        cache_key TEXT PRIMARY KEY,
        results_json TEXT NOT NULL,
        fetched_at BIGINT NOT NULL
      );
    `);
  }

  const seedMeta = JSON.parse(fs.readFileSync(seedJsonPath, 'utf8'));
  await seedHospitalsIfEmpty(activePool, seedMeta, hospitalPin);

  function mapHospitalRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      nameTa: row.name_ta,
      area: row.area,
      areaTa: row.area_ta,
      lat: Number(row.lat),
      lng: Number(row.lng),
      phone: row.phone,
      displayPhone: row.display_phone,
      lastChecked: row.last_checked,
      hasEmergency: Boolean(row.has_emergency),
      hasCT: Boolean(row.has_ct),
      hasNeurosurgery: Boolean(row.has_neurosurgery),
      hasSurgery: Boolean(row.has_surgery),
      hasBlood: Boolean(row.has_blood),
      isVerified: Boolean(row.is_verified),
      isSample: Boolean(row.is_sample),
      updatedAt: Number(row.updated_at)
    };
  }

  function mapIncidentRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      familyToken: row.family_token,
      hospitalId: row.hospital_id,
      hospitalName: row.hospital_name,
      hospitalNameTa: row.hospital_name_ta,
      conditions: JSON.parse(row.conditions_json),
      answers: JSON.parse(row.answers_json),
      excludedIds: JSON.parse(row.excluded_ids_json),
      locationLabel: row.location_label,
      originCoords: { lat: Number(row.origin_lat), lng: Number(row.origin_lng) },
      currentCoords: { lat: Number(row.current_lat), lng: Number(row.current_lng) },
      travelMinutes: Number(row.travel_minutes),
      timeSource: row.time_source,
      status: row.status,
      acknowledged: Boolean(row.acknowledged),
      refusalReason: row.refusal_reason || null,
      refusalNote: row.refusal_note || null,
      rerouteCount: Number(row.reroute_count),
      isDemo: Boolean(row.is_demo),
      createdAt: Number(row.created_at),
      expiresAt: Number(row.alert_expires_at),
      respondedAt: row.responded_at !== null && row.responded_at !== undefined ? Number(row.responded_at) : null,
      linkExpiresAt: Number(row.link_expires_at),
      updatedAt: Number(row.updated_at)
    };
  }

  async function addEvent(
    incidentId,
    eventType,
    { hospitalId = null, hospitalName = null, detail = null, isDemo = false, createdAt = Date.now() } = {}
  ) {
    await activePool.query(
      `INSERT INTO incident_events (incident_id, event_type, hospital_id, hospital_name, detail, created_at, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [incidentId, eventType, hospitalId, hospitalName, detail, createdAt, Boolean(isDemo)]
    );
  }

  /**
   * Atomically transitions any 'waiting' incidents whose 30s alert_expires_at has passed
   * to 'timeout' in PostgreSQL. Safe across multiple serverless instances with zero RAM timers!
   */
  async function expireTimedOutIncidents(now = Date.now()) {
    const res = await activePool.query(
      `UPDATE incidents
       SET status = 'timeout',
           responded_at = alert_expires_at,
           updated_at = $1
       WHERE status = 'waiting' AND alert_expires_at <= $1
       RETURNING *`,
      [now]
    );
    const transitioned = res.rows.map(mapIncidentRow);
    for (const inc of transitioned) {
      await addEvent(inc.id, 'timeout', {
        hospitalId: inc.hospitalId,
        hospitalName: inc.hospitalName,
        detail: 'No reply in 30s',
        isDemo: inc.isDemo,
        createdAt: inc.expiresAt
      });
    }
    return transitioned;
  }

  async function listHospitals() {
    const res = await activePool.query('SELECT * FROM hospitals ORDER BY id');
    return res.rows.map(mapHospitalRow);
  }

  async function getHospital(id) {
    const res = await activePool.query('SELECT * FROM hospitals WHERE id = $1', [id]);
    return mapHospitalRow(res.rows[0]);
  }

  async function getHospitalMeta() {
    return {
      _notice: seedMeta._notice,
      isSampleData: seedMeta.isSampleData,
      lastChecked: seedMeta.lastChecked,
      region: seedMeta.region,
      hospitals: await listHospitals()
    };
  }

  async function verifyPin(pin, hospitalId = null) {
    if (!pin || typeof pin !== 'string') return false;
    if (hospitalId) {
      const res = await activePool.query('SELECT pin_code FROM hospitals WHERE id = $1', [hospitalId]);
      if (res.rows[0] && res.rows[0].pin_code === pin) return true;
    }
    return pin === hospitalPin;
  }

  async function toggleHospitalCapability(hospitalId, capability, available) {
    const colMap = {
      hasCT: 'has_ct',
      hasNeurosurgery: 'has_neurosurgery',
      hasSurgery: 'has_surgery',
      hasBlood: 'has_blood'
    };
    const col = colMap[capability];
    if (!col) throw new Error('Invalid capability key');
    const now = Date.now();
    const res = await activePool.query(
      `UPDATE hospitals SET ${col} = $1, updated_at = $2 WHERE id = $3 RETURNING *`,
      [Boolean(available), now, hospitalId]
    );
    return mapHospitalRow(res.rows[0]);
  }

  async function createIncident({
    hospitalId,
    hospitalName,
    hospitalNameTa,
    conditions,
    answers,
    excludedIds = [],
    locationLabel,
    originCoords,
    travelMinutes,
    timeSource = 'straight-line',
    alertTimeoutMs = DEFAULT_ALERT_TIMEOUT_MS,
    linkTtlMs = DEFAULT_INCIDENT_TTL_MS,
    isDemo = false
  }) {
    const now = Date.now();
    const id = crypto.randomUUID().slice(0, 8);
    const familyToken = crypto.randomBytes(8).toString('hex');
    const cleanMinutes = Math.max(1, Math.round(travelMinutes || 1));

    await activePool.query(
      `INSERT INTO incidents (
        id, family_token, hospital_id, hospital_name, hospital_name_ta,
        conditions_json, answers_json, excluded_ids_json,
        location_label, origin_lat, origin_lng, current_lat, current_lng,
        travel_minutes, time_source, status, acknowledged,
        reroute_count, is_demo, created_at, alert_expires_at, link_expires_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'waiting', FALSE, 0, $16, $17, $18, $19, $20)`,
      [
        id,
        familyToken,
        hospitalId,
        hospitalName,
        hospitalNameTa || hospitalName,
        JSON.stringify(conditions || {}),
        JSON.stringify(answers || {}),
        JSON.stringify(excludedIds),
        locationLabel,
        originCoords.lat,
        originCoords.lng,
        originCoords.lat,
        originCoords.lng,
        cleanMinutes,
        timeSource,
        Boolean(isDemo),
        now,
        now + alertTimeoutMs,
        now + linkTtlMs,
        now
      ]
    );

    await addEvent(id, 'created', {
      hospitalId,
      hospitalName,
      detail: `Alert sent (~${cleanMinutes} min)`,
      isDemo,
      createdAt: now
    });

    return getIncident(id);
  }

  async function getIncident(id) {
    await expireTimedOutIncidents();
    const res = await activePool.query('SELECT * FROM incidents WHERE id = $1', [id]);
    return mapIncidentRow(res.rows[0]);
  }

  async function getIncidentByFamilyToken(token) {
    await expireTimedOutIncidents();
    const res = await activePool.query('SELECT * FROM incidents WHERE family_token = $1', [token]);
    return mapIncidentRow(res.rows[0]);
  }

  async function listIncidents(limit = 30) {
    const now = Date.now();
    await expireTimedOutIncidents(now);
    const res = await activePool.query(
      'SELECT * FROM incidents WHERE link_expires_at > $1 ORDER BY created_at DESC LIMIT $2',
      [now, limit]
    );
    return res.rows.map(mapIncidentRow);
  }

  async function acknowledgeIncident(id) {
    const inc = await getIncident(id);
    if (!inc) return null;
    if (!inc.acknowledged) {
      const now = Date.now();
      await activePool.query('UPDATE incidents SET acknowledged = TRUE, updated_at = $1 WHERE id = $2', [
        now,
        id
      ]);
      await addEvent(id, 'acknowledged', {
        hospitalId: inc.hospitalId,
        hospitalName: inc.hospitalName,
        isDemo: inc.isDemo,
        createdAt: now
      });
    }
    return getIncident(id);
  }

  async function markIncidentReady(id) {
    const inc = await getIncident(id);
    if (!inc) return null;
    if (inc.status !== 'waiting') return inc;
    const now = Date.now();
    await activePool.query(
      `UPDATE incidents SET status = 'ready', acknowledged = TRUE, responded_at = $1, updated_at = $1 WHERE id = $2`,
      [now, id]
    );
    await addEvent(id, 'ready', {
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      detail: `Ready (${Math.max(1, Math.round((now - inc.createdAt) / 1000))}s)`,
      isDemo: inc.isDemo,
      createdAt: now
    });
    return getIncident(id);
  }

  async function recordRefusalAndReroute(
    id,
    { reasonId, reasonNote = '', nextHospital = null, alertTimeoutMs = DEFAULT_ALERT_TIMEOUT_MS }
  ) {
    const inc = await getIncident(id);
    if (!inc) return null;
    const now = Date.now();
    const updatedExcluded = Array.from(new Set([...inc.excludedIds, inc.hospitalId]));

    await addEvent(id, 'cant_take', {
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      detail: reasonNote ? `${reasonId}: ${reasonNote}` : reasonId,
      isDemo: inc.isDemo,
      createdAt: now
    });

    if (!nextHospital) {
      await activePool.query(
        `UPDATE incidents
         SET status = 'cant_take', acknowledged = TRUE, refusal_reason = $1, refusal_note = $2,
             excluded_ids_json = $3, responded_at = $4, updated_at = $4
         WHERE id = $5`,
        [reasonId, reasonNote, JSON.stringify(updatedExcluded), now, id]
      );
      return { incident: await getIncident(id), rerouted: false };
    }

    await activePool.query(
      `UPDATE incidents
       SET hospital_id = $1, hospital_name = $2, hospital_name_ta = $3,
           travel_minutes = $4, time_source = $5,
           status = 'waiting', acknowledged = FALSE,
           refusal_reason = $6, refusal_note = $7,
           excluded_ids_json = $8, reroute_count = reroute_count + 1,
           responded_at = NULL, alert_expires_at = $9, updated_at = $10
       WHERE id = $11`,
      [
        nextHospital.id,
        nextHospital.name,
        nextHospital.nameTa || nextHospital.name,
        Math.max(1, Math.round(nextHospital.travelMinutes || 1)),
        nextHospital.timeSource || 'straight-line',
        reasonId,
        reasonNote,
        JSON.stringify(updatedExcluded),
        now + alertTimeoutMs,
        now,
        id
      ]
    );

    await addEvent(id, 'rerouted', {
      hospitalId: nextHospital.id,
      hospitalName: nextHospital.name,
      detail: `Rerouted after ${reasonId} (~${nextHospital.travelMinutes} min)`,
      isDemo: inc.isDemo,
      createdAt: now
    });

    return { incident: await getIncident(id), rerouted: true };
  }

  async function updateIncidentLocation(id, { lat, lng, travelMinutes, timeSource }) {
    const inc = await getIncident(id);
    if (!inc) return null;
    if (Date.now() > inc.linkExpiresAt) return { expired: true };
    const now = Date.now();
    await activePool.query(
      `UPDATE incidents
       SET current_lat = $1, current_lng = $2, travel_minutes = $3, time_source = $4, updated_at = $5
       WHERE id = $6`,
      [lat, lng, Math.max(1, Math.round(travelMinutes)), timeSource || inc.timeSource, now, id]
    );
    return { expired: false, incident: await getIncident(id) };
  }

  async function listUpdatedSince(sinceIncidentTs, sinceHospitalTs) {
    const expired = await expireTimedOutIncidents();
    const incRes = await activePool.query(
      'SELECT * FROM incidents WHERE updated_at > $1 ORDER BY updated_at ASC',
      [sinceIncidentTs]
    );
    const hospRes = await activePool.query(
      'SELECT * FROM hospitals WHERE updated_at > $1 ORDER BY updated_at ASC',
      [sinceHospitalTs]
    );
    return {
      expired,
      incidents: incRes.rows.map(mapIncidentRow),
      hospitals: hospRes.rows.map(mapHospitalRow)
    };
  }

  async function getOverpassCache(cacheKey, maxAgeMs = 30 * 60 * 1000) {
    const res = await activePool.query(
      'SELECT results_json, fetched_at FROM overpass_cache WHERE cache_key = $1',
      [cacheKey]
    );
    const row = res.rows[0];
    if (!row) return null;
    const fetchedAt = Number(row.fetched_at);
    if (Date.now() - fetchedAt > maxAgeMs) return null;
    return {
      hospitals: JSON.parse(row.results_json),
      fetchedAt,
      fromCache: true
    };
  }

  async function setOverpassCache(cacheKey, hospitals) {
    const now = Date.now();
    await activePool.query(
      `INSERT INTO overpass_cache (cache_key, results_json, fetched_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (cache_key) DO UPDATE SET results_json = EXCLUDED.results_json, fetched_at = EXCLUDED.fetched_at`,
      [cacheKey, JSON.stringify(hospitals), now]
    );
    return now;
  }

  async function getDashboardMetrics() {
    await expireTimedOutIncidents();
    const incRes = await activePool.query('SELECT * FROM incidents ORDER BY created_at DESC LIMIT 200');
    const evRes = await activePool.query(
      'SELECT * FROM incident_events ORDER BY created_at DESC LIMIT 50'
    );

    const allIncidents = incRes.rows;
    const events = evRes.rows.map((e) => ({
      id: Number(e.id),
      incidentId: e.incident_id,
      eventType: e.event_type,
      hospitalId: e.hospital_id,
      hospitalName: e.hospital_name,
      detail: e.detail,
      createdAt: Number(e.created_at),
      isDemo: Boolean(e.is_demo)
    }));

    const responseTimesSec = [];
    let totalReroutes = 0;
    let demoCount = 0;
    let liveCount = 0;
    const statusCounts = { waiting: 0, ready: 0, cant_take: 0, timeout: 0 };

    for (const row of allIncidents) {
      if (row.is_demo) demoCount += 1;
      else liveCount += 1;
      totalReroutes += Number(row.reroute_count || 0);
      if (statusCounts[row.status] !== undefined) statusCounts[row.status] += 1;
      if (row.responded_at && row.created_at && row.status === 'ready') {
        responseTimesSec.push(
          Math.max(1, Math.round((Number(row.responded_at) - Number(row.created_at)) / 1000))
        );
      }
    }

    const avgResponseSec =
      responseTimesSec.length > 0
        ? Math.round(responseTimesSec.reduce((a, b) => a + b, 0) / responseTimesSec.length)
        : null;
    const sorted = [...responseTimesSec].sort((a, b) => a - b);
    const medianResponseSec = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null;

    const refusalRes = await activePool.query(
      "SELECT detail, COUNT(*) as count FROM incident_events WHERE event_type = 'cant_take' GROUP BY detail"
    );
    const refusalsByReason = {};
    for (const r of refusalRes.rows) {
      const key = String(r.detail || 'other').split(':')[0].trim();
      refusalsByReason[key] = (refusalsByReason[key] || 0) + Number(r.count);
    }

    return {
      totalIncidents: allIncidents.length,
      demoCount,
      liveCount,
      avgResponseSec,
      medianResponseSec,
      totalReroutes,
      refusalsByReason,
      statusCounts,
      timeline: events
    };
  }

  async function seedDemoDashboardIncidents() {
    const now = Date.now();
    const demo1 = await createIncident({
      hospitalId: 'h-rajiv-gandhi',
      hospitalName: 'Rajiv Gandhi Govt General Hospital (Sample)',
      hospitalNameTa: 'ராஜீவ் காந்தி அரசு பொது மருத்துவமனை (மாதிரி)',
      conditions: { notBreathing: false, notAwake: true, heavyBleeding: true },
      answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
      locationLabel: 'Guindy Kathipara Junction (DEMO)',
      originCoords: { lat: 13.0068, lng: 80.2036 },
      travelMinutes: 14,
      timeSource: 'osrm',
      isDemo: true
    });

    await activePool.query(
      `UPDATE incidents SET created_at = $1, responded_at = $2, status = 'ready', acknowledged = TRUE, updated_at = $3 WHERE id = $4`,
      [now - 45_000, now - 36_000, now, demo1.id]
    );
    await addEvent(demo1.id, 'ready', {
      hospitalId: demo1.hospitalId,
      hospitalName: demo1.hospitalName,
      detail: 'Ready (9s) [DEMO]',
      isDemo: true,
      createdAt: now
    });

    const demo2 = await createIncident({
      hospitalId: 'h-porur',
      hospitalName: 'Porur Trauma & Neuro Hospital (Sample)',
      hospitalNameTa: 'போரூர் விபத்து மற்றும் நரம்பியல் மருத்துவமனை (மாதிரி)',
      conditions: { notBreathing: false, notAwake: true, heavyBleeding: false },
      answers: { breathing: 'yes', awake: 'no', bleeding: 'no' },
      locationLabel: 'Porur Junction (DEMO)',
      originCoords: { lat: 13.0359, lng: 80.1582 },
      travelMinutes: 6,
      timeSource: 'osrm',
      isDemo: true
    });
    const nextH = await getHospital('h-rajiv-gandhi');
    await recordRefusalAndReroute(demo2.id, {
      reasonId: 'equipment_down',
      reasonNote: 'CT maintenance [DEMO]',
      nextHospital: { ...nextH, travelMinutes: 18, timeSource: 'osrm' }
    });
    await activePool.query(
      `UPDATE incidents SET created_at = $1, responded_at = $2, status = 'ready', acknowledged = TRUE, updated_at = $3 WHERE id = $4`,
      [now - 90_000, now - 76_000, now, demo2.id]
    );
    await addEvent(demo2.id, 'ready', {
      hospitalId: nextH.id,
      hospitalName: nextH.name,
      detail: 'Ready after reroute (14s) [DEMO]',
      isDemo: true,
      createdAt: now
    });

    return getDashboardMetrics();
  }

  async function close() {
    if (ownsPool && activePool && typeof activePool.end === 'function') {
      await activePool.end();
    }
  }

  return {
    isInMemoryFallback,
    listHospitals,
    getHospital,
    getHospitalMeta,
    verifyPin,
    toggleHospitalCapability,
    createIncident,
    getIncident,
    getIncidentByFamilyToken,
    listIncidents,
    acknowledgeIncident,
    markIncidentReady,
    recordRefusalAndReroute,
    updateIncidentLocation,
    expireTimedOutIncidents,
    listUpdatedSince,
    getOverpassCache,
    setOverpassCache,
    getDashboardMetrics,
    seedDemoDashboardIncidents,
    close
  };
}

async function seedHospitalsIfEmpty(pool, seedMeta, hospitalPin) {
  const countRes = await pool.query('SELECT COUNT(*) as c FROM hospitals');
  if (Number(countRes.rows[0].c) > 0) return;

  const now = Date.now();
  for (const h of seedMeta.hospitals) {
    await pool.query(
      `INSERT INTO hospitals (
        id, name, name_ta, area, area_ta, lat, lng, phone, display_phone,
        last_checked, has_emergency, has_ct, has_neurosurgery, has_surgery, has_blood,
        is_verified, is_sample, pin_code, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE,TRUE,$16,$17)
      ON CONFLICT (id) DO NOTHING`,
      [
        h.id,
        h.name,
        h.nameTa || h.name,
        h.area,
        h.areaTa || h.area,
        h.lat,
        h.lng,
        h.phone,
        h.displayPhone || h.phone,
        h.lastChecked || seedMeta.lastChecked,
        Boolean(h.hasEmergency),
        Boolean(h.hasCT),
        Boolean(h.hasNeurosurgery),
        Boolean(h.hasSurgery),
        Boolean(h.hasBlood),
        hospitalPin,
        now
      ]
    );
  }
}
