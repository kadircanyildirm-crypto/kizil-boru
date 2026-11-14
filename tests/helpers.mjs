// Shared helpers for the tests: load the ephemeris tables from disk in Node.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import { readFileSync } from 'node:fs';
import { Ephemeris } from '../src/engine/ephemeris.js';

const root = new URL('..', import.meta.url);

export function readJson(relPath) {
  return JSON.parse(readFileSync(new URL(relPath, root), 'utf8'));
}

export function loadEphemerisFromDisk() {
  const manifest = readJson('data/eph/manifest.json');
  const tables = manifest.chunks.map((c) => {
    const b = readFileSync(new URL('data/eph/' + c.file, root));
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  });
  return new Ephemeris(manifest, tables);
}
