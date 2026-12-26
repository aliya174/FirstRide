import React from 'react';
import { TEXT } from '../shared/i18n.js';

export default function SavedHospitalList({ hospitalsData, lang, onBack }) {
  const t = TEXT[lang] || TEXT.en;
  const hospitals = hospitalsData?.hospitals || [];

  return (
    <div className="driver-container">
      <button type="button" className="chip-btn subtle" onClick={onBack}>
        ← {t.back}
      </button>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 className="big-title" style={{ margin: 0 }}>{t.savedListTitle}</h2>
          <span className="sample-pill">{t.sampleBadge}</span>
        </div>
        <p className="lead" style={{ marginTop: 8 }}>{t.savedListDesc}</p>
        {hospitalsData?.lastChecked && (
          <p className="hospital-meta">
            {t.lastChecked}: <strong>{hospitalsData.lastChecked}</strong>
          </p>
        )}
      </div>

      <div className="stack">
        {hospitals.map((h) => (
          <div key={h.id} className="card">
            <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>
              {lang === 'ta' && h.nameTa ? h.nameTa : h.name}
            </div>
            <div className="hospital-meta">
              {lang === 'ta' && h.areaTa ? h.areaTa : h.area} • {h.displayPhone || h.phone}
            </div>
            <div className="cap-tags">
              {h.hasEmergency && <span className="cap-tag">{t.capEmergency}</span>}
              {h.hasCT && <span className="cap-tag">{t.capCT}</span>}
              {h.hasNeurosurgery && <span className="cap-tag">{t.capNeuro}</span>}
              {h.hasSurgery && <span className="cap-tag">{t.capSurgery}</span>}
              {h.hasBlood && <span className="cap-tag">{t.capBlood}</span>}
            </div>
            <div className="row-2" style={{ marginTop: 14 }}>
              <a
                className="btn btn-huge btn-accent"
                style={{ minHeight: 56, fontSize: '1.05rem' }}
                href={`https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.navigateBtn}
              </a>
              <a
                className="btn btn-huge btn-outline"
                style={{ minHeight: 56, fontSize: '1.05rem' }}
                href={`tel:${h.phone}`}
              >
                {t.callHospitalBtn}
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
