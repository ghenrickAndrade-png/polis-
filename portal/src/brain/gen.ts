/**
 * gen.ts — procedural fibre-brain generation by GROWTH / TRACTOGRAPHY.
 *
 * Pure TypeScript, no imports, deterministic for a seed (own PRNG + gradient noise, never Math.random).
 *
 *   1. a brain volume test: signed-distance fields composed of deformed ellipsoids (two hemispheres with a
 *      longitudinal fissure, temporal lobes under a Sylvian groove, cerebellum, stem)
 *   2. space-colonisation trees: roots at thalamus / stem top / midline, attractors in the cortical shell
 *   3. streamline tractography through a guide-direction field + curl noise, sliding along the shell
 *   4. shell strokes that slide along the surface following noise contours (gyrus-like wiggles) and fork
 *   5. hologram base: horizontal slice rings of cerebellum + stem broken into dashes
 *
 * Coordinates: +Y up, +Z anterior, X lateral. Everything fits in a sphere of radius ~1.
 */

// Region indices (mirror of REGION in contract.ts; BrainView.ts asserts they match at compile time).
export const R_FRONTAL = 0, R_CENTRAL = 1, R_PARIETAL = 2, R_OCCIPITAL = 3, R_TEMPORAL = 4, R_LIMBIC = 5, R_CEREBELLUM = 6;
export const REGIONS = 7;

// ------------------------------------------------------------------------------------------------
// Tunable generation constants
// ------------------------------------------------------------------------------------------------
export const GEN = {
  shellStrokes: 700,      // surface strokes (before forks)
  shellStepsMin: 5,       // shell stroke length in steps of 0.0155 (short gyrus-like strokes, a few long ones)
  shellStepsSpan: 22,
  shellForkProb: 0.34,    // chance a shell stroke spawns a Y fork
  rimTicks: 200,          // very short surface strokes (the beaded silhouette itself comes from the rim dots)
  shellKinkProb: 0.09,    // per-step chance of an abrupt elbow in a shell stroke
  deepShellStrokes: 80,   // strokes sliding on inner iso-shells (gives the cortex some thickness)
  midGreyShare: 0.5,      // share of fibres in the mid-grey tier (the rest: faint, plus a few bright)
  tractGrey: 0.7,         // grey scale of interior tracts / trees (inner arcs stay behind the cortex)
  attractors: 640,        // space-colonisation attraction points
  streamsAssoc: 60,       // front-back association streamlines
  streamsCallosal: 24,    // left-right callosal arcs
  streamsProjection: 34,  // stem -> cortex fans
  streamsCingulate: 14,   // limbic ring near the midline
  sliceStrokes: 110,      // faint horizontal slice dashes on the cerebrum
  whiskers: 80,           // faint horizontal "glitch" streaks at the silhouette
  rowSpacing: 0.0275,     // vertical spacing of the cerebellum / stem scan rows (~6 px at default zoom)
  dotsOnFibres: 600,
  dotsShell: 700,
  dotsRim: 1900,          // dots on the cortical surface: the beaded silhouette
  dotsHalo: 320,
  dotsBase: 600,
  // broken strokes: every fibre is drawn as runs with black gaps between them (in polyline samples)
  shellRunMin: 3, shellRunSpan: 6, shellGapMin: 2, shellGapSpan: 2,
  tractRunMin: 10, tractRunSpan: 24, tractGapMin: 1, tractGapSpan: 1,
  jagShell: 0.0065,       // sideways corner offset of the jagged shell strokes (world units; 1 px ~ 0.0048)
  beadShell: 0.3,         // chance of a bead (bright dot) at a shell run end
  beadTract: 0.18,
  limbicDepth: 0.15,      // tract runs deeper than this below the cortex may belong to the limbic core
  limbicShare: 0.65,
};

// ------------------------------------------------------------------------------------------------
// PRNG + gradient noise with analytic derivatives
// ------------------------------------------------------------------------------------------------
function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint16Array(512);
const GRX = new Float32Array(256), GRY = new Float32Array(256), GRZ = new Float32Array(256);
function initNoise(rng: () => number): void {
  const p = new Uint16Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) {
    const u = rng() * 2 - 1, a = rng() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    GRX[i] = r * Math.cos(a); GRY[i] = r * Math.sin(a); GRZ[i] = u;
  }
}
let nDx = 0, nDy = 0, nDz = 0;
/** Gradient noise in about [-0.7, 0.7]; writes the analytic gradient to nDx/nDy/nDz. */
function noiseD(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const wx = x - xi, wy = y - yi, wz = z - zi;
  const ux = wx * wx * wx * (wx * (wx * 6 - 15) + 10), uy = wy * wy * wy * (wy * (wy * 6 - 15) + 10), uz = wz * wz * wz * (wz * (wz * 6 - 15) + 10);
  const dux = 30 * wx * wx * (wx * (wx - 2) + 1), duy = 30 * wy * wy * (wy * (wy - 2) + 1), duz = 30 * wz * wz * (wz * (wz - 2) + 1);
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const AA = PERM[A] + Z, AB = PERM[A + 1] + Z, BA = PERM[B] + Z, BB = PERM[B + 1] + Z;
  const ia = PERM[AA] & 255, ib = PERM[BA] & 255, ic = PERM[AB] & 255, id = PERM[BB] & 255;
  const ie = PERM[AA + 1] & 255, jf = PERM[BA + 1] & 255, ig = PERM[AB + 1] & 255, ih = PERM[BB + 1] & 255;
  const ax = GRX[ia], ay = GRY[ia], az = GRZ[ia], bx = GRX[ib], by = GRY[ib], bz = GRZ[ib];
  const cx = GRX[ic], cy = GRY[ic], cz = GRZ[ic], dx = GRX[id], dy = GRY[id], dz = GRZ[id];
  const ex = GRX[ie], ey = GRY[ie], ez = GRZ[ie], fx = GRX[jf], fy = GRY[jf], fz = GRZ[jf];
  const gx = GRX[ig], gy = GRY[ig], gz = GRZ[ig], hx = GRX[ih], hy = GRY[ih], hz = GRZ[ih];
  const va = ax * wx + ay * wy + az * wz;
  const vb = bx * (wx - 1) + by * wy + bz * wz;
  const vc = cx * wx + cy * (wy - 1) + cz * wz;
  const vd = dx * (wx - 1) + dy * (wy - 1) + dz * wz;
  const ve = ex * wx + ey * wy + ez * (wz - 1);
  const vf = fx * (wx - 1) + fy * wy + fz * (wz - 1);
  const vg = gx * wx + gy * (wy - 1) + gz * (wz - 1);
  const vh = hx * (wx - 1) + hy * (wy - 1) + hz * (wz - 1);
  const k1 = vb - va, k2 = vc - va, k3 = ve - va, k4 = va - vb - vc + vd, k5 = va - vc - ve + vg, k6 = va - vb - ve + vf;
  const k7 = -va + vb + vc - vd + ve - vf - vg + vh;
  const lx0 = ax + ux * (bx - ax), lx1 = cx + ux * (dx - cx), lx2 = ex + ux * (fx - ex), lx3 = gx + ux * (hx - gx);
  const ly0 = ay + ux * (by - ay), ly1 = cy + ux * (dy - cy), ly2 = ey + ux * (fy - ey), ly3 = gy + ux * (hy - gy);
  const lz0 = az + ux * (bz - az), lz1 = cz + ux * (dz - cz), lz2 = ez + ux * (fz - ez), lz3 = gz + ux * (hz - gz);
  const mx0 = lx0 + uy * (lx1 - lx0), mx1 = lx2 + uy * (lx3 - lx2);
  const my0 = ly0 + uy * (ly1 - ly0), my1 = ly2 + uy * (ly3 - ly2);
  const mz0 = lz0 + uy * (lz1 - lz0), mz1 = lz2 + uy * (lz3 - lz2);
  nDx = mx0 + uz * (mx1 - mx0) + dux * (k1 + uy * k4 + uz * k6 + uy * uz * k7);
  nDy = my0 + uz * (my1 - my0) + duy * (k2 + uz * k5 + ux * k4 + uz * ux * k7);
  nDz = mz0 + uz * (mz1 - mz0) + duz * (k3 + ux * k6 + uy * k5 + ux * uy * k7);
  return va + ux * k1 + uy * k2 + uz * k3 + ux * uy * k4 + uy * uz * k5 + uz * ux * k6 + ux * uy * uz * k7;
}
let cvx = 0, cvy = 0, cvz = 0;
/** Divergence-free curl noise (unit-ish magnitude) written to cvx/cvy/cvz. */
function curlNoise(x: number, y: number, z: number, f: number): void {
  noiseD(x * f + 11.3, y * f + 3.7, z * f + 7.1); const ax = nDx, ay = nDy, az = nDz;
  noiseD(x * f + 41.9, y * f + 23.1, z * f + 57.3); const bx = nDx, by = nDy, bz = nDz;
  noiseD(x * f + 71.2, y * f + 91.4, z * f + 13.8); const cx = nDx, cy = nDy;
  cvx = cy - bz; cvy = az - cx; cvz = bx - ay;
  void ax; void by;
}

