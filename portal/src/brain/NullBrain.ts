import type { BrainCamera, BrainViewApi, RegionScreen } from './contract';

/** Substituto sem WebGL: guarda a câmera e responde com posições neutras, para o resto do portal seguir funcionando. */
export class NullBrain implements BrainViewApi {
  private cam: BrainCamera = { turn: 65, tilt: 6, zoom: 1 };
  constructor(private canvas: HTMLCanvasElement) {}
  setTheme() {}
  setRegionLevel() {}
  setActiveRegion() {}
  pulse() {}
  getCamera(): BrainCamera { return { ...this.cam }; }
  setCamera(cam: Partial<BrainCamera>) { Object.assign(this.cam, cam); }
  setAutoRotate() {}
  setFraming() {}
  regionView() { return { turn: this.cam.turn, tilt: this.cam.tilt }; }
  regionScreenPosition(): RegionScreen {
    return { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight * 0.45, visible: false, depth: 0.5 };
  }
  pickRegion(): number | null { return null; }
  litFibreCount() { return 0; }
  fibreCount() { return 0; }
  resize() {}
  start() {}
  stop() {}
  renderFrame() {}
  dispose() {}
}
