// 시험 장치 디오라마: 판 위에 모터, 축, 베어링 넷. 직교 카메라 하나를 목표점과 줌으로만 움직인다.
// 상태는 베어링 밑 바닥 빛으로만 보인다(위험: 번지는 빛 + 실선, 주의: 옅은 빛 + 끊긴 선).
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { BEARING_X, DIR, UNIT, targetFor } from '../camera.js';
import { BOARD, C, MINI } from '../tokens.js';

const PLATE = { x0: -5.6, x1: 12, z0: -2.3, z1: 2.3, t: 0.32 };
const SHAFT_Y = 1.0;
const GLOW = { ex: 1.25, ez: 1.45, bloom: 0.3 };
const EDGE = '#9DA4AA';

const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({
  color, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...extra,
});

// 2D 캔버스로 그린 텍스처(빛·그림자). 흐림은 ctx.filter.
// 한계: ctx.filter 를 못 쓰는 브라우저(옛 Safari)는 흐림 없이 그린다. 그런 화면이 문제되면 그림 파일로 바꾼다.
function canvasTex(size, draw) {
  const cv = document.createElement('canvas');
  cv.width = size[0];
  cv.height = size[1];
  draw(cv.getContext('2d'), size[0], size[1]);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 바닥에 눕힌 평면. (x0..x1, z0..z1) 을 높이 y 에 깐다.
function floorPlane(x0, x1, z0, z1, y, material) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  return m;
}

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

// 도면의 radialGradient(가운데, 반지름 55%)를 면 크기에 맞춰 칠한다. pad 는 흐림이 번질 여백 비율.
function glowTex(stops, pad = 0, blurPx = 0) {
  return canvasTex([256, 256], (ctx, w, h) => {
    const iw = w / (1 + 2 * pad);
    const ox = (w - iw) / 2;
    if (blurPx) ctx.filter = `blur(${blurPx}px)`;
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, 0.55 * iw);
    for (const [o, c, a] of stops) g.addColorStop(o, rgba(c, a));
    ctx.fillStyle = g;
    ctx.fillRect(ox, ox, iw, iw);
  });
}
const RISK_STOPS = [[0, C.riskGlow, 0.95], [0.55, C.riskGlow, 0.55], [1, C.riskGlow, 0.12]];
const WARN_STOPS = [[0, C.warnGlow, 0.55], [0.6, C.warnGlow, 0.25], [1, C.warnGlow, 0.05]];

function softShape(ellipse, pad, blurPx, alpha, size = [256, 256]) {
  return canvasTex(size, (ctx, w, h) => {
    const iw = w / (1 + 2 * pad);
    const ih = h / (1 + 2 * pad);
    ctx.filter = `blur(${blurPx}px)`;
    ctx.fillStyle = rgba(C.ink, alpha);
    ctx.beginPath();
    if (ellipse) ctx.ellipse(w / 2, h / 2, iw / 2, ih / 2, 0, 0, Math.PI * 2);
    else ctx.rect((w - iw) / 2, (h - ih) / 2, iw, ih);
    ctx.fill();
  });
}

