import React, { useEffect, useState } from 'react';
import fallbackHospitals from '../data/hospitals.json';
import { TEXT, isSpeechSupported } from './shared/i18n.js';
import DriverFlow from './components/DriverFlow.jsx';
import HospitalScreen from './components/HospitalScreen.jsx';

const STORAGE_KEY = 'firstride_hospitals_v1';

export default function App() {
  const [route, setRoute] = useState(() =>
    window.location.pathname.startsWith('/hospital') ? 'hospital' : 'driver'
  );
  const [lang, setLang] = useState('en');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [hospitalsData, setHospitalsData] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return fallbackHospitals;
  });

  useEffect(() => {
    const onPop = () => {
      setRoute(window.location.pathname.startsWith('/hospital') ? 'hospital' : 'driver');
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('popstate', onPop);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    fetch('/api/hospitals')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.hospitals)) {
          setHospitalsData(data);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  function navigateTo(target) {
    const path = target === 'hospital' ? '/hospital' : '/';
    window.history.pushState({}, '', path);
    setRoute(target);
  }

  const t = TEXT[lang] || TEXT.en;
  const speechAvailable = isSpeechSupported();

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-wrap">
          <h1 className="brand-title">{t.appName}</h1>
          <span className="sample-pill">{t.sampleBadge}</span>
        </div>

        <div className="top-controls">
          <button
            type="button"
            className="chip-btn"
            onClick={() => setLang((prev) => (prev === 'en' ? 'ta' : 'en'))}
          >
            {t.langSwitch}
          </button>

          {speechAvailable && (
            <button
              type="button"
              className={`chip-btn ${voiceEnabled ? 'active' : 'subtle'}`}
              onClick={() => setVoiceEnabled((v) => !v)}
            >
              🔊 {voiceEnabled ? t.voiceOn : t.voiceOff}
            </button>
          )}

          {route === 'driver' ? (
            <a
              href="/hospital"
              className="chip-btn subtle"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('hospital');
              }}
            >
              🏥 {t.hospitalViewLink}
            </a>
          ) : (
            <a
              href="/"
              className="chip-btn subtle"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('driver');
              }}
            >
              🚗 {t.driverViewLink}
            </a>
          )}
        </div>
      </header>

      <main style={{ flex: 1 }}>
        {route === 'hospital' ? (
          <HospitalScreen lang={lang} hospitalsData={hospitalsData} />
        ) : (
          <DriverFlow
            lang={lang}
            voiceEnabled={voiceEnabled}
            hospitalsData={hospitalsData}
            isOnline={isOnline}
          />
        )}
      </main>

      <footer className="footer-note">
        {t.sampleBadge} • {t.lastChecked}: {hospitalsData?.lastChecked || '2026-12-20'} • {t.tagline}
      </footer>
    </div>
  );
}
