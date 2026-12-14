// 시험대 개략도: 모터·벨트, 축 하나, 베어링 하우징 넷, 하중 블록. 색은 센서 점과 경보 고리에만 싣는다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { T } from '../text.js';
import { C } from '../tokens.js';

const HOUSING_X = [-3, -1, 1, 3];
const HOUSING = { w: 1.1, y0: -0.8, y1: 1.3, d: 1.5 };
const SHAFT_Y = 0.6;
const RING_Y = 1.0; // 축 윗면(0.76)과 하우징 윗면(1.3) 사이
const RING_R = 1.05;
const RING_OUT = RING_R + 0.11;
const LABEL_Y = HOUSING.y1 + 1.4;
const SHOT = { el: (24 * Math.PI) / 180, az: (18 * Math.PI) / 180 };
const WIDE = { target: new THREE.Vector3(-1.2, 0.3, 0), dist: 15 };
// 종료 정리 카드가 3D 영역 왼쪽을 덮으므로 비출 베어링을 오른쪽 남은 자리로 민다. 거리에 비례(단위/거리).
const NEAR_SHIFT = 0.2;
const NEAR_DIST = 13.5;
const NEAR_FIT = 4.2; // 카드와 범례 사이 창에 고리 바깥까지 들어가는 거리 / (반폭 + 1.1)
// 바라보는 점을 낮춰 하우징을 범례 위로 올린다.
const NEAR_Y = 0.1;
const TWEEN_MS = 900;

const flat = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const basic = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

function hatchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = C.panel;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = C.hatch;
  g.lineWidth = 6;
  for (let k = -64; k <= 128; k += 21) { g.beginPath(); g.moveTo(k, 64); g.lineTo(k + 64, 0); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ringMesh(dashed) {
  const grp = new THREE.Group();
  const parts = dashed ? 12 : 1;
  const arc = dashed ? Math.PI / 12 : Math.PI * 2;
  for (let k = 0; k < parts; k++) {
    const body = new THREE.Mesh(new THREE.TorusGeometry(RING_R, 0.08, 8, dashed ? 8 : 64, arc), basic(C.alarm));
    // 굵은 토러스의 뒷면만 그려 몸통 둘레 사방에 짙은 테두리를 낸다.
    const edge = new THREE.Mesh(new THREE.TorusGeometry(RING_R, RING_OUT - RING_R, 8, dashed ? 8 : 64, arc),
      new THREE.MeshBasicMaterial({ color: C.edge, side: THREE.BackSide, toneMapped: false }));
    for (const m of [body, edge]) { m.rotation.z = (k * Math.PI * 2) / 12; grp.add(m); }
  }
  // 눕혀서 하우징 허리를 감싼다. 세우면 대부분 하우징 속에 묻혀 세로 선으로만 보인다.
  grp.rotation.x = Math.PI / 2;
  return grp;
}

export function mountWorld({ canvas, labelLayer, reduced, cover }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(C.panel, 1);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.6);
  sun.position.set(2, 8, 6);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(28, 1160 / 512, 0.1, 200);

  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); scene.add(m); return m; };
  add(new THREE.BoxGeometry(14.2, 0.1, 3.2), flat(C.base), -1.1, -0.85, 0);
  const shaft = add(new THREE.CylinderGeometry(0.16, 0.16, 10.8, 24), flat(C.part), -0.8, SHAFT_Y, 0);
  shaft.rotation.z = Math.PI / 2;
  add(new THREE.BoxGeometry(1.2, 1.2, 1.2), flat(C.part), -7.0, -0.2, 0);
  const stub = add(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 12), flat(C.part), -6.15, -0.2, 0);
  stub.rotation.z = Math.PI / 2;
  for (const y of [-0.2, SHAFT_Y]) {
    const pulley = add(new THREE.TorusGeometry(0.3, 0.05, 8, 32), flat(C.edge), -6.0, y, 0);
    pulley.rotation.y = Math.PI / 2;
  }
  for (const z of [-0.3, 0.3]) add(new THREE.BoxGeometry(0.06, SHAFT_Y + 0.2, 0.04), flat(C.edge), -6.0, (SHAFT_Y - 0.2) / 2, z);
  const housings = HOUSING_X.map((x) => add(new RoundedBoxGeometry(HOUSING.w, HOUSING.y1 - HOUSING.y0, HOUSING.d, 3, 0.12),
    flat(C.part), x, (HOUSING.y0 + HOUSING.y1) / 2, 0));
  add(new THREE.BoxGeometry(0.9, 0.5, 1.1), flat(C.part), 0, 2.25, 0);
  for (const x of [-1, 1]) {
    const arrow = add(new THREE.ConeGeometry(0.14, 0.3, 12), flat(C.edge), x * 0.7, 1.75, 0);
    arrow.rotation.x = Math.PI;
    arrow.rotation.z = x * 0.6;
  }

  const hatch = hatchTexture();
  const ringSolid = HOUSING_X.map((x) => { const r = ringMesh(false); r.position.set(x, RING_Y, 0); scene.add(r); return r; });
  const ringDashed = HOUSING_X.map((x) => { const r = ringMesh(true); r.position.set(x, RING_Y, 0); scene.add(r); return r; });
  let dots = [];

  const labels = [];
  const mkLabel = (text, cls, pos) => {
    const el = document.createElement('div');
    el.className = `wlabel ${cls}`;
    el.textContent = text;
    labelLayer.append(el);
    labels.push({ el, pos });
    return el;
  };
  const names = HOUSING_X.map((x, k) => {
    const el = mkLabel(`B${k + 1}`, 'wname', new THREE.Vector3(x, LABEL_Y, 0));
    const sub = document.createElement('span');
    sub.className = 'wfailed';
    el.append(sub);
    return el;
  });
  const tags = [mkLabel(T.load, 'wtag', new THREE.Vector3(0, 2.95, 0)), mkLabel(T.motor, 'wtag', new THREE.Vector3(-7.0, 1.0, 0))];
  let ended = false;

  function setSensors(set) {
    for (const d of dots) scene.remove(d.grp);
    dots = [];
    for (const b of set.bearings) {
      const x = HOUSING_X[b.order - 1];
      b.ch.forEach((c, k) => {
        const z = b.ch.length === 2 ? (k === 0 ? 0.35 : -0.35) : 0; // 앞(+z)이 홀수 채널
        const grp = new THREE.Group();
        const face = basic(C.band[0]);
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 32), face);
        const top = HOUSING.y1 + 0.05;
        disc.position.y = top;
        const ring = (r0, r1, color) => {
          const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), basic(color));
          m.rotation.x = -Math.PI / 2;
          m.position.y = top + 0.051;
          return m;
        };
        grp.add(disc, ring(0.27, 0.3, C.panel), ring(0.3, 0.36, C.edge));
        grp.position.set(x, 0, z);
        scene.add(grp);
        dots.push({ ch: c, grp, face });
      });
    }
  }

  // 카메라: 전경 / 종료 근접. 근접은 고장 베어링과 종료 때 고리가 켜진 베어링을 다 담는다.
  const cam = { target: WIDE.target.clone(), dist: WIDE.dist, anim: null };
  const placeCam = () => {
    const { el, az } = SHOT;
    camera.position.set(
      cam.target.x + cam.dist * Math.cos(el) * Math.sin(az),
      cam.target.y + cam.dist * Math.sin(el),
      cam.target.z + cam.dist * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(cam.target);
  };
  function shot(kind, set, instant, rings) {
    let target = WIDE.target.clone();
    let dist = WIDE.dist;
    if (kind === 'near') {
      const xs = set.bearings.filter((b) => b.failed || rings[b.order - 1]).map((b) => HOUSING_X[b.order - 1]);
      const half = (Math.max(...xs) - Math.min(...xs)) / 2;
      dist = Math.max(NEAR_DIST, NEAR_FIT * (half + 1.1));
      target = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2 - NEAR_SHIFT * dist, NEAR_Y, 0);
    }
    if (instant || reduced()) { cam.anim = null; cam.target.copy(target); cam.dist = dist; render(); return; }
    cam.anim = { t0: performance.now(), from: { target: cam.target.clone(), dist: cam.dist }, to: { target, dist } };
    requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!cam.anim) return;
    const a = cam.anim;
    const u = Math.min(1, (now - a.t0) / TWEEN_MS);
    const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
    cam.target.lerpVectors(a.from.target, a.to.target, e);
    cam.dist = a.from.dist + (a.to.dist - a.from.dist) * e;
    render();
    if (u < 1) requestAnimationFrame(tick); else cam.anim = null;
  }

  // view: { chans: {c: {noRecord, q}}, rings: [null|'solid'|'dashed'] x4, ended, failed: [bool] x4 }
  function update(view) {
    for (const d of dots) {
      const v = view.chans[d.ch];
      if (v.noRecord) { d.face.map = hatch; d.face.color.set(0xffffff); } else { d.face.map = null; d.face.color.set(C.band[view.band(v.q)]); }
      d.face.needsUpdate = true;
    }
    view.rings.forEach((r, k) => { ringSolid[k].visible = r === 'solid'; ringDashed[k].visible = r === 'dashed'; });
    ended = view.ended;
    names.forEach((el, k) => { el.lastChild.textContent = view.ended && view.failed[k] ? T.failedEnd : ''; });
    render();
  }

  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  function render() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeCam();
    renderer.render(scene, camera);
    // 겹침 글자는 보드 px 로 놓는다(rem 이라 축척을 따라간다).
    for (const l of labels) {
      v.copy(l.pos).project(camera);
      l.el.style.left = `${((v.x + 1) / 2) * 1160 / 16}rem`;
      l.el.style.top = `${((1 - v.y) / 2) * 512 / 16}rem`;
    }
    const r = canvas.getBoundingClientRect();
    // 이름표는 3D 영역을 벗어나거나 정리 카드(+16px)에 걸릴 때만 숨긴다. 꼬리표는 근접 샷에서 늘 숨긴다.
    const pad = (16 * r.width) / 1160;
    const c = cover && !cover.hidden ? cover.getBoundingClientRect() : null;
    for (const el of names) {
      const b = el.getBoundingClientRect();
      const out = b.left < r.left || b.top < r.top || b.right > r.right || b.bottom > r.bottom;
      const onCard = c && b.left < c.right + pad && c.left - pad < b.right && b.top < c.bottom + pad && c.top - pad < b.bottom;
      el.style.visibility = out || onCard ? 'hidden' : '';
    }
    for (const el of tags) el.style.visibility = ended ? 'hidden' : '';
    const bbox = (pts) => {
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const [cx, cy, cz] of pts) {
        v.set(cx, cy, cz).project(camera);
        const px = r.left + ((v.x + 1) / 2) * r.width;
        const py = r.top + ((1 - v.y) / 2) * r.height;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      return [x0, y0, x1 - x0, y1 - y0].map((n) => n.toFixed(1)).join(',');
    };
    housings.forEach((m, k) => {
      box.setFromObject(m);
      const pts = [];
      for (const cx of [box.min.x, box.max.x]) for (const cy of [box.min.y, box.max.y]) for (const cz of [box.min.z, box.max.z]) pts.push([cx, cy, cz]);
      names[k].dataset.bbox = bbox(pts);
      // 고리 바깥 테두리를 화면에 투영한 상자(검사용)
      const ring = [];
      for (let a = 0; a < 48; a++) for (const dy of [-1, 1]) ring.push([HOUSING_X[k] + RING_OUT * Math.cos(a * Math.PI / 24), RING_Y + dy * (RING_OUT - RING_R), RING_OUT * Math.sin(a * Math.PI / 24)]);
      names[k].dataset.ring = ringSolid[k].visible ? 'solid' : ringDashed[k].visible ? 'dashed' : '';
      names[k].dataset.ringbox = bbox(ring);
    });
  }

  window.addEventListener('resize', render);
  return { setSensors, update, shot, render, busy: () => cam.anim !== null };
}
