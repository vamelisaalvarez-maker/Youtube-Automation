// Miniature-world kit: every model here is original geometry built in code.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export { T };
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
export const prog = (t, a, d = .5) => ease((t - a) / d);
export const lerp = (a, b, k) => a + (b - a) * k;
export const pop = (t, a, d = .5) => { const x = clamp((t - a) / d); if (!x) return 0; const c = 1.9, y = x - 1; return 1 + (c + 1) * y * y * y + c * y * y; };
export const drop = (t, a, h, d = .45) => { // height above rest: falls, then one small bounce
  const x = (t - a) / d; if (x <= 0) return h; if (x < 1) return h * (1 - x * x); const y = (x - 1) / .5; return y < 1 ? h * .06 * 4 * y * (1 - y) : 0; };
export const rng = s => () => ((s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0) ^ s >>> 14 >>> 0) / 4294967296 % 1;
const cache = {};
export const mat = (color, o = {}) => { const k = color + JSON.stringify(o); return cache[k] ||= new T.MeshStandardMaterial({ color, roughness: .72, ...o }); };
export const glow = (color, i = 1) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: i, roughness: .5 });
const M = (g, m) => { const x = new T.Mesh(g, typeof m === 'string' ? mat(m) : m); x.castShadow = x.receiveShadow = true; return x; };
export const at = (o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
export const box = (w, h, d, m, r = .05) => M(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m);
export const cyl = (a, b, h, m, n = 28) => M(new T.CylinderGeometry(a, b, h, n), m);
export const sph = (r, m, n = 24) => M(new T.SphereGeometry(r, n, n * .7 | 0), m);
export const tor = (r, t, m, arc = 6.2832) => M(new T.TorusGeometry(r, t, 12, 36, arc), m);
export const grp = (...c) => { const g = new T.Group(); g.add(...c); return g; };
export const FONT = 'PJS, Inter, sans-serif';
export function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.redraw = d => { x.clearRect(0, 0, w, h); d(x, w, h); t.needsUpdate = true; }; t.redraw(draw); return t; }
export function rr(x, a, b, w, h, r, f) { x.beginPath(); x.roundRect(a, b, w, h, r); x.fillStyle = f; x.fill(); }
export function fit(x, s, cx, cy, maxW, size, color, weight = 800) { do { x.font = `${weight} ${size}px ${FONT}`; size *= .95; } while (x.measureText(s).width > maxW); x.fillStyle = color; x.fillText(s, cx, cy); }
/** flat panel carrying a drawing; w,h in world units */
export function panel(w, h, draw, o = {}) { const px = o.px || 256; const map = tex(w * px | 0, h * px | 0, draw); const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map, roughness: .8, transparent: !!o.alpha, side: o.double ? 2 : 0, ...(o.lit ? { emissive: '#fff', emissiveMap: map, emissiveIntensity: o.lit } : {}) })); m.receiveShadow = true; m.castShadow = !!o.shadow; m.redraw = map.redraw; return m; }
export function sign(text, w, h, bg, fg, o = {}) { const g = grp(box(w, h, .12, bg, .06)); const p = panel(w * .96, h * .9, (x, W, H) => { x.fillStyle = bg; x.fillRect(0, 0, W, H); fit(x, text, W / 2, H * .53, W * .88, H * (o.k || .62), fg); }, { lit: o.lit, px: o.px || 256 }); p.position.z = .066; g.add(p); g.face = p; g.set = (t2, b2 = bg, f2 = fg) => p.redraw((x, W, H) => { x.fillStyle = b2; x.fillRect(0, 0, W, H); fit(x, t2, W / 2, H * .53, W * .88, H * (o.k || .62), f2); }); return g; }
const SK = ['#f2c9a5', '#c98f63', '#8a5a3c', '#e6b088', '#6b432c'];
const CL = ['#e4572e', '#17bebb', '#ffc914', '#7b5ea7', '#2e86ab', '#f26ca7', '#5fad56', '#f29e4c'];
const HR = ['#2b1d18', '#5a3825', '#b5651d', '#1b1b2a', '#8c8c94'];
/** peg-doll person, ~1 unit tall, faces +z */
export function peep(i = 0, o = {}) {
  const pts = [[0, 0], [.2, 0], [.235, .05], [.225, .28], [.16, .5], [.1, .58], [0, .6]].map(p => new T.Vector2(...p));
  const g = new T.Group(), b = new T.Group(); g.add(b); const c = o.color || CL[i % 8], s = o.skin || SK[i * 3 % 5];
  b.add(M(new T.LatheGeometry(pts, 24), c)); const head = new T.Group(); head.position.y = .74; b.add(head); g.head = head;
  head.add(sph(.2, s)); const hair = M(new T.SphereGeometry(.212, 24, 14, 0, 6.2832, 0, 1.45), o.hair || HR[i * 2 % 5]); hair.rotation.x = -.35; head.add(hair);
  for (const e of [-1, 1]) { const y = sph(.026, '#1b1420', 10); y.position.set(e * .072, -.005, .186); y.castShadow = false; head.add(y); const ch = sph(.03, '#ef8f7f', 10); ch.scale.z = .3; ch.position.set(e * .115, -.06, .158); ch.castShadow = false; head.add(ch);
    const a = M(new T.CapsuleGeometry(.045, .2, 4, 10), c); a.geometry = a.geometry.clone().translate(0, -.12, 0); a.position.set(e * .16, .46, 0); a.rotation.z = e * .35; b.add(a); g[e < 0 ? 'aL' : 'aR'] = a; }
  if (o.bun) { const q = sph(.09, o.hair || HR[i * 2 % 5]); q.position.set(0, .2, -.08); head.add(q); }
  if (o.cap) { const q = cyl(.14, .215, .13, o.cap); q.position.y = .15; const bob = sph(.055, '#fff'); bob.position.y = .245; head.add(q, bob); }
  g.b = b; const k = o.s || 1; g.scale.setScalar(k); return g;
}
export const arms = (p, up) => { p.aL.rotation.z = lerp(-.35, -2.7, up); p.aR.rotation.z = lerp(.35, 2.7, up); };
export const hop = (p, t, sp = 5, h = .13) => { const s = Math.abs(Math.sin(t * sp)); p.b.position.y = s * h; p.b.scale.set(1 + .06 * (1 - s), 1 - .07 * (1 - s) , 1 + .06 * (1 - s)); p.b.rotation.z = Math.sin(t * sp) * .07; };
/** keys: [[time,x,z],...]; hops along them and turns to face travel, idles between */
export function move(p, keys, t, o = {}) { let i = 0; while (i < keys.length - 2 && t >= keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1] || a, d = Math.max(.001, b[0] - a[0]); const k = clamp((t - a[0]) / d), dx = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dz);
  p.position.x = lerp(a[1], b[1], k); p.position.z = lerp(a[2], b[2], k); if (L > .02 && t >= a[0]) p.rotation.y = Math.atan2(dx, dz); if (L > .02 && k > 0 && k < 1) hop(p, t + (o.ph || 0), o.sp || 7); else { hop(p, t + (o.ph || 0), 2.2, .012); if (o.face !== undefined) p.rotation.y = o.face; } }
