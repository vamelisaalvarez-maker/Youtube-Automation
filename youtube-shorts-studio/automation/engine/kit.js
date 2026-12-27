// Scalebar render kit: three.js world + 2D finishing (bloom, grain, captions, live scale bar).
import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export { T, mergeGeometries, RoundedBoxGeometry };
export const W = 1080, H = 1920, FPS = 30;
export const C = { ink: '#0d1118', paper: '#f6f1e7', orange: '#ff6a1a', steel: '#9aa7b8' };
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, u) => a + (b - a) * u;
export const ease = u => { u = clamp(u); return u * u * (3 - 2 * u); };
export const eio = u => { u = clamp(u); return u < .5 ? 8 * u ** 4 : 1 - (-2 * u + 2) ** 4 / 2; };
export const eout = u => 1 - (1 - clamp(u)) ** 4;
export const ramp = (t, a, b) => clamp((t - a) / (b - a));
export const xerp = (a, b, u) => a * (b / a) ** u; // zoom evenly across orders of magnitude
export const back = u => { u = clamp(u); return 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2; };
export function rng(s) { return () => { s |= 0; s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const NOISE = `float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n3(p);p=p*2.03+7.1;a*=.5;}return s;}`;
export { NOISE };

const cache = {};
export const tex = async (f, srgb = true, rep = 0) => {
  const k = f + srgb + rep; if (cache[k]) return cache[k];
  const t = await new T.TextureLoader().loadAsync('/tex/' + f);
  if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); }
  return cache[k] = t;
};
export const hdr = async n => { if (cache[n]) return cache[n]; const h = await new HDRLoader().loadAsync('/ph/' + n + '.hdr'); h.mapping = T.EquirectangularReflectionMapping; return cache[n] = h; };

