export const SAMPLE_LANDMARKS = [
  { id: 'guindy', name: 'Guindy Kathipara Junction', nameTa: 'கிண்டி கத்திப்பாரா சந்திப்பு', lat: 13.0068, lng: 80.2036 },
  { id: 'velachery', name: 'Velachery Bypass Road', nameTa: 'வேளச்சேரி பைபாஸ் சாலை', lat: 12.9815, lng: 80.2180 },
  { id: 'adyar', name: 'Adyar Signal / Madhya Kailash', nameTa: 'அடையாறு / மத்திய கைலாஷ்', lat: 13.0063, lng: 80.2494 },
  { id: 'tnagar', name: 'T. Nagar Panagal Park', nameTa: 'தி. நகர் பனகல் பூங்கா', lat: 13.0418, lng: 80.2341 },
  { id: 'annanagar', name: 'Anna Nagar Roundtana', nameTa: 'அண்ணா நகர் ரவுண்டானா', lat: 13.0850, lng: 80.2101 },
  { id: 'porur', name: 'Porur Junction', nameTa: 'போரூர் சந்திப்பு', lat: 13.0359, lng: 80.1582 },
  { id: 'tambaram', name: 'Tambaram Sanatorium / GST Road', nameTa: 'தாம்பரம் சானடோரியம் / GST சாலை', lat: 12.9370, lng: 80.1305 },
  { id: 'central', name: 'Chennai Central / Park Town', nameTa: 'சென்னை சென்ட்ரல் / பார்க் டவுன்', lat: 13.0827, lng: 80.2707 },
  { id: 'ecr', name: 'Thiruvanmiyur / ECR Start', nameTa: 'திருவான்மியூர் / ECR தொடக்கம்', lat: 12.9830, lng: 80.2594 },
  { id: 'sholinganallur', name: 'Sholinganallur OMR Junction', nameTa: 'சோழிங்கநல்லூர் OMR சந்திப்பு', lat: 12.9010, lng: 80.2279 }
];

/**
 * Matches typed location text against sample landmarks or "lat, lng" coordinates.
 * Works completely offline without needing external geocoding.
 */
export function resolveTypedLocation(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return null;

  // Allow direct "lat, lng" input
  const coordMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return {
        lat,
        lng,
        label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        labelTa: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        source: 'manual-coords'
      };
    }
  }

  const lower = trimmed.toLowerCase();
  const hit = SAMPLE_LANDMARKS.find(
    (lm) =>
      lm.name.toLowerCase().includes(lower) ||
      lm.id.toLowerCase().includes(lower) ||
      lm.nameTa.includes(trimmed)
  );
  if (hit) {
    return {
      lat: hit.lat,
      lng: hit.lng,
      label: hit.name,
      labelTa: hit.nameTa,
      source: 'manual-landmark'
    };
  }
  return null;
}
