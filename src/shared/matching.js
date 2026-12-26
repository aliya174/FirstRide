/**
 * FirstRide matching rules.
 *
 * IMPORTANT MEDICAL & SAFETY NOTE:
 * DEFAULT_MAX_EXTRA_MINUTES (20 minutes) is a configurable policy parameter
 * that requires local emergency physician / trauma-system review before live deployment.
 */
export const DEFAULT_MAX_EXTRA_MINUTES = 20;

// Urban road speed assumption used ONLY when OSRM routing is unavailable.
const FALLBACK_DETOUR_FACTOR = 1.3;
const FALLBACK_SPEED_KMH = 30;

/**
 * Computes straight-line distance in kilometers between two lat/lng points (Haversine).
 */
export function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Estimates travel minutes from straight-line distance when OSRM is unavailable.
 */
export function estimateMinutesFromStraightLine(km) {
  const roadKm = km * FALLBACK_DETOUR_FACTOR;
  const minutes = (roadKm / FALLBACK_SPEED_KMH) * 60;
  return Math.max(1, Math.round(minutes));
}

/**
 * Normalizes driver answers. "unsure" always counts as the serious answer.
 * - breathing: 'yes' | 'no' | 'unsure' -> serious if 'no' or 'unsure'
 * - awake: 'yes' | 'no' | 'unsure' -> serious if 'no' or 'unsure'
 * - bleeding: 'yes' | 'no' | 'unsure' -> serious if 'yes' or 'unsure'
 */
export function normalizeConditions(answers = {}) {
  const notBreathing = answers.breathing === 'no' || answers.breathing === 'unsure';
  const notAwake = answers.awake === 'no' || answers.awake === 'unsure';
  const heavyBleeding = answers.bleeding === 'yes' || answers.bleeding === 'unsure';

  return {
    notBreathing,
    notAwake,
    heavyBleeding
  };
}

/**
 * Returns required hospital capability keys for the observed conditions.
 */
export function getRequiredCapabilities(conditions) {
  if (conditions.notBreathing) {
    return [];
  }
  const req = [];
  if (conditions.notAwake) {
    req.push('hasCT', 'hasNeurosurgery');
  }
  if (conditions.heavyBleeding) {
    req.push('hasSurgery', 'hasBlood');
  }
  return req;
}

function meetsCapabilities(hospital, requiredCaps) {
  // Unverified hospitals (e.g. raw OpenStreetMap Overpass entries) must NEVER be matched as trauma-capable.
  if (hospital.isVerified === false) {
    return false;
  }
  return requiredCaps.every((cap) => Boolean(hospital[cap]));
}

/**
 * Core hospital matching engine.
 *
 * @param {object} params
 * @param {object} params.answers - { breathing, awake, bleeding }
 * @param {Array<object>} params.hospitals - Hospitals list, optionally enriched with travelMinutes, distanceKm, timeSource
 * @param {{lat: number, lng: number}} [params.origin] - Driver coordinates for straight-line fallback
 * @param {Array<string>} [params.excludedIds] - Hospital IDs that responded "Can't take"
 * @param {number} [params.maxExtraMinutes] - Configurable max detour over nearest emergency hospital (default 20)
 */
