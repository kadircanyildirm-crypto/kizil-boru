// The site picker: a shaded relief map of the south polar region. Click to choose a point.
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

export class MapView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} manifest  data/terrain/manifest.json
   * @param {string} baseUrl   folder of the relief pictures
   */
  constructor(canvas, manifest, baseUrl) {
    this.canvas = canvas;
    this.views = { cap: manifest.relief, pole: manifest.relief_pole };
    this.images = {};
    this.view = 'pole';
    this.model = null;
    this.ready = Promise.all(
      Object.keys(this.views).map((k) => loadImage(baseUrl + this.views[k].file).then((img) => (this.images[k] = img))),
    );
  }

  /** Metres from the pole to the edge of the picture. */
  half() {
    const v = this.views[this.view];
    return (v.n * v.pixel_m) / 2;
  }

  setView(name) {
    this.view = name;
    if (this.model) this.draw(this.model);
  }

  /** Pick the view that contains a point, preferring the closer one. */
  viewFor(lat, lon) {
    const [x, y] = project(lat, lon);
    const inner = (this.views.pole.n * this.views.pole.pixel_m) / 2;
    return Math.max(Math.abs(x), Math.abs(y)) < inner * 0.92 ? 'pole' : 'cap';
  }

  /** Latitude and longitude under a pointer position. */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const half = this.half();
    const x = ((clientX - r.left) / r.width) * 2 * half - half;
    const y = half - ((clientY - r.top) / r.height) * 2 * half;
    return unproject(x, y);
  }

  /**
   * @param {{sites: object[], selected: {lat:number, lon:number}|null}} model
   */
  draw(model) {
    this.model = model;
    const [ctx, W, H] = fitCanvas(this.canvas);
    const half = this.half();
    const X = (x) => ((x + half) / (2 * half)) * W;
    const Y = (y) => ((half - y) / (2 * half)) * H;
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, W, H);
    const img = this.images[this.view];
    if (img) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, W, H);
      // Tone the picture down so it sits in the dark page and labels stay readable.
      ctx.fillStyle = 'rgba(6, 10, 22, 0.5)';
      ctx.fillRect(0, 0, W, H);
    }

    // Latitude circles and meridians.
    ctx.font = '10.5px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    const lats = this.view === 'cap' ? [-82, -84, -86, -88] : [-88.5, -89, -89.5];
    for (const lat of lats) {
      const rho = 2 * R_M * Math.tan((((90 + lat) / 2) * Math.PI) / 180);
      ctx.strokeStyle = 'rgba(170, 200, 255, 0.4)';
      ctx.beginPath();
      ctx.arc(X(0), Y(0), (rho / (2 * half)) * W, 0, 6.2832);
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 7, 13, 0.8)';
      ctx.strokeText(`${Math.abs(lat)}° S`, X(0) + 3, Y(rho) + 7);
      ctx.lineWidth = 1;
      ctx.fillStyle = 'rgba(205, 222, 255, 0.95)';
      ctx.fillText(`${Math.abs(lat)}° S`, X(0) + 3, Y(rho) + 7);
    }
    const names = { 0: '0°, towards the Earth', 90: '90° E', 180: '180°', 270: '90° W' };
    for (let lon = 0; lon < 360; lon += 30) {
      const s = Math.sin((lon * Math.PI) / 180);
      const c = Math.cos((lon * Math.PI) / 180);
      ctx.strokeStyle = 'rgba(160, 190, 255, 0.16)';
      ctx.beginPath();
      ctx.moveTo(X(0), Y(0));
      ctx.lineTo(X(1.5 * half * s), Y(1.5 * half * c));
      ctx.stroke();
      if (names[lon]) {
        ctx.textAlign = lon === 90 ? 'right' : lon === 270 ? 'left' : 'center';
        const px = Math.min(W - 6, Math.max(6, X(0.94 * half * s)));
        const py = Math.min(H - 8, Math.max(9, Y(0.94 * half * c)));
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 7, 13, 0.8)';
        ctx.strokeText(names[lon], px, py);
        ctx.lineWidth = 1;
        ctx.fillStyle = 'rgba(225, 235, 255, 0.98)';
        ctx.fillText(names[lon], px, py);
      }
    }

    // Curated sites.
    ctx.font = '11px system-ui, sans-serif';
    for (const s of model.sites) {
      const [x, y] = project(s.lat, s.lon);
      if (Math.abs(x) > half || Math.abs(y) > half) continue;
      ctx.fillStyle = '#4da3ff';
      ctx.strokeStyle = '#04070d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(X(x), Y(y), 4, 0, 6.2832);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = X(x) > W - 130 ? 'right' : 'left';
      const tx = X(x) + (X(x) > W - 130 ? -8 : 8);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 7, 13, 0.85)';
      ctx.strokeText(s.name, tx, Y(y));
      ctx.fillStyle = '#e6ebf2';
      ctx.fillText(s.name, tx, Y(y));
    }

    // The point on screen.
    if (model.selected) {
      const [x, y] = project(model.selected.lat, model.selected.lon);
      if (Math.abs(x) <= half && Math.abs(y) <= half) {
        const px = X(x);
        const py = Y(y);
        ctx.strokeStyle = '#ffd34d';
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
    const barKm = this.view === 'cap' ? 100 : 25;
    const barPx = ((barKm * 1000) / (2 * half)) * W;
    ctx.strokeStyle = '#e6ebf2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, H - 14);
    ctx.lineTo(12 + barPx, H - 14);
    ctx.stroke();
    ctx.fillStyle = '#e6ebf2';
    ctx.textAlign = 'left';
    ctx.fillText(`${barKm} km`, 12, H - 24);
  }
}
