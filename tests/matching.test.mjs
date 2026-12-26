import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAX_EXTRA_MINUTES,
  matchHospital,
  normalizeConditions
} from '../src/shared/matching.js';
import { enrichHospitalsWithTravelTimes } from '../server/osrm.js';
import { createAlertStore } from '../server/alerts.js';
import { resolveTypedLocation } from '../src/shared/landmarks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleData = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'hospitals.json'), 'utf8')
);

// Controlled synthetic hospital set to verify every rule unambiguously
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
  const c1 = normalizeConditions({ breathing: 'unsure', awake: 'yes', bleeding: 'no' });
  assert.equal(c1.notBreathing, true);
  assert.equal(c1.notAwake, false);
  assert.equal(c1.heavyBleeding, false);

  const c2 = normalizeConditions({ breathing: 'yes', awake: 'unsure', bleeding: 'no' });
  assert.equal(c2.notBreathing, false);
  assert.equal(c2.notAwake, true);
  assert.equal(c2.heavyBleeding, false);

  const c3 = normalizeConditions({ breathing: 'yes', awake: 'yes', bleeding: 'unsure' });
  assert.equal(c3.notBreathing, false);
  assert.equal(c3.notAwake, false);
  assert.equal(c3.heavyBleeding, true);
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
    assert.match(res.reasonEn, /CPR help from 108/i);
  }
});

test('Rule 2: Not awake (breathing normally, no heavy bleeding) -> needs CT and neurosurgery', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'no' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'ct-neuro-only');
  assert.equal(res.ruleApplied, 'not_awake_ct_neuro');
  assert.deepEqual(res.requiredCapabilities, ['hasCT', 'hasNeurosurgery']);
});

test('Rule 3: Heavy bleeding (breathing normally, awake) -> needs surgery and blood', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'yes', bleeding: 'yes' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'surg-blood-only');
  assert.equal(res.pressWoundFirmly, true);
  assert.equal(res.ruleApplied, 'heavy_bleeding_surgery_blood');
  assert.deepEqual(res.requiredCapabilities, ['hasSurgery', 'hasBlood']);
});

test('Rule 4: Both not awake and heavy bleeding -> needs all four (CT, neurosurgery, surgery, blood)', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'all-four');
  assert.equal(res.pressWoundFirmly, true);
  assert.equal(res.ruleApplied, 'both_all_four');
  assert.deepEqual(res.requiredCapabilities, ['hasCT', 'hasNeurosurgery', 'hasSurgery', 'hasBlood']);
});

test('Rule 5: Capable hospital over 20 minutes farther -> chooses nearest emergency hospital and explains why', () => {
  const farCapableSet = TEST_HOSPITALS.map((h) =>
    h.id === 'all-four' ? { ...h, travelMinutes: 30 } : h
  ); // 30 - 5 = 25 > 20
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: farCapableSet,
    maxExtraMinutes: DEFAULT_MAX_EXTRA_MINUTES
  });
  assert.equal(res.hospital.id, 'nearest-basic');
  assert.equal(res.detourOverridden, true);
  assert.equal(res.extraMinutesOverNearest, 25);
  assert.match(res.reasonEn, /25 min farther/);
});

test('Rule 5b: Max extra minutes is configurable', () => {
  const farCapableSet = TEST_HOSPITALS.map((h) =>
    h.id === 'all-four' ? { ...h, travelMinutes: 30 } : h
  );
  // With configurable limit raised to 30 min, 25 min extra is allowed
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'yes' },
    hospitals: farCapableSet,
    maxExtraMinutes: 30
  });
  assert.equal(res.hospital.id, 'all-four');
  assert.equal(res.detourOverridden, false);
});

test('Rule 6: No serious signs -> nearest emergency hospital', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'yes', bleeding: 'no' },
    hospitals: TEST_HOSPITALS
  });
  assert.equal(res.hospital.id, 'nearest-basic');
  assert.equal(res.ruleApplied, 'no_serious_signs_nearest');
  assert.equal(res.needsCprHelpFrom108, false);
  assert.equal(res.pressWoundFirmly, false);
});

