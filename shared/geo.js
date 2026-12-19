// Small geography helpers shared by the map games.

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance in km between two {lat, lon} points (haversine). */
export function haversineKm(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "12 km", "1,234 km" */
export function formatKm(km) {
  return `${Math.round(km).toLocaleString('en-US')} km`;
}