export const heart = () => { const s = new T.Shape(); s.moveTo(0, -.5); s.bezierCurveTo(-1, .1, -.6, .8, 0, .35); s.bezierCurveTo(.6, .8, 1, .1, 0, -.5); return M(new T.ExtrudeGeometry(s, { depth: .15, bevelSize: .06, bevelThickness: .06, bevelSegments: 3 }), '#ff5d73'); };
export const coin = (r = .22) => { const g = grp(cyl(r, r, .07, mat('#ffc53d', { metalness: .35, roughness: .38 }), 32)); const i = cyl(r * .72, r * .72, .085, mat('#ffda75', { metalness: .3, roughness: .4 }), 32); g.add(i); return g; };
export const tree = (h = 1.6, c = '#3f9b6d') => { const g = grp(at(cyl(.07, .09, h * .4, '#7b4b33', 12), 0, h * .2, 0)); for (const [r, y, x] of [[.42, .62, 0], [.32, .9, .16], [.3, .82, -.2]]) g.add(at(sph(r * h * .6, c), x * h * .8, y * h, 0)); return g; };
export const pine = (h = 2, c = '#1f6b57', snow = true) => { const g = grp(at(cyl(.08, .1, .4, '#6b4430', 12), 0, .2, 0)); for (let i = 0; i < 3; i++) { const r = h * (.34 - i * .08), y = .35 + h * (.22 + i * .24); g.add(at(M(new T.ConeGeometry(r, h * .42, 22), c), 0, y, 0)); if (snow) g.add(at(M(new T.ConeGeometry(r * .62, h * .24, 22), '#eef6ff'), 0, y + h * .1, 0)); } return g; };
export const lamp = (h = 2.2, c = '#ffd28a', on = 1.6) => { const m = glow(c, on); const g = grp(at(cyl(.035, .05, h, '#26314f', 12), 0, h / 2, 0), at(cyl(.13, .17, .06, '#26314f'), 0, .03, 0), at(sph(.15, m), 0, h + .1, 0)); g.bulb = m; g.children[2].castShadow = false; return g; };
export function windowPane(w, h, m, frame = '#fff') { const g = grp(box(w + .1, h + .1, .08, frame, .03)); const p = box(w, h, .05, m, .02); p.position.z = .035; p.castShadow = false; g.add(p, at(box(.035, h, .03, frame, .01), 0, 0, .065), at(box(w, .035, .03, frame, .01), 0, 0, .065), at(box(w + .22, .06, .16, frame, .02), 0, -h / 2 - .06, .05)); return g; }
export function gable(w, d, h, c) { const s = new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(0, h); s.lineTo(w / 2, 0); s.closePath(); return at(M(new T.ExtrudeGeometry(s, { depth: d, bevelSize: .06, bevelThickness: .06, bevelSegments: 2 }).translate(0, 0, -d / 2), c)); }
export function house(w, h, d, wall, roof, o = {}) { const g = grp(at(box(w, h, d, wall, .06), 0, h / 2, 0), at(gable(w + .35, d + .3, h * .5, roof), 0, h, 0)); g.win = []; const m = o.win || glow('#ffcf7a', 1.1); g.win.push(m); const n = Math.max(1, Math.round(w / 1.1)); for (let i = 0; i < n; i++) g.add(at(windowPane(.42, .52, m), (i - (n - 1) / 2) * (w / n), h * .66, d / 2 + .02)); g.add(at(box(.42, .78, .08, o.door || '#7a3b2e', .03), w * .2, .39, d / 2 + .02), at(box(.3, .6, .3, roof), w * .26, h * 1.42, -d * .15)); return g; }
export const envelope = (w = .7) => { const h = w * .66, g = grp(box(w, h, .05, '#fffaf0', .02)); g.add(at(panel(w * .97, h * .95, (x, W, H) => { x.fillStyle = '#fffaf0'; x.fillRect(0, 0, W, H); x.strokeStyle = '#d9b98a'; x.lineWidth = W * .025; x.lineJoin = 'round'; x.beginPath(); x.moveTo(0, 0); x.lineTo(W / 2, H * .56); x.lineTo(W, 0); x.stroke(); }), 0, 0, .028)); return g; };
export const cart = (i = 0, full = 1) => { const g = new T.Group(), w = mat('#cfd9ea', { metalness: .4, roughness: .4 }); g.add(at(box(.62, .05, .85, w), 0, .3, 0)); for (const [x, z, a, b] of [[-.31, 0, .04, .85], [.31, 0, .04, .85], [0, .42, .62, .04], [0, -.42, .62, .04]]) for (const y of [.42, .56, .7]) g.add(at(box(a, .035, b, w, .015), x, y, z)); for (const x of [-.31, .31]) for (const z of [-.42, 0, .42]) g.add(at(box(.035, .42, .035, w, .015), x, .5, z)); for (const x of [-.24, .24]) for (const z of [-.32, .32]) { const c = cyl(.09, .09, .06, '#2c3550', 16); c.rotation.z = 1.5708; g.add(at(c, x, .1, z)); c.rotation.z = 1.5708; } const h = cyl(.03, .03, .62, '#ff7a59', 10); h.rotation.z = 1.5708; h.position.set(0, .86, -.5); g.add(h); const R = rng(i + 7); if (full) for (let k = 0; k < 6; k++) { const s = .2 + R() * .12; g.add(at(gift(s, i + k), -.15 + (k % 2) * .3, .4 + s / 2 + (k > 3 ? .26 : 0), -.24 + (k >> 1) % 2 * .42, R())); } return g; };
export const gift = (s, i = 0) => { const c = ['#ff7a59', '#38b6a8', '#ffc94d', '#7d6be0', '#f284b6', '#4d9de0'][i % 6]; return grp(box(s, s, s, c, .03), box(s * 1.02, s * 1.02, s * .2, '#fff', .01), box(s * .2, s * 1.02, s * 1.02, '#fff', .01)); };
export const ground = c => { const m = new T.Mesh(new T.CircleGeometry(60, 48), mat(c, { roughness: .95 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; };
export function points(n, area, size, color, seed = 1) { const R = rng(seed), p = new Float32Array(n * 3), s = []; for (let i = 0; i < n; i++) s.push([R(), R(), R(), R()]); const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); const dot = tex(32, 32, x => { const q = x.createRadialGradient(16, 16, 2, 16, 16, 15); q.addColorStop(0, '#fff'); q.addColorStop(1, '#fff0'); x.fillStyle = q; x.fillRect(0, 0, 32, 32); }); const o = new T.Points(g, new T.PointsMaterial({ size, color, map: dot, transparent: true, depthWrite: false })); o.frustumCulled = false; o.fall = (t, v = .7) => { for (let i = 0; i < n; i++) { const [a, b, c, d] = s[i]; p[i * 3] = (a - .5) * area[0] + Math.sin(t * .8 + d * 9) * .25; p[i * 3 + 1] = area[1] * (1 - ((b + t * v * (.6 + d * .6) / area[1]) % 1)); p[i * 3 + 2] = (c - .5) * area[2]; } g.attributes.position.needsUpdate = true; }; return o; }
export const cloud = (s = 1, c = '#fff') => { const m = mat(c, { roughness: 1, emissive: c, emissiveIntensity: .12 }); const g = grp(at(sph(.9, m), 0, 0, 0), at(sph(.65, m), 1, -.15, .1), at(sph(.6, m), -1, -.18, 0), at(sph(.45, m), 1.6, -.32, 0), at(sph(.42, m), -1.55, -.34, .1)); g.children.forEach(o => { o.castShadow = o.receiveShadow = false; o.scale.y = .75; }); g.scale.setScalar(s); return g; };
export const hill = (r, c) => { const m = sph(r, mat(c, { roughness: 1 }), 40); m.scale.y = .28; m.castShadow = false; return m; };
