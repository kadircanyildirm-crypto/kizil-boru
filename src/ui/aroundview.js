// "What if we land a little off target?" A small grid of landing spots around the
// chosen point, each with its own terrain horizon and its own answer.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { fitCanvas, fmtDuration } from './format.js';

const OFF = [27, 31, 41];
const SUN = [255, 211, 77];

function mix(f) {
  const c = OFF.map((v, i) => Math.round(v + (SUN[i] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {(object|null)[]} cells  row by row from the top; null where there is no terrain
 * @param {number} n               cells per side
 * @param {number|null} limitH     survival limit in hours, or null
 * @param {string} limitKey        'darkH' or 'neitherH'
 */
export function drawAround(canvas, cells, n, limitH, limitKey) {
  const [ctx, W, H] = fitCanvas(canvas);
  ctx.clearRect(0, 0, W, H);
  const size = Math.min(W, H) / n;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  cells.forEach((c, i) => {
    const x = (i % n) * size;
    const y = Math.floor(i / n) * size;
    if (!c) {
      ctx.fillStyle = '#10141d';
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      return;
    }
    ctx.fillStyle = mix(c.sunShare);
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    const dark = c.sunShare > 0.55;
    ctx.fillStyle = dark ? '#111' : '#e6ebf2';
    ctx.font = `600 ${Math.max(11, size * 0.24)}px system-ui, sans-serif`;
    ctx.fillText(`${Math.round(100 * c.sunShare)}%`, x + size / 2, y + size * 0.4);
    ctx.font = `${Math.max(9.5, size * 0.17)}px system-ui, sans-serif`;
    ctx.fillText(c.darkH > 0 ? fmtDuration(c.darkH) : 'no dark', x + size / 2, y + size * 0.7);
    if (limitH) {
      ctx.fillStyle = c[limitKey] <= limitH ? '#58d68d' : '#ff5c5c';
      ctx.fillRect(x + 1, y + size - 5, size - 2, 4);
    }
  });
  // The target is the middle cell.
  const mid = Math.floor(n / 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.strokeRect(mid * size + 1, mid * size + 1, size - 2, size - 2);
  return { size, n };
}
