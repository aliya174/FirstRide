import React, { useEffect, useState } from 'react';
import fallbackHospitals from '../data/hospitals.json';
import { TEXT, isSpeechSupported } from './shared/i18n.js';
import DriverFlow from './components/DriverFlow.jsx';
import HospitalScreen from './components/HospitalScreen.jsx';
import DashboardScreen from './components/DashboardScreen.jsx';
import FamilyTrackScreen from './components/FamilyTrackScreen.jsx';

const STORAGE_KEY = 'firstride_hospitals_v2';

function parseRoute(pathname) {
  if (pathname.startsWith('/hospital')) return { view: 'hospital' };
  if (pathname.startsWith('/dashboard')) return { view: 'dashboard' };
  if (pathname.startsWith('/track/')) {
    return { view: 'family', token: pathname.replace('/track/', '').split('/')[0] };
  }
  return { view: 'driver' };
}

export default function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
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
    const onPop = () => setRoute(parseRoute(window.location.pathname));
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

  function navigateTo(path) {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
  }

  const isDarkTheme = route.view === 'hospital' || route.view === 'dashboard';
  const t = TEXT[lang] || TEXT.en;
  const speechAvailable = isSpeechSupported();

  return (
    <div className="app-shell" data-theme={isDarkTheme ? 'dark' : 'light'}>
      <header className="top-bar">
        <div className="brand-wrap">
          <a
            href="/"
            className="brand-title"
            style={{ textDecoration: 'none' }}
            onClick={(e) => {
              e.preventDefault();
              navigateTo('/');
            }}
          >
            {t.appName}
          </a>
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

          {speechAvailable && route.view === 'driver' && (
            <button
              type="button"
              className={`chip-btn ${voiceEnabled ? 'active' : 'subtle'}`}
              onClick={() => setVoiceEnabled((v) => !v)}
            >
              🔊 {voiceEnabled ? t.voiceOn : t.voiceOff}
            </button>
          )}

          {route.view !== 'driver' && (
            <a
              href="/"
              className="chip-btn subtle"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/');
              }}
            >
              🚗 {t.driverViewLink}
            </a>
          )}

          {route.view !== 'hospital' && route.view !== 'family' && (
            <a
              href="/hospital"
              className="chip-btn subtle"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/hospital');
              }}
            >
              🏥 {t.hospitalViewLink}
            </a>
          )}

          {route.view !== 'dashboard' && route.view !== 'family' && (
            <a
              href="/dashboard"
              className="chip-btn subtle"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/dashboard');
              }}
            >
              📊 {t.dashboardViewLink}
            </a>
          )}
        </div>
      </header>

      <main style={{ flex: 1 }}>
        {route.view === 'hospital' ? (
          <HospitalScreen
            lang={lang}
            hospitalsData={hospitalsData}
            onHospitalsUpdated={(next) => setHospitalsData(next)}
          />
        ) : route.view === 'dashboard' ? (
          <DashboardScreen lang={lang} />
        ) : route.view === 'family' ? (
          <FamilyTrackScreen token={route.token} lang={lang} />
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
