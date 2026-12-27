// "The shop nobody could enter": original fable. One street, dusk to night.
import { T, at, box, cyl, sph, tor, grp, mat, glow, sign, panel, peep, hop, move, arms, tree, lamp, house, windowPane, ground, pop, prog, drop, lerp, clamp, fit, rr, rng, gable, cloud, hill, points } from '../kit.js';
export default ({ scene, sun, hemi, renderer, C, E, w, D }) => {
  const add = (...o) => { scene.add(...o); return o[0]; };
  add(ground('#7fb08a')); // grass
  const road = at(box(60, .06, 3.2, '#5b6483', .02), 0, 0, 5.2); add(road); const pave = at(box(60, .1, 8.4, '#e8d9c5', .02), 0, .0, -.4); add(pave); for (let i = -14; i < 15; i++) add(at(box(.9, .02, .12, '#f3ead8', .01), i * 2, .035, 5.2));
  // neighbours and trees
  [[-7.6, 2.4, '#f2a07b', '#8c4a5e'], [-11.6, 3, '#8fc1d4', '#36597a'], [7.6, 2.7, '#f6cf7d', '#b3563f'], [11.6, 2.3, '#b9a5dc', '#58477f']].forEach(([x, h, a, b]) => add(at(house(3, h, 2.6, a, b), x, .05, -3.4)));
  [[-4.6, -3.6], [4.7, -3.8], [-9.6, -1.6], [9.7, -1.5], [-3, -7], [3.4, -7.4], [0, -8.6], [-7, -8], [7, -8]].forEach(([x, z], i) => add(at(tree(1.7 + i % 3 * .3, ['#4aa37a', '#6cb86a', '#3d8f7e'][i % 3]), x, 0, z)));
  const lamps = [-5.4, 5.4].map(x => add(at(lamp(2.5), x, .05, 2.8)));
  [[-16, -20, 13, '#6fa58c'], [6, -26, 17, '#7fae94'], [24, -18, 12, '#649b86'], [40, -14, 14, '#7fae94']].forEach(([x, z, r, c]) => add(at(hill(r, c), x, -.6, z)));
  const clouds = [[-6, 11, -14, 1.1], [5, 13.5, -16, 1.4], [38, 10, -12, 1.1], [44, 13, -14, 1.3]].map(([x, y, z, s]) => add(at(cloud(s, '#ffe9dc'), x, y, z))); const stars = points(90, [50, 20, 1], .22, '#fff', 3); stars.position.set(0, 7, -24); stars.fall(0, 0); add(stars); const moon = add(at(sph(1.1, glow('#fff3cf', 1.2)), -4.5, 13.5, -18)); moon.castShadow = false;
  // the shop, no door
  const shop = add(new T.Group()); const wall = '#ffb7a1', trim = '#fff6ea'; shop.add(at(box(4.2, 2.5, 3.4, wall, .08), 0, 1.25, 0), at(box(4.5, .22, 3.7, trim, .06), 0, 2.58, 0), at(box(4.3, .28, 3.5, '#c9695c', .05), 0, .14, 0));
  const win = glow('#ffd98a', .9); for (const x of [-1.25, 1.25]) { shop.add(at(windowPane(1.15, 1.05, win), x, 1.15, 1.72)); for (let i = 0; i < 3; i++) shop.add(at(sph(.1, ['#17bebb', '#e4572e', '#7b5ea7'][i]), x - .32 + i * .32, .78, 1.84)); shop.add(at(box(1.35, .2, .26, '#7a4a3a', .04), x, .42, 1.86)); for (let i = 0; i < 6; i++) shop.add(at(sph(.09, ['#ff6b8a', '#ffd84d', '#fff'][i % 3]), x - .55 + i * .22, .58, 1.88)); }
  const awn = new T.Group(); for (let i = 0; i < 12; i++) { const s = box(.36, .05, .85, i % 2 ? '#fff' : '#ef4f6b', .02); s.position.set(-1.98 + i * .36, 0, .38); awn.add(s); const c = cyl(.18, .18, .05, i % 2 ? '#fff' : '#ef4f6b', 18); c.rotation.x = 1.5708; c.position.set(-1.98 + i * .36, -.02, .8); awn.add(c); } awn.rotation.x = .42; awn.position.set(0, 2.2, 1.68); shop.add(awn);
  for (const x of [-1, 1]) shop.add(at(windowPane(.8, .9, win), 0, 1.3, 0).translateX(x * 2.12).rotateY(x * 1.5708));
  const s1 = at(sign('THE LITTLE SHOP', 2.7, .5, '#0f5e63', '#ffe9b8', { lit: .35 }), 0, 2.98, 1.6); shop.add(s1);
  const s2 = sign('THE LITTLE SHOP', 6.4, 1.5, '#d12f5b', '#fff3c4', { lit: .5 }); shop.add(s2); const legs = [-1.6, 1.6].map(x => { const l = at(cyl(.07, .07, 1, '#39406a'), x, 3.1, .9); shop.add(l); return l; });
  // back entrance
  const door = grp(at(box(.95, 1.75, .1, '#fff6ea', .04), 0, .87, 0), at(box(.75, 1.6, .12, '#2f7f86', .04), 0, .8, -.02), at(sph(.05, '#ffd05a'), -.26, .8, -.12)); shop.add(at(door, 0, .06, -1.72)); shop.add(at(sign('STAFF ONLY', 1.1, .26, '#39406a', '#fff'), 0, 2.05, -1.75, Math.PI)); shop.add(at(lamp(.01, '#ffe0a0', 1.4), .8, 1.9, -1.8));
  // new front door for the final beat
  const nd = grp(at(box(1.0, 1.85, .14, '#fff6ea', .04), 0, .92, 0), at(box(.8, 1.7, .16, '#17a398', .04), 0, .85, .02), at(sph(.06, '#ffd05a'), .28, .85, .14), at(sign('COME IN', .66, .24, '#fff6ea', '#17a398'), 0, 1.3, .12)); shop.add(at(nd, 0, .06, 1.72)); const mt = at(box(1.1, .04, .6, '#d12f5b', .02), 0, .08, 2.15); shop.add(mt);
  // string lights
  const bulbs = []; const cols = ['#ffd84d', '#ff6b8a', '#4de1ff', '#8dff9e']; for (let k = 0; k < 2; k++) for (let i = 0; i <= 16; i++) { const u = i / 16, m = glow(cols[i % 4], 0), b = sph(.085, m, 12); b.castShadow = false; b.position.set(lerp(-5.4, 5.4, u), lerp(2.65, 2.5, k) + (k ? .45 : 0) - Math.sin(u * Math.PI * 2 % Math.PI) * .45 + .15, lerp(2.8, k ? 1.9 : 2.8, Math.sin(u * Math.PI))); b.m = m; b.i = i + k * 17; bulbs.push(b); add(b); }
  // inflatable tube dancer
  const tube = add(at(new T.Group(), 3.7, .05, 2.5)); tube.add(at(cyl(.42, .5, .35, '#39406a'), 0, .17, 0)); const seg = []; let par = tube; for (let i = 0; i < 9; i++) { const j = new T.Group(); j.position.y = i ? .42 : .35; const c = cyl(.27 - i * .008, .28 - i * .008, .46, mat('#ffcf33', { roughness: .45 }), 24); c.position.y = .21; const kn = sph(.275 - i * .008, mat('#ffcf33', { roughness: .45 })); j.add(kn, c); par.add(j); par = j; seg.push(j); }
  const hd = new T.Group(); hd.position.y = .42; par.add(hd); hd.add(at(sph(.29, mat('#ffcf33', { roughness: .45 })), 0, .12, 0)); for (const e of [-1, 1]) hd.add(at(sph(.075, '#fff'), e * .11, .2, .23), at(sph(.04, '#1b1420'), e * .11, .2, .295)); const mo = tor(.12, .025, '#d12f5b', Math.PI); mo.rotation.z = Math.PI; mo.position.set(0, .06, .27); hd.add(mo); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28, h = cyl(.02, .045, .4, '#ff5d73', 8); h.position.set(Math.cos(a) * .12, .48, Math.sin(a) * .12); h.rotation.set(Math.sin(a) * .6, 0, -Math.cos(a) * .6); hd.add(h); }
  const tarm = [-1, 1].map(e => { const a = []; let p = seg[5]; for (let i = 0; i < 4; i++) { const j = new T.Group(); j.position.set(i ? 0 : e * .2, i ? .34 : .2, 0); const c = cyl(.1, .11, .36, mat('#ffcf33', { roughness: .45 }), 14); c.position.y = .17; j.add(sph(.108, mat('#ffcf33', { roughness: .45 }), 14), c); p.add(j); p = j; a.push(j); } return a; });
  // crowd
  const N = 26, crowd = Array.from({ length: N }, (_, i) => add(peep(i, { bun: i % 5 === 2, s: .92 + i % 4 * .06 }))); const Q = rng(5), cr = crowd.map((_, i) => ({ r: 2.9 + Q() * 1.5, a: i / N * 6.283 * 3.1 + Q(), v: .38 + Q() * .3, ph: Q() * 6 }));
  // owner
  const own = add(peep(0, { color: '#17a398', skin: '#e6b088', hair: '#4a2c20', s: 1.15 })); own.b.add(at(box(.3, .32, .06, '#fff6ea', .03), 0, .26, .2)); const hat = grp(cyl(.33, .33, .03, '#39406a'), at(cyl(.19, .2, .22, '#39406a'), 0, .12, 0), at(cyl(.205, .205, .05, '#ef4f6b'), 0, .05, 0)); hat.position.y = .15; const mous = grp(at(sph(.06, '#2b1d18', 12), -.05, -.075, .2), at(sph(.06, '#2b1d18', 12), .05, -.075, .2)); mous.children.forEach(m => m.scale.set(1.3, .55, .6)); own.head.add(hat, mous);
  const qm = panel(.9, .9, (x, W, H) => fit(x, '?', W / 2, H / 2, W, H * .95, '#d12f5b'), { alpha: 1, lit: 1 }); add(qm);
  // giant phone, off to one side
  const PX = 40, ph = add(at(new T.Group(), PX, 0, 0)); ph.add(at(box(3.1, 5.9, .35, '#1d2442', .32), 0, 3.05, 0)); let mode = ''; const ui = panel(2.8, 5.55, () => { }, { px: 200, lit: .3 }); ui.position.set(0, 3.05, .185); ph.add(ui);
  const drawUI = (k, n) => ui.redraw((x, W, H) => { x.fillStyle = '#fff6ea'; x.fillRect(0, 0, W, H); rr(x, 0, 0, W, 120, 0, '#d12f5b'); fit(x, 'THE LITTLE SHOP', W / 2, 66, W * .8, 46, '#fff3c4'); const g = x.createLinearGradient(0, 140, 0, 460); g.addColorStop(0, '#ffb7a1'); g.addColorStop(1, '#ffd98a'); rr(x, 24, 140, W - 48, 320, 24, g); fit(x, 'Welcome!', W / 2, 270, W * .7, 84, '#7a3040'); fit(x, 'We are so happy you are here', W / 2, 350, W * .8, 34, '#7a3040', 600); for (let i = 0; i < 4; i++) rr(x, 40, 500 + i * 42, [440, 480, 400, 300][i], 20, 10, '#e4d3c3'); [['CALL', '#17a398'], ['BOOK', '#2e6fdb'], ['BUY', '#d12f5b']].forEach(([s, c], i) => { const y = 700 + i * 132; x.setLineDash([16, 12]); x.lineWidth = 6; x.strokeStyle = '#a08a7c'; if (k > i) { rr(x, 40, y, W - 80, 108, 26, c); fit(x, s, W / 2, y + 58, W * .6, 58, '#fff'); } else { x.beginPath(); x.roundRect(40, y, W - 80, 108, 26); x.stroke(); fit(x, s + ' ?', W / 2, y + 58, W * .6, 54, '#8a7466'); } x.setLineDash([]); }); });
  const srch = add(peep(4, { s: 1.35 })); add(at(tree(2.4), PX - 3.4, 0, -2), at(tree(2, '#6cb86a'), PX + 3.3, 0, -1.6), at(box(9, .1, 7, '#e8d9c5'), PX, 0, 1.6));
  const T1 = C.sign, T2 = C.lights, T3 = C.balloon, T4 = C.outside, T5 = C.around, T6 = C.door, T7 = C.back, T8 = C.site, T9 = C.wall, big = w('sign', 'bigger'), on = w('lights', 'lights'), tub = w('balloon', 'giant'), five = w('site', 'five'), dn = E.wall + .25;
  const skyA = new T.Color('#ffc9a3'), skyB = new T.Color('#5b5f9e'), skyC = new T.Color('#1a2352'), sky = new T.Color(); scene.background = sky; scene.fog = new T.Fog('#fff', 24, 62);
  return {
    sunDir: [10, 10, 5.5], bloom: .22, accent: '#ffd84d', vignette: '#1a0f3a88',
    shakes: [[big + .45, .12], [T6 + .05, .06], [dn + .1, .05]],
    sfx: [[.0, 'chatter', .25], [big, 'whooshdown', .6], [big + .42, 'thud', 1], [on, 'switch', .9], [on + .1, 'sparkle', .5], [tub - .1, 'inflate', .7], [T4 + .1, 'crickets', .35], [w('outside', 'walked'), 'step', .5], [T5, 'steps', .5], [T6 - .08, 'hit', .9], [T7, 'whoosh', .5], [T8, 'whoosh', .5], [w('site', 'call'), 'tick', .7], [w('site', 'book'), 'tick', .7], [w('site', 'buy'), 'tick', .7], [five, 'ticks', .5], [T9, 'whoosh', .4], [dn, 'pop', .9], [dn + .12, 'bell', .9], [dn + .3, 'cheer', .4]],
    shots: [
      { at: 0, p: [0, 3.4, 13], l: [0, 1.75, 0], orbit: [-.55, .3, 13], fov: 31, lin: 1 },
      { at: T1, p: [-1.5, 1.2, 14.5], l: [0, 2.3, 0], p2: [-1.1, 1.4, 13.5], l2: [0, 2.5, 0], fov: 34 },
      { at: T2, p: [4.8, 5.4, 14.5], l: [0, 1.9, 0], p2: [2.8, 4.4, 14], l2: [0, 1.9, 0], fov: 31 },
      { at: T3 + .15, p: [1.2, 1.3, 9.6], l: [2.9, 2.0, 2], p2: [2.2, 1.2, 9.8], l2: [3.1, 2.5, 2], fov: 36 },
      { at: T4, p: [-6, 2.8, 10.6], l: [-2.0, 1.2, .4], p2: [-3.2, 2.2, 11.2], l2: [-.7, 1.2, 1.2], fov: 28 },
      { at: T5, p: [0, 14.5, 10.5], l: [0, .6, .2], p2: [0, 13.6, 10.8], l2: [0, .6, .4], fov: 32 },
      { at: T6 - .12, p: [.2, 1.5, 9.5], l: [.1, 1.2, 1.7], p2: [0, 1.5, 9.0], l2: [.15, 1.3, 1.7], snap: 1, dur: .5, fov: 31 },
      { at: T7, p: [-3.2, 2.4, -10.2], l: [.6, 1.15, -1.6], p2: [-1.8, 2, -9.6], l2: [.62, 1.1, -1.6], fov: 28 },
      { at: T8, p: [PX - 4, 3.4, 13], l: [PX, 2.7, 0], p2: [PX + 1.6, 3.2, 12.6], l2: [PX, 2.7, 0], fov: 34, lin: 1 },
      { at: T9, p: [3, 2.2, 11.4], l: [0, 1.7, 0], p2: [0, 2.7, 14], l2: [0, 1.9, 0], fov: 31 }],
    update(t) {
      const n = t < T2 ? .1 + t * .02 : t < T4 ? lerp(.35, .6, prog(t, on, .5)) : t < T8 ? 1 : t < T9 ? .3 : 1; // 0 day - 1 night
      sky.lerpColors(skyA, skyB, clamp(n * 2)); if (n > .5) sky.lerpColors(skyB, skyC, n * 2 - 1); scene.fog.color.copy(sky); sun.color.set(n > .8 ? '#a9bcff' : '#ffd2a0'); sun.intensity = lerp(3.4, 1.9, n); hemi.color.set(n > .8 ? '#6a80d8' : '#cfd4ff'); hemi.groundColor.set('#8a5a70'); hemi.intensity = lerp(.7, 1.15, n); scene.environmentIntensity = lerp(.5, .22, n); renderer.toneMappingExposure = .86; win.emissiveIntensity = lerp(.35, 1.5, n); lamps.forEach(l => l.bulb.emissiveIntensity = lerp(.2, 2.4, n));
      stars.material.opacity = clamp(n * 2 - 1); moon.visible = n > .9; clouds.forEach((c, i) => { c.visible = n < .9; c.position.x += 0; });
      const gone = t >= T4 && t < T9 + 99 && !(t > dn), many = t < T1 ? 11 : t < T2 ? 16 : N;
      crowd.forEach((p, i) => { const c = cr[i]; p.visible = i < many && !(t >= T4 && t < dn); if (t >= dn) { const k = clamp((t - dn - .15 - i * .045) / 1.3), a = i / N * Math.PI * 1.15 - .25; const x0 = Math.cos(a) * (4.5 + i % 4), z0 = 3.2 + Math.sin(a) * 2.6; p.visible = k < 1 && i < 20; p.position.set(lerp(x0, 0, ease2(k)), 0.05, lerp(z0, 2, ease2(k))); p.rotation.y = Math.atan2(-x0, 2 - z0); hop(p, t + c.ph, 9, .2); arms(p, .9); return; }
        const a = c.a + t * c.v, r = c.r; p.position.set(Math.cos(a) * r * 1.12, .05, Math.sin(a) * r * .95 + .3); p.rotation.y = -a + Math.sin(t + c.ph) * .3; hop(p, t + c.ph, 6 + c.v * 3); arms(p, t > on && t < T4 ? .5 + .5 * Math.sin(t * 5 + i) : 0); p.scale.setScalar((.92 + i % 4 * .06) * (i < 11 ? 1 : i < 16 ? pop(t, T1 + .5 + (i - 11) * .12) : pop(t, on + .1 + (i - 16) * .09))); });
      const show = t >= big; s2.visible = show; s1.visible = !show; legs.forEach(l => l.visible = show); s2.position.set(0, 4.1 + drop(t, big, 6), 1.0); s2.rotation.z = t > big + .45 ? Math.sin((t - big) * 14) * .05 * Math.exp(-(t - big - .45) * 4) : 0;
      bulbs.forEach(b => { b.visible = t >= T2 && t < T4 + 99; b.m.emissiveIntensity = t < on ? 0 : (Math.sin(t * 7 + b.i * 1.7) > -.3 ? 2.4 : .5) * prog(t, on + b.i * .012, .1); });
      tube.visible = t >= T3 && t < T4; const inf = pop(t, tub - .25, .7); seg.forEach((s, i) => { s.scale.setScalar(i ? 1 : Math.max(.02, inf)); s.rotation.z = Math.sin(t * 6.5 - i * .55) * .13 + (1 - inf) * .7; s.rotation.x = Math.cos(t * 5 - i * .5) * .1; }); tarm.forEach((a, k) => a.forEach((s, i) => s.rotation.z = (k ? -1 : 1) * (i ? .15 : 1.2) + Math.sin(t * 8.5 - i * .8 + k * 2) * .55));
      // owner path
      const out = w('outside', 'walked'), cust = w('outside', 'pretended'); own.visible = t >= T4 && t < T8 || t >= T9; hat.visible = mous.visible = t >= cust; hat.position.y = .15 + drop(t, cust, 1.2, .3); mous.scale.setScalar(Math.max(.01, pop(t, cust + .2, .3)));
      if (t < T5) { own.position.y = .05; move(own, [[T4, -3.1, -1.4], [out - .15, -3.1, .5], [out + .5, -2.6, 2.6], [cust - .1, -.4, 3.1]], t, { face: t > cust - .1 ? -.5 : undefined }); }
      else if (t < T6 - .12) { const k = (t - T5) / (T6 - T5), a = Math.PI / 2 - k * 6.283 * 2.0; own.position.set(Math.cos(a) * 3.35, .05, Math.sin(a) * 3.1); own.rotation.y = Math.atan2(Math.sin(a), -Math.cos(a)); hop(own, t, 10, .16); }
      else if (t < T7) { at(own, .95, .05, 2.9, Math.PI + .5); hop(own, t, 2, .01); own.b.position.y += Math.max(0, Math.sin((t - T6) * 9)) * .14 * (t < T6 + .35); }
      else if (t < T8) { own.position.y = .05; at(own, 1.0, .05, -3.0, Math.PI - .5); hop(own, t, 2.4, .015); own.head.rotation.x = .25 * prog(t, T7 + .9, .3); }
      else { own.head.rotation.x = 0; at(own, 1.7, .05, 3.3, t > dn ? -.2 : Math.PI + .5); hop(own, t, t > dn ? 9 : 2, t > dn ? .2 : .01); arms(own, prog(t, dn, .2)); }
      qm.visible = t > T6 + .15 && t < T7; qm.position.set(.95, 2.05 + Math.sin(t * 6) * .04, 3.0); qm.scale.setScalar(Math.max(.01, pop(t, T6 + .15, .3)));
      nd.visible = mt.visible = t >= dn; nd.scale.setScalar(Math.max(.01, pop(t, dn, .4)));
      if (t >= T8 && t < T9) { const m = t < five ? 'a' : 'a'; if (m !== mode) { drawUI(0); mode = m; } srch.position.y = .05; move(srch, [[T8, PX - 1.9, 3.2], [T8 + 1.6, PX + 1.5, 3.2], [T8 + 3, PX - 1.3, 3.3], [T8 + 4.4, PX + 1.4, 3.2], [T9, PX - .2, 3.2]], t); }
    },
    overlay(t, { title }) { title(['HUNDREDS OF VISITORS', '0 CUSTOMERS'], t, 0, T1 - .05, { hot: 1, size: 84, instant: 1 }); title(['STILL 0'], t, w('lights', 'still'), T3 + .1, { hot: 0, size: 104 }); title(['NO DOOR.'], t, T6, T7 - .05, { hot: 0, size: 130 }); if (t > five && t < T9) title([String(Math.max(1, 5 - Math.floor((t - five) / .32)))], t, five, T9, { size: 170, hot: 0 }); }
  };
};
const ease2 = k => k * k * (3 - 2 * k);
