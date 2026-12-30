/**
 * Shared office geolocation constants, payload validation, and Haversine distance calculation
 * for Starter plan manual check-in / check-out.
 *
 * SECURITY NOTE: Browser GPS coordinates come from the client and can be spoofed with
 * developer tools or mock-location apps. This geolocation check is a practical deterrent
 * suited to the Starter plan, not a cryptographic guarantee of physical presence.
 */

export const OFFICE_RADIUS_METERS = 150;
export const MAX_CHECKIN_ACCURACY_METERS = 100;
export const MAX_SETUP_ACCURACY_METERS = 50;

export const GEO_MESSAGES = {
  denied: 'Location permission is required. Allow location for this site in your browser settings and try again.',
  unavailable: 'Could not read your location. Try again near a window or use your phone.',
  accuracyTooLow: 'Your location is not accurate enough. Move closer to a window or use your phone.',
  setupAccuracyTooLow: `Location accuracy must be within ${MAX_SETUP_ACCURACY_METERS} m. Retry near a window, outdoors, or use a phone.`,
  officeNotSet: 'Your administrator has not set the office location yet.',
  outsideRadius: (distanceMeters: number) => {
    const awayLabel =
      distanceMeters >= 1000
        ? `${distanceMeters} m (${(distanceMeters / 1000).toFixed(2)} km)`
        : `${distanceMeters} m`;
    return `You are ${awayLabel} away from your office check-in location. Check-in/check-out is only allowed within ${OFFICE_RADIUS_METERS} m.`;
  },
} as const;

export type GeoPoint = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

export function parseAndValidateGeo(raw: {
  latitude?: unknown;
  longitude?: unknown;
  accuracy?: unknown;
}): { ok: true; value: GeoPoint } | { ok: false; error: string } {
  const lat = typeof raw.latitude === 'number' ? raw.latitude : Number(raw.latitude);
  const lng = typeof raw.longitude === 'number' ? raw.longitude : Number(raw.longitude);
  const acc = typeof raw.accuracy === 'number' ? raw.accuracy : Number(raw.accuracy);

  if (
    raw.latitude === null || raw.latitude === undefined || raw.latitude === '' ||
    raw.longitude === null || raw.longitude === undefined || raw.longitude === '' ||
    raw.accuracy === null || raw.accuracy === undefined || raw.accuracy === '' ||
    !Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(acc)
  ) {
    return { ok: false, error: 'Valid latitude, longitude, and accuracy are required.' };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, error: 'Latitude must be between -90 and 90.' };
  }
  if (lng < -180 || lng > 180) {
    return { ok: false, error: 'Longitude must be between -180 and 180.' };
  }
  if (acc < 0) {
    return { ok: false, error: 'Accuracy must be 0 or greater.' };
  }
  return { ok: true, value: { latitude: lat, longitude: lng, accuracy: acc } };
}

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (deg: number) => (deg * Math.PI) / 180;

/**
 * Exact (unrounded) Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function evaluatePunchLocation(
  punch: GeoPoint,
  office: { latitude: number; longitude: number },
):
  | { ok: true; distanceExact: number; distanceRounded: number; locationStatus: 'verified' }
  | { ok: false; status: number; error: string; distanceExact: number; distanceRounded: number; locationStatus: 'low_accuracy' | 'outside_radius' } {
  const distanceExact = haversineMeters(punch.latitude, punch.longitude, office.latitude, office.longitude);
  const distanceRounded = Math.round(distanceExact);

  if (punch.accuracy > MAX_CHECKIN_ACCURACY_METERS) {
    return {
      ok: false,
      status: 400,
      error: GEO_MESSAGES.accuracyTooLow,
      distanceExact,
      distanceRounded,
      locationStatus: 'low_accuracy',
    };
  }

  // Compare exact (unrounded) distance against OFFICE_RADIUS_METERS.
  if (distanceExact > OFFICE_RADIUS_METERS) {
    return {
      ok: false,
      status: 403,
      error: GEO_MESSAGES.outsideRadius(distanceRounded),
      distanceExact,
      distanceRounded,
      locationStatus: 'outside_radius',
    };
  }

  return {
    ok: true,
    distanceExact,
    distanceRounded,
    locationStatus: 'verified',
  };
}
