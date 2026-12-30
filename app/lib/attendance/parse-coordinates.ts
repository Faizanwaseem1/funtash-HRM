/**
 * Pure coordinate parser for Google Maps links and pasted decimal coordinates.
 * No imports; safe to run on both browser and server.
 */

export type CoordinateSource = 'pin' | 'query' | 'map_center' | 'text';

export type ParseCoordinatesResult =
  | {
      ok: true;
      latitude: number;
      longitude: number;
      source: CoordinateSource;
    }
  | {
      ok: false;
      reason: string;
    };

const SHORT_LINK_RE = /(?:^|\/\/|www\.)(?:maps\.app\.goo\.gl|goo\.gl\/maps)(?:\/|\?|$)/i;
const PIN_RE = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/;
const QUERY_RE = /[?&](?:q|query|ll|destination)=\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*\+?\s*)(-?\d+(?:\.\d+)?)(?:&|$|\s)/i;
const MAP_CENTER_RE = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/;
const PLAIN_TEXT_RE = /^(-?\d+(?:\.\d+)?)\s*(?:,|;|\s)\s*(-?\d+(?:\.\d+)?)$/;
const DMS_RE = /(?:\d+\s*°|\d+\s*[′']\s*\d+(?:\.\d+)?\s*[″"]|\b\d{1,3}°\d{1,2}['′])/;

function round7(n: number): number {
  return Math.round(n * 1e7) / 1e7;
}

function validatePair(latRaw: string, lngRaw: string, source: CoordinateSource): ParseCoordinatesResult {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      ok: false,
      reason: 'Could not read any coordinates. Paste text like 33.6844, 73.0479 or a Google Maps link.',
    };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      ok: false,
      reason: 'Coordinates are out of range. Latitude must be between -90 and 90, and longitude between -180 and 180.',
    };
  }
  const latitude = round7(lat);
  const longitude = round7(lng);
  if (latitude === 0 && longitude === 0) {
    return {
      ok: false,
      reason: '0, 0 is not a valid office location.',
    };
  }
  return { ok: true, latitude, longitude, source };
}

export function parseCoordinates(input: string): ParseCoordinatesResult {
  const trimmed = typeof input === 'string' ? input.trim() : '';
  if (!trimmed) {
    return { ok: false, reason: 'Paste the coordinates or a Google Maps link first.' };
  }

  if (SHORT_LINK_RE.test(trimmed)) {
    return {
      ok: false,
      reason:
        'Short Google Maps links cannot be read. Right-click the exact spot on the map and copy the coordinates instead.',
    };
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }

  const pinMatch = decoded.match(PIN_RE);
  if (pinMatch) {
    return validatePair(pinMatch[1], pinMatch[2], 'pin');
  }

  const queryMatch = decoded.match(QUERY_RE);
  if (queryMatch) {
    return validatePair(queryMatch[1], queryMatch[2], 'query');
  }

  const centerMatch = decoded.match(MAP_CENTER_RE);
  if (centerMatch) {
    return validatePair(centerMatch[1], centerMatch[2], 'map_center');
  }

  const textMatch = decoded.match(PLAIN_TEXT_RE);
  if (textMatch) {
    return validatePair(textMatch[1], textMatch[2], 'text');
  }

  if (DMS_RE.test(decoded)) {
    return {
      ok: false,
      reason: 'Use decimal coordinates such as 33.6844, 73.0479 (right-click the map and click the first line to copy them).',
    };
  }

  return {
    ok: false,
    reason: 'Could not read any coordinates. Paste text like 33.6844, 73.0479 or a Google Maps link.',
  };
}
