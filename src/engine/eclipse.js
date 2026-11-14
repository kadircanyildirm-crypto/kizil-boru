// When the Earth passes in front of the Sun as seen from the Moon.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// From the Earth this is a lunar eclipse. From the lunar surface it is an eclipse
// of the Sun by the Earth, and a solar powered lander loses its power for hours.

/**
 * Fraction (0 to 1) of a small disc that is covered by another disc.
 * @param {number} r  radius of the disc that may be covered (the Sun), degrees
 * @param {number} R  radius of the covering disc (the Earth), degrees
 * @param {number} d  distance between the two centres, degrees
 */
export function coveredFraction(r, R, d) {
  if (d >= r + R) return 0;
  if (d <= R - r) return 1;
  if (d <= r - R) return (R * R) / (r * r);
  const a = r * r * Math.acos((d * d + r * r - R * R) / (2 * d * r));
  const b = R * R * Math.acos((d * d + R * R - r * r) / (2 * d * R));
  const c = 0.5 * Math.sqrt((-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R));
  return Math.min(1, Math.max(0, (a + b - c) / (Math.PI * r * r)));
}
