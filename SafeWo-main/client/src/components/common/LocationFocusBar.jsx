import React, { useState, useEffect, useRef } from 'react';
import { MapPin, Search, Crosshair, AlertCircle, Loader2, X } from 'lucide-react';
import api from '../../services/api';

export const CITY_PRESETS = [
  { name: 'Live GPS', id: 'gps' },
  { name: 'Kolkata', id: 'kolkata', lat: 22.5726, lon: 88.3639 },
  { name: 'Ranchi', id: 'ranchi', lat: 23.3685, lon: 85.3262 },
  { name: 'New Delhi', id: 'delhi', lat: 28.6328, lon: 77.2197 },
  { name: 'Mumbai', id: 'mumbai', lat: 19.076, lon: 72.8777 },
  { name: 'Bengaluru', id: 'bengaluru', lat: 12.9716, lon: 77.5946 },
];

export const LocationFocusBar = ({
  activeLocation,
  selectedCityId,
  detectedArea,
  isFallback = false,
  gpsLoading = false,
  gpsError = null,
  onSelectLiveGPS,
  onSelectPresetOrSearch,
  radiusKm,
  radiusOptions = [],
  onRadiusChange,
  extraAction = null,
}) => {
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setSearching(true);
        const res = await api.get('/safe-havens/geocode', {
          params: {
            q,
            lat: activeLocation?.latitude,
            lon: activeLocation?.longitude,
          },
        });
        setSuggestions(res.data?.data || []);
        setShowDropdown(true);
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchText, activeLocation?.latitude, activeLocation?.longitude]);

  const handlePickSuggestion = (item) => {
    setShowDropdown(false);
    setSearchText(item.shortName || item.city);
    onSelectPresetOrSearch({
      id: 'custom',
      name: item.shortName || item.city,
      lat: item.latitude,
      lon: item.longitude,
      isManual: true,
    });
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-card space-y-3">
      {/* Top Row: Presets + Radius + Extra Action */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mr-1 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-rose-600" />
            Location:
          </span>

          {CITY_PRESETS.map((preset) => {
            const isActive = selectedCityId === preset.id;
            if (preset.id === 'gps') {
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={onSelectLiveGPS}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {gpsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" />
                  )}
                  <span>{gpsLoading ? 'Locating...' : 'Live GPS'}</span>
                </button>
              );
            }

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onSelectPresetOrSearch({
                    id: preset.id,
                    name: preset.name,
                    lat: preset.lat,
                    lon: preset.lon,
                    isManual: false,
                  })
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  isActive
                    ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto justify-between lg:justify-end">
          {radiusOptions.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Radius:</span>
              <select
                value={radiusKm}
                onChange={(e) => onRadiusChange(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-rose-500/30"
              >
                {radiusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {extraAction}
        </div>
      </div>

      {/* Bottom Row: Address Search + Detected Location Status */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        {/* Area / Address Search */}
        <div ref={containerRef} className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchText}
            onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search your exact area, street, or city..."
            className="w-full pl-9 pr-8 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 placeholder-slate-400 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => {
                setSearchText('');
                setSuggestions([]);
                setShowDropdown(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Clear location search"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
            </button>
          )}

          {showDropdown && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden max-h-60 overflow-y-auto">
              {suggestions.map((item, idx) => (
                <button
                  key={`${item.latitude}-${item.longitude}-${idx}`}
                  type="button"
                  onClick={() => handlePickSuggestion(item)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-rose-50 dark:hover:bg-slate-800 border-b last:border-b-0 border-slate-100 dark:border-slate-800 transition-colors"
                >
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                    {item.shortName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {item.displayName}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Coordinates & Area Display */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {selectedCityId === 'gps' && isFallback && !gpsLoading ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{gpsError || 'GPS unavailable — showing default location. Search your area above.'}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>
                Active: <strong>{detectedArea || activeLocation.name}</strong>
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                ({activeLocation.latitude.toFixed(4)}, {activeLocation.longitude.toFixed(4)})
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

