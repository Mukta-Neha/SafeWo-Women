import React, { useState, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  Shield,
  Building2,
  Phone,
  Clock,
  Search,
  Plus,
  Navigation,
  Compass,
  Lightbulb,
  X,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import api from '../services/api';
import { useGeolocation } from '../hooks/useGeolocation';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { LocationFocusBar } from '../components/common/LocationFocusBar';

const ChangeMapView = ({ lat, lon, zoom }) => {
  const map = useMap();
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      map.setView([lat, lon], zoom || 14);
    }
  }, [lat, lon, zoom, map]);
  return null;
};

// Custom Marker Icons for Haven Types
const createHavenIcon = (category) => {
  const colors = {
    Police: '#2563eb',
    Hospital: '#ef4444',
    Pharmacy: '#10b981',
    Transit: '#8b5cf6',
    Shelter: '#e11d48',
    Store: '#f59e0b',
  };
  const color = colors[category] || '#2563eb';

  return L.divIcon({
    className: 'custom-haven-marker',
    html: `
      <div style="
        background-color: ${color};
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: 3px solid white;
        box-shadow: 0 4px 14px rgba(0,0,0,0.35);
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
      ">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      </div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -22],
  });
};

const userGpsIcon = L.divIcon({
  className: 'custom-user-marker',
  html: `
    <div style="
      background-color: #e11d48;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 3px solid white;
      box-shadow: 0 0 0 7px rgba(225, 29, 72, 0.4);
      display: flex;
      align-items: center;
      justify-content: center;
    ">
      <div style="width: 6px; height: 6px; background: white; border-radius: 50%;"></div>
    </div>
  `,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const HAVEN_RADIUS_OPTIONS = [
  { value: 2, label: 'Within 2 km' },
  { value: 5, label: 'Within 5 km' },
  { value: 10, label: 'Within 10 km' },
  { value: 25, label: 'Within 25 km' },
];

export const SafeHavensPage = () => {
  const {
    location: coords,
    source: gpsSource,
    isFallback,
    error: gpsError,
    loading: gpsLoading,
    refreshLocation,
    setManualLocation,
  } = useGeolocation();

  const [selectedCityId, setSelectedCityId] = useState(() =>
    gpsSource === 'manual' ? 'custom' : 'gps'
  );
  const [activeLocation, setActiveLocation] = useState({
    latitude: coords.latitude,
    longitude: coords.longitude,
    name: coords.label || (gpsSource === 'manual' ? 'Selected Area' : 'Live GPS'),
  });
  const [mapFocus, setMapFocus] = useState({
    lat: coords.latitude,
    lon: coords.longitude,
    zoom: 14,
  });

  const [radiusKm, setRadiusKm] = useState(5);
  const [detectedArea, setDetectedArea] = useState('');
  const [overpassUnavailable, setOverpassUnavailable] = useState(false);

  const [havens, setHavens] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedHaven, setSelectedHaven] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Route Safety Evaluator states
  const [originText, setOriginText] = useState('My Current Location');
  const [destText, setDestText] = useState('');
  const [evaluatingRoute, setEvaluatingRoute] = useState(false);
  const [routeScoreData, setRouteScoreData] = useState(null);

  // Suggest Haven Modal
  const [isSuggestModalOpen, setIsSuggestModalOpen] = useState(false);
  const [newHavenName, setNewHavenName] = useState('');
  const [newHavenCat, setNewHavenCat] = useState('Police');
  const [newHavenAddress, setNewHavenAddress] = useState('');
  const [newHavenPhone, setNewHavenPhone] = useState('');
  const [submittingHaven, setSubmittingHaven] = useState(false);

  // Sync with live GPS / manual location when on gps mode
  useEffect(() => {
    if (selectedCityId === 'gps' && coords?.latitude && coords?.longitude) {
      setActiveLocation({
        latitude: coords.latitude,
        longitude: coords.longitude,
        name: coords.label || (gpsSource === 'manual' ? 'Selected Area' : 'Live GPS'),
      });
      setMapFocus({
        lat: coords.latitude,
        lon: coords.longitude,
        zoom: radiusKm <= 2 ? 15 : radiusKm <= 5 ? 14 : radiusKm <= 10 ? 13 : 12,
      });
    }
  }, [coords?.latitude, coords?.longitude, coords?.label, gpsSource, selectedCityId, radiusKm]);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadHavens = useCallback(
    async (forceRefresh = false) => {
      try {
        setLoading(true);
        const params = {
          userLat: activeLocation.latitude,
          userLon: activeLocation.longitude,
          radiusKm,
        };
        if (selectedCategory !== 'All') params.category = selectedCategory;
        if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
        if (activeLocation.name && activeLocation.name !== 'Live GPS') {
          params.cityName = activeLocation.name;
        }
        if (forceRefresh) params.forceRefresh = 'true';

        const res = await api.get('/safe-havens', { params });
        if (res.data?.data) {
          setHavens(res.data.data);
          setDetectedArea(res.data.detectedLocation || '');
          setOverpassUnavailable(!!res.data.overpassUnavailable);
        }
      } catch (err) {
        console.error('Error fetching safe havens:', err);
      } finally {
        setLoading(false);
      }
    },
    [
      activeLocation.latitude,
      activeLocation.longitude,
      activeLocation.name,
      radiusKm,
      selectedCategory,
      debouncedSearch,
    ]
  );

  useEffect(() => {
    loadHavens(false);
  }, [loadHavens]);

  const handleSelectLiveGPS = async () => {
    setSelectedCityId('gps');
    const fresh = await refreshLocation();
    const target = fresh || coords;
    if (target?.latitude && target?.longitude) {
      setActiveLocation({
        latitude: target.latitude,
        longitude: target.longitude,
        name: 'Live GPS',
      });
      setMapFocus({
        lat: target.latitude,
        lon: target.longitude,
        zoom: radiusKm <= 2 ? 15 : radiusKm <= 5 ? 14 : 13,
      });
    }
  };

  const handleSelectPresetOrSearch = ({ id, name, lat, lon, isManual }) => {
    setSelectedCityId(id);
    if (isManual) {
      setManualLocation(lat, lon, name);
    }
    setActiveLocation({
      latitude: lat,
      longitude: lon,
      name,
    });
    setMapFocus({
      lat,
      lon,
      zoom: radiusKm <= 2 ? 15 : radiusKm <= 5 ? 14 : 13,
    });
    setSelectedHaven(null);
  };

  const handleRefreshNearbyHavens = async () => {
    try {
      setIsRefreshing(true);
      await api.post('/safe-havens/seed-nearby', {
        latitude: activeLocation.latitude,
        longitude: activeLocation.longitude,
        cityName: detectedArea || activeLocation.name,
        radiusKm,
      });
      await loadHavens(true);
    } catch (err) {
      console.error('Error refreshing nearby havens:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleEvaluateRoute = async (e) => {
    e.preventDefault();
    if (!destText.trim()) return;

    try {
      setEvaluatingRoute(true);
      const res = await api.post('/safe-havens/route-score', {
        originLat: activeLocation.latitude,
        originLon: activeLocation.longitude,
        originText,
        destText,
      });

      if (res.data?.data) {
        setRouteScoreData(res.data.data);
      }
    } catch (err) {
      console.error('Route evaluation error:', err);
    } finally {
      setEvaluatingRoute(false);
    }
  };

  const handleSuggestHaven = async (e) => {
    e.preventDefault();
    if (!newHavenName.trim() || !newHavenAddress.trim()) return;

    try {
      setSubmittingHaven(true);
      await api.post('/safe-havens', {
        name: newHavenName,
        category: newHavenCat,
        address: newHavenAddress,
        city: detectedArea || activeLocation.name,
        contactPhone: newHavenPhone || '112',
        latitude: activeLocation.latitude,
        longitude: activeLocation.longitude,
      });

      alert('Safe Haven submitted successfully! Thank you for protecting the community.');
      setIsSuggestModalOpen(false);
      setNewHavenName('');
      setNewHavenAddress('');
      setNewHavenPhone('');
      loadHavens(false);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to submit haven');
    } finally {
      setSubmittingHaven(false);
    }
  };

  const userPinPosition = [activeLocation.latitude, activeLocation.longitude];
  const categories = ['All', 'Police', 'Hospital', 'Pharmacy', 'Transit', 'Shelter', 'Store'];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-rose-700 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-blue-700/20 relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-xs font-bold uppercase tracking-wider mb-2">
              <Shield className="w-3.5 h-3.5" />
              Verified 24/7 Safe Points & Route Heatmap
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Safe Haven & Route Finder</h1>
            <p className="text-blue-100 text-xs sm:text-sm max-w-xl mt-1">
              Locate real nearby Police Stations, Hospitals, Pharmacies, Transit Hubs, and Crisis Shelters around your exact coordinates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsSuggestModalOpen(true)}
            className="px-5 py-2.5 rounded-2xl bg-white text-blue-900 font-bold text-xs shadow-lg hover:bg-blue-50 active:scale-95 transition-all flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4 text-blue-700" />
            Suggest Safe Spot
          </button>
        </div>
      </div>

      {/* LOCATION SELECTOR, AREA SEARCH & RADIUS BAR */}
      <LocationFocusBar
        activeLocation={activeLocation}
        selectedCityId={selectedCityId}
        detectedArea={detectedArea}
        isFallback={isFallback}
        gpsLoading={gpsLoading}
        gpsError={gpsError}
        onSelectLiveGPS={handleSelectLiveGPS}
        onSelectPresetOrSearch={handleSelectPresetOrSearch}
        radiusKm={radiusKm}
        radiusOptions={HAVEN_RADIUS_OPTIONS}
        onRadiusChange={(val) => setRadiusKm(Number(val))}
        extraAction={
          <button
            type="button"
            onClick={handleRefreshNearbyHavens}
            disabled={isRefreshing}
            title="Refresh real nearby safe havens around this location"
            className="px-3.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh Nearby'}</span>
          </button>
        }
      />

      {overpassUnavailable && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>
            Live OpenStreetMap directory is temporarily unreachable. Showing verified community spots within {radiusKm} km. Click &ldquo;Refresh Nearby&rdquo; to retry.
          </span>
        </div>
      )}

      {/* ROUTE SAFETY EVALUATOR SECTION */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Compass className="w-5 h-5 text-rose-600" />
          <h2 className="text-lg font-black text-slate-900 dark:text-white">Route Safety Score Evaluator</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Analyze safety factors, safe haven coverage, and past incidents along any corridor.
        </p>

        <form onSubmit={handleEvaluateRoute} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={originText}
            onChange={(e) => setOriginText(e.target.value)}
            className="flex-1 px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
            placeholder="Starting Point (e.g. My Current Location or Street Name)"
            required
          />
          <input
            type="text"
            value={destText}
            onChange={(e) => setDestText(e.target.value)}
            className="flex-1 px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-blue-500 outline-none font-medium"
            placeholder="Destination (e.g. Howrah Station, Park Street, Connaught Place)"
            required
          />
          <button
            type="submit"
            disabled={evaluatingRoute}
            className="px-6 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-600/30 active:scale-95 transition-all"
          >
            {evaluatingRoute ? 'Evaluating...' : 'Score Route'}
          </button>
        </form>

        {/* Evaluation Result Card */}
        {routeScoreData && (
          <div className="mt-4 p-5 rounded-3xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-4 animate-fadeIn">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-14 h-14 rounded-2xl text-white font-black text-xl flex items-center justify-center shadow-lg ${
                    routeScoreData.safetyScore >= 75
                      ? 'bg-emerald-600 shadow-emerald-600/30'
                      : routeScoreData.safetyScore >= 50
                      ? 'bg-amber-500 shadow-amber-500/30'
                      : 'bg-rose-600 shadow-rose-600/30'
                  }`}
                >
                  {routeScoreData.safetyScore}%
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-white">Safety Index:</span>
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full font-black ${
                        routeScoreData.riskLevel === 'SAFE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : routeScoreData.riskLevel === 'MODERATE'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {routeScoreData.riskLevel}
                    </span>
                    {routeScoreData.resolvedDestination && (
                      <span className="text-[11px] text-slate-500">
                        to {routeScoreData.resolvedDestination}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{routeScoreData.summary}</p>
                </div>
              </div>

              <div className="flex gap-4 text-xs text-slate-500">
                <div>
                  <span>Distance:</span>{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{routeScoreData.totalDistanceKm} km</strong>
                </div>
                <div>
                  <span>Walk ETA:</span>{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{routeScoreData.estimatedMinutesWalk}m</strong>
                </div>
                <div>
                  <span>Drive ETA:</span>{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{routeScoreData.estimatedMinutesDrive}m</strong>
                </div>
              </div>
            </div>

            {/* Recommendations */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 text-xs space-y-1.5">
              <span className="font-bold uppercase tracking-wider text-slate-400 text-[10px] flex items-center gap-1">
                <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                Route Safety Advisory:
              </span>
              <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-300">
                {routeScoreData.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* FILTER PILLS & SEARCH */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        {/* Category Pills */}
        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
                selectedCategory === cat
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Search + Proximity Count Info */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter havens by name or street..."
              className="w-full sm:w-56 pl-8 pr-3 py-2 rounded-2xl text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <span className="text-xs text-slate-500 font-medium whitespace-nowrap">
            Showing <strong>{havens.length}</strong> within <strong>{radiusKm} km</strong>
          </span>
        </div>
      </div>

      {/* MAP & CARDS SPLIT LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Leaflet Map (7 cols) */}
        <div className="lg:col-span-7 h-[520px] bg-slate-100 dark:bg-slate-900 rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-card relative">
          <MapContainer center={userPinPosition} zoom={14} scrollWheelZoom={true} className="w-full h-full">
            <ChangeMapView lat={mapFocus.lat} lon={mapFocus.lon} zoom={mapFocus.zoom} />
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            {/* Active User GPS Pin */}
            <Marker position={userPinPosition} icon={userGpsIcon}>
              <Popup>
                <div className="p-1 text-xs">
                  <strong className="text-rose-600 font-bold block">
                    {detectedArea || activeLocation.name}
                  </strong>
                  <span className="text-slate-500 font-mono text-[11px]">
                    {activeLocation.latitude.toFixed(4)}, {activeLocation.longitude.toFixed(4)}
                  </span>
                </div>
              </Popup>
            </Marker>

            {/* Active Search Radius Circle */}
            <Circle
              center={userPinPosition}
              radius={radiusKm * 1000}
              pathOptions={{
                color: '#2563eb',
                fillColor: '#3b82f6',
                fillOpacity: 0.08,
                weight: 1.5,
                dashArray: '5, 5',
              }}
            />

            {/* Haven Markers */}
            {havens.map((h) => (
              <Marker
                key={h._id}
                position={[h.latitude, h.longitude]}
                icon={createHavenIcon(h.category)}
                eventHandlers={{
                  click: () => setSelectedHaven(h),
                }}
              >
                <Popup>
                  <div className="p-1 space-y-1.5 text-xs">
                    <strong className="text-sm font-bold block text-slate-900">{h.name}</strong>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                        {h.category}
                      </span>
                      {h.distanceKm !== undefined && (
                        <span className="text-[10px] font-bold text-emerald-700">
                          {h.distanceKm < 1 ? `${Math.round(h.distanceKm * 1000)}m away` : `${h.distanceKm} km away`}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 text-[11px]">{h.address}</p>
                    <div className="pt-1 flex gap-2">
                      <a
                        href={`tel:${h.contactPhone}`}
                        className="px-2.5 py-1 rounded bg-blue-600 text-white font-bold text-[11px]"
                      >
                        Call {h.contactPhone}
                      </a>
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&origin=${activeLocation.latitude},${activeLocation.longitude}&destination=${h.latitude},${h.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]"
                      >
                        Directions
                      </a>
                    </div>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>

        {/* Haven Cards List (5 cols) */}
        <div className="lg:col-span-5 space-y-3 max-h-[520px] overflow-y-auto pr-1">
          {loading ? (
            <div className="py-20 flex justify-center">
              <LoadingSpinner size="lg" />
            </div>
          ) : havens.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
              <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500">
                No safe havens found within {radiusKm} km for this filter.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {radiusKm < 25 && (
                  <button
                    type="button"
                    onClick={() => setRadiusKm(25)}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs shadow-md"
                  >
                    Expand to 25 km
                  </button>
                )}
                {selectedCategory !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs"
                  >
                    Show All Categories
                  </button>
                )}
              </div>
            </div>
          ) : (
            havens.map((h) => {
              const isSel = selectedHaven?._id === h._id;
              const isWalkable = (h.distanceKm ?? 99) < 2;

              return (
                <div
                  key={h._id}
                  onClick={() => {
                    setSelectedHaven(h);
                    setMapFocus({ lat: h.latitude, lon: h.longitude, zoom: 16 });
                  }}
                  className={`p-4 rounded-3xl border transition-all cursor-pointer ${
                    isSel
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                          {h.category}
                        </span>
                        {h.is24x7 && (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> 24/7 Open
                          </span>
                        )}
                        {isWalkable && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            Nearby
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-slate-900 dark:text-white mt-1">{h.name}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">{h.address}</p>
                    </div>

                    {h.distanceKm !== undefined && (
                      <div className="text-right flex-shrink-0">
                        <span className="text-sm font-black text-blue-600">
                          {h.distanceKm < 1 ? `${Math.round(h.distanceKm * 1000)} m` : `${h.distanceKm} km`}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          ~{Math.max(1, Math.round(h.distanceKm * 12))}m walk
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Feature badges */}
                  <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-[10px]">
                    {h.features?.slice(0, 3).map((feat, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-medium"
                      >
                        ✓ {feat}
                      </span>
                    ))}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between gap-2 mt-3 pt-2">
                    <a
                      href={`tel:${h.contactPhone}`}
                      onClick={(e) => e.stopPropagation()}
                      className="flex-1 py-1.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call {h.contactPhone}
                    </a>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&origin=${activeLocation.latitude},${activeLocation.longitude}&destination=${h.latitude},${h.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="py-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5 text-blue-500" />
                      Directions
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* SUGGEST SAFE SPOT MODAL */}
      {isSuggestModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600" />
                Suggest a Safe Haven Spot
              </h3>
              <button
                onClick={() => setIsSuggestModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSuggestHaven} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Place Name</label>
                <input
                  type="text"
                  placeholder="e.g. 24/7 MedPlus Pharmacy, Pink Police Booth"
                  value={newHavenName}
                  onChange={(e) => setNewHavenName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={newHavenCat}
                  onChange={(e) => setNewHavenCat(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none"
                >
                  <option value="Police">Police Post / Booth</option>
                  <option value="Pharmacy">24/7 Pharmacy</option>
                  <option value="Hospital">Hospital / Clinic</option>
                  <option value="Transit">Transit / Metro Helpdesk</option>
                  <option value="Shelter">Women&apos;s Crisis Shelter</option>
                  <option value="Store">24/7 Staffed Store</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Full Address</label>
                <input
                  type="text"
                  placeholder="e.g. Near Main Station Circle"
                  value={newHavenAddress}
                  onChange={(e) => setNewHavenAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Phone Number</label>
                <input
                  type="text"
                  placeholder="e.g. 112 or local desk number"
                  value={newHavenPhone}
                  onChange={(e) => setNewHavenPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsSuggestModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingHaven}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/30"
                >
                  {submittingHaven ? 'Submitting...' : 'Submit Haven'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
