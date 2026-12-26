import React, { useEffect, useRef, useState } from 'react';
import { TEXT, isSpeechSupported, speakText } from '../shared/i18n.js';
import { playCprBeat } from '../shared/audio.js';

const BPM = 110;
const INTERVAL_MS = Math.round(60000 / BPM); // ~545ms

export default function CprCoach({ lang, voiceEnabled }) {
  const t = TEXT[lang] || TEXT.en;
  const [patientType, setPatientType] = useState('adult'); // 'adult' | 'child'
  const [running, setRunning] = useState(false);
  const [beatPulse, setBeatPulse] = useState(false);
  const [beatCount, setBeatCount] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!running || patientType !== 'adult') {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    // Immediate first beat + optional short voice instruction
    playCprBeat();
    setBeatPulse(true);
    setTimeout(() => setBeatPulse(false), 180);
    if (voiceEnabled && isSpeechSupported()) {
      speakText(t.cprVoiceCueAdult, lang);
    }

    let count = 1;
    timerRef.current = setInterval(() => {
      count += 1;
      setBeatCount(count);
      playCprBeat();
      setBeatPulse(true);
      setTimeout(() => setBeatPulse(false), 180);

      // Periodic short verbal reminder every 20 compressions
      if (count % 20 === 0 && voiceEnabled && isSpeechSupported()) {
        speakText(t.cprVoiceShort, lang);
      }
    }, INTERVAL_MS);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, patientType, lang, voiceEnabled]);

  function handleSelectType(nextType) {
    setPatientType(nextType);
    if (nextType === 'child') {
      setRunning(false);
      if (voiceEnabled && isSpeechSupported()) {
        speakText(t.cprChildGuidance, lang);
      }
    }
  }

  return (
    <div className="cpr-coach-card">
      <div className="cpr-passenger-pill">
        <span>🪑 {t.cprPassengerOnly}</span>
      </div>

      <h2 style={{ margin: '8px 0 4px 0', fontSize: '1.2rem', fontWeight: 900, color: '#991b1b' }}>
        ❤️ {t.cprCoachTitle}
      </h2>
      <p style={{ margin: '0 0 12px 0', fontWeight: 700, color: '#1e293b' }}>
        {t.cprFollow108}
      </p>

      {/* Adult vs Child selector */}
      <div className="row-2" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`chip-btn ${patientType === 'adult' ? 'active' : 'subtle'}`}
          onClick={() => handleSelectType('adult')}
          style={{ width: '100%' }}
        >
          {t.cprAdultTab}
        </button>
        <button
          type="button"
          className={`chip-btn ${patientType === 'child' ? 'active' : 'subtle'}`}
          onClick={() => handleSelectType('child')}
          style={{ width: '100%' }}
        >
          {t.cprChildTab}
        </button>
      </div>

      {patientType === 'child' ? (
        <div className="banner emergency" style={{ background: '#ffffff' }}>
          <div style={{ fontWeight: 900, marginBottom: 4 }}>{t.cprChildTitle}</div>
          <div style={{ fontWeight: 600, color: '#0f172a' }}>{t.cprChildGuidance}</div>
        </div>
      ) : (
        <div className="stack">
          <div className="cpr-visual-box">
            <svg
              width="180"
              height="112"
              viewBox="0 0 180 112"
              role="img"
              aria-label="Animated CPR hands compressing chest"
            >
              {/* Chest silhouette */}
              <rect x="25" y="64" width="130" height="36" rx="18" fill="#e2e8f0" stroke="#0f4c5c" strokeWidth="3" />
              <circle cx="90" cy="82" r="8" fill="#dc2626" opacity="0.25" />
              {/* Animated hands pressing down at 110 BPM */}
              <g
                style={{
                  transform: beatPulse ? 'translateY(11px)' : 'translateY(0px)',
                  transition: 'transform 120ms ease-out'
                }}
              >
                <rect x="70" y="24" width="40" height="28" rx="10" fill="#0f4c5c" />
                <rect x="76" y="12" width="28" height="18" rx="8" fill="#0369a1" />
                <path d="M90 54 L90 66" stroke="#b91c1c" strokeWidth="4" strokeLinecap="round" />
              </g>
            </svg>
            <div className="cpr-bpm-badge">
              <span className={`bpm-dot ${beatPulse ? 'pulse' : ''}`} />
              <span>110 BPM</span>
              {running && beatCount > 0 && <span>• #{beatCount}</span>}
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
            {t.cprAdultSteps}
          </div>

          {!running ? (
            <button
              type="button"
              className="btn btn-huge btn-emergency"
              style={{ minHeight: 60 }}
              onClick={() => {
                setBeatCount(0);
                setRunning(true);
              }}
            >
              ▶ {t.cprStartBtn}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-huge btn-outline"
              style={{ minHeight: 60 }}
              onClick={() => setRunning(false)}
            >
              ■ {t.cprStopBtn}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
