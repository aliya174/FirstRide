import crypto from 'node:crypto';

export const DEFAULT_ALERT_TIMEOUT_MS = 30_000;

/**
 * In-memory alert store managing the 30-second hospital response timer.
 * Stores NO victim names and NO medical diagnoses — only observed signs,
 * location label/coords, hospital ID, and timestamps.
 */
export function createAlertStore({ timeoutMs = DEFAULT_ALERT_TIMEOUT_MS, onChange = () => {} } = {}) {
  const alerts = new Map();
  const timers = new Map();

  function serialize(alert) {
    return {
      id: alert.id,
      hospitalId: alert.hospitalId,
      hospitalName: alert.hospitalName,
      hospitalNameTa: alert.hospitalNameTa,
      conditions: alert.conditions,
      locationLabel: alert.locationLabel,
      locationCoords: alert.locationCoords,
      travelMinutes: alert.travelMinutes,
      timeSource: alert.timeSource,
      status: alert.status, // 'waiting' | 'ready' | 'cant_take' | 'timeout'
      createdAt: alert.createdAt,
      expiresAt: alert.expiresAt,
      respondedAt: alert.respondedAt || null
    };
  }

  function clearTimer(id) {
    const t = timers.get(id);
    if (t) {
      clearTimeout(t);
      timers.delete(id);
    }
  }

  function createAlert({
    hospitalId,
    hospitalName,
    hospitalNameTa,
    conditions,
    locationLabel,
    locationCoords,
    travelMinutes,
    timeSource
  }) {
    const now = Date.now();
    const id = crypto.randomUUID().slice(0, 8);
    const alert = {
      id,
      hospitalId,
      hospitalName,
      hospitalNameTa: hospitalNameTa || hospitalName,
      conditions: {
        notBreathing: Boolean(conditions?.notBreathing),
        notAwake: Boolean(conditions?.notAwake),
        heavyBleeding: Boolean(conditions?.heavyBleeding)
      },
      locationLabel: String(locationLabel || 'Unknown location').slice(0, 140),
      locationCoords: locationCoords || null,
      travelMinutes: Number(travelMinutes) || 1,
      timeSource: timeSource || 'straight-line',
      status: 'waiting',
      createdAt: now,
      expiresAt: now + timeoutMs,
      respondedAt: null
    };

    alerts.set(id, alert);

    const timer = setTimeout(() => {
      const current = alerts.get(id);
      if (current && current.status === 'waiting') {
        current.status = 'timeout';
        current.respondedAt = Date.now();
        timers.delete(id);
        onChange('alert_updated', serialize(current));
      }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    timers.set(id, timer);

    const payload = serialize(alert);
    onChange('alert_created', payload);
    return payload;
  }

  function respondToAlert(id, decision) {
    const alert = alerts.get(id);
    if (!alert) return null;
    if (alert.status !== 'waiting') {
      return serialize(alert);
    }

    if (decision !== 'ready' && decision !== 'cant_take') {
      throw new Error('Decision must be "ready" or "cant_take"');
    }

    clearTimer(id);
    alert.status = decision;
    alert.respondedAt = Date.now();

    const payload = serialize(alert);
    onChange('alert_updated', payload);
    return payload;
  }

  function getAlert(id) {
    const a = alerts.get(id);
    return a ? serialize(a) : null;
  }

  function listAlerts() {
    return Array.from(alerts.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map(serialize);
  }

  function dispose() {
    for (const id of timers.keys()) {
      clearTimer(id);
    }
  }

  return {
    createAlert,
    respondToAlert,
    getAlert,
    listAlerts,
    dispose
  };
}
