// The sky panorama: the whole horizon unrolled, with the Sun and the Earth on it.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { fitCanvas } from './format.js';

const C = {
  bgTop: '#04050a',
  bgBottom: '#0a0d16',
  grid: '#1a2030',
  gridZero: '#39445c',
  text: '#93a0b4',
  sun: '#ffd34d',
  earth: '#4da3ff',
  groundLit: '#7a7468',
  groundDark: '#2b2e37',
  groundEdge: '#b9b3a6',
};

function wrap180(a) {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

function niceStep(range) {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30]) if (range / s <= 9) return s;
  return 30;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} m  model:
 *   horizon     Horizon
 *   centerAz    azimuth shown in the middle of the picture
 *   sun, earth  { az, el, radius, up }
 *   sunTrack, earthTrack  arrays of { az, el, up, dayMark }
 */
export function drawSky(canvas, m) {
  const [ctx, W, H] = fitCanvas(canvas);
  const padL = 46;
  const padR = 10;
  const padT = 12;
  const padB = 28;
  const w = W - padL - padR;
  const h = H - padT - padB;

  // Vertical range: keep the horizon in view, follow the Sun and the Earth upwards.
  let hi = Math.max(m.horizon.max, 3);
  let lo = Math.min(m.horizon.min, -1.5);
  for (const p of m.sunTrack) hi = Math.max(hi, p.el);
  for (const p of m.earthTrack) hi = Math.max(hi, p.el);
  hi = Math.min(90, hi + Math.max(1.5, 0.12 * (hi - lo)));
  lo = Math.max(lo - Math.max(1.5, 0.12 * (hi - lo)), -12);
  const ppd = h / (hi - lo);
  const X = (az) => padL + ((wrap180(az - m.centerAz) + 180) / 360) * w;
  const Y = (el) => padT + (hi - el) * ppd;

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.bgTop);
  g.addColorStop(1, C.bgBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Elevation grid.
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const step = niceStep(hi - lo);
  for (let e = Math.ceil(lo / step) * step; e <= hi; e += step) {
    const y = Y(e);
    ctx.strokeStyle = Math.abs(e) < 1e-9 ? C.gridZero : C.grid;
    ctx.setLineDash(Math.abs(e) < 1e-9 ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'right';
    ctx.fillText(`${e}°`, padL - 6, y);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, w, h);
  ctx.clip();

  // Tracks for the coming lunar day.
  const drawTrack = (track, color) => {
    ctx.lineWidth = 1.25;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1];
      const b = track[i];
      const xa = X(a.az);
      const xb = X(b.az);
      if (Math.abs(xa - xb) > w / 2) continue;
      ctx.strokeStyle = color;
      ctx.globalAlpha = a.up && b.up ? 0.85 : 0.3;
      ctx.beginPath();
      ctx.moveTo(xa, Y(a.el));
      ctx.lineTo(xb, Y(b.el));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    for (const p of track) {
      if (!p.dayMark) continue;
      const x = X(p.az);
      const y = Y(p.el);
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, 6.2832);
      ctx.fill();
      if (p.label && y > padT + 12) {
        ctx.globalAlpha = 0.7;
        ctx.fillText(p.label, x, y - 9);
      }
    }
    ctx.globalAlpha = 1;
  };
  drawTrack(m.earthTrack, C.earth);
  drawTrack(m.sunTrack, C.sun);

  // Discs. The vertical size is true to the scale of the picture.
  const discAt = (x, y, r, color, glow) => {
    if (glow) {
      const gg = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 5);
      gg.addColorStop(0, 'rgba(255, 211, 77, 0.35)');
      gg.addColorStop(1, 'rgba(255, 211, 77, 0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, r * 5, 0, 6.2832);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.fill();
  };
  const disc = (b, color, glow) => {
    const y = Y(b.el);
    const x = X(b.az);
    const r = Math.max(3.5, Math.min(60, b.radius * ppd));
    discAt(x, y, r, color, glow);
    // The left and right edges of the panorama are the same direction: draw both halves.
    if (x - padL < 6 * r) discAt(x + w, y, r, color, glow);
    if (padL + w - x < 6 * r) discAt(x - w, y, r, color, glow);
    return { x, y, r };
  };
  const ePos = disc(m.earth, C.earth, false);
  const sPos = disc(m.sun, C.sun, m.sun.up);

  // Ground. Drawn last so ridges hide what is behind them.
  ctx.beginPath();
  ctx.moveTo(padL, padT + h + 2);
  for (let px = 0; px <= w; px += 1) {
    const az = m.centerAz - 180 + (px / w) * 360;
    ctx.lineTo(padL + px, Y(m.horizon.at(az)));
  }
  ctx.lineTo(padL + w, padT + h + 2);
  ctx.closePath();
  ctx.fillStyle = m.sun.up ? C.groundLit : C.groundDark;
  ctx.fill();
  ctx.strokeStyle = C.groundEdge;
  ctx.globalAlpha = m.sun.up ? 0.9 : 0.35;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let px = 0; px <= w; px += 1) {
    const az = m.centerAz - 180 + (px / w) * 360;
    const y = Y(m.horizon.at(az));
    if (px === 0) ctx.moveTo(padL + px, y);
    else ctx.lineTo(padL + px, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Names. When a body is far below the picture, say so at the bottom edge.
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const label = (pos, b, name, color) => {
    ctx.fillStyle = color;
    if (pos.y > padT + h - 2) {
      ctx.fillText(`${name} ${Math.abs(b.el).toFixed(1)}° below`, Math.min(Math.max(pos.x, padL + 60), padL + w - 60), padT + h - 10);
    } else {
      ctx.fillText(name, Math.min(Math.max(pos.x, padL + 16), padL + w - 16), Math.max(padT + 9, pos.y - pos.r - 9));
    }
  };
  label(ePos, m.earth, 'Earth', C.earth);
  label(sPos, m.sun, 'Sun', C.sun);
  ctx.restore();

  // Compass along the bottom.
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (let k = 0; k < 8; k++) {
    const az = k * 45;
    const d = wrap180(az - m.centerAz);
    if (Math.abs(Math.abs(d) - 180) < 1) continue; // the seam of the panorama
    const x = X(az);
    ctx.fillStyle = k % 2 === 0 ? '#c8d1de' : C.text;
    ctx.fillText(names[k], x, H - 9);
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(x, padT + h);
    ctx.lineTo(x, padT + h + 4);
    ctx.stroke();
  }
}
