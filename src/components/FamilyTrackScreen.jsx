import React, { useEffect, useState } from 'react';
import { TEXT, formatStr } from '../shared/i18n.js';
import { getSocket } from '../shared/socket.js';
import LiveMap from './LiveMap.jsx';

export default function FamilyTrackScreen({ token, lang }) {
  const t = TEXT[lang] || TEXT.en;
  const [data, setData] = useState(null);
  const [errorState, setErrorState] = useState(null); // null | 'expired' | 'not_found'

  useEffect(() => {
    let active = true;
    const loadTrack = () => {
      fetch(`/api/track/${token}`)
        .then(async (res) => {
          if (res.status === 410) {
            if (active) setErrorState('expired');
            return null;
          }
          if (!res.ok) {
            if (active) setErrorState('not_found');
            return null;
          }
          return res.json();
        })
        .then((json) => {
          if (active && json) setData(json);
        })
        .catch(() => {
          if (active) setErrorState('not_found');
        });
    };

    loadTrack();

    const socket = getSocket();
    if (socket) {
      const syncFromIncident = (inc) => {
        if (!inc || inc.familyToken !== token) return;
        setData((prev) =>
          prev
            ? {
                ...prev,
                status: inc.status,
                hospitalId: inc.hospitalId,
                hospitalName: inc.hospitalName,
                hospitalNameTa: inc.hospitalNameTa,
                currentCoords: inc.currentCoords,
                travelMinutes: inc.travelMinutes,
                timeSource: inc.timeSource,
                rerouteCount: inc.rerouteCount
              }
            : prev
        );
      };

      const onRerouted = (payload) => {
        if (payload?.incident) syncFromIncident(payload.incident);
      };

      socket.on('connect', loadTrack);
      socket.on('incident:updated', syncFromIncident);
      socket.on('incident:rerouted', onRerouted);

      return () => {
        active = false;
        socket.off('connect', loadTrack);
        socket.off('incident:updated', syncFromIncident);
        socket.off('incident:rerouted', onRerouted);
      };
    }

    return () => {
      active = false;
    };
  }, [token]);

  if (errorState) {
    return (
      <div className="driver-container">
        <div className="card stack">
          <h1 className="big-title">{t.familyTitle}</h1>
          <div className="banner warn">{t.familyExpired}</div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="driver-container">
        <div className="card">Loading...</div>
      </div>
    );
  }

  const expiryTime = new Date(data.linkExpiresAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });

  return (
    <div className="driver-container">
      <div className="card stack">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h1 className="big-title" style={{ margin: 0 }}>{t.familyTitle}</h1>
          <span className="sample-pill">{t.sampleBadge}</span>
        </div>
        <p className="lead" style={{ margin: 0 }}>{t.familySub}</p>

        {data.status === 'ready' && <div className="banner ok">✅ {t.alertReady}</div>}
        {data.status === 'waiting' && <div className="banner info">⏳ {t.hospStatusWaiting.replace(' ({sec}s left)', '').replace(' ({sec}வி மீதம்)', '')}</div>}
        {data.status === 'timeout' && <div className="banner warn">⚠️ {t.alertTimeout}</div>}

        <div className="stat-box">
          <div className="stat-label">{t.familyHeadingTo}</div>
          <div className="stat-val" style={{ fontSize: '1.2rem' }}>
            {lang === 'ta' && data.hospitalNameTa ? data.hospitalNameTa : data.hospitalName}
          </div>
          {data.rerouteCount > 0 && (
            <div className="hospital-meta">
              {formatStr(t.hospRerouteBadge, { n: data.rerouteCount })}
            </div>
          )}
        </div>

        <div className="stat-box">
          <div className="stat-label">{t.hospEta}</div>
          <div className="stat-val">
            {data.timeSource === 'osrm'
              ? formatStr(t.travelTimeOsrm, { min: data.travelMinutes })
              : `~${data.travelMinutes} min`}
          </div>
        </div>

        <LiveMap
          vehicleCoords={data.currentCoords}
          hospitalCoords={data.hospitalCoords}
          hospitalLabel={lang === 'ta' ? data.hospitalNameTa : data.hospitalName}
          height={250}
        />

        <div className="hospital-meta">
          {t.familyExpiresAt}: <strong>{expiryTime}</strong>
        </div>
      </div>
    </div>
  );
}