export function world({ fov = 40, near = .1, far = 1e5, bg = 0x05070c, shift = 140 } = {}) { // shift: look-at targets land above the captions
  const s = new T.Scene(); s.background = new T.Color(bg);
  const cam = new T.PerspectiveCamera(fov, W / H, near, far);
  if (shift) cam.setViewOffset(W, H, 0, shift, W, H); return { s, cam };
}
export async function sky(s, name, { i = 1, bgI = 1, rot = 0, bg = true, blur = 0 } = {}) {
  const h = await hdr(name); s.environment = h; s.environmentIntensity = i; s.environmentRotation.y = rot;
  if (bg) { s.background = h; s.backgroundIntensity = bgI; s.backgroundRotation.y = rot; s.backgroundBlurriness = blur; }
}
export function sun(s, pos, i = 3, color = 0xfff1dd, box = 0, map = 2048) {
  const l = new T.DirectionalLight(color, i); l.position.copy(pos); s.add(l, l.target);
  if (box) { l.castShadow = true; l.shadow.mapSize.set(map, map); const c = l.shadow.camera; c.left = c.bottom = -box; c.right = c.top = box; c.near = .01 * box; c.far = pos.length() + box * 4; l.shadow.normalBias = box * .002; }
  return l;
}
export const std = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .6, ...o });
export const mesh = (g, m, x = 0, y = 0, z = 0, sh = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = sh; return o; };
export const glow = (color, k = 1) => new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), toneMapped: false });
export function instances(g, m, list, sh = true) { // list: [x,y,z, sx,sy,sz, ry, color]
  const o = new T.InstancedMesh(g, m, list.length), M = new T.Matrix4(), q = new T.Quaternion(), up = V(0, 1, 0);
  list.forEach((a, i) => { M.compose(V(a[0], a[1], a[2]), q.setFromAxisAngle(up, a[6] || 0), V(a[3] ?? 1, a[4] ?? a[3] ?? 1, a[5] ?? a[3] ?? 1)); o.setMatrixAt(i, M); if (a[7] !== undefined) o.setColorAt(i, new T.Color(a[7])); });
  o.castShadow = o.receiveShadow = sh; o.frustumCulled = false; return o;
}
export async function stars(s, r = 5e4, { n = 2500, milky = .5, size = 3, rot = [.9, .3, .6] } = {}) {
  const R = rng(7), p = [], c = [];
  for (let i = 0; i < n; i++) { const v = V(R() - .5, R() - .5, R() - .5).normalize().multiplyScalar(r * .98); p.push(v.x, v.y, v.z); const b = .5 + 2.2 * R() ** 6, w = R(); c.push(b * (.85 + .15 * w), b * .92, b * (1 - .2 * w)); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const G = new T.Group(); G.add(new T.Points(g, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, toneMapped: false, depthWrite: false })));
  if (milky) { const m = new T.Mesh(new T.SphereGeometry(r, 48, 24), new T.MeshBasicMaterial({ map: await tex('milky.jpg'), side: T.BackSide, color: new T.Color(milky * 1.7, milky * 1.7, milky * 1.9), depthWrite: false, toneMapped: false })); m.rotation.set(...rot); m.renderOrder = -2; G.add(m); }
  G.onBeforeRender = 0; s.add(G); return G;
}
export function atmosphere(r, color = '#5aa9ff', k = 1.2, th = 1.045, p = 3.2) {
  return new T.Mesh(new T.SphereGeometry(r * th, 96, 48), new T.ShaderMaterial({ transparent: true, side: T.BackSide, depthWrite: false, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color(color) }, k: { value: k }, sd: { value: V(1, .3, .6).normalize() }, p: { value: p } }, vertexShader: 'varying vec3 n,v,w;void main(){n=normalize(normalMatrix*normal);w=normalize(mat3(modelMatrix)*normal);vec4 q=modelViewMatrix*vec4(position,1.);v=normalize(-q.xyz);gl_Position=projectionMatrix*q;}', fragmentShader: 'varying vec3 n,v,w;uniform vec3 c,sd;uniform float k,p;void main(){float f=pow(clamp(-dot(n,v)*2.6,0.,1.),p);gl_FragColor=vec4(c*f*k*(.12+.88*smoothstep(-.35,.5,dot(w,sd))),1.);}' }));
}
export async function planet(name, r, o = {}) {
  const m = mesh(new T.SphereGeometry(r, 128, 64), std(0xffffff, { map: await tex(name + '.jpg'), roughness: .95, ...o }), 0, 0, 0, false); return m;
}
export async function earth(r, { clouds = .85, atmo = 1.1, sunDir = V(1, .3, .6), rough = .55 } = {}) {
  const G = new T.Group(), e = await planet('earth', r, { roughness: rough, bumpMap: await tex('earth-topology.png', false), bumpScale: 3 }); G.add(e); G.globe = e;
  if (clouds) { const c = new T.Mesh(new T.SphereGeometry(r * 1.004, 128, 64), new T.MeshStandardMaterial({ alphaMap: await tex('clouds.jpg', false), color: 0xffffff, transparent: true, opacity: clouds, roughness: 1, depthWrite: false })); G.add(c); G.clouds = c; }
  if (atmo) { const a = atmosphere(r, '#5aa9ff', atmo); a.material.uniforms.sd.value.copy(sunDir).normalize(); G.add(a); }
  return G;
}
export async function saturn(r, ringTilt = 0) {
  const G = new T.Group(); G.add(await planet('saturn', r)); G.children[0].scale.y = .902;
  const a = r * 74658 / 60268, b = r * 136775 / 60268, g = new T.RingGeometry(a, b, 256, 1), P = g.attributes.position, U = g.attributes.uv;
  for (let i = 0; i < P.count; i++) U.setXY(i, (Math.hypot(P.getX(i), P.getY(i)) - a) / (b - a), .5);
  const t = await tex('saturn_ring.png'); const ring = new T.Mesh(g, new T.MeshStandardMaterial({ map: t, side: T.DoubleSide, transparent: true, roughness: 1, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .35, depthWrite: false })); ring.rotation.x = -Math.PI / 2; G.add(ring); G.ring = ring; G.rotation.x = ringTilt; return G;
}
let personGeo;
export function personGeometry() { // 1.75 m mannequin, feet at 0: the Scalebar surveyor
  if (personGeo) return personGeo; const p = [], add = (g, x, y, z = 0, rz = 0, rx = 0) => { g = g.index ? g.toNonIndexed() : g; g.rotateZ(rz); g.rotateX(rx); g.translate(x, y, z); p.push(g); };
  add(new T.SphereGeometry(.108, 20, 14).scale(.9, 1.12, 1), 0, 1.625); add(new T.CylinderGeometry(.05, .06, .1, 12), 0, 1.47);
  add(new T.CapsuleGeometry(.135, .30, 6, 16).scale(1.22, 1, .78), 0, 1.2); add(new T.CapsuleGeometry(.125, .1, 6, 16).scale(1.15, 1, .85), 0, .95);
  for (const q of [-1, 1]) { add(new T.CapsuleGeometry(.07, .74, 6, 12), q * .095, .46, 0, q * .035); add(new T.CapsuleGeometry(.047, .52, 6, 12), q * .225, 1.13, 0, q * .1); add(new T.SphereGeometry(.05, 10, 8), q * .262, .82); add(new T.CapsuleGeometry(.05, .13, 4, 10), q * .115, .05, .05, 0, Math.PI / 2); }
  return personGeo = mergeGeometries(p.map(g => { g.deleteAttribute('uv'); return g; }));
}
export const person = (h = 1.75, color = C.orange) => { const m = mesh(personGeometry(), std(color, { roughness: .42 })); m.scale.setScalar(h / 1.75); return m; };
export function strut(list, a, b, w) { const d = b.clone().sub(a); list.push([a.clone().add(b).multiplyScalar(.5), d.length(), w, d.normalize()]); }
export function struts(list, mat) {
  const o = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), mat, list.length), M = new T.Matrix4(), q = new T.Quaternion();
  list.forEach(([c, l, w, d], i) => { M.compose(c, q.setFromUnitVectors(V(0, 1, 0), d), V(w, l, w)); o.setMatrixAt(i, M); }); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; return o;
}
export function eiffelStruts(L = [], ox = 0, oz = 0, detail = 1) { // 330 m
  const hw = y => y < 276 ? 62.5 * Math.exp(-y / 82) * (1 - y / 420) + 3.2 : 3, leg = y => Math.max(0, 13 * (1 - y / 118)), ys = [];
  for (let y = 0; y <= 276; y += (y < 116 ? 14.4 : 20) / detail) ys.push(y); ys.push(276);
  const pt = (y, sx, sz, i, j) => V(ox + sx * (hw(y) - i * leg(y) * 1.9), y, oz + sz * (hw(y) - j * leg(y) * 1.9));
  for (let k = 0; k + 1 < ys.length; k++) { const a = ys[k], b = ys[k + 1], w = 1.5 - a / 330;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const inner = leg(a) > 1 ? [[0, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0]];
      for (const [i, j] of inner) strut(L, pt(a, sx, sz, i, j), pt(b, sx, sz, i, j), w * 1.25);
      if (inner.length > 1) { for (const f of [0, 1]) { strut(L, pt(a, sx, sz, 0, f), pt(b, sx, sz, 1, f), w * .6); strut(L, pt(a, sx, sz, 1, f), pt(b, sx, sz, 0, f), w * .6); strut(L, pt(a, sx, sz, f, 0), pt(b, sx, sz, f, 1), w * .6); strut(L, pt(a, sx, sz, f, 1), pt(b, sx, sz, f, 0), w * .6); } } }
    if (a > 116) for (const q of [-1, 1]) { strut(L, pt(a, -1, q, 0, 0), pt(b, 1, q, 0, 0), w * .6); strut(L, pt(a, 1, q, 0, 0), pt(b, -1, q, 0, 0), w * .6); strut(L, pt(a, q, -1, 0, 0), pt(b, q, 1, 0, 0), w * .6); strut(L, pt(a, q, 1, 0, 0), pt(b, q, -1, 0, 0), w * .6); } }
  for (const [y, e] of [[57, 4], [116, 3], [276, 3]]) for (let k = -2; k <= 2; k++) { const h = hw(y) + e; strut(L, V(ox - h, y + k, oz + h), V(ox + h, y + k, oz + h), 1.6); strut(L, V(ox - h, y + k, oz - h), V(ox + h, y + k, oz - h), 1.6); strut(L, V(ox + h, y + k, oz - h), V(ox + h, y + k, oz + h), 1.6); strut(L, V(ox - h, y + k, oz - h), V(ox - h, y + k, oz + h), 1.6); }
  for (let k = 0; k < 14; k++) { const a = Math.PI * k / 14, b = Math.PI * (k + 1) / 14, f = x => V(-Math.cos(x) * 37, 16 + Math.sin(x) * 36, 0); for (const q of [-1, 1]) { const A = f(a), B = f(b), o = q * hw(45) * 1.02; strut(L, V(ox + A.x, A.y, oz + o), V(ox + B.x, B.y, oz + o), 1.8); strut(L, V(ox + o, A.y, oz + A.x), V(ox + o, B.y, oz + B.x), 1.8); } }
  strut(L, V(ox, 276, oz), V(ox, 330, oz), 2.4); return L;
}
export function cityMaterial({ night = 0, base = 0x8b929c, cell = 3.8, unit = 1, lit = .32 } = {}) { // procedural windows from world position; unit = meters per world unit
  const m = std(0xffffff, { roughness: .55, metalness: .05 }); m.color.set(base);
  m.onBeforeCompile = s => { s.uniforms.uN = { value: night }; m.userData.s = s;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vWn;varying float vId;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq=modelMatrix*instanceMatrix*vec4(transformed,1.);vW=wq.xyz;vWn=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);vId=float(gl_InstanceID);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vWn;varying float vId;uniform float uN;float hh(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.72)))*43758.5453);}')
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec2 u=(abs(vWn.x)>.6?vW.zy:vW.xy)*${(unit / cell).toFixed(5)};float side=step(abs(vWn.y),.5);vec2 ce=floor(u),fr=fract(u);float fw=clamp(1.4-max(fwidth(u.x),fwidth(u.y))*1.3,0.,1.);float win=mix(.45,step(.18,fr.x)*step(fr.x,.82)*step(.22,fr.y)*step(fr.y,.8),fw)*side;float rnd=hh(vec3(ce,vId));float on=mix(${lit.toFixed(2)},step(${(1 - lit).toFixed(2)},rnd),fw);diffuseColor.rgb*=mix(1.,.32,win*.8);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uN*win*on*mix(vec3(1.,.72,.38),vec3(.75,.88,1.),step(.8,hh(vec3(vId))))*(.5+.9*hh(vec3(ce.yx,vId)));'); };
  return m;
}
export function city({ size = 3000, block = 90, hmax = 300, seed = 3, unit = 1, core = .25, clear = 0, night = 0, base, dens = 1, lit } = {}) { // meters
  const R = rng(seed), L = [];
  for (let x = -size / 2; x < size / 2; x += block) for (let z = -size / 2; z < size / 2; z += block) { const d = Math.hypot(x, z) / (size / 2); if (d > 1 || R() > dens || Math.hypot(x, z) < clear) continue;
    for (let k = 0; k < 4; k++) { const w = block * (.28 + .13 * R()), h = (12 + 26 * R() + hmax * Math.exp(-((d / core) ** 2)) * R() ** 2.2), g = .55 + .45 * R(); L.push([(x + (k % 2 ? .23 : -.23) * block) / unit, h / 2 / unit, (z + (k > 1 ? .23 : -.23) * block) / unit, w / unit, h / unit, block * (.28 + .13 * R()) / unit, 0, new T.Color(g, g * .99, g * (.94 + .1 * R()))]); } }
  return instances(new T.BoxGeometry(1, 1, 1), cityMaterial({ night, unit, base, lit }), L);
}
export function burj(unit = 1, mat = std(0xaebccb, { metalness: .7, roughness: .28 })) { // 828 m, stepped three-lobe tower
  const p = []; for (let i = 0; i < 24; i++) { const y = i * 26, r = 46 * (1 - i / 25) ** .8 + 4; for (let k = 0; k < 3; k++) { const s = Math.max(.12, 1 - Math.floor((i + k) / 3) * .115), a = k * 2.094; const g = new T.CylinderGeometry(r * .33, r * .34, 26, 12); g.translate(Math.cos(a) * r * s * .75, y + 13, Math.sin(a) * r * s * .75); p.push(g); } const c = new T.CylinderGeometry(r * .36, r * .37, 26, 16); c.translate(0, y + 13, 0); p.push(c); }
  const s = new T.CylinderGeometry(.8, 5, 204, 12); s.translate(0, 726, 0); p.push(s); const g = mergeGeometries(p); g.scale(1 / unit, 1 / unit, 1 / unit); return mesh(g, mat);
}
export function terrain(w, seg, fn, mat) { const g = new T.PlaneGeometry(w, w, seg, seg); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, fn(p.getX(i), p.getZ(i))); g.computeVertexNormals(); return mesh(g, mat); }
export function noise2(seed = 1) { const R = rng(seed), P = Array.from({ length: 512 }, () => R()); const h = (x, y) => P[((x & 255) + 57 * (y & 255) * 3) & 511] * .6 + P[((x * 31 & 255) ^ (y * 17 & 255)) & 511] * .4; const n = (x, y) => { const a = Math.floor(x), b = Math.floor(y), u = ease(x - a), v = ease(y - b); return lerp(lerp(h(a, b), h(a + 1, b), u), lerp(h(a, b + 1), h(a + 1, b + 1), u), v); }; return (x, y, o = 5) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * n(x, y); x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; a *= .5; } return s; }; }

