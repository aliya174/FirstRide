import React, { useEffect, useState } from 'react';
import { TEXT, buildConditionSummary, formatStr } from '../shared/i18n.js';

export default function HospitalScreen({ lang, hospitalsData }) {
  const t = TEXT[lang] || TEXT.en;
  const [alerts, setAlerts] = useState([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState('all');
  const [nowMs, setNowMs] = useState(Date.now());
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    fetch('/api/alerts')
      .then((r) => (r.ok ? r.json() : { alerts: [] }))
      .then((d) => {
        if (active && Array.isArray(d.alerts)) setAlerts(d.alerts);
      })
      .catch(() => {});

    let es = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/events');
      es.addEventListener('init', (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (Array.isArray(parsed.alerts)) setAlerts(parsed.alerts);
        } catch {
          // ignore
        }
      });
      es.addEventListener('alert_created', (ev) => {
        try {
          const item = JSON.parse(ev.data);
          setAlerts((prev) => [item, ...prev.filter((a) => a.id !== item.id)]);
        } catch {
          // ignore
        }
      });
      es.addEventListener('alert_updated', (ev) => {
        try {
          const item = JSON.parse(ev.data);
          setAlerts((prev) => prev.map((a) => (a.id === item.id ? item : a)));
        } catch {
          // ignore
        }
      });
    }

    const tick = setInterval(() => setNowMs(Date.now()), 500);

    return () => {
      active = false;
      if (es) es.close();
      clearInterval(tick);
    };
  }, []);

  async function respond(alertId, status) {
    setBusyId(alertId);
    try {
      const res = await fetch(`/api/alerts/${alertId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        const updated = await res.json();
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      }
    } finally {
      setBusyId(null);
    }
  }

  const visibleAlerts =
    selectedHospitalId === 'all'
      ? alerts
      : alerts.filter((a) => a.hospitalId === selectedHospitalId);

  const hospitals = hospitalsData?.hospitals || [];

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

            return (
              <div key={alert.id} className={`alert-card ${alert.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                    {lang === 'ta' && alert.hospitalNameTa ? alert.hospitalNameTa : alert.hospitalName}
                  </div>
                  <div>
                    {alert.status === 'waiting' && (
                      <span className="sample-pill" style={{ background: '#e0f2fe', borderColor: '#0369a1', color: '#0c4a6e' }}>
                        {formatStr(t.hospStatusWaiting, { sec: secLeft })}
                      </span>
                    )}
                    {alert.status === 'ready' && (
                      <span className="sample-pill" style={{ background: '#ecfdf5', borderColor: '#059669', color: '#065f46' }}>
                        {t.hospStatusReady}
                      </span>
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

                {alert.status === 'waiting' && (
                  <div className="row-2">
                    <button
                      type="button"
                      className="btn btn-huge btn-ready"
                      disabled={busyId === alert.id}
                      onClick={() => respond(alert.id, 'ready')}
                    >
                      ✅ {t.hospBtnReady}
                    </button>
                    <button
                      type="button"
                      className="btn btn-huge btn-cant-take"
                      disabled={busyId === alert.id}
                      onClick={() => respond(alert.id, 'cant_take')}
                    >
                      ✖ {t.hospBtnCantTake}
                    </button>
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
