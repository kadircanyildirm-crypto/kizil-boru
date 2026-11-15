// Turn the scenario on screen into files a planner can take into other tools.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Pure functions: they take the computed scenario and return text. The page
// turns the text into a download; the tests read the text directly.

export function isoUtc(tSec) {
  return new Date(Math.round(tSec) * 1000).toISOString().slice(0, 19) + 'Z';
}

function cell(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Lines starting with '#' that describe the scenario. Readers such as
 *  pandas.read_csv(comment='#') skip them. */
function header(sc, def, hz, rules) {
  const rows = [
    ['tool', 'Forgiving Ground, team Kizil Boru, NASA Space Apps Challenge 2026 (Lunar Landing Site Navigator challenge)'],
    ['site', def.name],
    ['latitude_deg', def.lat],
    ['longitude_east_deg', def.lon],
    ['ground_height_m', Number(hz.groundM).toFixed(1)],
    ['observer_height_m', hz.heightM],
    ['horizon', hz.terrain ? 'NASA LOLA terrain (PGDA)' : 'smooth Moon, no terrain'],
    ['start_utc', isoUtc(sc.t0)],
    ['end_utc', isoUtc(sc.t1)],
    ['step_s', sc.stepS],
    ['sun_up_rule', `more than ${rules.sunMinFraction} of the solar disc above the horizon; eclipses by the Earth included`],
    ['earth_up_rule', rules.earthMode === 'anyPart' ? 'any part of the Earth above the horizon' : `Earth centre at least ${rules.earthMinClearanceDeg} deg above the local horizon`],
    ['ephemeris', 'JPL DE440 through NAIF SPICE, checked against the JPL Horizons System'],
    ['angles', 'azimuth clockwise from north, elevation above the local horizontal plane, no refraction'],
  ];
  return rows.map(([k, v]) => `# ${k},${cell(v)}`);
}

/** Every sample of the scan: where the Sun and the Earth are, and whether they count as up. */
export function timelineCsv(sc, def, hz, rules) {
  const lines = header(sc, def, hz, rules);
  lines.push('time_utc,sun_azimuth_deg,sun_elevation_deg,sun_disc_visible_fraction,sun_up,earth_azimuth_deg,earth_elevation_deg,earth_clearance_deg,earth_up');
  for (let i = 0; i < sc.n; i++) {
    lines.push(
      [
        isoUtc(sc.t0 + i * sc.stepS),
        sc.sunAz[i].toFixed(3),
        sc.sunEl[i].toFixed(4),
        sc.sunFraction[i].toFixed(4),
        sc.sunUp[i],
        sc.earthAz[i].toFixed(3),
        sc.earthEl[i].toFixed(4),
        sc.earthClearance[i].toFixed(4),
        sc.earthUp[i],
      ].join(','),
    );
  }
  return lines.join('\n') + '\n';
}

const KINDS = {
  sun: 'sunlight',
  dark: 'darkness',
  earth: 'earth_in_view',
  noEarth: 'earth_hidden',
  both: 'sunlight_and_earth',
  neither: 'neither',
};

/** The windows: when each condition starts and ends. Edges are found to about a second. */
export function windowsCsv(sc, sum, def, hz, rules) {
  const lines = header(sc, def, hz, rules);
  lines.push('kind,start_utc,end_utc,hours,started_before_window,still_going_at_end');
  for (const [key, name] of Object.entries(KINDS)) {
    for (const iv of sum.intervals[key]) {
      lines.push([name, isoUtc(iv.start), isoUtc(iv.end), iv.hours.toFixed(3), iv.openStart, iv.openEnd].join(','));
    }
  }
  return lines.join('\n') + '\n';
}

/** The horizon profile: how high the ground reaches in each direction. */
export function horizonCsv(def, hz) {
  const h = hz.horizon;
  const dist = hz.info && hz.info.horizon_dist_km;
  const lines = [
    `# site,${cell(def.name)}`,
    `# latitude_deg,${def.lat}`,
    `# longitude_east_deg,${def.lon}`,
    `# observer_height_m,${hz.heightM}`,
    `# horizon,${hz.terrain ? 'NASA LOLA terrain (PGDA)' : 'smooth Moon, no terrain'}`,
    dist ? 'azimuth_deg,horizon_elevation_deg,distance_to_horizon_km' : 'azimuth_deg,horizon_elevation_deg',
  ];
  for (let k = 0; k < h.n; k++) {
    const row = [(k * h.stepDeg).toFixed(2), h.elev[k].toFixed(4)];
    if (dist) row.push(Number(dist[Math.round((k / h.n) * dist.length) % dist.length]).toFixed(3));
    lines.push(row.join(','));
  }
  return lines.join('\n') + '\n';
}

/** A short file name: site, landing date, mission length. */
export function fileStem(def, sc) {
  const name = String(def.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const day = isoUtc(sc.t0).slice(0, 10);
  const days = Math.round((sc.t1 - sc.t0) / 86400);
  return `${name || 'site'}_${day}_${days}d`;
}