export const aim = (cam, tx, ty, tz, az, el, h) => { const d = h / 2 / Math.tan(cam.fov * Math.PI / 360); cam.position.set(tx + Math.sin(az) * Math.cos(el) * d, ty + Math.sin(el) * d, tz + Math.cos(az) * Math.cos(el) * d); cam.lookAt(tx, ty, tz); }; // h = world height the frame shows at the target
let flareTex; export const flare = (color, size, k = 1, fixed = false) => { if (!flareTex) { const c = new OffscreenCanvas(256, 256), x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128); for (const [a, b] of [[0, 1], [.08, .9], [.2, .35], [.45, .09], [1, 0]]) g.addColorStop(a, `rgba(255,255,255,${b})`); x.fillStyle = g; x.fillRect(0, 0, 256, 256); flareTex = new T.CanvasTexture(c); } const s = new T.Sprite(new T.SpriteMaterial({ map: flareTex, color: new T.Color(color).multiplyScalar(k), blending: T.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, sizeAttenuation: !fixed })); s.scale.setScalar(size); return s; };
export const canvasTex = (w, h, draw, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
export const ground = async (s, name, size, rep, color = 0xffffff, rough = 1, y = 0) => { const m = mesh(new T.PlaneGeometry(size, size), std(color, { map: await tex(name + '_d.jpg', true, rep), normalMap: await tex(name + '_n.jpg', false, rep), roughness: rough })); m.rotation.x = -Math.PI / 2; m.position.y = y; s.add(m); return m; };
export function motes(n, box, size, color, k = 1, seed = 4) { const R = rng(seed), p = []; for (let i = 0; i < n; i++) p.push((R() - .5) * box[0], (R() - .5) * box[1], (R() - .5) * box[2]); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); const o = new T.Points(g, new T.PointsMaterial({ size: size * 2, map: flare('#fff', 1).material.map, color: new T.Color(color).multiplyScalar(k * 1.6), transparent: true, opacity: .8, depthWrite: false, blending: T.AdditiveBlending })); o.frustumCulled = false; const b0 = p.slice(); o.flow = dy => { const a = g.attributes.position; for (let i = 0; i < n; i++) { let y = (b0[i * 3 + 1] + dy + box[1] / 2) % box[1]; if (y < 0) y += box[1]; a.setY(i, y - box[1] / 2); } a.needsUpdate = true; }; return o; }
export const comma = n => Math.round(n).toLocaleString('en-US');

