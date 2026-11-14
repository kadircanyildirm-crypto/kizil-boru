// Small text helpers for the interface.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

/** 77.5 -> "3 d 5 h", 5.2 -> "5 h 12 min", 0.4 -> "24 min" */
export function fmtDuration(hours) {
  if (hours == null || !isFinite(hours)) return 'n/a';
  const totalMin = Math.round(hours * 60);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  return `${m} min`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** unix seconds -> "14 Nov 2026 15:30 UTC" */
export function fmtDate(tSec, withTime = true) {
  const d = new Date(tSec * 1000);
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  if (!withTime) return day;
  return `${day} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

/** unix seconds -> "14 Nov" */
export function fmtDayMonth(tSec) {
  const d = new Date(tSec * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** unix seconds -> value for an <input type="datetime-local">, read as UTC */
export function toInputValue(tSec) {
  return new Date(tSec * 1000).toISOString().slice(0, 16);
}

/** value of an <input type="datetime-local">, read as UTC -> unix seconds */
export function fromInputValue(str) {
  // Browsers turn almost any text into some date, so check the shape first.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(String(str))) return null;
  const t = Date.parse(str + (str.length <= 16 ? ':00Z' : 'Z'));
  return isNaN(t) ? null : t / 1000;
}

export function fmtDeg(x, digits = 1) {
  return `${x.toFixed(digits)}°`;
}

export function fmtPct(x) {
  return `${(100 * x).toFixed(x > 0.995 || x < 0.005 ? 1 : 0)}%`;
}

export function fmtLatLon(lat, lon) {
  const l = ((lon + 540) % 360) - 180;
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(l).toFixed(4)}° ${l >= 0 ? 'E' : 'W'}`;
}

/** Fit a canvas to its CSS size on high density screens. Returns [ctx, width, height] in CSS px. */
export function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [ctx, w, h];
}
