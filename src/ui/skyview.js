// The sky panorama: the whole horizon unrolled, with the Sun and the Earth on it.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// What it shows:
//   - the terrain horizon all the way round, the direction of the Earth in the middle
//   - the Sun and the Earth now; filled when they count as up, hollow when hidden
//   - their paths over the next lunar day; solid where they are in view, dashed
//     where the terrain or the Moon itself hides them
//   - where the next sunset or sunrise and Earthset or Earthrise happen, with dates
//   - a dotted line from each body down to the ridge under it, with its distance
//   - heights are stretched so the hills can be seen; the factor is written on top

import { fitCanvas } from './format.js';

const C = {
  skyTop: '#03040a',
  skyBottom: '#0c1226',
  grid: 'rgba(140, 160, 200, 0.12)',
  level: 'rgba(190, 205, 235, 0.45)',
  text: '#93a0b4',
  strong: '#e6ebf2',
  sun: '#ffd34d',
  earth: '#5aa9ff',
  groundLitTop: '#8a8478',
  groundLitBottom: '#34353b',
  groundDarkTop: '#3f424b',
  groundDarkBottom: '#1a1c22',
  edge: '#ece6d8',
};

function wrap180(a) {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

function niceStep(range) {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30]) if (range / s <= 8) return s;
  return 30;
}

/** A fixed, faint scatter of stars; the lunar sky is black even by day. */
const STARS = (() => {
  let s = 20261114;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  return Array.from({ length: 110 }, () => ({ x: rnd(), y: rnd(), r: 0.5 + rnd() * 0.8, a: 0.12 + rnd() * 0.28 }));
})();

/** Direction (east, north, up) of a body seen at azimuth az and elevation el, times its distance. */
function enu(b) {
  const a = (b.az * Math.PI) / 180;
  const e = (b.el * Math.PI) / 180;
  return [b.dist * Math.cos(e) * Math.sin(a), b.dist * Math.cos(e) * Math.cos(a), b.dist * Math.sin(e)];
}

/**
 * The Earth as it looks from the Moon: lit fraction and, on screen, the direction
 * of its lit side. stretch is the vertical exaggeration of the picture.
 */
export function earthPhase(sun, earth, stretch) {
  const S = enu(sun);
  const E = enu(earth);
  const toSun = [S[0] - E[0], S[1] - E[1], S[2] - E[2]];
  const toUs = [-E[0], -E[1], -E[2]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const n = (p) => Math.hypot(p[0], p[1], p[2]);
  const cosPhase = dot(toSun, toUs) / (n(toSun) * n(toUs));
  const lit = (1 + cosPhase) / 2;
  // Direction from the Earth towards the Sun across the sky, in screen axes.
  const eh = E.map((v) => v / n(E));
  const sh = S.map((v) => v / n(S));
  const k = dot(sh, eh);
  const t = [sh[0] - k * eh[0], sh[1] - k * eh[1], sh[2] - k * eh[2]];
  const a = (earth.az * Math.PI) / 180;
  const e = (earth.el * Math.PI) / 180;
  const along = [Math.cos(a), -Math.sin(a), 0]; // towards larger azimuth
  const upward = [-Math.sin(e) * Math.sin(a), -Math.sin(e) * Math.cos(a), Math.cos(e)];
  const angle = Math.atan2(-dot(t, upward) * stretch, dot(t, along));
  return { lit, angle };
}

/** Text on a dark rounded chip with a thin border in its colour, for the labels that matter. */
function chip(ctx, text, x, y, color, align = 'center', font = '600 12px system-ui, sans-serif') {
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const fs = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 12])[1]);
  const padX = 7;
  const hgt = fs + 9;
  const x0 = (align === 'left' ? x : align === 'right' ? x - tw : x - tw / 2) - padX;
  const y0 = y - hgt / 2;
  const wdt = tw + 2 * padX;
  const rad = hgt / 2;
  ctx.beginPath();
  ctx.moveTo(x0 + rad, y0);
  ctx.arcTo(x0 + wdt, y0, x0 + wdt, y0 + hgt, rad);
  ctx.arcTo(x0 + wdt, y0 + hgt, x0, y0 + hgt, rad);
  ctx.arcTo(x0, y0 + hgt, x0, y0, rad);
  ctx.arcTo(x0, y0, x0 + wdt, y0, rad);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8, 13, 28, 0.86)';
  ctx.fill();
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 0.5);
}

