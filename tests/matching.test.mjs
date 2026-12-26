import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import {
  DEFAULT_MAX_EXTRA_MINUTES,
  matchHospital,
  normalizeConditions
} from '../src/shared/matching.js';
import { enrichHospitalsWithTravelTimes } from '../server/osrm.js';
import { findNearbyOsmHospitals } from '../server/overpass.js';
import { createDatabase } from '../server/db.js';
import { createApp } from '../server/index.js';
import { resolveTypedLocation } from '../src/shared/landmarks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleData = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'hospitals.json'), 'utf8')
);

const TEST_HOSPITALS = [
  {
    id: 'nearest-basic',
    name: 'Nearest Basic Emergency',
    nameTa: 'அருகிலுள்ள அடிப்படை அவசர மருத்துவமனை',
    hasEmergency: true,
    hasCT: false,
    hasNeurosurgery: false,
    hasSurgery: false,
    hasBlood: false,
    isVerified: true,
    travelMinutes: 5,
    distanceKm: 2.0,
    timeSource: 'osrm'
  },
  {
    id: 'surg-blood-only',
    name: 'Surgery + Blood Hospital',
    nameTa: 'அறுவை சிகிச்சை + இரத்த மருத்துவமனை',
    hasEmergency: true,
    hasCT: true,
    hasNeurosurgery: false,
    hasSurgery: true,
    hasBlood: true,
    isVerified: true,
    travelMinutes: 12,
    distanceKm: 5.5,
    timeSource: 'osrm'
  },
  {
    id: 'ct-neuro-only',
    name: 'CT + Neuro Hospital',
    nameTa: 'CT + நரம்பியல் மருத்துவமனை',
    hasEmergency: true,
    hasCT: true,
    hasNeurosurgery: true,
    hasSurgery: false,
    hasBlood: false,
    isVerified: true,
    travelMinutes: 15,
    distanceKm: 7.0,
    timeSource: 'osrm'
  },
  {
    id: 'all-four',
    name: 'Full Trauma Centre',
    nameTa: 'முழு விபத்து சிகிச்சை மையம்',
    hasEmergency: true,
    hasCT: true,
    hasNeurosurgery: true,
    hasSurgery: true,
    hasBlood: true,
    isVerified: true,
    travelMinutes: 19,
    distanceKm: 9.0,
    timeSource: 'osrm'
  }
];

test('Sample hospitals.json is clearly labelled as sample data with lastChecked', () => {
  assert.equal(sampleData.isSampleData, true);
  assert.match(sampleData._notice, /SAMPLE DATA/i);
  assert.ok(sampleData.lastChecked);
  assert.ok(sampleData.hospitals.length >= 5);
});

test('"Not sure" counts as the serious answer for every question', () => {
  assert.deepEqual(normalizeConditions({ breathing: 'unsure', awake: 'yes', bleeding: 'no' }), {
    notBreathing: true,
    notAwake: false,
    heavyBleeding: false
  });
  assert.deepEqual(normalizeConditions({ breathing: 'yes', awake: 'unsure', bleeding: 'no' }), {
    notBreathing: false,
    notAwake: true,
    heavyBleeding: false
  });
  assert.deepEqual(normalizeConditions({ breathing: 'yes', awake: 'yes', bleeding: 'unsure' }), {
    notBreathing: false,
    notAwake: false,
    heavyBleeding: true
  });
});

test('Rule 1: Not breathing normally -> CPR help from 108 now + nearest emergency hospital', () => {
  for (const breathingAns of ['no', 'unsure']) {
    const res = matchHospital({
      answers: { breathing: breathingAns, awake: 'no', bleeding: 'yes' },
      hospitals: TEST_HOSPITALS
    });
    assert.equal(res.hospital.id, 'nearest-basic');
    assert.equal(res.needsCprHelpFrom108, true);
    assert.equal(res.ruleApplied, 'not_breathing_cpr_nearest');
  }
});

test('Rule 2: Not awake -> needs CT and neurosurgery', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'no' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'ct-neuro-only');
  assert.equal(res.ruleApplied, 'not_awake_ct_neuro');
});

test('Rule 3: Heavy bleeding -> needs surgery and blood', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'yes', bleeding: 'yes' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'surg-blood-only');
  assert.equal(res.pressWoundFirmly, true);
});

