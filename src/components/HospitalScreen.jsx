import React, { useEffect, useRef, useState } from 'react';
import { TEXT, buildConditionSummary, formatStr } from '../shared/i18n.js';
import { getSocket } from '../shared/socket.js';
import { playHospitalChime } from '../shared/audio.js';
import { REFUSAL_REASONS } from '../../server/validate.js';
import LiveMap from './LiveMap.jsx';

const PIN_STORAGE_KEY = 'firstride_hospital_pin';

export default function HospitalScreen({ lang, hospitalsData, onHospitalsUpdated }) {
  const t = TEXT[lang] || TEXT.en;
  const [pin, setPin] = useState(() => sessionStorage.getItem(PIN_STORAGE_KEY) || '');
  const [pinInput, setPinInput] = useState('');
  const [unlocked, setUnlocked] = useState(() => Boolean(sessionStorage.getItem(PIN_STORAGE_KEY)));
  const [pinError, setPinError] = useState(false);

  const [alerts, setAlerts] = useState([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState('all');
  const [nowMs, setNowMs] = useState(Date.now());
  const [busyId, setBusyId] = useState(null);
  const [refusingId, setRefusingId] = useState(null);
  const [refusalReasonId, setRefusalReasonId] = useState(REFUSAL_REASONS[0].id);

  const lastChimeIdsRef = useRef(new Set());

  async function unlockWithPin(e) {
    e.preventDefault();
    setPinError(false);
    try {
      const res = await fetch('/api/hospital/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pinInput,
          hospitalId: selectedHospitalId === 'all' ? null : selectedHospitalId
        })
      });
      if (!res.ok) {
        setPinError(true);
        return;
      }
      sessionStorage.setItem(PIN_STORAGE_KEY, pinInput);
      setPin(pinInput);
      setUnlocked(true);
    } catch {
      setPinError(true);
    }
  }

  useEffect(() => {
    let active = true;
    const fetchAlerts = () => {
      fetch('/api/alerts')
        .then((r) => (r.ok ? r.json() : { alerts: [] }))
        .then((d) => {
          if (active && Array.isArray(d.alerts)) setAlerts(d.alerts);
        })
        .catch(() => {});
    };

    fetchAlerts();

    const socket = getSocket();
    if (socket) {
      const onConnect = () => {
        fetchAlerts();
        fetch('/api/hospitals')
          .then((r) => (r.ok ? r.json() : null))
          .then((meta) => {
            if (active && meta && onHospitalsUpdated) onHospitalsUpdated(meta);
          })
          .catch(() => {});
      };
      const onCreated = (item) => {
        setAlerts((prev) => [item, ...prev.filter((a) => a.id !== item.id)]);
        playHospitalChime();
      };
      const onUpdated = (item) => {
        if (!item?.id) return;
        setAlerts((prev) => prev.map((a) => (a.id === item.id ? item : a)));
      };
      const onHospUpdated = (meta) => {
        if (meta && onHospitalsUpdated) onHospitalsUpdated(meta);
      };

      socket.on('connect', onConnect);
      socket.on('incident:created', onCreated);
      socket.on('incident:updated', onUpdated);
      socket.on('hospitals:updated', onHospUpdated);

      return () => {
        active = false;
        socket.off('connect', onConnect);
        socket.off('incident:created', onCreated);
        socket.off('incident:updated', onUpdated);
        socket.off('hospitals:updated', onHospUpdated);
      };
    }
  }, []);

  // Gentle chime repeat while an unacknowledged waiting alert exists
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 500);
    const chimeTimer = setInterval(() => {
      const hasUnacked = alerts.some(
        (a) =>
          a.status === 'waiting' &&
          !a.acknowledged &&
          (selectedHospitalId === 'all' || a.hospitalId === selectedHospitalId)
      );
      if (hasUnacked) {
        playHospitalChime();
      }
    }, 4500);

    return () => {
      clearInterval(tick);
      clearInterval(chimeTimer);
    };
  }, [alerts, selectedHospitalId]);

  useEffect(() => {
    for (const a of alerts) {
      if (a.status === 'waiting' && !a.acknowledged && !lastChimeIdsRef.current.has(a.id)) {
        lastChimeIdsRef.current.add(a.id);
        playHospitalChime();
      }
    }
  }, [alerts]);

  async function toggleCapability(hospitalId, capability, currentVal) {
    try {
      const res = await fetch(`/api/hospitals/${hospitalId}/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hospital-pin': pin
        },
        body: JSON.stringify({ capability, available: !currentVal })
      });
      if (res.status === 401) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (onHospitalsUpdated && data.hospitals) {
          onHospitalsUpdated({ ...hospitalsData, hospitals: data.hospitals });
        }
      }
    } catch {
      // ignore
    }
  }

  async function acknowledge(alertId) {
    try {
      const res = await fetch(`/api/alerts/${alertId}/acknowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hospital-pin': pin
        }
      });
      if (res.status === 401) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const updated = await res.json();
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      }
    } catch {
      // ignore
    }
  }

  async function respondReady(alertId) {
    setBusyId(alertId);
    try {
      const res = await fetch(`/api/alerts/${alertId}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hospital-pin': pin
        },
        body: JSON.stringify({ status: 'ready' })
      });
      if (res.status === 401) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const updated = await res.json();
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function confirmCantTake(alertId) {
    setBusyId(alertId);
    try {
      const res = await fetch(`/api/alerts/${alertId}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hospital-pin': pin
        },
        body: JSON.stringify({
          status: 'cant_take',
          reasonId: refusalReasonId
        })
      });
      if (res.status === 401) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const payload = await res.json();
        const updated = payload.incident || payload;
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        setRefusingId(null);
      }
    } finally {
      setBusyId(null);
    }
  }

  const hospitals = hospitalsData?.hospitals || [];
  const hospitalById = new Map(hospitals.map((h) => [h.id, h]));

  const visibleAlerts =
    selectedHospitalId === 'all'
      ? alerts
      : alerts.filter((a) => a.hospitalId === selectedHospitalId);

  const controlledHospitals =
    selectedHospitalId === 'all'
      ? hospitals.slice(0, 4)
      : hospitals.filter((h) => h.id === selectedHospitalId);

  return (
    <div className="hospital-container">
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <h1 className="big-title" style={{ marginBottom: 4 }}>{t.hospHeader}</h1>
            <p className="lead" style={{ margin: 0 }}>{t.hospSub}</p>
          </div>
          <span className="sample-pill">{t.sampleBadge}</span>
        </div>

        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label htmlFor="hospital-filter" style={{ fontWeight: 700 }}>{t.hospFilterLabel}</label>
          <select
            id="hospital-filter"
            className="text-input"
            style={{ width: 'auto', minHeight: 46, flex: '1 1 260px' }}
            value={selectedHospitalId}
            onChange={(e) => setSelectedHospitalId(e.target.value)}
          >
            <option value="all">{t.hospFilterAll}</option>
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {lang === 'ta' && h.nameTa ? h.nameTa : h.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Hospital PIN Gate for Capability Toggles and Alert Responses */}
      {!unlocked ? (
        <form onSubmit={unlockWithPin} className="card stack">
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>🔒 {t.hospPinTitle}</h2>
          <p className="lead" style={{ margin: 0 }}>{t.hospPinHint}</p>
          <div className="row-2">
            <input
              type="password"
              inputMode="numeric"
              className="text-input"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError(false);
              }}
              placeholder={t.hospPinPlaceholder}
            />
            <button type="submit" className="btn btn-huge btn-calm" style={{ minHeight: 54, fontSize: '1.05rem' }}>
              {t.hospPinUnlock}
            </button>
          </div>
          {pinError && <div className="banner emergency">{t.hospPinError}</div>}
        </form>
      ) : (
        /* Live Capability Controls */
        <div className="card stack">
          <div style={{ fontWeight: 800, fontSize: '1.08rem' }}>⚙️ {t.hospControlsTitle}</div>
          <div className="stack" style={{ gap: 10 }}>
            {controlledHospitals.map((h) => (
              <div key={h.id} className="stat-box stack" style={{ gap: 8 }}>
                <div style={{ fontWeight: 800 }}>
                  {lang === 'ta' && h.nameTa ? h.nameTa : h.name}
                </div>
                <div className="toggle-row">
                  {[
                    ['hasCT', t.capCT],
                    ['hasNeurosurgery', t.capNeuro],
                    ['hasSurgery', t.capSurgery],
                    ['hasBlood', t.capBlood]
                  ].map(([capKey, label]) => {
                    const isOn = Boolean(h[capKey]);
                    return (
                      <button
                        key={capKey}
                        type="button"
                        className={`toggle-pill ${isOn ? 'on' : 'off'}`}
                        onClick={() => toggleCapability(h.id, capKey, isOn)}
                      >
                        <span>{label}:</span>{' '}
                        <strong>{isOn ? t.hospAvail : t.hospNotNow}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Incoming Alerts */}
      {visibleAlerts.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>{t.hospNoAlerts}</div>
          <p className="lead" style={{ marginTop: 8, marginBottom: 0 }}>{t.hospNoAlertsHint}</p>
        </div>
      ) : (
        <div className="stack">
          {visibleAlerts.map((alert) => {
            const secLeft = Math.max(0, Math.ceil((alert.expiresAt - nowMs) / 1000));
            const timeLabel = new Date(alert.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            });
            const conditionText = buildConditionSummary(alert.conditions || {}, lang);
            const destHosp = hospitalById.get(alert.hospitalId);

            return (
              <div key={alert.id} className={`alert-card ${alert.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                    {lang === 'ta' && alert.hospitalNameTa ? alert.hospitalNameTa : alert.hospitalName}
                    {alert.rerouteCount > 0 && (
                      <span className="sample-pill" style={{ marginLeft: 8 }}>
                        {formatStr(t.hospRerouteBadge, { n: alert.rerouteCount })}
                      </span>
                    )}
                  </div>
                  <div>
                    {alert.status === 'waiting' && (
                      <span className="sample-pill status-waiting">
                        {formatStr(t.hospStatusWaiting, { sec: secLeft })}
                      </span>
                    )}
                    {alert.status === 'ready' && (
                      <span className="sample-pill status-ready">{t.hospStatusReady}</span>
                    )}
                    {alert.status === 'cant_take' && (
                      <span className="sample-pill">{t.hospStatusCantTake}</span>
                    )}
                    {alert.status === 'timeout' && (
                      <span className="sample-pill">{t.hospStatusTimeout}</span>
                    )}
                  </div>
                </div>

                <div className="alert-grid">
                  <div className="stat-box">
                    <div className="stat-label">{t.hospCondition}</div>
                    <div className="stat-val">{conditionText}</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">{t.hospLocation}</div>
                    <div className="stat-val">{alert.locationLabel}</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">{t.hospTime}</div>
                    <div className="stat-val">
                      {timeLabel} (~{alert.travelMinutes} min)
                    </div>
                  </div>
                </div>

                {/* Live Vehicle Map for active alerts */}
                {destHosp && alert.currentCoords && (
                  <LiveMap
                    vehicleCoords={alert.currentCoords}
                    hospitalCoords={{ lat: destHosp.lat, lng: destHosp.lng }}
                    hospitalLabel={lang === 'ta' ? alert.hospitalNameTa : alert.hospitalName}
                    dark
                    height={190}
                  />
                )}

                {unlocked && alert.status === 'waiting' && (
                  <div className="stack">
                    {!alert.acknowledged ? (
                      <button
                        type="button"
                        className="btn btn-huge btn-accent"
                        style={{ minHeight: 56, fontSize: '1.05rem' }}
                        onClick={() => acknowledge(alert.id)}
                      >
                        🔔 {t.hospAckBtn}
                      </button>
                    ) : (
                      <div className="hospital-meta" style={{ color: '#34d399', fontWeight: 700 }}>
                        ✓ {t.hospAckedLabel}
                      </div>
                    )}

                    {refusingId === alert.id ? (
                      <div className="stat-box stack" style={{ gap: 10 }}>
                        <label htmlFor={`reason-${alert.id}`} style={{ fontWeight: 800 }}>
                          {t.hospSelectReason}
                        </label>
                        <select
                          id={`reason-${alert.id}`}
                          className="text-input"
                          value={refusalReasonId}
                          onChange={(e) => setRefusalReasonId(e.target.value)}
                        >
                          {REFUSAL_REASONS.map((r) => (
                            <option key={r.id} value={r.id}>
                              {lang === 'ta' ? r.labelTa : r.labelEn}
                            </option>
                          ))}
                        </select>
                        <div className="row-2">
                          <button
                            type="button"
                            className="btn btn-huge btn-cant-take"
                            style={{ minHeight: 56, fontSize: '1.05rem' }}
                            disabled={busyId === alert.id}
                            onClick={() => confirmCantTake(alert.id)}
                          >
                            {t.hospConfirmRefusal}
                          </button>
                          <button
                            type="button"
                            className="btn btn-huge btn-outline"
                            style={{ minHeight: 56, fontSize: '1.05rem' }}
                            onClick={() => setRefusingId(null)}
                          >
                            {t.hospCancel}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="row-2">
                        <button
                          type="button"
                          className="btn btn-huge btn-ready"
                          disabled={busyId === alert.id}
                          onClick={() => respondReady(alert.id)}
                        >
                          ✅ {t.hospBtnReady}
                        </button>
                        <button
                          type="button"
                          className="btn btn-huge btn-cant-take"
                          disabled={busyId === alert.id}
                          onClick={() => setRefusingId(alert.id)}
                        >
                          ✖ {t.hospBtnCantTake}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
