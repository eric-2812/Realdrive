// 3D preview of the generated track with three.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { materialSpec, texturesFor } from '../core/acpack.js';
import { HORIZON, makeSky } from './sky.js';
import { drawTexture, isDrawn, textureUrl } from './textures.js';

const SUN = new THREE.Vector3(0.52, 0.74, 0.42).normalize();
const SHADOW_MAP = 4096;

export class Viewer {
  constructor(container) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.94;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(HORIZON, 0.00016);
    this.scene.add(makeSky(SUN));
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.4, 30000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    // Blue light from the sky, warm bounce from the ground, and a sun with shadows.
    this.scene.add(new THREE.HemisphereLight(0xcfdff2, 0xa89c88, 2.5));
    const sun = (this.sun = new THREE.DirectionalLight(0xfff0d8, 3.0));
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    sun.shadow.bias = -0.0004;
    this.scene.add(sun, sun.target);
    // What glass and car paint mirror: the sky above, a grey street below.
    const pm = new THREE.PMREMGenerator(r), env = new THREE.Scene();
    env.add(makeSky(SUN));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(50, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6f6d68 }));
    floor.position.y = -1.5;
    env.add(floor);
    this.env = pm.fromScene(env, 0, 0.1, 100).texture;
    pm.dispose();
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.textures = new Map(); // name -> THREE.Texture, kept between tracks
    this.materials = new Map(); // of the current track
    this.tour = null;
    this.ready = Promise.resolve();
    this.resize = this.resize.bind(this);
    new ResizeObserver(this.resize).observe(container);
    this.resize();
    // Render only when something changed, so an idle preview costs nothing.
    this.dirty = true;
    this.controls.addEventListener('change', () => (this.dirty = true));
    const loop = (t) => {
      requestAnimationFrame(loop);
      if (this.tour) {
        this.stepTour(t);
        this.dirty = true;
      } else if (this.controls.update()) this.dirty = true;
      if (!this.dirty || this.container.hidden) return;
      this.dirty = false;
      this.render();
    };
    requestAnimationFrame(loop);
  }

  render() {
    this.aimSun();
    this.renderer.render(this.scene, this.camera);
  }

  /** Keep the shadow map on what the camera looks at: sharp up close, wide from the air. */
  aimSun() {
    const cam = this.camera, dir = cam.getWorldDirection(new THREE.Vector3());
    const ground = this.controls.target.y;
    const height = Math.max(0, cam.position.y - ground);
    // Distance to the ground along the view, or just ahead when looking at the horizon.
    const reach = dir.y < -0.05 ? Math.min(height / -dir.y, 900) : 900;
    const half = Math.round(Math.min(700, Math.max(80, Math.min(reach, height * 6 + 60))) / 20) * 20;
    const focus = cam.position.clone().addScaledVector(dir.setY(0).normalize(), Math.min(reach, half * 0.72));
    focus.y = ground;
    // Move in whole shadow texels so edges don't crawl while driving.
    const right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), up = SUN.clone().cross(right);
    const texel = (2 * half) / SHADOW_MAP;
    const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
    const p = right.multiplyScalar(a).addScaledVector(up, b).addScaledVector(SUN, focus.dot(SUN));
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(SUN, half + 400);
    const c = this.sun.shadow.camera;
    this.sun.shadow.normalBias = texel * 1.6;
    if (c.right !== half) {
      Object.assign(c, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 2 * half + 900 });
      c.updateProjectionMatrix();
    }
  }

  /** Texture by name: a photo from the aerial imagery, a file, or a drawn one. */
  texture(name, previews) {
    const p = previews[name];
    if (p) {
      const tex = new THREE.DataTexture(p.data, p.w, p.h, THREE.RGBAFormat);
      if (!name.startsWith('mask_')) tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      this.own.push(tex);
      return tex;
    }
    if (this.textures.has(name)) return this.textures.get(name);
    let tex;
    if (isDrawn(name)) tex = new THREE.CanvasTexture(drawTexture(name));
    else {
      tex = new THREE.Texture();
      this.loading.push(
        new THREE.ImageLoader().loadAsync(textureUrl(name, document.baseURI)).then((img) => {
          tex.image = img;
          tex.needsUpdate = true;
          this.dirty = true;
        }, () => {
          this.textures.delete(name); // try again next time
          console.warn('Texture not loaded:', name);
        }),
      );
    }
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    if (!name.endsWith('_n') && !name.startsWith('detail_')) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.textures.set(name, tex);
    return tex;
  }

  /** The preview's version of a game material, from the same table the export uses. */
  material(name, previews) {
    if (this.materials.has(name)) return this.materials.get(name);
    const spec = materialSpec(name) || materialSpec('grass');
    const { txDiffuse, txNormal, txMask, txDetailR, txDetailG, txDetailB, txDetailA } = spec.maps;
    // Shiny things: the game adds a reflection that grows at grazing angles. The preview gets
    // the same from a standard material with a little roughness.
    const face = spec.properties.find((p) => p.name === 'fresnelC')?.a, map = this.texture(txDiffuse, previews);
    const mat = face !== undefined ? new THREE.MeshStandardMaterial({ map, roughness: face > 0.04 ? 0.12 : 0.6, metalness: 0, envMap: this.env, envMapIntensity: name.startsWith('car_') ? 1.1 : 0.9 }) : new THREE.MeshLambertMaterial({ map });
    if (txNormal) mat.normalMap = this.texture(txNormal, previews);
    if (spec.alphaTested) Object.assign(mat, { alphaTest: 0.35, alphaToCoverage: true });
    if (spec.blend) Object.assign(mat, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    if (txDetailR) {
      const rep = ['multR', 'multG', 'multB', 'multA'].map((k) => spec.properties.find((p) => p.name === k).a);
      const u = { dR: { value: this.texture(txDetailR, previews) }, dRep: { value: new THREE.Vector4(...rep) } };
      const layered = txMask !== 'mask_r' && !!previews[txMask];
      if (layered) Object.assign(u, { dMask: { value: this.texture(txMask, previews) }, dG: { value: this.texture(txDetailG, previews) }, dB: { value: this.texture(txDetailB, previews) }, dA: { value: this.texture(txDetailA, previews) } });
      // The game's formula: colour x blended detail x 2, on gamma-encoded values.
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, u);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xz;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vGround; uniform vec4 dRep; uniform sampler2D dR;${layered ? ' uniform sampler2D dMask, dG, dB, dA;' : ''}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            vec3 det = texture2D(dR, vGround * dRep.x).rgb;
            ${layered ? 'vec4 w = texture2D(dMask, vMapUv); det = det * w.x + texture2D(dG, vGround * dRep.y).rgb * w.y + texture2D(dB, vGround * dRep.z).rgb * w.z + texture2D(dA, vGround * dRep.w).rgb * w.w;' : ''}
            diffuseColor.rgb *= pow(det * 2.0, vec3(2.2));`);
      };
      mat.customProgramCacheKey = () => 'detail' + layered;
    }
    this.materials.set(name, mat);
    return mat;
  }

  /** Leaves cast the shadow of the leaves, not of the card they are drawn on. */
  cutShadow(name, previews) {
    const key = name + ' shadow';
    if (!this.materials.has(key)) this.materials.set(key, new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.texture(materialSpec(name).maps.txDiffuse, previews), alphaTest: 0.35 }));
    return this.materials.get(key);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  show(track, previews = {}) {
    this.stopTour();
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      c.geometry?.dispose();
    }
    for (const mat of this.materials.values()) mat.dispose();
    for (const tex of this.own || []) tex.dispose();
    this.materials = new Map();
    this.own = [];
    this.loading = [];
    texturesFor([...new Set(track.meshes.map((m) => m.material))]).forEach((n) => n !== 'mask_r' && !(n.startsWith('mask_') && !previews[n]) && !previews[n] && this.texture(n, previews));
    for (const m of track.meshes) {
      if (m.hidden) continue; // collision only
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material(m.material, previews));
      const spec = materialSpec(m.material), plant = /^(tree_|bush|leaf_|tuft)/.test(m.material);
      const ground = m.surface && m.surface !== 'WALL';
      mesh.castShadow = !spec?.blend && !ground && !m.material.startsWith('backdrop');
      if (plant && spec?.alphaTested) mesh.customDepthMaterial = this.cutShadow(m.material, previews);
      mesh.receiveShadow = (!plant || m.material === 'tuft') && !m.material.startsWith('backdrop');
      if (spec?.blend) mesh.renderOrder = m.material === 'paint' ? 2 : 1;
      this.group.add(mesh);
    }
    this.markGrid(track.spawns?.grid || []);
    this.track = track;
    this.frame();
    this.dirty = true;
    this.ready = Promise.all(this.loading);
  }

  /** Starting positions as flat brackets on the road (preview only). */
  markGrid(grid) {
    if (!grid.length) return;
    const pos = [], idx = [];
    for (const m of grid) {
      const put = (x, z) => pos.push(m[0] * x + m[8] * z + m[12], m[1] * x + m[9] * z + m[13] + 0.06, m[2] * x + m[10] * z + m[14]);
      for (const [x0, x1, z0, z1] of [[-1.05, 1.05, 2.3, 2.42], [-1.05, -0.93, 1.1, 2.3], [0.93, 1.05, 1.1, 2.3]]) {
        const n = pos.length / 3;
        put(x0, z0); put(x1, z0); put(x1, z1); put(x0, z1);
        idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.markMat ??= new THREE.MeshBasicMaterial({ color: 0xf08a24, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    const mesh = new THREE.Mesh(g, this.markMat);
    mesh.renderOrder = 3;
    this.group.add(mesh);
  }

  /** Point the camera at the start, looking down the road. */
  frame() {
    const t = this.track;
    const g = t?.spawns?.grid?.[0];
    if (g) {
      const [x, y, z] = [g[12], g[13], g[14]];
      const fx = g[8], fz = g[10];
      this.controls.target.set(x + fx * 30, y, z + fz * 30);
      this.camera.position.set(x - fx * 22, y + 9, z - fz * 22);
    } else {
      const b = t.bounds;
      this.controls.target.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
      this.camera.position.set(b.x0, 400, b.z1);
    }
    this.controls.update();
  }

  /** Fly along the main road at driving height. */
  startTour() {
    const road = this.track?.allRoads?.find((r) => r.main) || this.track?.allRoads?.[0];
    if (!road) return;
    const pts = road.pts.map(([x, z], i) => new THREE.Vector3(x, road.h[i] + 1.35, z));
    // Coincident points make the spline produce NaN: keep points at least 1 m apart.
    const clean = pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 1);
    if (clean.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(clean);
    const length = curve.getLength();
    if (!(length > 1)) return;
    this.tour = { curve, length, start: performance.now() };
  }

  stopTour() {
    this.tour = null;
  }

  stepTour(now) {
    const { curve, length, start } = this.tour;
    const speed = 22; // m/s (about 80 km/h)
    // The frame timestamp can be a little older than the click: never go below zero.
    const u = Math.max(0, ((performance.now() - start) / 1000) * speed / length);
    if (u >= 1) {
      this.stopTour();
      this.frame();
      return;
    }
    const p = curve.getPointAt(u);
    const q = curve.getPointAt(Math.min(1, u + 18 / length));
    this.camera.position.copy(p);
    this.controls.target.set(q.x, q.y - 0.6, q.z);
    this.camera.lookAt(this.controls.target);
  }

  /** PNG bytes of the current view, cropped to the aspect ratio Content Manager uses. */
  async snapshot(width = 710, height = 400) {
    await this.ready;
    this.render();
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const s = Math.max(width / src.width, height / src.height);
    const w = src.width * s, h = src.height * s;
    c.getContext('2d').drawImage(src, (width - w) / 2, (height - h) / 2, w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }
}