// ------------------------------------------------------------------------------------------------
// Brain volume (signed distance fields; negative inside)
// ------------------------------------------------------------------------------------------------
function ell(px: number, py: number, pz: number, rx: number, ry: number, rz: number): number {
  const qx = px / rx, qy = py / ry, qz = pz / rz;
  const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  const sx = qx / rx, sy = qy / ry, sz = qz / rz;
  const k1 = Math.sqrt(sx * sx + sy * sy + sz * sz);
  return k1 < 1e-7 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a: number, b: number, k: number): number { return -smin(-a, -b, k); }

// shape constants (right hemisphere; mirrored with |x|)
const TEMP_TILT = 0.15; // rad: temporal long axis dips towards the front
const TC = Math.cos(TEMP_TILT), TS = Math.sin(TEMP_TILT);
const FISSURE_HALF = 0.017;
const FISSURE_FLARE = 0.026;  // extra half-width of the fissure at the vertex
// Sylvian groove: capsule from front-low to back-high on the lateral surface
const SY0x = 0.71, SY0y = -0.235, SY0z = 0.66, SY1x = 0.82, SY1y = -0.03, SY1z = -0.2, SY_R = 0.052;
const SYdx = SY1x - SY0x, SYdy = SY1y - SY0y, SYdz = SY1z - SY0z, SYdd = SYdx * SYdx + SYdy * SYdy + SYdz * SYdz;

function sdTemporal(ax: number, y: number, z: number): number {
  const ty = y + 0.335, tz = z - 0.09;
  return ell(ax - 0.5, ty * TC + tz * TS, -ty * TS + tz * TC, 0.265, 0.215, 0.545);
}
/** Cerebrum: both hemispheres, fissure between them, temporal lobes under a Sylvian groove. */
export function sdCerebrum(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  // fronto-parietal body
  let d = ell(ax - 0.335, y - 0.085, z - 0.07, 0.445, 0.555, 0.91);
  // lower frontal fullness (blunt, tall frontal pole)
  d = smin(d, ell(ax - 0.3, y + 0.06, z - 0.5, 0.37, 0.37, 0.47), 0.1);
  // occipital lobe (sits lower than the frontal pole)
  d = smin(d, ell(ax - 0.27, y + 0.18, z + 0.56, 0.37, 0.43, 0.43), 0.1);
  // temporal lobe
  d = smin(d, sdTemporal(ax, y, z), 0.04);
  // lower medial fill: keeps the hemispheres' inferior medial edges flat against the midline, so end-on the
  // silhouette stays a round dome instead of two eggs
  d = smin(d, ell(ax - 0.12, y + 0.24, z - 0.02, 0.22, 0.2, 0.75), 0.08);
  // Sylvian groove
  const px = ax - SY0x, py = y - SY0y, pz = z - SY0z;
  let t = (px * SYdx + py * SYdy + pz * SYdz) / SYdd; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - SYdx * t, qy = py - SYdy * t, qz = pz - SYdz * t;
  d = smax(d, SY_R * (1 - 0.45 * t) - Math.sqrt(qx * qx + qy * qy + qz * qz), 0.035);
  // longitudinal fissure (rounded medial edges), opening into a V towards the vertex and the poles so it reads
  // as a notch end-on and as a dark seam from above
  const up = Math.min(1, Math.max(0, (y - 0.12) / 0.48)), pole = Math.min(1, Math.max(0, (Math.abs(z) - 0.55) / 0.37));
  const gap = FISSURE_HALF + FISSURE_FLARE * up * up * (3 - 2 * up) + 0.012 * pole * pole * (3 - 2 * pole);
  return smax(d, gap - ax, 0.07);
}
/** Cerebellum: two lobes + vermis, tucked under the occipital lobe and reaching forward under the temporal lobes. */
export function sdCerebellum(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const d = ell(ax - 0.27, y + 0.685, z + 0.405, 0.4, 0.235, 0.5);
  return smin(d, ell(ax, y + 0.675, z + 0.39, 0.21, 0.215, 0.45), 0.05);
}
const STEM_LEN = 0.8;
/** Stem: tapered column from the thalamus down, leaning back. */
export function sdStem(x: number, y: number, z: number): number {
  let t = (-0.26 - y) / STEM_LEN; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cz = -0.13 - 0.19 * t, cy = -0.26 - STEM_LEN * t;
  const r = 0.125 - 0.05 * t + 0.03 * Math.exp(-((t - 0.3) * (t - 0.3)) / 0.02);
  const dx = x, dy = y - cy, dz = (z - cz) * 0.92;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}
/** Volume the tracts may run in: hemispheres + a callosal/thalamic bridge across the midline + upper stem. */
function sdTract(x: number, y: number, z: number): number {
  let d = sdCerebrum(x, y, z);
  d = smin(d, ell(x, y + 0.03, z - 0.01, 0.2, 0.2, 0.5), 0.05);
  if (y < -0.1) d = smin(d, Math.max(sdStem(x, y, z), -0.7 - y), 0.04);
  return d;
}
/** Whole visible solid (for picking). */
export function sdBrain(x: number, y: number, z: number): number {
  return Math.min(sdCerebrum(x, y, z), sdCerebellum(x, y, z), sdStem(x, y, z));
}

let gnx = 0, gny = 0, gnz = 0;
const GE = 0.004;
function gradOf(f: (x: number, y: number, z: number) => number, x: number, y: number, z: number): void {
  const a = f(x + GE, y - GE, z - GE), b = f(x - GE, y - GE, z + GE), c = f(x - GE, y + GE, z - GE), d = f(x + GE, y + GE, z + GE);
  let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  gx /= l; gy /= l; gz /= l; gnx = gx; gny = gy; gnz = gz;
}

/** Anatomical region of a cerebral point. depth = distance below the surface (>= 0). No noise. */
export function regionAt(x: number, y: number, z: number, depth: number): number {
  const ax = Math.abs(x);
  // deep core + medial wall around the callosum => limbic
  if (depth > 0.27) return R_LIMBIC;
  if (ax < 0.1 && y < 0.3 && y > -0.3 && z > -0.55 && z < 0.6 && depth < 0.27) {
    const ring = (y - 0.0) * (y - 0.0) / (0.3 * 0.3) + (z - 0.02) * (z - 0.02) / (0.58 * 0.58);
    if (ring < 1) return R_LIMBIC;
  }
  return cortexAt(x, y, z);
}
/** Cortical lobe of a point (regionAt without the limbic core / medial ring). */
function cortexAt(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  if (z + 0.3 * y < -0.58) return R_OCCIPITAL;
  const sylY = SY0y + (SY0z - z) * 0.244;
  if (sdTemporal(ax, y, z) < 0.035 && y < sylY + 0.02) return R_TEMPORAL;
  if (y < Math.min(sylY, -0.15) && z < 0.3 && ax > 0.22) return R_TEMPORAL;
  const zc = -0.03 + 0.26 * (0.62 - y);
  if (z > zc + 0.135) return R_FRONTAL;
  if (z > zc - 0.135) return R_CENTRAL;
  return R_PARIETAL;
}

// ------------------------------------------------------------------------------------------------
// Fibre store + polyline utilities
// ------------------------------------------------------------------------------------------------
const K_TREE = 0, K_STREAM = 1, K_SHELL = 2, K_ROW = 3, K_SLICE = 4, K_WHISKER = 5;
/**
 * aB.z "pulse class" written per fibre: 1 cortical stroke, PULSE_TRACT interior tract / tree (both carry pulses; the
 * renderer tells them apart to give deep red tracts their own weight), 0.5 base scan row (slow pulses), 0.25 slice
 * streak, 0 glitch whisker.
 */
export const PULSE_TRACT = 0.875;
interface Fibre { pts: Float32Array; region: number; bright: number; width: number; kind: number; pulse: number; }

function chaikin(p: ArrayLike<number>): number[] {
  const n = p.length / 3;
  if (n < 3) return Array.from(p);
  const o: number[] = [p[0], p[1], p[2]];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 3, b = a + 3;
    o.push(p[a] * 0.75 + p[b] * 0.25, p[a + 1] * 0.75 + p[b + 1] * 0.25, p[a + 2] * 0.75 + p[b + 2] * 0.25);
    o.push(p[a] * 0.25 + p[b] * 0.75, p[a + 1] * 0.25 + p[b + 1] * 0.75, p[a + 2] * 0.25 + p[b + 2] * 0.75);
  }
  const l = (n - 1) * 3; o.push(p[l], p[l + 1], p[l + 2]);
  return o;
}
function polyLength(p: ArrayLike<number>): number {
  let L = 0;
  for (let i = 3; i < p.length; i += 3) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1]);
  return L;
}
/**
 * Hand-drawn look: re-draw a polyline as straight segments between corners taken every ~seg along its length,
 * each interior corner nudged sideways by up to jit (the reference fibres are jagged, not smooth splines).
 */
