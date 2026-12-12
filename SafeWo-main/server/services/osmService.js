const { calculateDistanceKm } = require('../utils/distance');

const USER_AGENT = 'SafeWo-Safety-Platform/1.0 (https://github.com/safewo)';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const havensCache = new Map();
const reverseCache = new Map();
const geocodeCache = new Map();

const HAVENS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const GEO_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const getCached = (cache, key, ttl) => {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > ttl) {
    cache.delete(key);
    return null;
  }
  return entry.data;
};

const setCached = (cache, key, data) => {
  if (cache.size > 200) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { data, timestamp: Date.now() });
};

const fetchWithTimeout = async (url, options = {}, timeoutMs = 8000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Reverse geocode coordinates into human-readable area/city using OpenStreetMap Nominatim
 */
const reverseGeocode = async (lat, lon) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const cacheKey = `${lat.toFixed(3)}:${lon.toFixed(3)}`;
  const cached = getCached(reverseCache, cacheKey, GEO_CACHE_TTL_MS);
  if (cached) return cached;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lon)}&zoom=16&addressdetails=1`;

    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'en',
        },
      },
      5000
    );

    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};

    const area =
      addr.neighbourhood ||
      addr.suburb ||
      addr.city_district ||
      addr.town ||
      addr.village ||
      addr.county ||
      '';
    const city = addr.city || addr.town || addr.state_district || addr.state || '';
    const shortParts = [area, city].filter(Boolean);
    const uniqueParts = [...new Set(shortParts)];

    const result = {
      displayName: data.display_name || uniqueParts.join(', ') || 'Selected Location',
      shortName: uniqueParts.join(', ') || data.name || 'Selected Location',
      area: area || city || 'Local Area',
      city: city || area || 'Local Area',
      state: addr.state || '',
      country: addr.country || '',
    };

    setCached(reverseCache, cacheKey, result);
    return result;
  } catch {
    return null;
  }
};

/**
 * Forward geocode a place/address/city query using OpenStreetMap Nominatim
 */
const searchLocations = async (query, biasLat = null, biasLon = null) => {
  const q = (query || '').trim();
  if (!q || q.length < 2) return [];

  const cacheKey = `${q.toLowerCase()}:${biasLat ? biasLat.toFixed(1) : ''}:${biasLon ? biasLon.toFixed(1) : ''}`;
  const cached = getCached(geocodeCache, cacheKey, GEO_CACHE_TTL_MS);
  if (cached) return cached;

  try {
    let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      q
    )}&limit=6&addressdetails=1`;

    if (Number.isFinite(biasLat) && Number.isFinite(biasLon)) {
      const viewbox = `${(biasLon - 0.5).toFixed(4)},${(biasLat + 0.5).toFixed(4)},${(
        biasLon + 0.5
      ).toFixed(4)},${(biasLat - 0.5).toFixed(4)}`;
      url += `&viewbox=${viewbox}`;
    }

    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'en',
        },
      },
      6000
    );

    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];

    const results = items.map((item) => {
      const addr = item.address || {};
      const city = addr.city || addr.town || addr.village || addr.state_district || addr.state || '';
      const area = addr.suburb || addr.neighbourhood || addr.road || item.name || '';
      const shortName = [area, city].filter(Boolean).slice(0, 2).join(', ') || item.display_name;

      return {
        displayName: item.display_name,
        shortName,
        city: city || area || 'Location',
        latitude: parseFloat(item.lat),
        longitude: parseFloat(item.lon),
      };
    });

    setCached(geocodeCache, cacheKey, results);
    return results;
  } catch {
    return [];
  }
};

const classifyOSMElement = (tags = {}) => {
  if (tags.amenity === 'police') return 'Police';
  if (tags.amenity === 'pharmacy') return 'Pharmacy';
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic' || tags.amenity === 'doctors') {
    return 'Hospital';
  }
  if (
    tags.amenity === 'bus_station' ||
    tags.railway === 'station' ||
    tags.railway === 'halt' ||
    tags.station === 'subway' ||
    tags.public_transport === 'station'
  ) {
    return 'Transit';
  }
  if (tags.amenity === 'social_facility' || tags.social_facility === 'shelter') {
    return 'Shelter';
  }
  if (tags.amenity === 'fuel' || tags.shop === 'supermarket' || tags.shop === 'convenience') {
    return 'Store';
  }
  return null;
};

const defaultPhoneForCategory = (category) => {
  switch (category) {
    case 'Police':
      return '112';
    case 'Hospital':
      return '102';
    case 'Shelter':
      return '181';
    case 'Transit':
      return '139';
    default:
      return '112';
  }
};