/** Text with a dark outline, readable on any background. */
function label(ctx, text, x, y, color, align = 'center', font = '12px system-ui, sans-serif') {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(3, 4, 10, 0.9)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} m  model:
 *   horizon     Horizon
 *   centerAz    azimuth shown in the middle of the picture
 *   sun, earth  { az, el, radius, up, clearance }
 *   sunTrack, earthTrack  arrays of { az, el, up, dayMark, label }
 *   sunEvent, earthEvent  { az, el, text } or null
 *   distKm      distance (km) of the ground forming the horizon, per direction, or null
 *   days        length of the tracks in days
 */
export function drawSky(canvas, m) {
  const [ctx, W, H] = fitCanvas(canvas);
  const padL = 46;
  const padR = 12;
  const padT = 34;
  const padB = 30;
  const w = W - padL - padR;
  const h = H - padT - padB;

  // Vertical range: the horizon and the Sun's path decide it, so the band where sunlight is won or
  // lost stays large. Near the pole the Earth swings about 7° up and down each month; letting that set
  // the scale squeezed the horizon into a thin strip. Its path is cut at the edges instead, and when the
  // Earth itself is out of the picture an arrow at the edge and its label say so.
  let hi = Math.max(m.horizon.max, 2);
  let lo = Math.min(m.horizon.min, -1);
  for (const p of m.sunTrack) {
    hi = Math.max(hi, p.el);
    if (p.el > -10) lo = Math.min(lo, p.el);
  }
  if (m.sun.el > -10) lo = Math.min(lo, m.sun.el - m.sun.radius);
  // Away from the pole the Earth stands high; keep it in the picture there.
  if (Math.abs(m.earth.el) > 15) {
    for (const p of m.earthTrack) if (p.el > -10) hi = Math.max(hi, p.el);
  }
  const room = Math.max(1, 0.12 * (hi - lo));
  hi = Math.min(90, hi + room);
  lo = Math.max(-12, lo - room);
  const ppd = h / (hi - lo);
  const X = (az) => padL + ((wrap180(az - m.centerAz) + 180) / 360) * w;
  const Y = (el) => padT + (hi - el) * ppd;
  const stretch = ppd / (w / 360);
  const hzAt = (az) => m.horizon.at(az);

  // Sky.
  const sky = ctx.createLinearGradient(0, padT, 0, padT + h);
  sky.addColorStop(0, C.skyTop);
  sky.addColorStop(1, C.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  for (const st of STARS) {
    ctx.globalAlpha = st.a;
    ctx.fillStyle = '#dfe7ff';
    ctx.beginPath();
    ctx.arc(padL + st.x * w, padT + st.y * h, st.r, 0, 6.2832);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (m.sun.up) {
    const sx = X(m.sun.az);
    const sy = Y(m.sun.el);
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(80, h * 0.6));
    glow.addColorStop(0, 'rgba(255, 211, 77, 0.16)');
    glow.addColorStop(1, 'rgba(255, 211, 77, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(padL, padT, w, h);
  }

  // Elevation grid; 0° is the level of the eye.
  ctx.textBaseline = 'middle';
  const step = niceStep(hi - lo);
  for (let e = Math.ceil(lo / step) * step; e <= hi; e += step) {
    const y = Y(e);
    const level = Math.abs(e) < 1e-9;
    ctx.strokeStyle = level ? C.level : C.grid;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = level ? C.strong : C.text;
    ctx.textAlign = 'right';
    ctx.fillText(`${e}°`, padL - 6, y);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, w, h);
  ctx.clip();

  // Labels do not overlap: each takes a box. The Sun's and the Earth's labels are placed first;
  // the others move up or down to fit, and optional ones are left out when there is no room.
  const placed = [];
  const boxFor = (text, x, y, align, font) => {
    ctx.font = font;
    const tw = ctx.measureText(text).width;
    const fs = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 12])[1]);
    const x0 = align === 'left' ? x : align === 'right' ? x - tw : x - tw / 2;
    return { x0: x0 - 9, x1: x0 + tw + 9, y0: y - fs * 0.5 - 6, y1: y + fs * 0.5 + 6 };
  };
  const free = (b) => !placed.some((p) => b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0);
  const inside = (b) => b.y0 >= padT && b.y1 <= padT + h;
  // Minor labels (dates on a path, ridge distances) are small and dim and give way; major ones
  // (events) sit on chips and move to fit.
  const place = (text, x, y, color, align, font, optional, shifts = [0, -20, 20, -40, 40]) => {
    const draw = optional ? label : chip;
    for (const dy of optional ? [0] : shifts) {
      const b = boxFor(text, x, y + dy, align, font);
      if (!inside(b) || !free(b)) continue;
      placed.push(b);
      draw(ctx, text, x, y + dy, color, align, font);
      return true;
    }
    if (optional) return false;
    placed.push(boxFor(text, x, y, align, font));
    draw(ctx, text, x, y, color, align, font);
    return true;
  };

  // Names and how far above or below the horizon each body is.
  const describe = (b, name) => {
    const c = b.clearance;
    if (b.up) return `${name} · ${Math.abs(c).toFixed(1)}° above the horizon`;
    if (name === 'Sun' && b.eclipsed >= 1 && b.overHorizon > 0) return 'Sun hidden by the Earth (eclipse)';
    return `${name} hidden · ${Math.abs(c).toFixed(1)}° below the horizon`;
  };
  const posOf = (b) => ({ x: X(b.az), y: Y(b.el), r: Math.max(4.5, Math.min(40, b.radius * ppd)) });
  const reserve = (b, name, color) => {
    const pos = posOf(b);
    const font = '600 12px system-ui, sans-serif';
    let text = describe(b, name);
    const x = Math.min(Math.max(pos.x, padL + 120), padL + w - 120);
    let ys;
    if (pos.y > padT + h) {
      text += ' ↓';
      ys = [padT + h - 16, padT + h - 38];
    } else if (pos.y < padT) {
      text += ' ↑';
      ys = [padT + 18, padT + 40];
    } else {
      ys = [pos.y - pos.r - 16, pos.y + pos.r + 18, pos.y - pos.r - 38, pos.y + pos.r + 40];
    }
    for (const y of ys) {
      const bx = boxFor(text, x, y, 'center', font);
      if (inside(bx) && free(bx)) {
        placed.push(bx);
        return { text, x, y, color, font };
      }
    }
    placed.push(boxFor(text, x, ys[0], 'center', font));
    return { text, x, y: ys[0], color, font };
  };
  for (const b of [m.sun, m.earth]) {
    const p = posOf(b);
    if (p.y > padT - p.r && p.y < padT + h + p.r) placed.push({ x0: p.x - p.r - 2, x1: p.x + p.r + 2, y0: p.y - p.r - 2, y1: p.y + p.r + 2 });
  }
  for (const ev of [m.sunEvent, m.earthEvent]) {
    if (!ev) continue;
    const ex = X(ev.az);
    const ey = Y(ev.el);
    placed.push({ x0: ex - 8, x1: ex + 8, y0: ey - 8, y1: ey + 8 });
  }
  const sunLabel = reserve(m.sun, 'Sun', C.sun);
  const earthLabel = reserve(m.earth, 'Earth', C.earth);

  // Ground, with the horizon line on top.
  const groundPath = () => {
    ctx.beginPath();
    ctx.moveTo(padL, padT + h + 2);
    for (let px = 0; px <= w; px += 1) ctx.lineTo(padL + px, Y(hzAt(m.centerAz - 180 + (px / w) * 360)));
    ctx.lineTo(padL + w, padT + h + 2);
    ctx.closePath();
  };
  const top = Y(m.horizon.max);
  const ground = ctx.createLinearGradient(0, top, 0, padT + h);
  ground.addColorStop(0, m.sun.up ? C.groundLitTop : C.groundDarkTop);
  ground.addColorStop(1, m.sun.up ? C.groundLitBottom : C.groundDarkBottom);
  groundPath();
  ctx.fillStyle = ground;
  ctx.fill();
  // Looking towards the Sun we see the shadowed sides of the hills; looking away
  // from it we see the sunlit ones.
  const facing = (az) => Math.cos(((az - m.sun.az) * Math.PI) / 180); // 1 towards the Sun
  if (m.sun.up) {
    const shade = ctx.createLinearGradient(padL, 0, padL + w, 0);
    for (let i = 0; i <= 36; i++) {
      const az = m.centerAz - 180 + i * 10;
      const dark = 0.55 * Math.max(0, facing(az));
      shade.addColorStop(i / 36, `rgba(6, 8, 14, ${dark.toFixed(3)})`);
    }
    groundPath();
    ctx.fillStyle = shade;
    ctx.fill();
  }
  const rim = ctx.createLinearGradient(padL, 0, padL + w, 0);
  for (let i = 0; i <= 72; i++) {
    const az = m.centerAz - 180 + i * 5;
    const f = m.sun.up ? Math.max(0, facing(az)) ** 3 : 0;
    const r = Math.round(236 + 19 * f);
    const g = Math.round(230 - 10 * f);
    const b = Math.round(216 - 120 * f);
    const alpha = m.sun.up ? 0.55 + 0.45 * f : 0.45;
    rim.addColorStop(i / 72, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  }
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let px = 0; px <= w; px += 1) {
    const y = Y(hzAt(m.centerAz - 180 + (px / w) * 360));
    if (px === 0) ctx.moveTo(padL, y);
    else ctx.lineTo(padL + px, y);
  }
  ctx.stroke();

  // Paths over the next lunar day: solid where in view, dashed where hidden.
  const drawTrack = (pts, color, weekLabels, strength = 1) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const xa = X(a.az);
      const xb = X(b.az);
      if (Math.abs(xa - xb) > w / 2) continue; // the seam of the panorama
      const seen = a.up && b.up;
      ctx.strokeStyle = color;
      ctx.lineWidth = seen ? 2 : 1.2;
      ctx.globalAlpha = (seen ? 0.9 : 0.5) * strength;
      ctx.setLineDash(seen ? [] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(xa, Y(a.el));
      ctx.lineTo(xb, Y(b.el));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const p of pts) {
      if (!p.dayMark) continue;
      ctx.globalAlpha = p.up ? 0.85 : 0.4;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(X(p.az), Y(p.el), 1.8, 0, 6.2832);
      ctx.fill();
      if (p.label && weekLabels) {
        ctx.globalAlpha = p.up ? 0.85 : 0.55;
        place(p.label, X(p.az), Y(p.el) - 11, C.text, 'center', '10.5px system-ui, sans-serif', true);
      }
    }
    ctx.globalAlpha = 1;
  };
  // The Earth's path is a small loop; week labels there only crowd it.
  drawTrack(m.earthTrack, C.earth, false, 0.55);
  drawTrack(m.sunTrack, C.sun, true);

  // Where the next set or rise happens.
  const eventMark = (ev, color) => {
    if (!ev) return;
    const x = X(ev.az);
    const y = Y(ev.el);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, 6.2832);
    ctx.stroke();
    const align = x < padL + 90 ? 'left' : x > padL + w - 90 ? 'right' : 'center';
    place(ev.text, x, y - 18, color, align, '600 11.5px system-ui, sans-serif', false, [0, -22, 36, -44, 58]);
  };
  eventMark(m.earthEvent, C.earth);
  eventMark(m.sunEvent, C.sun);

  // A dotted line from each body to the ridge under it, with the ridge's distance.
  const toRidge = (b, color, withDistance) => {
    const x = X(b.az);
    const yb = Y(b.el);
    const yh = Y(hzAt(b.az));
    if (Math.abs(yb - yh) < 14 || yb > padT + h || yh > padT + h) return;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x, yb);
    ctx.lineTo(x, yh);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, yh, 2.5, 0, 6.2832);
    ctx.fill();
    if (m.distKm && withDistance) {
      const n = m.distKm.length;
      const k = Math.round(((((b.az % 360) + 360) % 360) / 360) * n) % n;
      const d = m.distKm[k];
      const txt = d < 1 ? `ridge ${Math.round(d * 1000)} m away` : `ridge ${d.toFixed(d < 10 ? 1 : 0)} km away`;
      const right = x > padL + w - 120;
      place(txt, right ? x - 6 : x + 6, yh + 13, C.strong, right ? 'right' : 'left', '10.5px system-ui, sans-serif', true);
    }
  };
  toRidge(m.earth, C.earth, false);
  toRidge(m.sun, C.sun, true);

  // The Sun and the Earth now: filled when up, hollow when hidden.
  const disc = (b, color, glow) => {
    const x = X(b.az);
    const y = Y(b.el);
    const r = Math.max(4.5, Math.min(40, b.radius * ppd));
    if (y < padT - r || y > padT + h + r) {
      const up = y < padT;
      const ey = up ? padT + 8 : padT + h - 8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, ey + (up ? -6 : 6));
      ctx.lineTo(x - 6, ey + (up ? 4 : -4));
      ctx.lineTo(x + 6, ey + (up ? 4 : -4));
      ctx.closePath();
      ctx.fill();
      return { x, y: up ? padT : padT + h, r };
    }
    if (b.up && glow) {
      const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 4);
      g.addColorStop(0, 'rgba(255, 220, 110, 0.55)');
      g.addColorStop(1, 'rgba(255, 220, 110, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 4, 0, 6.2832);
      ctx.fill();
      const core = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r);
      core.addColorStop(0, '#fffbe8');
      core.addColorStop(0.55, '#ffe58a');
      core.addColorStop(1, color);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.2832);
      ctx.fill();
    } else if (b.up) {
      // The Earth, lit on the side that faces the Sun.
      const ph = earthPhase(m.sun, b, stretch);
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = '#16233a';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 6.2832);
      ctx.fill();
      ctx.rotate(ph.angle);
      const rx = Math.abs(2 * ph.lit - 1) * r;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
      if (ph.lit >= 0.5) ctx.ellipse(0, 0, Math.max(rx, 0.01), r, 0, Math.PI / 2, (3 * Math.PI) / 2, false);
      else ctx.ellipse(0, 0, Math.max(rx, 0.01), r, 0, Math.PI / 2, -Math.PI / 2, true);
      ctx.closePath();
      const sea = ctx.createRadialGradient(r * 0.3, -r * 0.2, 0, 0, 0, r);
      sea.addColorStop(0, '#bfe0ff');
      sea.addColorStop(0.5, '#5aa9ff');
      sea.addColorStop(1, '#2f6fc0');
      ctx.fillStyle = sea;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(150, 200, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.2832);
      ctx.stroke();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.2832);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    return { x, y, r };
  };
  const ep = disc(m.earth, C.earth, false);
  const sp = disc(m.sun, C.sun, true);

  for (const L of [earthLabel, sunLabel]) chip(ctx, L.text, L.x, L.y, L.color, 'center', L.font);
  ctx.restore();

  // Compass along the bottom.
  ctx.textBaseline = 'alphabetic';
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (let k = 0; k < 8; k++) {
    const az = k * 45;
    if (Math.abs(Math.abs(wrap180(az - m.centerAz)) - 180) < 1) continue;
    const x = X(az);
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(x, padT + h);
    ctx.lineTo(x, padT + h + 5);
    ctx.stroke();
    ctx.font = k % 2 === 0 ? '600 11.5px system-ui, sans-serif' : '11px system-ui, sans-serif';
    ctx.fillStyle = k % 2 === 0 ? C.strong : C.text;
    ctx.textAlign = 'center';
    ctx.fillText(names[k], x, H - 9);
  }

  // Legend along the top.
  ctx.textBaseline = 'middle';
  ctx.font = '11.5px system-ui, sans-serif';
  let lx = padL;
  const ly = 15;
  const item = (draw, text) => {
    draw(lx, ly);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'left';
    ctx.fillText(text, lx + 24, ly);
    lx += 24 + ctx.measureText(text).width + 16;
  };
  const dot = (color, filled) => (x, y) => {
    ctx.beginPath();
    ctx.arc(x + 9, y, 5, 0, 6.2832);
    if (filled) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  };
  const line = (color, dashed) => (x, y) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = dashed ? 1.2 : 2;
    ctx.setLineDash(dashed ? [3, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 18, y);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  item(dot(C.sun, true), 'Sun now');
  item(dot(C.earth, true), 'Earth now');
  item(dot(C.strong, false), 'hollow: hidden');
  item(line(C.strong, false), `path, next ${Math.round(m.days)} days`);
  item(line(C.strong, true), 'dashed: hidden');
  if (stretch > 1.5) {
    // On a narrow panorama the legend reaches the right edge: use the short form, or leave it out
    // (the note under the picture says that up and across are drawn at different scales).
    const factor = stretch < 10 ? stretch.toFixed(1) : Math.round(stretch);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'right';
    const room = W - padR - lx;
    const long = `heights stretched ×${factor}`;
    const short = `heights ×${factor}`;
    if (ctx.measureText(long).width <= room) ctx.fillText(long, W - padR, ly);
    else if (ctx.measureText(short).width <= room) ctx.fillText(short, W - padR, ly);
  }
  // The mapping from direction and height to the picture, for checks of what was drawn where.
  return { X, Y, top: padT, bottom: padT + h, left: padL, right: padL + w };
}
