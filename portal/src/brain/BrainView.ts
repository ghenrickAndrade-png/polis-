/**
 * BrainView — the real-time WebGL "fibre brain" (three.js), implementing BrainViewApi from ./contract.
 *
 * Geometry comes from gen.ts (procedural, deterministic per seed). Rendering is two draw calls:
 *  1. every fibre (cortical strokes, tracts, base scan rows, glitch whiskers) is a ribbon in ONE indexed mesh. The
 *     vertex shader pushes each polyline point sideways in screen space, so widths are in device px whatever the
 *     distance (1 px fibres stay crisp, pulses are fat dashes), and it animates pulses, red regions, depth dimming and
 *     the slice glitch from uniforms only: no per-frame buffer writes.
 *  2. the dots, as GL points.
 * Blending is premultiplied "one, one-minus-src-alpha": the dark theme writes alpha 0 (pure additive light), the
 * light theme writes ink with alpha. One material serves both themes, cross-faded by uTheme.
 *
 * Framing (setFraming) is applied as a 2D scale + shift of the projection matrix, so the perspective, picking and
 * regionScreenPosition all stay consistent without touching the camera that getCamera() reports.
 */
import * as THREE from 'three';
import { REGION, REGION_COUNT, THEME_BG } from './contract';
import type { BrainCamera, BrainFraming, BrainViewApi, BrainViewOptions, RegionScreen, Theme } from './contract';
import {
  generateBrain, regionAt, sdCerebellum, sdCerebrum, sdStem, PULSE_TRACT,
  R_CENTRAL, R_CEREBELLUM, R_FRONTAL, R_LIMBIC, R_OCCIPITAL, R_PARIETAL, R_TEMPORAL,
} from './gen';
import type { BrainGeometry } from './gen';

// compile-time guard: gen.ts region indices must equal the contract's
const REGION_GUARD: [typeof REGION.FRONTAL, typeof REGION.CENTRAL, typeof REGION.PARIETAL, typeof REGION.OCCIPITAL, typeof REGION.TEMPORAL, typeof REGION.LIMBIC, typeof REGION.CEREBELLUM] =
  [R_FRONTAL, R_CENTRAL, R_PARIETAL, R_OCCIPITAL, R_TEMPORAL, R_LIMBIC, R_CEREBELLUM];
void REGION_GUARD;

// ------------------------------------------------------------------------------------------------
// Tunable constants
// ------------------------------------------------------------------------------------------------
const FOV = 30;               // vertical field of view, degrees (long lens, like the reference)
const REF_DIST = 5.42;        // camera distance at zoom 1: brain incl. stem spans ~60% of the viewport height
const TARGET_Y = -0.208;      // look-at height: puts the visual mass slightly above the viewport centre
const LIT_FRAC = 0.18;        // share of a region's fibres that turn red at level 1 (the brain stays mostly grey)
/**
 * share that turns red when the region is the active one (white fibres stay woven in). Per region, so an active
 * region reads about equally red whatever its size: the narrow CENTRAL strip and the TEMPORAL lobes own far fewer
 * fibres than FRONTAL (ref_004 / ref_009 show a dense red crown for CENTRAL, ref_021 a strongly red temporal band).
 */
const ACTIVE_FRAC: readonly number[] = [0.66, 0.9, 0.7, 0.72, 0.95, 0.7, 0.7];
const RED_DEPTH_FLOOR = 0.3;  // far-side red keeps this much of its weight (grey fades to 0.17): ref_008 from inside
/**
 * light theme: red ink weight of the deep interior tracts (ref_005's crimson haze behind the frosted panel). Cortical
 * red stays a light pencil at normal zoom (the silhouette and its rim read grey) and takes the heavier ink once the
 * camera is inside the fibres.
 */
const LIGHT_RED_TRACT = 1.9;
const LIGHT_RED_TRACT_WIDTH = 0.45; // extra core width of deep red tracts in the light theme
const LIGHT_WASH_R = 5, LIGHT_WASH_A = 0.15; // light theme: soft crimson ink wash around deep red tracts (px, alpha)
/**
 * dark theme: while any region is lit or active the grey recedes by this share (red light carries the view, like the
 * refs' dim grey around crimson pathways); the neutral brain is unchanged
 */
const FOCUS_DIM = 0.55;
const FOCUS_DIM_ROWS = 0.35;  // the scan rows recede less (the base block keeps its width and its fading stem)
const LIT_RED_GAIN = 1.2;     // dark theme: alpha gain of the red light of lit, non-active regions (active: 1.45)
const DEEP_RED_GAIN = 1.3;    // dark theme: deep interior red tracts read a little stronger (crimson behind the cortex)
/**
 * dark theme: share of red that red tracts lose where they cross the top of the corpus callosum. Callosal arcs and
 * the cingulum meet there, and seen from behind or the front their additive red light stacked into a hot knot at the
 * top of the fissure; the reference shows a pale midline band there instead
 */
const HUB_GREY = 0.85;
const AUTO_DEG_PER_S = 8;
const EASE_TAU = 0.15;        // s; level / active easing (settles in ~0.6 s)
const CAM_TAU = 0.2;          // s; camera + framing easing
const THEME_SECONDS = 0.18;   // theme cross-fade (must finish within 200 ms)
const BURST_SECONDS = 1.5;
const BURST_STILL_AGE = 0.45; // renderFrame(): age at which a not-yet-started burst is shown
const BURST_SHARE = 0.55;     // share of the region's fibres that carry a burst dash
const INSIDE_ZOOM = 1.6;      // zoom above which the camera is "inside the fibres" (glitch when crossed)
const INSIDE_FULL = 3.0;      // zoom at which the close-up look (sparser, thinner red) is fully on
const INSIDE_RED_CUT = 0.3;   // share of the active region's red fibres that stay grey once inside (ref_007), dark theme,
                              // and only while the region is on the camera's side (far-side red stays, like ref_008)
const GLITCH_SECONDS = 0.25;
const ZOOM_MIN = 0.35, ZOOM_MAX = 6;
const TILT_MIN = -35, TILT_MAX = 60;
const VIEW_TILT_MIN = -15, VIEW_TILT_MAX = 45; // regionView(): keep the brain readable (scan rows near eye level)
const SIDE_HYST = 0.04;       // sin(angle) past edge-on before a bilateral anchor changes hemisphere (~2.3 deg)
const CORE: readonly [number, number, number] = [0, 0.06, 0.0]; // limbic anchor: thalamus / callosal core

const DEG = Math.PI / 180;

