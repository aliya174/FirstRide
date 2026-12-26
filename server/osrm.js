import { estimateMinutesFromStraightLine, haversineKm } from '../src/shared/matching.js';

const OSRM_BASE_URL = process.env.OSRM_BASE_URL || 'https://router.project-osrm.org';
const OSRM_TIMEOUT_MS = Number(process.env.OSRM_TIMEOUT_MS || 3000);

/**
 * Fetches driving durations from OSRM Table API from one origin to all hospitals.
 * Falls back cleanly to Haversine straight-line estimates if OSRM fails or times out,
 * labelling every hospital's timeSource as "osrm" or "straight-line".
 */
export async function enrichHospitalsWithTravelTimes(origin, hospitals, fetchImpl = fetch) {
  if (!origin || typeof origin.lat !== 'number' || typeof origin.lng !== 'number') {
    return { hospitals, routingSource: 'straight-line' };
  }

  // Fallback helper used if OSRM is unreachable or returns invalid data
  const buildStraightLine = () => {
    const list = hospitals.map((h) => {
      const distanceKm = Number(haversineKm(origin, h).toFixed(1));
      const travelMinutes = estimateMinutesFromStraightLine(distanceKm);
      return {
        ...h,
        distanceKm,
        travelMinutes,
        timeSource: 'straight-line'
      };
    });
    return { hospitals: list, routingSource: 'straight-line' };
  };

  if (hospitals.length === 0) {
    return { hospitals: [], routingSource: 'osrm' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OSRM_TIMEOUT_MS);

  try {
    const coords = [
      `${origin.lng},${origin.lat}`,
      ...hospitals.map((h) => `${h.lng},${h.lat}`)
    ].join(';');
    const destinations = hospitals.map((_, idx) => idx + 1).join(';');
    const url = `${OSRM_BASE_URL}/table/v1/driving/${coords}?sources=0&destinations=${destinations}&annotations=duration,distance`;

    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) {
      return buildStraightLine();
    }
    const data = await res.json();
    const durations = data?.durations?.[0];
    const distances = data?.distances?.[0];

    if (!Array.isArray(durations) || durations.length !== hospitals.length) {
      return buildStraightLine();
    }

    let anyStraightLine = false;
    const enriched = hospitals.map((h, i) => {
      const durSec = durations[i];
      const distM = Array.isArray(distances) ? distances[i] : null;
      const straightKm = Number(haversineKm(origin, h).toFixed(1));

      if (typeof durSec === 'number' && Number.isFinite(durSec) && durSec >= 0) {
        return {
          ...h,
          travelMinutes: Math.max(1, Math.round(durSec / 60)),
          distanceKm:
            typeof distM === 'number' && Number.isFinite(distM)
              ? Number((distM / 1000).toFixed(1))
              : straightKm,
          timeSource: 'osrm'
        };
      }

      anyStraightLine = true;
      return {
        ...h,
        distanceKm: straightKm,
        travelMinutes: estimateMinutesFromStraightLine(straightKm),
        timeSource: 'straight-line'
      };
    });

    return {
      hospitals: enriched,
      routingSource: anyStraightLine ? 'mixed' : 'osrm'
    };
  } catch {
    return buildStraightLine();
  } finally {
    clearTimeout(timer);
  }
}