export function matchHospital({
  answers = {},
  hospitals = [],
  origin = null,
  excludedIds = [],
  maxExtraMinutes = DEFAULT_MAX_EXTRA_MINUTES
}) {
  const conditions = normalizeConditions(answers);
  const excludedSet = new Set(excludedIds);

  // Enrich hospitals with fallback straight-line distance/time if OSRM time wasn't supplied
  const candidates = hospitals
    .filter((h) => h.hasEmergency && !excludedSet.has(h.id))
    .map((h) => {
      const distanceKm =
        typeof h.distanceKm === 'number'
          ? h.distanceKm
          : origin
            ? Number(haversineKm(origin, h).toFixed(1))
            : 0;
      const travelMinutes =
        typeof h.travelMinutes === 'number'
          ? Math.max(1, Math.round(h.travelMinutes))
          : origin
            ? estimateMinutesFromStraightLine(distanceKm)
            : 999;
      const timeSource = h.timeSource || 'straight-line';
      return {
        ...h,
        distanceKm,
        travelMinutes,
        timeSource
      };
    })
    .sort((a, b) => a.travelMinutes - b.travelMinutes || a.distanceKm - b.distanceKm);

  if (candidates.length === 0) {
    return {
      hospital: null,
      conditions,
      requiredCapabilities: getRequiredCapabilities(conditions),
      ruleApplied: 'no_hospitals_available',
      needsCprHelpFrom108: conditions.notBreathing,
      pressWoundFirmly: conditions.heavyBleeding,
      detourOverridden: false,
      extraMinutesOverNearest: 0,
      maxExtraMinutes,
      reasonEn: 'No remaining hospitals in the list. Call 108 immediately.',
      reasonTa: 'பட்டியலில் வேறு மருத்துவமனைகள் இல்லை. உடனடியாக 108-ஐ அழைக்கவும்.',
      alternatives: []
    };
  }

  const nearestEmergency = candidates[0];
  const requiredCapabilities = getRequiredCapabilities(conditions);

  // Rule 1: Not breathing normally -> get CPR help from 108 now + nearest emergency hospital
  if (conditions.notBreathing) {
    return {
      hospital: nearestEmergency,
      conditions,
      requiredCapabilities: [],
      ruleApplied: 'not_breathing_cpr_nearest',
      needsCprHelpFrom108: true,
      pressWoundFirmly: conditions.heavyBleeding,
      detourOverridden: false,
      extraMinutesOverNearest: 0,
      maxExtraMinutes,
      reasonEn:
        'Person may not be breathing normally. Get CPR help from 108 immediately and go to the nearest emergency hospital.',
      reasonTa:
        'நபர் சாதாரணமாக மூச்சு விடாமல் இருக்கலாம். உடனடியாக 108-ல் CPR உதவி கேட்டு அருகிலுள்ள அவசர மருத்துவமனைக்குச் செல்லுங்கள்.',
      alternatives: candidates.slice(1)
    };
  }

  // Rule 6: No serious signs -> nearest emergency hospital
  if (requiredCapabilities.length === 0) {
    return {
      hospital: nearestEmergency,
      conditions,
      requiredCapabilities,
      ruleApplied: 'no_serious_signs_nearest',
      needsCprHelpFrom108: false,
      pressWoundFirmly: false,
      detourOverridden: false,
      extraMinutesOverNearest: 0,
      maxExtraMinutes,
      reasonEn:
        'No breathing, wakefulness, or heavy bleeding signs reported. Nearest emergency hospital selected.',
      reasonTa:
        'மூச்சுத் திணறல், மயக்கம் அல்லது அதிக இரத்தப்போக்கு இல்லை. அருகிலுள்ள அவசர மருத்துவமனை தேர்ந்தெடுக்கப்பட்டது.',
      alternatives: candidates.slice(1)
    };
  }

  // Rules 2, 3, 4: Specific capability requirements
  const capableCandidates = candidates.filter((h) => meetsCapabilities(h, requiredCapabilities));

  let ruleApplied = 'capable_match';
  let needLabelEn = '';
  let needLabelTa = '';

  if (conditions.notAwake && conditions.heavyBleeding) {
    ruleApplied = 'both_all_four';
    needLabelEn = 'CT, neurosurgery, surgery, and blood';
    needLabelTa = 'CT, நரம்பியல் அறுவை சிகிச்சை, அறுவை சிகிச்சை மற்றும் இரத்த வங்கி';
  } else if (conditions.notAwake) {
    ruleApplied = 'not_awake_ct_neuro';
    needLabelEn = 'CT and neurosurgery';
    needLabelTa = 'CT மற்றும் நரம்பியல் அறுவை சிகிச்சை';
  } else if (conditions.heavyBleeding) {
    ruleApplied = 'heavy_bleeding_surgery_blood';
    needLabelEn = 'surgery and blood';
    needLabelTa = 'அறுவை சிகிச்சை மற்றும் இரத்த வங்கி';
  }

  if (capableCandidates.length === 0) {
    return {
      hospital: nearestEmergency,
      conditions,
      requiredCapabilities,
      ruleApplied: `${ruleApplied}_no_capable_fallback`,
      needsCprHelpFrom108: false,
      pressWoundFirmly: conditions.heavyBleeding,
      detourOverridden: true,
      extraMinutesOverNearest: 0,
      maxExtraMinutes,
      reasonEn: `No available hospital in the list has ${needLabelEn}. Nearest emergency hospital selected for urgent care.`,
      reasonTa: `பட்டியலில் ${needLabelTa} வசதி கொண்ட மருத்துவமனை இல்லை. உடனடி சிகிச்சைக்காக அருகிலுள்ள அவசர மருத்துவமனை தேர்ந்தெடுக்கப்பட்டது.`,
      alternatives: candidates.slice(1)
    };
  }

  const bestCapable = capableCandidates[0];
  const extraMinutes = bestCapable.travelMinutes - nearestEmergency.travelMinutes;

  // Rule 5: Over 20 minutes farther than nearest emergency hospital -> choose nearest and say why
  if (extraMinutes > maxExtraMinutes) {
    return {
      hospital: nearestEmergency,
      conditions,
      requiredCapabilities,
      ruleApplied: `${ruleApplied}_detour_over_limit`,
      needsCprHelpFrom108: false,
      pressWoundFirmly: conditions.heavyBleeding,
      detourOverridden: true,
      extraMinutesOverNearest: extraMinutes,
      maxExtraMinutes,
      skippedCapableHospital: bestCapable,
      reasonEn: `Nearest hospital with ${needLabelEn} is ${extraMinutes} min farther (over the ${maxExtraMinutes}-min limit), so the nearest emergency hospital was chosen to save time.`,
      reasonTa: `${needLabelEn} வசதி கொண்ட மருத்துவமனை ${extraMinutes} நிமிடம் கூடுதல் தூரத்தில் உள்ளது (${maxExtraMinutes} நிமிட வரம்பை விட அதிகம்). நேரத்தைச் சேமிக்க அருகிலுள்ள அவசர மருத்துவமனை தேர்ந்தெடுக்கப்பட்டது.`,
      alternatives: candidates.filter((h) => h.id !== nearestEmergency.id)
    };
  }

  return {
    hospital: bestCapable,
    conditions,
    requiredCapabilities,
    ruleApplied,
    needsCprHelpFrom108: false,
    pressWoundFirmly: conditions.heavyBleeding,
    detourOverridden: false,
    extraMinutesOverNearest: extraMinutes,
    maxExtraMinutes,
    reasonEn: `Has ${needLabelEn}${extraMinutes > 0 ? ` (${extraMinutes} min farther than nearest emergency hospital, within ${maxExtraMinutes}-min limit)` : ' and is the nearest match'}.`,
    reasonTa: `${needLabelTa} வசதி உள்ளது${extraMinutes > 0 ? ` (அருகிலுள்ள அவசர மருத்துவமனையை விட ${extraMinutes} நிமிடம் கூடுதல், ${maxExtraMinutes} நிமிட வரம்பிற்குள்)` : ' மற்றும் மிக அருகில் உள்ளது'}.`,
    alternatives: candidates.filter((h) => h.id !== bestCapable.id)
  };
}
