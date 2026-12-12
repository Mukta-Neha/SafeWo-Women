const SafeHaven = require('../models/SafeHaven');
const Incident = require('../models/Incident');
const { calculateDistanceKm } = require('../utils/distance');
const {
  reverseGeocode,
  searchLocations,
  fetchNearbyOSMHavens,
} = require('../services/osmService');

const SYNTHETIC_PLACEHOLDER_CITIES = new Set([
  'Live GPS',
  'Your Area',
  'Your Neighborhood',
  'Local Area',
  'Current Location',
]);

const isLegacySyntheticHaven = (haven) =>
  !haven.addedBy &&
  SYNTHETIC_PLACEHOLDER_CITIES.has(haven.city) &&
  (haven.name.includes('Police Post & Women Desk') ||
    haven.name.includes('Apollo / MedPlus 24/7 Emergency Pharmacy') ||
    haven.name.includes('District Hospital & 24/7 Emergency Trauma Care') ||
    haven.name.includes('Sakhi — One Stop Women Crisis Support Shelter') ||
    haven.name.includes('Transit & Metro Station CISF Women Helpdesk') ||
    haven.name.includes('24/7 Well-Lit Staffed Fuel & Quick-Stop Store'));

const matchesSearch = (haven, search) => {
  if (!search || !search.trim()) return true;
  const q = search.trim().toLowerCase();
  return (
    (haven.name && haven.name.toLowerCase().includes(q)) ||
    (haven.address && haven.address.toLowerCase().includes(q)) ||
    (haven.city && haven.city.toLowerCase().includes(q)) ||
    (haven.category && haven.category.toLowerCase().includes(q))
  );
};

// @desc    Get verified & real nearby safe havens with category, search, and radius filtering
// @route   GET /api/safe-havens
// @access  Public
const getSafeHavens = async (req, res, next) => {
  try {
    const {
      category,
      search,
      userLat,
      userLon,
      cityName,
      radiusKm = 10,
      limit = 60,
      forceRefresh,
    } = req.query;

    const uLat = parseFloat(userLat);
    const uLon = parseFloat(userLon);
    const hasCoords = Number.isFinite(uLat) && Number.isFinite(uLon);
    const effectiveRadiusKm = Math.min(Math.max(parseFloat(radiusKm) || 10, 1), 50);

    const dbQuery = { verified: true };
    if (category && category !== 'All') {
      dbQuery.category = category;
    }

    const dbHavensRaw = await SafeHaven.find(dbQuery);

    if (!hasCoords) {
      let results = dbHavensRaw
        .map((h) => (h.toObject ? h.toObject() : h))
        .filter((h) => !isLegacySyntheticHaven(h))
        .filter((h) => matchesSearch(h, search))
        .slice(0, parseInt(limit, 10));

      return res.status(200).json({
        success: true,
        count: results.length,
        data: results,
      });
    }

    // Reverse geocode area name in parallel with Overpass lookup
    const [geoInfo, osmResult] = await Promise.all([
      reverseGeocode(uLat, uLon),
      fetchNearbyOSMHavens(
        uLat,
        uLon,
        Math.min(effectiveRadiusKm, 25),
        cityName && !SYNTHETIC_PLACEHOLDER_CITIES.has(cityName) ? cityName : '',
        forceRefresh === 'true'
      ),
    ]);

    const detectedArea =
      geoInfo?.shortName ||
      (cityName && !SYNTHETIC_PLACEHOLDER_CITIES.has(cityName) ? cityName : 'Your Area');

    // Filter DB havens strictly within effectiveRadiusKm and exclude old synthetic placeholders
    const nearbyDbHavens = [];
    for (const haven of dbHavensRaw) {
      const hObj = haven.toObject ? haven.toObject() : haven;
      if (isLegacySyntheticHaven(hObj)) continue;
      if (!Number.isFinite(hObj.latitude) || !Number.isFinite(hObj.longitude)) continue;

      const distKm = calculateDistanceKm(uLat, uLon, hObj.latitude, hObj.longitude);
      if (distKm <= effectiveRadiusKm) {
        nearbyDbHavens.push({
          ...hObj,
          source: hObj.source || 'verified_db',
          distanceKm: parseFloat(distKm.toFixed(2)),
          distanceMeters: Math.round(distKm * 1000),
        });
      }
    }

    // Filter OSM havens by category, radius, and deduplicate against DB havens
    const osmHavens = (osmResult.havens || []).filter((osmItem) => {
      if (category && category !== 'All' && osmItem.category !== category) return false;
      if (osmItem.distanceKm > effectiveRadiusKm) return false;

      // Avoid duplicate pins if a DB haven already covers the same spot
      const duplicateInDb = nearbyDbHavens.some(
        (dbItem) =>
          dbItem.category === osmItem.category &&
          calculateDistanceKm(dbItem.latitude, dbItem.longitude, osmItem.latitude, osmItem.longitude) < 0.08
      );
      return !duplicateInDb;
    });

    let results = [...nearbyDbHavens, ...osmHavens].filter((h) => matchesSearch(h, search));
    results.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));

    const maxResults = Math.min(Math.max(parseInt(limit, 10) || 60, 1), 150);
    results = results.slice(0, maxResults);

    res.status(200).json({
      success: true,
      count: results.length,
      radiusKm: effectiveRadiusKm,
      detectedLocation: detectedArea,
      overpassUnavailable: osmResult.unavailable,
      data: results,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Refresh real nearby safe havens around a specific coordinate
// @route   POST /api/safe-havens/seed-nearby
// @access  Public
const seedNearbyHavens = async (req, res, next) => {
  try {
    const { latitude, longitude, cityName = '', radiusKm = 10 } = req.body;
    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ success: false, message: 'Valid Latitude and Longitude are required' });
    }

    // Clean up any legacy synthetic placeholders near this spot
    const allDb = await SafeHaven.find({ addedBy: null });
    const legacyIds = allDb
      .filter(
        (h) =>
          isLegacySyntheticHaven(h) &&
          calculateDistanceKm(lat, lon, h.latitude, h.longitude) <= 30
      )
      .map((h) => h._id);

    if (legacyIds.length > 0) {
      await SafeHaven.deleteMany({ _id: { $in: legacyIds } });
    }

    const [geoInfo, osmResult] = await Promise.all([
      reverseGeocode(lat, lon),
      fetchNearbyOSMHavens(lat, lon, parseFloat(radiusKm) || 10, cityName, true),
    ]);

    res.status(200).json({
      success: true,
      detectedLocation: geoInfo?.shortName || cityName || 'Your Area',
      overpassUnavailable: osmResult.unavailable,
      message: osmResult.unavailable
        ? 'Live map directory is temporarily busy; showing saved verified spots in this radius.'
        : `Found ${osmResult.havens.length} real safe havens near ${geoInfo?.shortName || 'your location'}`,
      data: osmResult.havens,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Forward geocode search query to coordinates
// @route   GET /api/safe-havens/geocode
// @access  Public
const geocodeLocation = async (req, res, next) => {
  try {
    const { q, lat, lon } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Search query must be at least 2 characters' });
    }
    const biasLat = parseFloat(lat);
    const biasLon = parseFloat(lon);
    const results = await searchLocations(
      q,
      Number.isFinite(biasLat) ? biasLat : null,
      Number.isFinite(biasLon) ? biasLon : null
    );
    res.status(200).json({ success: true, count: results.length, data: results });
  } catch (error) {
    next(error);
  }
};

// @desc    Reverse geocode coordinates to area/city
// @route   GET /api/safe-havens/reverse-geocode
// @access  Public
const reverseGeocodeLocation = async (req, res, next) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ success: false, message: 'Valid lat and lon are required' });
    }
    const info = await reverseGeocode(lat, lon);
    res.status(200).json({ success: true, data: info });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single safe haven
