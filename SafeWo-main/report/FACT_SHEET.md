# SafeWo Codebase Fact Sheet

Every technical claim, endpoint, collection, event, algorithm, and limitation in the SafeWo Project Report traces directly to the source files listed below.

## 1. Repository Overview & Stack
- **Project Name**: SafeWo ("Your Safety. One Click Away.")
- **Architecture**: Monorepo with React/Vite SPA (`client/`) and Node.js/Express REST + Socket.io backend (`server/`).
- **Root Orchestrator**: `package.json` (`concurrently` v8.2.2 running `dev:server` and `dev:client`).
- **Frontend (`client/package.json`)**: React 18.3.1, Vite 5.2.11, Tailwind CSS 3.4.3, Redux Toolkit 2.2.5, React Redux 9.1.2, React Router DOM 6.23.1, Axios 1.7.2, Leaflet 1.9.4, React-Leaflet 4.2.1, Lucide React 0.379.0, Recharts 2.12.7, Socket.io-client 4.7.5.
- **Backend (`server/package.json`)**: Node.js (verified on v24.13.1), Express 4.19.2, Mongoose 8.3.4, `mongodb-memory-server` 9.2.0 (automatic embedded fallback), Socket.io 4.7.5, `jsonwebtoken` 9.0.2, `bcryptjs` 2.4.3, `express-validator` 7.0.2, `express-rate-limit` 7.2.0, `helmet` 7.1.0, `cors` 2.8.5, `morgan` 1.10.0, `nodemailer` 10.0.1, `dotenv` 16.4.5.

## 2. Database Collections (9 Mongoose Models in `server/models/`)
1. **User** (`User.js`): `name` (String, max 80, required), `email` (String, unique, lowercase, regex-validated), `phone` (String, required), `password` (String, min 6, `select: false`, bcrypt salt rounds 10 in pre-save hook), `role` (`'USER' | 'ADMIN'`, default `'USER'`), `profileImage` (String), `emergencyPreferences` (`autoShareLocation`, `notifyBySms`, `soundAlarm` booleans, default `true`), `resetPasswordToken` (String), `resetPasswordExpire` (Date), `timestamps`. Methods: `matchPassword`.
2. **EmergencyContact** (`EmergencyContact.js`): `userId` (ObjectId ref User, indexed), `name`, `relationship`, `phone`, `email` (lowercase), `priority` (Number 1..5, default 1), `isPrimary` (Boolean, default false), `timestamps`. Controller enforces max 10 contacts per user; first contact auto-promoted to primary.
3. **Alert** (`Alert.js`): `userId` (ObjectId ref User, indexed), `type` (`'SOS' | 'PANIC' | 'MEDICAL' | 'UNSAFE_COMMUTE'`, default `'SOS'`), `latitude` (Number, required), `longitude` (Number, required), `accuracy` (Number, default 10), `message` (String), `status` (`'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED' | 'CANCELLED'`, default `'ACTIVE'`, indexed), `emergencyContactsNotified` ([`contactId`, `name`, `phone`, `status`]), `recipients` ([String]), `resolvedAt` (Date), `resolvedBy` (ObjectId ref User), `resolutionNotes` (String), `timestamps`. Compound index `{ status: 1, createdAt: -1 }`.
4. **Location** (`Location.js`): `userId` (ObjectId ref User, indexed), `alertId` (ObjectId ref Alert, indexed), `latitude` (Number), `longitude` (Number), `accuracy` (Number), `speed` (Number), `heading` (Number), `timestamp` (Date, indexed), `timestamps`. Compound index `{ userId: 1, timestamp: -1 }`.
5. **Incident** (`Incident.js`): `userId` (ObjectId ref User, indexed), `title` (String, max 120), `description` (String, max 2000), `category` (`'Harassment' | 'Theft' | 'Stalking' | 'Unsafe Area' | 'Suspicious Activity' | 'Violence' | 'Accident' | 'Other'`, indexed), `severity` (`'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'`, default `'MEDIUM'`, indexed), `latitude` (Number), `longitude` (Number), `address` (String), `image` (String), `anonymous` (Boolean, default false), `status` (`'PENDING' | 'VERIFIED' | 'REJECTED' | 'RESOLVED'`, default `'PENDING'`, indexed), `helpfulUsers` ([ObjectId ref User]), `misinformationReports` ([`userId`, `reason`, `reportedAt`]), `timestamps`. Indexes `{ latitude: 1, longitude: 1 }`, `{ createdAt: -1 }`. Auto-reverts `VERIFIED` -> `PENDING` if `misinformationReports.length >= 3`.
6. **SafeZone** (`SafeZone.js`): `userId` (ObjectId ref User, indexed), `name`, `type` (`'Home' | 'College' | 'Office' | 'Hostel' | 'Family House' | 'Other'`), `address`, `latitude`, `longitude`, `radius` (Number 50..5000m, default 200), `timestamps`. Compound index `{ userId: 1, createdAt: -1 }`.
7. **SafeHaven** (`SafeHaven.js`): `name`, `category` (`'Police' | 'Hospital' | 'Pharmacy' | 'Transit' | 'Shelter' | 'Store' | 'Other'`), `address`, `city`, `latitude`, `longitude`, `contactPhone` (default `'112'`), `is24x7` (Boolean), `verified` (Boolean), `lightingRating` (Number 1..5), `cctvGuarded` (Boolean), `hasFemaleStaff` (Boolean), `features` ([String]), `addedBy` (ObjectId ref User), `timestamps`. Indexes `{ latitude: 1, longitude: 1 }`, `{ category: 1, verified: 1 }`.
8. **SafeJourney** (`SafeJourney.js`): `userId` (ObjectId ref User, indexed), `startLocationName`, `destinationName`, `transportMode` (`'Walking' | 'Cab / Taxi' | 'Auto-Rickshaw' | 'Public Bus' | 'Metro / Train' | 'Bicycle' | 'Personal Vehicle'`), `vehicleNumber`, `driverDetails`, `estimatedMinutes` (2..480), `checkInIntervalMinutes`, `startedAt`, `expectedArrivalAt`, `nextCheckInDueAt`, `status` (`'active' | 'completed' | 'missed_checkin' | 'emergency' | 'cancelled'`, indexed), `checkIns` (subdocument `[timestamp, latitude, longitude, batteryLevel, status: 'safe'|'delayed'|'alert', note]`), `lastKnownLocation` (`latitude`, `longitude`, `accuracy`, `updatedAt`), `batteryLevel`, `completionNotes`, `timestamps`. Compound index `{ userId: 1, status: 1 }`.
9. **Notification** (`Notification.js`): `userId` (ObjectId ref User, indexed), `type` (`'SOS' | 'Incident' | 'Safety' | 'System'`), `title`, `message`, `read` (Boolean, indexed), `link`, `metadata` (Mixed), `timestamps`. Compound index `{ userId: 1, createdAt: -1 }`.

