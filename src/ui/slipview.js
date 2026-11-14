// The slip chart: the same mission, landed on a different day.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { fitCanvas, fmtDayMonth } from './format.js';

const C = {
  dark: '#ffd34d',
  gap: '#ff5c5c',
  grid: '#1c2333',
  text: '#93a0b4',
  strong: '#dfe6f0',
  ok: 'rgba(88, 214, 141, 0.85)',
  maybe: 'rgba(255, 190, 80, 0.9)',
  bad: 'rgba(255, 92, 92, 0.85)',
};

function hoursLabel(h) {
  if (h >= 48) return `${Math.round(h / 24)} d`;
  return `${Math.round(h)} h`;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} sw        result of engine slipSweep()
 * @param {number} landingT  landing time of the scenario on screen, unix seconds
 * @param {number|null} limitH  hours the vehicle survives, or null
 * @param {object} [opts]  key: which series the limit applies to;
 *                         kind / harsh: the same sweep with the horizon lower / higher
 * @returns geometry used to turn a click into a landing date
 */
export function drawSlip(canvas, sw, landingT, limitH, opts = {}) {
  const key = opts.key || 'longestDarkH';
  const { kind, harsh } = opts;
  const [ctx, W, H] = fitCanvas(canvas);
  const padL = 46;
  const padR = 12;
  const padT = 26;
  const padB = 40;
  const w = W - padL - padR;
  const h = H - padT - padB;
  ctx.clearRect(0, 0, W, H);
  const n = sw.t.length;
  const tA = sw.t[0];
  const tB = sw.t[n - 1];
  const X = (t) => padL + ((t - tA) / (tB - tA)) * w;
  let top = limitH || 0;
  for (let k = 0; k < n; k++) {
    top = Math.max(top, sw.longestDarkH[k], sw.longestNeitherH[k]);
    if (harsh) top = Math.max(top, harsh.longestDarkH[k]);
  }
  top = Math.max(24, top * 1.12);
  const Y = (v) => padT + h - (v / top) * h;

  // Hour grid.
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const stepH = top > 480 ? 240 : top > 240 ? 120 : top > 96 ? 48 : top > 48 ? 24 : 12;
  for (let v = 0; v <= top; v += stepH) {
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(padL, Y(v));
    ctx.lineTo(padL + w, Y(v));
    ctx.stroke();
    ctx.fillStyle = C.text;
    ctx.textAlign = 'right';
    ctx.fillText(hoursLabel(v), padL - 6, Y(v));
  }

  // Date axis.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const days = (tB - tA) / 86400;
  const every = days <= 40 ? 2 : days <= 130 ? 7 : 14;
  for (let k = 0; k < n; k++) {
    const dayIndex = Math.round((sw.t[k] - tA) / 86400);
    if (dayIndex % every !== 0) continue;
    ctx.fillStyle = C.text;
    ctx.fillText(fmtDayMonth(sw.t[k]), X(sw.t[k]), padT + h + 16);
  }

  // Verdict strip: with a survival limit, each landing day is either fine or not.
  if (limitH) {
    const colW = w / (n - 1);
    for (let k = 0; k < n; k++) {
      const worst = harsh ? harsh[key][k] : sw[key][k];
      const best = kind ? kind[key][k] : sw[key][k];
      ctx.fillStyle = worst <= limitH ? C.ok : best <= limitH ? C.maybe : C.bad;
      ctx.fillRect(X(sw.t[k]) - colW / 2, padT + h + 4, colW + 0.5, 7);
    }
    ctx.strokeStyle = C.strong;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, Y(limitH));
    ctx.lineTo(padL + w, Y(limitH));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.strong;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`survival limit ${limitH} h`, padL + w - 4, Y(limitH) - 3);
  }

  // Band: where each line could be if the horizon were a little lower or higher.
  const band = (name, color) => {
    if (!kind || !harsh) return;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      if (k === 0) ctx.moveTo(X(sw.t[k]), Y(harsh[name][k]));
      else ctx.lineTo(X(sw.t[k]), Y(harsh[name][k]));
    }
    for (let k = n - 1; k >= 0; k--) ctx.lineTo(X(sw.t[k]), Y(kind[name][k]));
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  band('longestDarkH', C.dark);
  band('longestNeitherH', C.gap);

  const line = (arr, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      if (k === 0) ctx.moveTo(X(sw.t[k]), Y(arr[k]));
      else ctx.lineTo(X(sw.t[k]), Y(arr[k]));
    }
    ctx.stroke();
    ctx.lineWidth = 1;
  };
  line(sw.longestDarkH, C.dark);
  line(sw.longestNeitherH, C.gap);

  // Legend.
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let lx = padL;
  for (const [name, color] of [['longest darkness', C.dark], ['longest with neither Sun nor Earth', C.gap]]) {
    ctx.fillStyle = color;
    ctx.fillRect(lx, 9, 14, 3);
    ctx.fillStyle = C.strong;
    ctx.fillText(name, lx + 19, 11);
    lx += 19 + ctx.measureText(name).width + 22;
  }

  // The landing date on screen.
  if (landingT >= tA && landingT <= tB) {
    const x = X(landingT);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, padT - 4);
    ctx.lineTo(x, padT + h + 12);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = x > padL + w - 70 ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('this landing', x + (x > padL + w - 70 ? -5 : 5), padT - 2);
  }
  return { padL, w, tA, tB };
}
