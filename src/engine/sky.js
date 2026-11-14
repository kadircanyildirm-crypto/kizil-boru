// Where are the Sun and the Earth in the sky of a point on the Moon?
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// The Moon has no atmosphere, so there is no refraction: the direction we compute
// is the direction a camera would see.

import { DEG, R_EARTH_KM, R_MOON_KM, R_SUN_KM } from './constants.js';

/**
 * Describe an observing point on the Moon.
 * @param {number} latDeg     latitude, north positive
 * @param {number} lonDeg     longitude, east positive
 * @param {number} groundM    height of the ground above the 1737.4 km sphere, metres
 * @param {number} heightM    height of the observer (solar panel, antenna) above the ground, metres
 */
export function makeSite(latDeg, lonDeg, groundM = 0, heightM = 0) {
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  const east = [-Math.sin(lo), Math.cos(lo), 0];
  const north = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
  const r = R_MOON_KM + (groundM + heightM) / 1000;
  return { lat: latDeg, lon: lonDeg, groundM, heightM, r, up, east, north, pos: [r * up[0], r * up[1], r * up[2]] };
}

function look(site, x, y, z, bodyRadiusKm) {
  const dx = x - site.pos[0];
  const dy = y - site.pos[1];
  const dz = z - site.pos[2];
  const dist = Math.hypot(dx, dy, dz);
  const sinEl = (dx * site.up[0] + dy * site.up[1] + dz * site.up[2]) / dist;
  const e = dx * site.east[0] + dy * site.east[1] + dz * site.east[2];
  const n = dx * site.north[0] + dy * site.north[1] + dz * site.north[2];
  let az = Math.atan2(e, n) / DEG;
  if (az < 0) az += 360;
  return {
    /** degrees clockwise from north */
    az,
    /** degrees above the horizontal plane of the site */
    el: Math.asin(Math.max(-1, Math.min(1, sinEl))) / DEG,
    /** km */
    dist,
    /** apparent radius of the disc in degrees */
    radius: Math.asin(bodyRadiusKm / dist) / DEG,
    /** unit vector towards the body, Moon-fixed frame */
    u: [dx / dist, dy / dist, dz / dist],
  };
}

const scratch = new Float64Array(6);

/**
 * Direction of the Sun and the Earth from a site at a moment in time.
 * @param {import('./ephemeris.js').Ephemeris} eph
 * @param {ReturnType<typeof makeSite>} site
 * @param {number} tSec  unix seconds (UTC)
 */
export function skyAt(eph, site, tSec) {
  const v = eph.vectors(tSec, scratch);
  const sun = look(site, v[0], v[1], v[2], R_SUN_KM);
  const earth = look(site, v[3], v[4], v[5], R_EARTH_KM);
  const a = sun.u;
  const b = earth.u;
  const cx = a[1] * b[2] - a[2] * b[1];
  const cy = a[2] * b[0] - a[0] * b[2];
  const cz = a[0] * b[1] - a[1] * b[0];
  /** angle between the centres of the Sun and the Earth, degrees */
  const sepDeg = Math.atan2(Math.hypot(cx, cy, cz), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / DEG;
  return { sun, earth, sepDeg };
}

/**
 * The points on the Moon that have the Sun and the Earth straight overhead.
 * @returns {{sun: {lat: number, lon: number}, earth: {lat: number, lon: number}}}
 */
export function subPoints(eph, tSec) {
  const v = eph.vectors(tSec, scratch);
  const f = (x, y, z) => ({ lat: Math.asin(z / Math.hypot(x, y, z)) / DEG, lon: Math.atan2(y, x) / DEG });
  return { sun: f(v[0], v[1], v[2]), earth: f(v[3], v[4], v[5]) };
}
