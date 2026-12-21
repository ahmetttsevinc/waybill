// A paper truck made of real hinged panels. fold = 0 is a flat A4-shaped letter, fold = 1 is the truck.
// The letter is the net of the trailer: top of the page = far side, then roof, near side and floor.

import {
  BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  MultiplyBlending, PlaneGeometry, Shape, SRGBColorSpace, type Material, type Object3D,
} from 'three';
import { PAGE_H, PAGE_W, drawLetter, drawStamp } from './letter.js';

const L = 6, H = 2.4, W = 2.2, T = 0.03; // trailer length, height, width, paper thickness
const PX = PAGE_W / L; // canvas pixels per unit
const HALF_PI = Math.PI / 2;
export const COLORS = { ink: 0x18205a, paper: 0xffffff, cobalt: 0x2b4fe0, pink: 0xf08ca5, green: 0x5fc48d, manila: 0xf6d264 };

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (x: number, a = 0, b = 1) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const paper = (color: number, map?: CanvasTexture) => new MeshStandardMaterial({ color, roughness: 0.96, metalness: 0, map: map ?? null });

export class PaperTruck {
  readonly root = new Group();
  private trailer = new Group();
  private cab = new Group();
  private running = new Group(); // chassis and wheels
  private wheels: Object3D[] = [];
  private hinge: Record<string, Group> = {};
  private highlights: Mesh[] = [];
  private ticks: Mesh[] = [];
  private stamp: Mesh | null = null;
  private ghost: MeshStandardMaterial | null = null;

  constructor(opts: { ghost?: boolean } = {}) {
    if (opts.ghost) this.ghost = new MeshStandardMaterial({ color: COLORS.pink, transparent: true, opacity: 0, roughness: 1 });
    this.root.add(this.trailer, this.cab, this.running);
    this.buildTrailer();
    this.buildCab();
    this.buildRunningGear();
    this.root.traverse((o) => { if (o instanceof Mesh && !o.userData.flat) { o.castShadow = !opts.ghost; o.receiveShadow = !opts.ghost; } });
    this.setFold(1);
  }

  private mat(m: Material): Material { return this.ghost ?? m; }

  /** A flat panel of paper hinged along one edge. `dir` is where it extends to from the hinge. */
  private panel(parent: Object3D, dir: 'x' | '-x' | 'z' | '-z', len: number, across: number, at: [number, number], outer: Material, inner: Material): Group {
    const g = new Group();
    g.position.set(at[0], 0, at[1]);
    const alongX = dir.endsWith('x'), sign = dir.startsWith('-') ? -1 : 1;
    const geo = new BoxGeometry(alongX ? len : across, T, alongX ? across : len);
    const m = new Mesh(geo, [inner, inner, outer, inner, inner, inner].map((x) => this.mat(x)));
    m.position.set(alongX ? (sign * len) / 2 : 0, 0, alongX ? 0 : (sign * len) / 2);
    g.add(m); parent.add(g);
    return g;
  }

