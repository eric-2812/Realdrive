// 3D preview of the generated track with three.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { materialCanvases } from './textures.js';

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xa9c6de);
    this.scene.fog = new THREE.Fog(0xa9c6de, 1500, 6000);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 20000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.scene.add(new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1.6));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
    sun.position.set(0.5, 1, 0.3);
    this.scene.add(sun);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.materials = this.makeMaterials();
    this.tour = null;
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
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }

  makeMaterials() {
    const out = {};
    for (const [name, canvas] of Object.entries(materialCanvases())) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      out[name] = new THREE.MeshLambertMaterial({
        map: tex,
        alphaTest: name.startsWith('tree') ? 0.5 : 0,
      });
    }
    return out;
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Materials for aerial-photo chunks, from the small preview copies. */
  photoMaterial(name, preview) {
    if (!this.photos) this.photos = new Map();
    if (this.photos.has(name)) return this.photos.get(name);
    const tex = new THREE.DataTexture(preview.data, preview.w, preview.h, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    this.photos.set(name, mat);
    return mat;
  }

  show(track, previews = {}) {
    this.stopTour();
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      if (c.geometry !== this.markGeo) c.geometry?.dispose();
    }
    for (const mat of this.photos?.values() || []) {
      mat.map.dispose();
      mat.dispose();
    }
    this.photos = new Map();
    for (const m of track.meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeBoundingSphere();
      const mat = this.materials[m.material] || (previews[m.material] ? this.photoMaterial(m.material, previews[m.material]) : this.materials.grass);
      this.group.add(new THREE.Mesh(g, mat));
    }
    // Start grid: small red markers.
    if (!this.markGeo) {
      this.markGeo = new THREE.ConeGeometry(0.9, 2.4, 10);
      this.markGeo.rotateX(Math.PI / 2);
      this.markMat = new THREE.MeshBasicMaterial({ color: 0xe5484d });
    }
    const markGeo = this.markGeo, markMat = this.markMat;
    for (const mat of track.spawns?.grid || []) {
      const mk = new THREE.Mesh(markGeo, markMat);
      mk.matrixAutoUpdate = false;
      mk.matrix.fromArray(mat).multiply(new THREE.Matrix4().makeTranslation(0, 1.2, 0));
      this.group.add(mk);
    }
    this.track = track;
    this.frame();
    this.dirty = true;
  }

  /** Point the camera at the start, looking down the road. */
  frame() {
    const t = this.track;
    const g = t?.spawns?.grid?.[0];
    if (g) {
      const [x, y, z] = [g[12], g[13], g[14]];
      const fx = g[8], fz = g[10];
      this.controls.target.set(x + fx * 30, y, z + fz * 30);
      this.camera.position.set(x - fx * 45, y + 28, z - fz * 45);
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
    const ray = new THREE.Raycaster();
    const pts = road.pts.map(([x, z]) => {
      ray.set(new THREE.Vector3(x, 5000, z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObjects(this.group.children, false)[0];
      return new THREE.Vector3(x, (hit ? hit.point.y : 0) + 1.6, z);
    });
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
    this.camera.lookAt(q.x, q.y - 0.6, q.z);
  }

  /** PNG bytes of the current view, cropped to the aspect ratio Content Manager uses. */
  async snapshot(width = 710, height = 400) {
    this.renderer.render(this.scene, this.camera);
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