// @route   GET /api/safe-havens/:id
// @access  Public
const getSafeHavenById = async (req, res, next) => {
  try {
    const haven = await SafeHaven.findById(req.params.id);
    if (!haven) {
      return res.status(404).json({ success: false, message: 'Safe haven spot not found' });
    }
    res.status(200).json({ success: true, data: haven });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new safe haven suggestion
// @route   POST /api/safe-havens
// @access  Private
const createSafeHaven = async (req, res, next) => {
  try {
    const {
      name,
      category,
      address,
      city,
      latitude,
      longitude,
      contactPhone,
      is24x7,
      lightingRating,
      cctvGuarded,
      hasFemaleStaff,
      features,
    } = req.body;

    const haven = await SafeHaven.create({
      name,
      category,
      address,
      city: city || 'Local Area',
      latitude,
      longitude,
      contactPhone: contactPhone || '112',
      is24x7: is24x7 !== undefined ? is24x7 : true,
      lightingRating: lightingRating || 5,
      cctvGuarded: cctvGuarded !== undefined ? cctvGuarded : true,
      hasFemaleStaff: !!hasFemaleStaff,
      features: features && features.length > 0 ? features : ['24/7 Monitored', 'Well Lit', 'Emergency Assistance'],
      verified: true,
      addedBy: req.user ? req.user.id : null,
    });

    res.status(201).json({
      success: true,
      data: haven,
      message: 'Safe haven location added successfully!',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Evaluate Route Safety Score & Heat Index
// @route   POST /api/safe-havens/route-score
// @access  Public
const evaluateRouteSafety = async (req, res, next) => {
  try {
    const { originLat, originLon, destLat, destLon, originText, destText, timeOfDay } = req.body;

    let oLat = parseFloat(originLat);
    let oLon = parseFloat(originLon);
    if (!Number.isFinite(oLat) || !Number.isFinite(oLon)) {
      oLat = 28.6139;
      oLon = 77.209;
    }

    if (
      originText &&
      originText.trim() &&
      !/current\s*(gps\s*)?location/i.test(originText.trim())
    ) {
      const originMatches = await searchLocations(originText.trim(), oLat, oLon);
      if (originMatches.length > 0) {
        oLat = originMatches[0].latitude;
        oLon = originMatches[0].longitude;
      }
    }

    let dLat = parseFloat(destLat);
    let dLon = parseFloat(destLon);
    let resolvedDestName = destText || '';

    if ((!Number.isFinite(dLat) || !Number.isFinite(dLon)) && destText && destText.trim()) {
      const destMatches = await searchLocations(destText.trim(), oLat, oLon);
      if (destMatches.length > 0) {
        dLat = destMatches[0].latitude;
        dLon = destMatches[0].longitude;
        resolvedDestName = destMatches[0].shortName || destText;
      }
    }

    if (!Number.isFinite(dLat) || !Number.isFinite(dLon)) {
      dLat = oLat + 0.015;
      dLon = oLon + 0.012;
    }

    const midLat = (oLat + dLat) / 2;
    const midLon = (oLon + dLon) / 2;
    const totalDistKm = calculateDistanceKm(oLat, oLon, dLat, dLon);
    const corridorRadiusKm = Math.min(Math.max(3, totalDistKm * 0.8), 20);

    // Search for incidents near route corridor
    const allIncidents = await Incident.find({ status: { $ne: 'REJECTED' } });
    const corridorIncidents = allIncidents.filter((inc) => {
      if (!Number.isFinite(inc.latitude) || !Number.isFinite(inc.longitude)) return false;
      const dist = calculateDistanceKm(midLat, midLon, inc.latitude, inc.longitude);
      return dist <= corridorRadiusKm;
    });

    // Search for DB + real OSM safe havens near route corridor
    const [allDbHavens, osmResult] = await Promise.all([
      SafeHaven.find({ verified: true }),
      fetchNearbyOSMHavens(midLat, midLon, corridorRadiusKm, '', false),
    ]);

    const dbCorridorHavens = allDbHavens
      .filter((h) => !isLegacySyntheticHaven(h))
      .filter((h) => {
        const dist = calculateDistanceKm(midLat, midLon, h.latitude, h.longitude);
        return dist <= corridorRadiusKm;
      })
      .map((h) => h.toObject());

    const corridorHavens = [...dbCorridorHavens, ...(osmResult.havens || [])];

    // Calculate baseline safety score
    let score = 80;

    // Severity penalties
    corridorIncidents.forEach((inc) => {
      if (inc.severity === 'CRITICAL') score -= 12;
      else if (inc.severity === 'HIGH') score -= 7;
      else if (inc.severity === 'MEDIUM') score -= 4;
      else score -= 2;
    });

    // Haven bonuses
    score += Math.min(18, corridorHavens.length * 2);

    // Time of day factor
    const hour = timeOfDay !== undefined ? parseInt(timeOfDay, 10) : new Date().getHours();
    const isLateNight = hour >= 22 || hour < 5;
    if (isLateNight) {
      score -= 10;
    }

    score = Math.max(15, Math.min(98, score));

    let riskLevel = 'SAFE';
    let summary = 'Well-patrolled corridor with active 24/7 safe havens and good street visibility.';
    let recommendations = [
      'Stay on main arterial roads with active commercial storefronts',
      'Keep your SafeWo live tracking or Guardian check-in active',
      'Keep emergency helpline 112 on speed dial',
    ];

    if (score < 45) {
      riskLevel = 'HIGH RISK';
      summary = 'Caution: Multiple past safety alerts and limited night surveillance along this segment.';
      recommendations = [
        'Avoid walking alone after dark on this route',
        'Use verified app-based transit with vehicle number sharing',
        'Consider traveling along alternative commercial main avenues',
        'Activate SafeWo Safe Journey with 5-minute check-ins',
      ];
    } else if (score < 70) {
      riskLevel = 'MODERATE';
      summary = 'Moderate safety corridor. Maintain awareness and stay along lit avenues.';
      recommendations = [
        'Stay along brightly lit transit stations and retail hubs',
        'Share your live route with a trusted emergency contact',
      ];
    }

    res.status(200).json({
      success: true,
      data: {
        safetyScore: Math.round(score),
        riskLevel,
        summary,
        resolvedDestination: resolvedDestName,
        totalDistanceKm: parseFloat(totalDistKm.toFixed(2)),
        estimatedMinutesWalk: Math.max(1, Math.round(totalDistKm * 12)),
        estimatedMinutesDrive: Math.max(3, Math.round(totalDistKm * 2.5)),
        nearbyIncidentsCount: corridorIncidents.length,
        nearbySafeHavensCount: corridorHavens.length,
        nearbySafeHavens: corridorHavens.slice(0, 5),
        recommendations,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSafeHavens,
  getSafeHavenById,
  createSafeHaven,
  seedNearbyHavens,
  evaluateRouteSafety,
  geocodeLocation,
  reverseGeocodeLocation,
};
