// How much of the area near the south pole is forgiving? Numbers for the project's
// headline, computed from the forgiveness map (data/forgiveness/*.bin).
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//   node validation/headline_stats.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root));

function minFilter(src, n, k) {
  if (k === 0) return src;
  const out = new Uint8Array(src.length);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let m = 255;
      for (let dr = -k; dr <= k; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= n) continue;
        for (let dc = -k; dc <= k; dc++) {
          const cc = c + dc;
          if (cc < 0 || cc >= n) continue;
          m = Math.min(m, src[rr * n + cc]);
        }
      }
      out[r * n + c] = m;
    }
  }
  return out;
}

const result = {};
for (const region of ['pole', 'mons-mouton']) {
  const meta = JSON.parse(read(`data/forgiveness/${region}.json`));
  const data = new Uint8Array(read(`data/forgiveness/${region}.bin`));
  const n = meta.grid.n;
  const cellKm2 = (meta.grid.step_m / 1000) ** 2;
  const totalKm2 = n * n * cellKm2;
  result[region] = { name: meta.name, areaKm2: totalKm2, layers: [] };
  console.log(`\n${meta.name}: ${totalKm2.toFixed(0)} km²`);
  meta.layers.forEach((L, i) => {
    if (L.limit_kind === 'median_longest_dark') return;
    if (L.mission_days === 6 && L.limit_h === 150) return; // always met
    const raw = data.subarray(i * n * n, (i + 1) * n * n);
    const row = { mission_days: L.mission_days, limit: `${L.limit_kind} ${L.limit_h} h` };
    for (const [k, label] of [[0, 'exact'], [1, 'within250m']]) {
      const v = minFilter(raw, n, k);
      const area = (pct) => {
        let c = 0;
        for (const x of v) if (x !== 255 && x >= pct) c++;
        return c * cellKm2;
      };
      row[label] = { ge50: area(50), ge90: area(90), eq100: area(100) };
    }
    result[region].layers.push(row);
    const f = (x) => x.toFixed(2).padStart(7);
    console.log(
      `${String(L.mission_days).padStart(2)} d ${row.limit.padEnd(12)} exact spot: >=50% ${f(row.exact.ge50)} km², >=90% ${f(row.exact.ge90)}, 100% ${f(row.exact.eq100)}` +
        ` | landing within 250 m: >=90% ${f(row.within250m.ge90)}, 100% ${f(row.within250m.eq100)}`,
    );
  });
}
writeFileSync(new URL('./result_headline_stats.json', import.meta.url), JSON.stringify(result, null, 1));