// 위험 반사: 아래 .45 → 높이 70% 에서 0
const tintTex = canvasTex([4, 128], (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, rgba(C.riskGlow, 0.45));
  g.addColorStop(0.7, rgba(C.riskGlow, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
});

export function mountWorld(canvas, { onLost } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onLost?.(); });

  const scene = new THREE.Scene();
  const detail = new THREE.Group(); // 작은 그림에서는 끈다(격자·통로선·기둥·볼트·모터 줄)
  scene.add(detail);
  const lines = []; // { mat, px, mini, dash: [big, mini] }
  const fat = (pts, color, px, mini, dash, parent) => {
    const geo = new LineGeometry();
    geo.setPositions(pts.flat());
    const mat = new LineMaterial({ color, linewidth: px, dashed: !!dash, transparent: false });
    const ln = new Line2(geo, mat);
    if (dash) ln.computeLineDistances();
    ln.renderOrder = 3;
    lines.push({ mat, px, mini, dash });
    parent.add(ln);
    return ln;
  };
  const edges = (geo, mesh) => {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: EDGE }));
    mesh.add(e);
  };

  // 상자: 도면 좌표(x 축, y 앞, z 위)의 범위를 받는다. 면 색 순서는 three 상자의 +X −X +Y −Y +Z −Z.
  function box(x0, x1, y0, y1, z0, z1, ct = '#FBFBFB', cf = '#E2E5E8', cr = '#CBD0D4', parent = scene) {
    const geo = new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0);
    const mats = [cr, cr, ct, ct, cf, cf].map((c) => basic(c));
    const m = new THREE.Mesh(geo, mats);
    m.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
    edges(geo, m);
    parent.add(m);
    return m;
  }
  // 위험 반사판: 상자 앞(+Z)·오른쪽(+X) 면에 붙인다
  function tint(b, parent) {
    const p = b.geometry.parameters;
    const mat = new THREE.MeshBasicMaterial({ map: tintTex, transparent: true, depthWrite: false });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(p.width, p.height), mat);
    front.position.set(b.position.x, b.position.y, b.position.z + p.depth / 2 + 0.002);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(p.depth, p.height), mat);
    right.rotation.y = Math.PI / 2;
    right.position.set(b.position.x + p.width / 2 + 0.002, b.position.y, b.position.z);
    for (const m of [front, right]) { m.renderOrder = 2; parent.add(m); }
  }
  // 축 방향(X)에 수직인 원판
  function ring(x, r, fill, stroke) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ color: fill }));
    disc.rotation.y = Math.PI / 2;
    disc.position.set(x, SHAFT_Y, 0);
    scene.add(disc);
    const pts = [];
    for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; pts.push(new THREE.Vector3(x + 0.001, SHAFT_Y + r * Math.sin(a), r * Math.cos(a))); }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: stroke })));
  }
  function shaft(xa, xb) {
    const len = xb - xa;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 24), new THREE.MeshBasicMaterial({ color: '#8E959B' }));
    body.rotation.z = Math.PI / 2;
    body.position.set((xa + xb) / 2, SHAFT_Y, 0);
    scene.add(body);
    // 윗면 하이라이트(도면: 폭 0.3, 위로 0.18 만큼)
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, len, 8), new THREE.MeshBasicMaterial({ color: '#D9DDE0' }));
    hl.rotation.z = Math.PI / 2;
    hl.position.set((xa + xb) / 2, SHAFT_Y + 0.043, 0).addScaledVector(new THREE.Vector3(...DIR), 0.1);
    scene.add(hl);
  }
  const lay = (x0, x1, z0, z1, y, tex, order, parent = scene) => {
    const m = floorPlane(x0, x1, z0, z1, y, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.renderOrder = order;
    parent.add(m);
    return m;
  };

  // 판과 그림자
  const P = PLATE;
  {
    const [x0, x1, z0, z1, pad] = [P.x0 + 0.3, P.x1 + 0.5, P.z0 + 0.5, P.z1 + 0.7, 0.06];
    const px = (x1 - x0) * pad;
    const pz = (z1 - z0) * pad;
    lay(x0 - px, x1 + px, z0 - pz, z1 + pz, -P.t - 0.01, softShape(false, pad, 12, 0.22, [1024, 288]), 0);
  }
  const plate = box(P.x0, P.x1, P.z0, P.z1, -P.t, 0, '#F5F6F7', '#C3C8CC', '#AEB4B9');
  plate.children[0].material.color.set('#CDD2D6');
  // 격자와 통로선
  const grid = [];
  for (let x = Math.ceil(P.x0); x < P.x1; x++) grid.push(x, 0.001, P.z0, x, 0.001, P.z1);
  for (let z = Math.ceil(P.z0); z < P.z1; z++) grid.push(P.x0, 0.001, z, P.x1, 0.001, z);
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
  detail.add(new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: '#E4E7EA' })));
  fat([[P.x0 + 0.3, 0.002, 1.85], [P.x1 - 0.3, 0.002, 1.85]], '#D5D9DD', 2, 0, [[14, 10], [14, 10]], detail);

  // 바닥 빛(상태마다 켜고 끈다)
  const bloomTex = glowTex(RISK_STOPS, 0.25, 12);
  const riskTex = glowTex(RISK_STOPS);
  const warnTex = glowTex(WARN_STOPS);
  const glows = BEARING_X.map((xc) => {
    const g = { risk: new THREE.Group(), warn: new THREE.Group() };
    const E = GLOW;
    const bx = E.ex + E.bloom;
    const bz = E.ez + E.bloom;
    const bloom = lay(xc - bx * 1.5, xc + bx * 1.5, -bz * 1.5, bz * 1.5, 0.003, bloomTex, 1, g.risk);
    bloom.material.opacity = 0.75;
    lay(xc - E.ex, xc + E.ex, -E.ez, E.ez, 0.004, riskTex, 1, g.risk);
    const warn = lay(xc - E.ex, xc + E.ex, -E.ez, E.ez, 0.004, warnTex, 1, g.warn);
    warn.material.opacity = 0.6;
    const loop = [[xc - E.ex, 0.005, -E.ez], [xc + E.ex, 0.005, -E.ez], [xc + E.ex, 0.005, E.ez], [xc - E.ex, 0.005, E.ez], [xc - E.ex, 0.005, -E.ez]];
    fat(loop, C.riskEdge, 3, 1.6, null, g.risk);
    fat(loop, C.warnEdge, 2.6, 1.4, [[10, 7], [4, 3]], g.warn);
    for (const k of ['risk', 'warn']) { g[k].visible = false; scene.add(g[k]); }
    return g;
  });

  // 접지 그림자(모터, 베어링)
  const aoTex = softShape(true, 0.3, 10, 0.16);
  const ao = (xc, rx, rz) => lay(xc - rx * 1.6, xc + rx * 1.6, -rz * 1.6, rz * 1.6, 0.006, aoTex, 1);
  ao(-3.7, 1.3, 0.55);

  // 기둥(팻말을 받친다). 팻말은 DOM 이 기둥 위끝에 놓는다.
  for (const xc of BEARING_X) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0174, 0.0174, 2.55, 8), new THREE.MeshBasicMaterial({ color: C.post }));
    post.position.set(xc + 0.85, 2.55 / 2, -1.25);
    detail.add(post);
    const foot = floorPlane(xc + 0.85 - 0.083, xc + 0.85 + 0.083, -1.25 - 0.068, -1.25 + 0.068, 0.007, new THREE.MeshBasicMaterial({ color: C.post }));
    foot.geometry = new THREE.CircleGeometry(0.083, 24);
    foot.scale.set(1, 0.82, 1);
    detail.add(foot);
  }

  // 모터와 커플링
  box(-4.6, -2.9, -0.85, 0.85, 0, 0.25, '#EEF0F2');
  box(-4.4, -3.1, -0.7, 0.7, 0.25, 1.7, '#F2F3F4', '#D3D7DB', '#BCC2C7');
  const mline = [];
  for (const zz of [0.55, 0.8, 1.05, 1.3]) mline.push(-4.4, zz, 0.701, -3.1, zz, 0.701);
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mline, 3));
  detail.add(new THREE.LineSegments(mGeo, new THREE.LineBasicMaterial({ color: '#AEB4B9' })));
  shaft(-3.1, -2.2);
  ring(-2.21, 0.42, '#DADDE0', '#8E959B');
  shaft(-2.2, BEARING_X[0]);

  // 베어링 넷
  const tints = BEARING_X.map((xc, i) => {
    ao(xc, 1.0, 0.5);
    const base = box(xc - 0.6, xc + 0.6, -1.0, 1.0, 0, 0.3);
    const house = box(xc - 0.45, xc + 0.45, -0.66, 0.66, 0.3, 1.55);
    box(xc - 0.36, xc + 0.36, -0.42, 0.42, 1.55, 1.72);
    ring(xc + 0.455, 0.4, '#EEF0F1', '#8E959B');
    ring(xc + 0.46, 0.26, '#5E656B', '#5E656B');
    for (const bz of [-0.8, 0.8]) {
      const bolt = floorPlane(0, 0, 0, 0, 0.301, new THREE.MeshBasicMaterial({ color: '#8E959B' }));
      bolt.geometry = new THREE.CircleGeometry(0.07, 16);
      bolt.position.set(xc + 0.35, 0.301, bz);
      detail.add(bolt);
    }
    const nxt = i < 3 ? BEARING_X[i + 1] : 10.9;
    shaft(xc + 0.45, nxt);
    const g = new THREE.Group();
    tint(base, g);
    tint(house, g);
    g.visible = false;
    scene.add(g);
    return g;
  });
  ring(10.91, 0.14, '#B7BDC2', '#8E959B');

  // 카메라
  const big = new THREE.OrthographicCamera(-720 / UNIT, 720 / UNIT, 450 / UNIT, -450 / UNIT, 0.1, 200);
  const mini = new THREE.OrthographicCamera(-MINI.w / 2 / MINI.unit, MINI.w / 2 / MINI.unit, MINI.h / 2 / MINI.unit, -MINI.h / 2 / MINI.unit, 0.1, 200);
  const aim = (cam, T) => {
    cam.position.set(T[0] + DIR[0] * 60, T[1] + DIR[1] * 60, T[2] + DIR[2] * 60);
    cam.up.set(0, 1, 0);
    cam.lookAt(T[0], T[1], T[2]);
    cam.updateProjectionMatrix();
  };
  aim(mini, targetFor([0, 0, 0], MINI.origin, 1, MINI.unit, MINI.w / 2, MINI.h / 2));

  let scale = 1;
  const size = new THREE.Vector2();
  function setLines(isMini, z, vw, vh) {
    for (const l of lines) {
      const px = isMini ? l.mini : l.px * z;
      l.mat.linewidth = px * scale;
      l.mat.resolution.set(vw, vh);
      l.mat.visible = px > 0;
      if (l.dash) {
        const [d, gp] = isMini ? l.dash[1] : l.dash[0];
        const u = isMini ? MINI.unit : UNIT;
        l.mat.dashSize = d / u;
        l.mat.gapSize = gp / u;
      }
    }
  }

  return {
    // 세트를 바꿀 때는 prev 에서 states 로 a(0~1) 만큼 겹쳐 바꾼다. 재생 중에는 prev 없이 바로 바꾼다.
    setStates(states, prev = states, a = 1) {
      const fade = (g, w) => {
        g.visible = w > 0;
        g.traverse((o) => {
          const m = o.material;
          if (!m || Array.isArray(m)) return;
          m.userData.base ??= m.opacity;
          m.transparent = true;
          m.opacity = m.userData.base * w;
        });
      };
      states.forEach((st, i) => {
        const w = (k) => (st === k ? a : 0) + (prev[i] === k ? 1 - a : 0);
        fade(glows[i].risk, w('risk'));
        fade(glows[i].warn, w('warn'));
        fade(tints[i], w('risk'));
      });
    },
    // 판 크기(CSS px)와 배율 s
    resize(w, h, s) {
      scale = s;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
    },
    clear() {
      renderer.getSize(size);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.clear();
    },
    renderBig(T, z) {
      renderer.getSize(size);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.clear();
      big.zoom = z;
      aim(big, T);
      detail.visible = true;
      setLines(false, z, size.x, size.y);
      renderer.render(scene, big);
    },
    renderMini() {
      renderer.getSize(size);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.clear();
      const x = MINI.x * scale;
      const y = (BOARD.h - MINI.y - MINI.h) * scale;
      const w = MINI.w * scale;
      const h = MINI.h * scale;
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.setScissorTest(true);
      detail.visible = false;
      setLines(true, 1, w, h);
      renderer.render(scene, mini);
      renderer.setScissorTest(false);
    },
  };
}
