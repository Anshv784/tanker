/** The flight, start to finish. Everything is a function of the scroll position, so it runs backwards too. */
import * as THREE from "three";
import { buildClouds, buildCrates, buildPlane, C, seeded } from "./planes";

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);
export const span = (p: number, a: number, b: number) => ease(clamp((p - a) / (b - a)));

export const ACTS = {
  hero: [0, 0.1],
  burn: [0.14, 0.3],
  meet: [0.385, 0.5],
  four: [0.55, 0.71],
  bad: [0.76, 0.89],
  home: [0.94, 1.01],
} as const;

/** How full the paymaster is at each point of the story. The gauge on the page shows the same number. */
export const fuelAt = (p: number) => 0.78 - 0.6 * span(p, 0.06, 0.31) + 0.62 * span(p, 0.41, 0.53);

export interface Flight {
  set: (p: number) => void;
  dispose: () => void;
}
export function mountFlight(canvas: HTMLCanvasElement, calm: boolean, onFrame: (p: number) => void): Flight {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 400);

  // Sky: a big ball with three colours. They warm up as the story ends.
  const sky = {
    top: { value: new THREE.Color(0x8fb9cf) }, mid: { value: new THREE.Color(0xd5e4e6) }, low: { value: new THREE.Color(0xffe0c2) }, sun: { value: new THREE.Vector3(0.62, 0.06, -0.78).normalize() }, glow: { value: 0.5 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: sky,
      vertexShader: "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `uniform vec3 top, mid, low, sun; uniform float glow; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = d.y;
          vec3 c = mix(low, mid, smoothstep(-.06, .16, h)); c = mix(c, top, smoothstep(.12, .7, h));
          float s = max(0., dot(d, sun)); c += vec3(1., .72, .42) * (pow(s, 14.) * .3 + pow(s, 420.) * .9) * glow;
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  scene.add(dome);
  scene.fog = new THREE.Fog(0xefe3d6, 26, 92);

  const hemi = new THREE.HemisphereLight(0xdcebf5, 0x9db4cc, 1.9);
  const sun = new THREE.DirectionalLight(0xfff1dd, 1.9);
  sun.position.set(9, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 50 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);

  const liner = buildPlane({ L: 11, R: 0.98, span: 5.2, body: C.white, belly: C.belly, fin: C.orange, stripe: C.ink, cutaway: true });
  const tanker = buildPlane({ L: 12.5, R: 1.08, span: 6.2, body: C.ink, belly: 0x1d3252, fin: C.orange, stripe: C.orange, cutaway: false });
  scene.add(liner.group, tanker.group);

  const crates = buildCrates(26);
  const slots = crates.map((_, i) => {
    const col = i % 9;
    const row = Math.floor(i / 9);
    return new THREE.Vector3(-2.55 + col * 0.62, row === 2 ? 0.42 : -0.12, row === 2 ? 0 : row ? 0.36 : -0.36);
  });
  liner.group.add(...crates);

  // The boom
  const boom = new THREE.Group();
  const tube = (r: number, color: number) => {
    const g = new THREE.CylinderGeometry(r, r, 1, 18);
    g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
    m.castShadow = true;
    boom.add(m);
    return m;
  };
  const outer = tube(0.13, C.orange);
  const inner = tube(0.075, 0xe9edf0);
  const fins = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.03), new THREE.MeshStandardMaterial({ color: C.orange, roughness: 0.5 }));
  fins.castShadow = true;
  boom.add(fins);
  scene.add(boom);
  const dropMat = new THREE.MeshBasicMaterial({ color: 0xffc07a });
  const drops = Array.from({ length: 9 }, () => new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), dropMat));
  scene.add(...drops);

  // Cargo on its way over to the tanker
  const sold = buildCrates(6);
  scene.add(...sold);

  const { mesh: clouds, puffs } = buildClouds(innerWidth < 700 ? 80 : 130, seeded(7));
  scene.add(clouds);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -9.6;
  floor.receiveShadow = true;
  scene.add(floor);

  // Wind: thin streaks that show the speed
  const streakG = new THREE.BoxGeometry(1, 0.012, 0.012);
  const streaks = new THREE.InstancedMesh(streakG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }), 46);
  const r = seeded(23);
  const wind = Array.from({ length: 46 }, () => ({ x: r() * 60 - 30, y: r() * 11 - 4.5, z: r() * 18 - 12, l: 0.8 + r() * 2.6, v: 24 + r() * 18 }));
  scene.add(streaks);

  type Shot = { at: number; pos: [number, number, number]; look: [number, number, number] };
  const shots = (tall: boolean): Shot[] =>
    tall
      ? [
          { at: 0, pos: [9, 2.6, 25], look: [0, 4.2, 0] },
          { at: 0.1, pos: [8, 2.6, 24], look: [0, 4, 0] },
          { at: 0.2, pos: [2.5, 8.5, 19], look: [0.2, -2.2, 0] },
          { at: 0.3, pos: [1, 8, 19], look: [0.2, -2.2, 0] },
          { at: 0.42, pos: [10, 4, 37], look: [4.6, -0.9, 0] },
          { at: 0.5, pos: [8, 4, 36], look: [4.6, -0.9, 0] },
          { at: 0.62, pos: [13, 5, 31], look: [5, -3.6, 0] },
          { at: 0.71, pos: [13, 5, 31], look: [5, -3.6, 0] },
          { at: 0.82, pos: [1, 6, 27], look: [5.6, -0.8, 0] },
          { at: 0.89, pos: [1, 6, 27], look: [5.6, -0.8, 0] },
          { at: 1, pos: [-16, 5, 33], look: [2, 4.6, 0] },
        ]
      : [
          { at: 0, pos: [9.5, 2.3, 18], look: [-3.4, 2.5, 0] },
          { at: 0.1, pos: [8.5, 2.5, 17.5], look: [-3.4, 2.3, 0] },
          { at: 0.2, pos: [5.4, 9, 17], look: [3.7, -0.4, 0] },
          { at: 0.3, pos: [3.4, 8.8, 16.6], look: [3.5, -0.4, 0] },
          { at: 0.42, pos: [4, 3.6, 25], look: [3.2, 0.1, 0] },
          { at: 0.5, pos: [6.5, 3.4, 24], look: [3.2, 0.1, 0] },
          { at: 0.62, pos: [20, 6, 23.5], look: [0.2, 1.6, 4] },
          { at: 0.71, pos: [21.5, 5.6, 22], look: [0.6, 1.6, 4] },
          { at: 0.82, pos: [1.2, 5.6, 19.5], look: [3.4, 3, 0] },
          { at: 0.89, pos: [0.2, 5.4, 19.5], look: [3.4, 3, 0] },
          { at: 1, pos: [-17, 4.4, 24], look: [-2.2, 2.9, -2.9] },
        ];
  let path = shots(false);
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.fov = w < h ? 40 : 32;
    cam.updateProjectionMatrix();
    path = shots(w < h);
  };
  const size = new ResizeObserver(resize);
  size.observe(canvas);
  resize();

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  const move = (e: PointerEvent) => ((mouse.x = e.clientX / innerWidth - 0.5), (mouse.y = e.clientY / innerHeight - 0.5));
  addEventListener("pointermove", move, { passive: true });

  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const from = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const port = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const good = new THREE.Color(0xffa24d);
  const wrong = new THREE.Color(0xd81e1e);
  const top0 = new THREE.Color(0x8fb9cf);
  const top1 = new THREE.Color(0x6fb1d6);
  const low0 = new THREE.Color(0xffe0c2);
  const low1 = new THREE.Color(0xffc894);

  let target = 0;
  let at = -1;
  let raf = 0;
  let visible = true;
  let travelled = 0;
  let before = 0;

  function apply(p: number, t: number) {
    let i = path.findIndex((s) => s.at > p);
    if (i < 1) i = i === 0 ? 1 : path.length - 1;
    const [a, b] = [path[i - 1], path[i]];
    const k = ease(clamp((p - a.at) / (b.at - a.at)));
    v1.set(...a.pos).lerp(v2.set(...b.pos), k);
    cam.position.set(v1.x + mouse.sx * 1.4, v1.y - mouse.sy * 0.8, v1.z);
    v1.set(...a.look).lerp(v2.set(...b.look), k);
    cam.lookAt(v1);

    // Both planes ride the air a little. Low fuel makes the airliner restless.
    const fuel = fuelAt(p);
    const worry = calm ? 0 : clamp((0.34 - fuel) / 0.16) * (1 - span(p, 0.4, 0.46));
    const bob = calm ? 0 : Math.sin(t * 0.9) * 0.09;
    liner.group.position.set(0, bob + Math.sin(t * 7.3) * 0.02 * worry, 0);
    liner.group.rotation.set((calm ? 0 : Math.sin(t * 0.6) * 0.018) + Math.sin(t * 5.1) * 0.014 * worry, 0, -0.012 + (calm ? 0 : Math.sin(t * 0.8 + 1) * 0.008));

    // The roof lifts off to show what has piled up inside.
    const open = span(p, 0.13, 0.19) * (1 - span(p, 0.33, 0.39));
    liner.roof.position.y = open * 2.5;
    liner.roof.visible = open < 0.985;
    for (const m of liner.roofMaterials) m.opacity = 1 - open;
    const loaded = 0.16 + 0.84 * span(p, 0.17, 0.3);
    const gone = span(p, 0.4, 0.52);
    crates.forEach((c, n) => {
      const order = (n % 9) * 0.07 + Math.floor(n / 9) * 0.12;
      const inn = ease(clamp(loaded * 1.95 - order - 0.1));
      c.position.copy(slots[n]);
      c.position.y += (1 - inn) * 1.4;
      c.scale.setScalar(Math.max(0.001, inn * (n >= 18 ? 1 - gone : 1)));
      c.visible = open > 0.01 && inn > 0.01;
    });

    // The tanker arrives from ahead and above, and stays.
    const come = span(p, 0.31, 0.415);
    const leave = span(p, 0.9, 0.99);
    const back = span(p, 0.76, 0.8) * (1 - span(p, 0.88, 0.93));
    tanker.group.visible = come > 0.001;
    tanker.group.position.set(11.6 + (1 - come) * 30 + back * 0.4 - leave * 4.5, 4.1 + (1 - come) * 9 + (calm ? 0 : Math.sin(t * 0.7 + 2) * 0.08) + back * 0.3, leave * -4.5);
    tanker.group.rotation.set((1 - come) * 0.25, 0, (1 - come) * -0.12);

    // The boom reaches from the tanker's tail to the port behind the airliner's cockpit.
    const link = span(p, 0.4, 0.44) * (1 - span(p, 0.515, 0.55)) + span(p, 0.755, 0.785) * (1 - span(p, 0.83, 0.86));
    const reach = clamp(come * 0.32 + link * 0.68);
    tanker.group.localToWorld(from.set(-4.2, -0.82, 0));
    liner.group.localToWorld(port.set(3.75, 0.86, 0));
    v1.copy(from).add(v2.set(-2.3, -1.05, 0));
    tip.copy(v1).lerp(port, link);
    if (link < 0.001) tip.copy(from).lerp(v1, reach * 2);
    const len = Math.max(0.01, tip.distanceTo(from));
    boom.visible = come > 0.2;
    boom.position.copy(from);
    boom.quaternion.setFromUnitVectors(up, v2.copy(tip).sub(from).normalize());
    outer.scale.set(1, len * 0.62, 1);
    inner.scale.set(1, len, 1);
    fins.position.set(0, len * 0.55, 0);

    // What flows through it: warm when it is SOL, red when the price is wrong.
    const bad = p > 0.7;
    dropMat.color.copy(bad ? wrong : good);
    const flow = bad ? span(p, 0.785, 0.8) * (1 - span(p, 0.815, 0.83)) : span(p, 0.435, 0.45) * (1 - span(p, 0.505, 0.52));
    drops.forEach((d, n) => {
      let u = ((calm ? 0.3 : t * 0.55) + n / drops.length) % 1;
      if (bad) u *= 0.72; // it never arrives
      d.position.copy(from).lerp(tip, u);
      d.scale.setScalar(Math.max(0.001, flow * (0.9 + 0.5 * Math.sin(u * Math.PI))));
      d.visible = flow > 0.01;
    });

    // Crates leave through the same transaction, going the other way.
    sold.forEach((c, n) => {
      const u = clamp((p - 0.415 - n * 0.011) / 0.06);
      c.visible = u > 0 && u < 1;
      if (!c.visible) return;
      v1.set(1.2, 1.1, 0);
      v2.copy(tanker.group.position).add(new THREE.Vector3(-1.5, -0.9, 0));
      c.position.copy(v1).lerp(v2, ease(u));
      c.position.y += Math.sin(u * Math.PI) * 1.5;
      c.position.z = Math.sin(u * Math.PI) * 2.6;
      c.rotation.set(u * 3, u * 4, 0);
      c.scale.setScalar(Math.sin(Math.min(1, u * 5) * Math.PI * 0.5) * (1 - span(u, 0.85, 1)));
    });

    const day = span(p, 0.88, 1);
    sky.top.value.copy(top0).lerp(top1, day);
    sky.low.value.copy(low0).lerp(low1, day);
    sky.glow.value = 0.45 + day * 0.75;
    dome.position.copy(cam.position);
    sun.target.position.set(clamp(p * 12, 0, 6), 1, 0);
    sun.position.set(sun.target.position.x + 6, 17, 10);
  }
  function roll(dt: number, t: number) {
    travelled += dt * 7;
    puffs.forEach((c, n) => {
      const x = ((((c.x - travelled * (c.z > -18 ? 1 : 0.55)) % 120) + 180) % 120) - 60;
      m4.compose(v1.set(x, c.y, c.z), q.identity(), v2.set(c.sx, c.sy, c.sz));
      clouds.setMatrixAt(n, m4);
    });
    clouds.instanceMatrix.needsUpdate = true;
    wind.forEach((w, n) => {
      const x = ((((w.x - t * w.v) % 60) + 90) % 60) - 30;
      m4.compose(v1.set(x + 4, w.y, w.z), q.identity(), v2.set(calm ? 0.001 : w.l, 1, 1));
      streaks.setMatrixAt(n, m4);
    });
    streaks.instanceMatrix.needsUpdate = true;
    for (const f of [...liner.fans, ...tanker.fans]) f.rotation.x = calm ? 0 : t * 14;
  }
  function frame(now: number) {
    raf = visible ? requestAnimationFrame(frame) : 0;
    const t = now / 1000;
    const dt = Math.min(0.05, t - before);
    before = t;
    const next = at < 0 || calm ? target : at + (target - at) * 0.1;
    at = Math.abs(target - next) < 0.00005 ? target : next;
    mouse.sx += (mouse.x - mouse.sx) * 0.04;
    mouse.sy += (mouse.y - mouse.sy) * 0.04;
    apply(at, t);
    roll(calm ? 0 : dt, t);
    renderer.render(scene, cam);
    onFrame(at);
  }
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  });
  seen.observe(canvas);
  raf = requestAnimationFrame(frame);

  return {
    set: (p) => (target = p),
    dispose() {
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      removeEventListener("pointermove", move);
      scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      renderer.dispose();
    },
  };
}
