import { useState, useEffect, useCallback, useRef } from 'react';

// Default fallback coordinate (Ranchi city center) used only until real GPS or manual location is set
const DEFAULT_FALLBACK = {
  latitude: 23.3441,
  longitude: 85.3096,
  accuracy: 15,
};

const STORAGE_KEY = 'safewo_last_location';

const loadSavedState = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.latitude === 'number' &&
        typeof parsed.longitude === 'number' &&
        Number.isFinite(parsed.latitude) &&
        Number.isFinite(parsed.longitude)
      ) {
        return {
          location: {
            latitude: parsed.latitude,
            longitude: parsed.longitude,
            accuracy: parsed.accuracy || 15,
            speed: parsed.speed ?? null,
            heading: parsed.heading ?? null,
            timestamp: parsed.timestamp || Date.now(),
            label: parsed.label || null,
          },
          source: parsed.source || 'gps',
        };
      }
    }
  } catch {
    // Ignore invalid sessionStorage JSON
  }
  return {
    location: DEFAULT_FALLBACK,
    source: 'fallback',
  };
};

const formatPosition = (position) => ({
  latitude: position.coords.latitude,
  longitude: position.coords.longitude,
  accuracy: position.coords.accuracy,
  speed: position.coords.speed,
  heading: position.coords.heading,
  timestamp: position.timestamp,
});

const requestBrowserPosition = (options) =>
  new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });

export const useGeolocation = (options = {}) => {
  const { enableWatch = false } = options;

  const initialRef = useRef(null);
  if (!initialRef.current) {
    initialRef.current = loadSavedState();
  }

  const [location, setLocation] = useState(initialRef.current.location);
  const [source, setSource] = useState(initialRef.current.source); // 'gps' | 'manual' | 'fallback'
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState('prompt'); // 'prompt', 'granted', 'denied'

  // Query permission status if browser supports it
  useEffect(() => {
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((result) => {
          setPermissionStatus(result.state);
          result.onchange = () => {
            setPermissionStatus(result.state);
          };
        })
        .catch(() => {
          // Permissions API query not supported for geolocation
        });
    }
  }, []);

  const getCurrentLocation = useCallback(async () => {
    setLoading(true);
    setError(null);

    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser. Search or pick your location manually.');
      setLoading(false);
      return null;
    }

    const applyGpsPosition = (position) => {
      const newLocation = formatPosition(position);
      setLocation(newLocation);
      setSource('gps');
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...newLocation, source: 'gps' }));
      setPermissionStatus('granted');
      setLoading(false);
      return newLocation;
    };

    try {
      // First try high accuracy GPS
      const position = await requestBrowserPosition({
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 15000,
      });
      return applyGpsPosition(position);
    } catch (err) {
      // If high-accuracy GPS timed out or was unavailable (common indoors / on desktop), retry with network/Wi-Fi positioning
      if (err.code !== err.PERMISSION_DENIED) {
        try {
          const fallbackPos = await requestBrowserPosition({
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 60000,
          });
          return applyGpsPosition(fallbackPos);
        } catch (retryErr) {
          err = retryErr;
        }
      }

      let msg = 'Unable to retrieve your location.';
      if (err.code === err.PERMISSION_DENIED) {
        msg = 'Location permission denied. Enable browser location or search your area manually.';
        setPermissionStatus('denied');
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        msg = 'Location information is currently unavailable. Try searching your area manually.';
      } else if (err.code === err.TIMEOUT) {
        msg = 'Location request timed out. Try again or search your area manually.';
      }
      setError(msg);
      setLoading(false);
      return null;
    }
  }, []);

  useEffect(() => {
    getCurrentLocation();
  }, [getCurrentLocation]);

  // Watch position if enableWatch is true
  useEffect(() => {
    if (!enableWatch || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const newLocation = formatPosition(position);
        setLocation(newLocation);
        setSource('gps');
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...newLocation, source: 'gps' }));
        setLoading(false);
      },
      (err) => {
        console.warn('Geolocation watch error:', err.message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [enableWatch]);

  const setManualLocation = useCallback((lat, lon, label = null) => {
    const manual = {
      latitude: Number(lat),
      longitude: Number(lon),
      accuracy: 10,
      timestamp: Date.now(),
      label,
    };
    setLocation(manual);
    setSource('manual');
    setError(null);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...manual, source: 'manual' }));
    return manual;
  }, []);

  return {
    location,
    source,
    isFallback: source === 'fallback',
    error,
    loading,
    permissionStatus,
    refreshLocation: getCurrentLocation,
    setManualLocation,
  };
};