const FIBRE_VERT = /* glsl */ `
attribute vec3 aTan;
attribute vec4 aA;   // side*(1+seed), arc length s, fibre length, region+litRand
attribute vec3 aB;   // brightness, width px, pulse class (1 cortex, 0.875 tract, 0.5 base row, 0.25 slice, 0 whisker)
uniform vec2 uRes;
uniform float uPx, uTime, uCamDist, uRefDist, uTheme, uFlat, uGlitch, uGlitchSeed, uInside, uFocus;
uniform float uFrac[7];
uniform float uVivid[7];
uniform vec2 uBurst[7];
// software GL interpolates every used varying component per pixel and runs the fragment shader for every pixel of
// every ribbon, so the colour is worked out here per vertex (both themes, cross-faded by uTheme) and the fragment
// shader only shapes the stroke. Distances are in feather units; the two pulse dashes are given as dash coordinates
// (0 at the head, -1 at the tail: linear in the arc length, so they interpolate exactly)
varying vec4 vA;       // signed distance from the centreline, ambient dash coord, burst dash coord, core half width
varying vec4 vB;       // pulse half width, feather / glow radius, pulse alpha, glow (dark) or ink wash (light) amount
varying vec4 vCol;     // stroke colour, alpha

float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

// slice glitch: while uGlitch > 0 some horizontal bands of the screen are pushed sideways
void glitch(inout vec4 clip) {
  if (uGlitch <= 0.0 || clip.w <= 0.0) return;
  float band = floor((clip.y / clip.w * 0.5 + 0.5) * 28.0);
  float on = step(0.58, h11(band * 1.37 + uGlitchSeed * 91.7));
  float shift = (h11(band * 7.13 + uGlitchSeed * 13.1) - 0.5) * 0.17;
  clip.x += on * shift * uGlitch * clip.w;
}

void main() {
  float side = aA.x < 0.0 ? -1.0 : 1.0;
  float seed = abs(aA.x) - 1.0;
  float s = aA.y, len = aA.z;
  float reg = floor(aA.w);
  float lr = aA.w - reg;
  int ri = int(reg + 0.5);
  float vivid = uVivid[ri];
  // uFrac already holds the close-up cut (CPU side: dark theme, region on the camera's side, zoomed in)
  float frac = uFrac[ri];
  vec2 burst = uBurst[ri];
  // the close-up thinning of red applies to the dark theme only (light-theme ink needs its weight to read)
  float inD = uInside * (1.0 - uTheme);
  // deep interior tracts (1) vs tract ends near the cortex and cortical strokes (0): ellipsoid fit of the
  // fronto-parietal body, 1 at its surface
  vec3 qe = (position - vec3(sign(position.x) * 0.335, 0.085, 0.07)) / vec3(0.445, 0.555, 0.91);
  float deep = (abs(aB.z - ${PULSE_TRACT.toFixed(3)}) < 0.01 ? 1.0 : 0.0) * (1.0 - smoothstep(0.62, 0.92, length(qe)));
  // light theme: the deep-tract emphasis (heavier ink, wider, crimson wash) is for the whole-brain view; close up
  // every red fibre already takes the heavy ink, so the emphasis mostly fades
  float deepL = deep * (1.0 - 0.7 * uInside) * uTheme;
  // a fibre is red when its lit-rank is below the region's lit fraction (soft edge = smooth level changes)
  float red = frac <= 0.002 ? 0.0 : 1.0 - smoothstep(frac - 0.035, frac + 0.035, lr);
  if (aB.z < 0.4) red = 0.0; // slice streaks and whiskers are hologram decoration: always grey
  // dark theme: red tracts fade to grey where they cross the top of the corpus callosum (HUB_GREY)
  float hub = (1.0 - smoothstep(0.06, 0.16, abs(position.x))) * smoothstep(-0.02, 0.06, position.y) * (1.0 - smoothstep(0.24, 0.34, position.y));
  red *= 1.0 - ${HUB_GREY.toFixed(3)} * hub * (abs(aB.z - ${PULSE_TRACT.toFixed(3)}) < 0.01 ? 1.0 : 0.0) * (1.0 - uTheme);

  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-3);
  vec4 c0 = projectionMatrix * mv;
  vec4 c1 = projectionMatrix * (mv + vec4(mat3(modelViewMatrix) * aTan * 0.01, 0.0));
  float pc = aB.z;
  if (pc < 0.75) {
    // hologram rows: horizontal slices are drawn edge-on (collapsed onto the screen row of their axis point)
    vec4 cc = projectionMatrix * (modelViewMatrix * vec4(0.0, position.y, -0.3, 1.0));
    float yr = cc.y / cc.w;
    c0.y = mix(c0.y, yr * c0.w, uFlat);
    c1.y = mix(c1.y, yr * c1.w, uFlat);
  }
  vec2 dir = (c1.xy / c1.w - c0.xy / c0.w) * uRes;
  float dl = length(dir);
  dir = dl > 1e-6 ? dir / dl : vec2(1.0, 0.0);

  float persp = clamp(pow(uRefDist / dist, 0.55), 0.8, 2.4);
  float dn = clamp((uCamDist + 0.92 - dist) / 1.84, 0.0, 1.0);
  // inside the network the close-up red around the camera is thinned; the far wall keeps its red (ref_008)
  float inR = inD * smoothstep(0.35, 0.75, dn);
  // depth cue: far-side grey fades to 0.17, far-side red keeps a higher floor (the far wall's red still reads)
  float depthF = mix(mix(0.17, ${RED_DEPTH_FLOOR.toFixed(3)}, red), 1.0, dn * dn * (3.0 - 2.0 * dn));
  float nearFade = smoothstep(0.1, 0.45, dist);
  float shimmer = 1.0 + 0.16 * sin(uTime * (0.8 + seed * 1.7) + seed * 61.0 + s * 9.0);

  // ambient pulse: a dash that occasionally runs along the fibre
  float T = mix(5.0, 10.0, h11(seed * 917.3));
  float cyc = uTime / T + seed * 37.0;
  float k = floor(cyc);
  float ph = cyc - k;
  float pf = 0.07 * clamp(len / 0.45, 0.3, 2.2);
  float fire = (pc > 0.0 && h11(seed * 613.7 + k * 0.731) < pf) ? 1.0 : 0.0;
  float slow = pc < 0.75 ? 1.0 : 0.0;
  float speed = mix(0.24, 0.05, slow) * mix(0.75, 1.35, h11(seed * 77.7 + k * 0.37));
  float dash = mix(mix(0.06, 0.16, h11(seed * 311.1 + k * 1.3)), 0.05, slow);
  float head1 = fire > 0.5 ? ph * T * speed : -10.0;
  // burst pulse (pulse(region)): dashes race along about half of the region's fibres. The cortex is drawn as short
  // broken runs, so a burst dash is a little longer, bolder and brighter than an ambient one: it still reads as a
  // racing burst although part of each dash falls into the black gaps between runs
  float env = burst.y;
  float head2 = -10.0;
  float dash2 = mix(mix(0.08, 0.16, h11(seed * 271.3)), 0.07, slow);
  if (env > 0.001 && pc > 0.0 && h11(seed * 191.9) < ${BURST_SHARE.toFixed(3)}) {
    float period = len + 0.3;
    head2 = mod(burst.x * 0.95 + h11(seed * 53.3) * period, period);
  }
  float m = 0.06;
  float near1 = step(head1 - dash - m, s) * step(s, head1 + m);
  float near2 = step(head2 - dash2 - m, s) * step(s, head2 + m);
  float pulseHalf = 0.95 * uPx * clamp(persp, 1.0, 2.0) * (1.0 + 0.2 * env); // bursts are a little bolder
  // red reads slightly thicker; inside the network (dark theme) the close-up red is not widened further
  float coreHalf = 0.5 * aB.y * persp * uPx * (1.0 + (0.3 + 0.25 * vivid) * red * (1.0 - 0.6 * inR))
    * (1.0 + (${LIGHT_RED_TRACT_WIDTH.toFixed(3)} * deepL + 0.3 * uInside * uTheme) * red); // light: deep / close-up red ink
  float feather = (0.5 + 0.4 * max(persp - 1.0, 0.0)) * max(uPx * 0.75, 1.0);
  // dark: red glow (close-up red stays crisp instead of blooming); light: ink wash radius around deep red tracts
  float glowR = mix((1.4 + 0.6 * vivid) * uPx * min(persp, 1.35), ${LIGHT_WASH_R.toFixed(2)} * uPx * min(persp, 1.6), uTheme);
  float glowOn = red * mix(1.0, deepL, uTheme);
  float hw = max(coreHalf, max(near1, near2) * pulseHalf) + feather + 0.5 + glowOn * glowR * 1.2;

  gl_Position = c0;
  gl_Position.xy += vec2(-dir.y, dir.x) * side * hw * 2.0 / uRes * c0.w;
  glitch(gl_Position);

  // the burst fades in and out by its dashes growing and shrinking with the envelope
  float dash2e = dash2 * min(1.0, env * 1.4);
  float invF = 1.0 / feather;
  vA = vec4(side * hw * invF, (s - head1) / dash, dash2e > 1e-4 ? (s - head2) / dash2e : 1e4, coreHalf * invF);
  float alpha = aB.x * depthF * nearFade * shimmer * (1.0 + 0.9 * env);
  // dark theme: grey recedes while something is lit; deep red tracts a little stronger
  float focusDim = pc < 0.75 ? ${FOCUS_DIM_ROWS.toFixed(3)} : ${FOCUS_DIM.toFixed(3)};
  alpha *= (1.0 - focusDim * uFocus * (1.0 - red) * (1.0 - uTheme)) * mix(1.0, ${DEEP_RED_GAIN.toFixed(3)}, deep * red * (1.0 - uTheme));
  // light theme: the grey fibre ink is kept light (ref_005 reads as fine pencil), the scan rows a little firmer,
  // red keeps its weight so the lit regions still read
  alpha *= mix(1.0, pc < 0.75 ? 1.12 : mix(0.78, mix(1.0, ${LIGHT_RED_TRACT.toFixed(3)}, deepL), red), uTheme);
  alpha *= 1.0 - 0.2 * red * inR;
  float dF = depthF * nearFade;

  // dark theme: additive light. Pure crimson (#e8212b family): red light must not wash towards pink over the grey
  vec3 redC = mix(vec3(0.72, 0.07, 0.10), vec3(0.92, 0.12, 0.16), vivid);
  float aRed = min(1.0, (alpha * 1.85 + 0.09 * dF) * mix(${LIT_RED_GAIN.toFixed(3)}, 1.45, vivid));
  vec3 colD = mix(vec3(0.80, 0.82, 0.86), redC, red);
  float aD = mix(alpha, aRed, red);
  float glowD = red * (0.05 + 0.11 * vivid) * dF * min(1.0, alpha * 3.0);
  // light theme: pencil ink, normal alpha. Cortical red is a muted crimson pencil (the rim reads grey); the deep
  // tracts, and everything once inside the fibres, take the heavy crimson ink that shows through ref_005's frosted
  // panel as a soft haze (with a faint crimson wash around the deep tracts)
  float heavy = max(deep, uInside);
  vec3 redL = mix(mix(vec3(0.62, 0.2, 0.25), vec3(0.6, 0.11, 0.16), vivid),
                  mix(vec3(0.74, 0.20, 0.23), vec3(0.83, 0.15, 0.19), vivid), heavy);
  float aRL = mix((alpha * 1.3 + 0.05 * dF) * mix(0.6, 1.1, vivid),
                  (alpha * 1.6 + 0.08 * dF) * mix(0.9, 1.15, vivid) * (1.0 + 0.25 * uInside), heavy);
  vec3 colL = mix(vec3(0.1, 0.09, 0.11), redL, red);
  float aL = mix(alpha * 1.05, min(1.0, aRL), red);
  float washL = red * deep * (1.0 - 0.7 * uInside) * ${LIGHT_WASH_A.toFixed(3)} * dF;

  vB = vec4(pulseHalf * invF, feather / glowR, mix(mix(0.35, 1.0, dF), mix(0.4, 0.95, dF), uTheme), mix(glowD, washL, uTheme));
  vCol = vec4(mix(colD, colL, uTheme), mix(aD, aL, uTheme));
}
`;