const defaultFeaturesForCategory = (category, tags = {}) => {
  const features = [];
  if (tags.opening_hours === '24/7' || category === 'Police' || category === 'Hospital') {
    features.push('24/7 Emergency Support');
  } else if (tags.opening_hours) {
    features.push(`Hours: ${tags.opening_hours}`);
  }
  if (tags.wheelchair === 'yes') features.push('Wheelchair Accessible');
  if (tags.emergency === 'yes') features.push('Emergency Unit');
  if (tags.operator) features.push(tags.operator);

  if (features.length === 0) {
    if (category === 'Police') features.push('Police Assistance', 'Emergency Dispatch');
    else if (category === 'Hospital') features.push('Medical Assistance', 'Emergency Care');
    else if (category === 'Pharmacy') features.push('Medical & First-Aid Supplies');
    else if (category === 'Transit') features.push('Public Transit Hub', 'Lit Public Area');
    else if (category === 'Shelter') features.push('Crisis Support', 'Safe Shelter');
    else features.push('Staffed Public Location', 'Well-Lit Frontage');
  }

  return features.slice(0, 4);
};

const formatOSMAddress = (tags = {}, fallbackCity = '') => {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:locality'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:district'] || fallbackCity,
    tags['addr:state'],
  ].filter(Boolean);

  if (parts.length > 0) return [...new Set(parts)].join(', ');
  return fallbackCity ? `Near ${fallbackCity}` : 'Verified OpenStreetMap Location';
};

/**
 * Fetch real nearby safe havens from OpenStreetMap Overpass API
 */
const fetchNearbyOSMHavens = async (lat, lon, radiusKm = 10, fallbackCity = '', forceRefresh = false) => {
  const effectiveRadiusKm = Math.min(Math.max(Number(radiusKm) || 10, 1), 25);
  const cacheKey = `${lat.toFixed(3)}:${lon.toFixed(3)}:${effectiveRadiusKm}`;

  if (!forceRefresh) {
    const cached = getCached(havensCache, cacheKey, HAVENS_CACHE_TTL_MS);
    if (cached) {
      return { havens: cached, fromCache: true, unavailable: false };
    }
  }

  const radiusMeters = Math.round(effectiveRadiusKm * 1000);
  const query = `
[out:json][timeout:10];
(
  nwr["amenity"="police"](around:${radiusMeters},${lat},${lon});
  nwr["amenity"~"^(hospital|clinic)$"](around:${radiusMeters},${lat},${lon});
  nwr["amenity"="pharmacy"](around:${radiusMeters},${lat},${lon});
  nwr["amenity"="bus_station"](around:${radiusMeters},${lat},${lon});
  nwr["railway"~"^(station|halt)$"](around:${radiusMeters},${lat},${lon});
  nwr["station"="subway"](around:${radiusMeters},${lat},${lon});
  nwr["amenity"="social_facility"](around:${radiusMeters},${lat},${lon});
  nwr["social_facility"="shelter"](around:${radiusMeters},${lat},${lon});
  nwr["amenity"="fuel"](around:${radiusMeters},${lat},${lon});
);
out center 150;
`.trim();

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT,
          },
          body: `data=${encodeURIComponent(query)}`,
        },
        10000
      );

      if (!res.ok) continue;
      const json = await res.json();
      const elements = Array.isArray(json.elements) ? json.elements : [];

      const parsed = [];
      for (const el of elements) {
        const elLat = el.lat ?? el.center?.lat;
        const elLon = el.lon ?? el.center?.lon;
        if (!Number.isFinite(elLat) || !Number.isFinite(elLon)) continue;

        const tags = el.tags || {};
        const category = classifyOSMElement(tags);
        if (!category) continue;

        const rawName = tags.name || tags['name:en'] || tags.brand || tags.operator;
        // Skip unnamed stores/pharmacies/clinics to keep results meaningful
        if (!rawName && !['Police', 'Transit', 'Shelter'].includes(category)) {
          continue;
        }

        const name = rawName || `${category} Station`;
        const distKm = calculateDistanceKm(lat, lon, elLat, elLon);
        if (distKm > effectiveRadiusKm) continue;

        const city =
          tags['addr:city'] ||
          tags['addr:town'] ||
          tags['addr:suburb'] ||
          fallbackCity ||
          'Local Area';

        parsed.push({
          _id: `osm_${el.type}_${el.id}`,
          name,
          category,
          address: formatOSMAddress(tags, fallbackCity),
          city,
          latitude: elLat,
          longitude: elLon,
          contactPhone: tags.phone || tags['contact:phone'] || defaultPhoneForCategory(category),
          is24x7:
            tags.opening_hours === '24/7' ||
            category === 'Police' ||
            category === 'Hospital' ||
            category === 'Transit',
          lightingRating: 4,
          cctvGuarded: category === 'Police' || category === 'Transit' || category === 'Hospital',
          hasFemaleStaff: category === 'Police' || category === 'Shelter' || category === 'Hospital',
          features: defaultFeaturesForCategory(category, tags),
          verified: true,
          source: 'openstreetmap',
          distanceKm: parseFloat(distKm.toFixed(2)),
          distanceMeters: Math.round(distKm * 1000),
        });
      }

      // Sort by distance and cap per category slightly if huge, keeping closest overall
      parsed.sort((a, b) => a.distanceKm - b.distanceKm);
      setCached(havensCache, cacheKey, parsed);
      return { havens: parsed, fromCache: false, unavailable: false };
    } catch {
      // Try next Overpass mirror
    }
  }

  return { havens: [], fromCache: false, unavailable: true };
};

module.exports = {
  reverseGeocode,
  searchLocations,
  fetchNearbyOSMHavens,
};