## 3. REST API Endpoints (`server/server.js` & `server/routes/`)
- **Health**: `GET /api/health` (Public)
- **Auth (`/api/auth`)**:
  - `POST /api/auth/register` (Public, `authLimiter`, `registerValidation`)
  - `POST /api/auth/login` (Public, `authLimiter`, `loginValidation`)
  - `GET /api/auth/me` (Private `protect`)
  - `POST /api/auth/forgot-password` (Public, `authLimiter`)
  - `POST /api/auth/reset-password` (Public, `authLimiter`)
- **Users (`/api/users`)**:
  - `GET /api/users/me` (Private)
  - `PUT /api/users/me` (Private)
  - `PUT /api/users/update-password` (Private)
  - `GET /api/users` (Private, Admin)
  - `DELETE /api/users/:id` (Private, Admin)
- **Emergency Contacts (`/api/contacts`)** (All Private `protect`):
  - `GET /api/contacts`
  - `POST /api/contacts` (`contactValidation`)
  - `PUT /api/contacts/:id`
  - `DELETE /api/contacts/:id`
- **Emergency SOS Alerts (`/api/alerts`)** (All Private `protect`):
  - `POST /api/alerts/sos` (`sosValidation`)
  - `GET /api/alerts/active`
  - `POST /api/alerts/location`
  - `GET /api/alerts` (paginated, status filter)
  - `GET /api/alerts/:id` (returns alert + up to 50 Location breadcrumbs)
  - `PUT /api/alerts/:id/resolve`
  - `PUT /api/alerts/:id/cancel`
