/** Two aeroplanes, a boom, some crates and a lot of cloud. All of it is built here; there are no model files. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const C = { ink: 0x14243d, white: 0xf6f2ea, orange: 0xff5a1f, steel: 0x9fb0bd, deck: 0xd9c3a0, glass: 0x1c3046, belly: 0xc9d3d8 };

const mat = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, ...o });

/** Radius of the fuselage at x, for a body from tail (-L/2) to nose (L/2). */
function profile(L: number, R: number) {
  const p: THREE.Vector2[] = [];
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const nose = t > 0.84 ? Math.sqrt(Math.max(0, 1 - ((t - 0.84) / 0.16) ** 2)) : 1;
    const tail = t < 0.34 ? 0.16 + 0.84 * Math.sin((t / 0.34) * Math.PI * 0.5) ** 0.9 : 1;
    p.push(new THREE.Vector2(Math.max(0.001, R * nose * tail), (t - 0.5) * L));
  }
  return p;
}
/** A lathe turned to lie along x. `from` and `sweep` are angles around the body; π/2 is straight up. */
function shell(points: THREE.Vector2[], from: number, sweep: number) {
  const g = new THREE.LatheGeometry(points, 40, from, sweep);
  // Lathe spins around y with angle 0 at +z. Lay it down: y becomes x, z stays z, x becomes up.
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1)));
  g.computeVertexNormals();
  return g;
}
function blade(points: [number, number][], depth: number) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.45, bevelSize: 0.05, bevelSegments: 3, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export interface Plane {
  group: THREE.Group;
  roof: THREE.Group;
  roofMaterials: THREE.MeshStandardMaterial[];
  fans: THREE.Object3D[];
}
export function buildPlane(o: { L: number; R: number; span: number; body: number; belly: number; fin: number; stripe: number; cutaway: boolean }): Plane {
  const { L, R, span } = o;
  const group = new THREE.Group();
  const roof = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = group, shadow = true) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };
  const p = profile(L, R);
  const body = mat(o.body, { side: THREE.DoubleSide, transparent: o.cutaway });
  const belly = mat(o.belly, { side: THREE.DoubleSide });
  // The seam sits a little below the middle, so the hold is open to view when the top lifts.
  const seam = o.cutaway ? 0.42 : 0;
  add(shell(p, Math.PI + seam, Math.PI - seam * 2), belly);
  add(shell(p, -seam, Math.PI + seam * 2), body, roof);
  // A stripe, barely proud of the skin, where the two halves meet.
  const stripe = mat(o.stripe);
  for (const side of [1, -1]) {
    const pts = p.map((v) => new THREE.Vector2(v.x * 1.006, v.y));
    add(shell(pts, side > 0 ? Math.PI + seam - 0.02 : -seam - 0.1, 0.12), stripe, group, false);
  }
  // Windows and cockpit belong to the roof, so they lift with it.
  const glass = mat(C.glass, { roughness: 0.25, transparent: o.cutaway });
  const panes: THREE.BufferGeometry[] = [];
  const pane = new THREE.CapsuleGeometry(R * 0.062, R * 0.085, 4, 10);
  const count = Math.floor(L * 2.1);
  for (let i = 0; i < count; i++) {
    const t = 0.3 + (0.5 * i) / (count - 1);
    for (const s of [1, -1]) {
      const a = 0.33;
      panes.push(pane.clone().scale(1, 1, 0.35).translate((t - 0.5) * L, Math.sin(a) * R, s * Math.cos(a) * R * 0.998));
    }
  }
  add(mergeGeometries(panes), glass, roof, false);
  const cab = profile(L, R).filter((v) => v.y > L * 0.385 && v.y < L * 0.452).map((v) => new THREE.Vector2(v.x * 1.012, v.y));
  add(shell(cab, 0.42, Math.PI - 0.84), glass, roof, false);

  // Wings, swept back
  const wing = mat(o.body === C.white ? C.belly : 0x243a5a);
  const chord = L * 0.25;
  for (const s of [1, -1]) {
    const g = blade([[chord * 0.55, 0], [-chord * 0.2, span], [-chord * 0.2 - chord * 0.3, span], [-chord * 0.5, 0]], 0.1);
    g.rotateX(s > 0 ? Math.PI / 2 : -Math.PI / 2);
    const m = add(g, wing);
    m.position.set(L * 0.02, -R * 0.42, s * R * 0.5);
    m.rotation.x = -s * 0.075;
    const tip = blade([[0.18, 0], [-0.22, 0.62], [-0.46, 0.62], [-0.42, 0]], 0.05);
    const w = add(tip, mat(o.fin));
    w.position.set(L * 0.02 - chord * 0.3, -R * 0.42 + span * 0.075, s * (R * 0.5 + span));
    const h = blade([[0.5, 0], [-0.45, span * 0.36], [-0.95, span * 0.36], [-0.62, 0]], 0.07);
    h.rotateX(s > 0 ? Math.PI / 2 : -Math.PI / 2);
    add(h, wing).position.set(-L * 0.425, R * 0.22, s * 0.1);
  }
  add(blade([[0.95, 0], [-0.55, R * 2.25], [-1.25, R * 2.25], [-0.95, 0]], 0.1), mat(o.fin)).position.set(-L * 0.4, R * 0.35, 0);

  // Engines
  const fans: THREE.Object3D[] = [];
  const pod = mat(o.body === C.white ? C.white : C.orange);
  for (const s of [1, -1]) {
    const e = new THREE.Group();
    const cowl = new THREE.LatheGeometry([[0.3, -0.75], [0.4, -0.3], [0.42, 0.35], [0.37, 0.62], [0.32, 0.6], [0.32, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
    cowl.rotateZ(-Math.PI / 2);
    const cm = pod.clone();
    cm.side = THREE.DoubleSide;
    add(cowl, cm, e);
    const ring = new THREE.TorusGeometry(0.36, 0.035, 10, 32);
    ring.rotateY(Math.PI / 2);
    add(ring, mat(C.steel, { metalness: 0.5, roughness: 0.35 }), e).position.x = 0.61;
    const fan = new THREE.Group();
    const bladeG = new THREE.BoxGeometry(0.03, 0.3, 0.07);
    bladeG.translate(0, 0.15, 0);
    const blades = Array.from({ length: 12 }, (_, i) => bladeG.clone().rotateY(0.5).rotateX((i / 12) * Math.PI * 2));
    add(mergeGeometries(blades), mat(C.ink), fan, false);
    const hub = new THREE.ConeGeometry(0.09, 0.2, 14);
    hub.rotateZ(-Math.PI / 2);
    add(hub, mat(C.white), fan, false).position.x = 0.06;
    fan.position.x = 0.4;
    e.add(fan);
    fans.push(fan);
    e.position.set(L * 0.055, -R * 0.98, s * (R * 0.5 + span * 0.36));
    group.add(e);
  }
  group.add(roof);
  if (o.cutaway) {
    const deck = new THREE.BoxGeometry(L * 0.52, 0.05, R * 1.66);
    add(deck, mat(C.deck)).position.set(L * 0.045, -0.4, 0);
  }
  return { group, roof, roofMaterials: [body, glass], fans };
}

const KINDS = [
  { name: "USDC", base: "#2f6fb5", ink: "#ffffff" },
  { name: "BONK", base: "#f0a32c", ink: "#2b1a06" },
  { name: "JUP", base: "#2f9079", ink: "#ffffff" },
  { name: "WIF", base: "#b98a64", ink: "#2b1a06" },
];
function label(k: (typeof KINDS)[number]) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = k.base;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = k.ink;
  g.globalAlpha = 0.28;
  g.lineWidth = 12;
  g.strokeRect(14, 14, 228, 228);
  g.beginPath();
  g.moveTo(14, 76);
  g.lineTo(242, 76);
  g.moveTo(14, 180);
  g.lineTo(242, 180);
  g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = k.ink;
  g.font = `800 ${k.name.length > 3 ? 66 : 82}px "Archivo Variable", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(k.name, 128, 131);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export function buildCrates(count: number) {
  const g = new THREE.BoxGeometry(0.52, 0.52, 0.52);
  const mats = KINDS.map((k) => new THREE.MeshStandardMaterial({ map: label(k), roughness: 0.75 }));
  return Array.from({ length: count }, (_, i) => {
    const m = new THREE.Mesh(g, mats[(i * 7 + (i >> 2)) % 4]);
    m.castShadow = m.receiveShadow = true;
    return m;
  });
}

/** Clouds that roll past underneath. Each one is a heap of squashed balls: big in the middle, small at the edge. */
export function buildClouds(heaps: number, random: () => number) {
  const puffs: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  for (let i = 0; i < heaps; i++) {
    const z = -58 + (i / heaps) * 82;
    const x = random() * 120 - 60;
    const size = 2.2 + random() * 2.4 + (z < -22 ? 1.6 : 0);
    const y = -9.4 + (z < -22 ? random() ** 2 * 3 : random() * 0.8);
    const n = 9 + Math.floor(random() * 5);
    for (let k = 0; k < n; k++) {
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random());
      const s = size * (1 - d * 0.62) * (0.72 + random() * 0.4);
      puffs.push({ x: x + Math.cos(a) * d * size * 2.1, y: y + (1 - d) * size * 0.42, z: z + Math.sin(a) * d * size * 1.2, sx: s * 1.15, sy: s * 0.82, sz: s });
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffe9da, emissiveIntensity: 0.16 }), puffs.length);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, puffs };
}
export function seeded(n: number) {
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}
