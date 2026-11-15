// The timeline: when is the Sun up, when is the Earth in view, when is neither.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { fitCanvas, fmtDayMonth, fmtDuration } from './format.js';

const C = {
  off: [27, 31, 41],
  sun: [255, 211, 77],
  earth: [77, 163, 255],
  gap: [255, 92, 92],
  text: '#93a0b4',
  strong: '#dfe6f0',
  grid: '#232a3a',
};

function mix(a, b, f) {
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return `rgb(${r},${g},${bl})`;
}

/** Paint one row of the timeline. Neighbouring columns of the same colour are drawn
 *  as one rectangle, so no seams show on screens with fractional pixel ratios. */
function paintRow(ctx, sc, row, x0, y, w, rowH) {
  let runStart = 0;
  let runColor = null;
  for (let px = 0; px <= w; px++) {
    let color = null;
    if (px < w) {
      const i0 = Math.floor((px / w) * (sc.n - 1));
      const i1 = Math.max(i0 + 1, Math.floor(((px + 1) / w) * (sc.n - 1)));
      let s = 0;
      for (let i = i0; i < i1; i++) s += row.value(i);
      color = mix(C.off, row.color, Math.round((s / (i1 - i0)) * 32) / 32);
    }
    if (color !== runColor) {
      if (runColor !== null) {
        ctx.fillStyle = runColor;
        ctx.fillRect(x0 + runStart, y, px - runStart, rowH);
      }
      runStart = px;
      runColor = color;
    }
  }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} sc       result of engine scan()
 * @param {object} sum      result of engine summarize()
 * @param {number} cursorT  unix seconds of the moment shown in the sky panorama
 * @returns geometry used to turn a click into a time
 */
export function drawTimeline(canvas, sc, sum, cursorT) {
  const [ctx, W, H] = fitCanvas(canvas);
  const padL = 110; // room for the longest row name, "No Sun, no Earth"
  const padR = 12;
  const padT = 22;
  const rowH = 24;
  const gapY = 9;
  const w = W - padL - padR;
  ctx.clearRect(0, 0, W, H);
  const X = (t) => padL + ((t - sc.t0) / (sc.t1 - sc.t0)) * w;

  const rows = [
    { label: 'Sun', color: C.sun, value: (i) => sc.sunFraction[i] },
    { label: 'Earth', color: C.earth, value: (i) => sc.earthUp[i] },
    { label: 'No Sun, no Earth', color: C.gap, value: (i) => (sc.sunUp[i] === 0 && sc.earthUp[i] === 0 ? 1 : 0) },
  ];
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  rows.forEach((row, r) => {
    const y = padT + r * (rowH + gapY);
    ctx.fillStyle = C.strong;
    ctx.textAlign = 'right';
    ctx.fillText(row.label, padL - 8, y + rowH / 2);
    paintRow(ctx, sc, row, padL, y, w, rowH);
  });

  // Mark the longest stretches, because those are the numbers that size a battery.
  const bracket = (iv, r, text) => {
    if (!iv || iv.hours <= 0) return;
    const y = padT + r * (rowH + gapY) - 4;
    const xa = X(iv.start);
    const xb = X(iv.end);
    ctx.strokeStyle = C.strong;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xa, y + 3);
    ctx.lineTo(xa, y);
    ctx.lineTo(xb, y);
    ctx.lineTo(xb, y + 3);
    ctx.stroke();
    ctx.fillStyle = C.strong;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const label = `${text} ${fmtDuration(iv.hours)}${iv.openEnd || iv.openStart ? ' or more' : ''}`;
    const half = ctx.measureText(label).width / 2 + 2;
    ctx.fillText(label, Math.min(Math.max((xa + xb) / 2, padL + half), padL + w - half), y - 8);
  };
  bracket(sum.longestDark, 0, 'longest darkness');
  bracket(sum.longestNeither, 2, 'longest gap');

  // Date axis.
  const days = (sc.t1 - sc.t0) / 86400;
  const stepDays = days <= 16 ? 1 : days <= 45 ? 2 : days <= 100 ? 7 : days <= 200 ? 14 : 30;
  const yAxis = padT + 3 * (rowH + gapY);
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let last = -1e9;
  for (let t = Math.ceil(sc.t0 / 86400) * 86400; t <= sc.t1; t += 86400) {
    const dayIndex = Math.round((t - Math.ceil(sc.t0 / 86400) * 86400) / 86400);
    if (dayIndex % stepDays !== 0) continue;
    const x = X(t);
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(x, padT - 2);
    ctx.lineTo(x, yAxis);
    ctx.stroke();
    if (x - last > 44) {
      ctx.fillStyle = C.text;
      ctx.fillText(fmtDayMonth(t), x, yAxis + 2);
      last = x;
    }
  }

  // Cursor: the moment shown in the panorama.
  if (cursorT >= sc.t0 && cursorT <= sc.t1) {
    const x = X(cursorT);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, padT - 6);
    ctx.lineTo(x, yAxis);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x - 5, padT - 12);
    ctx.lineTo(x + 5, padT - 12);
    ctx.lineTo(x, padT - 5);
    ctx.closePath();
    ctx.fill();
  }
  return { padL, w, t0: sc.t0, t1: sc.t1 };
}

/** Small strip used in the comparison table: three thin rows, no labels. */
export function drawMiniTimeline(canvas, sc) {
  const [ctx, W, H] = fitCanvas(canvas);
  ctx.clearRect(0, 0, W, H);
  const rowH = (H - 4) / 3;
  const rows = [
    { color: C.sun, value: (i) => sc.sunFraction[i] },
    { color: C.earth, value: (i) => sc.earthUp[i] },
    { color: C.gap, value: (i) => (sc.sunUp[i] === 0 && sc.earthUp[i] === 0 ? 1 : 0) },
  ];
  rows.forEach((row, r) => {
    paintRow(ctx, sc, row, 0, r * (rowH + 2), W, rowH);
  });
}
