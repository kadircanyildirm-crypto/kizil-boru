// Terrain horizon of any point near the lunar south pole, computed in the browser.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Same method as pipeline/terrain.py: walk outwards along 720 compass directions,
// read the ground height, and keep the highest angle it reaches above the
// observer's horizontal plane on the curved Moon.
//
// The ground comes from NASA LOLA elevation models in three levels of detail
// (see pipeline/make_browser_terrain.py): 80 m tiles close to the point, a 480 m
// grid further out, a 960 m grid for the most distant ridges.

const R_M = 1737400;
const RAD = Math.PI / 180;

/** Latitude and longitude in degrees to south polar stereographic x, y in metres. */
export function project(latDeg, lonDeg) {
  const rho = 2 * R_M * Math.tan(((90 + latDeg) / 2) * RAD);
  return [rho * Math.sin(lonDeg * RAD), rho * Math.cos(lonDeg * RAD)];
}

/** South polar stereographic x, y in metres to latitude and longitude in degrees. */
export function unproject(x, y) {
  const rho = Math.hypot(x, y);
  return { lat: -90 + (2 * Math.atan(rho / (2 * R_M))) / RAD, lon: Math.atan2(x, y) / RAD };
}

/** A square grid of heights (int16 metres, -32768 for no data). */
export class Grid {
  constructor(data, n, pixelM, x0, y0) {
    this.data = data;
    this.n = n;
    this.pixelM = pixelM;
    this.x0 = x0;
    this.y0 = y0;
  }

  /** Bilinear height at map coordinates, NaN outside the grid. */
  sample(x, y) {
    const col = (x - this.x0) / this.pixelM - 0.5;
    const row = (this.y0 - y) / this.pixelM - 0.5;
    const c0 = Math.floor(col);
    const r0 = Math.floor(row);
    if (c0 < 0 || r0 < 0 || c0 >= this.n - 1 || r0 >= this.n - 1) return NaN;
    const fc = col - c0;
    const fr = row - r0;
    const d = this.data;
    const i = r0 * this.n + c0;
    const a = d[i];
    const b = d[i + 1];
    const c = d[i + this.n];
    const e = d[i + this.n + 1];
    if (a === -32768 || b === -32768 || c === -32768 || e === -32768) return NaN;
    return a * (1 - fr) * (1 - fc) + b * (1 - fr) * fc + c * fr * (1 - fc) + e * fr * fc;
  }
}

/** The full-detail map, held as tiles that are loaded only where needed. */
export class TileSet {
  /**
   * @param {object} meta    manifest.tiles
   * @param {(name: string) => Promise<Uint16Array>} load  fetches one tile file
   */
  constructor(meta, load, maxTiles = 96) {
    this.meta = meta;
    this.load = load;
    /** tiles in the order they were last used, oldest first */
    this.tiles = new Map();
    this.maxTiles = maxTiles;
  }

  /** True when the point lies inside the mapped area with `marginM` to spare. */
  covers(x, y, marginM = 0) {
    const m = this.meta;
    const half = (m.map_px * m.pixel_m) / 2;
    return Math.abs(x) < half - marginM && Math.abs(y) < half - marginM;
  }

  /** Load every tile that touches the square of half-size radiusM around a point. */
  async ensureAround(x, y, radiusM) {
    const m = this.meta;
    const t = m.tile_px * m.pixel_m;
    const cA = Math.max(0, Math.floor((x - radiusM - m.x0) / t));
    const cB = Math.min(m.count - 1, Math.floor((x + radiusM - m.x0) / t));
    const rA = Math.max(0, Math.floor((m.y0 - (y + radiusM)) / t));
    const rB = Math.min(m.count - 1, Math.floor((m.y0 - (y - radiusM)) / t));
    const jobs = [];
    const needed = new Set();
    for (let r = rA; r <= rB; r++) {
      for (let c = cA; c <= cB; c++) {
        const key = r * m.count + c;
        needed.add(key);
        if (this.tiles.has(key)) {
          // Mark as recently used.
          const v = this.tiles.get(key);
          this.tiles.delete(key);
          this.tiles.set(key, v);
          continue;
        }
        const name = `${String(r).padStart(2, '0')}_${String(c).padStart(2, '0')}.bin`;
        jobs.push(this.load(name).then((data) => this.tiles.set(key, data)));
      }
    }
    await Promise.all(jobs);
    // Keep memory bounded: drop the tiles used longest ago, never the ones needed now.
    if (this.tiles.size > this.maxTiles) {
      for (const k of [...this.tiles.keys()]) {
        if (this.tiles.size <= this.maxTiles) break;
        if (!needed.has(k)) this.tiles.delete(k);
      }
    }
  }

  /** Height of one pixel in metres, NaN when unknown. */
  pixel(row, col) {
    const m = this.meta;
    if (row < 0 || col < 0 || row >= m.map_px || col >= m.map_px) return NaN;
    const tile = this.tiles.get(Math.floor(row / m.tile_px) * m.count + Math.floor(col / m.tile_px));
    if (!tile) return NaN;
    const v = tile[(row % m.tile_px) * m.tile_px + (col % m.tile_px)];
    return v === m.nodata ? NaN : v * m.scale + m.offset;
  }

  /** Bilinear height at map coordinates, NaN where no tile is loaded. */
  sample(x, y) {
    const m = this.meta;
    const col = (x - m.x0) / m.pixel_m - 0.5;
    const row = (m.y0 - y) / m.pixel_m - 0.5;
    const c0 = Math.floor(col);
    const r0 = Math.floor(row);
    const a = this.pixel(r0, c0);
    const b = this.pixel(r0, c0 + 1);
    const c = this.pixel(r0 + 1, c0);
    const e = this.pixel(r0 + 1, c0 + 1);
    const fc = col - c0;
    const fr = row - r0;
    // Any unknown corner makes the sum NaN, which is what we want.
    return a * (1 - fr) * (1 - fc) + b * (1 - fr) * fc + c * fr * (1 - fc) + e * fr * fc;
  }
}

