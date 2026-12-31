// Roll the Block's three.js view: a dark, cinematic stage with a sleek obsidian monolith.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { fitCamera } from './framing';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SKINS, type Skin } from './skins';
import { type Level, type State, type Dir, type Orient, blockCells, solid } from './engine';

export const GROUP_COLORS = [0xffb03a, 0x9b6bff, 0x34e0c4];
const ACCENT = 0xff2d55;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

type Anim = { t: number; dur: number; tick: (k: number) => void; done?: () => void };

function canvasTex(draw: (c: CanvasRenderingContext2D, s: number) => void, s = 256) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const c = cv.getContext('2d')!;
  draw(c, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function outlineTex(color: string, alpha: number, extra?: (c: CanvasRenderingContext2D, s: number) => void) {
  return canvasTex((c, s) => {
    c.clearRect(0, 0, s, s);
    c.shadowColor = color;
    c.shadowBlur = 14;
    c.strokeStyle = color;
    c.globalAlpha = alpha;
    c.lineWidth = 5;
    rr(c, 22, 22, s - 44, s - 44, 34);
    c.stroke();
    c.globalAlpha = 1;
    extra?.(c, s);
  });
}

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  stage = new THREE.Group();
  tiles = new Map<number, THREE.Object3D>();
  bridgeMeshes: { obj: THREE.Object3D; group: number; cell: number; open: number }[] = [];
  switchMeshes = new Map<number, THREE.Object3D>();
  block: THREE.Mesh;
  shards: THREE.Mesh[];
  marker: THREE.Mesh;
  goalGroup = new THREE.Group();
  goalLight = new THREE.PointLight(ACCENT, 6, 3.2, 2);
  gem = new THREE.Group();
  private gemUp = false;
  skin: Skin = SKINS[0];
  embers: THREE.Points;
  glow: THREE.Mesh;
  anims: Anim[] = [];
  L: Level | null = null;
  off = new THREE.Vector3();
  camBase = new THREE.Vector3();
  camLook = new THREE.Vector3();
  camIntro = 1;
  time = 0;
  shake = 0;
  state: State | null = null;
  mats: Record<string, THREE.Material> = {};
  geo: Record<string, THREE.BufferGeometry> = {};
  tex: Record<string, THREE.Texture> = {};
  w = 1;
  h = 1;
  busyUntil = 0;
  /** Adaptive quality: 0 = full, 1 = pixel ratio 1, 2 = also no shadows or bloom. Steps down on slow devices. */
  quality = 0;
  private slowT = 0;
  private avgDt = 1 / 60;
  /** Seconds left of redrawing shadows after the last movement. */
  private shadowT = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // redrawn only while something moves, see update()
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.background = new THREE.Color(0x060407);
    this.scene.fog = new THREE.FogExp2(0x060407, 0.028);

    // lights
    this.scene.add(new THREE.HemisphereLight(0x6a5a80, 0x120608, 0.55));
    const key = new THREE.DirectionalLight(0xffe2d0, 2.2);
    key.position.set(-6, 14, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -12; sc.right = sc.top = 12; sc.near = 1; sc.far = 40;
    key.shadow.bias = -0.0008;
    key.shadow.radius = 4;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(ACCENT, 1.4);
    rim.position.set(8, 4, -10);
    this.scene.add(rim);

    this.scene.add(this.stage);

    // soft glow pool below the stage
    const glowTex = canvasTex((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,45,85,0.55)');
      g.addColorStop(0.45, 'rgba(120,20,60,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.position.y = -3.5;
    this.scene.add(this.glow);

    // drifting embers
    const N = 260;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 40; pos[i * 3 + 1] = -8 + Math.random() * 16; pos[i * 3 + 2] = (Math.random() - 0.5) * 40; }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = canvasTex((c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,200,190,1)'); g.addColorStop(0.3, 'rgba(255,60,90,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); }, 64);
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: 0.16, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }));
    this.scene.add(this.embers);

    // materials and geometry
    this.geo.tile = new RoundedBoxGeometry(0.94, 0.26, 0.94, 3, 0.09);
    this.geo.plane = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
    this.geo.block = new RoundedBoxGeometry(1, 2, 1, 5, 0.16);
    this.geo.shard = new RoundedBoxGeometry(1, 1, 1, 5, 0.16);
    this.mats.floor = new THREE.MeshPhysicalMaterial({ color: 0x1c171d, metalness: 0.55, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
    this.mats.fragile = new THREE.MeshPhysicalMaterial({ color: 0xff5a3c, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.45, emissive: 0x7a1408, emissiveIntensity: 0.6, clearcoat: 1 });
    this.mats.split = new THREE.MeshPhysicalMaterial({ color: 0x2a1030, metalness: 0.5, roughness: 0.3, clearcoat: 0.8, emissive: 0x5a0f6a, emissiveIntensity: 0.35 });
    this.mats.block = new THREE.MeshPhysicalMaterial({ color: 0x0d0a0e, metalness: 0.92, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6 });
    this.tex.floor = outlineTex('#ff5a6e', 0.38);
    this.tex.fragile = outlineTex('#ffb38a', 0.9, (c, s) => {
      c.strokeStyle = 'rgba(255,230,210,0.85)'; c.lineWidth = 2.5; c.shadowBlur = 8; c.shadowColor = '#ff7a4a';
      c.beginPath();
      c.moveTo(s * 0.5, s * 0.5); c.lineTo(s * 0.22, s * 0.3); c.lineTo(s * 0.12, s * 0.2);
      c.moveTo(s * 0.5, s * 0.5); c.lineTo(s * 0.8, s * 0.38); c.lineTo(s * 0.9, s * 0.25);
      c.moveTo(s * 0.5, s * 0.5); c.lineTo(s * 0.62, s * 0.82);
      c.moveTo(s * 0.5, s * 0.5); c.lineTo(s * 0.3, s * 0.72); c.lineTo(s * 0.2, s * 0.86);
      c.stroke();
    });
    this.tex.portal = outlineTex('#4ab8ff', 0.95, (c, s) => {
      c.strokeStyle = '#9fe0ff'; c.lineWidth = 6; c.shadowBlur = 14; c.shadowColor = '#3aa0ff';
      for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(s / 2, s / 2, s * (0.12 + k * 0.09), k * 2.1, k * 2.1 + Math.PI * 1.3); c.stroke(); }
    });
    // ice: pale, glossy and cool, with frost streaks, so it reads apart from the blue portals
    this.mats.ice = new THREE.MeshPhysicalMaterial({ color: 0x2a4656, metalness: 0.2, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04, emissive: 0x3a90b8, emissiveIntensity: 0.32, envMapIntensity: 1.4 });
    this.tex.ice = outlineTex('#d8f6ff', 0.85, (c, s) => {
      c.strokeStyle = 'rgba(225,248,255,0.75)'; c.lineWidth = 3; c.shadowBlur = 8; c.shadowColor = '#bfefff'; c.lineCap = 'round';
      for (const [x0, y0, x1, y1] of [[0.26, 0.36, 0.5, 0.24], [0.3, 0.62, 0.68, 0.42], [0.5, 0.78, 0.74, 0.66]]) { c.beginPath(); c.moveTo(s * x0, s * y0); c.lineTo(s * x1, s * y1); c.stroke(); }
    });
    this.mats.portal = new THREE.MeshPhysicalMaterial({ color: 0x0c1a2a, metalness: 0.6, roughness: 0.3, clearcoat: 0.8, emissive: 0x0a3a6a, emissiveIntensity: 0.5 });
    this.tex.split = outlineTex('#e070ff', 0.9, (c, s) => {
      c.fillStyle = '#f2a8ff'; c.shadowBlur = 16; c.shadowColor = '#d040ff';
      for (const dx of [-0.16, 0.16]) { rr(c, s * (0.5 + dx) - 22, s / 2 - 22, 44, 44, 10); c.fill(); }
    });
    this.tex.goalRing = canvasTex((c, s) => {
      c.clearRect(0, 0, s, s);
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.18, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.55, 'rgba(10,0,4,1)');
      g.addColorStop(0.72, 'rgba(255,45,85,0.95)');
      g.addColorStop(0.82, 'rgba(255,120,140,0.6)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    });

    // block
    this.block = new THREE.Mesh(this.geo.block, this.mats.block);
    this.block.castShadow = true;
    this.block.matrixAutoUpdate = false;
    this.addSeams(this.block, 2);
    this.scene.add(this.block);
    this.shards = [0, 1].map(() => {
      const m = new THREE.Mesh(this.geo.shard, this.mats.block);
      m.castShadow = true;
      m.matrixAutoUpdate = false;
      this.addSeams(m, 1);
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.marker = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd0da, transparent: true, opacity: 0.9 }));
    this.marker.visible = false;
    this.scene.add(this.marker);

    // goal
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.tex.goalRing, transparent: true, depthWrite: false }));
    disc.position.y = 0.02;
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uBoost: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uBoost;
        void main(){ float a = pow(max(1.0 - vUv.y, 0.0), 2.2) * (0.32 + 0.08*sin(uTime*2.0 + vUv.y*9.0)) * (1.0 + uBoost*3.0);
        gl_FragColor = vec4(vec3(1.0,0.22,0.36)*a, a); }`,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 6, 32, 1, true).translate(0, 3, 0), beamMat);
    beam.name = 'beam';
    this.goalGroup.add(disc, beam, this.goalLight);
    this.goalLight.position.y = 0.8;
    this.scene.add(this.goalGroup);

    // the gem: a small cut stone turning above its tile
    const stone = new THREE.Mesh(new THREE.OctahedronGeometry(0.27).scale(1, 1.25, 1), new THREE.MeshPhysicalMaterial({ color: 0xffe14a, emissive: 0xffb400, emissiveIntensity: 0.4, metalness: 0, roughness: 0.6, specularIntensity: 0.4, flatShading: true, transparent: true }));
    stone.name = 'stone';
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.36, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.55, depthWrite: false }));
    halo.position.y = 0.02;
    this.gem.add(stone, halo);
    this.gem.visible = false;
    this.scene.add(this.gem);

    this.composer = new EffectComposer(this.renderer);
    // the canvas's own smoothing doesn't reach the glow passes, so smooth its buffers (it swaps the two every frame)
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) t.samples = 4;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  /** Glowing seams that wrap the block: sleek, symmetric so any rest pose looks identical. */
  addSeams(m: THREE.Mesh, height: number) {
    const mat = new THREE.MeshBasicMaterial({ color: ACCENT });
    m.userData.seam = mat;
    const ring = (y: number) => {
      const g = new RoundedBoxGeometry(1.012, 0.045, 1.012, 2, 0.02);
      const r = new THREE.Mesh(g, mat);
      r.position.y = y;
      m.add(r);
    };
    if (height === 2) { ring(0); ring(-0.62); ring(0.62); }
    else ring(0);
  }

  setSkin(s: Skin) {
    this.skin = s;
    const m = this.mats.block as THREE.MeshPhysicalMaterial;
    m.color.setHex(s.body); m.metalness = s.metal; m.roughness = s.rough;
  }

  /** Put this level's gem on its tile, or none. One you already own is see-through. */
  setGem(cell: [number, number] | null, owned: boolean) {
    this.gemUp = !!cell;
    this.gem.visible = !!cell;
    this.gem.scale.setScalar(1);
    if (!cell) return;
    this.gem.position.copy(this.cellPos(cell[0], cell[1]));
    for (const o of this.gem.children) ((o as THREE.Mesh).material as THREE.Material).opacity = owned ? 0.3 : o.name ? 1 : 0.55;
  }
  /** Undo puts the gem back. */
  showGem(up: boolean) { this.gemUp = up; this.gem.visible = up; this.gem.scale.setScalar(1); }
  takeGem() {
    this.gemUp = false;
    this.flash = 1.2;
    this.anims.push({ t: 0, dur: 0.4, tick: k => { if (this.gemUp) return; this.gem.position.y = easeOut(k) * 2.4; this.gem.scale.setScalar(Math.max(0.01, 1 - k * k)); }, done: () => { this.gem.position.y = 0; this.gem.visible = this.gemUp; } });
  }

  resize(w: number, h: number) {
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.L) this.frameCamera();
  }

  cellPos(x: number, y: number) { return new THREE.Vector3(x - this.off.x, 0, y - this.off.z); }

  /** Empty the stage and free what each level made for itself (shared materials, textures and shapes stay). */
  private clearStage() {
    const keep = new Set<unknown>([...Object.values(this.mats), ...Object.values(this.tex), ...Object.values(this.geo)]);
    this.stage.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!keep.has(o.geometry)) o.geometry.dispose();
      const m = o.material as THREE.MeshBasicMaterial;
      if (m.map && !keep.has(m.map)) m.map.dispose();
      if (!keep.has(m)) m.dispose();
    });
    this.stage.clear();
    // effects cut short by leaving mid-animation would otherwise hang in the air
    for (const o of this.scene.children.filter(c => c.userData.fx)) this.scene.remove(o);
  }

  load(L: Level, s: State) {
    this.L = L;
    this.anims = [];
    this.clearStage();
    this.tiles.clear();
    this.bridgeMeshes = [];
    this.switchMeshes.clear();
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      if (L.tiles[y * L.w + x] === 'void') continue;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
    this.off.set((minx + maxx) / 2, 0, (miny + maxy) / 2);
    const spanX = maxx - minx + 1, spanZ = maxy - miny + 1;
    this.glow.scale.set(spanX * 2.6 + 8, spanZ * 2.6 + 8, 1);

    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const t = L.tiles[y * L.w + x];
      if (t === 'void' || t === 'goal') continue;
      const g = new THREE.Group();
      const p = this.cellPos(x, y);
      g.position.copy(p);
      let mat = this.mats.floor;
      let tex = this.tex.floor;
      let topColor: number | null = null;
      if (t === 'fragile') { mat = this.mats.fragile; tex = this.tex.fragile; }
      if (t === 'split') { mat = this.mats.split; tex = this.tex.split; }
      if (t === 'portal') { mat = this.mats.portal; tex = this.tex.portal; }
      if (t === 'ice') { mat = this.mats.ice; tex = this.tex.ice; }
      if (t === 'bridge') {
        const gi = L.bridgeAt.get(y * L.w + x)!;
        topColor = GROUP_COLORS[gi % 3];
        mat = new THREE.MeshPhysicalMaterial({ color: 0x15121a, metalness: 0.6, roughness: 0.3, emissive: topColor, emissiveIntensity: 0.18, clearcoat: 0.8 });
        tex = outlineTex('#' + topColor.toString(16).padStart(6, '0'), 0.95, (c, s) => {
          c.strokeStyle = '#' + topColor!.toString(16).padStart(6, '0'); c.lineWidth = 4; c.globalAlpha = 0.6;
          for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(s * 0.25, s * i / 4); c.lineTo(s * 0.75, s * i / 4); c.stroke(); }
        });
      }
      const body = new THREE.Mesh(this.geo.tile, mat);
      body.position.y = -0.13;
      body.receiveShadow = true;
      body.castShadow = t !== 'fragile';
      const top = new THREE.Mesh(this.geo.plane, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      top.position.y = 0.004;
      g.add(body, top);
      if (t === 'portal') {
        // a slowly spinning halo marks each warp portal
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6cc8ff }));
        halo.position.y = 0.08;
        halo.name = 'halo';
        g.add(halo);
        g.userData.portal = true;
      }
      if (t === 'soft' || t === 'heavy') {
        const sw = L.switchAt.get(y * L.w + x)!;
        const col = GROUP_COLORS[sw.group % 3];
        const bm = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1, metalness: 0.3, roughness: 0.3 });
        let btn: THREE.Mesh;
        if (t === 'soft') btn = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.07, 40), bm);
        else {
          // heavy: a chunky rounded plus that reads as "press hard"
          const geoA = new RoundedBoxGeometry(0.62, 0.08, 0.2, 2, 0.04);
          const geoB = new RoundedBoxGeometry(0.2, 0.08, 0.62, 2, 0.04);
          btn = new THREE.Mesh(geoA, bm);
          btn.add(new THREE.Mesh(geoB, bm));
          btn.rotation.y = Math.PI / 4;
        }
        btn.position.y = 0.035;
        btn.name = 'btn';
        g.add(btn);
        this.switchMeshes.set(y * L.w + x, g);
      }
      if (t === 'bridge') {
        const gi = L.bridgeAt.get(y * L.w + x)!;
        const open = (s.mask >> gi) & 1;
        this.bridgeMeshes.push({ obj: g, group: gi, cell: y * L.w + x, open });
        g.userData.bridge = true;
        // a faint dashed ghost marks where the bridge will appear
        const col = '#' + GROUP_COLORS[gi % 3].toString(16).padStart(6, '0');
        const ghostTex = canvasTex((c, sz) => { c.strokeStyle = col; c.globalAlpha = 0.55; c.lineWidth = 5; c.setLineDash([16, 12]); rr(c, 26, 26, sz - 52, sz - 52, 30); c.stroke(); });
        const ghost = new THREE.Mesh(this.geo.plane, new THREE.MeshBasicMaterial({ map: ghostTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        ghost.position.copy(p);
        ghost.position.y = -0.25;
        ghost.userData.ghostFor = g;
        this.stage.add(ghost);
      }
      // intro: rise from below, staggered by distance from start
      const d = Math.hypot(x - L.start[0], y - L.start[1]);
      g.userData.base = p.clone();
      g.userData.delay = d * 0.035;
      this.stage.add(g);
      this.tiles.set(y * L.w + x, g);
    }
    this.goalGroup.position.copy(this.cellPos(L.goal[0], L.goal[1]));
    // a restart mid-win would otherwise leave the Well lit up
    this.goalLight.intensity = 6;
    ((this.goalGroup.getObjectByName('beam') as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uBoost.value = 0;
    this.introT = 0;
    this.camIntro = 1;
    this.frameCamera();
    this.setState(s, true);
    this.block.visible = s.kind === 'block';
  }

  introT = 0;

  frameCamera() {
    const L = this.L!;
    const cells: [number, number][] = [];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.tiles[y * L.w + x] !== 'void') { const c = this.cellPos(x, y); cells.push([c.x, c.z]); }
    const f = fitCamera(cells, this.w / this.h, this.camera.fov);
    this.camLook.copy(f.look);
    this.camBase.copy(f.pos);
  }

  /** Screen-space direction of each grid move, for swipe mapping. */
  screenDirs(): Record<Dir, [number, number]> {
    const c = this.camera;
    const o = new THREE.Vector3(0, 0, 0).project(c);
    const out = {} as Record<Dir, [number, number]>;
    const v: Record<Dir, THREE.Vector3> = { N: new THREE.Vector3(0, 0, -1), S: new THREE.Vector3(0, 0, 1), E: new THREE.Vector3(1, 0, 0), W: new THREE.Vector3(-1, 0, 0) };
    for (const d of ['N', 'S', 'E', 'W'] as Dir[]) {
      const p = v[d].project(c);
      const dx = (p.x - o.x) * this.w, dy = -(p.y - o.y) * this.h;
      const l = Math.hypot(dx, dy) || 1;
      out[d] = [dx / l, dy / l];
    }
    return out;
  }

  blockMatrix(x: number, y: number, o: Orient) {
    const m = new THREE.Matrix4();
    const p = this.cellPos(x, y);
    if (o === 'U') m.makeTranslation(p.x, 1, p.z);
    else if (o === 'X') { m.makeRotationZ(Math.PI / 2); m.setPosition(p.x + 0.5, 0.5, p.z); }
    else { m.makeRotationX(Math.PI / 2); m.setPosition(p.x, 0.5, p.z + 0.5); }
    return m;
  }

  shardMatrix(x: number, y: number) {
    const p = this.cellPos(x, y);
    return new THREE.Matrix4().makeTranslation(p.x, 0.5, p.z);
  }

  setState(s: State, instant = false) {
    this.state = s;
    this.shadowT = 1.2;
    if (s.kind === 'block') {
      this.block.visible = true;
      this.block.matrix.copy(this.blockMatrix(s.x, s.y, s.o));
      this.block.matrixWorldNeedsUpdate = true;
      this.shards.forEach(m => (m.visible = false));
      this.marker.visible = false;
    } else {
      this.block.visible = false;
      [s.a, s.b].forEach((c, i) => {
        const m = this.shards[i];
        m.visible = true;
        m.matrix.copy(this.shardMatrix(c[0], c[1]));
        m.matrixWorldNeedsUpdate = true;
      });
      this.marker.visible = true;
    }
    this.syncBridges(s.mask, instant);
  }

  syncBridges(mask: number, instant: boolean) {
    for (const b of this.bridgeMeshes) {
      const open = (mask >> b.group) & 1;
      if (instant) b.open = open;
      b.obj.userData.targetOpen = open;
    }
  }

  /** Bottom edge pivot and rotation axis for a roll. */
  private rollPivot(cells: [number, number][], d: Dir) {
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    const a = this.cellPos(minx, miny), b = this.cellPos(maxx, maxy);
    const p = new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    let axis: THREE.Vector3, ang: number;
    if (d === 'E') { p.x = b.x + 0.5; axis = new THREE.Vector3(0, 0, 1); ang = -Math.PI / 2; }
    else if (d === 'W') { p.x = a.x - 0.5; axis = new THREE.Vector3(0, 0, 1); ang = Math.PI / 2; }
    else if (d === 'S') { p.z = b.z + 0.5; axis = new THREE.Vector3(1, 0, 0); ang = Math.PI / 2; }
    else { p.z = a.z - 0.5; axis = new THREE.Vector3(1, 0, 0); ang = -Math.PI / 2; }
    return { p, axis, ang };
  }

  /** Roll animation from the current state to `next`. */
  animateRoll(prev: State, d: Dir, next: State, dur = 0.17, onDone?: () => void) {
    let mesh: THREE.Mesh, M0: THREE.Matrix4, cells: [number, number][];
    if (prev.kind === 'block') {
      mesh = this.block; M0 = this.blockMatrix(prev.x, prev.y, prev.o); cells = blockCells(prev.x, prev.y, prev.o);
    } else {
      const c = prev.active === 0 ? prev.a : prev.b;
      mesh = this.shards[prev.active]; M0 = this.shardMatrix(c[0], c[1]); cells = [c];
    }
    const { p, axis, ang } = this.rollPivot(cells, d);
    const T = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
    const Ti = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
    const R = new THREE.Matrix4();
    this.anims.push({
      t: 0, dur,
      tick: k => {
        R.makeRotationAxis(axis, ang * easeInOut(k));
        mesh.matrix.copy(T).multiply(R).multiply(Ti).multiply(M0);
        mesh.matrixWorldNeedsUpdate = true;
      },
      done: () => { this.state = prev; onDone?.(); },
    });
  }

  /** Continue falling off the edge: tumble and drop. */
  animateFall(s: State, d: Dir, fragile: boolean, onDone: () => void) {
    const mesh = s.kind === 'block' ? this.block : this.shards[s.active];
    if (s.kind === 'block') mesh.matrix.copy(this.blockMatrix(s.x, s.y, s.o));
    else { const c = s.active === 0 ? s.a : s.b; mesh.matrix.copy(this.shardMatrix(c[0], c[1])); }
    const M0 = mesh.matrix.clone();
    const [dx, dz] = d === 'E' ? [1, 0] : d === 'W' ? [-1, 0] : d === 'S' ? [0, 1] : [0, -1];
    const axis = new THREE.Vector3(dz, 0, -dx).normalize();
    if (fragile && s.kind === 'block') {
      const t = this.tiles.get(s.y * this.L!.w + s.x);
      if (t) this.shatter(t);
    }
    const R = new THREE.Matrix4(), Tm = new THREE.Matrix4();
    const centre = new THREE.Vector3().setFromMatrixPosition(M0);
    this.anims.push({
      t: 0, dur: 1.0,
      tick: k => {
        const drop = 12 * k * k;
        const spin = fragile ? 0 : k * 2.4;
        R.makeRotationAxis(axis, spin);
        Tm.makeTranslation(centre.x + dx * k * 0.6, centre.y - drop, centre.z + dz * k * 0.6);
        const local = new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z).premultiply(new THREE.Matrix4()).multiply(M0);
        mesh.matrix.copy(Tm).multiply(R).multiply(local);
        mesh.matrixWorldNeedsUpdate = true;
      },
      done: onDone,
    });
  }

  shatter(tile: THREE.Object3D) {
    const base = tile.position.clone();
    tile.userData.broken = true;
    this.anims.push({
      t: 0, dur: 0.9,
      tick: k => { tile.position.set(base.x, base.y - 9 * k * k, base.z); tile.rotation.z = k * 0.8; tile.rotation.x = k * 0.5; },
    });
  }

  animateWin(s: State, onDone: () => void) {
    if (s.kind !== 'block') { onDone(); return; }
    const won = this.L;
    setTimeout(() => { if (this.L === won) this.winBurst(); }, 450);
    const M0 = this.blockMatrix(s.x, s.y, s.o);
    const beam = this.goalGroup.getObjectByName('beam') as THREE.Mesh;
    const um = (beam.material as THREE.ShaderMaterial).uniforms;
    this.anims.push({
      t: 0, dur: 1.1,
      tick: k => {
        const sink = easeInOut(clamp01(k / 0.75)) * 2.3;
        const m = M0.clone();
        m.elements[13] -= sink;
        mesh(m);
        um.uBoost.value = Math.sin(Math.PI * k);
        this.goalLight.intensity = 6 + 30 * Math.sin(Math.PI * k);
      },
      done: () => { um.uBoost.value = 0; this.goalLight.intensity = 6; onDone(); },
    });
    const mesh = (m: THREE.Matrix4) => { this.block.matrix.copy(m); this.block.matrixWorldNeedsUpdate = true; };
  }

  animateSplit(s: State, onDone: () => void) {
    if (s.kind !== 'split') return onDone();
    this.block.visible = false;
    this.marker.visible = true;
    this.flash = 1;
    [s.a, s.b].forEach((c, i) => {
      const m = this.shards[i];
      m.visible = true;
      const M = this.shardMatrix(c[0], c[1]);
      this.anims.push({ t: 0, dur: 0.45, tick: k => { const mm = M.clone(); mm.elements[13] += (1 - easeOut(k)) * 4; m.matrix.copy(mm); m.matrixWorldNeedsUpdate = true; }, done: i === 1 ? onDone : undefined });
    });
  }

  flash = 0;

  /** Soft expanding ring where the block lands: makes each roll feel weighty. */
  landPulse(cells: [number, number][], color = 0xff5a78) {
    if (!this.tex.pulse) this.tex.pulse = canvasTex((c, sz) => { c.strokeStyle = '#fff'; c.lineWidth = 10; c.shadowColor = '#fff'; c.shadowBlur = 18; rr(c, 30, 30, sz - 60, sz - 60, 40); c.stroke(); });
    for (const [x, y] of cells) {
      const m = new THREE.Mesh(this.geo.plane, new THREE.MeshBasicMaterial({ map: this.tex.pulse, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.position.copy(this.cellPos(x, y)); m.position.y = 0.02;
      m.userData.fx = true;
      this.scene.add(m);
      this.anims.push({ t: 0, dur: 0.45, tick: k => { m.scale.setScalar(0.8 + k * 0.6); (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k); }, done: () => { this.scene.remove(m); (m.material as THREE.Material).dispose(); } });
    }
  }

  /** Burst of sparks rising out of the Well on a win. */
  /** Warp: the block shrinks into one portal and grows out of its twin. */
  animateWarp(from: [number, number], to: [number, number], onDone: () => void) {
    const pf = this.cellPos(from[0], from[1]), pt = this.cellPos(to[0], to[1]);
    const m = new THREE.Matrix4(), sc = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
    const put = (p: THREE.Vector3, k: number, spin: number) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin);
      sc.set(Math.max(0.02, k), Math.max(0.02, k), Math.max(0.02, k));
      v.set(p.x, k, p.z);
      m.compose(v, q, sc);
      this.block.matrix.copy(m); this.block.matrixWorldNeedsUpdate = true;
    };
    this.landPulse([from], 0x6cc8ff);
    this.anims.push({ t: 0, dur: 0.28, tick: k => put(pf, 1 - easeInOut(k), k * 4), done: () => {
      this.landPulse([to], 0x6cc8ff);
      this.flash = 1;
      this.anims.push({ t: 0, dur: 0.32, tick: k => put(pt, easeOut(k), (1 - k) * 4), done: onDone });
    } });
  }

  winBurst() {
    const N = 90;
    const pos = new Float32Array(N * 3);
    const vel: THREE.Vector3[] = [];
    const g0 = this.goalGroup.position;
    for (let i = 0; i < N; i++) {
      pos.set([g0.x, 0.1, g0.z], i * 3);
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 2.2;
      vel.push(new THREE.Vector3(Math.cos(a) * r, 3 + Math.random() * 5, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = (this.embers.material as THREE.PointsMaterial).clone();
    mat.size = 0.28; mat.color.setHex(0xffc0cc); mat.opacity = 1;
    const pts = new THREE.Points(geo, mat);
    pts.userData.fx = true;
    this.scene.add(pts);
    let last = 0;
    this.anims.push({ t: 0, dur: 1.6, tick: k => {
      const dt = (k - last) * 1.6; last = k;
      const a = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < N; i++) { vel[i].y -= 6 * dt; a.setXYZ(i, a.getX(i) + vel[i].x * dt, a.getY(i) + vel[i].y * dt, a.getZ(i) + vel[i].z * dt); }
      a.needsUpdate = true; mat.opacity = 1 - k;
    }, done: () => { this.scene.remove(pts); geo.dispose(); mat.dispose(); } });
  }
  bump(d: Dir, onDone: () => void) {
    const [dx, dz] = d === 'E' ? [1, 0] : d === 'W' ? [-1, 0] : d === 'S' ? [0, 1] : [0, -1];
    const s = this.state!;
    const mesh = s.kind === 'block' ? this.block : this.shards[s.active];
    const M0 = mesh.matrix.clone();
    this.anims.push({ t: 0, dur: 0.18, tick: k => { const m = M0.clone(); const a = Math.sin(Math.PI * k) * 0.12; m.elements[12] += dx * a; m.elements[14] += dz * a; mesh.matrix.copy(m); mesh.matrixWorldNeedsUpdate = true; }, done: () => { mesh.matrix.copy(M0); mesh.matrixWorldNeedsUpdate = true; onDone(); } });
  }

  /** A move that isn't allowed (edge, or standing on glass): lean about 10 degrees that way, then settle back with a small wobble. */
  nope(d: Dir, onDone: () => void, glassCell?: number) {
    const s = this.state!;
    let mesh: THREE.Mesh, M0: THREE.Matrix4, cells: [number, number][];
    if (s.kind === 'block') { mesh = this.block; M0 = this.blockMatrix(s.x, s.y, s.o); cells = blockCells(s.x, s.y, s.o); }
    else { const c = s.active === 0 ? s.a : s.b; mesh = this.shards[s.active]; M0 = this.shardMatrix(c[0], c[1]); cells = [c]; }
    const { p, axis, ang } = this.rollPivot(cells, d);
    const T = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
    const Ti = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
    const R = new THREE.Matrix4();
    const tile = glassCell !== undefined ? this.tiles.get(glassCell) : undefined;
    if (tile) tile.userData.wobble = 1;
    this.anims.push({
      t: 0, dur: 0.36,
      tick: k => {
        const f = k < 0.32 ? Math.sin((Math.PI / 2) * (k / 0.32)) : Math.cos(Math.PI * 1.5 * ((k - 0.32) / 0.68)) * Math.exp(-3 * (k - 0.32));
        R.makeRotationAxis(axis, ang * 0.17 * f);
        mesh.matrix.copy(T).multiply(R).multiply(Ti).multiply(M0);
        mesh.matrixWorldNeedsUpdate = true;
      },
      done: () => { mesh.matrix.copy(M0); mesh.matrixWorldNeedsUpdate = true; onDone(); },
    });
  }

  pressSwitch(cell: number) {
    const g = this.switchMeshes.get(cell);
    const btn = g?.getObjectByName('btn');
    if (!btn) return;
    this.anims.push({ t: 0, dur: 0.35, tick: k => { btn.position.y = 0.035 - Math.sin(Math.PI * k) * 0.04; } });
  }

  get animating() { return this.anims.length > 0; }

  /** Watch the frame time and lower quality if the device can't keep up (about 40 fps for 3 s). */
  private adapt(dt: number) {
    if (this.time < 2 || this.quality >= 2 || dt > 0.5) return; // skip warm-up and tab-switch gaps
    this.avgDt += (dt - this.avgDt) * 0.05;
    this.slowT = this.avgDt > 1 / 40 ? this.slowT + dt : Math.max(0, this.slowT - dt);
    if (this.slowT < 3) return;
    this.slowT = 0;
    this.avgDt = 1 / 60;
    this.quality++;
    if (this.quality === 1) {
      this.renderer.setPixelRatio(1);
      this.composer.setPixelRatio(1);
      this.resize(this.w, this.h);
    } else {
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (m) (Array.isArray(m) ? m : [m]).forEach(x => (x.needsUpdate = true)); });
    }
    document.documentElement.dataset.quality = String(this.quality);
  }

  private hue = new THREE.Color();
  private seamHex() { return this.skin.rainbow ? this.hue.setHSL((this.time * 0.12) % 1, 1, 0.6).getHex() : this.skin.seam; }

  update(dt: number) {
    this.time += dt;
    this.adapt(dt);
    // animations
    for (const a of [...this.anims]) {
      a.t += dt;
      const k = clamp01(a.t / a.dur);
      a.tick(k);
      if (k >= 1) { const i = this.anims.indexOf(a); if (i >= 0) this.anims.splice(i, 1); a.done?.(); }
    }
    // tile intro + bridges
    this.introT += dt;
    for (const [, g] of this.tiles) {
      if (g.userData.broken) continue;
      const base = g.userData.base as THREE.Vector3;
      const k = easeOut(clamp01((this.introT - g.userData.delay) / 0.55));
      let y = base.y - (1 - k) * 5;
      if (g.userData.bridge) {
        const b = this.bridgeMeshes.find(q => q.obj === g)!;
        const target = g.userData.targetOpen ?? b.open;
        b.open += (target - b.open) * Math.min(1, dt * 10);
        y -= (1 - b.open) * 0.9;
        g.scale.setScalar(0.35 + 0.65 * b.open);
        g.visible = b.open > 0.02;
      }
      if (g.userData.wobble) { y += Math.sin(this.time * 46) * 0.035 * g.userData.wobble; g.userData.wobble = Math.max(0, g.userData.wobble - dt * 2.2); }
      g.position.y = y;
    }
    // active shard marker
    const s = this.state;
    if (s && s.kind === 'split' && this.marker.visible) {
      const m = this.shards[s.active];
      const p = new THREE.Vector3().setFromMatrixPosition(m.matrix);
      this.marker.position.set(p.x, 1.25 + Math.sin(this.time * 4) * 0.06, p.z);
      this.marker.rotation.y = this.time;
      this.shards.forEach((sh, i) => ((sh.userData.seam as THREE.MeshBasicMaterial).color.setHex(this.seamHex()).multiplyScalar(i === s.active ? 1.15 : 0.3)));
    } else {
      (this.block.userData.seam as THREE.MeshBasicMaterial).color.setHex(this.seamHex());
    }
    // seams pulse
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 2.2) + this.flash;
    this.flash *= Math.pow(0.02, dt);
    (this.block.userData.seam as THREE.MeshBasicMaterial).color.multiplyScalar(pulse);
    if (this.gem.visible) { const st = this.gem.children[0]; st.position.y = 0.62 + Math.sin(this.time * 2.4) * 0.07; st.rotation.y = this.time * 1.6; }
    // portal halos spin
    for (const [, g] of this.tiles) if (g.userData.portal) { const h = g.getObjectByName('halo'); if (h) { h.rotation.y = this.time * 1.5; h.scale.setScalar(1 + Math.sin(this.time * 3) * 0.06); } }
    // goal beam
    const beam = this.goalGroup.getObjectByName('beam') as THREE.Mesh;
    (beam.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    // embers drift up
    const pos = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * (0.25 + (i % 7) * 0.05);
      if (y > 8) y = -8;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
    // camera: intro swoop then gentle breathing
    this.camIntro = Math.max(0, this.camIntro - dt * 0.9);
    const ci = easeInOut(this.camIntro);
    const cam = this.camBase.clone().multiplyScalar(1 + ci * 0.45);
    cam.applyAxisAngle(new THREE.Vector3(0, 1, 0), ci * 0.5 + Math.sin(this.time * 0.25) * 0.02);
    cam.y += Math.sin(this.time * 0.4) * 0.12;
    if (this.shake > 0) { cam.x += (Math.random() - 0.5) * this.shake; cam.y += (Math.random() - 0.5) * this.shake; this.shake *= Math.pow(0.001, dt); }
    this.camera.position.copy(cam);
    this.camera.lookAt(this.camLook);
    // shadows only change while the block, tiles or bridges move
    if (this.anims.length || this.introT < 2.5) this.shadowT = 1.2;
    this.shadowT -= dt;
    if (this.shadowT > 0) this.renderer.shadowMap.needsUpdate = true;
    if (this.quality >= 2) this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}

export { solid };
