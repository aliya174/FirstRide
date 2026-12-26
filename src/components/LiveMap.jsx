import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function makePinIcon(emoji, bgColor) {
  return L.divIcon({
    className: 'custom-map-pin',
    html: `<div style="background:${bgColor};color:#fff;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:18px;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);">${emoji}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

export default function LiveMap({
  vehicleCoords,
  hospitalCoords,
  hospitalLabel = 'Hospital',
  dark = false,
  height = 240
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const vehicleMarkerRef = useRef(null);
  const hospitalMarkerRef = useRef(null);
  const lineRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter = vehicleCoords || hospitalCoords || { lat: 13.03, lng: 80.21 };
    const map = L.map(containerRef.current, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: 12,
      attributionControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      vehicleMarkerRef.current = null;
      hospitalMarkerRef.current = null;
      lineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const points = [];

    if (vehicleCoords && typeof vehicleCoords.lat === 'number') {
      const pos = [vehicleCoords.lat, vehicleCoords.lng];
      points.push(pos);
      if (!vehicleMarkerRef.current) {
        vehicleMarkerRef.current = L.marker(pos, {
          icon: makePinIcon('🚗', '#0369a1')
        })
          .addTo(map)
          .bindPopup('Vehicle');
      } else {
        vehicleMarkerRef.current.setLatLng(pos);
      }
    }

    if (hospitalCoords && typeof hospitalCoords.lat === 'number') {
      const hPos = [hospitalCoords.lat, hospitalCoords.lng];
      points.push(hPos);
      if (!hospitalMarkerRef.current) {
        hospitalMarkerRef.current = L.marker(hPos, {
          icon: makePinIcon('🏥', '#059669')
        })
          .addTo(map)
          .bindPopup(hospitalLabel);
      } else {
        hospitalMarkerRef.current.setLatLng(hPos);
        hospitalMarkerRef.current.setPopupContent(hospitalLabel);
      }
    }

    if (points.length === 2) {
      if (!lineRef.current) {
        lineRef.current = L.polyline(points, {
          color: dark ? '#38bdf8' : '#0f4c5c',
          weight: 4,
          dashArray: '8 6'
        }).addTo(map);
      } else {
        lineRef.current.setLatLngs(points);
      }
      map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    } else if (points.length === 1) {
      map.setView(points[0], 13);
    }
  }, [
    vehicleCoords?.lat,
    vehicleCoords?.lng,
    hospitalCoords?.lat,
    hospitalCoords?.lng,
    hospitalLabel,
    dark
  ]);

  return (
    <div
      ref={containerRef}
      className={`live-map-box ${dark ? 'dark-map' : ''}`}
      style={{ height, width: '100%', borderRadius: 14, overflow: 'hidden' }}
    />
  );
}
