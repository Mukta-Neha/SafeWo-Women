import React, { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  List,
  Map as MapIcon,
  Plus,
} from 'lucide-react';
import { IncidentMap } from '../components/maps/IncidentMap';
import { IncidentCard } from '../components/cards/IncidentCard';
import { IncidentFilters } from '../components/filters/IncidentFilters';
import { ReportIncidentModal } from '../components/modals/ReportIncidentModal';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { Pagination } from '../components/common/Pagination';
import { LocationFocusBar } from '../components/common/LocationFocusBar';
import {
  fetchIncidents,
  setFilter,
  resetFilters,
  setPage,
  createIncident,
  toggleIncidentHelpful,
} from '../redux/slices/incidentSlice';
import { useGeolocation } from '../hooks/useGeolocation';
import api from '../services/api';

const INCIDENT_RADIUS_OPTIONS = [
  { value: '', label: 'All Locations' },
  { value: '5', label: 'Within 5 km' },
  { value: '10', label: 'Within 10 km' },
  { value: '25', label: 'Within 25 km' },
  { value: '50', label: 'Within 50 km' },
  { value: '100', label: 'Within 100 km' },
];

export const Incidents = () => {
  const dispatch = useDispatch();

  const { incidents, filters, total, totalPages, currentPage, loading } = useSelector(
    (state) => state.incident
  );
  const { user, isAuthenticated } = useSelector((state) => state.auth);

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
  const [mapCenter, setMapCenter] = useState([coords.latitude, coords.longitude]);
  const [mapZoom, setMapZoom] = useState(12);
  const [detectedArea, setDetectedArea] = useState('');

  const [viewMode, setViewMode] = useState('split'); // 'split', 'map', 'list'
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState(null);

  // Sync with live GPS / manual location when in gps mode
  useEffect(() => {
    if (selectedCityId === 'gps' && coords?.latitude && coords?.longitude) {
      setActiveLocation({
        latitude: coords.latitude,
        longitude: coords.longitude,
        name: coords.label || (gpsSource === 'manual' ? 'Selected Area' : 'Live GPS'),
      });
      setMapCenter([coords.latitude, coords.longitude]);
    }
  }, [coords?.latitude, coords?.longitude, coords?.label, gpsSource, selectedCityId]);

  // Reverse geocode activeLocation for human-readable area display
  useEffect(() => {
    let cancelled = false;
    const fetchArea = async () => {
      try {
        const res = await api.get('/safe-havens/reverse-geocode', {
          params: { lat: activeLocation.latitude, lon: activeLocation.longitude },
        });
        if (!cancelled && res.data?.data?.shortName) {
          setDetectedArea(res.data.data.shortName);
        }
      } catch {
        if (!cancelled) setDetectedArea('');
      }
    };
    fetchArea();
    return () => {
      cancelled = true;
    };
  }, [activeLocation.latitude, activeLocation.longitude]);

  // Fetch incidents whenever filters, page, or activeLocation change
  useEffect(() => {
    dispatch(
      fetchIncidents({
        userLat: activeLocation.latitude,
        userLon: activeLocation.longitude,
      })
    );
  }, [dispatch, filters, currentPage, activeLocation.latitude, activeLocation.longitude]);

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
      setMapCenter([target.latitude, target.longitude]);
      setMapZoom(12);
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
    setMapCenter([lat, lon]);
    setMapZoom(12);
    setSelectedIncident(null);
    dispatch(setPage(1));
  };

  const handleFilterChange = (newFilters) => {
    dispatch(setFilter(newFilters));
    dispatch(setPage(1));
    if (newFilters.radiusKm !== undefined) {
      const r = parseFloat(newFilters.radiusKm);
      if (r && r <= 10) setMapZoom(13);
      else if (r && r <= 25) setMapZoom(11);
      else if (r && r <= 100) setMapZoom(9);
      else setMapZoom(12);
      setMapCenter([activeLocation.latitude, activeLocation.longitude]);
    }
  };

  const handleResetFilters = () => {
    dispatch(resetFilters());
    dispatch(setPage(1));
    setMapCenter([activeLocation.latitude, activeLocation.longitude]);
    setMapZoom(12);
  };

  const handlePageChange = (newPage) => {
    dispatch(setPage(newPage));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateIncident = async (formData) => {
    const resultAction = await dispatch(createIncident(formData));
    if (createIncident.fulfilled.match(resultAction)) {
      setIsReportModalOpen(false);
      dispatch(
        fetchIncidents({
          userLat: activeLocation.latitude,
          userLon: activeLocation.longitude,
        })
      );
    }
  };

  const handleSelectIncident = (inc) => {
    setSelectedIncident(inc);
    if (Number.isFinite(inc.latitude) && Number.isFinite(inc.longitude)) {
      setMapCenter([inc.latitude, inc.longitude]);
      setMapZoom(15);
    }
  };

  const emptyDescription = filters.radiusKm
    ? `No safety incidents have been reported within ${filters.radiusKm} km of ${detectedArea || activeLocation.name}. Try expanding the radius or viewing all locations.`
    : 'No safety incidents match your selected filters. Try broadening your criteria.';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header & Report Action */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              Safety Incidents Explorer
            </h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
              {total} {filters.radiusKm ? `Within ${filters.radiusKm} km` : 'Reported'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Real-time community-driven safety alerts sorted and filtered by proximity to your location.
          </p>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          {/* View Toggles */}
          <div className="flex items-center p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                viewMode === 'split'
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Split View"
            >
              <span className="hidden md:inline">Split</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                viewMode === 'map'
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Map Only"
            >
              <MapIcon className="w-4 h-4" />
              <span className="hidden md:inline">Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="List Only"
            >
              <List className="w-4 h-4" />
              <span className="hidden md:inline">List</span>
            </button>
          </div>

          {/* Report Button */}
          <button
            type="button"
            onClick={() => setIsReportModalOpen(true)}
            className="flex-1 sm:flex-initial px-5 py-2.5 rounded-2xl font-bold text-xs sm:text-sm bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/20 flex items-center justify-center gap-2 transition-transform active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Report Incident</span>
          </button>
        </div>
      </div>

      {/* Location Selector & Area Search */}
      <LocationFocusBar
        activeLocation={activeLocation}
        selectedCityId={selectedCityId}
        detectedArea={detectedArea}
        isFallback={isFallback}
        gpsLoading={gpsLoading}
        gpsError={gpsError}
        onSelectLiveGPS={handleSelectLiveGPS}
        onSelectPresetOrSearch={handleSelectPresetOrSearch}
        radiusKm={filters.radiusKm || ''}
        radiusOptions={INCIDENT_RADIUS_OPTIONS}
        onRadiusChange={(val) => handleFilterChange({ radiusKm: val })}
      />

      {/* Filters Bar */}
      <IncidentFilters
        filters={filters}
        onFilterChange={handleFilterChange}
        onReset={handleResetFilters}
        hasLocation={!!(activeLocation.latitude && activeLocation.longitude)}
      />

      {/* Dynamic Content Views */}
      {viewMode === 'map' && (
        <div className="space-y-4">
          <IncidentMap
            incidents={incidents}
            userLocation={activeLocation}
            center={mapCenter}
            zoom={mapZoom}
            radiusKm={filters.radiusKm}
            selectedIncidentId={selectedIncident?._id}
            height="650px"
            onMarkerClick={handleSelectIncident}
          />
        </div>
      )}

      {viewMode === 'list' && (
        <div className="space-y-6">
          {loading ? (
            <LoadingSpinner text="Fetching incidents..." />
          ) : incidents.length === 0 ? (
            <EmptyState
              title="No incidents found"
              description={emptyDescription}
              actionText={filters.radiusKm ? 'Show All Locations' : 'Report Incident'}
              onAction={() =>
                filters.radiusKm ? handleFilterChange({ radiusKm: '' }) : setIsReportModalOpen(true)
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {incidents.map((incident) => (
                <IncidentCard
                  key={incident._id}
                  incident={incident}
                  onToggleHelpful={(id) => dispatch(toggleIncidentHelpful(id))}
                  currentUserId={user?._id}
                  isSelected={selectedIncident?._id === incident._id}
                  onSelect={handleSelectIncident}
                />
              ))}
            </div>
          )}

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
          />
        </div>
      )}

      {viewMode === 'split' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Map Column (Sticky on desktop) */}
          <div className="lg:col-span-6 lg:sticky lg:top-24">
            <IncidentMap
              incidents={incidents}
              userLocation={activeLocation}
              center={mapCenter}
              zoom={mapZoom}
              radiusKm={filters.radiusKm}
              selectedIncidentId={selectedIncident?._id}
              height="580px"
              onMarkerClick={handleSelectIncident}
            />
          </div>

          {/* Cards Column */}
          <div className="lg:col-span-6 space-y-4">
            {loading ? (
              <LoadingSpinner text="Loading incidents..." />
            ) : incidents.length === 0 ? (
              <EmptyState
                title="No incidents in this area"
                description={emptyDescription}
                actionText={filters.radiusKm ? 'Show All Locations' : 'Report Incident'}
                onAction={() =>
                  filters.radiusKm ? handleFilterChange({ radiusKm: '' }) : setIsReportModalOpen(true)
                }
              />
            ) : (
              incidents.map((incident) => (
                <IncidentCard
                  key={incident._id}
                  incident={incident}
                  onToggleHelpful={(id) => dispatch(toggleIncidentHelpful(id))}
                  currentUserId={user?._id}
                  isSelected={selectedIncident?._id === incident._id}
                  onSelect={handleSelectIncident}
                />
              ))
            )}

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={handlePageChange}
            />
          </div>
        </div>
      )}

      {/* Report Incident Modal */}
      <ReportIncidentModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        onSubmit={handleCreateIncident}
        currentLocation={activeLocation}
      />
    </div>
  );
};