test('Rule 4: Both not awake and heavy bleeding -> needs all four', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'all-four');
  assert.equal(res.ruleApplied, 'both_all_four');
});

test('Rule 5: Capable hospital over 20 minutes farther -> chooses nearest emergency hospital and explains why', () => {
  const farCapableSet = TEST_HOSPITALS.map((h) =>
    h.id === 'all-four' ? { ...h, travelMinutes: 30 } : h
  );
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: farCapableSet,
    maxExtraMinutes: DEFAULT_MAX_EXTRA_MINUTES
  });
  assert.equal(res.hospital.id, 'nearest-basic');
  assert.equal(res.detourOverridden, true);
  assert.equal(res.extraMinutesOverNearest, 25);
});

test('Rule 6: No serious signs -> nearest emergency hospital', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'yes', bleeding: 'no' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'nearest-basic');
  assert.equal(res.ruleApplied, 'no_serious_signs_nearest');
});

test('Unverified Overpass hospitals NEVER match as trauma-capable', () => {
  const withFakeUnverified = [
    {
      id: 'osm-unverified-1',
      name: 'OSM Hospital Unverified',
      hasEmergency: true,
      hasCT: true,
      hasNeurosurgery: true,
      hasSurgery: true,
      hasBlood: true,
      isVerified: false,
      travelMinutes: 2,
      distanceKm: 0.8
    },
    ...TEST_HOSPITALS
  ];
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: withFakeUnverified
  });
  assert.equal(res.hospital.id, 'all-four');
  assert.notEqual(res.hospital.id, 'osm-unverified-1');
});

test('OSRM travel time used when available, straight-line labelled fallback when OSRM fails', async () => {
  const origin = { lat: 13.0068, lng: 80.2036 };
  const subset = sampleData.hospitals.slice(0, 2);

  const okRes = await enrichHospitalsWithTravelTimes(origin, subset, async () => ({
    ok: true,
    json: async () => ({ durations: [[600, 1200]], distances: [[4200, 8400]] })
  }));
  assert.equal(okRes.routingSource, 'osrm');
  assert.equal(okRes.hospitals[0].travelMinutes, 10);

  const failRes = await enrichHospitalsWithTravelTimes(origin, subset, async () => {
    throw new Error('Offline');
  });
  assert.equal(failRes.routingSource, 'straight-line');
  assert.equal(failRes.hospitals[0].timeSource, 'straight-line');
});

test('Overpass finder marks hospitals "Capability not verified" and caches results in SQLite', async () => {
  const db = createDatabase({ dbPath: ':memory:' });
  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        elements: [
          {
            type: 'node',
            id: 9991,
            lat: 13.01,
            lon: 80.21,
            tags: { name: 'Real Nearby OSM Hospital' }
          }
        ]
      })
    };
  };

  const first = await findNearbyOsmHospitals({ lat: 13.0068, lng: 80.2036 }, { db, fetchImpl: mockFetch });
  assert.equal(first.source, 'overpass-live');
  assert.equal(first.hospitals.length, 1);
  assert.equal(first.hospitals[0].isVerified, false);
  assert.equal(first.hospitals[0].capabilityLabel, 'Capability not verified');
  assert.equal(first.hospitals[0].hasCT, false);

  const second = await findNearbyOsmHospitals({ lat: 13.0068, lng: 80.2036 }, { db, fetchImpl: mockFetch });
  assert.equal(second.source, 'overpass-cache');
  assert.equal(fetchCalls, 1);
  db.close();
});

test('Manual location typing resolves landmarks and coordinates offline', () => {
  assert.equal(resolveTypedLocation('Guindy').source, 'manual-landmark');
  assert.equal(resolveTypedLocation('13.01, 80.22').source, 'manual-coords');
});

