// The scroll stage: one scene that runs from the hero to the last step.
// Story position: 0 truck, 1 letter, 2 half folded, 3 booked, 4 driven away.

import { AmbientLight, Color, ConeGeometry, BoxGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, Vector3, WebGLRenderer } from 'three';
import { COLORS, PaperTruck, clamp, smooth } from './truck.js';

/** One colour per copy of a paper waybill. */
export const STAGE_COLORS = ['#f7b0c0', '#a9caf8', '#f8dc84', '#9bdab4', '#9bdab4'];

//              azimuth, elevation, distance, target x, y, z, fold
const POSES = [[31, 15, 21.5, 0.95, 1.5, 0, 1], [0, 74, 22.5, 0, 0, 1.15, 0], [-24, 38, 21, 0.4, 1.5, 0.7, 0.47], [27, 20, 21.5, 0.8, 1.5, -0.7, 1], [27, 20, 21.5, 0.8, 1.5, -0.7, 1]];

export class Stage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(28, 1, 0.1, 120);
  private truck = new PaperTruck();
  private twin = new PaperTruck({ ghost: true });
  private world = new Group();
  private props: { o: Group; speed: number }[] = [];
  private story = 0;
  private shown = 0;
  private open = 1; // hero: 1 = letter, 0 = truck
  private openTarget = 0;
  private travel = 0;
  private pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  private spin = 0; private dragging: number | null = null;
  private raf = 0; private last = 0; private active = true;
  private bg = new Color();
  private probe = new Vector3();
  private observers: { disconnect(): void }[] = [];
  private off: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, private calm: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap;
    if (calm) this.open = 0;

    this.scene.add(new HemisphereLight(0xffffff, 0xc9d3f2, 1.55), new AmbientLight(0xffffff, 0.35));
    const sun = new DirectionalLight(0xffffff, 2.05);
    sun.position.set(-5, 13, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 11, bottom: -11, near: 1, far: 40 });
    this.scene.add(sun);
    const table = new Mesh(new PlaneGeometry(90, 90), new ShadowMaterial({ color: COLORS.ink, opacity: 0.2 }));
    table.rotation.x = -Math.PI / 2; table.receiveShadow = true; this.scene.add(table);
    this.twin.root.position.set(-1.7, 0, -3.9);
    this.scene.add(this.truck.root, this.twin.root, this.world);
    this.buildWorld();

    const ro = new ResizeObserver(() => this.resize()); ro.observe(host);
    const io = new IntersectionObserver(([e]) => { this.active = e.isIntersecting; if (this.active) this.start(); }); io.observe(host);
    this.observers.push(ro, io);
    const on = (t: EventTarget, n: string, f: (e: never) => void) => { t.addEventListener(n, f as EventListener, { passive: true }); this.off.push(() => t.removeEventListener(n, f as EventListener)); };
    on(window, 'pointermove', (e: PointerEvent) => {
      this.pointer.x = e.clientX / innerWidth - 0.5; this.pointer.y = e.clientY / innerHeight - 0.5;
      if (this.dragging !== null) { this.spin -= (e.clientX - this.dragging) * 0.35; this.dragging = e.clientX; }
      this.start();
    });
    on(canvas, 'pointerdown', (e: PointerEvent) => { if (e.pointerType === 'mouse') { this.dragging = e.clientX; canvas.classList.add('dragging'); } });
    on(window, 'pointerup', () => { this.dragging = null; canvas.classList.remove('dragging'); });
    on(document, 'visibilitychange', () => { if (!document.hidden) this.start(); });
    this.resize(); this.start();
  }

  private buildWorld() {
    const m = (color: number) => new MeshStandardMaterial({ color, roughness: 1, flatShading: true });
    const white = m(0xffffff), tones = [m(COLORS.green), m(0x3f9f72), m(0xffffff), m(COLORS.manila)], ink = m(COLORS.ink), cobalt = m(COLORS.cobalt), pink = m(0xe96a87);
    const add = (x: number, z: number, build: (g: Group) => void) => {
      const o = new Group(); o.position.set(x, 0, z); build(o);
      o.traverse((c) => { if (c instanceof Mesh) { c.castShadow = c.receiveShadow = true; } });
      o.userData.x = x; this.world.add(o); this.props.push({ o, speed: 1 });
    };
    const piece = (g: Group, geo: ConeGeometry | BoxGeometry | CylinderGeometry, mat: MeshStandardMaterial, y: number, ry = 0) => { const p = new Mesh(geo, mat); p.position.y = y; p.rotation.y = ry; g.add(p); return p; };
    const tree = (s: number, t: number) => (g: Group) => {
      piece(g, new CylinderGeometry(0.07 * s, 0.07 * s, 0.6 * s, 5), ink, 0.3 * s);
      piece(g, new ConeGeometry(0.72 * s, 1.3 * s, 4), tones[t], 1.15 * s, 0.5); piece(g, new ConeGeometry(0.52 * s, 1.1 * s, 4), tones[t], 1.85 * s, 0.9);
    };
    const depot = (g: Group) => { // a small paper warehouse with a pitched roof
      piece(g, new BoxGeometry(2.6, 1.3, 1.6), white, 0.65); const r = piece(g, new CylinderGeometry(1.02, 1.02, 2.7, 3), pink, 1.72); r.rotation.set(0, 0, Math.PI / 2); r.scale.set(0.8, 1, 1);
      const d = piece(g, new BoxGeometry(0.8, 0.85, 0.04), cobalt, 0.43); d.position.z = 0.82;
    };
    for (let i = 0; i < 9; i++) add(-18 + i * 4, 2.35, (g) => { const d = new Mesh(new BoxGeometry(1.7, 0.015, 0.16), white); d.position.y = 0.012; g.add(d); });
    [[-15, -4.6, 1.2, 0], [-12.4, -6.4, 1.6, 1], [-6.2, -5.1, 1, 2], [-3, -7, 1.7, 0], [3.4, -5.6, 1.25, 1], [5.2, -6.6, 1.5, 3], [12, -5, 1.1, 0], [15.4, -7, 1.7, 1], [-9, 4.9, 0.7, 0], [8.6, 5.2, 0.8, 2]].forEach(([x, z, s, t]) => add(x, z, tree(s, t)));
    add(-9.3, -6.2, depot); add(9, -6.4, depot);
  }

  /** Story position from the scroll, 0 to 4. */
  setStory(s: number) { this.story = s; if (this.calm) this.shown = s; this.start(); }
  /** Hero button: lay the letter flat, or fold it back into a truck. */
  setOpen(open: boolean) { this.openTarget = open ? 1 : 0; if (this.calm) this.open = this.openTarget; this.start(); }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix(); this.start();
  }

  start() { if (!this.raf && this.active && !document.hidden) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min((now - this.last) / 1000, 0.05); this.last = now;
    const ease = (k: number) => 1 - Math.exp(-k * dt);
    this.shown += (this.story - this.shown) * ease(9);
    if (!this.calm) this.open += clamp(this.openTarget - this.open, -dt / 1.9, dt / 1.9);
    this.pointer.sx += (this.pointer.x - this.pointer.sx) * ease(4); this.pointer.sy += (this.pointer.y - this.pointer.sy) * ease(4);
    if (this.dragging === null) this.spin *= Math.exp(-1.6 * dt);
    this.draw(dt);
    const settled = this.calm && Math.abs(this.story - this.shown) < 0.0005 && Math.abs(this.spin) < 0.05 && this.dragging === null;
    if (!settled) { if (this.active && !document.hidden) this.raf = requestAnimationFrame(this.frame); }
  };

  private draw(dt: number) {
    const s = clamp(this.shown, 0, 4), hero = 1 - smooth(s, 0, 0.35), letter = smooth(this.open) * hero;
    const i = Math.min(3, Math.floor(s)), k = smooth(s - i, 0.12, 0.88);
    const mix = (a: number[], b: number[], t: number) => a.map((v, n) => v + (b[n] - v) * t);
    let p = mix(POSES[i], POSES[i + 1], k);
    if (letter) p = mix(p, POSES[1], letter);
    const [az, el, dist, tx, ty, tz, fold] = p;

    this.truck.setFold(fold);
    this.truck.setHighlights(smooth(s, 0.5, 0.96)); this.truck.setTicks(smooth(s, 1.6, 2.2)); this.truck.setStamp(smooth(s, 2.86, 3.02));
    const away = smooth(s, 3.2, 4);
    this.twin.setGhost(0.88 * smooth(s, 2.5, 2.72) * (1 - smooth(s, 2.8, 2.97)));

    const moving = smooth(fold, 0.95, 1);
    if (!this.calm) this.travel += dt * 2.1 * moving;
    const travel = this.travel + away * 22;
    this.truck.root.position.x = away * 24;
    this.truck.root.position.y = this.calm ? 0 : Math.sin(this.travel * 5.2) * 0.012 * moving;
    this.truck.roll(travel); this.twin.roll(travel);
    const near = smooth(fold, 0.86, 1); this.world.visible = near > 0.01;
    for (const { o } of this.props) {
      const x = MathUtils.euclideanModulo(o.userData.x - this.travel + 18, 36) - 18; o.position.x = x;
    }

    // Wide screens: subject on the right, text on the left. Narrow: subject above the text.
    const { clientWidth: w, clientHeight: h } = this.host, wide = w > 900;
    const fit = wide ? Math.max(1, 1.62 / (w / h)) : Math.max(1.1, 1.02 / (w / h)) * 1.02;
    const a = MathUtils.degToRad(az + this.pointer.sx * 9 + this.spin * (1 - letter * 0.7)), e = MathUtils.degToRad(clamp(el + this.pointer.sy * 5, 4, 84));
    const target = new Vector3(tx, ty, tz), d = dist * fit;
    this.camera.position.set(target.x + d * Math.sin(a) * Math.cos(e), target.y + d * Math.sin(e), target.z + d * Math.cos(a) * Math.cos(e));
    this.camera.lookAt(target);
    this.camera.setViewOffset(w, h, wide ? -w * 0.235 : 0, wide ? 0 : h * 0.235, w, h);
    this.camera.updateMatrixWorld();
    // Scenery pops up at the edge and folds away before it reaches the text column.
    for (const { o } of this.props) {
      const side = wide ? smooth(this.probe.copy(o.position).project(this.camera).x, 0.02, 0.2) : 1;
      o.scale.setScalar(Math.max(0.001, near * side * smooth(18 - Math.abs(o.position.x), 0, 2.5)));
    }

    this.bg.set(STAGE_COLORS[i]).lerp(new Color(STAGE_COLORS[i + 1]), k);
    this.host.style.backgroundColor = `#${this.bg.getHexString()}`;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf); this.raf = 0; this.active = false;
    this.observers.forEach((o) => o.disconnect()); this.off.forEach((f) => f());
    this.truck.dispose(); this.twin.dispose(); this.renderer.dispose();
  }
}