const FIBRE_FRAG = /* glsl */ `
precision highp float;
uniform float uTheme;
varying vec4 vA;
varying vec4 vB;
varying vec4 vCol;
void main() {
  float d = abs(vA.x); // feather units
  const float E = 0.04; // soft dash ends (dash lengths)
  float in1 = smoothstep(-1.0 - E, -1.0 + E, vA.y) * (1.0 - smoothstep(-E, E, vA.y));
  float in2 = smoothstep(-1.0 - E, -1.0 + E, vA.z) * (1.0 - smoothstep(-E, E, vA.z));
  float pulse = max(in1, in2);
  float halfW = mix(vA.w, vB.x, pulse);
  float core = 1.0 - smoothstep(halfW - 1.0, halfW + 1.0, d);
  // pulse dashes: white light (dark) or near-black ink (light); burst dashes stay bright on the far side too
  float a = mix(vCol.a, min(1.0, vB.z + in2 * 0.2), pulse) * core;
  vec3 col = mix(vCol.rgb, mix(vec3(1.0), vec3(0.03, 0.03, 0.04), uTheme), pulse);
  // premultiplied: alpha 0 => additive light (dark theme), alpha a => ink (light theme)
  vec4 o = vec4(col * a, a * uTheme);
  if (vB.w > 0.0) {
    // dark: red glow around red fibres; light: soft crimson ink wash around deep red tracts, under the ink core
    float gq = d * vB.y;
    o += vec4(vCol.rgb, uTheme) * (vB.w * exp(-gq * gq) * (1.0 - o.a));
  }
  gl_FragColor = o;
}
`;

