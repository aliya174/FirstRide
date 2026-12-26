import React from 'react';

export function BreathingPicture() {
  return (
    <svg width="200" height="120" viewBox="0 0 200 120" role="img" aria-label="Breathing chest illustration">
      <rect width="200" height="120" rx="14" fill="#ffffff" />
      {/* Calm person outline lying down */}
      <circle cx="48" cy="54" r="18" fill="#cbd5e1" stroke="#0f4c5c" strokeWidth="3" />
      <path d="M68 46 Q115 36 158 50 L158 84 L68 84 Z" fill="#e2e8f0" stroke="#0f4c5c" strokeWidth="3" />
      {/* Gentle air waves indicating normal chest rise and fall */}
      <path d="M100 22 Q115 12 130 22" fill="none" stroke="#0369a1" strokeWidth="4" strokeLinecap="round" />
      <path d="M92 34 Q115 22 138 34" fill="none" stroke="#0369a1" strokeWidth="4" strokeLinecap="round" />
      <path d="M115 44 L115 30" stroke="#0369a1" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function AwakePicture() {
  return (
    <svg width="200" height="120" viewBox="0 0 200 120" role="img" aria-label="Awake eyes open illustration">
      <rect width="200" height="120" rx="14" fill="#ffffff" />
      <circle cx="100" cy="60" r="40" fill="#e2e8f0" stroke="#0f4c5c" strokeWidth="3.5" />
      {/* Open eyes */}
      <ellipse cx="84" cy="52" rx="7" ry="6" fill="#ffffff" stroke="#0f172a" strokeWidth="2.5" />
      <circle cx="84" cy="52" r="2.8" fill="#0f172a" />
      <ellipse cx="116" cy="52" rx="7" ry="6" fill="#ffffff" stroke="#0f172a" strokeWidth="2.5" />
      <circle cx="116" cy="52" r="2.8" fill="#0f172a" />
      {/* Calm mouth + speech wave */}
      <path d="M88 73 Q100 81 112 73" fill="none" stroke="#0f4c5c" strokeWidth="3" strokeLinecap="round" />
      <path d="M148 45 Q158 55 148 65" fill="none" stroke="#0369a1" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M158 38 Q172 55 158 72" fill="none" stroke="#0369a1" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

export function BleedingPicture() {
  return (
    <svg width="200" height="120" viewBox="0 0 200 120" role="img" aria-label="Bleeding pressure illustration">
      <rect width="200" height="120" rx="14" fill="#ffffff" />
      {/* Arm/limb */}
      <rect x="30" y="62" width="140" height="32" rx="16" fill="#e2e8f0" stroke="#0f4c5c" strokeWidth="3" />
      {/* Red drop indicator */}
      <path
        d="M100 44 C100 44 86 60 86 69 C86 76.7 92.3 83 100 83 C107.7 83 114 76.7 114 69 C114 60 100 44 100 44 Z"
        fill="#dc2626"
      />
      {/* Clean pad / hand pressing down */}
      <rect x="78" y="34" width="44" height="14" rx="5" fill="#ffffff" stroke="#0f4c5c" strokeWidth="3" />
      <path d="M100 14 L100 30" stroke="#0f4c5c" strokeWidth="4" strokeLinecap="round" />
      <path d="M92 23 L100 31 L108 23" fill="none" stroke="#0f4c5c" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
