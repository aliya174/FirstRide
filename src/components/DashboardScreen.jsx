import React, { useEffect, useState } from 'react';
import { TEXT } from '../shared/i18n.js';
import { getSocket } from '../shared/socket.js';
import { REFUSAL_REASONS } from '../../server/validate.js';

export default function DashboardScreen({ lang }) {
  const t = TEXT[lang] || TEXT.en;
  const [metrics, setMetrics] = useState(null);
  const [seeding, setSeeding] = useState(false);

  async function loadMetrics() {
    try {
      const res = await fetch('/api/dashboard');
      if (res.ok) setMetrics(await res.json());
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadMetrics();
    const socket = getSocket();
    if (!socket) return;
    const refresh = () => loadMetrics();
    socket.on('connect', refresh);
    socket.on('incident:created', refresh);
    socket.on('incident:updated', refresh);
    socket.on('incident:rerouted', refresh);
    return () => {
      socket.off('connect', refresh);
      socket.off('incident:created', refresh);
      socket.off('incident:updated', refresh);
      socket.off('incident:rerouted', refresh);
    };
  }, []);

  async function seedDemo() {
    setSeeding(true);
    try {
      const res = await fetch('/api/dashboard/seed-demo', { method: 'POST' });
      if (res.ok) setMetrics(await res.json());
    } finally {
      setSeeding(false);
    }
  }

  const reasonLabels = new Map(
    REFUSAL_REASONS.map((r) => [r.id, lang === 'ta' ? r.labelTa : r.labelEn])
  );

  const refusalEntries = Object.entries(metrics?.refusalsByReason || {});
  const maxRefusal = refusalEntries.reduce((m, [, c]) => Math.max(m, c), 1);

  return (
    <div className="hospital-container">
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <h1 className="big-title" style={{ marginBottom: 4 }}>{t.dashTitle}</h1>
            <p className="lead" style={{ margin: 0 }}>{t.dashSub}</p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {metrics?.demoCount > 0 && <span className="sample-pill">{t.demoBadge}</span>}
            <span className="sample-pill">{t.sampleBadge}</span>
          </div>
        </div>
      </div>

      {metrics && metrics.totalIncidents === 0 && (
        <div className="card stack">
          <p className="lead" style={{ margin: 0 }}>{t.dashEmptyNote}</p>
          <button
            type="button"
            className="chip-btn active"
            onClick={seedDemo}
            disabled={seeding}
            style={{ alignSelf: 'flex-start' }}
          >
            {t.dashSeedDemoBtn}
          </button>
        </div>
      )}

      {metrics && (
        <>
          <div className="alert-grid">
            <div className="card stat-box">
              <div className="stat-label">{t.dashAvgResp}</div>
              <div className="stat-val" style={{ fontSize: '1.6rem' }}>
                {metrics.avgResponseSec !== null ? `${metrics.avgResponseSec}s` : '—'}
              </div>
            </div>
            <div className="card stat-box">
              <div className="stat-label">{t.dashMedResp}</div>
              <div className="stat-val" style={{ fontSize: '1.6rem' }}>
                {metrics.medianResponseSec !== null ? `${metrics.medianResponseSec}s` : '—'}
              </div>
            </div>
            <div className="card stat-box">
              <div className="stat-label">{t.dashReroutes}</div>
              <div className="stat-val" style={{ fontSize: '1.6rem' }}>
                {metrics.totalReroutes}
              </div>
            </div>
            <div className="card stat-box">
              <div className="stat-label">{t.dashTotalInc}</div>
              <div className="stat-val" style={{ fontSize: '1.6rem' }}>
                {metrics.totalIncidents}
                {metrics.demoCount > 0 && (
                  <span className="sample-pill" style={{ marginLeft: 8 }}>
                    {metrics.demoCount} {t.demoBadge}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Refusals by Reason */}
          <div className="card stack">
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{t.dashRefusalsTitle}</h2>
            {refusalEntries.length === 0 ? (
              <div className="hospital-meta">—</div>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {refusalEntries.map(([key, count]) => (
                  <div key={key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: 4 }}>
                      <span>{reasonLabels.get(key) || key}</span>
                      <span>{count}</span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((count / maxRefusal) * 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Incident Timeline */}
          <div className="card stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{t.dashTimelineTitle}</h2>
              {metrics.totalIncidents > 0 && metrics.demoCount === 0 && (
                <button type="button" className="chip-btn subtle" onClick={seedDemo} disabled={seeding}>
                  {t.dashSeedDemoBtn}
                </button>
              )}
            </div>
            {metrics.timeline.length === 0 ? (
              <div className="hospital-meta">—</div>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {metrics.timeline.map((ev) => (
                  <div key={ev.id} className="stat-box timeline-item">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>
                        #{ev.incidentId} • {ev.eventType.toUpperCase()}
                        {ev.isDemo && (
                          <span className="sample-pill" style={{ marginLeft: 8 }}>{t.demoBadge}</span>
                        )}
                      </strong>
                      <span className="hospital-meta" style={{ margin: 0 }}>
                        {new Date(ev.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="hospital-meta" style={{ marginTop: 4 }}>
                      {ev.hospitalName} {ev.detail ? `— ${ev.detail}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