/**
 * Horizon of a point.
 * @param {{tiles: TileSet, tiles20: TileSet|null, mid: Grid, far: Grid, use: object}} terrain
 * @param {number} latDeg
 * @param {number} lonDeg
 * @param {number} mastM   height of the observer above the ground
 * @param {number} nAz     number of compass directions
 * @returns {Promise<{groundM:number, horizonDeg:Float64Array, distKm:Float32Array, nearPixelM:number}>}
 */
export async function terrainHorizon(terrain, latDeg, lonDeg, mastM = 2, nAz = 720) {
  const { tiles, tiles20, mid, far, use } = terrain;
  const [sx, sy] = project(latDeg, lonDeg);
  const nearM = use.near_km * 1000;
  const near20M = (use.near20_km || 0) * 1000;
  // Close to the pole the 20 m map is available for the ground right around the point.
  const fine = !!(tiles20 && near20M > 0 && tiles20.covers(sx, sy, near20M + 500));
  const loads = [tiles.ensureAround(sx, sy, nearM + 1000)];
  if (fine) loads.push(tiles20.ensureAround(sx, sy, near20M + 500));
  await Promise.all(loads);
  const ground = fine ? tiles20.sample(sx, sy) : tiles.sample(sx, sy);
  if (Number.isNaN(ground)) throw new RangeError('this point is outside the terrain maps');
  const r0 = R_M + ground + mastM;

  // Where along each direction the ground is read, and which map level is used there:
  // 0 the 20 m tiles, 1 the 80 m tiles, 2 the 480 m grid, 3 the 960 m grid.
  const dist = [];
  const level = [];
  let start = use.steps_m.near[0];
  if (fine) {
    for (let s = use.steps_m.near20[0]; s < near20M; s += use.steps_m.near20[1]) {
      dist.push(s);
      level.push(0);
    }
    start = near20M;
  }
  for (let s = start; s < nearM; s += use.steps_m.near[1]) {
    dist.push(s);
    level.push(1);
  }
  for (let s = nearM; s < use.mid_km * 1000; s += use.steps_m.mid) {
    dist.push(s);
    level.push(2);
  }
  for (let s = use.mid_km * 1000; s < use.far_km * 1000; s += use.steps_m.far) {
    dist.push(s);
    level.push(3);
  }
  const m = dist.length;
  const cosT = new Float64Array(m);
  const sinT = new Float64Array(m);
  for (let j = 0; j < m; j++) {
    cosT[j] = Math.cos(dist[j] / R_M);
    sinT[j] = Math.sin(dist[j] / R_M);
  }

  const lat = latDeg * RAD;
  const lon = lonDeg * RAD;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const horizonDeg = new Float64Array(nAz);
  const distKm = new Float32Array(nAz);
  for (let k = 0; k < nAz; k++) {
    const az = (k * 2 * Math.PI) / nAz;
    const cosAz = Math.cos(az);
    const sinAz = Math.sin(az);
    let best = -Infinity;
    let bestS = 0;
    for (let j = 0; j < m; j++) {
      const sinLat2 = sinLat * cosT[j] + cosLat * sinT[j] * cosAz;
      const lat2 = Math.asin(sinLat2 > 1 ? 1 : sinLat2 < -1 ? -1 : sinLat2);
      const lon2 = lon + Math.atan2(sinAz * sinT[j] * cosLat, cosT[j] - sinLat * sinLat2);
      const rho = 2 * R_M * Math.tan((Math.PI / 2 + lat2) / 2);
      const x = rho * Math.sin(lon2);
      const y = rho * Math.cos(lon2);
      let h = NaN;
      if (level[j] === 0) h = tiles20.sample(x, y);
      if (Number.isNaN(h) && level[j] <= 1) h = tiles.sample(x, y);
      if (Number.isNaN(h) && level[j] <= 2) h = mid.sample(x, y);
      if (Number.isNaN(h)) h = far.sample(x, y);
      if (Number.isNaN(h)) continue;
      const r1 = R_M + h;
      const el = Math.atan2(r1 * cosT[j] - r0, r1 * sinT[j]);
      if (el > best) {
        best = el;
        bestS = dist[j];
      }
    }
    horizonDeg[k] = best / RAD;
    distKm[k] = bestS / 1000;
  }
  return { groundM: ground, horizonDeg, distKm, nearPixelM: fine ? tiles20.meta.pixel_m : tiles.meta.pixel_m };
}

/**
 * Load the coarse grids in a browser and prepare the tile loader.
 * @param {string} baseUrl  folder that holds manifest.json, mid.bin, far.bin and tiles/
 */
export async function loadTerrain(baseUrl = 'data/terrain/') {
  const manifest = await (await fetch(baseUrl + 'manifest.json')).json();
  const grid = async (g) => new Grid(new Int16Array(await (await fetch(baseUrl + g.file)).arrayBuffer()), g.n, g.pixel_m, g.x0, g.y0);
  const [mid, far] = await Promise.all([grid(manifest.mid), grid(manifest.far)]);
  const tileSet = (meta) =>
    new TileSet(meta, async (name) => {
      const res = await fetch(baseUrl + meta.folder + name);
      if (!res.ok) throw new Error('terrain tile missing: ' + name);
      return new Uint16Array(await res.arrayBuffer());
    });
  const tiles = tileSet(manifest.tiles);
  const tiles20 = manifest.tiles20 ? tileSet(manifest.tiles20) : null;
  return { manifest, tiles, tiles20, mid, far, use: manifest.use };
}
