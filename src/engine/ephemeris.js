// Sun and Earth positions as seen from the Moon, read from precomputed tables.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// The tables come from JPL DE440 through NAIF SPICE (see pipeline/make_ephemeris.py).
// Each row holds the position of the Sun and of the Earth relative to the centre of
// the Moon, in the Moon-fixed MOON_ME frame, in km, every `step_s` seconds of UTC.
// Between rows we interpolate with a cubic through the four nearest rows.

export class Ephemeris {
  /**
   * @param {object} manifest  parsed data/eph/manifest.json
   * @param {Float32Array[]} tables  one array per manifest chunk, 6 numbers per row
   */
  constructor(manifest, tables) {
    this.manifest = manifest;
    this.step = manifest.step_s;
    this.chunks = manifest.chunks.map((c, i) => ({
      t0: c.t0_unix,
      n: c.n,
      data: tables[i],
      // The cubic needs one row before and two rows after the interval.
      tMin: c.t0_unix + this.step,
      tMax: c.t0_unix + (c.n - 2) * this.step,
    }));
  }

  /** Time spans (unix seconds) the tables cover, as [[start, end], ...]. */
  ranges() {
    return this.chunks.map((c) => [c.tMin, c.tMax]);
  }

  covers(tSec) {
    return this.chunks.some((c) => tSec >= c.tMin && tSec <= c.tMax);
  }

  /**
   * Positions at a moment in time.
   * @param {number} tSec  unix time in seconds (UTC)
   * @param {Float64Array} [out]  optional array of 6 to fill
   * @returns {Float64Array} [sunX, sunY, sunZ, earthX, earthY, earthZ] in km, Moon-fixed
   */
  vectors(tSec, out = new Float64Array(6)) {
    let c = null;
    for (const ch of this.chunks) {
      if (tSec >= ch.tMin && tSec <= ch.tMax) {
        c = ch;
        break;
      }
    }
    if (!c) throw new RangeError('time is outside the ephemeris tables');
    const s = (tSec - c.t0) / this.step;
    let k = Math.floor(s);
    if (k < 1) k = 1;
    if (k > c.n - 3) k = c.n - 3;
    const u = s - k;
    // Weights of the cubic through rows k-1, k, k+1, k+2.
    const w0 = (-u * (u - 1) * (u - 2)) / 6;
    const w1 = ((u + 1) * (u - 1) * (u - 2)) / 2;
    const w2 = (-(u + 1) * u * (u - 2)) / 2;
    const w3 = ((u + 1) * u * (u - 1)) / 6;
    const d = c.data;
    const b = (k - 1) * 6;
    for (let j = 0; j < 6; j++) {
      out[j] = w0 * d[b + j] + w1 * d[b + 6 + j] + w2 * d[b + 12 + j] + w3 * d[b + 18 + j];
    }
    return out;
  }
}

/**
 * Load the tables in a browser.
 * @param {string} baseUrl  folder that holds manifest.json and the .bin files
 */
export async function loadEphemeris(baseUrl = 'data/eph/') {
  const manifest = await (await fetch(baseUrl + 'manifest.json')).json();
  const tables = await Promise.all(
    manifest.chunks.map(async (c) => new Float32Array(await (await fetch(baseUrl + c.file)).arrayBuffer())),
  );
  return new Ephemeris(manifest, tables);
}