// ---------- finishing ----------
const F = (w, s) => `${w} ${s}px Archivo`;
export function text(x, s, px, py, { size = 44, w = 800, color = C.paper, align = 'center', stroke = 0, alpha = 1, shadow = 14, sp = 0 } = {}) {
  x.save(); x.globalAlpha *= alpha; x.font = F(w, size); x.textAlign = align; x.textBaseline = 'middle'; x.letterSpacing = sp + 'px';
  if (shadow) { x.shadowColor = 'rgba(0,0,0,.75)'; x.shadowBlur = shadow; }
  if (stroke) { x.lineJoin = 'round'; x.lineWidth = stroke; x.strokeStyle = 'rgba(8,10,15,.92)'; x.strokeText(s, px, py); }
  x.fillStyle = color; x.fillText(s, px, py); x.restore();
}
export const unitText = m => { const a = Math.abs(m), f = (v, u) => `${v >= 100 ? Math.round(v).toLocaleString('en-US') : +v.toPrecision(2)} ${u}`; return a >= 9.4e14 ? f(m / 9.4607e15, 'light-years') : a >= 1e9 ? f(m / 1e9, 'million km') : a >= 1000 ? f(m / 1000, 'km') : a >= 1 ? f(m, 'm') : a >= .01 ? f(m * 100, 'cm') : f(m * 1000, 'mm'); };
export class Finish {
  constructor(canvas) {
    this.x = canvas.getContext('2d', { alpha: false }); this.b = new OffscreenCanvas(W / 4 + 60, H / 4 + 60); this.bx = this.b.getContext('2d'); this.c = new OffscreenCanvas(W / 4 + 60, H / 4 + 60); this.cx = this.c.getContext('2d');
    this.g = []; for (let k = 0; k < 3; k++) { const n = new OffscreenCanvas(270, 480), c = n.getContext('2d'), d = c.createImageData(270, 480), R = rng(k + 1); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 128 + (R() - .5) * 150; d.data[i + 3] = 255; } c.putImageData(d, 0, 0); this.g.push(n); }
    this.v = this.x.createRadialGradient(W / 2, H * .47, H * .3, W / 2, H * .47, H * .68); this.v.addColorStop(0, 'rgba(0,0,0,0)'); this.v.addColorStop(1, 'rgba(2,4,9,.42)');
  }
  image(gl, { punch = 0, bloom = .5, thr = 1.5, flash = 0, fade = 0 }, i) {
    const x = this.x, z = 1 + punch * .16; x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.filter = 'none';
    x.drawImage(gl, W / 2 * (1 - z), H / 2 * (1 - z), W * z, H * z);
    if (punch > .05) { x.globalAlpha = .4; for (let k = 1; k < 4; k++) { const q = z + punch * .035 * k; x.drawImage(gl, W / 2 * (1 - q), H / 2 * (1 - q), W * q, H * q); } x.globalAlpha = 1; }
    if (bloom) { this.cx.drawImage(gl, 0, 0, W / 4 + 60, H / 4 + 60); this.cx.drawImage(gl, 30, 30, W / 4, H / 4); this.bx.filter = `brightness(.66) contrast(${thr * 2.6}) blur(9px)`; this.bx.drawImage(this.c, 0, 0); x.globalCompositeOperation = 'screen'; x.globalAlpha = bloom; x.drawImage(this.b, 30, 30, W / 4, H / 4, 0, 0, W, H); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; }
    x.fillStyle = this.v; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'overlay'; x.globalAlpha = .07; x.drawImage(this.g[i % 3], 0, 0, W, H); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    if (flash) { x.fillStyle = `rgba(255,250,240,${flash})`; x.fillRect(0, 0, W, H); } if (fade) { x.fillStyle = `rgba(4,6,10,${fade})`; x.fillRect(0, 0, W, H); }
  }
  brand(status) { const x = this.x; x.save(); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 10; x.fillStyle = C.orange; x.fillRect(64, 172, 54, 9); x.fillRect(64, 160, 6, 33); x.fillRect(112, 160, 6, 33); x.restore();
    text(x, 'SCALEBAR', 134, 178, { size: 32, align: 'left', sp: 2 });
    if (status) { const on = status === 'TO SCALE' || status === 'REAL TIME'; x.save(); x.font = F(800, 25); x.letterSpacing = '2px'; const w = x.measureText(status).width + 34; x.fillStyle = on ? C.orange : 'rgba(13,17,24,.72)'; x.beginPath(); x.roundRect(64, 212, w, 44, 8); x.fill(); x.restore(); text(x, status, 81, 235, { size: 25, align: 'left', color: on ? C.ink : C.steel, shadow: 0, sp: 2 }); } }
  scalebar(mPerPx) { if (!mPerPx || !isFinite(mPerPx)) return; const x = this.x, max = 330 * mPerPx, p = 10 ** Math.floor(Math.log10(max)), n = [5, 2, 1].find(k => k * p <= max) * p, w = n / mPerPx, y = 1452; x.save(); x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 9;
    for (let k = 0; k < 4; k++) { x.fillStyle = k % 2 ? C.paper : C.orange; x.fillRect(64 + w * k / 4, y, w / 4 + .5, 12); } x.fillStyle = C.paper; x.fillRect(61, y - 9, 5, 30); x.fillRect(61 + w, y - 9, 5, 30); x.restore(); text(x, unitText(n), 64, y - 34, { size: 36, align: 'left' }); }
  captions(chunks, t) { const c = chunks.find(c => t >= c[0][1] - .04 && t < c.at(-1)[2]); if (!c) return; const x = this.x, sz = 84, up = c.map(w => w[0].toUpperCase()); x.font = F(800, sz); x.letterSpacing = '0px';
    const sp = 24, rows = [[]]; let w = 0; up.forEach((s, i) => { const m = x.measureText(s).width; if (w + m > 850 && rows.at(-1).length) { rows.push([]); w = 0; } rows.at(-1).push([s, m, i]); w += m + sp; });
    const pop = .92 + .08 * back((t - c[0][1] + .04) / .14); x.save(); x.translate(500, 1238); x.scale(pop, pop);
    rows.forEach((r, k) => { let tw = r.reduce((a, b) => a + b[1] + sp, -sp), fit = Math.min(1, 880 / tw), px = -tw / 2, y = (k - (rows.length - 1) / 2) * 98; x.save(); x.scale(fit, fit); for (const [s, m, i] of r) { const on = t >= c[i][1] - .03 && (i === c.length - 1 || t < c[i + 1][1] - .03); text(x, s, px, y, { size: sz, align: 'left', stroke: 17, color: on ? C.orange : C.paper, shadow: 0 }); px += m + sp; } x.restore(); }); x.restore(); }
}
export class Hud { // passed to each shot's hud(): labels pinned to 3D points, dimension lines, counters
  constructor(x, cam) { this.x = x; this.cam = cam; }
  p(v) { const q = v.clone().project(this.cam); return [(q.x + 1) * W / 2, (1 - q.y) * H / 2, q.z < 1 && q.z > -1]; }
  label(v, s, { dx = 90, dy = -60, size = 38, a = 1, sub, color = C.paper } = {}) { const [px, py, ok] = this.p(v); if (!ok || a <= 0 || py < 270 || py > 1420) return; const x = this.x, R = dx > 0; x.save(); x.globalAlpha = a; x.strokeStyle = C.orange; x.lineWidth = 4; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 8; const ex = px + dx * eout(a), ey = py + dy * eout(a); x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.lineTo(ex + (R ? 24 : -24), ey); x.stroke(); x.fillStyle = C.orange; x.beginPath(); x.arc(px, py, 8, 0, 7); x.fill(); x.restore(); const o = { align: R ? 'left' : 'right', alpha: a }; text(x, s, ex + (R ? 36 : -36), ey - (sub ? 15 : 0), { ...o, size, color, stroke: 9 }); if (sub) text(x, sub, ex + (R ? 36 : -36), ey + 24, { ...o, size: 30, color: '#cfd8e3', stroke: 8 }); }
  dim(a, b, s, { k = 1, off = 0, size = 46, side = 1, color = C.orange } = {}) { if (k <= 0) return; let [ax, ay] = this.p(a), [bx, by] = this.p(b); const mx = (ax + bx) / 2, my = (ay + by) / 2, e = eio(k), l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l, ny = (bx - ax) / l; ax = lerp(mx, ax, e) + nx * off; bx = lerp(mx, bx, e) + nx * off; ay = lerp(my, ay, e) + ny * off; by = lerp(my, by, e) + ny * off; const x = this.x; x.save(); x.strokeStyle = color; x.lineWidth = 6; x.shadowColor = 'rgba(0,0,0,.7)'; x.shadowBlur = 8; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); for (const [u, v] of [[ax, ay], [bx, by]]) { x.moveTo(u - nx * 20, v - ny * 20); x.lineTo(u + nx * 20, v + ny * 20); } x.stroke(); x.restore(); const vert = Math.abs(ny) < .5; text(x, s, mx + nx * (off + (vert ? 30 : 52) * side), my + ny * (off + 52 * side), { size, alpha: ramp(k, .4, .9), align: vert ? (nx * side > 0 ? 'left' : 'right') : 'center', stroke: 10 }); }
  big(s, sub, { a = 1, y = 380, size = 132, color = C.paper } = {}) { if (a <= 0) return; const x = this.x; x.font = F(800, size); x.letterSpacing = '0px'; const f = Math.min(1, 900 / x.measureText(s).width); text(x, s, W / 2, y + 20 * (1 - eout(a)), { size: size * f, alpha: a, color, shadow: 20, stroke: 16 }); if (sub) text(x, sub, W / 2, y + size * .5 + 32, { size: 38, color: C.orange, alpha: a, sp: 3, shadow: 8, stroke: 12 }); }
}
