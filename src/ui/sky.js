// Sky dome with a sun and soft fair-weather clouds, drawn by a shader.
import * as THREE from 'three';

export const HORIZON = new THREE.Color(0xc3d3df);

export function makeSky(sunDir) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: { sun: { value: sunDir }, horizon: { value: HORIZON } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 sun; uniform vec3 horizon;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0), s = max(dot(d, sun), 0.0);
        vec3 zenith = vec3(0.075, 0.22, 0.52), mid = vec3(0.25, 0.46, 0.74);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        c = mix(c, zenith, smoothstep(0.15, 0.85, h));
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 8.0) * 0.10 + pow(s, 90.0) * 0.25);
        if (d.y > 0.02) {
          vec2 q = d.xz / (d.y + 0.12);
          float n = fbm(q * 1.15 + 3.7), m = fbm(q * 1.15 + 3.7 + sun.xz * 0.07);
          float a = smoothstep(0.50, 0.74, n) * smoothstep(0.02, 0.2, d.y);
          vec3 lit = mix(vec3(0.72, 0.77, 0.84), vec3(1.0, 0.985, 0.96), clamp(0.55 + (n - m) * 5.0, 0.0, 1.0));
          c = mix(c, lit, a * 0.85);
        }
        c += vec3(1.0, 0.95, 0.85) * smoothstep(0.99955, 0.9998, s) * 6.0;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  return dome;
}
