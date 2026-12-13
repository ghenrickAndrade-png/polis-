import * as THREE from 'three';
import type { BrainViewApi, BrainViewOptions, BrainCamera, RegionScreen, Theme } from './contract';
/** Minimal placeholder that satisfies the contract: a point-cloud ellipsoid. */
export class BrainView implements BrainViewApi {
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private cam: BrainCamera = { turn: 300, tilt: 6, zoom: 1 }; private raf = 0; private auto = true; private pts: THREE.Points;
  constructor(private canvas: HTMLCanvasElement, opts: BrainViewOptions = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(opts.pixelRatio ?? Math.min(devicePixelRatio, 2));
    const n = 4000, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u); pos[i * 3] = r * Math.cos(a) * 0.6; pos[i * 3 + 1] = u * 0.55; pos[i * 3 + 2] = r * Math.sin(a) * 0.8; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.012, color: opts.theme === 'light' ? 0x222222 : 0xdddddd }));
    this.scene.add(this.pts);
  }
  setTheme(t: Theme) { (this.pts.material as THREE.PointsMaterial).color.set(t === 'light' ? 0x222222 : 0xdddddd); }
  setRegionLevel() {} setActiveRegion() {} pulse() {}
  getCamera() { return { ...this.cam }; }
  setCamera(c: Partial<BrainCamera>) { Object.assign(this.cam, c); }
  setAutoRotate(on: boolean) { this.auto = on; }
  setFraming() {}
  regionView() { return { turn: this.cam.turn, tilt: this.cam.tilt }; }
  regionScreenPosition(): RegionScreen { return { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2, visible: true, depth: 0 }; }
  pickRegion() { return null; } litFibreCount() { return 0; } fibreCount() { return 4000; }
  resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  start() { const loop = (t: number) => { if (this.auto) this.cam.turn = (this.cam.turn + 0.15) % 360; this.renderFrame(t / 1000); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop); }
  stop() { cancelAnimationFrame(this.raf); }
  renderFrame(_t: number) { const d = 5.2 / this.cam.zoom, a = THREE.MathUtils.degToRad(this.cam.turn), e = THREE.MathUtils.degToRad(this.cam.tilt); this.camera.position.set(Math.sin(a) * Math.cos(e) * d, Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d); this.camera.lookAt(0, -0.05, 0); this.renderer.render(this.scene, this.camera); }
  dispose() { this.stop(); this.renderer.dispose(); }
}