function angular(p: ArrayLike<number>, seg: number, jit: number, rng: () => number): number[] {
  const n = p.length / 3;
  const o: number[] = [p[0], p[1], p[2]];
  let acc = 0, next = seg * (0.6 + rng() * 0.8);
  for (let i = 1; i < n - 1; i++) {
    const a = i * 3;
    acc += Math.hypot(p[a] - p[a - 3], p[a + 1] - p[a - 2], p[a + 2] - p[a - 1]);
    if (acc < next) continue;
    acc = 0; next = seg * (0.6 + rng() * 0.8);
    // random offset with the along-fibre component removed
    let tx = p[a + 3] - p[a - 3], ty = p[a + 4] - p[a - 2], tz = p[a + 5] - p[a - 1];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let jx = rng() - 0.5, jy = rng() - 0.5, jz = rng() - 0.5;
    const jt = jx * tx + jy * ty + jz * tz; jx -= tx * jt; jy -= ty * jt; jz -= tz * jt;
    const jl = Math.hypot(jx, jy, jz) || 1, amp = jit * (0.4 + rng() * 0.6) / jl;
    o.push(p[a] + jx * amp, p[a + 1] + jy * amp, p[a + 2] + jz * amp);
  }
  const l = (n - 1) * 3; o.push(p[l], p[l + 1], p[l + 2]);
  return o;
}
/**
 * Jagged re-draw of a uniformly sampled polyline: straight runs between corners every 2-4 samples, each interior
 * corner pushed sideways by up to amp. Keeps the sample count and (roughly) the spacing.
 */
function jag(p: Float32Array, amp: number, rng: () => number): Float32Array {
  const m = p.length / 3;
  if (m < 4 || amp <= 0) return p;
  const o = new Float32Array(p.length);
  let a = 0, ax = p[0], ay = p[1], az = p[2];
  o[0] = ax; o[1] = ay; o[2] = az;
  while (a < m - 1) {
    let b = Math.min(m - 1, a + 2 + Math.floor(rng() * 3));
    if (m - 1 - b < 2) b = m - 1; // no stub at the end
    let bx = p[b * 3], by = p[b * 3 + 1], bz = p[b * 3 + 2];
    if (b < m - 1) {
      const i = b * 3;
      let tx = p[i + 3] - p[i - 3], ty = p[i + 4] - p[i - 2], tz = p[i + 5] - p[i - 1];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let jx = rng() - 0.5, jy = rng() - 0.5, jz = rng() - 0.5;
      const jt = jx * tx + jy * ty + jz * tz; jx -= tx * jt; jy -= ty * jt; jz -= tz * jt;
      const jl = Math.hypot(jx, jy, jz) || 1, s = (amp * (0.35 + rng() * 0.65)) / jl;
      bx += jx * s; by += jy * s; bz += jz * s;
    }
    for (let k = a + 1; k <= b; k++) {
      const t = (k - a) / (b - a);
      o[k * 3] = ax + (bx - ax) * t; o[k * 3 + 1] = ay + (by - ay) * t; o[k * 3 + 2] = az + (bz - az) * t;
    }
    a = b; ax = bx; ay = by; az = bz;
  }
  return o;
}
/** Uniform arc-length resampling with ~ds spacing (keeps endpoints). */
function resample(p: ArrayLike<number>, ds: number): Float32Array {
  const n = p.length / 3, L = polyLength(p);
  const m = Math.max(2, Math.round(L / ds) + 1);
  const o = new Float32Array(m * 3);
  let seg = 0, acc = 0, segLen = n > 1 ? Math.hypot(p[3] - p[0], p[4] - p[1], p[5] - p[2]) : 0;
  for (let i = 0; i < m; i++) {
    const target = (L * i) / (m - 1);
    while (seg < n - 2 && acc + segLen < target) { acc += segLen; seg++; const a = seg * 3; segLen = Math.hypot(p[a + 3] - p[a], p[a + 4] - p[a + 1], p[a + 5] - p[a + 2]); }
    const a = seg * 3, t = segLen > 1e-9 ? Math.min(1, Math.max(0, (target - acc) / segLen)) : 0;
    o[i * 3] = p[a] + (p[a + 3] - p[a]) * t; o[i * 3 + 1] = p[a + 1] + (p[a + 4] - p[a + 1]) * t; o[i * 3 + 2] = p[a + 2] + (p[a + 5] - p[a + 2]) * t;
  }
  return o;
}

// ------------------------------------------------------------------------------------------------
// Output
// ------------------------------------------------------------------------------------------------
export interface RegionAnchors { pos: Float32Array; nrm: Float32Array; count: number; }
export interface BrainGeometry {
  position: Float32Array;  // ribbon vertices (2 per polyline point)
  tangent: Float32Array;   // unit tangent
  aA: Float32Array;        // side*(1+seed), arc length s, fibre length, region + litRand
  aB: Float32Array;        // brightness, width px, pulse class
  index: Uint32Array;
  pointPos: Float32Array;
  pointA: Float32Array;    // size px, brightness, region + litRand, seed
  fibreCount: number;
  ribbonVertices: number;
  pointCount: number;
  /** per region: sorted litRand of every fibre (for litFibreCount) */
  regionLitRand: Float32Array[];
  anchors: RegionAnchors[];
  /** points on the outer surface of the whole brain (nearest / farthest point for RegionScreen.depth) */
  hull: Float32Array;
  counts: Record<string, number>;
  genMs: number;
}

