const express = require('express');
const router = express.Router();
const {
  getSafeHavens,
  getSafeHavenById,
  createSafeHaven,
  seedNearbyHavens,
  evaluateRouteSafety,
  geocodeLocation,
  reverseGeocodeLocation,
} = require('../controllers/safeHavenController');
const { protect } = require('../middleware/auth');

router.get('/', getSafeHavens);
router.get('/geocode', geocodeLocation);
router.get('/reverse-geocode', reverseGeocodeLocation);
router.post('/seed-nearby', seedNearbyHavens);
router.post('/route-score', evaluateRouteSafety);
router.get('/:id', getSafeHavenById);
router.post('/', protect, createSafeHaven);

module.exports = router;
