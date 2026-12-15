// The 3D ramen bowl: a fully procedural Three.js model (no external model files),
// driven by a "pose" that the page's scroll position decides.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from './textures.js';

const BROTH_Y = 1.6; // broth surface height, in bowl space (a full bowl)
const CENTER_Y = 1.0; // the bowl pivots around this height
const CHOP_L = 4.2; // chopstick length
const LIFT_RAISE = 2.0; // how high the chopsticks pull the noodles
const FOV = 35;
const CAM_Z = 10;
const HALF_H = CAM_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2)); // visible half height at z = 0

const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
// Hand the main thread back to the browser for a moment (keeps the page responsive while loading).
const breathe = () => new Promise((r) => setTimeout(r, 0));
const easeOutBack = (t) => {
  const c1 = 1.3;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

// Height of the noodle mound at (x, z), so toppings sit on top of it.
function surfaceY(x, z) {
  const d = Math.hypot(x, z);
  return BROTH_Y + 0.02 + 0.18 * Math.max(0, 1 - (d / 1.9) ** 2);
}

// Exploded-view slot on a flattened arc above the bowl (rig space).
function arc(deg, rx = 3.3, ry = 2.1, cy = 1.25) {
  const a = THREE.MathUtils.degToRad(deg);
  return new THREE.Vector3(Math.cos(a) * rx, cy + Math.sin(a) * ry, 0.3);
}

export class RamenScene {
  constructor(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
    this.camera.position.set(0, 0, CAM_Z);

    this.rig = new THREE.Group(); // placed on screen by the pose
    this.rig.rotation.order = 'YXZ';
    this.scene.add(this.rig);
    this.spinner = new THREE.Group(); // slow turntable spin
    this.spinner.position.y = -CENTER_Y;
    this.rig.add(this.spinner);

    this.intro = 0;
    this.quality = 1; // lowered automatically on devices that can't keep up
    this.adaptive = true;
    this._ft = 0;
    this._slow = 0;
    this.spin = 0;
    this.time = 0;
    this.vel = 0;
    this.ptr = { x: 0, y: 0 };
    this.pose = { rx: 0.5, ry: 0, explode: 0, lift: 0, steam: 1, expo: 1 };
    this.cur = null; // stage the bowl is drawn in
    this.show = 0; // 0..1 while hopping between stages
    this.growing = false;
    this.dustAmt = 0;
    this.bowlScreen = { x: 0, y: 0, d: 0, vis: 0 };
    this.toppings = [];
    this._hulls = {};

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._q3 = new THREE.Quaternion();
    this._x = new THREE.Vector3(1, 0, 0);
    this._v3 = new THREE.Vector3();
    this._qr = new THREE.Quaternion();
    this._qs = new THREE.Quaternion();
    this._q4 = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._b = { x0: 0, x1: 0, y0: 0, y1: 0 };

    this.resize();
  }

  // Build the bowl a piece at a time, then get the graphics card ready, so loading never
  // freezes the page for long (the preloader's counter keeps moving). Call once, then show.
  async load() {
    const steps = [
      () => {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environmentIntensity = 0.75;
        pmrem.dispose();
        this._addLights();
      },
      () => this._buildBowl(),
      () => this._buildBroth(),
      () => this._buildNoodles(),
      () => this._buildToppings(),
      () => {
        this._buildChopsticks();
        this._buildSteam();
        this._buildDust();
      },
    ];
    for (const step of steps) {
      await breathe();
      step();
    }
    // Compile the shaders (in the background where the browser supports it)...
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch {
      this.renderer.compile(this.scene, this.camera);
    }
    // ...then draw each part once while the preloader still covers the canvas. The first
    // draw of an object uploads it to the graphics card, which is slow; spread it out.
    const parts = [];
    this.scene.traverse((o) => {
      if (o.isMesh || o.isPoints || o.isSprite) parts.push(o);
    });
    const was = parts.map((o) => o.visible);
    parts.forEach((o) => { o.visible = false; });
    let since = performance.now();
    for (const o of parts) {
      o.visible = true;
      this.renderer.render(this.scene, this.camera);
      o.visible = false;
      if (performance.now() - since > 30) {
        await breathe();
        since = performance.now();
      }
    }
    parts.forEach((o, i) => { o.visible = was[i]; });
    this.renderer.clear();
  }

  _addLights() {
    const key = new THREE.DirectionalLight(0xfff0e0, 2.6);
    key.position.set(3, 7, 7);
    this.scene.add(key);

    const top = new THREE.DirectionalLight(0xffffff, 1.1);
    top.position.set(-1, 10, 2);
    this.scene.add(top);

    const rimL = new THREE.PointLight(0xff2020, 70, 30, 2);
    rimL.position.set(-6, 2.5, -3);
    this.scene.add(rimL);

    const rimR = new THREE.PointLight(0xff3b2f, 45, 30, 2);
    rimR.position.set(6, -1.5, -3);
    this.scene.add(rimR);

    this.scene.add(new THREE.HemisphereLight(0xffe9dc, 0x2a0000, 0.6));
  }

  _buildBowl() {
    const v2 = ([x, y]) => new THREE.Vector2(x, y);
    const outer = [
      [0.001, 0], [0.82, 0], [0.88, 0.03], [0.9, 0.15], [0.98, 0.2], [1.38, 0.4],
      [1.74, 0.74], [1.98, 1.16], [2.1, 1.56], [2.14, 1.88], [2.11, 1.97],
    ].map(v2);
    const inner = [
      [2.11, 1.97], [2.06, 1.995], [2.02, 1.93], [1.99, 1.66], [1.9, 1.3],
      [1.68, 0.92], [1.3, 0.56], [0.75, 0.33], [0.001, 0.28],
    ].map(v2);

    const outerMat = new THREE.MeshPhysicalMaterial({
      map: T.bowlOuterTexture(),
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      side: THREE.DoubleSide,
    });
    const innerMat = new THREE.MeshPhysicalMaterial({
      color: 0xb81d23,
      roughness: 0.26,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      side: THREE.DoubleSide,
    });
    this.spinner.add(new THREE.Mesh(new THREE.LatheGeometry(outer, 128), outerMat));
    this.spinner.add(new THREE.Mesh(new THREE.LatheGeometry(inner, 128), innerMat));
  }

  _buildBroth() {
    const geo = new THREE.RingGeometry(0.0001, 2.0, 96, 14);
    geo.rotateX(-Math.PI / 2);
    this.brothBase = geo.attributes.position.array.slice();
    const mat = new THREE.MeshPhysicalMaterial({
      map: T.brothTexture(),
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
    this.broth = new THREE.Mesh(geo, mat);
    this.broth.position.y = BROTH_Y;
    this.spinner.add(this.broth);
  }

  // Give every vertex of a geometry one colour (lets merged noodles vary in tone).
  _paint(geo, color) {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = color.r;
      arr[i * 3 + 1] = color.g;
      arr[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  }

  // Curly ramen noodles: tight kinks sideways and up/down, half sunk in the broth.
  _buildNoodles() {
    const R = T.rng(21);
    const geos = [];
    const cA = new THREE.Color(0xefc977);
    const cB = new THREE.Color(0xd09640);
    const col = new THREE.Color();
    const layers = [
      { n: 30, ang: -0.35, lift: 0 },
      { n: 22, ang: 1.1, lift: 0.04 },
    ];
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        const ang = L.ang + (R() - 0.5) * 0.5;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);
        const off = ((i + R()) / L.n - 0.5) * 3.5;
        const half = Math.sqrt(Math.max(0.05, 1.86 ** 2 - off ** 2));
        const kinks = 9 + R() * 6;
        const amp = 0.045 + R() * 0.025;
        const ph = R() * 6.28;
        const pts = [];
        const N = 140;
        for (let k = 0; k <= N; k++) {
          const u = k / N;
          const along = (u * 2 - 1) * half;
          const w = u * kinks * Math.PI * 2 + ph;
          const side = off + Math.sin(w) * amp + Math.sin(u * 3 + ph) * 0.12;
          let x = dx * along - dz * side;
          let z = dz * along + dx * side;
          const d = Math.hypot(x, z);
          if (d > 1.88) {
            x *= 1.88 / d;
            z *= 1.88 / d;
          }
          const y = surfaceY(x, z) - 0.06 + L.lift + Math.cos(w) * 0.03 + Math.sin(u * 5 + ph) * 0.03;
          pts.push(new THREE.Vector3(x, y, z));
        }
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 260, 0.036, 5, false);
        geos.push(this._paint(tube, col.copy(cA).lerp(cB, R())));
      }
    }
    this.noodleMat = new THREE.MeshPhysicalMaterial({
      color: 0xc8c8c8, // tames the bright key light so the yellow survives tone mapping
      vertexColors: true,
      roughness: 0.42,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    });
    this.spinner.add(new THREE.Mesh(mergeGeometries(geos), this.noodleMat));
    geos.forEach((g) => g.dispose());
  }

  // opts.scale: size while exploded. opts.pack: children that gather closer while exploded.
  _addTopping(key, group, basePos, targetPos, targetEuler, opts = {}) {
    this.rig.add(group);
    // Phones get a 2-column stack above the bowl instead of the wide arc.
    const i = this.toppings.length;
    const col = [0, 2, 4].includes(i) ? -1 : 1;
    const row = [0, 5].includes(i) ? 0 : [1, 4].includes(i) ? 1 : 2;
    this.toppings.push({
      key,
      group,
      basePos,
      baseQuat: new THREE.Quaternion(),
      target: targetPos,
      targetNarrow: new THREE.Vector3(col * 1.3, 2.95 + row * 1.45, 0.3),
      targetQuat: new THREE.Quaternion().setFromEuler(targetEuler),
      scale: opts.scale ?? 1,
      pack: opts.pack || null,
      e: 0,
      label: null,
    });
  }

  _buildToppings() {
    const R = T.rng(5);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eu = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    // smooth pseudo-noise from a position, so shared box corners move together (no cracks)
    const noise = (x, y, z) => Math.sin(x * 37.1 + y * 11.7) * Math.cos(z * 23.3 + x * 7.9);

    // ---- Shredded chicken: irregular pulled pieces in a pile
    const chickenMat = new THREE.MeshStandardMaterial({ map: T.fibreTexture(), roughness: 0.62 });
    const chicken = new THREE.Group();
    for (let i = 0; i < 13; i++) {
      const len = 0.36 + R() * 0.3;
      const h = 0.07 + R() * 0.05;
      const w = 0.1 + R() * 0.07;
      const geo = new THREE.BoxGeometry(len, h, w, 10, 2, 2);
      const pos = geo.attributes.position;
      const bend = (R() - 0.5) * 0.14;
      const twist = (R() - 0.5) * 0.7;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k);
        let y = pos.getY(k);
        let z = pos.getZ(k);
        const u = x / (len / 2);
        const taper = 1 - 0.45 * u ** 4;
        y *= taper;
        z *= taper;
        const a = u * twist;
        const ty = y * Math.cos(a) - z * Math.sin(a);
        const tz = y * Math.sin(a) + z * Math.cos(a);
        const n = noise(x, y, z) * 0.014;
        pos.setXYZ(k, x, ty + bend * (1 - u * u) + n, tz + n);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, chickenMat);
      const a = R() * Math.PI * 2;
      const r = Math.sqrt(R()) * 0.42;
      m.position.set(Math.cos(a) * r, R() * 0.1 + (0.42 - r) * 0.22, Math.sin(a) * r);
      m.rotation.set((R() - 0.5) * 0.6, R() * Math.PI, (R() - 0.5) * 0.5);
      chicken.add(m);
    }

    // ---- Jammy eggs: two halves leaning on the left wall, cut faces up
    const eggWhite = new THREE.MeshPhysicalMaterial({ color: 0xe9e5dc, roughness: 0.3, clearcoat: 0.45 });
    const eggCut = new THREE.MeshPhysicalMaterial({ color: 0xb4b4b4, map: T.eggTexture(), roughness: 0.5, clearcoat: 0.3 });
    const domeGeo = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI);
    const capGeo = new THREE.CircleGeometry(1, 40);
    capGeo.rotateY(Math.PI);
    const makeEgg = () => {
      const h = new THREE.Group();
      const inner = new THREE.Group();
      inner.add(new THREE.Mesh(domeGeo, eggWhite), new THREE.Mesh(capGeo, eggCut));
      inner.scale.set(0.34, 0.47, 0.3);
      inner.rotation.x = Math.PI / 2;
      h.add(inner);
      return h;
    };
    const egg = new THREE.Group();
    const e1 = makeEgg();
    // halves lean on the bowl wall, cut faces tipped up toward the centre (+x)
    e1.position.set(0.0, 0.04, -0.34);
    e1.rotation.set(0.12, 0.35, -0.5);
    const e2 = makeEgg();
    e2.position.set(0.12, 0.0, 0.34);
    e2.rotation.set(-0.1, -0.3, -0.42);
    egg.add(e1, e2);

    // ---- Bok choy: two halves, pale stems with leafy green tops
    const stemMat = new THREE.MeshPhysicalMaterial({ color: 0xc9de94, roughness: 0.35, clearcoat: 0.4 });
    const faceMat = new THREE.MeshStandardMaterial({ map: T.bokFaceTexture(), roughness: 0.4 });
    const leafMat = new THREE.MeshStandardMaterial({ map: T.bokLeafTexture(), roughness: 0.5, side: THREE.DoubleSide, alphaTest: 0.5 });
    const stemDome = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI);
    const stemCap = new THREE.CircleGeometry(1, 40);
    stemCap.rotateY(Math.PI);
    const leafGeo = (len, wid, droop) => {
      const g = new THREE.PlaneGeometry(len, wid, 14, 8);
      g.translate(len / 2, 0, 0); // stem joint at x = 0
      g.rotateX(-Math.PI / 2); // lie flat
      const pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k);
        const z = pos.getZ(k);
        const u = x / len;
        const v = z / (wid / 2);
        pos.setY(k, -droop * u * u + 0.07 * v * v + 0.025 * Math.sin(u * 14 + v * 3) * Math.abs(v));
      }
      g.computeVertexNormals();
      return g;
    };
    const makeBok = (len) => {
      const h = new THREE.Group();
      const stem = new THREE.Group();
      stem.add(new THREE.Mesh(stemDome, stemMat), new THREE.Mesh(stemCap, faceMat));
      stem.scale.set(len * 0.5, 0.2, 0.12);
      stem.rotation.x = Math.PI / 2;
      const l1 = new THREE.Mesh(leafGeo(len * 0.95, 0.75, 0.22), leafMat);
      l1.position.set(len * 0.3, 0.02, 0);
      const l2 = new THREE.Mesh(leafGeo(len * 0.8, 0.6, 0.12), leafMat);
      l2.position.set(len * 0.26, 0.06, 0.06);
      l2.rotation.y = 0.25;
      h.add(stem, l1, l2);
      return h;
    };
    const bok = new THREE.Group();
    const b1 = makeBok(0.95);
    b1.position.set(-0.85, 0, -0.45);
    b1.rotation.set(0, 0.12, 0.05);
    const b2 = makeBok(0.8);
    b2.position.set(0.7, -0.02, 0.45);
    b2.rotation.set(0, 1.4, -0.05);
    bok.add(b1, b2);
    const bokPack = [
      { obj: b1, from: b1.position.clone(), to: new THREE.Vector3(-0.45, 0.05, -0.2) },
      { obj: b2, from: b2.position.clone(), to: new THREE.Vector3(0.35, -0.05, 0.25) },
    ];

    // ---- Jalapeño rings
    const jalTop = new THREE.MeshPhysicalMaterial({ map: T.jalapenoTexture(), roughness: 0.3, clearcoat: 0.7 });
    const jalSide = new THREE.MeshPhysicalMaterial({ color: 0x1d4f17, roughness: 0.25, clearcoat: 0.8 });
    const jalGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.035, 28);
    const jal = new THREE.Group();
    const jalC = { x: 0.15, z: 0.5 };
    const jalY = surfaceY(jalC.x, jalC.z) + 0.08;
    const jalPack = [];
    const packed = [[-0.34, 0, 0], [0, 0.06, 0.03], [0.34, 0, 0], [0.17, 0.16, -0.12]];
    [[-0.55, 0.1], [1.0, -0.5], [-0.35, 1.15], [0.6, 1.25]].forEach(([x, z], i) => {
      const m = new THREE.Mesh(jalGeo, [jalSide, jalTop, jalTop]);
      m.position.set(x - jalC.x, surfaceY(x, z) + 0.07 - jalY, z - jalC.z);
      m.rotation.set((R() - 0.5) * 0.4, R() * 3, (R() - 0.5) * 0.4);
      jal.add(m);
      jalPack.push({ obj: m, from: m.position.clone(), to: new THREE.Vector3(...packed[i]) });
    });

    // ---- Cilantro leaves + spring onion rings, scattered in clusters
    const herbs = new THREE.Group();
    const herbC = { x: 0, z: 0.2 };
    const herbY = surfaceY(herbC.x, herbC.z) + 0.1;
    const clusters = [[-0.3, 0.6], [0.5, 0.1], [-0.6, -0.3], [0.2, 0.9], [0.9, 0.7], [-0.1, -0.2]];
    const cil = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.26, 0.26),
      new THREE.MeshStandardMaterial({ map: T.cilantroTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55 }),
      42,
    );
    for (let i = 0; i < 42; i++) {
      const [cx, cz] = clusters[i % clusters.length];
      const x = cx + (R() - 0.5) * 0.32;
      const z = cz + (R() - 0.5) * 0.32;
      p.set(x - herbC.x, surfaceY(x, z) + 0.13 + R() * 0.06 - herbY, z - herbC.z);
      eu.set(-Math.PI / 2 + (R() - 0.5) * 0.9, R() * Math.PI * 2, (R() - 0.5) * 0.5, 'YXZ');
      sc.setScalar(0.8 + R() * 0.5);
      cil.setMatrixAt(i, m4.compose(p, q.setFromEuler(eu), sc));
    }
    const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.05, 0.016, 6, 14), new THREE.MeshStandardMaterial({ roughness: 0.45 }), 34);
    const gA = new THREE.Color(0x4f9f30);
    const gB = new THREE.Color(0xb5dd78);
    const gc = new THREE.Color();
    for (let i = 0; i < 34; i++) {
      const [cx, cz] = clusters[(i * 5) % clusters.length];
      const x = cx + (R() - 0.5) * 0.5;
      const z = cz + (R() - 0.5) * 0.5;
      p.set(x - herbC.x, surfaceY(x, z) + 0.12 - herbY, z - herbC.z);
      eu.set(Math.PI / 2 + (R() - 0.5) * 0.9, 0, (R() - 0.5) * 0.9);
      sc.set(1, 1, 1.6);
      rings.setMatrixAt(i, m4.compose(p, q.setFromEuler(eu), sc));
      rings.setColorAt(i, gc.copy(gA).lerp(gB, R()));
    }
    herbs.add(cil, rings);

    // ---- Soft sautéed onion strips
    const onionMat = new THREE.MeshPhysicalMaterial({ color: 0xc98d45, roughness: 0.2, clearcoat: 0.9, emissive: 0x2a1400 });
    const onion = new THREE.Group();
    const onionPack = [];
    for (let i = 0; i < 9; i++) {
      const geo = new THREE.TorusGeometry(0.18 + R() * 0.1, 0.022, 6, 24, Math.PI * (0.55 + R() * 0.4));
      const m = new THREE.Mesh(geo, onionMat);
      const a = R() * Math.PI * 2;
      const r = Math.sqrt(R()) * 0.5;
      const x = 0.7 + Math.cos(a) * r;
      const z = 0.75 + Math.sin(a) * r;
      m.position.set(x - 0.7, surfaceY(x, z) + 0.06 - (surfaceY(0.7, 0.75) + 0.06), z - 0.75);
      m.rotation.set(Math.PI / 2 + (R() - 0.5) * 0.7, (R() - 0.5) * 0.5, R() * Math.PI * 2);
      m.scale.set(1, 1, 0.5);
      onion.add(m);
      onionPack.push({ obj: m, from: m.position.clone(), to: new THREE.Vector3((R() - 0.5) * 0.4, (R() - 0.5) * 0.15, (R() - 0.5) * 0.3) });
    }

    // Order = left-to-right order on the exploded arc and the stagger order.
    this._addTopping('chicken', chicken, new THREE.Vector3(0.25, surfaceY(0.25, 0.3) + 0.08, 0.3), arc(162), new THREE.Euler(0.7, 0, 0));
    this._addTopping('jalapeno', jal, new THREE.Vector3(jalC.x, jalY, jalC.z), arc(141), new THREE.Euler(1.15, 0, 0), { scale: 1.1, pack: jalPack });
    this._addTopping('bokchoy', bok, new THREE.Vector3(0.45, BROTH_Y + 0.12, -0.55), arc(106, 3.3, 2.25), new THREE.Euler(0.9, 0.15, 0), { scale: 0.92, pack: bokPack });
    this._addTopping('herbs', herbs, new THREE.Vector3(herbC.x, herbY, herbC.z), arc(76), new THREE.Euler(0.9, 0, 0), { scale: 0.68 });
    this._addTopping('onion', onion, new THREE.Vector3(0.7, surfaceY(0.7, 0.75) + 0.06, 0.75), arc(46), new THREE.Euler(0.8, 0, 0), { scale: 1.2, pack: onionPack });
    this._addTopping('egg', egg, new THREE.Vector3(-1.3, surfaceY(-1.3, 0.3) + 0.16, 0.3), arc(18), new THREE.Euler(0.3, -0.5, 0.2));

    // Each topping's own size, used to fit the exploded view inside its stage.
    // Measured as they float in the exploded view (packed pieces sit closer together).
    for (const tp of this.toppings) {
      if (tp.pack) for (const pk of tp.pack) pk.obj.position.copy(pk.to);
      tp.group.updateMatrixWorld(true);
      tp.localBox = new THREE.Box3().setFromObject(tp.group);
      tp.radius = tp.localBox.getBoundingSphere(new THREE.Sphere()).radius;
      if (tp.pack) for (const pk of tp.pack) pk.obj.position.copy(pk.from);
    }
  }

  _buildChopsticks() {
    const red = new THREE.MeshPhysicalMaterial({ color: 0xed1b24, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
    const black = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0b, roughness: 0.3, clearcoat: 1 });
    const L = CHOP_L;
    const stickGeo = new THREE.CylinderGeometry(0.048, 0.02, L, 18);
    stickGeo.translate(0, L / 2, 0); // tip at the origin, handle up +y
    const capGeo = new THREE.CylinderGeometry(0.052, 0.046, 1.0, 18);
    capGeo.translate(0, L - 0.5, 0);
    const chop = new THREE.Group();
    for (const s of [-1, 1]) {
      const st = new THREE.Group();
      st.add(new THREE.Mesh(stickGeo, red), new THREE.Mesh(capGeo, black));
      st.position.x = s * 0.055;
      st.rotation.z = -s * 0.028;
      chop.add(st);
    }
    this.chop = chop;
    this.rig.add(chop);

    // Resting across the rim (spinner space): both ends sit on the rim, so the chopsticks
    // never reach past the bowl. Grabbing noodles (rig space): leaning out to the right.
    this.chopRest = {
      pos: new THREE.Vector3(-2.08, 2.03, -0.55),
      quat: new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)),
      ),
    };
    this.chopGrab = {
      pos: new THREE.Vector3(0.25, BROTH_Y - CENTER_Y + 0.04, 0.35),
      quat: new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(0.7, 1, 0.45).normalize()),
    };

    // Noodles hanging from the chopsticks, built 1 unit long and stretched as they rise.
    const R = T.rng(77);
    const geos = [];
    const tone = new THREE.Color();
    for (let i = 0; i < 12; i++) {
      const sx = (R() - 0.5) * 0.16;
      const sz = (R() - 0.5) * 0.16;
      const f = 10 + R() * 6; // curly, like the noodles in the bowl
      const ph = R() * 6.28;
      const pts = [];
      for (let k = 0; k <= 60; k++) {
        const v = k / 60;
        pts.push(new THREE.Vector3(
          sx * (0.3 + v) + Math.sin(v * f * Math.PI + ph) * 0.04,
          -v,
          sz * (0.3 + v) + Math.cos(v * f * Math.PI + ph) * 0.035,
        ));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.036, 5, false);
      geos.push(this._paint(tube, tone.setHex(0xefc977).lerp(new THREE.Color(0xd09640), R())));
    }
    this.hang = new THREE.Mesh(mergeGeometries(geos), this.noodleMat);
    this.hang.visible = false;
    this.rig.add(this.hang);
    geos.forEach((g) => g.dispose());
  }

  _seedSteam(s) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 1.5;
    s.x = Math.cos(a) * r;
    s.z = Math.sin(a) * r;
    s.drift = (Math.random() - 0.5) * 0.6;
    return s;
  }

  _buildSteam() {
    const tex = T.steamTexture();
    this.steam = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, color: 0xfff4ec });
      const sp = new THREE.Sprite(mat);
      this.scene.add(sp);
      this.steam.push(this._seedSteam({ sp, life: Math.random(), speed: 0.11 + Math.random() * 0.08, rot: (Math.random() - 0.5) * 0.6 }));
    }
  }

  _buildDust() {
    const R = T.rng(99);
    const N = 320;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (R() - 0.5) * 26;
      pos[i * 3 + 1] = (R() - 0.5) * 16;
      pos[i * 3 + 2] = -2 - R() * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.08,
      map: T.dotTexture(),
      color: 0xff3a3a,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(geo, mat);
    this.scene.add(this.dust);
  }

  setLabels(elements) {
    const byKey = new Map([...elements].map((el) => [el.dataset.label, el]));
    for (const tp of this.toppings) tp.label = byKey.get(tp.key) || null;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    // Sharp on retina screens, but never more than ~3.7 million pixels per frame (a 1440p
    // screen at 1x). Big 4K/retina monitors were drawing 6+ million pixels for one bowl.
    const budget = Math.sqrt(3.7e6 / (w * h));
    const ratio = Math.min(window.devicePixelRatio, w < 820 ? 1.5 : 1.6, budget) * this.quality;
    this.renderer.setPixelRatio(Math.max(0.6, ratio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.focal = h / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)); // px per unit at distance 1
    this.narrow = w < 900 || w / h < 0.85; // same rule as the page's phone layout
    for (const tp of this.toppings) if (tp.label) tp.label._w = 0;
  }

  // Phones: the raised chopsticks get shorter, so the bowl itself can stay big.
  _chopLen(l) {
    return this.narrow ? 1 - 0.4 * smooth(0, 0.32, l) : 1;
  }

  // Chopstick transform for lift value l at turntable angle spinAngle (rig space). Returns the lift phase.
  _chopAt(l, spinAngle, outPos, outQuat) {
    const a = smooth(0, 0.32, l);
    const b = smooth(0.32, 1, l);
    const qSpin = this._qs.setFromAxisAngle(UP, spinAngle);
    const restPos = this._v3.copy(this.chopRest.pos).applyQuaternion(qSpin).add(this.spinner.position);
    const restQ = this._q4.copy(qSpin).multiply(this.chopRest.quat);
    outPos.lerpVectors(restPos, this.chopGrab.pos, a);
    outPos.y += Math.sin(a * Math.PI) * (this.narrow ? 0.9 : 1.4) + b * LIFT_RAISE;
    outQuat.slerpQuaternions(restQ, this.chopGrab.quat, a);
    return b;
  }

  // Outline points (rig space) of everything a stage must hold: the bowl, plus the floating
  // toppings ('explode') or the raised chopsticks ('lift').
  _hull(mode) {
    const key = `${mode || 'base'}:${this.narrow ? 'n' : 'w'}`;
    if (this._hulls[key]) return this._hulls[key];
    const pts = [];
    const ring = (r, y, n = 24) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
    };
    const y0 = -CENTER_Y;
    ring(2.25, y0 + 2.1); // rim and the chopsticks resting on it
    ring(2.15, y0 + 1.88);
    ring(2.0, y0 + 1.16);
    ring(0.92, y0);
    if (mode === 'explode') {
      for (const tp of this.toppings) {
        const s = this.narrow ? tp.scale * 0.8 : tp.scale;
        const pos = this.narrow ? tp.targetNarrow : tp.target;
        const b = tp.localBox;
        for (const x of [b.min.x, b.max.x]) {
          for (const y of [b.min.y, b.max.y]) {
            for (const z of [b.min.z, b.max.z]) {
              pts.push(new THREE.Vector3(x, y, z).multiplyScalar(s).applyQuaternion(tp.targetQuat).add(pos));
            }
          }
        }
        pts.push(pos.clone().add(new THREE.Vector3(0, 0.12, 0)), pos.clone().add(new THREE.Vector3(0, -0.12, 0)));
      }
    }
    if (mode === 'lift') {
      const pos = new THREE.Vector3();
      const q = new THREE.Quaternion();
      for (let i = 0; i < 8; i++) {
        for (let j = 1; j <= 12; j++) {
          this._chopAt(j / 12, (i / 8) * Math.PI * 2, pos, q);
          pts.push(pos.clone(), new THREE.Vector3(0, CHOP_L * this._chopLen(j / 12), 0).applyQuaternion(q).add(pos));
        }
      }
    }
    this._hulls[key] = pts;
    return pts;
  }

  // Screen bounds (px) of the hull at scale k and world offset (ox, oy).
  _bounds(pts, k, ox, oy) {
    const b = this._b;
    b.x0 = b.y0 = Infinity;
    b.x1 = b.y1 = -Infinity;
    const F = this.focal;
    for (const v of pts) {
      const w = this._v3.copy(v).applyQuaternion(this._qr).multiplyScalar(k);
      const s = F / (CAM_Z - w.z);
      const x = this.w / 2 + (w.x + ox) * s;
      const y = this.h / 2 - (w.y + oy) * s;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
    }
    return b;
  }

  // Scale and position that fit the hull inside the stage box. The box sticks to the middle
  // of the screen while the stage is long enough, like position: sticky.
  _place(st, p) {
    const { rect, conf } = st;
    const pts = this._hull(conf.fit);
    this._qr.setFromEuler(this._e.set(p.rx, p.ry, 0, 'YXZ'));
    const boxH = Math.min(rect.height, this.h * conf.maxH);
    const boxTop = Math.min(Math.max(this.h / 2 - boxH / 2, rect.top), rect.bottom - boxH);
    // An "open" stage (the noodle lift on wide screens) keeps the bowl in its box but lets the
    // raised chopsticks reach the right edge of the screen and rise past the top of the box, up
    // to conf.open x the screen height above the screen. That layout has no text up there.
    const open = conf.open || 0;
    const left = rect.left + conf.padX;
    const right = open ? this.w - 12 : rect.right - conf.padX;
    const availW = Math.max(30, right - left) * (open ? 1 : 0.9);
    const availH = open ? boxTop + boxH * 0.97 + open * this.h : Math.max(30, boxH) * 0.9;

    let b = this._bounds(pts, 1, 0, 0);
    let k = Math.min(availW / (b.x1 - b.x0), availH / (b.y1 - b.y0));
    const tx = (left + right) / 2;
    const toWorld = CAM_Z / this.focal;
    let ox = 0;
    let oy = 0;
    // Off-centre perspective makes the bowl a little bigger or smaller, so refine a few times.
    for (let i = 0; i < 4; i++) {
      b = this._bounds(pts, k, ox, oy);
      if (i) {
        k *= Math.min(1, availW / (b.x1 - b.x0), availH / (b.y1 - b.y0));
        b = this._bounds(pts, k, ox, oy);
      }
      const dy = conf.align === 'bottom' ? boxTop + boxH * 0.97 - b.y1 : boxTop + boxH / 2 - (b.y0 + b.y1) / 2;
      ox += (tx - (b.x0 + b.x1) / 2) * toWorld;
      oy -= dy * toWorld;
    }
    return { k, x: ox, y: oy };
  }

  // Slow GPU: if frames keep taking longer than ~22 ms (under 45 fps) while the bowl is on
  // screen, draw fewer pixels, one step at a time. It never goes back up, to avoid flicker.
  _adapt(dt, hidden) {
    if (!this.adaptive || hidden || this.intro < 0.99 || dt <= 0 || dt > 0.25 || document.hidden) return;
    this._ft = this._ft ? this._ft * 0.94 + dt * 0.06 : dt;
    this._slow = this._ft > 0.022 ? this._slow + dt : 0;
    if (this._slow > 1.5 && this.quality > 0.6) {
      this.quality = Math.max(0.6, this.quality * 0.8);
      this._slow = 0;
      this._ft = 0;
      this.resize();
    }
  }

  update(dt, frame, pointer, velocity = 0) {
    const idle = this.still ? 0 : dt; // "Pause animation": only what the visitor's scroll causes still moves
    this.time += idle;
    const t = this.time;
    const p = this.pose;

    // Hop between stages: shrink away in the old one, pop up in the new one.
    const want = frame.key;
    if (this.cur && !frame.stages[this.cur]) {
      this.cur = null; // the stage was switched off (resize)
      this.show = 0;
    }
    if (this.cur !== want) {
      this.growing = false;
      this.show = Math.max(0, this.show - dt / 0.22);
      if (this.show === 0) {
        this.cur = want;
        if (want) Object.assign(p, frame.stages[want].params);
      }
    } else if (want) {
      this.growing = true;
      this.show = Math.min(1, this.show + dt / 0.6);
    }
    const st = this.cur ? frame.stages[this.cur] : null;
    if (st) for (const k in st.params) p[k] = damp(p[k], st.params[k], 4.2, dt);
    const pop = this.growing ? easeOutBack(this.show) : this.show * this.show;

    this.ptr.x = damp(this.ptr.x, this.still ? 0 : pointer.x, 3, dt);
    this.ptr.y = damp(this.ptr.y, this.still ? 0 : pointer.y, 3, dt);
    this.vel = damp(this.vel, this.still ? 0 : Math.max(-60, Math.min(60, velocity)), 4, dt);
    const intro = this.intro;
    const vis = pop * easeOutBack(intro);

    // Turntable spin, nudged by scroll speed; it settles while the bowl is taken apart
    // and whirls while hopping.
    this.spin += idle * (0.3 * (1 - 0.9 * p.explode) * (1 - 0.85 * p.lift) + 5 * (1 - pop)) + this.vel * 0.0012;
    this.spinner.rotation.y = this.spin - (1 - intro) * 2.5;

    let k = 1e-4;
    if (st) {
      const place = this._place(st, p);
      k = Math.max(1e-4, place.k * vis);
      this.rig.position.set(place.x, place.y - (1 - intro) * 0.8, 0);
      this.fitK = place.k;
    }
    this.rig.scale.setScalar(k);
    // Nothing of the bowl is on screen (menu, numbers): skip its geometry, steam and ripples.
    const hidden = k <= 1e-4 || vis < 0.002;
    this.rig.visible = !hidden;
    this.rig.rotation.set(p.rx + this.ptr.y * 0.08, p.ry + this.ptr.x * 0.18, -this.vel * 0.001);
    this.rig.updateMatrixWorld(true);

    const qSpin = this._q.setFromAxisAngle(UP, this.spinner.rotation.y);

    // Toppings: in the bowl (spinning with it) -> floating on the arc above it.
    this.toppings.forEach((tp, i) => {
      const e = smooth(i * 0.06, 0.62 + i * 0.06, p.explode);
      tp.e = e;
      const base = this._v.copy(tp.basePos).applyQuaternion(qSpin).add(this.spinner.position);
      tp.group.position.lerpVectors(base, this.narrow ? tp.targetNarrow : tp.target, e);
      tp.group.position.y += Math.sin(e * Math.PI) * 0.9 + Math.sin(t * 1.3 + i) * 0.07 * e;
      const qBase = this._q2.copy(qSpin).multiply(tp.baseQuat);
      tp.group.quaternion.slerpQuaternions(qBase, tp.targetQuat, e);
      if (e > 0) {
        this._q3.setFromAxisAngle(UP, Math.sin(t * 0.7 + i * 1.7) * 0.35 * e);
        tp.group.quaternion.multiply(this._q3);
      }
      tp.group.scale.setScalar(1 + ((this.narrow ? tp.scale * 0.8 : tp.scale) - 1) * e);
      if (tp.pack) for (const pk of tp.pack) pk.obj.position.lerpVectors(pk.from, pk.to, e);
    });

    // Chopsticks: rest on the rim -> dip in -> lift the noodles.
    const b = this._chopAt(p.lift, this.spinner.rotation.y, this.chop.position, this.chop.quaternion);
    this.chop.scale.y = this._chopLen(p.lift);
    if (b > 0) {
      this._q3.setFromAxisAngle(this._x, Math.sin(t * 2.2) * 0.04 * b);
      this.chop.quaternion.multiply(this._q3);
    }
    this.hang.visible = b > 0.003;
    if (this.hang.visible) {
      const surf = BROTH_Y - CENTER_Y;
      this.hang.position.copy(this.chop.position);
      this.hang.position.y -= 0.03;
      this.hang.scale.set(1, Math.max(0.001, this.chop.position.y - surf + 0.1), 1);
      this.hang.rotation.z = Math.sin(t * 1.6) * 0.04;
    }

    // Broth ripples (stronger while noodles are being pulled out).
    if (!hidden) {
      const pos = this.broth.geometry.attributes.position;
      const arr = pos.array;
      const base = this.brothBase;
      const amp = 1 + 2.5 * Math.sin(Math.PI * b);
      for (let i = 0; i < arr.length; i += 3) {
        const x = base[i];
        const z = base[i + 2];
        const d = Math.hypot(x, z);
        const edge = 1 - (d / 2.0) ** 4;
        arr[i + 1] = (Math.sin(d * 7 - t * 2.4) * 0.01 + Math.sin(x * 3.3 + t * 1.4) * 0.007 + Math.cos(z * 2.9 - t * 1.2) * 0.007) * amp * edge;
      }
      pos.needsUpdate = true;
      this.broth.geometry.computeVertexNormals();
    }

    // Steam rises straight up in world space, whatever the bowl's tilt.
    const steamAmt = p.steam * vis;
    for (const s of this.steam) {
      s.life += idle * s.speed;
      if (s.life > 1) {
        s.life -= 1;
        this._seedSteam(s);
      }
      const L = s.life;
      this._v.set(s.x, BROTH_Y - CENTER_Y, s.z);
      this.rig.localToWorld(this._v);
      s.sp.position.set(
        this._v.x + (Math.sin(L * 4 + s.x * 3) * 0.25 + s.drift) * L * k,
        this._v.y + L * 2.6 * k,
        this._v.z,
      );
      s.sp.scale.setScalar((0.7 + L * 2.0) * k);
      s.sp.material.opacity = Math.sin(L * Math.PI) ** 1.5 * 0.14 * steamAmt;
      s.sp.material.rotation += idle * s.rot;
      s.sp.visible = s.sp.material.opacity > 0.001;
    }

    this.renderer.toneMappingExposure = 1.05 * p.expo;
    this.dustAmt = damp(this.dustAmt, st && st.conf.dust ? 1 : 0, 4, dt);
    this.dust.visible = this.dustAmt > 0.02;
    this.dust.material.opacity = 0.55 * this.dustAmt;
    this.dust.rotation.y = t * 0.012 + this.ptr.x * 0.04;
    this.dust.position.y = Math.sin(t * 0.2) * 0.3 - this.ptr.y * 0.2;

    this.renderer.render(this.scene, this.camera);
    this._adapt(dt, hidden);

    // Screen-space info for the DOM: glow behind the bowl and topping labels.
    this._v.setFromMatrixPosition(this.rig.matrixWorld).project(this.camera);
    this.bowlScreen.x = ((this._v.x + 1) / 2) * this.w;
    this.bowlScreen.y = ((1 - this._v.y) / 2) * this.h;
    this.bowlScreen.d = (4.28 * (this.fitK || 0) * this.focal) / CAM_Z;
    this.bowlScreen.vis = Math.min(1, vis);

    for (const tp of this.toppings) {
      const el = tp.label;
      if (!el) continue;
      const op = smooth(0.72, 1, tp.e) * Math.min(1, pop);
      if (op <= 0.001) {
        if (el._on) {
          el.style.opacity = '0';
          el._on = false;
        }
        continue;
      }
      el._on = true;
      tp.group.getWorldPosition(this._v2).project(this.camera);
      const x = ((this._v2.x + 1) / 2) * this.w;
      const y = ((1 - this._v2.y) / 2) * this.h;
      // Phones: label hangs below the topping. Wider: it points out to the side.
      const below = this.narrow;
      const left = !below && x < this.bowlScreen.x;
      el.classList.toggle('is-below', below);
      el.classList.toggle('is-left', left);
      // The dot sits on the topping; the line is long enough to carry the text clear of it.
      const rpx = (tp.radius * tp.group.scale.x * (this.fitK || 0) * this.focal) / CAM_Z;
      const reach = 2 * Math.round(Math.max(below ? 7 : 14, rpx * (below ? 0.3 : 0.5)));
      if (reach !== el._reach) {
        el._reach = reach;
        el.style.setProperty('--reach', reach + 'px');
        el._w = 0;
      }
      if (!el._w) {
        el._w = el.offsetWidth;
        el._h = el.offsetHeight;
      }
      const lx = below ? Math.min(this.w - el._w - 8, Math.max(8, x - el._w / 2)) : left ? x - el._w + 6 : x - 6;
      const ly = below ? y - 5 : y - el._h / 2;
      el.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
      el.style.opacity = op.toFixed(3);
    }
  }
}
