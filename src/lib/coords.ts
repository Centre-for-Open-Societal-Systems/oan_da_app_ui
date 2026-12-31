/** A latitude in degrees: a finite number from -90 to 90. */
export const isLatitude = (n: number) => Number.isFinite(n) && n >= -90 && n <= 90;

/** A longitude in degrees: a finite number from -180 to 180. */
export const isLongitude = (n: number) => Number.isFinite(n) && n >= -180 && n <= 180;

/** Both coordinates in range. */
export const isLatLng = (lat: number, lng: number) => isLatitude(lat) && isLongitude(lng);
