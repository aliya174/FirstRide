export const ALLOWED_ANSWERS = new Set(['yes', 'no', 'unsure']);

export const CAPABILITY_KEYS = ['hasCT', 'hasNeurosurgery', 'hasSurgery', 'hasBlood'];

export const REFUSAL_REASONS = [
  { id: 'er_full', labelEn: 'ER Full / Divert', labelTa: 'அவசரப் பிரிவு நிரம்பியுள்ளது' },
  { id: 'equipment_down', labelEn: 'CT / Equipment Down', labelTa: 'CT / கருவி பழுது' },
  { id: 'no_surgeon', labelEn: 'No Surgeon On Duty', labelTa: 'அறுவை மருத்துவர் இல்லை' },
  { id: 'no_blood', labelEn: 'No Blood Stock', labelTa: 'இரத்த இருப்பு இல்லை' },
  { id: 'other', labelEn: 'Other Operational Reason', labelTa: 'பிற காரணங்கள்' }
];

const REFUSAL_IDS = new Set(REFUSAL_REASONS.map((r) => r.id));

export function validateOrigin(origin) {
  if (!origin || typeof origin !== 'object') {
    return { ok: false, error: 'origin object is required.' };
  }
  const lat = Number(origin.lat);
  const lng = Number(origin.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: 'origin.lat must be between -90 and 90.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'origin.lng must be between -180 and 180.' };
  }
  return { ok: true, value: { lat, lng } };
}

export function validateAnswers(answers) {
  if (!answers || typeof answers !== 'object') {
    return { ok: false, error: 'answers object is required.' };
  }
  const out = {};
  for (const key of ['breathing', 'awake', 'bleeding']) {
    const val = answers[key];
    if (val !== undefined && val !== null && !ALLOWED_ANSWERS.has(val)) {
      return { ok: false, error: `answers.${key} must be yes, no, or unsure.` };
    }
    out[key] = val || null;
  }
  return { ok: true, value: out };
}

export function validateCapabilityToggle(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body is required.' };
  }
  const { capability, available } = body;
  if (!CAPABILITY_KEYS.includes(capability)) {
    return {
      ok: false,
      error: `capability must be one of: ${CAPABILITY_KEYS.join(', ')}`
    };
  }
  if (typeof available !== 'boolean') {
    return { ok: false, error: 'available must be a boolean.' };
  }
  return { ok: true, value: { capability, available } };
}

export function validateResponsePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body is required.' };
  }
  const { status, reasonId, reasonNote } = body;
  if (status !== 'ready' && status !== 'cant_take') {
    return { ok: false, error: 'status must be "ready" or "cant_take".' };
  }
  if (status === 'cant_take') {
    if (!reasonId || !REFUSAL_IDS.has(reasonId)) {
      return {
        ok: false,
        error: `reasonId is required for cant_take and must be one of: ${Array.from(REFUSAL_IDS).join(', ')}`
      };
    }
  }
  const cleanNote = typeof reasonNote === 'string' ? reasonNote.trim().slice(0, 140) : '';
  return {
    ok: true,
    value: {
      status,
      reasonId: status === 'cant_take' ? reasonId : null,
      reasonNote: cleanNote
    }
  };
}

export function sanitizeLocationLabel(label) {
  if (typeof label !== 'string') return 'Unknown location';
  const cleaned = label.replace(/[<>]/g, '').trim().slice(0, 140);
  return cleaned || 'Unknown location';
}
