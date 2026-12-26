import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_PATH = path.resolve(__dirname, '..', 'data', 'hospitals.json');
const DEFAULT_DB_PATH = path.resolve(__dirname, '..', 'data', 'firstride.sqlite');

export const DEFAULT_HOSPITAL_PIN = process.env.HOSPITAL_PIN || '1080';
export const DEFAULT_INCIDENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DEFAULT_ALERT_TIMEOUT_MS = 30_000;

export function createDatabase({
  dbPath = DEFAULT_DB_PATH,
  seedJsonPath = DEFAULT_DATA_PATH,
  hospitalPin = DEFAULT_HOSPITAL_PIN
} = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_ta TEXT NOT NULL,
      area TEXT NOT NULL,
      area_ta TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      phone TEXT NOT NULL,
      display_phone TEXT NOT NULL,
      last_checked TEXT NOT NULL,
      has_emergency INTEGER NOT NULL DEFAULT 1,
      has_ct INTEGER NOT NULL DEFAULT 0,
      has_neurosurgery INTEGER NOT NULL DEFAULT 0,
      has_surgery INTEGER NOT NULL DEFAULT 0,
      has_blood INTEGER NOT NULL DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 1,
      is_sample INTEGER NOT NULL DEFAULT 1,
      pin_code TEXT NOT NULL DEFAULT '1080',
      updated_at INTEGER NOT NULL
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
      origin_lat REAL NOT NULL,
      origin_lng REAL NOT NULL,
      current_lat REAL NOT NULL,
      current_lng REAL NOT NULL,
      travel_minutes INTEGER NOT NULL,
      time_source TEXT NOT NULL,
      status TEXT NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0,
      refusal_reason TEXT,
      refusal_note TEXT,
      reroute_count INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      alert_expires_at INTEGER NOT NULL,
      responded_at INTEGER,
      link_expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incident_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      hospital_id TEXT,
      hospital_name TEXT,
      detail TEXT,
      created_at INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS overpass_cache (
      cache_key TEXT PRIMARY KEY,
      results_json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    );
  `);

  const seedMeta = JSON.parse(fs.readFileSync(seedJsonPath, 'utf8'));
  seedHospitalsIfEmpty(db, seedMeta, hospitalPin);

  function mapHospitalRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      nameTa: row.name_ta,
      area: row.area,
      areaTa: row.area_ta,
      lat: row.lat,
      lng: row.lng,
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
      updatedAt: row.updated_at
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
      originCoords: { lat: row.origin_lat, lng: row.origin_lng },
      currentCoords: { lat: row.current_lat, lng: row.current_lng },
      travelMinutes: row.travel_minutes,
      timeSource: row.time_source,
      status: row.status,
      acknowledged: Boolean(row.acknowledged),
      refusalReason: row.refusal_reason || null,
      refusalNote: row.refusal_note || null,
      rerouteCount: row.reroute_count,
      isDemo: Boolean(row.is_demo),
      createdAt: row.created_at,
      expiresAt: row.alert_expires_at,
      respondedAt: row.responded_at || null,
      linkExpiresAt: row.link_expires_at
    };
  }

  function listHospitals() {
    const rows = db.prepare('SELECT * FROM hospitals ORDER BY id').all();
    return rows.map(mapHospitalRow);
  }

  function getHospital(id) {
    const row = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(id);
    return mapHospitalRow(row);
  }

  function getHospitalMeta() {
    return {
      _notice: seedMeta._notice,
      isSampleData: seedMeta.isSampleData,
      lastChecked: seedMeta.lastChecked,
      region: seedMeta.region,
      hospitals: listHospitals()
    };
  }

  function verifyPin(pin, hospitalId = null) {
    if (!pin || typeof pin !== 'string') return false;
    if (hospitalId) {
      const row = db.prepare('SELECT pin_code FROM hospitals WHERE id = ?').get(hospitalId);
      if (row && row.pin_code === pin) return true;
    }
    return pin === hospitalPin;
  }

  function toggleHospitalCapability(hospitalId, capability, available) {
    const colMap = {
      hasCT: 'has_ct',
      hasNeurosurgery: 'has_neurosurgery',
      hasSurgery: 'has_surgery',
      hasBlood: 'has_blood'
    };
    const col = colMap[capability];
    if (!col) throw new Error('Invalid capability key');
    const now = Date.now();
    const res = db
      .prepare(`UPDATE hospitals SET ${col} = ?, updated_at = ? WHERE id = ?`)
      .run(available ? 1 : 0, now, hospitalId);
    if (res.changes === 0) return null;
    return getHospital(hospitalId);
  }

  function addEvent(incidentId, eventType, { hospitalId = null, hospitalName = null, detail = null, isDemo = false } = {}) {
    db.prepare(
      `INSERT INTO incident_events (incident_id, event_type, hospital_id, hospital_name, detail, created_at, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(incidentId, eventType, hospitalId, hospitalName, detail, Date.now(), isDemo ? 1 : 0);
  }

  function createIncident({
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
    db.prepare(
      `INSERT INTO incidents (
        id, family_token, hospital_id, hospital_name, hospital_name_ta,
        conditions_json, answers_json, excluded_ids_json,
        location_label, origin_lat, origin_lng, current_lat, current_lng,
        travel_minutes, time_source, status, acknowledged,
        reroute_count, is_demo, created_at, alert_expires_at, link_expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', 0, 0, ?, ?, ?, ?)`
    ).run(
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
      Math.max(1, Math.round(travelMinutes || 1)),
      timeSource,
      isDemo ? 1 : 0,
      now,
      now + alertTimeoutMs,
      now + linkTtlMs
    );

    addEvent(id, 'created', {
      hospitalId,
      hospitalName,
      detail: `Alert sent (~${Math.max(1, Math.round(travelMinutes || 1))} min)`,
      isDemo
    });

    return getIncident(id);
  }

  function getIncident(id) {
    const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
    return mapIncidentRow(row);
  }

  function getIncidentByFamilyToken(token) {
    const row = db.prepare('SELECT * FROM incidents WHERE family_token = ?').get(token);
    return mapIncidentRow(row);
  }

  function listIncidents(limit = 30) {
    const now = Date.now();
    const rows = db
      .prepare('SELECT * FROM incidents WHERE link_expires_at > ? ORDER BY created_at DESC LIMIT ?')
      .all(now, limit);
    return rows.map(mapIncidentRow);
  }

  function acknowledgeIncident(id) {
    const inc = getIncident(id);
    if (!inc) return null;
    if (!inc.acknowledged) {
      db.prepare('UPDATE incidents SET acknowledged = 1 WHERE id = ?').run(id);
      addEvent(id, 'acknowledged', {
        hospitalId: inc.hospitalId,
        hospitalName: inc.hospitalName,
        isDemo: inc.isDemo
      });
    }
    return getIncident(id);
  }

  function markIncidentReady(id) {
    const inc = getIncident(id);
    if (!inc) return null;
    if (inc.status !== 'waiting') return inc;
    const now = Date.now();
    db.prepare('UPDATE incidents SET status = ?, acknowledged = 1, responded_at = ? WHERE id = ?').run(
      'ready',
      now,
      id
    );
    addEvent(id, 'ready', {
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      detail: `Ready (${Math.max(1, Math.round((now - inc.createdAt) / 1000))}s)`,
      isDemo: inc.isDemo
    });
    return getIncident(id);
  }

  function markIncidentTimeout(id) {
    const inc = getIncident(id);
    if (!inc || inc.status !== 'waiting') return inc;
    const now = Date.now();
    db.prepare('UPDATE incidents SET status = ?, responded_at = ? WHERE id = ?').run(
      'timeout',
      now,
      id
    );
    addEvent(id, 'timeout', {
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      detail: 'No reply in 30s',
      isDemo: inc.isDemo
    });
    return getIncident(id);
  }

  function recordRefusalAndReroute(id, { reasonId, reasonNote = '', nextHospital = null, alertTimeoutMs = DEFAULT_ALERT_TIMEOUT_MS }) {
    const inc = getIncident(id);
    if (!inc) return null;
    const now = Date.now();
    const updatedExcluded = Array.from(new Set([...inc.excludedIds, inc.hospitalId]));

    addEvent(id, 'cant_take', {
      hospitalId: inc.hospitalId,
      hospitalName: inc.hospitalName,
      detail: reasonNote ? `${reasonId}: ${reasonNote}` : reasonId,
      isDemo: inc.isDemo
    });

    if (!nextHospital) {
      db.prepare(
        `UPDATE incidents
         SET status = 'cant_take', acknowledged = 1, refusal_reason = ?, refusal_note = ?,
             excluded_ids_json = ?, responded_at = ?
         WHERE id = ?`
      ).run(reasonId, reasonNote, JSON.stringify(updatedExcluded), now, id);
      return { incident: getIncident(id), rerouted: false };
    }

    db.prepare(
      `UPDATE incidents
       SET hospital_id = ?, hospital_name = ?, hospital_name_ta = ?,
           travel_minutes = ?, time_source = ?,
           status = 'waiting', acknowledged = 0,
           refusal_reason = ?, refusal_note = ?,
           excluded_ids_json = ?, reroute_count = reroute_count + 1,
           responded_at = NULL, alert_expires_at = ?
       WHERE id = ?`
    ).run(
      nextHospital.id,
      nextHospital.name,
      nextHospital.nameTa || nextHospital.name,
      Math.max(1, Math.round(nextHospital.travelMinutes || 1)),
      nextHospital.timeSource || 'straight-line',
      reasonId,
      reasonNote,
      JSON.stringify(updatedExcluded),
      now + alertTimeoutMs,
      id
    );

    addEvent(id, 'rerouted', {
      hospitalId: nextHospital.id,
      hospitalName: nextHospital.name,
      detail: `Rerouted after ${reasonId} (~${nextHospital.travelMinutes} min)`,
      isDemo: inc.isDemo
    });

    return { incident: getIncident(id), rerouted: true };
  }

  function updateIncidentLocation(id, { lat, lng, travelMinutes, timeSource }) {
    const inc = getIncident(id);
    if (!inc) return null;
    if (Date.now() > inc.linkExpiresAt) return { expired: true };
    db.prepare(
      `UPDATE incidents SET current_lat = ?, current_lng = ?, travel_minutes = ?, time_source = ? WHERE id = ?`
    ).run(lat, lng, Math.max(1, Math.round(travelMinutes)), timeSource || inc.timeSource, id);
    return { expired: false, incident: getIncident(id) };
  }

  function getOverpassCache(cacheKey, maxAgeMs = 30 * 60 * 1000) {
    const row = db.prepare('SELECT results_json, fetched_at FROM overpass_cache WHERE cache_key = ?').get(cacheKey);
    if (!row) return null;
    if (Date.now() - row.fetched_at > maxAgeMs) return null;
    return {
      hospitals: JSON.parse(row.results_json),
      fetchedAt: row.fetched_at,
      fromCache: true
    };
  }

  function setOverpassCache(cacheKey, hospitals) {
    const now = Date.now();
    db.prepare(
      `INSERT INTO overpass_cache (cache_key, results_json, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET results_json = excluded.results_json, fetched_at = excluded.fetched_at`
    ).run(cacheKey, JSON.stringify(hospitals), now);
    return now;
  }

  function getDashboardMetrics() {
    const allIncidents = db.prepare('SELECT * FROM incidents ORDER BY created_at DESC LIMIT 200').all();
    const events = db
      .prepare('SELECT * FROM incident_events ORDER BY created_at DESC LIMIT 50')
      .all()
      .map((e) => ({
        id: e.id,
        incidentId: e.incident_id,
        eventType: e.event_type,
        hospitalId: e.hospital_id,
        hospitalName: e.hospital_name,
        detail: e.detail,
        createdAt: e.created_at,
        isDemo: Boolean(e.is_demo)
      }));

    const responseTimesSec = [];
    let totalReroutes = 0;
    let demoCount = 0;
    let liveCount = 0;

    for (const row of allIncidents) {
      if (row.is_demo) demoCount += 1;
      else liveCount += 1;
      totalReroutes += row.reroute_count || 0;
      if (row.responded_at && row.created_at && row.status === 'ready') {
        responseTimesSec.push(Math.max(1, Math.round((row.responded_at - row.created_at) / 1000)));
      }
    }

    const avgResponseSec =
      responseTimesSec.length > 0
        ? Math.round(responseTimesSec.reduce((a, b) => a + b, 0) / responseTimesSec.length)
        : null;

    const sortedTimes = [...responseTimesSec].sort((a, b) => a - b);
    const medianResponseSec =
      sortedTimes.length > 0 ? sortedTimes[Math.floor(sortedTimes.length / 2)] : null;

    // Refusals by reason from incident_events (captures multi-reroute refusals too!)
    const refusalRows = db
      .prepare("SELECT detail, COUNT(*) as count FROM incident_events WHERE event_type = 'cant_take' GROUP BY detail")
      .all();

    const refusalsByReason = {};
    for (const r of refusalRows) {
      const reasonKey = String(r.detail || 'other').split(':')[0].trim();
      refusalsByReason[reasonKey] = (refusalsByReason[reasonKey] || 0) + r.count;
    }

    const statusCounts = {
      waiting: 0,
      ready: 0,
      cant_take: 0,
      timeout: 0
    };
    for (const row of allIncidents) {
      if (statusCounts[row.status] !== undefined) {
        statusCounts[row.status] += 1;
      }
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

  function seedDemoDashboardIncidents() {
    const now = Date.now();
    const demo1 = createIncident({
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
    // Mark first as ready in 9s
    db.prepare('UPDATE incidents SET created_at = ?, responded_at = ?, status = ?, acknowledged = 1 WHERE id = ?').run(
      now - 45_000,
      now - 36_000,
      'ready',
      demo1.id
    );
    addEvent(demo1.id, 'ready', {
      hospitalId: demo1.hospitalId,
      hospitalName: demo1.hospitalName,
      detail: 'Ready (9s) [DEMO]',
      isDemo: true
    });

    // Second demo incident with refusal + reroute
    const demo2 = createIncident({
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
    const nextH = getHospital('h-rajiv-gandhi');
    recordRefusalAndReroute(demo2.id, {
      reasonId: 'equipment_down',
      reasonNote: 'CT maintenance [DEMO]',
      nextHospital: { ...nextH, travelMinutes: 18, timeSource: 'osrm' }
    });
    db.prepare('UPDATE incidents SET created_at = ?, responded_at = ?, status = ?, acknowledged = 1 WHERE id = ?').run(
      now - 90_000,
      now - 76_000,
      'ready',
      demo2.id
    );
    addEvent(demo2.id, 'ready', {
      hospitalId: nextH.id,
      hospitalName: nextH.name,
      detail: 'Ready after reroute (14s) [DEMO]',
      isDemo: true
    });

    return getDashboardMetrics();
  }

  function close() {
    db.close();
  }

  return {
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
    markIncidentTimeout,
    recordRefusalAndReroute,
    updateIncidentLocation,
    getOverpassCache,
    setOverpassCache,
    getDashboardMetrics,
    seedDemoDashboardIncidents,
    close
  };
}

function seedHospitalsIfEmpty(db, seedMeta, hospitalPin) {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM hospitals').get();
  if (countRow.c > 0) return;

  const insert = db.prepare(`
    INSERT INTO hospitals (
      id, name, name_ta, area, area_ta, lat, lng, phone, display_phone,
      last_checked, has_emergency, has_ct, has_neurosurgery, has_surgery, has_blood,
      is_verified, is_sample, pin_code, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
  `);

  const now = Date.now();
  for (const h of seedMeta.hospitals) {
    insert.run(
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
      h.hasEmergency ? 1 : 0,
      h.hasCT ? 1 : 0,
      h.hasNeurosurgery ? 1 : 0,
      h.hasSurgery ? 1 : 0,
      h.hasBlood ? 1 : 0,
      hospitalPin,
      now
    );
  }
}
