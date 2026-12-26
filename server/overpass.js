import { estimateMinutesFromStraightLine, haversineKm } from '../src/shared/matching.js';

const OVERPASS_URL = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const OVERPASS_TIMEOUT_MS = Number(process.env.OVERPASS_TIMEOUT_MS || 5000);
const DEFAULT_RADIUS_M = 7000;

/**
 * Fetches real nearby hospitals from OpenStreetMap Overpass API.
 * Every hospital returned is strictly marked:
 *   isVerified: false
 *   capabilityNotice: "Capability not verified"
 *   hasCT / hasNeurosurgery / hasSurgery / hasBlood: false
 * so matching NEVER assumes trauma capability from raw OSM tags.
 */
export async function findNearbyOsmHospitals(
  origin,
  { db = null, fetchImpl = fetch, radiusMeters = DEFAULT_RADIUS_M } = {}
) {
  const roundedLat = origin.lat.toFixed(2);
  const roundedLng = origin.lng.toFixed(2);
  const cacheKey = `${roundedLat},${roundedLng},${radiusMeters}`;

  if (db) {
    const cached = await db.getOverpassCache(cacheKey);
    if (cached) {
      return {
        hospitals: withDistances(origin, cached.hospitals),
        source: 'overpass-cache',
        fetchedAt: cached.fetchedAt
      };
    }
  }

  const query = `[out:json][timeout:5];(node["amenity"="hospital"](around:${radiusMeters},${origin.lat},${origin.lng});way["amenity"="hospital"](around:${radiusMeters},${origin.lat},${origin.lng}););out center 15;`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);

  try {
    const res = await fetchImpl(OVERPASS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Overpass HTTP ${res.status}`);
    }
    const data = await res.json();
    const elements = Array.isArray(data?.elements) ? data.elements : [];

    const mapped = elements
      .map((el) => {
        const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
        const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
        const name = el.tags?.name || el.tags?.['name:en'] || null;
        if (!name || typeof lat !== 'number' || typeof lng !== 'number') return null;

        return {
          id: `osm-${el.type}-${el.id}`,
          name,
          nameTa: el.tags?.['name:ta'] || name,
          area: el.tags?.['addr:suburb'] || el.tags?.['addr:city'] || 'OpenStreetMap Nearby',
          areaTa: el.tags?.['addr:suburb'] || 'OpenStreetMap அருகில்',
          lat,
          lng,
          phone: el.tags?.phone || el.tags?.['contact:phone'] || '',
          // Strictly unverified — NEVER matched as trauma-capable
          isVerified: false,
          capabilityVerified: false,
          capabilityLabel: 'Capability not verified',
          capabilityLabelTa: 'வசதிகள் சரிபார்க்கப்படவில்லை',
          hasEmergency: false,
          hasCT: false,
          hasNeurosurgery: false,
          hasSurgery: false,
          hasBlood: false,
          source: 'openstreetmap-overpass'
        };
      })
      .filter(Boolean);

    if (db) {
      await db.setOverpassCache(cacheKey, mapped);
    }

    return {
      hospitals: withDistances(origin, mapped),
      source: 'overpass-live',
      fetchedAt: Date.now()
    };
  } catch (err) {
    return {
      hospitals: [],
      source: 'overpass-unavailable',
      error: err.message || 'Overpass unavailable'
    };
  } finally {
    clearTimeout(timer);
  }
}

function withDistances(origin, list) {
  return list
    .map((h) => {
      const distanceKm = Number(haversineKm(origin, h).toFixed(1));
      const travelMinutes = estimateMinutesFromStraightLine(distanceKm);
      return {
        ...h,
        distanceKm,
        travelMinutes,
        timeSource: 'straight-line'
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 12);
}