const POINT_VERT = /* glsl */ `
attribute vec4 aP;   // size px, brightness, region+litRand, seed
uniform float uPx, uTime, uCamDist, uRefDist, uGlitch, uGlitchSeed;
uniform float uFrac[7];
uniform float uVivid[7];
uniform vec2 uBurst[7];
varying vec4 vLook;  // red, alpha, vivid, edge
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
void glitch(inout vec4 clip) {
  if (uGlitch <= 0.0 || clip.w <= 0.0) return;
  float band = floor((clip.y / clip.w * 0.5 + 0.5) * 28.0);
  float on = step(0.58, h11(band * 1.37 + uGlitchSeed * 91.7));
  float shift = (h11(band * 7.13 + uGlitchSeed * 13.1) - 0.5) * 0.17;
  clip.x += on * shift * uGlitch * clip.w;
}
void main() {
  float reg = floor(aP.z);
  float lr = aP.z - reg;
  int ri = int(reg + 0.5);
  float frac = uFrac[ri];
  float red = frac <= 0.002 ? 0.0 : 1.0 - smoothstep(frac - 0.035, frac + 0.035, lr);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-3);
  gl_Position = projectionMatrix * mv;
  glitch(gl_Position);
  float persp = clamp(pow(uRefDist / dist, 0.7), 0.8, 5.0);
  float dn = clamp((uCamDist + 0.92 - dist) / 1.84, 0.0, 1.0);
  float depthF = mix(mix(0.3, 0.38, red), 1.0, dn * dn * (3.0 - 2.0 * dn));
  float nearFade = smoothstep(0.1, 0.45, dist);
  float tw = 0.8 + 0.2 * sin(uTime * (1.2 + aP.w * 2.4) + aP.w * 97.0);
  float size = aP.x * uPx * persp;
  gl_PointSize = size + 1.5;
  vLook = vec4(red, aP.y * depthF * nearFade * tw * (1.0 + 0.9 * uBurst[ri].y), uVivid[ri], size / (size + 1.5));
}
`;

const POINT_FRAG = /* glsl */ `
precision highp float;
uniform float uTheme, uFocus;
varying vec4 vLook;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float a = (1.0 - smoothstep(vLook.w - 0.25, vLook.w + 0.3, r)) * vLook.y;
  vec3 redC = mix(vec3(0.72, 0.07, 0.10), vec3(0.92, 0.12, 0.16), vLook.z);
  vec3 colD = mix(vec3(0.84, 0.86, 0.9), redC, vLook.x);
  float aD = a * mix(1.0 - ${FOCUS_DIM.toFixed(3)} * uFocus, 1.35, vLook.x);
  vec3 colL = mix(vec3(0.1, 0.09, 0.11), vec3(0.6, 0.13, 0.18), vLook.x);
  float aL = a * 0.85;
  gl_FragColor = mix(vec4(colD * aD, 0.0), vec4(colL * aL, aL), uTheme);
}
`;

function smooth01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function clamp(x: number, lo: number, hi: number): number { return x < lo ? lo : x > hi ? hi : x; }
function wrap360(a: number): number { const w = ((a % 360) + 360) % 360; return w >= 360 ? 0 : w; }

interface Framing { scale: number; ox: number; oy: number; }