test('End-to-end Server: PIN auth, capability toggles, auto-reroute, refusal reasons, Socket.IO, expiring links, and Dashboard', async () => {
  const appCtx = createApp({
    dbPath: ':memory:',
    timeoutMs: 300,
    linkTtlMs: 250,
    hospitalPin: '4321',
    fetchImpl: async () => {
      throw new Error('force straight-line deterministic routing');
    }
  });

  let socket = null;

  try {
    await new Promise((resolve, reject) => {
      appCtx.httpServer.once('error', reject);
      appCtx.httpServer.listen(0, '127.0.0.1', resolve);
    });
    const port = appCtx.httpServer.address().port;
    const base = `http://127.0.0.1:${port}`;

    socket = ioc(base, { transports: ['websocket', 'polling'], reconnection: false });
    const receivedEvents = [];
    socket.on('incident:created', (d) => receivedEvents.push({ type: 'created', id: d.id }));
    socket.on('incident:rerouted', (d) =>
      receivedEvents.push({ type: 'rerouted', hospitalId: d.incident.hospitalId })
    );

    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket.IO connect timeout')), 5000);
      socket.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      socket.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });

    // 1. Input validation
    const badMatch = await fetch(`${base}/api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: { lat: 999, lng: 80 }, answers: { breathing: 'yes' } })
    });
    assert.equal(badMatch.status, 400);

    // 2. Match from Anna Nagar for not-awake -> Rajiv Gandhi (CT + neuro within 20 min of Kilpauk)
    const matchRes = await fetch(`${base}/api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: { lat: 13.085, lng: 80.2101 },
        answers: { breathing: 'yes', awake: 'no', bleeding: 'no' }
      })
    });
    assert.equal(matchRes.status, 200);
    const matchData = await matchRes.json();
    assert.equal(matchData.hospital.id, 'h-rajiv-gandhi');

    // 3. Create incident & check family link works before expiry
    const createRes = await fetch(`${base}/api/alerts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hospitalId: matchData.hospital.id,
        hospitalName: matchData.hospital.name,
        conditions: matchData.conditions,
        answers: { breathing: 'yes', awake: 'no', bleeding: 'no' },
        locationLabel: 'Anna Nagar Roundtana',
        locationCoords: { lat: 13.085, lng: 80.2101 },
        travelMinutes: matchData.hospital.travelMinutes
      })
    });
    assert.equal(createRes.status, 201);
    const incident = await createRes.json();
    assert.ok(incident.familyToken);

    const trackOk = await fetch(`${base}/api/track/${incident.familyToken}`);
    assert.equal(trackOk.status, 200);

    // 4. Hospital PIN check blocks unauthorized toggle
    const unauthToggle = await fetch(`${base}/api/hospitals/h-rajiv-gandhi/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capability: 'hasCT', available: false })
    });
    assert.equal(unauthToggle.status, 401);

    // 5. Toggle CT off at h-rajiv-gandhi with valid PIN -> automatically reroutes active waiting incident!
    const authToggle = await fetch(`${base}/api/hospitals/h-rajiv-gandhi/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-pin': '4321'
      },
      body: JSON.stringify({ capability: 'hasCT', available: false })
    });
    assert.equal(authToggle.status, 200);

    const afterToggleInc = await (await fetch(`${base}/api/alerts/${incident.id}`)).json();
    assert.notEqual(afterToggleInc.hospitalId, 'h-rajiv-gandhi');
    assert.equal(afterToggleInc.rerouteCount, 1);

    // 6. Refusal ("Can't take") without reason -> 400; with reason -> reroutes again
    const badRefusal = await fetch(`${base}/api/alerts/${incident.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hospital-pin': '4321' },
      body: JSON.stringify({ status: 'cant_take' })
    });
    assert.equal(badRefusal.status, 400);

    const goodRefusal = await fetch(`${base}/api/alerts/${incident.id}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hospital-pin': '4321' },
      body: JSON.stringify({ status: 'cant_take', reasonId: 'er_full' })
    });
    assert.equal(goodRefusal.status, 200);
    const refusalPayload = await goodRefusal.json();
    assert.equal(refusalPayload.rerouted, true);
    assert.equal(refusalPayload.incident.rerouteCount, 2);

    // 7. Dashboard reflects refusals by reason & reroutes without inventing data
    const dash = await (await fetch(`${base}/api/dashboard`)).json();
    assert.equal(dash.totalReroutes, 2);
    assert.equal(dash.refusalsByReason.er_full, 1);
    assert.equal(dash.refusalsByReason.equipment_down, 1);
    assert.ok(receivedEvents.some((e) => e.type === 'created'));
    assert.ok(receivedEvents.some((e) => e.type === 'rerouted'));

    // 8. Expiring incident & family link returns 410 after TTL
    await new Promise((r) => setTimeout(r, 320));
    const trackExpired = await fetch(`${base}/api/track/${incident.familyToken}`);
    assert.equal(trackExpired.status, 410);
  } finally {
    if (socket) socket.close();
    await appCtx.close();
  }
});