export function generateBrain(seedIn: number): BrainGeometry {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rng = mulberry32((Math.floor(seedIn) | 0) * 2654435761 + 0x9e3779b9);
  initNoise(rng);
  const fibres: Fibre[] = [];
  const counts: Record<string, number> = {};
  const gauss = (): number => (rng() + rng() + rng() + rng() - 2) * 1.732;

  // ragged region lookup: domain-warped position + per-fibre jitter
  const raggedRegion = (x: number, y: number, z: number, depth: number, jit: number): number => {
    const w = 0.085;
    const wx = noiseD(x * 3.1 + 5.1, y * 3.1 + 9.3, z * 3.1 + 1.7) * w + noiseD(x * 9 + 2, y * 9 + 4, z * 9 + 8) * 0.035;
    const wy = noiseD(x * 3.1 + 31.4, y * 3.1 + 17.9, z * 3.1 + 44.2) * w;
    const wz = noiseD(x * 3.1 + 71.7, y * 3.1 + 63.2, z * 3.1 + 87.5) * w + noiseD(x * 9 + 12, y * 9 + 24, z * 9 + 38) * 0.035;
    return regionAt(x + wx + gauss() * jit, y + wy + gauss() * jit, z + wz + gauss() * jit, depth);
  };
  /**
   * Brightness tiers, like the reference: a mid-grey majority that carries the volume, a faint remainder
   * (depth / haze) and a small bright-white minority. pHi = share of bright ones, k scales the grey tiers.
   */
  const tier = (k: number, pHi: number): number => {
    const r = rng();
    if (r < pHi) return 0.6 + rng() * 0.35;
    if (r < pHi + GEN.midGreyShare) return k * (0.135 + 0.12 * rng());
    return k * (0.04 + 0.065 * rng());
  };

  // ============================================================================================
  // 1. Space-colonisation trees (core -> cortex, Y-branching)
  // ============================================================================================
  {
    const NA = GEN.attractors;
    const ax = new Float32Array(NA), ay = new Float32Array(NA), az = new Float32Array(NA);
    const alive = new Uint8Array(NA), nearest = new Int32Array(NA).fill(-1), nearD = new Float32Array(NA).fill(1e9);
    let na = 0, guard = 0;
    while (na < NA && guard++ < NA * 60) {
      const x = (rng() * 2 - 1) * 0.8, y = -0.64 + rng() * 1.29, z = -1.01 + rng() * 2.01;
      const d = sdCerebrum(x, y, z);
      const deep = rng() < 0.22;
      if (deep ? d < -0.13 && d > -0.36 : d < -0.012 && d > -0.13) { ax[na] = x; ay[na] = y; az[na] = z; alive[na] = 1; na++; }
    }
    // attractor grid
    const CS = 0.2, GXn = 9, GYn = 8, GZn = 11, gx0 = -0.9, gy0 = -0.75, gz0 = -1.1;
    const cellOf = (x: number, y: number, z: number): number => {
      const i = Math.min(GXn - 1, Math.max(0, Math.floor((x - gx0) / CS)));
      const j = Math.min(GYn - 1, Math.max(0, Math.floor((y - gy0) / CS)));
      const k = Math.min(GZn - 1, Math.max(0, Math.floor((z - gz0) / CS)));
      return (i * GYn + j) * GZn + k;
    };
    const cells: number[][] = [];
    for (let i = 0; i < GXn * GYn * GZn; i++) cells.push([]);
    for (let i = 0; i < na; i++) cells[cellOf(ax[i], ay[i], az[i])].push(i);

    const MAXN = 16000;
    const nx = new Float32Array(MAXN), ny = new Float32Array(MAXN), nz = new Float32Array(MAXN);
    const ndx = new Float32Array(MAXN), ndy = new Float32Array(MAXN), ndz = new Float32Array(MAXN);
    const parent = new Int32Array(MAXN).fill(-1), kids = new Uint8Array(MAXN);
    const ldx = new Float32Array(MAXN), ldy = new Float32Array(MAXN), ldz = new Float32Array(MAXN);
    const accX = new Float32Array(MAXN), accY = new Float32Array(MAXN), accZ = new Float32Array(MAXN), accN = new Uint16Array(MAXN);
    let nn = 0;
    const addNode = (x: number, y: number, z: number, p: number, dx: number, dy: number, dz: number): number => {
      nx[nn] = x; ny[nn] = y; nz[nn] = z; parent[nn] = p; ndx[nn] = dx; ndy[nn] = dy; ndz[nn] = dz;
      return nn++;
    };
    // roots: thalamus / internal capsule, stem top, and along the callosal midline
    for (const s of [-1, 1]) {
      addNode(s * 0.11, -0.12, -0.08, -1, s * 0.5, 0.8, 0);
      addNode(s * 0.15, -0.05, 0.06, -1, s * 0.6, 0.6, 0.4);
      addNode(s * 0.13, -0.08, -0.22, -1, s * 0.5, 0.5, -0.6);
      addNode(s * 0.06, -0.33, -0.17, -1, s * 0.3, 0.9, 0);
      addNode(s * 0.17, -0.2, 0.02, -1, s * 0.9, -0.3, 0.2);
      // callosal radiation roots just lateral of the midline (kept off the fissure so end-on views stay clean)
      for (const zz of [-0.4, -0.2, 0.0, 0.2, 0.4]) addNode(s * 0.1, 0.07 + 0.05 * Math.cos(zz * 3), zz + (rng() - 0.5) * 0.06, -1, s * 0.85, 0.45, zz);
    }
    const STEP = 0.034, KILL = 0.05;
    let newFrom = 0;
    for (let iter = 0; iter < 70 && nn < MAXN - 600; iter++) {
      const RI = iter < 8 ? 0.5 - iter * 0.028 : 0.27;
      const reach = Math.ceil(RI / CS);
      // new nodes claim / kill attractors
      for (let n = newFrom; n < nn; n++) {
        const ci = Math.floor((nx[n] - gx0) / CS), cj = Math.floor((ny[n] - gy0) / CS), ck = Math.floor((nz[n] - gz0) / CS);
        for (let i = Math.max(0, ci - reach); i <= Math.min(GXn - 1, ci + reach); i++)
          for (let j = Math.max(0, cj - reach); j <= Math.min(GYn - 1, cj + reach); j++)
            for (let k = Math.max(0, ck - reach); k <= Math.min(GZn - 1, ck + reach); k++) {
              const cell = cells[(i * GYn + j) * GZn + k];
              for (let q = 0; q < cell.length; q++) {
                const a = cell[q]; if (!alive[a]) continue;
                const dx = ax[a] - nx[n], dy = ay[a] - ny[n], dz = az[a] - nz[n];
                // do not let tracts jump the fissure
                if (ax[a] * nx[n] < 0 && ny[n] > 0.16) continue;
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (d < KILL) { alive[a] = 0; continue; }
                if (d < RI && d < nearD[a]) { nearD[a] = d; nearest[a] = n; }
              }
            }
      }
      newFrom = nn;
      accN.fill(0, 0, nn); accX.fill(0, 0, nn); accY.fill(0, 0, nn); accZ.fill(0, 0, nn);
      let any = false;
      for (let a = 0; a < na; a++) {
        if (!alive[a]) continue; const n = nearest[a]; if (n < 0) continue;
        const dx = ax[a] - nx[n], dy = ay[a] - ny[n], dz = az[a] - nz[n];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        accX[n] += dx / d; accY[n] += dy / d; accZ[n] += dz / d; accN[n]++; any = true;
      }
      if (!any) break;
      const lim = nn;
      for (let n = 0; n < lim; n++) {
        if (!accN[n] || kids[n] >= 3) continue;
        let dx = accX[n] / accN[n], dy = accY[n] / accN[n], dz = accZ[n] / accN[n];
        curlNoise(nx[n], ny[n], nz[n], 2.6);
        dx += ndx[n] * 0.45 + cvx * 0.22; dy += ndy[n] * 0.45 + cvy * 0.22; dz += ndz[n] * 0.45 + cvz * 0.22;
        let l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l < 1e-5) continue;
        dx /= l; dy /= l; dz /= l;
        if (kids[n] > 0 && dx * ldx[n] + dy * ldy[n] + dz * ldz[n] > 0.9) continue; // would duplicate the last child
        let px = nx[n] + dx * STEP, py = ny[n] + dy * STEP, pz = nz[n] + dz * STEP;
        const d = sdTract(px, py, pz);
        if (d > -0.012) { gradOf(sdTract, px, py, pz); px -= gnx * (d + 0.014); py -= gny * (d + 0.014); pz -= gnz * (d + 0.014); }
        ldx[n] = dx; ldy[n] = dy; ldz[n] = dz; kids[n]++;
        dx = px - nx[n]; dy = py - ny[n]; dz = pz - nz[n]; l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        addNode(px, py, pz, n, dx / l, dy / l, dz / l);
        if (nn >= MAXN - 2) break;
      }
      // attractors must re-evaluate against new nodes only (incremental), nothing else to do here
    }
    // tree -> polylines. height = longest path below a node
    const height = new Uint16Array(nn), mainKid = new Int32Array(nn).fill(-1), size = new Uint16Array(nn).fill(1);
    for (let n = nn - 1; n >= 0; n--) {
      const p = parent[n]; if (p < 0) continue;
      size[p] = Math.min(65000, size[p] + size[n]);
      if (mainKid[p] < 0 || height[n] + 1 > height[p]) { height[p] = height[n] + 1; mainKid[p] = n; }
    }
    let made = 0;
    for (let n = 0; n < nn; n++) {
      const p = parent[n];
      const isStart = p < 0 || mainKid[p] !== n;
      if (!isStart) continue;
      const raw: number[] = [];
      if (p >= 0) {
        const gp = parent[p];
        if (gp >= 0 && rng() < 0.5) raw.push(nx[gp], ny[gp], nz[gp]); // tangential departure for half of the forks
        raw.push(nx[p], ny[p], nz[p]);
      }
      let c = n, len = 0;
      while (c >= 0) { raw.push(nx[c], ny[c], nz[c]); c = mainKid[c]; len++; }
      if (len < 2 || (len < 4 && rng() < 0.55)) continue;
      // organic kinks
      for (let i = 3; i < raw.length - 3; i += 3) {
        const f = 6.5;
        raw[i] += noiseD(raw[i] * f + 3, raw[i + 1] * f, raw[i + 2] * f) * 0.022;
        raw[i + 1] += noiseD(raw[i] * f, raw[i + 1] * f + 13, raw[i + 2] * f) * 0.022;
        raw[i + 2] += noiseD(raw[i] * f, raw[i + 1] * f, raw[i + 2] * f + 29) * 0.022;
      }
      const pts = resample(rng() < 0.6 ? angular(raw, 0.06, 0.016, rng) : chaikin(raw), 0.024);
      // owned by the cortex the branch reaches (its outer end), never by the deep core it starts from
      const m = pts.length / 3, q = Math.min(m - 1, Math.floor(m * 0.9)) * 3;
      const dep = -sdCerebrum(pts[q], pts[q + 1], pts[q + 2]);
      const region = raggedRegion(pts[q], pts[q + 1], pts[q + 2], Math.min(0.2, Math.max(0, dep)), 0.03);
      const trunk = Math.min(1, size[n] / 40);
      fibres.push({ pts, region, bright: Math.min(1, tier(GEN.tractGrey, 0.02) + trunk * 0.04), width: 1.0 + rng() * 0.25 + trunk * 0.15, kind: K_TREE, pulse: PULSE_TRACT });
      made++;
    }
    counts.treeNodes = nn; counts.treeFibres = made;
  }

  // ============================================================================================
  // 2. Streamline tractography
  // ============================================================================================
  {
    const H = 0.026, WALL = 0.016;
    let fam = 0, sgn = 1, pcx = 0, pcy = 0, pcz = 0, wNoise = 0.5, ea = 0.9, eb = 0.5, nf = 2.2, uCurv = 1, uFan = 0;
    let fx = 0, fy = 0, fz = 0;
    const field = (x: number, y: number, z: number): void => {
      let gx = 0, gy = 0, gz = 0;
      if (fam === 0 || fam === 3) {
        // association / cingulate: circulate around a hemispheric pivot in the sagittal plane (C-shape)
        const dy = y - pcy, dz = z - pcz;
        gy = -dz / (ea * ea); gz = dy / (eb * eb);
        const l = Math.sqrt(gy * gy + gz * gz) || 1; gy /= l; gz /= l;
        gx = (pcx - x) * 0.15;
      } else if (fam === 1) {
        // callosal U-arc: crosses the midline level and rises into both hemispheres (y ~ c x^2), fanning
        // forwards / backwards with |x| like the forceps. Odd in x, so tracing backwards mirrors the forward half.
        gx = 1; gy = 2 * uCurv * x; gz = uFan * x;
        const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1; gx /= l; gy /= l; gz /= l;
      } else {
        // projection: radiate from the internal capsule
        gx = x - pcx; gy = y - pcy; gz = z - pcz;
        const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1; gx /= l; gy /= l; gz /= l;
      }
      curlNoise(x, y, z, nf);
      fx = gx + cvx * wNoise; fy = gy + cvy * wNoise; fz = gz + cvz * wNoise;
      const l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= l; fy /= l; fz /= l;
    };
    const half: number[] = [];
    let stopReason = 0;
    const trace = (x: number, y: number, z: number, dirSign: number, maxLen: number): void => {
      half.length = 0; stopReason = 0;
      let pvx = 0, pvy = 0, pvz = 0, has = false, len = 0, slide = 0;
      for (let i = 0; i < 140 && len < maxLen; i++) {
        field(x, y, z);
        let vx = fx * dirSign, vy = fy * dirSign, vz = fz * dirSign;
        field(x + vx * H * 0.5, y + vy * H * 0.5, z + vz * H * 0.5);
        vx = fx * dirSign; vy = fy * dirSign; vz = fz * dirSign;
        if (has) { // inertia keeps arcs sweeping
          vx = vx * 0.72 + pvx * 0.28; vy = vy * 0.72 + pvy * 0.28; vz = vz * 0.72 + pvz * 0.28;
          const l = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1; vx /= l; vy /= l; vz /= l;
        }
        let qx = x + vx * H, qy = y + vy * H, qz = z + vz * H;
        let d = sdTract(qx, qy, qz);
        if (d > -WALL) {
          gradOf(sdTract, qx, qy, qz);
          const vn = vx * gnx + vy * gny + vz * gnz;
          if (vn > 0) { vx -= gnx * vn; vy -= gny * vn; vz -= gnz * vn; }
          const l = Math.sqrt(vx * vx + vy * vy + vz * vz);
          if (l < 0.25) { stopReason = 1; break; }
          vx /= l; vy /= l; vz /= l;
          qx = x + vx * H; qy = y + vy * H; qz = z + vz * H;
          d = sdTract(qx, qy, qz);
          if (d > -WALL) { gradOf(sdTract, qx, qy, qz); qx -= gnx * (d + WALL); qy -= gny * (d + WALL); qz -= gnz * (d + WALL); }
          slide += H;
          if (slide > 0.42) { stopReason = 1; break; }
        }
        if (has && vx * pvx + vy * pvy + vz * pvz < 0.1) { stopReason = 2; break; }
        if (fam === 2 && dirSign < 0) {
          const dd = Math.hypot(qx - pcx, qy - pcy, qz - pcz);
          if (dd < 0.07) { stopReason = 3; half.push(qx, qy, qz); break; }
        }
        half.push(qx, qy, qz); len += H;
        x = qx; y = qy; z = qz; pvx = vx; pvy = vy; pvz = vz; has = true;
      }
    };
    const seedPoint = (shellBias: number, out: number[]): boolean => {
      for (let tries = 0; tries < 60; tries++) {
        const x = (rng() * 2 - 1) * 0.8, y = -0.64 + rng() * 1.29, z = -1.01 + rng() * 2.01;
        const d = sdCerebrum(x, y, z);
        if (d > -0.02) continue;
        if (d < -0.16 && rng() < shellBias) continue;
        out[0] = x; out[1] = y; out[2] = z; out[3] = -d; return true;
      }
      return false;
    };
    const sp: number[] = [0, 0, 0, 0];
    const plan: [number, number][] = [[0, GEN.streamsAssoc], [1, GEN.streamsCallosal], [2, GEN.streamsProjection], [3, GEN.streamsCingulate]];
    let made = 0;
    for (const [family, count] of plan) {
      for (let k = 0; k < count; k++) {
        fam = family;
        let lenF = 0.3, lenB = 0.3;
        if (family === 0) {
          if (!seedPoint(0.72, sp)) continue;
          sgn = sp[0] < 0 ? -1 : 1;
          pcx = sgn * (0.34 + gauss() * 0.06); pcy = -0.1 + gauss() * 0.1; pcz = -0.02 + gauss() * 0.14;
          ea = 0.9; eb = 0.5 + rng() * 0.12; wNoise = 0.45 + rng() * 0.5; nf = 1.9 + rng() * 1.2;
          const L = 0.3 + Math.pow(rng(), 1.8) * 1.2; lenF = L * (0.3 + rng() * 0.4); lenB = L - lenF;
        } else if (family === 1) {
          // seeded on the midline inside the callosum, an arch: higher over the body, lower at genu / splenium
          pcz = -0.42 + rng() * 0.86;
          pcy = 0.02 + 0.12 * (1 - (pcz / 0.48) * (pcz / 0.48)) + gauss() * 0.012;
          sp[0] = (rng() - 0.5) * 0.02; sp[1] = pcy; sp[2] = pcz;
          uCurv = 0.8 + rng() * 1.5; uFan = 1.3 * pcz + gauss() * 0.2;
          wNoise = 0.3 + rng() * 0.3; nf = 2.0 + rng();
          lenF = 0.4 + rng() * 0.65; lenB = 0.4 + rng() * 0.65;
        } else if (family === 2) {
          if (!seedPoint(0.6, sp)) continue;
          sgn = sp[0] < 0 ? -1 : 1;
          pcx = sgn * (0.15 + gauss() * 0.025); pcy = -0.1 + gauss() * 0.03; pcz = -0.06 + gauss() * 0.05;
          wNoise = 0.32 + rng() * 0.35; nf = 2.0 + rng() * 1.2;
          lenF = 0.15 + rng() * 0.45; lenB = 1.6;
        } else {
          // cingulate ring hugging the midline
          sgn = rng() < 0.5 ? -1 : 1;
          const a = rng() * Math.PI * 2, rr = 0.8 + rng() * 0.3;
          sp[0] = sgn * (0.05 + rng() * 0.14); sp[1] = -0.05 + Math.sin(a) * 0.23 * rr; sp[2] = 0.0 + Math.cos(a) * 0.45 * rr;
          if (sdTract(sp[0], sp[1], sp[2]) > -0.02) continue;
          pcx = sp[0]; pcy = -0.06; pcz = 0.0; ea = 0.5; eb = 0.27; wNoise = 0.22 + rng() * 0.22; nf = 2.4;
          const L = 0.4 + rng() * 1.1; lenF = L * 0.5; lenB = L * 0.5;
        }
        trace(sp[0], sp[1], sp[2], -1, lenB);
        const raw: number[] = [];
        if (family === 2 && stopReason === 3 && rng() < 0.5) {
          // fans rise from the top of the stem: a short root from the peduncle up to the internal capsule
          // (the stem itself is drawn only as scan-line dashes, so the root must not run down into it)
          raw.push(sgn * (0.035 + rng() * 0.03), -0.29 - rng() * 0.04, -0.17 + (rng() - 0.5) * 0.05);
        }
        for (let i = half.length - 3; i >= 0; i -= 3) raw.push(half[i], half[i + 1], half[i + 2]);
        raw.push(sp[0], sp[1], sp[2]);
        trace(sp[0], sp[1], sp[2], 1, lenF);
        for (let i = 0; i < half.length; i++) raw.push(half[i]);
        if (raw.length < 15) continue;
        const pts = resample(rng() < 0.75 ? angular(raw, 0.065, 0.018, rng) : chaikin(raw), 0.027);
        const m = pts.length / 3;
        let region: number;
        if (family === 1 || family === 3) region = R_LIMBIC;
        else {
          // owned by the cortex at one end (fans: the cortical end), so red zones reach inward along their arcs
          const q = (family === 2 ? Math.min(m - 1, Math.floor(m * 0.85)) : (rng() < 0.5 ? Math.floor(m * 0.12) : Math.floor(m * 0.88))) * 3;
          const dep = Math.max(0, -sdCerebrum(pts[q], pts[q + 1], pts[q + 2]));
          region = raggedRegion(pts[q], pts[q + 1], pts[q + 2], Math.min(dep, 0.2), 0.035);
        }
        // a share of callosal arcs is owned by the cortex they end in (red zones reach inward, like the reference)
        if (family === 1 && rng() < 0.55) {
          const q = (rng() < 0.5 ? 0 : m - 1) * 3;
          region = raggedRegion(pts[q], pts[q + 1], pts[q + 2], 0.05, 0.03);
        }
        fibres.push({ pts, region, bright: tier(GEN.tractGrey, 0.03), width: 1.0 + rng() * 0.3, kind: K_STREAM, pulse: PULSE_TRACT });
        made++;
      }
    }
    counts.streamFibres = made;
  }

  // ============================================================================================
  // 3. Shell strokes: slide along the cortical surface following noise contours; fork
  // ============================================================================================
  const anchorPos: number[][] = [], anchorNrm: number[][] = [];
  for (let r = 0; r < REGIONS; r++) { anchorPos.push([]); anchorNrm.push([]); }
  const surfPts: number[] = []; // xyz + normal of accepted surface seeds (for dots / whiskers)
  {
    const HS = 0.0155;
    const stroke: number[] = [];
    /** mode 0: noise contour, mode 1: horizontal slice. Returns points in `stroke`. */
    const traceShell = (x: number, y: number, z: number, level: number, steps: number, mode: number, nfreq: number, ox: number, oy: number, oz: number,
      tx0: number, ty0: number, tz0: number, hasDir: boolean, bump: number): void => {
      stroke.length = 0;
      let tx = tx0, ty = ty0, tz = tz0, has = hasDir;
      for (let i = 0; i <= steps; i++) {
        // re-project onto the iso-shell
        let d = sdCerebrum(x, y, z);
        gradOf(sdCerebrum, x, y, z);
        x -= gnx * (d - level); y -= gny * (d - level); z -= gnz * (d - level);
        if (i === 0) { d = sdCerebrum(x, y, z); gradOf(sdCerebrum, x, y, z); x -= gnx * (d - level); y -= gny * (d - level); z -= gnz * (d - level); }
        const nx = gnx, ny = gny, nz = gnz;
        const b = bump > 0 ? noiseD(x * 7.5 + 1.3, y * 7.5 + 8.1, z * 7.5 + 4.4) * bump : 0;
        stroke.push(x + nx * b, y + ny * b, z + nz * b);
        let ux: number, uy: number, uz: number;
        if (mode === 1) { ux = -nz; uy = 0; uz = nx; }
        else {
          noiseD(x * nfreq + ox, y * nfreq + oy, z * nfreq + oz);
          ux = ny * nDz - nz * nDy; uy = nz * nDx - nx * nDz; uz = nx * nDy - ny * nDx;
        }
        let l = Math.sqrt(ux * ux + uy * uy + uz * uz);
        if (l < 1e-6) { if (!has) break; ux = tx; uy = ty; uz = tz; l = 1; }
        ux /= l; uy /= l; uz /= l;
        if (has) {
          if (ux * tx + uy * ty + uz * tz < 0) { ux = -ux; uy = -uy; uz = -uz; }
          const k = i < 4 && hasDir ? 0.25 + i * 0.12 : 0.62;
          ux = ux * k + tx * (1 - k); uy = uy * k + ty * (1 - k); uz = uz * k + tz * (1 - k);
          // keep tangent to the surface
          const dn = ux * nx + uy * ny + uz * nz; ux -= nx * dn; uy -= ny * dn; uz -= nz * dn;
          l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; ux /= l; uy /= l; uz /= l;
        }
        if (mode === 0 && i > 2 && i < steps - 2 && rng() < GEN.shellKinkProb) {
          // kink: abrupt turn about the normal, then follow another contour family
          const ang = (0.7 + rng() * 0.8) * (rng() < 0.5 ? -1 : 1), ca = Math.cos(ang), sa = Math.sin(ang);
          const kx = ny * uz - nz * uy, ky = nz * ux - nx * uz, kz = nx * uy - ny * ux;
          ux = ux * ca + kx * sa; uy = uy * ca + ky * sa; uz = uz * ca + kz * sa;
          ox += 37.1; oy += 11.7; oz += 53.9;
        }
        tx = ux; ty = uy; tz = uz; has = true;
        x += tx * HS; y += ty * HS; z += tz * HS;
      }
    };
    const surfSeed = (out: number[]): boolean => {
      for (let tries = 0; tries < 80; tries++) {
        const x = (rng() * 2 - 1) * 0.81, y = -0.66 + rng() * 1.31, z = -1.02 + rng() * 2.03;
        const d = sdCerebrum(x, y, z);
        if (d > 0.05 || d < -0.05) continue;
        // thin out the medial walls so the fissure stays readable
        if (Math.abs(x) < 0.07 && rng() < 0.55) continue;
        out[0] = x; out[1] = y; out[2] = z; return true;
      }
      return false;
    };
    const sp: number[] = [0, 0, 0];
    let made = 0, forks = 0;
    const addStroke = (level: number, isFork: boolean, bright: number, width: number, kind: number): Float32Array | null => {
      if (stroke.length < 12) return null;
      // shell strokes are jagged (straight runs between nudged corners), like the reference's hand-drawn strokes
      const pts = kind === K_SHELL ? jag(resample(stroke, 0.017), GEN.jagShell, rng) : resample(stroke, 0.017);
      const m = pts.length / 3, q = Math.floor(m / 2) * 3;
      let region = kind === K_SLICE
        ? raggedRegion(pts[q], pts[q + 1], pts[q + 2], -level, 0.02)
        : raggedRegion(pts[q], pts[q + 1], pts[q + 2], -level, 0.03);
      // the medial walls are seen edge-on from the front / back: if they all belonged to the limbic core its red
      // would gather in a midline column. Most go to the lobe they lie in; the core owns the deep tract runs instead
      if (region === R_LIMBIC && kind === K_SHELL && rng() < 0.85) region = cortexAt(pts[q], pts[q + 1], pts[q + 2]);
      fibres.push({ pts, region, bright, width, kind, pulse: kind === K_SLICE ? 0.25 : 1 });
      if (!isFork && kind === K_SHELL && level > -0.02) {
        gradOf(sdCerebrum, pts[q], pts[q + 1], pts[q + 2]);
        anchorPos[region].push(pts[q], pts[q + 1], pts[q + 2]); anchorNrm[region].push(gnx, gny, gnz);
        surfPts.push(pts[q], pts[q + 1], pts[q + 2], gnx, gny, gnz);
      }
      return pts;
    };
    const total = GEN.shellStrokes + GEN.deepShellStrokes;
    for (let k = 0; k < total; k++) {
      if (!surfSeed(sp)) continue;
      const deepLayer = k >= GEN.shellStrokes;
      const level = deepLayer ? -(0.03 + rng() * 0.11) : -(0.003 + Math.abs(gauss()) * 0.012);
      const shared = rng() < 0.45;
      const nfreq = 1.1 + rng() * 1.7;
      const ox = shared ? 17.3 : rng() * 100, oy = shared ? 5.9 : rng() * 100, oz = shared ? 29.1 : rng() * 100;
      const steps = Math.floor(GEN.shellStepsMin + Math.pow(rng(), 1.7) * GEN.shellStepsSpan);
      traceShell(sp[0], sp[1], sp[2], level, steps, 0, nfreq, ox, oy, oz, 0, 0, 0, false, deepLayer ? 0.006 : 0.012);
      const bright = deepLayer ? tier(0.6, 0.01) : tier(1, 0.04);
      const pts = addStroke(level, false, bright, 0.95 + rng() * 0.35, K_SHELL);
      if (!pts) continue;
      made++;
      // Y fork: leave the parent stroke at an angle, then relax into another contour family
      let fprob = GEN.shellForkProb;
      let src = pts;
      while (rng() < fprob) {
        const m = src.length / 3; if (m < 5) break;
        const i = (1 + Math.floor(rng() * (m - 2))) * 3;
        const px = src[i], py = src[i + 1], pz = src[i + 2];
        let tx = src[i + 3] - src[i - 3], ty = src[i + 4] - src[i - 2], tz = src[i + 5] - src[i - 1];
        if (rng() < 0.5) { tx = -tx; ty = -ty; tz = -tz; }
        gradOf(sdCerebrum, px, py, pz);
        // rotate the tangent about the normal by 30-65 deg
        const ang = (0.5 + rng() * 0.65) * (rng() < 0.5 ? -1 : 1), ca = Math.cos(ang), sa = Math.sin(ang);
        const cxp = gny * tz - gnz * ty, cyp = gnz * tx - gnx * tz, czp = gnx * ty - gny * tx;
        let rx = tx * ca + cxp * sa, ry = ty * ca + cyp * sa, rz = tz * ca + czp * sa;
        const l = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1; rx /= l; ry /= l; rz /= l;
        traceShell(px, py, pz, level, Math.floor(4 + rng() * 11), 0, nfreq, rng() * 100, rng() * 100, rng() * 100, rx, ry, rz, true, deepLayer ? 0.006 : 0.012);
        // start exactly on the parent so the junction is closed
        stroke[0] = px; stroke[1] = py; stroke[2] = pz;
        const fp = addStroke(level, true, Math.min(1, bright * (0.75 + rng() * 0.5)), 0.95 + rng() * 0.3, K_SHELL);
        if (!fp) break;
        forks++; src = fp; fprob *= 0.45;
      }
    }
    counts.shellFibres = made; counts.shellForks = forks;

    // rim ticks: very short strokes just under the surface. Edge-on at the silhouette they pile up into the
    // ragged, beaded contour of the reference; face-on they read as short broken dashes
    let ticks = 0;
    for (let k = 0; k < GEN.rimTicks; k++) {
      if (!surfSeed(sp)) continue;
      const level = -(0.002 + rng() * 0.012);
      traceShell(sp[0], sp[1], sp[2], level, 3 + Math.floor(rng() * 4), 0, 2 + rng() * 2, rng() * 100, rng() * 100, rng() * 100, 0, 0, 0, false, 0.008);
      if (addStroke(level, true, tier(1, 0.05), 0.95 + rng() * 0.4, K_SHELL)) ticks++;
    }
    counts.rimTicks = ticks;

    // faint horizontal slice dashes on the lower cerebrum (hologram scan feel)
    let slices = 0;
    for (let k = 0; k < GEN.sliceStrokes; k++) {
      if (!surfSeed(sp)) continue;
      const row = Math.round((-0.52 + rng() * 0.8) / (GEN.rowSpacing * 1.5)) * GEN.rowSpacing * 1.5;
      if (Math.abs(sp[0]) < 0.08) continue;
      traceShell(sp[0], row, sp[2], -0.004, Math.floor(16 + rng() * 44), 1, 0, 0, 0, 0, 0, 0, 0, false, 0);
      // keep exactly horizontal
      for (let i = 1; i < stroke.length; i += 3) stroke[i] = row;
      if (addStroke(-0.004, false, 0.03 + rng() * 0.05, 0.85 + rng() * 0.2, K_SLICE)) slices++;
    }
    counts.sliceFibres = slices;
  }

  // glitch whiskers: faint radial horizontal segments; they only read as streaks at the silhouette
  {
    let made = 0;
    const ns = surfPts.length / 6;
    for (let k = 0; k < GEN.whiskers * 6 && made < GEN.whiskers && ns > 0; k++) {
      const i = Math.floor(rng() * ns) * 6;
      const x = surfPts[i], y = surfPts[i + 1], z = surfPts[i + 2];
      if (y < -0.36 || y > 0.24 || Math.abs(x) < 0.1) continue;
      let hx = surfPts[i + 3], hz = surfPts[i + 5];
      const l = Math.hypot(hx, hz); if (l < 0.5) continue;
      hx /= l; hz /= l;
      const yy = Math.round(y / GEN.rowSpacing) * GEN.rowSpacing;
      const a = -0.01, b = 0.04 + rng() * 0.1;
      const pts = new Float32Array([x + hx * a, yy, z + hz * a, x + hx * (a + b) * 0.5, yy, z + hz * (a + b) * 0.5, x + hx * b, yy, z + hz * b]);
      fibres.push({ pts, region: raggedRegion(x, y, z, 0, 0.02), bright: 0.04 + rng() * 0.06, width: 0.8, kind: K_WHISKER, pulse: 0 });
      made++;
    }
    counts.whiskers = made;
  }

  // ============================================================================================
  // 4. Hologram base: horizontal slice rings of cerebellum + stem, broken into dashes
  // ============================================================================================
  const basePts: number[] = []; // xyz of ring points for dots
  {
    let rows = 0, dashes = 0;
    const ring = (f: (x: number, y: number, z: number) => number, cx: number, y: number, cz: number, scale: number, cover: number, bmin: number, bspan: number, fade: number): void => {
      if (f(cx, y, cz) > -0.01) return;
      const N = 120;
      const rx = new Float32Array(N + 1), rz = new Float32Array(N + 1);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        let lo = 0, hi = 1.0;
        for (let it = 0; it < 14; it++) { const mid = (lo + hi) * 0.5; if (f(cx + ca * mid, y, cz + sa * mid) < 0) lo = mid; else hi = mid; }
        rx[i] = cx + ca * lo * scale; rz[i] = cz + sa * lo * scale;
      }
      rx[N] = rx[0]; rz[N] = rz[0];
      let per = 0;
      for (let i = 0; i < N; i++) per += Math.hypot(rx[i + 1] - rx[i], rz[i + 1] - rz[i]);
      const stepLen = Math.max(1e-4, per / N);
      let i = Math.floor(rng() * 6);
      const end = N + i;
      while (i < end) {
        // dash length in ring samples
        const dl = Math.max(2, Math.floor((0.05 + Math.pow(rng(), 1.2) * 0.38) / stepLen));
        const j = Math.min(end, i + dl);
        if (rng() < cover && j - i >= 2) {
          const raw: number[] = [];
          for (let q = i; q <= j; q++) { const w = q % N; raw.push(rx[w], y, rz[w]); if (rng() < 0.015) basePts.push(rx[w], y, rz[w]); }
          const pts = resample(raw, 0.03);
          const hi2 = rng() < 0.05;
          fibres.push({ pts, region: R_CEREBELLUM, bright: (hi2 ? 0.45 + rng() * 0.3 : bmin + rng() * bspan) * fade, width: 0.9 + rng() * 0.25, kind: K_ROW, pulse: 0.5 });
          dashes++;
        }
        i = j + 1 + Math.floor((rng() * 0.05 * (1.3 - cover) * 4) / stepLen);
      }
    };
    const RS = GEN.rowSpacing;
    // cerebellum rows: a wide block, like the reference's scan slab. Each row is the outline of the cerebellum
    // together with the underside of the occipital / temporal lobes above it (a rounded slab: widest at the top,
    // narrowing downwards), drawn as long, nearly continuous dashes of even brightness with beads on them
    const NS = 160;
    const sx = new Float32Array(NS + 1), sz = new Float32Array(NS + 1);
    const Y_TOP = -0.47, Y_BOT = -0.87;
    for (let y = Y_TOP; y > Y_BOT - 1e-6; y -= RS) {
      const t = (Y_TOP - y) / (Y_TOP - Y_BOT);
      const hx = 0.64 - 0.17 * t * t, hz = 0.52 - 0.13 * t * t, zc = -0.34 - 0.04 * t, e = 2 / 2.4;
      for (let i = 0; i < NS; i++) {
        const a = (i / NS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        sx[i] = hx * Math.sign(ca) * Math.pow(Math.abs(ca), e);
        sz[i] = zc + hz * Math.sign(sa) * Math.pow(Math.abs(sa), e);
      }
      sx[NS] = sx[0]; sz[NS] = sz[0];
      let per = 0;
      for (let i = 0; i < NS; i++) per += Math.hypot(sx[i + 1] - sx[i], sz[i + 1] - sz[i]);
      const stepLen = per / NS, edge = t > 0.9;
      let i = Math.floor(rng() * 8);
      const end = NS + i;
      while (i < end) {
        const j = Math.min(end, i + Math.max(3, Math.round((0.16 + rng() * 0.42) / stepLen)));
        if (rng() < 0.95) {
          const raw: number[] = [];
          for (let q = i; q <= j; q++) {
            const w = q % NS; raw.push(sx[w], y, sz[w]);
            if (rng() < (edge ? 0.1 : 0.04)) basePts.push(sx[w], y, sz[w]);
          }
          const hi = rng() < 0.03;
          fibres.push({ pts: resample(raw, 0.03), region: R_CEREBELLUM, bright: hi ? 0.45 + rng() * 0.3 : (edge ? 0.2 : 0.15) + rng() * 0.08, width: 0.9 + rng() * 0.2, kind: K_ROW, pulse: 0.5 });
          dashes++;
        }
        i = j + Math.max(1, Math.round((0.008 + rng() * 0.03) / stepLen));
      }
      rows++;
    }
    // stem rows: a narrow column of short dashes below the block that tapers and fades out (ref_010)
    for (let y = -0.84; y > -1.1; y -= RS) {
      const t = (-0.26 - y) / STEM_LEN;
      const fade = y > -0.9 ? 0.85 : Math.max(0, 1 - (-0.9 - y) / 0.2) * 0.8 + 0.06;
      ring(sdStem, 0, y, -0.13 - 0.19 * t, 1, 0.7, 0.11, 0.2, fade);
      if (y < Y_BOT) rows++;
    }
    counts.baseRows = rows; counts.baseDashes = dashes;
    // cerebellum anchors (surface points with normals)
    for (let i = 0; i < 60; i++) {
      const a = rng() * Math.PI * 2, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u);
      let x = Math.cos(a) * r * 0.5, y = -0.685 + u * 0.17, z = -0.405 + Math.sin(a) * r * 0.42;
      for (let it = 0; it < 5; it++) { const d = sdCerebellum(x, y, z); gradOf(sdCerebellum, x, y, z); x -= gnx * d; y -= gny * d; z -= gnz * d; }
      if (y > -0.62) continue;
      anchorPos[R_CEREBELLUM].push(x, y, z); anchorNrm[R_CEREBELLUM].push(gnx, gny, gnz);
    }
  }

  // ============================================================================================
  // 5. Assemble ribbon mesh. Cortical strokes and tracts are drawn BROKEN: runs of a few samples separated by
  //    black gaps (short beaded strokes, like the reference), with a bead (bright dot) at some run ends. All runs of
  //    a fibre share its seed, lit rank and arc-length coordinates, so pulses still travel the whole fibre. A tract
  //    run deep in the white matter may belong to the limbic core, which spreads the core's red through the volume
  //    instead of stacking it on the midline.
  // ============================================================================================
  const dp: number[] = [], da: number[] = [];
  const pushDot = (x: number, y: number, z: number, size: number, bright: number, region: number, litRand: number): void => {
    dp.push(x, y, z); da.push(size, bright, region + litRand, rng());
  };
  const runF: number[] = [], runA: number[] = [], runB: number[] = [], runR: number[] = [];
  const litLists: number[][] = []; for (let r = 0; r < REGIONS; r++) litLists.push([]);
  const fibreLit = new Float32Array(fibres.length), fibreSeed = new Float32Array(fibres.length);
  let totalPts = 0, totalSegs = 0;
  for (let fi = 0; fi < fibres.length; fi++) {
    const f = fibres[fi], p = f.pts, m = p.length / 3;
    const seed = rng() * 0.999, litRand = rng() * 0.998;
    fibreSeed[fi] = seed; fibreLit[fi] = litRand;
    const shell = f.kind === K_SHELL, tract = f.kind === K_TREE || f.kind === K_STREAM;
    let mask = 0;
    const addRun = (a: number, b: number, region: number): void => {
      runF.push(fi); runA.push(a); runB.push(b); runR.push(region);
      totalPts += b - a + 1; totalSegs += b - a; mask |= 1 << region;
    };
    if ((!shell && !tract) || m < 5) addRun(0, m - 1, f.region);
    else {
      const rMin = shell ? GEN.shellRunMin : GEN.tractRunMin, rSpan = shell ? GEN.shellRunSpan : GEN.tractRunSpan;
      const gMin = shell ? GEN.shellGapMin : GEN.tractGapMin, gSpan = shell ? GEN.shellGapSpan : GEN.tractGapSpan;
      let a = rng() < 0.5 ? 0 : Math.floor(rng() * (gMin + gSpan + 1));
      while (a < m - 2) {
        let b = Math.min(m - 1, a + rMin + Math.floor(rng() * (rSpan + 1)));
        if (m - 1 - b < 3) b = m - 1;
        let region = f.region;
        if (tract) {
          const c = ((a + b) >> 1) * 3;
          if (-sdCerebrum(p[c], p[c + 1], p[c + 2]) > GEN.limbicDepth && rng() < GEN.limbicShare) {
            region = R_LIMBIC;
            // the core's red reads as short strokes scattered through the white matter (like the reference end-on)
            b = Math.min(b, a + 4 + Math.floor(rng() * 8));
          }
        }
        addRun(a, b, region);
        if (rng() < (shell ? GEN.beadShell : GEN.beadTract)) {
          const e = (rng() < 0.5 ? a : b) * 3;
          pushDot(p[e], p[e + 1], p[e + 2], 1.2 + rng() * 0.9, Math.min(0.85, 0.12 + f.bright * 1.5 + rng() * 0.15), region, litRand);
        }
        a = b + gMin + Math.floor(rng() * (gSpan + 1));
      }
    }
    // a fibre counts once per region it has runs in (litFibreCount <= fibreCount always)
    for (let r = 0; r < REGIONS; r++) if (mask & (1 << r)) litLists[r].push(litRand);
  }
  const NV = totalPts * 2;
  const position = new Float32Array(NV * 3), tangent = new Float32Array(NV * 3), aA = new Float32Array(NV * 4), aB = new Float32Array(NV * 3);
  const index = new Uint32Array(totalSegs * 6);
  let v = 0, ii = 0;
  {
    let arc = new Float32Array(0), arcOf = -1, L = 0;
    for (let k = 0; k < runF.length; k++) {
      const fi = runF[k], f = fibres[fi], p = f.pts, m = p.length / 3;
      if (arcOf !== fi) {
        // arc length of every sample of the whole fibre
        arcOf = fi; arc = new Float32Array(m);
        for (let i = 1; i < m; i++) arc[i] = arc[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]);
        L = arc[m - 1];
      }
      const seed = fibreSeed[fi], reg = runR[k] + fibreLit[fi];
      for (let i = runA[k]; i <= runB[k]; i++) {
        const a = i * 3, pa = Math.max(0, i - 1) * 3, pb = Math.min(m - 1, i + 1) * 3;
        let tx = p[pb] - p[pa], ty = p[pb + 1] - p[pa + 1], tz = p[pb + 2] - p[pa + 2];
        const l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1; tx /= l; ty /= l; tz /= l;
        for (let side = -1; side <= 1; side += 2) {
          position[v * 3] = p[a]; position[v * 3 + 1] = p[a + 1]; position[v * 3 + 2] = p[a + 2];
          tangent[v * 3] = tx; tangent[v * 3 + 1] = ty; tangent[v * 3 + 2] = tz;
          aA[v * 4] = side * (1 + seed); aA[v * 4 + 1] = arc[i]; aA[v * 4 + 2] = L; aA[v * 4 + 3] = reg;
          aB[v * 3] = f.bright; aB[v * 3 + 1] = f.width; aB[v * 3 + 2] = f.pulse;
          v++;
        }
        if (i > runA[k]) { const b = v - 4; index[ii++] = b; index[ii++] = b + 1; index[ii++] = b + 2; index[ii++] = b + 1; index[ii++] = b + 3; index[ii++] = b + 2; }
      }
    }
  }
  counts.runs = runF.length; counts.beads = dp.length / 3;

  // ============================================================================================
  // 6. Dots: on fibres, a dotted rim on the cortical surface, a sparse halo outside, and beads on the base rows
  // ============================================================================================
  {
    const nf = fibres.length;
    for (let k = 0; k < GEN.dotsOnFibres; k++) {
      const fi = Math.floor(rng() * nf), f = fibres[fi];
      if (f.kind === K_WHISKER || f.kind === K_ROW || f.kind === K_SLICE) continue;
      const m = f.pts.length / 3;
      // ends and junctions are favoured (they read as synapse nodes)
      const r = rng(), i = (r < 0.3 ? 0 : r < 0.55 ? m - 1 : Math.floor(rng() * m)) * 3;
      const big = rng() < 0.12;
      pushDot(f.pts[i], f.pts[i + 1], f.pts[i + 2], big ? 1.9 + rng() * 0.7 : 1.0 + rng() * 0.7, big ? 0.6 + rng() * 0.4 : 0.18 + rng() * 0.4, f.region, fibreLit[fi]);
    }
    const ns = surfPts.length / 6;
    // shell dots (around the surface), rim dots (on it: edge-on at the silhouette they pile up into the reference's
    // beaded contour), halo dots (just outside)
    const nShell = GEN.dotsShell, nRim = nShell + GEN.dotsRim, nAll = nRim + GEN.dotsHalo;
    for (let k = 0; k < nAll && ns > 0; k++) {
      const halo = k >= nRim, rim = !halo && k >= nShell;
      const i = Math.floor(rng() * ns) * 6;
      const j = 0.045;
      let x = surfPts[i] + gauss() * j, y = surfPts[i + 1] + gauss() * j, z = surfPts[i + 2] + gauss() * j;
      const d = sdCerebrum(x, y, z); gradOf(sdCerebrum, x, y, z);
      const off = halo ? 0.025 + rng() * 0.07 : rim ? -0.002 - rng() * 0.008 : -0.012 + rng() * 0.03;
      x -= gnx * (d - off); y -= gny * (d - off); z -= gnz * (d - off);
      if (halo && Math.abs(x) < 0.12) continue;
      if (rim && Math.abs(x) < 0.06 && rng() < 0.7) continue; // keep the fissure's medial walls clean
      const region = regionAt(x + gauss() * 0.04, y + gauss() * 0.04, z + gauss() * 0.04, 0);
      const size = halo ? 0.9 + rng() * 0.6 : rim ? 1.0 + rng() * 0.8 : 1.0 + rng() * 0.9;
      const bright = halo ? 0.12 + rng() * 0.25 : rim ? 0.15 + rng() * 0.36 : 0.16 + rng() * 0.45;
      pushDot(x, y, z, size, bright, region === R_LIMBIC ? cortexAt(x, y, z) : region, halo ? 0.5 + rng() * 0.49 : rng() * 0.998);
    }
    const nb = basePts.length / 3;
    for (let k = 0; k < GEN.dotsBase && nb > 0; k++) {
      const i = Math.floor(rng() * nb) * 3;
      pushDot(basePts[i] + gauss() * 0.006, basePts[i + 1] + (rng() < 0.5 ? 0 : gauss() * 0.01), basePts[i + 2] + gauss() * 0.006, 1.0 + rng() * 0.8, 0.14 + rng() * 0.4, R_CEREBELLUM, rng() * 0.998);
    }
  }

  // anchors: subsample to a fixed budget per region; limbic gets core points without normals
  const anchors: RegionAnchors[] = [];
  for (let r = 0; r < REGIONS; r++) {
    const src = anchorPos[r], sn = anchorNrm[r];
    if (r === R_LIMBIC) {
      anchors.push({ pos: new Float32Array([0, 0.06, 0.02]), nrm: new Float32Array([0, 0, 0]), count: 1 });
      continue;
    }
    const n = src.length / 3, want = Math.min(n, 96), pos = new Float32Array(want * 3), nrm = new Float32Array(want * 3);
    for (let i = 0; i < want; i++) {
      const j = Math.floor((i * n) / want) * 3;
      pos[i * 3] = src[j]; pos[i * 3 + 1] = src[j + 1]; pos[i * 3 + 2] = src[j + 2];
      nrm[i * 3] = sn[j]; nrm[i * 3 + 1] = sn[j + 1]; nrm[i * 3 + 2] = sn[j + 2];
    }
    anchors.push({ pos, nrm, count: want });
  }

  const regionLitRand = litLists.map((l) => Float32Array.from(l).sort());
  for (let r = 0; r < REGIONS; r++) counts['region' + r] = litLists[r].length;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    position, tangent, aA, aB, index,
    pointPos: Float32Array.from(dp), pointA: Float32Array.from(da),
    fibreCount: litLists.reduce((n, l) => n + l.length, 0), ribbonVertices: NV, pointCount: dp.length / 3,
    regionLitRand, anchors, hull: hullPoints(96), counts, genMs: t1 - t0,
  };
}

/** n points on the outer surface: rays from the centre on a Fibonacci sphere, bisected against the whole solid. */
function hullPoints(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const cx = 0, cy = -0.15, cz = -0.05;
  for (let i = 0; i < n; i++) {
    const u = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - u * u), a = i * 2.399963229728653;
    const dx = r * Math.cos(a), dy = u, dz = r * Math.sin(a);
    let lo = 0, hi = 1.5;
    for (let it = 0; it < 20; it++) {
      const m = (lo + hi) * 0.5;
      if (sdBrain(cx + dx * m, cy + dy * m, cz + dz * m) < 0) lo = m; else hi = m;
    }
    out[i * 3] = cx + dx * lo; out[i * 3 + 1] = cy + dy * lo; out[i * 3 + 2] = cz + dz * lo;
  }
  return out;
}