export class BrainView implements BrainViewApi {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.03, 40);
  /** projection without framing (recomputed on resize); the camera's matrix = framing transform x this */
  private readonly projBase = new THREE.Matrix4();
  private readonly geo: BrainGeometry;
  private readonly fibreGeom = new THREE.BufferGeometry();
  private readonly pointGeom = new THREE.BufferGeometry();
  private readonly fibreMat: THREE.ShaderMaterial;
  private readonly pointMat: THREE.ShaderMaterial;
  private readonly uniforms: {
    uRes: { value: THREE.Vector2 }; uPx: { value: number }; uTime: { value: number }; uCamDist: { value: number };
    uRefDist: { value: number }; uTheme: { value: number }; uFlat: { value: number };
    uGlitch: { value: number }; uGlitchSeed: { value: number }; uInside: { value: number }; uFocus: { value: number };
    uFrac: { value: Float32Array }; uVivid: { value: Float32Array }; uBurst: { value: Float32Array };
  };
  private readonly pixelRatioOpt: number | null;

  private theme: Theme;
  private themeLin: number;      // 0 dark .. 1 light, linear ramp (smoothstepped when used)
  private readonly bgDark = new THREE.Color(THEME_BG.dark);
  private readonly bgLight = new THREE.Color(THEME_BG.light);
  private readonly bg = new THREE.Color();
  private readonly level = new Float32Array(REGION_COUNT);
  private active: number | null = null;
  private readonly fracTgt = new Float32Array(REGION_COUNT);
  private readonly fracCur = new Float32Array(REGION_COUNT);
  private readonly vividTgt = new Float32Array(REGION_COUNT);
  private readonly vividCur = new Float32Array(REGION_COUNT);
  private readonly burstStart = new Float64Array(REGION_COUNT).fill(-1e9);
  private readonly burstStrength = new Float32Array(REGION_COUNT);
  private readonly burstPending = new Float32Array(REGION_COUNT);

  // the shell opens on turn 65 (side view, frontal pole on the left)
  private readonly cam: BrainCamera = { turn: 65, tilt: 6, zoom: 1 };
  private readonly camTgt: BrainCamera = { turn: 65, tilt: 6, zoom: 1 };
  private readonly frame: Framing = { scale: 1, ox: 0, oy: 0 };
  private readonly frameTgt: Framing = { scale: 1, ox: 0, oy: 0 };
  private camDirty = true;
  private auto = true;
  private time = 0;
  private glitchStart = -1e9;
  private raf = 0;
  private lastTs = -1;
  private running = false;
  private width = 1;
  private height = 1;
  private disposed = false;
  private contextLost = false;
  private readonly loop: (ts: number) => void;
  private readonly onContextLost: (e: Event) => void;
  private readonly onContextRestored: () => void;

  /** per region: camera angles that face its anchor (precomputed from the geometry) */
  private readonly views: { turn: number; tilt: number }[] = [];
  /** per bilateral region: hemisphere (+1 / -1) its screen anchor currently sits on */
  private readonly anchorSide = new Int8Array(REGION_COUNT).fill(1);
  // nearest / farthest distance from the camera to the brain surface (for RegionScreen.depth)
  private nearD = 1;
  private farD = 2;
  /** per region: mean of its surface anchors as (|x|, y, z) (one hemisphere; mirrored to the camera's side) */
  private readonly regionCentre = new Float32Array(REGION_COUNT * 3);
  /** per region: 1 while the region is on the camera's side of the brain, 0 on the far side (close-up red cut) */
  private readonly regionNear = new Float32Array(REGION_COUNT);

  // scratch
  private readonly v3 = new THREE.Vector3();
  private readonly v3b = new THREE.Vector3();
  private readonly scr = new Float64Array(2);
  private readonly anc = new Float64Array(4); // x, y, z, facing

  constructor(canvas: HTMLCanvasElement, opts: BrainViewOptions = {}) {
    this.canvas = canvas;
    this.theme = opts.theme === 'light' ? 'light' : 'dark';
    this.themeLin = this.theme === 'light' ? 1 : 0;
    const pr = opts.pixelRatio;
    this.pixelRatioOpt = typeof pr === 'number' && Number.isFinite(pr) && pr > 0 ? clamp(pr, 0.5, 2) : null;
    // throws when WebGL(2) is unavailable: the shell catches it and falls back
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.currentPixelRatio());

    const g = (this.geo = generateBrain(opts.seed ?? 7));
    this.fibreGeom.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
    this.fibreGeom.setAttribute('aTan', new THREE.BufferAttribute(g.tangent, 3));
    this.fibreGeom.setAttribute('aA', new THREE.BufferAttribute(g.aA, 4));
    this.fibreGeom.setAttribute('aB', new THREE.BufferAttribute(g.aB, 3));
    this.fibreGeom.setIndex(new THREE.BufferAttribute(g.index, 1));
    this.pointGeom.setAttribute('position', new THREE.BufferAttribute(g.pointPos, 3));
    this.pointGeom.setAttribute('aP', new THREE.BufferAttribute(g.pointA, 4));

    this.uniforms = {
      uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 }, uTime: { value: 0 }, uCamDist: { value: REF_DIST },
      uRefDist: { value: REF_DIST }, uTheme: { value: this.themeLin }, uFlat: { value: 1 },
      uGlitch: { value: 0 }, uGlitchSeed: { value: 0 }, uInside: { value: 0 }, uFocus: { value: 0 },
      uFrac: { value: new Float32Array(REGION_COUNT) }, uVivid: { value: new Float32Array(REGION_COUNT) },
      uBurst: { value: new Float32Array(REGION_COUNT * 2) },
    };
    const common = {
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
      // premultiplied "one, one-minus-src-alpha": alpha 0 => additive light (dark theme), alpha a => ink (light theme)
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    } as const;
    this.fibreMat = new THREE.ShaderMaterial({ ...common, vertexShader: FIBRE_VERT, fragmentShader: FIBRE_FRAG, side: THREE.DoubleSide });
    this.pointMat = new THREE.ShaderMaterial({ ...common, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG });
    const mesh = new THREE.Mesh(this.fibreGeom, this.fibreMat);
    const pts = new THREE.Points(this.pointGeom, this.pointMat);
    mesh.frustumCulled = false; pts.frustumCulled = false;
    mesh.matrixAutoUpdate = false; pts.matrixAutoUpdate = false;
    this.scene.add(mesh, pts);
    this.scene.matrixAutoUpdate = false;

    for (let r = 0; r < REGION_COUNT; r++) {
      this.views.push(this.computeView(r));
      const a = g.anchors[r];
      let cx = CORE[0], cy = CORE[1], cz = CORE[2];
      if (r !== R_LIMBIC && a.count > 0) {
        cx = 0; cy = 0; cz = 0;
        for (let i = 0; i < a.count; i++) { cx += Math.abs(a.pos[i * 3]); cy += a.pos[i * 3 + 1]; cz += a.pos[i * 3 + 2]; }
        cx /= a.count; cy /= a.count; cz /= a.count;
      }
      this.regionCentre[r * 3] = cx; this.regionCentre[r * 3 + 1] = cy; this.regionCentre[r * 3 + 2] = cz;
    }

    this.loop = (ts: number): void => {
      if (!this.running) return;
      const dt = this.lastTs < 0 ? 0 : Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(this.loop);
    };
    // three.js re-initialises its GL state on restore; we only have to stop drawing meanwhile and redraw after
    this.onContextLost = (e: Event): void => { e.preventDefault(); this.contextLost = true; };
    this.onContextRestored = (): void => {
      this.contextLost = false;
      this.resize();
      if (!this.running) this.draw();
    };
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.resize();
  }

  // ---------------------------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------------------------
  setTheme(theme: Theme): void {
    if (theme !== 'dark' && theme !== 'light') return;
    if (theme !== this.theme) this.triggerGlitch();
    this.theme = theme;
  }

  setRegionLevel(region: number, level: number): void {
    if (!this.validRegion(region)) return;
    this.level[region] = Number.isFinite(level) ? clamp(level, 0, 1) : 0;
    this.refreshTargets();
  }

  setActiveRegion(region: number | null): void {
    this.active = region !== null && this.validRegion(region) ? region : null;
    this.refreshTargets();
  }

  pulse(region: number, strength = 1): void {
    if (!this.validRegion(region)) return;
    this.burstPending[region] = Number.isFinite(strength) ? clamp(strength, 0.15, 1.5) : 1;
  }

  getCamera(): BrainCamera { return { turn: wrap360(this.cam.turn), tilt: this.cam.tilt, zoom: this.cam.zoom }; }

  setCamera(cam: Partial<BrainCamera>, opts?: { immediate?: boolean }): void {
    if (!cam) return;
    if (typeof cam.turn === 'number' && Number.isFinite(cam.turn)) {
      // ease along the shortest arc: the target is expressed relative to the current target
      let d = wrap360(cam.turn - this.camTgt.turn);
      if (d > 180) d -= 360;
      this.camTgt.turn += d;
    }
    if (typeof cam.tilt === 'number' && Number.isFinite(cam.tilt)) this.camTgt.tilt = clamp(cam.tilt, TILT_MIN, TILT_MAX);
    if (typeof cam.zoom === 'number' && Number.isFinite(cam.zoom) && cam.zoom > 0) {
      const z = clamp(cam.zoom, ZOOM_MIN, ZOOM_MAX);
      if ((z > INSIDE_ZOOM) !== (this.camTgt.zoom > INSIDE_ZOOM)) this.triggerGlitch();
      this.camTgt.zoom = z;
    }
    if (opts?.immediate) {
      this.cam.turn = this.camTgt.turn; this.cam.tilt = this.camTgt.tilt; this.cam.zoom = this.camTgt.zoom;
    }
    this.normaliseTurn();
    this.camDirty = true;
  }

  setAutoRotate(on: boolean): void { this.auto = !!on; }

  setFraming(f: Partial<BrainFraming>, opts?: { immediate?: boolean }): void {
    if (!f) return;
    if (typeof f.scale === 'number' && Number.isFinite(f.scale) && f.scale > 0) this.frameTgt.scale = clamp(f.scale, 0.1, 4);
    if (typeof f.offsetX === 'number' && Number.isFinite(f.offsetX)) this.frameTgt.ox = clamp(f.offsetX, -0.5, 0.5);
    if (typeof f.offsetY === 'number' && Number.isFinite(f.offsetY)) this.frameTgt.oy = clamp(f.offsetY, -0.5, 0.5);
    if (opts?.immediate) { this.frame.scale = this.frameTgt.scale; this.frame.ox = this.frameTgt.ox; this.frame.oy = this.frameTgt.oy; }
    this.camDirty = true;
  }

  regionView(region: number): { turn: number; tilt: number } {
    const v = this.validRegion(region) ? this.views[region] : null;
    return v ? { turn: v.turn, tilt: v.tilt } : { turn: wrap360(this.cam.turn), tilt: this.cam.tilt };
  }

  regionScreenPosition(region: number): RegionScreen {
    const out: RegionScreen = { x: this.width * 0.5, y: this.height * 0.45, visible: false, depth: 0.5 };
    if (!this.validRegion(region)) return out;
    this.syncCamera();
    const a = this.anc;
    this.anchorOf(region);
    const cp = this.camera.position;
    const dist = Math.hypot(a[0] - cp.x, a[1] - cp.y, a[2] - cp.z);
    const v = this.v3.set(a[0], a[1], a[2]).applyMatrix4(this.camera.matrixWorldInverse);
    const inFront = v.z < -this.camera.near;
    v.applyMatrix4(this.camera.projectionMatrix); // perspective divide included
    const x = (v.x * 0.5 + 0.5) * this.width, y = (-v.y * 0.5 + 0.5) * this.height;
    if (Number.isFinite(x) && Number.isFinite(y)) { out.x = x; out.y = y; }
    out.depth = clamp((dist - this.nearD) / Math.max(1e-3, this.farD - this.nearD), 0, 1);
    const onScreen = inFront && x >= 0 && x <= this.width && y >= 0 && y <= this.height;
    out.visible = onScreen && a[3] > 0.1;
    return out;
  }

  pickRegion(x: number, y: number): number | null {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > this.width || y > this.height) return null;
    this.syncCamera();
    const o = this.camera.position;
    const dir = this.v3.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5).unproject(this.camera).sub(o).normalize();
    // march through the bounding sphere of the whole brain; skip what is too close to be drawn (fibres fade < ~0.3)
    const cx = 0, cy = -0.15, cz = -0.05, R = 1.2;
    const ocx = o.x - cx, ocy = o.y - cy, ocz = o.z - cz;
    const b = ocx * dir.x + ocy * dir.y + ocz * dir.z, c = ocx * ocx + ocy * ocy + ocz * ocz - R * R;
    const disc = b * b - c;
    if (disc <= 0) return null;
    const sq = Math.sqrt(disc);
    let t = Math.max(0.3, -b - sq);
    const tEnd = -b + sq;
    const startInside = t === 0.3 && c < 0;
    for (let i = 0; i < 96 && t < tEnd; i++) {
      const px = o.x + dir.x * t, py = o.y + dir.y * t, pz = o.z + dir.z * t;
      const dc = sdCerebrum(px, py, pz), db = sdCerebellum(px, py, pz), ds = sdStem(px, py, pz);
      const d = Math.min(dc, db, ds);
      if (d < 0.012) {
        if (dc > Math.min(db, ds)) return R_CEREBELLUM;
        const hit = regionAt(px + dir.x * 0.02, py + dir.y * 0.02, pz + dir.z * 0.02, Math.max(0.02, -dc));
        if (hit !== R_LIMBIC && !(startInside && i === 0) && Math.abs(dir.y) < 0.55) {
          // seen from the side / ends, the deep core shows through the thin middle of the shell: a ray that also
          // crosses the limbic core picks it when the pointer is nearer the core's marker than the hit region's
          // own marker (so each region stays pickable at its regionScreenPosition; from steeply above / below
          // the dense dome wins)
          const ex = 0.11, ey = 0.12, ez = 0.3;
          const ox = o.x / ex, oy = (o.y - 0.02) / ey, oz = o.z / ez, dx = dir.x / ex, dy = dir.y / ey, dz = dir.z / ez;
          const A = dx * dx + dy * dy + dz * dz, B = ox * dx + oy * dy + oz * dz, C = ox * ox + oy * oy + oz * oz - 1;
          if (B * B - A * C > 0 && -B / A > 0) {
            const dCore = this.toScreen(CORE[0], CORE[1], CORE[2]) ? Math.hypot(this.scr[0] - x, this.scr[1] - y) : Infinity;
            this.anchorOf(hit);
            const dHit = this.toScreen(this.anc[0], this.anc[1], this.anc[2]) ? Math.hypot(this.scr[0] - x, this.scr[1] - y) : Infinity;
            if (dCore < dHit) return R_LIMBIC;
          }
        }
        return hit;
      }
      t += Math.max(d * 0.8, 0.006);
    }
    return null;
  }

  /** Screen position (CSS px) of a world point into this.scr; false when behind the camera or not finite. */
  private toScreen(x: number, y: number, z: number): boolean {
    const v = this.v3b.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    if (v.z >= -this.camera.near) return false;
    v.applyMatrix4(this.camera.projectionMatrix);
    this.scr[0] = (v.x * 0.5 + 0.5) * this.width; this.scr[1] = (-v.y * 0.5 + 0.5) * this.height;
    return Number.isFinite(this.scr[0]) && Number.isFinite(this.scr[1]);
  }

  litFibreCount(): number {
    // same rule as the shaders (see redCut): close up, part of a near active region's red stays grey (dark theme)
    this.syncCamera();
    const inside = smooth01(INSIDE_ZOOM, INSIDE_FULL, this.camTgt.zoom), dark = this.theme === 'light' ? 0 : 1;
    let n = 0;
    for (let r = 0; r < REGION_COUNT; r++) {
      const f = this.fracTgt[r] * (1 - this.redCut(r, inside, dark) * this.vividTgt[r]); if (f <= 0) continue;
      const arr = this.geo.regionLitRand[r];
      let lo = 0, hi = arr.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < f) lo = mid + 1; else hi = mid; }
      n += lo;
    }
    return n;
  }

  fibreCount(): number { return this.geo.fibreCount; }

  resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1), h = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
    this.width = w; this.height = h;
    const pr = this.currentPixelRatio();
    if (pr !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.projBase.copy(this.camera.projectionMatrix);
    this.camDirty = true;
    this.uniforms.uRes.value.set(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr)));
    this.uniforms.uPx.value = pr;
    if (!this.running && this.lastTs >= 0) this.draw();
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true; this.lastTs = -1;
    this.raf = requestAnimationFrame(this.loop);
  }

  stop(): void { this.running = false; cancelAnimationFrame(this.raf); }

  renderFrame(timeSeconds: number): void {
    if (this.disposed) return;
    this.time = Number.isFinite(timeSeconds) ? timeSeconds : 0;
    // snap every easing to its target (and drop transient glitches)
    this.themeLin = this.theme === 'light' ? 1 : 0;
    this.fracCur.set(this.fracTgt); this.vividCur.set(this.vividTgt);
    this.cam.turn = this.camTgt.turn; this.cam.tilt = this.camTgt.tilt; this.cam.zoom = this.camTgt.zoom;
    this.frame.scale = this.frameTgt.scale; this.frame.ox = this.frameTgt.ox; this.frame.oy = this.frameTgt.oy;
    this.normaliseTurn();
    this.camDirty = true;
    this.glitchStart = -1e9;
    for (let r = 0; r < REGION_COUNT; r++) {
      if (this.burstPending[r] > 0) { this.burstStart[r] = this.time - BURST_STILL_AGE; this.burstStrength[r] = this.burstPending[r]; this.burstPending[r] = 0; }
    }
    this.lastTs = Math.max(this.lastTs, 0);
    this.draw();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    this.fibreGeom.dispose(); this.pointGeom.dispose();
    this.fibreMat.dispose(); this.pointMat.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------------------------------------
  // internals
  // ---------------------------------------------------------------------------------------------
  private validRegion(r: number): boolean { return Number.isInteger(r) && r >= 0 && r < REGION_COUNT; }

  private currentPixelRatio(): number {
    return this.pixelRatioOpt ?? clamp(globalThis.devicePixelRatio || 1, 0.5, 2);
  }

  private refreshTargets(): void {
    for (let r = 0; r < REGION_COUNT; r++) {
      const act = this.active === r;
      this.fracTgt[r] = Math.max(this.level[r] * LIT_FRAC, act ? ACTIVE_FRAC[r] : 0);
      this.vividTgt[r] = act ? 1 : 0;
    }
  }

  private triggerGlitch(): void { this.glitchStart = this.time; }

  /**
   * Close-up red cut for a region (times its vividness): once the camera is inside the network (inside 0..1) a share of
   * the active region's red fibres goes back to grey so the grey still carries the view (ref_007). Dark theme only, and
   * only while the region is on the camera's side: far-side red stays (ref_008), light-theme ink keeps its weight.
   */
  private redCut(r: number, inside: number, dark: number): number {
    return INSIDE_RED_CUT * inside * dark * this.regionNear[r];
  }

  /** keep turn values small without changing the eased difference between current and target */
  private normaliseTurn(): void {
    const k = Math.floor(this.cam.turn / 360) * 360;
    if (k !== 0) { this.cam.turn -= k; this.camTgt.turn -= k; }
  }

  /** advance animation state by dt seconds (rAF path only) */
  private step(dt: number): void {
    this.time += dt;
    const k = 1 - Math.exp(-dt / EASE_TAU), kc = 1 - Math.exp(-dt / CAM_TAU);
    const tt = this.theme === 'light' ? 1 : 0;
    const dTheme = dt / THEME_SECONDS;
    this.themeLin = tt > this.themeLin ? Math.min(tt, this.themeLin + dTheme) : Math.max(tt, this.themeLin - dTheme);
    for (let r = 0; r < REGION_COUNT; r++) {
      this.fracCur[r] += (this.fracTgt[r] - this.fracCur[r]) * k;
      this.vividCur[r] += (this.vividTgt[r] - this.vividCur[r]) * k;
      if (this.burstPending[r] > 0) { this.burstStart[r] = this.time; this.burstStrength[r] = this.burstPending[r]; this.burstPending[r] = 0; }
    }
    if (this.auto) { const d = AUTO_DEG_PER_S * dt; this.camTgt.turn += d; this.cam.turn += d; }
    this.cam.turn += (this.camTgt.turn - this.cam.turn) * kc;
    this.cam.tilt += (this.camTgt.tilt - this.cam.tilt) * kc;
    this.cam.zoom *= Math.pow(this.camTgt.zoom / this.cam.zoom, kc);
    const f = this.frame, ft = this.frameTgt;
    f.scale *= Math.pow(ft.scale / f.scale, kc);
    f.ox += (ft.ox - f.ox) * kc;
    f.oy += (ft.oy - f.oy) * kc;
    this.normaliseTurn();
    this.camDirty = true;
  }

  /** camera matrices (+ framing) and the brain's near / far distance for the current state */
  private syncCamera(): void {
    if (!this.camDirty) return;
    this.camDirty = false;
    const a = this.cam.turn * DEG, e = this.cam.tilt * DEG, d = REF_DIST / this.cam.zoom;
    const ce = Math.cos(e);
    const cam = this.camera;
    cam.position.set(Math.sin(a) * ce * d, TARGET_Y + Math.sin(e) * d, Math.cos(a) * ce * d);
    cam.lookAt(0, TARGET_Y, 0);
    cam.updateMatrixWorld(true);
    // framing: clip' = S * clip, with S scaling x/y about the viewport centre and shifting by 2*offset (NDC)
    const pe = cam.projectionMatrix.elements, be = this.projBase.elements;
    const s = this.frame.scale, tx = 2 * this.frame.ox, ty = -2 * this.frame.oy;
    for (let c = 0; c < 16; c += 4) {
      const w = be[c + 3];
      pe[c] = s * be[c] + tx * w;
      pe[c + 1] = s * be[c + 1] + ty * w;
      pe[c + 2] = be[c + 2];
      pe[c + 3] = w;
    }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    // nearest / farthest point of the brain from the camera
    const h = this.geo.hull, cp = cam.position;
    let lo = Infinity, hi = 0;
    for (let i = 0; i < h.length; i += 3) {
      const q = Math.hypot(h[i] - cp.x, h[i + 1] - cp.y, h[i + 2] - cp.z);
      if (q < lo) lo = q; if (q > hi) hi = q;
    }
    this.nearD = lo; this.farD = hi;
    // which regions sit on the camera's side (same near/far normalisation as the shaders' depth cue)
    const sx = cp.x < 0 ? -1 : 1;
    for (let r = 0; r < REGION_COUNT; r++) {
      const c = this.regionCentre;
      const q = Math.hypot(sx * c[r * 3] - cp.x, c[r * 3 + 1] - cp.y, c[r * 3 + 2] - cp.z);
      this.regionNear[r] = smooth01(0.35, 0.75, (d + 0.92 - q) / 1.84);
    }
    this.uniforms.uCamDist.value = d;
    // rows read as flat scan lines only from outside at low tilt; inside the network they are 3D rings again
    this.uniforms.uFlat.value = (1 - smooth01(12, 32, Math.abs(this.cam.tilt))) * (1 - smooth01(1.3, 2.1, this.cam.zoom));
    this.uniforms.uInside.value = smooth01(INSIDE_ZOOM, INSIDE_FULL, this.cam.zoom);
  }

  /**
   * Screen anchor of a region -> this.anc = [x, y, z, facing]. Bilateral regions use the hemisphere on the camera's
   * side (switching only once the camera is clearly past edge-on), then a facing-weighted centroid of that
   * hemisphere's surface anchors, pushed back onto the surface. Smooth in the camera parameters: no jitter.
   */
  private anchorOf(region: number): void {
    const out = this.anc, a = this.geo.anchors[region];
    const cp = this.camera.position;
    if (region === R_LIMBIC || a.count === 0) {
      out[0] = CORE[0]; out[1] = CORE[1]; out[2] = CORE[2]; out[3] = 1;
      return;
    }
    const horiz = Math.hypot(cp.x, cp.z) || 1;
    let side = this.anchorSide[region];
    if ((cp.x / horiz) * side < -SIDE_HYST) { side = -side; this.anchorSide[region] = side; }
    let sw = 0, px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < a.count; i++) {
      const x = a.pos[i * 3], y = a.pos[i * 3 + 1], z = a.pos[i * 3 + 2];
      if (x * side < -0.03) continue; // the other hemisphere (points on the midline serve both)
      const qx = a.nrm[i * 3], qy = a.nrm[i * 3 + 1], qz = a.nrm[i * 3 + 2];
      let vx = cp.x - x, vy = cp.y - y, vz = cp.z - z;
      const l = Math.hypot(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
      const f = Math.max(0, qx * vx + qy * vy + qz * vz);
      const w = f * f * f + 1e-6;
      sw += w; px += x * w; py += y * w; pz += z * w; nx += qx * w; ny += qy * w; nz += qz * w;
    }
    if (sw <= 0) { out[0] = CORE[0]; out[1] = CORE[1]; out[2] = CORE[2]; out[3] = 0; return; }
    px /= sw; py /= sw; pz /= sw;
    const nl = Math.hypot(nx, ny, nz);
    let facing = 0;
    if (nl > 1e-9) {
      nx /= nl; ny /= nl; nz /= nl;
      // the centroid of a curved patch lies under the surface: push it back out along the mean normal
      const sd = region === R_CEREBELLUM ? sdCerebellum : sdCerebrum;
      for (let it = 0; it < 3; it++) { const d = sd(px, py, pz); if (d > -0.004) break; px -= nx * d; py -= ny * d; pz -= nz * d; }
      let vx = cp.x - px, vy = cp.y - py, vz = cp.z - pz;
      const l = Math.hypot(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
      facing = nx * vx + ny * vy + nz * vz;
    }
    out[0] = px; out[1] = py; out[2] = pz; out[3] = facing;
  }

  /**
   * Camera angles facing a region, from the geometry: mean outward normal of the region's surface anchors on the +X
   * hemisphere (the side a viewer starting near turn 65 already sees), nudged towards the anchors' direction from the
   * look-at point. The limbic core has no surface; its arcs lie in the sagittal plane, so it is seen from the side.
   */
  private computeView(region: number): { turn: number; tilt: number } {
    const a = this.geo.anchors[region];
    let nx = 1, ny = 0.14, nz = 0; // limbic / fallback: lateral view
    if (region !== R_LIMBIC && a.count > 0) {
      let sx = 0, sy = 0, sz = 0, cx = 0, cy = 0, cz = 0, n = 0;
      for (let i = 0; i < a.count; i++) {
        // +X hemisphere only, and not its medial wall (it faces the other hemisphere, never the camera)
        if (a.pos[i * 3] < -0.03 || a.nrm[i * 3] < -0.15) continue;
        sx += a.nrm[i * 3]; sy += a.nrm[i * 3 + 1]; sz += a.nrm[i * 3 + 2];
        cx += a.pos[i * 3]; cy += a.pos[i * 3 + 1]; cz += a.pos[i * 3 + 2]; n++;
      }
      if (n > 0) {
        cx /= n; cy = cy / n - TARGET_Y; cz /= n;
        const sl = Math.hypot(sx, sy, sz) || 1, cl = Math.hypot(cx, cy, cz) || 1;
        nx = sx / sl + (0.5 * cx) / cl; ny = sy / sl + (0.5 * cy) / cl; nz = sz / sl + (0.5 * cz) / cl;
      }
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    const turn = wrap360(Math.atan2(nx / l, nz / l) / DEG);
    const tilt = clamp(Math.asin(clamp(ny / l, -1, 1)) / DEG, VIEW_TILT_MIN, VIEW_TILT_MAX);
    return { turn: Math.round(turn * 10) / 10, tilt: Math.round(tilt * 10) / 10 };
  }

  private draw(): void {
    if (this.disposed || this.contextLost) return;
    this.syncCamera();
    const u = this.uniforms;
    u.uTime.value = this.time;
    const th = smooth01(0, 1, this.themeLin);
    u.uTheme.value = th;
    const inside = u.uInside.value, dark = 1 - th;
    for (let r = 0; r < REGION_COUNT; r++) {
      u.uFrac.value[r] = this.fracCur[r] * (1 - this.redCut(r, inside, dark) * this.vividCur[r]);
      u.uVivid.value[r] = this.vividCur[r];
      const age = this.time - this.burstStart[r];
      let env = 0;
      if (age >= 0 && age < BURST_SECONDS) env = this.burstStrength[r] * smooth01(0, 0.12, age) * (1 - smooth01(BURST_SECONDS * 0.68, BURST_SECONDS, age));
      u.uBurst.value[r * 2] = env > 0 ? age : 0;
      u.uBurst.value[r * 2 + 1] = env;
    }
    // any region lit or active (eased with the levels): the grey recedes a little (dark theme); half as much once
    // inside the fibres, where the grey carries the view (ref_007)
    let focus = 0;
    for (let r = 0; r < REGION_COUNT; r++) focus = Math.max(focus, Math.min(1, this.fracCur[r] / LIT_FRAC));
    u.uFocus.value = focus * (1 - 0.5 * inside);
    // slice glitch: a few flickering frames, new band pattern every ~1/24 s
    const ga = this.time - this.glitchStart;
    if (ga >= 0 && ga < GLITCH_SECONDS) {
      const step = Math.floor(ga * 24);
      u.uGlitch.value = (1 - ga / GLITCH_SECONDS) * (step % 3 === 2 ? 0.35 : 1);
      u.uGlitchSeed.value = step + 1;
    } else u.uGlitch.value = 0;
    this.bg.copy(this.bgDark).lerp(this.bgLight, th);
    this.renderer.setClearColor(this.bg, 1);
    this.renderer.render(this.scene, this.camera);
  }
}
