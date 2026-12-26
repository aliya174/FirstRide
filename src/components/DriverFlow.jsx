import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MAX_EXTRA_MINUTES,
  matchHospital
} from '../shared/matching.js';
import { SAMPLE_LANDMARKS, resolveTypedLocation } from '../shared/landmarks.js';
import {
  TEXT,
  buildSmsText,
  formatStr,
  isSpeechSupported,
  speakText
} from '../shared/i18n.js';
import { getSocket } from '../shared/socket.js';
import {
  AwakePicture,
  BleedingPicture,
  BreathingPicture
} from './QuestionIllustrations.jsx';
import SavedHospitalList from './SavedHospitalList.jsx';
import CprCoach from './CprCoach.jsx';
import LiveMap from './LiveMap.jsx';

export default function DriverFlow({ lang, voiceEnabled, hospitalsData, isOnline }) {
  const t = TEXT[lang] || TEXT.en;
  const [step, setStep] = useState('call108'); // call108 | location | q1 | q2 | q3 | result | saved
  const [origin, setOrigin] = useState(null); // { lat, lng, label, labelTa, source }
  const [vehicleCoords, setVehicleCoords] = useState(null);
  const [gpsStatus, setGpsStatus] = useState('idle');
  const [typedLoc, setTypedLoc] = useState('');
  const [typedError, setTypedError] = useState(false);

  const [answers, setAnswers] = useState({ breathing: null, awake: null, bleeding: null });
  const [excludedIds, setExcludedIds] = useState([]);
  const [matchResult, setMatchResult] = useState(null);
  const [reroutedNotice, setReroutedNotice] = useState(false);

  const [alertState, setAlertState] = useState(null);
  const [alertError, setAlertError] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(30);

  const [simulating, setSimulating] = useState(false);
  const [familyCopied, setFamilyCopied] = useState(false);

  const [osmState, setOsmState] = useState({ status: 'idle', hospitals: [], source: null });

  const simTimerRef = useRef(null);

  function maybeSpeak(text) {
    if (voiceEnabled && isSpeechSupported()) {
      speakText(text, lang);
    }
  }

  useEffect(() => {
    if (!voiceEnabled) return;
    if (step === 'q1') maybeSpeak(`${t.q1Title}. ${t.q1Hint}`);
    else if (step === 'q2') maybeSpeak(`${t.q2Title}. ${t.q2Hint}`);
    else if (step === 'q3') maybeSpeak(`${t.q3Title}. ${t.q3Hint}`);
    else if (step === 'location') maybeSpeak(t.locTitle);
    else if (step === 'result' && matchResult?.hospital) {
      const hName = lang === 'ta' ? matchResult.hospital.nameTa : matchResult.hospital.name;
      const prefix = matchResult.needsCprHelpFrom108 ? `${t.cprAlertTitle}. ` : '';
      const bleed = matchResult.pressWoundFirmly ? `${t.bleedingAlertTitle}. ` : '';
      maybeSpeak(`${prefix}${bleed}${t.resultTitle}: ${hName}`);
    }
  }, [step, lang, voiceEnabled, matchResult?.hospital?.id]);

  // Stop simulation if leaving result screen
  useEffect(() => {
    if (step !== 'result' && simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
      setSimulating(false);
    }
  }, [step]);

  function tryGetGps(autoAdvanceOnSuccess = false) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('failed');
      return;
    }
    setGpsStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          label: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          labelTa: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          source: 'gps'
        };
        setOrigin(coords);
        setVehicleCoords({ lat: coords.lat, lng: coords.lng });
        setGpsStatus('ready');
        if (autoAdvanceOnSuccess) setStep('q1');
      },
      () => {
        setGpsStatus('failed');
      },
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
    );
  }

  function handleProceedFromCall108() {
    if (origin) {
      setStep('q1');
      return;
    }
    setStep('location');
    tryGetGps(true);
  }

  function handleSelectLandmark(lm) {
    const loc = {
      lat: lm.lat,
      lng: lm.lng,
      label: lm.name,
      labelTa: lm.nameTa,
      source: 'manual-landmark'
    };
    setOrigin(loc);
    setVehicleCoords({ lat: lm.lat, lng: lm.lng });
    setTypedError(false);
    setStep('q1');
  }

  function handleTypedLocationSubmit(e) {
    e.preventDefault();
    const resolved = resolveTypedLocation(typedLoc);
    if (!resolved) {
      setTypedError(true);
      return;
    }
    setTypedError(false);
    setOrigin(resolved);
    setVehicleCoords({ lat: resolved.lat, lng: resolved.lng });
    setStep('q1');
  }

  async function runMatchingAndAlert(finalAnswers, currentExcluded = [], { createAlert = true } = {}) {
    const loc = origin || {
      lat: SAMPLE_LANDMARKS[0].lat,
      lng: SAMPLE_LANDMARKS[0].lng,
      label: SAMPLE_LANDMARKS[0].name,
      labelTa: SAMPLE_LANDMARKS[0].nameTa
    };
    const activeOrigin = vehicleCoords || { lat: loc.lat, lng: loc.lng };

    let result;
    if (navigator.onLine) {
      try {
        const res = await fetch('/api/match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin: activeOrigin,
            answers: finalAnswers,
            excludedIds: currentExcluded
          })
        });
        if (res.ok) {
          result = await res.json();
        }
      } catch {
        // Fallback offline
      }
    }

    if (!result) {
      result = matchHospital({
        answers: finalAnswers,
        hospitals: hospitalsData?.hospitals || [],
        origin: activeOrigin,
        excludedIds: currentExcluded,
        maxExtraMinutes: DEFAULT_MAX_EXTRA_MINUTES
      });
    }

    setMatchResult(result);
    setStep('result');

    if (createAlert && result?.hospital && navigator.onLine) {
      sendHospitalAlert(result, loc, finalAnswers, currentExcluded, activeOrigin);
    } else if (!navigator.onLine) {
      setAlertState(null);
      setAlertError(true);
    }
  }

  async function sendHospitalAlert(result, loc, finalAnswers, currentExcluded, coords) {
    setAlertError(false);
    try {
      const res = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospitalId: result.hospital.id,
          hospitalName: result.hospital.name,
          hospitalNameTa: result.hospital.nameTa,
          conditions: result.conditions,
          answers: finalAnswers,
          excludedIds: currentExcluded,
          locationLabel: loc.label,
          locationCoords: coords,
          travelMinutes: result.hospital.travelMinutes,
          timeSource: result.hospital.timeSource
        })
      });
      if (!res.ok) throw new Error('Alert failed');
      const created = await res.json();
      setAlertState(created);
    } catch {
      setAlertError(true);
    }
  }

  // Listen to Socket.IO live incident updates, server-side reroutes & hospital capability updates
  useEffect(() => {
    if (step !== 'result') return;
    const socket = getSocket();
    if (!socket) return;

    const onUpdated = (updated) => {
      if (!updated || !alertState?.id || updated.id !== alertState.id) return;
      setAlertState(updated);
      if (typeof updated.travelMinutes === 'number' && matchResult?.hospital) {
        setMatchResult((prev) =>
          prev?.hospital
            ? {
                ...prev,
                hospital: {
                  ...prev.hospital,
                  travelMinutes: updated.travelMinutes,
                  timeSource: updated.timeSource || prev.hospital.timeSource
                }
              }
            : prev
        );
      }
    };

    const onRerouted = (payload) => {
      if (!payload?.incident || !alertState?.id || payload.incident.id !== alertState.id) return;
      setAlertState(payload.incident);
      if (payload.match) {
        setMatchResult(payload.match);
      }
      setExcludedIds(payload.incident.excludedIds || []);
      setReroutedNotice(true);
      setSimulating(false);
      if (simTimerRef.current) {
        clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
    };

    const onHospitalsUpdated = () => {
      // Re-match instantly if hospital toggles changed while waiting and no active server reroute fired yet
      if (answers.breathing) {
        runMatchingAndAlert(answers, excludedIds, { createAlert: false });
      }
    };

    const onReconnect = () => {
      if (alertState?.id) {
        fetch(`/api/alerts/${alertState.id}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data) onUpdated(data);
          })
          .catch(() => {});
      }
    };

    socket.on('connect', onReconnect);
    socket.on('incident:updated', onUpdated);
    socket.on('incident:rerouted', onRerouted);
    socket.on('hospitals:updated', onHospitalsUpdated);

    return () => {
      socket.off('connect', onReconnect);
      socket.off('incident:updated', onUpdated);
      socket.off('incident:rerouted', onRerouted);
      socket.off('hospitals:updated', onHospitalsUpdated);
    };
  }, [step, alertState?.id, answers, excludedIds]);

  // Countdown + polling backup while waiting
  useEffect(() => {
    if (step !== 'result' || !alertState?.id || alertState.status !== 'waiting') {
      return;
    }

    const tickTimer = setInterval(() => {
      const rem = Math.max(0, Math.ceil((alertState.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
    }, 500);

    const pollTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/alerts/${alertState.id}`);
        if (res.ok) {
          const data = await res.json();
          setAlertState(data);
        }
      } catch {
        // ignore
      }
    }, 3000);

    return () => {
      clearInterval(tickTimer);
      clearInterval(pollTimer);
    };
  }, [step, alertState?.id, alertState?.status, alertState?.expiresAt]);

  // Simulate drive demo button handler
  function toggleSimulateDrive() {
    if (simulating) {
      if (simTimerRef.current) {
        clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
      setSimulating(false);
      return;
    }

    if (!matchResult?.hospital) return;
    const start = vehicleCoords || origin || { lat: 13.0068, lng: 80.2036 };
    const dest = { lat: matchResult.hospital.lat, lng: matchResult.hospital.lng };
    const stepsTotal = 14;
    let stepIndex = 0;

    setSimulating(true);
    simTimerRef.current = setInterval(() => {
      stepIndex += 1;
      const ratio = Math.min(1, stepIndex / stepsTotal);
      const nextPos = {
        lat: Number((start.lat + (dest.lat - start.lat) * ratio).toFixed(5)),
        lng: Number((start.lng + (dest.lng - start.lng) * ratio).toFixed(5))
      };
      setVehicleCoords(nextPos);

      if (alertState?.id && navigator.onLine) {
        const socket = getSocket();
        if (socket?.connected) {
          socket.emit('driver:location', {
            incidentId: alertState.id,
            lat: nextPos.lat,
            lng: nextPos.lng
          });
        } else {
          fetch(`/api/incidents/${alertState.id}/location`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nextPos)
          }).catch(() => {});
        }
      }

      if (stepIndex >= stepsTotal) {
        clearInterval(simTimerRef.current);
        simTimerRef.current = null;
        setSimulating(false);
      }
    }, 1200);
  }

  async function findOsmNearbyHospitals() {
    const loc = vehicleCoords || origin || SAMPLE_LANDMARKS[0];
    setOsmState({ status: 'loading', hospitals: [], source: null });
    try {
      const res = await fetch(`/api/overpass?lat=${loc.lat}&lng=${loc.lng}`);
      const data = await res.json();
      setOsmState({
        status: 'done',
        hospitals: Array.isArray(data.hospitals) ? data.hospitals : [],
        source: data.source || null
      });
    } catch {
      setOsmState({ status: 'done', hospitals: [], source: 'overpass-unavailable' });
    }
  }

  async function copyFamilyLink() {
    if (!alertState?.familyToken) return;
    const url = `${window.location.origin}/track/${alertState.familyToken}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // ignore clipboard permission blocks
    }
    setFamilyCopied(true);
  }

  function handleAnswer(questionKey, value) {
    const nextAnswers = { ...answers, [questionKey]: value };
    setAnswers(nextAnswers);
    setExcludedIds([]);
    setReroutedNotice(false);
    setFamilyCopied(false);

    if (questionKey === 'breathing') {
      if (value === 'no' || value === 'unsure') {
        runMatchingAndAlert(nextAnswers, []);
      } else {
        setStep('q2');
      }
      return;
    }

    if (questionKey === 'awake') {
      setStep('q3');
      return;
    }

    if (questionKey === 'bleeding') {
      runMatchingAndAlert(nextAnswers, []);
    }
  }

  function resetFlow() {
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setSimulating(false);
    setAnswers({ breathing: null, awake: null, bleeding: null });
    setExcludedIds([]);
    setMatchResult(null);
    setAlertState(null);
    setAlertError(false);
    setReroutedNotice(false);
    setFamilyCopied(false);
    setOsmState({ status: 'idle', hospitals: [], source: null });
    if (origin) setVehicleCoords({ lat: origin.lat, lng: origin.lng });
    setStep('call108');
  }

  if (step === 'saved') {
    return (
      <SavedHospitalList
        hospitalsData={hospitalsData}
        lang={lang}
        onBack={() => setStep(matchResult ? 'result' : 'call108')}
      />
    );
  }

  const readBtn = (text) =>
    isSpeechSupported() ? (
      <button type="button" className="chip-btn subtle" onClick={() => speakText(text, lang)}>
        🔊 {t.voiceRead}
      </button>
    ) : null;

  return (
    <div className="driver-container">
      {!isOnline && <div className="banner warn">{t.offlineBanner}</div>}

      {/* STEP 0: CALL 108 */}
      {step === 'call108' && (
        <div className="card stack fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h1 className="big-title" style={{ margin: 0 }}>{t.call108Title}</h1>
            {readBtn(`${t.call108Title}. ${t.advice1} ${t.advice2} ${t.advice3}`)}
          </div>

          <a href="tel:108" className="btn btn-huge btn-emergency">
            <span>📞 {t.call108Button}</span>
            <span className="btn-sub">{t.call108Sub}</span>
          </a>

          <ul className="advice-list">
            <li>{t.advice1}</li>
            <li>{t.advice2}</li>
            <li>{t.advice3}</li>
          </ul>

          <button type="button" className="btn btn-huge btn-calm" onClick={handleProceedFromCall108}>
            {t.proceedDriveBtn}
          </button>

          <button
            type="button"
            className="chip-btn subtle"
            onClick={() => setStep('saved')}
            style={{ width: '100%' }}
          >
            📋 {t.savedListBtn}
          </button>
        </div>
      )}

      {/* STEP LOCATION */}
      {step === 'location' && (
        <div className="card stack fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="chip-btn subtle" onClick={() => setStep('call108')}>
              ← {t.back}
            </button>
            {readBtn(t.locTitle)}
          </div>

          <h1 className="big-title" style={{ marginBottom: 0 }}>{t.locTitle}</h1>
          <p className="lead" style={{ marginBottom: 4 }}>{t.locSubtitle}</p>

          <button
            type="button"
            className="btn btn-huge btn-accent"
            onClick={() => tryGetGps(true)}
            disabled={gpsStatus === 'loading'}
          >
            {gpsStatus === 'loading' ? t.locGpsLoading : `📍 ${t.locUseGps}`}
          </button>

          {gpsStatus === 'failed' && <div className="banner warn">{t.locGpsFailed}</div>}

          <form onSubmit={handleTypedLocationSubmit} className="stack" style={{ marginTop: 6 }}>
            <label htmlFor="loc-input" style={{ fontWeight: 700 }}>{t.locTypeLabel}</label>
            <input
              id="loc-input"
              type="text"
              className="text-input"
              value={typedLoc}
              onChange={(e) => {
                setTypedLoc(e.target.value);
                setTypedError(false);
              }}
              placeholder={t.locTypePlaceholder}
            />
            {typedError && <div className="banner warn">{t.locTypeNotFound}</div>}
            <button type="submit" className="btn btn-huge btn-calm" style={{ minHeight: 60 }}>
              {t.locTypeButton}
            </button>
          </form>

          <div style={{ fontWeight: 700, marginTop: 4 }}>{t.locPickLabel}</div>
          <div className="landmark-grid">
            {SAMPLE_LANDMARKS.map((lm) => (
              <button
                key={lm.id}
                type="button"
                className="landmark-btn"
                onClick={() => handleSelectLandmark(lm)}
              >
                {lang === 'ta' ? lm.nameTa : lm.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* QUESTION 1 */}
      {step === 'q1' && (
        <div className="card stack fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <button type="button" className="chip-btn subtle" onClick={() => setStep('location')}>
              📍 {t.locChange}
            </button>
            <span style={{ fontWeight: 800, color: 'var(--calm-primary)' }}>
              {formatStr(t.stepOf, { n: 1 })}
            </span>
            {readBtn(`${t.q1Title}. ${t.q1Hint}`)}
          </div>

          <div className="picture-box">
            <BreathingPicture />
          </div>

          <h1 className="big-title">{t.q1Title}</h1>
          <p className="lead">{t.q1Hint}</p>

          <button type="button" className="btn btn-huge btn-calm" onClick={() => handleAnswer('breathing', 'yes')}>
            {t.yes}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('breathing', 'no')}>
            {t.no}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('breathing', 'unsure')}>
            <span>{t.unsure}</span>
            <span className="btn-sub">{t.unsureNote}</span>
          </button>
        </div>
      )}

      {/* QUESTION 2 */}
      {step === 'q2' && (
        <div className="card stack fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <button type="button" className="chip-btn subtle" onClick={() => setStep('q1')}>
              ← {t.back}
            </button>
            <span style={{ fontWeight: 800, color: 'var(--calm-primary)' }}>
              {formatStr(t.stepOf, { n: 2 })}
            </span>
            {readBtn(`${t.q2Title}. ${t.q2Hint}`)}
          </div>

          <div className="picture-box">
            <AwakePicture />
          </div>

          <h1 className="big-title">{t.q2Title}</h1>
          <p className="lead">{t.q2Hint}</p>

          <button type="button" className="btn btn-huge btn-calm" onClick={() => handleAnswer('awake', 'yes')}>
            {t.yes}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('awake', 'no')}>
            {t.no}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('awake', 'unsure')}>
            <span>{t.unsure}</span>
            <span className="btn-sub">{t.unsureNote}</span>
          </button>
        </div>
      )}

      {/* QUESTION 3 */}
      {step === 'q3' && (
        <div className="card stack fade-in">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <button type="button" className="chip-btn subtle" onClick={() => setStep('q2')}>
              ← {t.back}
            </button>
            <span style={{ fontWeight: 800, color: 'var(--calm-primary)' }}>
              {formatStr(t.stepOf, { n: 3 })}
            </span>
            {readBtn(`${t.q3Title}. ${t.q3Hint}`)}
          </div>

          <div className="picture-box">
            <BleedingPicture />
          </div>

          <h1 className="big-title">{t.q3Title}</h1>
          <p className="lead">{t.q3Hint}</p>

          <button type="button" className="btn btn-huge btn-calm" onClick={() => handleAnswer('bleeding', 'no')}>
            {t.no}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('bleeding', 'yes')}>
            {t.yes}
          </button>
          <button type="button" className="btn btn-huge btn-outline" onClick={() => handleAnswer('bleeding', 'unsure')}>
            <span>{t.unsure}</span>
            <span className="btn-sub">{t.unsureNote}</span>
          </button>
        </div>
      )}

      {/* STEP RESULT */}
      {step === 'result' && matchResult && (
        <div className="stack fade-in">
          {/* Keep Call 108 on top + Passenger-only CPR Coach when not breathing normally */}
          {matchResult.needsCprHelpFrom108 && (
            <>
              <div className="banner emergency stack">
                <div style={{ fontSize: '1.2rem', fontWeight: 900 }}>🚨 {t.cprAlertTitle}</div>
                <div>{t.cprAlertBody}</div>
                <a href="tel:108" className="btn btn-huge btn-emergency" style={{ minHeight: 62 }}>
                  📞 {t.call108Button}
                </a>
              </div>
              <CprCoach lang={lang} voiceEnabled={voiceEnabled} />
            </>
          )}

          {matchResult.pressWoundFirmly && (
            <div className="banner warn">
              <div style={{ fontSize: '1.15rem', fontWeight: 900 }}>✋ {t.bleedingAlertTitle}</div>
              <div style={{ marginTop: 4 }}>{t.bleedingAlertBody}</div>
            </div>
          )}

          {reroutedNotice && <div className="banner warn">🔀 {t.alertCantTake}</div>}

          {alertState?.status === 'waiting' && (
            <div className="banner info">⏳ {formatStr(t.alertWaiting, { sec: secondsLeft })}</div>
          )}
          {alertState?.status === 'ready' && (
            <div className="banner ok">✅ {t.alertReady}</div>
          )}
          {alertState?.status === 'timeout' && (
            <div className="banner warn">⚠️ {t.alertTimeout}</div>
          )}
          {alertError && (
            <div className="banner warn">{!isOnline ? t.alertOffline : t.alertFailed}</div>
          )}

          {matchResult.hospital ? (
            <div className="card stack">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 800, color: 'var(--calm-primary)' }}>
                  {matchResult.needsCprHelpFrom108 ? t.resultSubCpr : t.resultTitle}
                </span>
                <span className="sample-pill">{t.sampleBadge}</span>
              </div>

              <h1 className="big-title" style={{ marginBottom: 0 }}>
                {lang === 'ta' && matchResult.hospital.nameTa
                  ? matchResult.hospital.nameTa
                  : matchResult.hospital.name}
              </h1>

              <div className="hospital-meta" style={{ fontSize: '1rem', fontWeight: 600 }}>
                {lang === 'ta' && matchResult.hospital.areaTa
                  ? matchResult.hospital.areaTa
                  : matchResult.hospital.area}
              </div>

              <div className="stat-box">
                <div className="stat-label">{t.hospEta}</div>
                <div className="stat-val" style={{ fontSize: '1.25rem', color: 'var(--calm-primary)' }}>
                  {matchResult.hospital.timeSource === 'osrm'
                    ? formatStr(t.travelTimeOsrm, { min: matchResult.hospital.travelMinutes })
                    : formatStr(t.travelTimeStraight, {
                        min: matchResult.hospital.travelMinutes,
                        km: matchResult.hospital.distanceKm
                      })}
                </div>
              </div>

              <div className="stat-box">
                <div className="stat-label">{t.reasonHeading}</div>
                <div style={{ marginTop: 4, fontWeight: 600 }}>
                  {lang === 'ta' ? matchResult.reasonTa : matchResult.reasonEn}
                </div>
                {matchResult.detourOverridden && (
                  <div className="hospital-meta" style={{ marginTop: 6 }}>{t.doctorReviewNote}</div>
                )}
              </div>

              {/* Leaflet + OpenStreetMap Live Tracking Map */}
              <LiveMap
                vehicleCoords={vehicleCoords || origin}
                hospitalCoords={{ lat: matchResult.hospital.lat, lng: matchResult.hospital.lng }}
                hospitalLabel={lang === 'ta' ? matchResult.hospital.nameTa : matchResult.hospital.name}
                height={220}
              />

              <button
                type="button"
                className={`chip-btn ${simulating ? 'active' : 'subtle'}`}
                onClick={toggleSimulateDrive}
                style={{ width: '100%' }}
              >
                {simulating ? `⏹ ${t.simulateStopBtn}` : `🚗 ${t.simulateDriveBtn}`}
              </button>
              {simulating && <div className="hospital-meta" style={{ marginTop: 0 }}>{t.simulatingLabel}</div>}

              <div className="row-2">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${matchResult.hospital.lat},${matchResult.hospital.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-huge btn-accent"
                >
                  🧭 {t.navigateBtn}
                </a>

                <a href={`tel:${matchResult.hospital.phone}`} className="btn btn-huge btn-calm">
                  <span>📞 {t.callHospitalBtn}</span>
                  <span className="btn-sub">{matchResult.hospital.displayPhone || matchResult.hospital.phone}</span>
                </a>
              </div>

              <a
                href={`sms:${matchResult.hospital.phone}?body=${encodeURIComponent(
                  buildSmsText({
                    conditions: matchResult.conditions,
                    locationLabel: origin ? (lang === 'ta' ? origin.labelTa : origin.label) : 'GPS/Manual',
                    travelMinutes: matchResult.hospital.travelMinutes,
                    lang
                  })
                )}`}
                className="btn btn-huge btn-outline"
                style={{ minHeight: 60 }}
              >
                💬 {t.smsHospitalBtn}
              </a>
              <div className="hospital-meta" style={{ marginTop: 0 }}>{t.smsNotice}</div>

              {/* Family Share Link */}
              {alertState?.familyToken && (
                <div className="stat-box stack" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={copyFamilyLink}
                    style={{ width: '100%' }}
                  >
                    🔗 {t.shareFamilyBtn}
                  </button>
                  {familyCopied && (
                    <div className="hospital-meta" style={{ marginTop: 0, color: 'var(--calm-ok-text)' }}>
                      {t.familyLinkCopied}{' '}
                      <a href={`/track/${alertState.familyToken}`} target="_blank" rel="noopener noreferrer">
                        {t.familyLinkOpen}
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="hospital-meta">
                {t.lastChecked}: {matchResult.hospital.lastChecked || hospitalsData?.lastChecked}
              </div>
            </div>
          ) : (
            <div className="card stack">
              <div className="banner emergency">
                {lang === 'ta' ? matchResult.reasonTa : matchResult.reasonEn}
              </div>
              <a href="tel:108" className="btn btn-huge btn-emergency">
                📞 {t.call108Button}
              </a>
            </div>
          )}

          {/* OpenStreetMap Overpass Nearby Unverified Hospitals */}
          <div className="card stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1rem' }}>{t.osmFinderTitle}</strong>
              <span className="sample-pill">{t.osmUnverifiedBadge}</span>
            </div>
            <p className="hospital-meta" style={{ margin: 0 }}>{t.osmFinderDesc}</p>
            <button
              type="button"
              className="chip-btn subtle"
              onClick={findOsmNearbyHospitals}
              disabled={osmState.status === 'loading'}
            >
              🗺️ {osmState.status === 'loading' ? t.osmFinderLoading : t.osmFinderBtn}
            </button>
            {osmState.status === 'done' && osmState.hospitals.length === 0 && (
              <div className="hospital-meta">{t.osmNone}</div>
            )}
            {osmState.hospitals.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {osmState.hospitals.slice(0, 5).map((h) => (
                  <div key={h.id} className="stat-box">
                    <div style={{ fontWeight: 800 }}>
                      {lang === 'ta' && h.nameTa ? h.nameTa : h.name}
                    </div>
                    <div className="hospital-meta" style={{ marginTop: 2 }}>
                      {h.distanceKm} km (~{h.travelMinutes} min) •{' '}
                      <strong style={{ color: 'var(--warn-text)' }}>{t.osmUnverifiedBadge}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="row-2">
            <button type="button" className="chip-btn subtle" onClick={() => setStep('saved')} style={{ width: '100%' }}>
              📋 {t.savedListBtn}
            </button>
            <button type="button" className="chip-btn subtle" onClick={resetFlow} style={{ width: '100%' }}>
              ↺ {t.startOver}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
