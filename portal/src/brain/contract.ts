/**
 * Shared contract for the fibre-brain renderer. The portal shell is written against this file ONLY.
 * Coordinates: right-handed, +Y up, +Z anterior (the brain's front / forehead side), X lateral
 * (bilaterally symmetric). The whole brain (cerebrum + cerebellum + stem) fits in a sphere of radius ~1
 * centred near the origin.
 */
export type Theme = 'dark' | 'light';
/** The canvas is opaque and clears to these (the page behind uses the same colours). */
export const THEME_BG: Record<Theme, string> = { dark: '#070608', light: '#f1eff4' };

/** Fixed region indices. Every fibre belongs to exactly one region. */
export const REGION = {
  FRONTAL: 0,    // anterior cerebrum (both hemispheres)
  CENTRAL: 1,    // motor/sensory strip: the band over the top between frontal and parietal
  PARIETAL: 2,   // upper posterior
  OCCIPITAL: 3,  // rear pole
  TEMPORAL: 4,   // lower lateral lobes (both sides)
  LIMBIC: 5,     // deep core: callosal arcs, cingulate, thalamus area
  CEREBELLUM: 6, // cerebellum + brainstem (the horizontal "scan-line" base)
} as const;
export const REGION_COUNT = 7;

export interface BrainViewOptions {
  seed?: number;        // deterministic generation; same seed => same brain
  theme?: Theme;
  pixelRatio?: number;  // defaults to min(devicePixelRatio, 2)
}

export interface BrainCamera {
  /** degrees about +Y, wraps 0..360. 0 = camera on +Z looking at the brain's front; 90 = camera on +X. */
  turn: number;
  /** camera elevation in degrees, clamped to about [-35, 60]. */
  tilt: number;
  /** 1 = default framing (whole brain incl. stem spans ~60% of viewport height). >1 moves in; ~3+ is inside the fibres. */
  zoom: number;
}

/**
 * `x`,`y`: canvas-relative CSS px of the anchor. `depth`: 0 = nearest point of the brain to the camera,
 * 1 = farthest. `visible`: the anchor is on the camera-facing half and inside the canvas.
 */
export interface RegionScreen { x: number; y: number; visible: boolean; depth: number; }

/** Extra framing on top of the camera, for layout. Never changes what getCamera() reports. */
export interface BrainFraming {
  /** multiplies the default on-screen size (narrow viewports use < 1) */
  scale: number;
  /** shift of the brain's centre in viewport fractions (-0.5..0.5); +x right, +y down */
  offsetX: number;
  offsetY: number;
}

export interface BrainViewApi {
  setTheme(theme: Theme): void;
  /** Persistent "lit" amount per region, 0..1. Lit fibres are red; 0 = neutral white/grey. Animates smoothly. */
  setRegionLevel(region: number, level: number): void;
  /** The focused region: rendered clearly red + slightly brighter (like the reference stills). null = none. */
  setActiveRegion(region: number | null): void;
  /** Transient burst: bright pulses race along that region's fibres for ~1.5 s. */
  pulse(region: number, strength?: number): void;
  getCamera(): BrainCamera;
  /** Partial update. Eases to the target unless immediate; `turn` eases along the shortest arc. */
  setCamera(cam: Partial<BrainCamera>, opts?: { immediate?: boolean }): void;
  setAutoRotate(on: boolean): void;
  /** Layout framing (size + position of the brain in the canvas). Eases unless immediate. */
  setFraming(f: Partial<BrainFraming>, opts?: { immediate?: boolean }): void;
  /**
   * Camera angles that bring the region's anchor to face the viewer (used to "turn the brain to" a region).
   * `turn` in 0..360, `tilt` inside the camera's tilt clamp. Pure function of the geometry: no side effects.
   */
  regionView(region: number): { turn: number; tilt: number };
  /** Canvas-relative CSS px of the region's visual anchor (a point on/near its fibres facing the camera when possible). */
  regionScreenPosition(region: number): RegionScreen;
  /** Region under a canvas-relative CSS px point, or null. */
  pickRegion(x: number, y: number): number | null;
  /** Count of fibres currently red/lit (for a HUD number). */
  litFibreCount(): number;
  /** Total fibres. */
  fibreCount(): number;
  resize(): void;
  start(): void;   // begin requestAnimationFrame loop
  stop(): void;
  /** Render exactly one frame at absolute time t (seconds) with all easing snapped to targets. Used for tests/screenshots. */
  renderFrame(timeSeconds: number): void;
  dispose(): void;
}

export interface BrainViewCtor { new (canvas: HTMLCanvasElement, opts?: BrainViewOptions): BrainViewApi; }