- **Safety Incidents (`/api/incidents`)**:
  - `GET /api/incidents` (Public; supports `keyword`, `category`, `severity`, `status`, `dateRange` `24H|7D|30D`, `userLat`, `userLon`, `radiusKm`, `sortBy`, `page`, `limit`)
  - `GET /api/incidents/:id` (Public; masks `userId` if `anonymous: true`)
  - `POST /api/incidents` (Private `protect`, `incidentValidation`)
  - `PUT /api/incidents/:id` (Private owner or Admin)
  - `DELETE /api/incidents/:id` (Private owner or Admin)
  - `POST /api/incidents/:id/helpful` (Private)
  - `POST /api/incidents/:id/misinformation` (Private)
- **Trusted Safe Zones (`/api/safe-zones`)** (All Private `protect`):
  - `GET /api/safe-zones` (optional `userLat`, `userLon` computes `distanceMeters` and `isUserInside`)
  - `POST /api/safe-zones` (`safeZoneValidation`)
  - `POST /api/safe-zones/check`
  - `PUT /api/safe-zones/:id`
  - `DELETE /api/safe-zones/:id`
- **Safe Havens & Geocoding (`/api/safe-havens`)**:
  - `GET /api/safe-havens` (Public; merges MongoDB verified havens & OpenStreetMap Overpass API nearby POIs within `radiusKm`, deduplicated within 80 m, sorted by Haversine distance)
  - `GET /api/safe-havens/geocode` (Public; Nominatim forward search)
  - `GET /api/safe-havens/reverse-geocode` (Public; Nominatim reverse lookup)
  - `POST /api/safe-havens/seed-nearby` (Public; force-refreshes Overpass cache & cleans legacy synthetic placeholders)
  - `POST /api/safe-havens/route-score` (Public; computes 15–98% route safety index from corridor incidents, havens, and time of day)
  - `GET /api/safe-havens/:id` (Public)
  - `POST /api/safe-havens` (Private `protect`)
- **Safe Journey (`/api/journeys`)** (All Private `protect`):
  - `POST /api/journeys`
  - `GET /api/journeys/active`
  - `GET /api/journeys/history`
  - `PUT /api/journeys/:id/check-in`
  - `PUT /api/journeys/:id/extend`
  - `PUT /api/journeys/:id/complete`
  - `PUT /api/journeys/:id/missed`
- **Notifications (`/api/notifications`)** (All Private `protect`):
  - `GET /api/notifications`
  - `PUT /api/notifications/read-all`
  - `DELETE /api/notifications`
  - `PUT /api/notifications/:id/read`
- **Admin Command Center (`/api/admin`)** (All Private `protect` + `authorize('ADMIN')`):
  - `GET /api/admin/stats` (counts, category aggregation, severity aggregation, 6-month timeline aggregation, resolution rate)
  - `GET /api/admin/alerts`
  - `PUT /api/admin/alerts/:id`
  - `GET /api/admin/incidents`
  - `PUT /api/admin/incidents/:id`

## 4. Real-Time Socket.io Events (`server/socket/socketHandler.js`)
- **Connection Authentication**: Reads JWT from `socket.handshake.auth.token` or `Authorization` header; joins `user:<userId>` and `admin-channel` (for `ADMIN` role). Allows unauthenticated guest connections (`socket.user = null`) for public incident map feeds.
- **Client -> Server**: `alert:join` (`alertId`), `alert:leave` (`alertId`), `location:send` (broadcasts `location:updated` to `admin-channel` and `alert:<alertId>`).
- **Server -> Client**: `sos:created` (to `admin-channel`), `sos:created:public` (broadcast), `sos:updated` (to `admin-channel`, `user:<id>`, `alert:<id>`), `sos:resolved`, `sos:resolved:public`, `location:updated`, `incident:created` (broadcast), `incident:updated` (broadcast), `notification:new` (to `user:<id>`).

