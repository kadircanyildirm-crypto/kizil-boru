// The site picker: shaded relief maps of the south polar region, with the
// forgiveness map on top. Click to choose a point.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { project, unproject } from '../engine/terrain.js';
import { fitCanvas } from './format.js';

const R_M = 1737400;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load ' + url));
    img.src = url;
  });
}

/** 0 red, 50 pale yellow, 100 blue (ColorBrewer RdYlBu, readable with red-green colour blindness). */
export function forgivenessColor(v) {
  // Night to sun: spots that survive few landing days are dark like the night, spots that survive
  // all of them glow like sunlight. Lightness only grows, so the order reads without colour vision.
  const stops = [
    [0, [24, 28, 66]],
    [25, [76, 40, 120]],
    [50, [168, 58, 110]],
    [75, [244, 128, 64]],
    [100, [255, 236, 150]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a, ca] = stops[i - 1];
      const [b, cb] = stops[i];
      const f = (v - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * f));
    }
  }
  return stops[stops.length - 1][1];
}

/** Worst value within `k` cells, so a landing anywhere nearby is covered. */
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
          const v = src[rr * n + cc];
          if (v < m) m = v;
        }
      }
      out[r * n + c] = m;
    }
  }
  return out;
}

export class MapView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} manifest  data/terrain/manifest.json
   * @param {string} baseUrl   folder of the relief pictures
   */
  constructor(canvas, manifest, baseUrl) {
    this.canvas = canvas;
    this.views = { cap: manifest.relief, pole: manifest.relief_pole };
    if (manifest.relief_mouton) this.views.mouton = manifest.relief_mouton;
    // A closer view on the 80 km square of the forgiveness map around the pole, cut from the pole picture.
    const p = manifest.relief_pole;
    this.views.near = { file: p.file, n: Math.round(84000 / p.pixel_m), pixel_m: p.pixel_m, x0: -42000, y0: 42000, from: 'pole' };
    this.images = {};
    this.view = 'near';
    this.model = null;
    /** forgiveness regions: { meta, data } */
    this.regions = [];
    this.layer = { show: false, index: 0, accuracy: 0 };
    this.cache = new Map();
    this.ready = Promise.all(
      Object.keys(this.views).map((k) => loadImage(baseUrl + this.views[k].file).then((img) => (this.images[k] = img))),
    );
  }

  bounds() {
    const v = this.views[this.view];
    return { x0: v.x0, y0: v.y0, span: v.n * v.pixel_m };
  }

  setView(name) {
    if (!this.views[name]) return;
    this.view = name;
    if (this.model) this.draw(this.model);
  }

  /** The closest view that shows a point well inside its edges. */
  viewFor(lat, lon) {
    const [x, y] = project(lat, lon);
    for (const name of ['mouton', 'near', 'pole', 'cap']) {
      const v = this.views[name];
      if (!v) continue;
      const span = v.n * v.pixel_m;
      const m = 0.06 * span;
      if (x > v.x0 + m && x < v.x0 + span - m && y < v.y0 - m && y > v.y0 - span + m) return name;
    }
    return 'cap';
  }

  /** Map coordinates and latitude, longitude under a pointer position. */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const b = this.bounds();
    const x = b.x0 + ((clientX - r.left) / r.width) * b.span;
    const y = b.y0 - ((clientY - r.top) / r.height) * b.span;
    return { ...unproject(x, y), x, y };
  }

  addRegion(meta, data) {
    this.regions.push({ meta, data });
    this.cache.clear();
  }

  setLayer(layer) {
    const next = { ...this.layer, ...layer };
    if (next.index !== this.layer.index || next.accuracy !== this.layer.accuracy) this.cache.clear();
    this.layer = next;
    if (this.model) this.draw(this.model);
  }

  /** The values of the chosen layer for a region, after the landing accuracy filter. */
  values(region) {
    const key = `${region.meta.region}|${this.layer.index}|${this.layer.accuracy}`;
    if (!this.cache.has(key)) {
      const n = region.meta.grid.n;
      const raw = region.data.subarray(this.layer.index * n * n, (this.layer.index + 1) * n * n);
      this.cache.set(key, minFilter(raw, n, this.layer.accuracy));
    }
    return this.cache.get(key);
  }

  /** Forgiveness at a map position, or null where there is no map. */
  valueAt(x, y) {
    for (const region of this.regions) {
      const g = region.meta.grid;
      const c = Math.floor((x - g.x0) / g.step_m);
      const r = Math.floor((g.y0 - y) / g.step_m);
      if (c < 0 || r < 0 || c >= g.n || r >= g.n) continue;
      const v = this.values(region)[r * g.n + c];
      return v === 255 ? null : v;
    }
    return null;
  }

  overlayImage(region) {
    const key = `img|${region.meta.region}|${this.layer.index}|${this.layer.accuracy}`;
    if (!this.cache.has(key)) {
      const n = region.meta.grid.n;
      const vals = this.values(region);
      const off = document.createElement('canvas');
      off.width = n;
      off.height = n;
      const ctx = off.getContext('2d');
      const img = ctx.createImageData(n, n);
      for (let i = 0; i < n * n; i++) {
        const v = vals[i];
        if (v === 255) continue;
        const [r, g, b] = forgivenessColor(v);
        img.data[4 * i] = r;
        img.data[4 * i + 1] = g;
        img.data[4 * i + 2] = b;
        img.data[4 * i + 3] = 205;
      }
      ctx.putImageData(img, 0, 0);
      this.cache.set(key, off);
    }
    return this.cache.get(key);
  }

  /**
   * @param {{sites: object[], selected: {lat:number, lon:number}|null}} model
   */
  draw(model) {
    this.model = model;
    const [ctx, W, H] = fitCanvas(this.canvas);
    const b = this.bounds();
    const X = (x) => ((x - b.x0) / b.span) * W;
    const Y = (y) => ((b.y0 - y) / b.span) * H;
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, W, H);
    const img = this.images[this.view];
    if (img) {
      ctx.imageSmoothingQuality = 'high';
      const v = this.views[this.view];
      if (v.from) {
        // Cut the view's square out of the larger picture it comes from.
        const s = this.views[v.from];
        const sx = (v.x0 - s.x0) / s.pixel_m;
        const sy = (s.y0 - v.y0) / s.pixel_m;
        const sw = (v.n * v.pixel_m) / s.pixel_m;
        ctx.drawImage(img, sx, sy, sw, sw, 0, 0, W, H);
      } else {
        ctx.drawImage(img, 0, 0, W, H);
      }
      ctx.fillStyle = 'rgba(6, 10, 22, 0.5)';
      ctx.fillRect(0, 0, W, H);
    }

    // The forgiveness map.
    if (this.layer.show) {
      for (const region of this.regions) {
        const g = region.meta.grid;
        const off = this.overlayImage(region);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, X(g.x0), Y(g.y0), (g.n * g.step_m / b.span) * W, (g.n * g.step_m / b.span) * H);
        ctx.strokeStyle = 'rgba(230, 235, 242, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(X(g.x0), Y(g.y0), (g.n * g.step_m / b.span) * W, (g.n * g.step_m / b.span) * H);
      }
    }

    // Latitude circles and meridians.
    const outline = (text, x, y) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 7, 13, 0.85)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = 'rgba(220, 232, 255, 0.95)';
      ctx.fillText(text, x, y);
    };
    ctx.font = '10.5px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const cx = b.x0 + b.span / 2;
    const cy = b.y0 - b.span / 2;
    const lonC = Math.atan2(cx, cy);
    const lats = this.view === 'cap' ? [-82, -84, -86, -88] : this.view === 'pole' ? [-88.5, -89, -89.5] : this.view === 'near' ? [-89, -89.5] : [-84, -84.5, -85, -85.5, -86];
    for (const lat of lats) {
      const rho = 2 * R_M * Math.tan((((90 + lat) / 2) * Math.PI) / 180);
      ctx.strokeStyle = 'rgba(170, 200, 255, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(X(0), Y(0), (rho / b.span) * W, 0, 6.2832);
      ctx.stroke();
      const lx = X(rho * Math.sin(lonC));
      const ly = Y(rho * Math.cos(lonC));
      if (lx > 0 && lx < W && ly > 0 && ly < H) {
        ctx.textAlign = 'left';
        outline(`${Math.abs(lat)}° S`, lx + 3, ly + 7);
      }
    }
    const every = this.view === 'mouton' ? 5 : 30;
    for (let lon = 0; lon < 360; lon += every) {
      const s = Math.sin((lon * Math.PI) / 180);
      const c = Math.cos((lon * Math.PI) / 180);
      ctx.strokeStyle = 'rgba(160, 190, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(0), Y(0));
      ctx.lineTo(X(3 * b.span * s), Y(3 * b.span * c));
      ctx.stroke();
      // Label where the meridian is near the outer part of the view.
      const rhoC = Math.hypot(cx, cy) + 0.42 * b.span;
      const px = X(rhoC * s);
      const py = Y(rhoC * c);
      if (px > 12 && px < W - 12 && py > 10 && py < H - 10) {
        const l = lon > 180 ? lon - 360 : lon;
        const name = l === 0 ? (this.view === 'mouton' ? '0°' : '0°, towards the Earth') : l === 180 ? '180°' : `${Math.abs(l)}° ${l > 0 ? 'E' : 'W'}`;
        ctx.textAlign = 'center';
        outline(name, px, py);
      }
    }

    // Listed sites.
    ctx.font = '11px system-ui, sans-serif';
    for (const s of model.sites) {
      const [x, y] = project(s.lat, s.lon);
      const px = X(x);
      const py = Y(y);
      if (px < 0 || px > W || py < 0 || py > H) continue;
      ctx.fillStyle = '#4da3ff';
      ctx.strokeStyle = '#04070d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, 6.2832);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = px > W - 130 ? 'right' : 'left';
      // The chosen site's name starts beyond the arms of its marker.
      const chosen = model.selected && Math.abs(model.selected.lat - s.lat) < 1e-6 && Math.abs(model.selected.lon - s.lon) < 1e-6;
      const gap = chosen ? 20 : 8;
      const tx = px + (px > W - 130 ? -gap : gap);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 7, 13, 0.85)';
      ctx.strokeText(s.name, tx, py);
      ctx.fillStyle = '#e6ebf2';
      ctx.fillText(s.name, tx, py);
    }

    // The point on screen.
    if (model.selected) {
      const [x, y] = project(model.selected.lat, model.selected.lon);
      const px = X(x);
      const py = Y(y);
      if (px >= 0 && px <= W && py >= 0 && py <= H) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, 6.2832);
        ctx.moveTo(px - 15, py);
        ctx.lineTo(px - 5, py);
        ctx.moveTo(px + 5, py);
        ctx.lineTo(px + 15, py);
        ctx.moveTo(px, py - 15);
        ctx.lineTo(px, py - 5);
        ctx.moveTo(px, py + 5);
        ctx.lineTo(px, py + 15);
        ctx.stroke();
      }
    }

    // Scale bar.
    const barKm = this.view === 'cap' ? 100 : this.view === 'pole' ? 25 : 10;
    const barPx = ((barKm * 1000) / b.span) * W;
    ctx.strokeStyle = '#e6ebf2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, H - 14);
    ctx.lineTo(12 + barPx, H - 14);
    ctx.stroke();
    ctx.textAlign = 'left';
    outline(`${barKm} km`, 12, H - 24);
  }
}
