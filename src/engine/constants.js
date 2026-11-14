// Physical constants used by the engine.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

/** Reference sphere of the Moon in km. The LOLA elevation maps use the same value. */
export const R_MOON_KM = 1737.4;
/** Radius of the Sun in km (IAU nominal, same value JPL Horizons reports). */
export const R_SUN_KM = 695700.0;
/** Equatorial radius of the Earth in km. */
export const R_EARTH_KM = 6378.137;
/** Degrees to radians. */
export const DEG = Math.PI / 180;
/** Mean length of the lunar day (one synodic month) in hours. */
export const LUNAR_DAY_H = 29.530589 * 24;