test('Hospital "Can\'t take" exclusion picks the next best hospital', () => {
  const res = matchHospital({
    answers: { breathing: 'yes', awake: 'no', bleeding: 'no' },
    hospitals: TEST_HOSPITALS,
    excludedIds: ['ct-neuro-only']
  });
  // Next hospital with CT & neurosurgery within 20 min of nearest (19 - 5 = 14 <= 20)
  assert.equal(res.hospital.id, 'all-four');
});

test('OSRM travel time used when available, straight-line labelled fallback when OSRM fails', async () => {
  const origin = { lat: 13.0068, lng: 80.2036 };
  const subset = sampleData.hospitals.slice(0, 2);

  // Mock successful OSRM response
  const mockOkFetch = async () => ({
    ok: true,
    json: async () => ({
      durations: [[600, 1200]], // 10 min, 20 min
      distances: [[4200, 8400]]
    })
  });
  const okResult = await enrichHospitalsWithTravelTimes(origin, subset, mockOkFetch);
  assert.equal(okResult.routingSource, 'osrm');
  assert.equal(okResult.hospitals[0].timeSource, 'osrm');
  assert.equal(okResult.hospitals[0].travelMinutes, 10);

  // Mock failing OSRM response -> straight-line fallback
  const mockFailFetch = async () => {
    throw new Error('Network unavailable');
  };
  const fallbackResult = await enrichHospitalsWithTravelTimes(origin, subset, mockFailFetch);
  assert.equal(fallbackResult.routingSource, 'straight-line');
  assert.equal(fallbackResult.hospitals[0].timeSource, 'straight-line');
  assert.ok(fallbackResult.hospitals[0].travelMinutes >= 1);
  assert.ok(fallbackResult.hospitals[0].distanceKm > 0);
});

test('Alert store handles Ready, Can\'t take, and 30s timeout without storing names', async () => {
  const events = [];
  const store = createAlertStore({
    timeoutMs: 60,
    onChange: (ev, data) => events.push({ ev, data })
  });

  const a1 = store.createAlert({
    hospitalId: 'h1',
    hospitalName: 'Hospital 1',
    conditions: { notBreathing: false, notAwake: true, heavyBleeding: false },
    locationLabel: 'Guindy',
    travelMinutes: 10
  });
  assert.equal(a1.status, 'waiting');
  assert.equal('victimName' in a1, false);

  const readyRes = store.respondToAlert(a1.id, 'ready');
  assert.equal(readyRes.status, 'ready');

  const a2 = store.createAlert({
    hospitalId: 'h2',
    hospitalName: 'Hospital 2',
    conditions: { notBreathing: false, notAwake: false, heavyBleeding: true },
    locationLabel: 'Adyar',
    travelMinutes: 8
  });
  const cantTakeRes = store.respondToAlert(a2.id, 'cant_take');
  assert.equal(cantTakeRes.status, 'cant_take');

  const a3 = store.createAlert({
    hospitalId: 'h3',
    hospitalName: 'Hospital 3',
    conditions: { notBreathing: false, notAwake: false, heavyBleeding: false },
    locationLabel: 'Porur',
    travelMinutes: 6
  });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(store.getAlert(a3.id).status, 'timeout');
  assert.ok(events.some((e) => e.ev === 'alert_updated' && e.data.status === 'timeout'));

  store.dispose();
});

test('Manual location typing resolves landmarks and coordinates offline', () => {
  const lm = resolveTypedLocation('Guindy');
  assert.ok(lm);
  assert.equal(lm.source, 'manual-landmark');

  const coords = resolveTypedLocation('13.01, 80.22');
  assert.ok(coords);
  assert.equal(coords.lat, 13.01);
  assert.equal(coords.lng, 80.22);
  assert.equal(coords.source, 'manual-coords');
});
