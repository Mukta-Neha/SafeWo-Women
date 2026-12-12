import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import { SeverityBadge, CategoryBadge } from '../common/Badge';
import { formatRelativeTime } from '../../utils/formatters';
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from '../../utils/constants';

// Helper component to center map only when target lat/lon/zoom primitives change
const ChangeView = ({ lat, lon, zoom }) => {
  const map = useMap();
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      map.setView([lat, lon], zoom || map.getZoom());
    }
  }, [lat, lon, zoom, map]);
  return null;
};

// Create custom colored DivIcon for Leaflet markers
const createIncidentIcon = (severity, isSelected = false) => {
  const colors = {
    CRITICAL: '#ef4444',
    HIGH: '#f97316',
    MEDIUM: '#f59e0b',
    LOW: '#10b981',
  };
  const color = colors[severity?.toUpperCase()] || '#e11d48';
  const size = isSelected ? 38 : 32;

  return L.divIcon({
    className: 'custom-leaflet-marker',
    html: `
      <div style="
        background-color: ${color};
        width: ${size}px;
        height: ${size}px;
        border-radius: 50%;
        border: 3px solid white;
        box-shadow: ${isSelected ? '0 0 0 5px rgba(225,29,72,0.35), ' : ''}0 4px 10px rgba(0,0,0,0.3);
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        font-size: 14px;
        font-weight: bold;
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
          <line x1="12" y1="9" x2="12" y2="13"/>
          <line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -18],
  });
};

const userLocationIcon = L.divIcon({
  className: 'user-location-marker',
  html: `
    <div style="
      background-color: #2563eb;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 3px solid white;
      box-shadow: 0 0 0 6px rgba(37,99,235,0.28);
    "></div>
  `,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const formatDist = (km) =>
  km < 1 ? `${Math.round(km * 1000)} m away` : `${km} km away`;

export const IncidentMap = ({
  incidents = [],
  userLocation,
  center,
  zoom = DEFAULT_MAP_ZOOM,
  radiusKm = '',
  selectedIncidentId = null,
  height = '500px',
  onMarkerClick,
}) => {
  const targetLat = center?.[0] ?? userLocation?.latitude ?? DEFAULT_MAP_CENTER[0];
  const targetLon = center?.[1] ?? userLocation?.longitude ?? DEFAULT_MAP_CENTER[1];
  const parsedRadiusKm = parseFloat(radiusKm);
  const showRadiusCircle =
    Number.isFinite(parsedRadiusKm) &&
    parsedRadiusKm > 0 &&
    userLocation?.latitude &&
    userLocation?.longitude;

  return (
    <div style={{ height }} className="w-full rounded-3xl overflow-hidden shadow-card border border-slate-200/80 dark:border-slate-800 relative z-0">
      <MapContainer
        center={[targetLat, targetLon]}
        zoom={zoom}
        scrollWheelZoom={true}
        className="w-full h-full"
      >
        <ChangeView lat={targetLat} lon={targetLon} zoom={zoom} />

        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {/* User Current Location Marker */}
        {userLocation && userLocation.latitude && userLocation.longitude && (
          <>
            <Marker
              position={[userLocation.latitude, userLocation.longitude]}
              icon={userLocationIcon}
            >
              <Popup>
                <div className="text-center p-1">
                  <span className="font-bold text-xs text-blue-600 block">
                    {userLocation.name || 'Your Focus Location'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {userLocation.latitude.toFixed(4)}, {userLocation.longitude.toFixed(4)}
                  </span>
                </div>
              </Popup>
            </Marker>

            {showRadiusCircle ? (
              <Circle
                center={[userLocation.latitude, userLocation.longitude]}
                radius={parsedRadiusKm * 1000}
                pathOptions={{
                  color: '#e11d48',
                  fillColor: '#e11d48',
                  fillOpacity: 0.08,
                  weight: 1.5,
                  dashArray: '5, 5',
                }}
              />
            ) : (
              <Circle
                center={[userLocation.latitude, userLocation.longitude]}
                radius={userLocation.accuracy || 40}
                pathOptions={{
                  color: '#3b82f6',
                  fillColor: '#3b82f6',
                  fillOpacity: 0.15,
                  weight: 1,
                }}
              />
            )}
          </>
        )}

        {/* Incident Markers */}
        {incidents.map((incident) => {
          if (!Number.isFinite(incident.latitude) || !Number.isFinite(incident.longitude)) return null;
          const isSelected = selectedIncidentId === incident._id;

          return (
            <Marker
              key={incident._id}
              position={[incident.latitude, incident.longitude]}
              icon={createIncidentIcon(incident.severity, isSelected)}
              eventHandlers={{
                click: () => onMarkerClick && onMarkerClick(incident),
              }}
            >
              <Popup className="custom-incident-popup">
                <div className="p-1 min-w-[200px] max-w-[260px]">
                  <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                    <CategoryBadge category={incident.category} />
                    <SeverityBadge severity={incident.severity} />
                  </div>
                  <h5 className="font-bold text-xs text-slate-900 mb-1 leading-snug">
                    {incident.title}
                  </h5>
                  <p className="text-[11px] text-slate-500 mb-1 truncate">
                    {incident.address}
                  </p>
                  {incident.distanceKm !== undefined && (
                    <p className="text-[11px] font-bold text-rose-600 mb-2">
                      {formatDist(incident.distanceKm)}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-slate-400 border-t pt-1.5">
                    <span>{formatRelativeTime(incident.createdAt)}</span>
                    <Link
                      to={`/incidents/${incident._id}`}
                      className="font-bold text-rose-600 hover:underline"
                    >
                      View Details &rarr;
                    </Link>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
};
