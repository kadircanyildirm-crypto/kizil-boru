// Tests of the in-browser terrain horizon. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { Grid, TileSet, project, terrainHorizon, unproject } from '../src/engine/terrain.js';
import { readJson } from './helpers.mjs';

const root = new URL('..', import.meta.url);
const haveTerrain = existsSync(new URL('data/terrain/manifest.json', root));

function int16(relPath) {
  const b = readFileSync(new URL(relPath, root));
  return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

function loadTerrainFromDisk() {
  const manifest = readJson('data/terrain/manifest.json');
  const grid = (g) => new Grid(int16('data/terrain/' + g.file), g.n, g.pixel_m, g.x0, g.y0);
  const tileSet = (meta) =>
    new TileSet(meta, async (name) => {
      const b = readFileSync(new URL('data/terrain/' + meta.folder + name, root));
      return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    });
  return {
    manifest,
    tiles: tileSet(manifest.tiles),
    tiles20: manifest.tiles20 ? tileSet(manifest.tiles20) : null,
    mid: grid(manifest.mid),
    far: grid(manifest.far),
    use: manifest.use,
  };
}

function compare(label, got, ref) {
  let sumSq = 0;
  let worst = 0;
  for (let k = 0; k < ref.length; k++) {
    const d = got[k] - ref[k];
    sumSq += d * d;
    worst = Math.max(worst, Math.abs(d));
  }
  const rms = Math.sqrt(sumSq / ref.length);
  console.log(`${label.padEnd(30)} rms ${rms.toFixed(3)} deg, worst ${worst.toFixed(3)} deg`);
  return { rms, worst };
}

test('projection round trip', () => {
  for (const [lat, lon] of [[-89.5, 10], [-85, -120], [-80.2, 179], [-88, 0]]) {
    const [x, y] = project(lat, lon);
    const back = unproject(x, y);
    assert.ok(Math.abs(back.lat - lat) < 1e-9);
    assert.ok(Math.abs(((back.lon - lon + 540) % 360) - 180) < 1e-9);
  }
  // Longitude 0 points up the map (+y), longitude 90 east points right (+x).
  assert.ok(project(-85, 0)[1] > 0 && Math.abs(project(-85, 0)[0]) < 1e-6);
  assert.ok(project(-85, 90)[0] > 0);
});

test('near the pole the browser uses the 20 m map and agrees with the offline 20 m horizons', { skip: !haveTerrain }, async () => {
  const terrain = loadTerrainFromDisk();
  if (!terrain.tiles20) return;
  const sites = readJson('data/sites.json').sites;
  let worstRms = 0;
  for (const id of ['shackleton-rim', 'connecting-ridge-c1', 'connecting-ridge-c2']) {
    const s = sites.find((x) => x.id === id);
    const ref = readJson('data/horizons/' + id + '.json');
    assert.ok(ref.dem.join(' ').includes('20MPP'), id + ' should have a 20 m reference');
    const got = await terrainHorizon(terrain, s.lat, s.lon, 2);
    assert.equal(got.nearPixelM, 20);
    assert.ok(Math.abs(got.groundM - ref.ground_m) < 0.5, `${id} ground ${got.groundM} vs ${ref.ground_m}`);
    const c = compare(id + ' (20 m path)', got.horizonDeg, ref.masts['2']);
    worstRms = Math.max(worstRms, c.rms);
  }
  assert.ok(worstRms < 0.06, `rms ${worstRms}`);
});

test('browser horizon agrees with the horizon from the full maps', { skip: !haveTerrain }, async () => {
  const terrain = loadTerrainFromDisk();
  terrain.tiles20 = null; // this test covers the 80 m path, used away from the pole
  const index = readJson('data/horizons/index.json');
  const sites = readJson('data/sites.json').sites.filter(
    (s) => index[s.id] && existsSync(new URL('tests/fixtures/horizons80/' + index[s.id], root)),
  );
  let sumSq = 0;
  let count = 0;
  let worst = 0;
  for (const s of sites) {
    // The browser path uses the 80 m map, so it is compared with horizons made from
    // the full 80 m map (the page itself uses 20 m horizons for some listed sites).
    const ref = readJson('tests/fixtures/horizons80/' + index[s.id]);
    const got = await terrainHorizon(terrain, s.lat, s.lon, 2);
    assert.ok(Math.abs(got.groundM - ref.ground_m) < 1.0, `${s.id} ground ${got.groundM} vs ${ref.ground_m}`);
    let siteWorst = 0;
    for (let k = 0; k < 720; k++) {
      const d = got.horizonDeg[k] - ref.horizon_deg[k];
      sumSq += d * d;
      count++;
      siteWorst = Math.max(siteWorst, Math.abs(d));
    }
    worst = Math.max(worst, siteWorst);
    console.log(`${s.id.padEnd(22)} worst difference ${siteWorst.toFixed(3)} deg`);
  }
  const rms = Math.sqrt(sumSq / count);
  console.log(`all sites: rms ${rms.toFixed(3)} deg, worst ${worst.toFixed(3)} deg`);
  assert.ok(rms < 0.05, `rms ${rms}`);
  assert.ok(worst < 0.3, `worst ${worst}`);
});
