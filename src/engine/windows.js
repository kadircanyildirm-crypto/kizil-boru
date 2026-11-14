// Finding the landing days that work: group the days of a slip sweep into windows.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

/**
 * Days on which the longest gap stays within a limit, grouped into runs of
 * consecutive days.
 * @param {object} sw      result of engine slipSweep()
 * @param {string} key     'longestDarkH' or 'longestNeitherH'
 * @param {number} limitH  survival limit in hours
 * @returns {{start:number, end:number, days:number, bestT:number, bestH:number}[]}
 *   start and end are the first and last good landing day (unix seconds);
 *   bestT is the day in the window with the shortest gap, bestH that gap.
 */
export function goodWindows(sw, key, limitH) {
  const out = [];
  let cur = null;
  for (let k = 0; k < sw.t.length; k++) {
    const v = sw[key][k];
    if (v <= limitH) {
      if (!cur) cur = { start: sw.t[k], end: sw.t[k], days: 0, bestT: sw.t[k], bestH: v };
      cur.end = sw.t[k];
      cur.days++;
      if (v < cur.bestH) {
        cur.bestH = v;
        cur.bestT = sw.t[k];
      }
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * The landing days with the shortest gap, best first, at least `apartDays` apart
 * so that one good stretch does not fill the whole list.
 */
export function bestDays(sw, key, count = 5, apartDays = 5) {
  const order = Array.from(sw.t.keys()).sort((a, b) => sw[key][a] - sw[key][b]);
  const picked = [];
  for (const k of order) {
    if (picked.every((j) => Math.abs(sw.t[j] - sw.t[k]) >= apartDays * 86400)) picked.push(k);
    if (picked.length === count) break;
  }
  return picked.map((k) => ({ t: sw.t[k], hours: sw[key][k] }));
}