## 5. Algorithms & Client Modules
- **Haversine Distance & Geofencing** (`server/utils/distance.js`, `client/src/hooks/useSafeZoneCheck.js`): Computes great-circle distance using Earth radius $R = 6371$ km ($6371000$ m); `isPointInsideSafeZone` returns `distance <= radiusMeters`.
- **Route Safety Score Evaluator** (`safeHavenController.js`): Baseline score 80, deducts 12/7/4/2 per corridor CRITICAL/HIGH/MEDIUM/LOW incident within `min(max(3, totalDistKm * 0.8), 20)` km of route midpoint, adds `min(18, corridorHavens.length * 2)` bonus, deducts 10 between 22:00 and 04:59, clamps to `[15, 98]` (`SAFE >= 70`, `MODERATE 45–69`, `HIGH RISK < 45`).
- **OSM Service** (`server/services/osmService.js`): In-memory TTL caching (10 min Overpass havens, 30 min Nominatim geocode/reverse), Overpass mirror failover (`overpass-api.de` -> `overpass.kumi.systems`), 80 m spatial deduplication against MongoDB SafeHavens.
- **Client Pages (`client/src/pages/`)**: `Home.jsx`, `Login.jsx`, `Register.jsx`, `ForgotPassword.jsx`, `ResetPassword.jsx`, `Dashboard.jsx`, `SOSPage.jsx`, `Incidents.jsx`, `IncidentDetails.jsx`, `EmergencyContacts.jsx`, `SafeZones.jsx`, `AlertHistory.jsx`, `Profile.jsx`, `Settings.jsx`, `SafetyToolkit.jsx`, `SafeJourneyPage.jsx`, `SafeHavensPage.jsx`, `LegalRightsPage.jsx`, `AdminDashboard.jsx`, `AdminAlerts.jsx`, `AdminIncidents.jsx`, `AdminUsers.jsx`, `NotFound.jsx`.
- **Client Non-Emergency Safety Components**: `FakeCallModal.jsx` (Web Audio ringtone synthesis + Web Speech API dialogue), `StealthCloak.jsx` (Calculator / QuickNotes disguise via `Alt+S` / `Esc` and secret PIN `1234=` or `9999=` or `safewo`), `SafetyToolkit.jsx` (MediaRecorder audio memo), `LegalRightsPage.jsx` (Zero FIR, CrPC 46(4), POSH Act 2013, NALSA 15100, Sec 228A, cybercrime checklist, readiness quiz).

## 6. Seed Data (`server/seed.js`)
- **Users (5)**: `admin@safewo.demo` (`ADMIN`), `priya@safewo.demo`, `ananya@safewo.demo`, `sneha@safewo.demo`, `kavita@safewo.demo`.
- **EmergencyContacts**: 10 seeded across users.
- **SafeZones**: 5 seeded (Ranchi, Bengaluru, Gurugram).
- **Incidents**: 20 seeded across Ranchi (5), Delhi NCR (5), Bengaluru (5), Mumbai (5).
- **Alerts**: 1 ACTIVE (`priyaUser`), 2 RESOLVED, 1 initial `Location`, 4 `Notification`s.
- **SafeHavens**: 8 seeded across Ranchi (5) and New Delhi (3).

## 7. Security & Implementation Observations (Honest Code Review)
1. **CORS Policy (`server/server.js`)**: Express CORS middleware calls `callback(null, true)` for all origins (`origin: (origin, callback) => callback(null, true)`), permissive for local/mobile development rather than strict origin allowlisting.
2. **JWT Secret Fallback (`auth.js`, `jwt.js`, `socketHandler.js`)**: Falls back to a hardcoded string `'safewo_jwt_super_secret_key_2026_change_in_production'` if `process.env.JWT_SECRET` is unset.
3. **Socket Authentication (`socketHandler.js`)**: Unauthenticated clients are permitted as guests (`socket.user = null`), and `location:send` relays payloads to `admin-channel` and `alert:<alertId>` without verifying room ownership on the socket event itself.
4. **Password Reset Demo Token (`authController.js`)**: `forgotPassword` returns `demoResetToken` directly in the JSON HTTP response for development/demo convenience instead of emailing it out-of-band.
5. **SMS/WhatsApp/Email Dispatch (`notificationService.js`, `emailService.js`)**: `twilio` is not listed in `server/package.json` and `TWILIO_*` / `FAST2SMS_API_KEY` / `EMAIL_USER` are unconfigured in `.env`; without them, email falls back to Nodemailer Ethereal test accounts and SMS/WhatsApp rely on client-side `sms:` / `wa.me` links while marking contact dispatch status `'DISPATCHED'`.
6. **SafeJourney Socket Emit (`safeJourneyController.js`)**: Imports `getIO` from `socketHandler.js`, which does not export `getIO`, causing the `try/catch` socket broadcast inside `startJourney` and `completeJourney` to silently no-op.
7. **No User Trial / Field Deployment**: No clinical/field user study or production deployment metrics exist; all empirical numbers in the report come from executing the codebase and API/UI test suite locally.
