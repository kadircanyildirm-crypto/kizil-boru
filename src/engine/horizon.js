// The horizon of a site: how high the ground reaches in every compass direction.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { DEG, R_MOON_KM } from './constants.js';

/**
 * On a perfectly smooth Moon an observer standing `heightM` above the ground sees
 * the horizon slightly below eye level. This returns that dip in degrees.
 */
export function sphereDipDeg(heightM) {
  if (heightM <= 0) return 0;
  const h = heightM / 1000;
  return Math.acos(R_MOON_KM / (R_MOON_KM + h)) / DEG;
}

export class Horizon {
  /**
   * @param {ArrayLike<number>} elevDeg  horizon elevation in degrees for equally spaced
   *        azimuths starting at north and going clockwise (0, step, 2*step, ...)
   * @param {object} [meta]  where the profile came from
   */
  constructor(elevDeg, meta = {}) {
    this.elev = Float64Array.from(elevDeg);
    this.n = this.elev.length;
    this.stepDeg = 360 / this.n;
    this.meta = meta;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of this.elev) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    this.min = lo;
    this.max = hi;
  }

  /** Horizon elevation (degrees) in the direction `azDeg`. */
  at(azDeg) {
    let a = azDeg % 360;
    if (a < 0) a += 360;
    const s = a / this.stepDeg;
    const i = Math.floor(s) % this.n;
    const f = s - Math.floor(s);
    const j = (i + 1) % this.n;
    return this.elev[i] * (1 - f) + this.elev[j] * f;
  }

  /** The same horizon raised (positive) or lowered (negative) by deltaDeg everywhere.
   *  Used to ask "what if the terrain map is a little wrong?". */
  shifted(deltaDeg) {
    return new Horizon(Array.from(this.elev, (v) => v + deltaDeg), { ...this.meta, shiftedDeg: deltaDeg });
  }

  /** Horizon of a smooth sphere for an observer `heightM` above the ground. */
  static smooth(heightM = 0) {
    const dip = -sphereDipDeg(heightM);
    return new Horizon([dip, dip, dip, dip], { kind: 'smooth sphere', heightM });
  }
}

/**
 * How much of a disc (Sun or Earth) is above the horizon, from 0 to 1.
 * The disc is cut into vertical strips and each strip is compared with the horizon
 * in its own direction, so a mountain edge crossing the disc is handled.
 * @param {number} az      azimuth of the disc centre, degrees
 * @param {number} el      elevation of the disc centre, degrees
 * @param {number} radius  apparent radius of the disc, degrees
 * @param {Horizon} horizon
 * @param {number} [strips]
 */
export function discFraction(az, el, radius, horizon, strips = 15) {
  if (el - radius >= horizon.max) return 1;
  if (el + radius <= horizon.min) return 0;
  const cosEl = Math.max(0.05, Math.cos(el * DEG));
  let seen = 0;
  let total = 0;
  for (let i = 0; i < strips; i++) {
    const x = (-1 + (2 * i + 1) / strips) * radius;
    const c = Math.sqrt(radius * radius - x * x);
    const h = horizon.at(az + x / cosEl);
    const vis = Math.min(2 * c, Math.max(0, el + c - h));
    seen += vis;
    total += 2 * c;
  }
  return seen / total;
}