  private buildTrailer() {
    const inner = paper(0xf1f4fb);
    if (this.ghost) {
      this.assemble(() => inner, inner);
      return;
    }
    const { canvas, marks } = drawLetter();
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
    this.assemble(() => paper(COLORS.paper, tex), inner, true);

    // Highlighter strokes and tick stamps sit on whichever panel their words were printed on.
    const zones = [
      { from: 0, to: H * PX, host: this.hinge.far, z0: -H },
      { from: H * PX, to: (H + W) * PX, host: this.hinge.roof, z0: -W / 2 },
      { from: (H + W) * PX, to: (2 * H + W) * PX, host: this.hinge.near, z0: 0 },
      { from: (2 * H + W) * PX, to: PAGE_H, host: this.hinge.floor, z0: 0 },
    ];
    const yellow = new MeshBasicMaterial({ color: 0xffe14d, blending: MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
    const tickMat = new MeshBasicMaterial({ map: new CanvasTexture(drawStamp('tick')), transparent: true, depthWrite: false });
    tickMat.map!.colorSpace = SRGBColorSpace;
    for (const k of marks) {
      const zone = zones.find((z) => k.y + k.h / 2 < z.to)!;
      const put = (m: Mesh, px: number, py: number, lift: number) => {
        m.rotation.x = -HALF_PI; m.userData.flat = true;
        m.position.set(px / PX - L / 2, T / 2 + lift, zone.z0 + (py - zone.from) / PX);
        zone.host.add(m);
      };
      const geo = new PlaneGeometry(k.w / PX, k.h / PX); geo.translate(k.w / PX / 2, 0, 0);
      const hl = new Mesh(geo, yellow); put(hl, k.x, k.y + k.h / 2, 0.006); this.highlights.push(hl);
      const tk = new Mesh(new PlaneGeometry(0.4, 0.4), tickMat); put(tk, k.end + 52, k.y + k.h / 2, 0.012);
      if (!marks.some((o) => o !== k && o.y === k.y && o.x > k.x)) this.ticks.push(tk); else tk.visible = false;
    }
    const sm = new MeshBasicMaterial({ map: new CanvasTexture(drawStamp('number')), transparent: true, depthWrite: false });
    sm.map!.colorSpace = SRGBColorSpace;
    this.stamp = new Mesh(new PlaneGeometry(2.2, 0.626), sm);
    this.stamp.rotation.set(-HALF_PI, 0, 0.05); this.stamp.position.set(1.72, T / 2 + 0.02, 0.45); this.stamp.userData.flat = true;
    this.hinge.near.add(this.stamp);
  }

  private assemble(outer: () => MeshStandardMaterial, inner: Material, printed = false) {
    const h = this.hinge;
    const roof = new Group(); this.trailer.add(roof); h.roof = roof;
    const roofMesh = new Mesh(new BoxGeometry(L, T, W), [inner, inner, outer(), inner, inner, inner].map((x) => this.mat(x))); roof.add(roofMesh);
    h.far = this.panel(roof, '-z', H, L, [0, -W / 2], outer(), inner);
    h.near = this.panel(roof, 'z', H, L, [0, W / 2], outer(), inner);
    h.floor = this.panel(h.near, 'z', W, L, [0, H], outer(), inner);
    h.front = this.panel(roof, 'x', H, W, [L / 2, 0], paper(COLORS.green), inner);
    h.back = this.panel(roof, '-x', H, W, [-L / 2, 0], paper(COLORS.pink), inner);
    if (!printed) return;
    const total = 2 * H + 2 * W;
    const slice = (m: Mesh, from: number, len: number) => {
      const uv = m.geometry.attributes.uv, top = 1 - from / total, bottom = 1 - (from + len) / total;
      for (let i = 8; i < 12; i++) uv.setY(i, uv.getY(i) > 0.5 ? top : bottom); // vertices 8-11 are the +y face
      uv.needsUpdate = true;
    };
    slice(h.far.children[0] as Mesh, 0, H); slice(roofMesh, H, W); slice(h.near.children[0] as Mesh, H + W, H); slice(h.floor.children[0] as Mesh, 2 * H + W, W);
  }

  private buildCab() {
    const LEN = 1.7, LOW = 1.15, UP = 1.3, SET = 0.42, WW = 2.16; // floor length, lower front, windscreen rise, setback, width
    const skin = paper(COLORS.cobalt), glass = paper(COLORS.ink), light = paper(COLORS.manila), white = paper(COLORS.paper);
    const h = this.hinge, c = this.cab;
    const floor = new Mesh(new BoxGeometry(LEN, T, WW), this.mat(skin)); floor.position.x = LEN / 2; c.add(floor);
    const flat = (pts: [number, number][], m: Material, y: number) => {
      const g = new ExtrudeGeometry(new Shape(pts.map(([x, z]) => ({ x, y: z })) as never), { depth: T, bevelEnabled: false });
      g.rotateX(HALF_PI); const mesh = new Mesh(g, this.mat(m)); mesh.position.y = y; return mesh;
    };
    for (const side of [1, -1]) {
      const mirror = new Group(); mirror.scale.z = side; c.add(mirror);
      const hinge = new Group(); hinge.position.z = WW / 2; mirror.add(hinge); h[side > 0 ? 'cabNear' : 'cabFar'] = hinge;
      hinge.add(flat([[0, 0], [LEN, 0], [LEN, LOW], [LEN - SET, LOW + UP], [0, LOW + UP]], skin, T / 2));
      hinge.add(flat([[0.62, LOW + 0.05], [LEN - 0.14, LOW + 0.05], [LEN - SET - 0.06, LOW + UP - 0.22], [0.62, LOW + UP - 0.22]], glass, -T / 2 - 0.004));
      hinge.add(flat([[0.62, 0.86], [0.92, 0.86], [0.92, 0.93], [0.62, 0.93]], white, -T / 2 - 0.004));
    }
    h.cabFront = this.panel(c, 'x', LOW, WW, [LEN, 0], skin, skin);
    const scr = Math.hypot(SET, UP);
    h.cabScreen = this.panel(h.cabFront, 'x', scr, WW, [LOW, 0], skin, skin);
    h.cabRoof = this.panel(h.cabScreen, 'x', LEN - SET, WW, [scr, 0], skin, skin);
    h.cabBack = this.panel(c, '-x', LOW + UP, WW, [0, 0], skin, skin);
    const stick = (host: Object3D, x: number, z: number, lx: number, lz: number, m: Material) => { const b = new Mesh(new BoxGeometry(lx, T, lz), this.mat(m)); b.position.set(x, -T, z); host.add(b); };
    stick(h.cabScreen, scr / 2, 0, scr - 0.26, WW - 0.3, glass);
    for (const z of [-0.78, 0.78]) stick(h.cabFront, 0.3, z, 0.22, 0.34, light);
    for (const x of [0.34, 0.5, 0.66]) stick(h.cabFront, x, 0, 0.06, 0.9, white);
    this.screenAngle = Math.atan2(SET, UP);
  }
  private screenAngle = 0;

  private buildRunningGear() {
    const ink = paper(COLORS.ink), hub = paper(COLORS.paper), R = 0.48;
    const beam = new Mesh(new BoxGeometry(L + 1.7, 0.16, 0.9), this.mat(ink)); beam.position.set(0.75, 0.68, 0); this.running.add(beam);
    const tyre = new CylinderGeometry(R, R, 0.34, 40), disc = new CylinderGeometry(0.23, 0.23, 0.36, 6);
    for (const x of [-2.35, -1.3, 2.35, 4.35]) for (const z of [-0.88, 0.88]) {
      const w = new Group(); w.position.set(x, R, z);
      w.add(new Mesh(tyre, this.mat(ink)), new Mesh(disc, this.mat(hub))); w.rotation.x = HALF_PI;
      this.running.add(w); this.wheels.push(w);
    }
  }

  setFold(f: number) {
    const h = this.hinge;
    // Even flat, the sheet keeps a hint of its creases.
    const side = lerp(0.035, HALF_PI, smooth(f, 0.06, 0.62)), floor = lerp(0.03, HALF_PI, smooth(f, 0.3, 0.92)), ends = lerp(Math.PI - 0.01, HALF_PI, smooth(f, 0.4, 0.86));
    h.near.rotation.x = side; h.far.rotation.x = -side; h.floor.rotation.x = floor;
    h.front.rotation.z = -ends; h.back.rotation.z = ends;
    // Keep the lowest edge above the table, wherever the panels are mid-fold.
    const low = Math.min(0, -H * Math.sin(side), -H * Math.sin(side) - W * Math.sin(side + floor), -H * Math.sin(ends));
    this.trailer.position.y = lerp(0.06, 0.8, smooth(f, 0.3, 1)) - low;

    const c = smooth(f, 0.42, 1), up = HALF_PI * c;
    this.cab.visible = f > 0.12;
    this.cab.position.set(3.32 + 13 * (1 - smooth(f, 0.12, 0.62)), lerp(0.06, 0.6, c), 0);
    h.cabNear.rotation.x = -up; h.cabFar.rotation.x = -up;
    h.cabFront.rotation.z = up; h.cabScreen.rotation.z = this.screenAngle * c; h.cabRoof.rotation.z = (HALF_PI - this.screenAngle) * c; h.cabBack.rotation.z = -up;

    const r = smooth(f, 0.72, 1);
    this.running.visible = r > 0.01; this.running.scale.setScalar(Math.max(r, 0.01));
  }

  /** 0 = nothing marked, 1 = every value highlighted, one stroke after another. */
  setHighlights(t: number) {
    const n = this.highlights.length;
    this.highlights.forEach((m, i) => { const k = smooth(t * (n + 2), i, i + 2); m.visible = k > 0.001; m.scale.x = Math.max(k, 0.001); });
  }
  setTicks(t: number) {
    const n = this.ticks.length;
    this.ticks.forEach((m, i) => { const k = smooth(t * (n + 1), i, i + 1); m.visible = k > 0.01; m.scale.setScalar(k > 0.01 ? 1 + (1 - k) * 1.2 : 0.001); });
  }
  setStamp(t: number) { if (this.stamp) { const k = smooth(t); this.stamp.visible = k > 0.02; this.stamp.scale.setScalar(1 + (1 - k) * 0.9); (this.stamp.material as MeshBasicMaterial).opacity = k; } }
  setGhost(opacity: number) { if (this.ghost) { this.ghost.opacity = opacity; this.root.visible = opacity > 0.01; } }
  roll(distance: number) { for (const w of this.wheels) w.rotation.y = -distance / 0.48; }
  dispose() {
    this.root.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat() as MeshStandardMaterial[]) { m.map?.dispose(); m.dispose(); } } });
  }
}
