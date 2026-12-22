// 화면 하나에 장치 화면과 베어링 화면을 겹쳐 두고, 진행값 p(0 장치 ~ 1 베어링)와 기록 번호 i 로 매 프레임 그린다.
import { mountWorld } from 'twin-world';
import { cameraAt, DEVICE_TARGET } from './camera.js';
import { before, dayOf, spanDays } from './format.js';
import { at, bearingAt, prepare } from './play.js';
import { STATE_WORD, T } from './text.js';
import { BOARD, C } from './tokens.js';
import { look, MINI_MS, FWD_MS, mix, step } from './transition.js';
import { buildBearing } from './ui/bearing.js';
import { replayButton } from './ui/controls.js';
import { buildStage, buildTrack } from './ui/device.js';
import { h } from './ui/dom.js';
import { buildLegend } from './ui/legend.js';
import { buildHeader, buildSets, setNote } from './ui/nav.js';

const data = JSON.parse(document.getElementById('twin-data').textContent);
const board = document.getElementById('board');
const KEYS = Object.keys(data.sets);
const DEFAULT_SET = KEYS.includes('set2') ? 'set2' : KEYS[0];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cache = {};
const prep = (key) => (cache[key] ??= prepare(data.sets[key]));
const num = (key) => key.slice(3);

// 곡선 라벨 자리는 글 폭을 재서 정하므로 글꼴이 실린 뒤에 시작한다.
document.fonts.load('700 16px "Pretendard Variable"').then(start, start);

// 주소: #sN 또는 #sN-bK. 없는 세트·베어링은 고쳐 쓴다(#s2-b9 → #s2).
function parse(hash) {
  const m = /^#s(\d)(?:-(.*))?$/.exec(hash); // -뒤가 엉뚱해도 세트는 지킨다(#s1-bx → #s1)
  const set = m && KEYS.includes(`set${m[1]}`) ? `set${m[1]}` : DEFAULT_SET;
  const b = m && set === `set${m[1]}` && /^b\d+$/.test(m[2] ?? '') ? +m[2].slice(1) : 0;
  const k = b >= 1 && b <= data.sets[set].bearings.length ? b - 1 : null;
  return { set, k };
}
const hashOf = (r) => `#s${num(r.set)}${r.k === null ? '' : `-b${r.k + 1}`}`;

function start() {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '700 16px "Pretendard Variable"';
  const width = (s) => ctx.measureText(s).width;

  // 층: 3D 캔버스 → 장치 화면 → 베어링 화면
  const canvas = h('canvas');
  canvas.id = 'world';
  canvas.setAttribute('aria-hidden', 'true');
  const device = h('div', 'screen device');
  const bearingEl = h('div', 'screen');
  const live = h('div', 'sr');
  live.setAttribute('aria-live', 'polite');
  board.append(canvas, device, bearingEl, live);
  if (data.meta.mock) board.append(h('div', 'mockbadge', T.mock));

  const header = buildHeader();
  const sets = buildSets(KEYS, KEYS.map((k) => setNote(data.sets[k], prep(k).T)), pickSet);
  const stage = buildStage(openBearing);
  const footer = h('footer');
  const replayDev = replayButton(toggleReplay);
  const track = buildTrack();
  footer.append(replayDev.el, track.el, buildLegend());
  device.append(header.el, sets.el, stage.el, footer);
  const view = buildBearing({ onBack: goDevice, onReplay: toggleReplay, width });
  bearingEl.append(view.el);
  const rows = [...view.el.children];
  const rowOf = (cls) => rows.filter((el) => el.classList.contains(cls));

  let world = null;
  const noWebgl = () => {
    world = null;
    canvas.remove();
    if (!device.querySelector('.nogl')) device.append(h('p', 't20 nogl', T.noWebgl));
  };
  try {
    world = mountWorld ? mountWorld(canvas, { onLost: noWebgl }) : null;
  } catch {
    world = null;
  }
  if (!world) noWebgl();
  const instant = () => reduced || !world;

  // 상태
  let route = parse(location.hash);
  let p = route.k === null ? 0 : 1;
  let target = p;
  let picked = route.k ?? -1;
  let clock = { playing: false, E: 0, seek: null };
  let opened = false;
  let hintFade = false; // 처음 베어링을 열 때 힌트도 다른 장치 화면 글과 같이 흐려지며 사라진다
  let fade = null; // 세트를 바꿀 때 빛을 겹쳐 바꾸는 200ms
  let worldKey = '';
  let lastStates = null;
  let arrive = false; // 전환이 목표에 닿으면 초점·알림을 한 번 낸다
  let sizeTick = 0;
  // 이 페이지가 쌓은 베어링 화면 기록. 뒤로 가기로 돌아가도 되는 것은 지금 세트에서 쌓은 것뿐이다.
  let pushed = null;
  if (location.hash !== hashOf(route)) history.replaceState(history.state, '', hashOf(route));

  function say(msg) { live.textContent = msg; }

  function setSet(key) {
    const P = prep(key);
    route.set = key;
    sets.setCurrent(key);
    header.setDays(spanDays(P.T));
    track.setSet(P);
    clock = { playing: false, E: 0, seek: null };
  }

  function pickSet(key) {
    if (key === route.set || p !== 0) return;
    const old = lastStates;
    pushed = null; // 이 장치 화면 기록을 다른 세트로 덮었으니 앞서 쌓은 베어링 기록에서 뒤로 가면 엉뚱한 세트로 간다
    history.replaceState(null, '', `#s${num(key)}`);
    setSet(key);
    fade = !instant() && old ? { prev: old, t0: performance.now() } : null;
    say(T.saySet(num(key), spanDays(prep(key).T)));
  }

  function openBearing(k) {
    if (p !== 0 || target !== 0) return;
    pushed = `${Date.now()}-${Math.random()}`;
    history.pushState({ from: 'device', id: pushed }, '', hashOf({ set: route.set, k }));
    forward(k);
  }
  function forward(k) {
    route.k = k;
    picked = k;
    hintFade = !opened;
    opened = true;
    view.show(prep(route.set), k);
    target = 1;
    arrive = true;
    device.inert = true;
    if (instant()) p = 1;
  }
  function backward() {
    route.k = null;
    target = 0;
    arrive = true;
    bearingEl.inert = true;
    if (instant()) p = 0;
  }
  function goDevice() {
    if (route.k === null) return;
    // 이 화면이 넣은 기록이면 되돌리되 바로 장치 화면으로 넘겨, popstate 전 연타가 페이지를 벗어나지 않게 한다.
    if (pushed && history.state?.id === pushed) history.back();
    else history.replaceState(null, '', `#s${num(route.set)}`);
    backward();
  }

  // 뒤로·앞으로·주소창. 한 번의 뒤로 가기에 popstate 와 hashchange 가 둘 다 오므로 같은 목표면 그냥 둔다.
  function onRoute() {
    const r = parse(location.hash);
    if (location.hash !== hashOf(r)) history.replaceState(history.state, '', hashOf(r));
    if (r.set === route.set && r.k === route.k) return;
    if (r.set === route.set && r.k === null) return backward();
    if (r.set === route.set && route.k === null && (p === 0 || picked === r.k)) return forward(r.k);
    // 다른 세트·다른 베어링: 전환 없이 끝 모습으로 바로 연다.
    if (r.set !== route.set) setSet(r.set);
    clock = { playing: false, E: 0, seek: null };
    route.k = r.k;
    picked = r.k ?? -1;
    p = target = r.k === null ? 0 : 1;
    if (r.k !== null) view.show(prep(r.set), r.k);
    arrive = false;
    fade = null;
    apply(performance.now());
    (r.k === null ? sets.btns[KEYS.indexOf(r.set)] : view.h1).focus();
  }
  addEventListener('popstate', onRoute);
  addEventListener('hashchange', onRoute);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && route.k !== null) {
      e.preventDefault();
      goDevice();
    }
  });

  function toggleReplay() {
    clock = clock.playing ? { playing: false, E: 0, seek: null } : { playing: true, E: 0, seek: null };
    if (!clock.playing) sayEnd();
  }
  function sayEnd() {
    say(route.k !== null && p === 1 ? T.sayEndBearing(view.verdictWord()) : T.sayEnd);
  }

  // 배율: 판(1440×900)을 창에 맞춘다. 0.8배 아래로는 줄이지 않고 스크롤한다.
  function fit() {
    const s = Math.max(BOARD.minScale, Math.min(innerWidth / BOARD.w, innerHeight / BOARD.h));
    document.documentElement.style.fontSize = `${16 * s}px`;
    world?.resize(BOARD.w * s, BOARD.h * s, s);
    sizeTick++;
  }
  addEventListener('resize', fit);

  const setVis = (el, on) => {
    if (on) { el.inert = false; el.removeAttribute('hidden-screen'); }
    else el.setAttribute('hidden-screen', '');
  };
  const fadeIn = (els, v) => els.forEach((el) => {
    el.style.opacity = v;
    el.style.transform = v < 1 && !instant() ? `translateY(${((1 - v) * 12) / 16}rem)` : '';
  });

  // 한 프레임 그리기. 시계와 p 는 loop 가 옮긴다.
  function apply(now) {
    const P = prep(route.set);
    const cur = clock.seek !== null
      ? { i: clock.seek, head: P.t[clock.seek], done: clock.seek === P.n - 1 }
      : clock.playing ? at(P, clock.E) : { i: P.n - 1, head: P.T, done: true };
    const states = P.set.bearings.map((b) => bearingAt(P, b, cur.i));
    const L = look(p);

    stage.setStates(route.set, states);
    const kinds = states.map((st) => st.state);
    let a = 1;
    if (fade) {
      a = Math.min(1, Math.max(0, now - fade.t0) / 200);
      if (a >= 1) fade = null;
    }
    lastStates = kinds;
    const cam = picked >= 0 ? cameraAt(picked, L.cam) : { T: DEVICE_TARGET, z: 1 };
    if (hintFade && (L.deviceUi === 0 || target !== 1)) hintFade = false;
    const hintK = cur.done && !clock.playing && (!opened || hintFade) ? kinds.indexOf('risk') : -1;
    stage.place(cam.T, cam.z, picked, L.deviceUi, picked >= 0 ? L.sign : L.deviceUi, hintK);
    for (const el of [header.el, sets.el, footer]) el.style.opacity = L.deviceUi;
    track.set(cur.head, cur.done, T.head(dayOf(cur.head), before(P.T, cur.head)));
    replayDev.set(clock.playing);
    view.replay.set(clock.playing);
    document.documentElement.style.background = mix(C.deviceBg, C.bearingBg, L.bg);

    if (world) {
      canvas.style.opacity = L.canvas;
      const key = `${kinds}|${fade ? a.toFixed(3) : ''}|${L.mini ? 'm' : cam.T.map((v) => v.toFixed(4))}|${cam.z.toFixed(4)}|${sizeTick}`;
      if (key !== worldKey) {
        world.setStates(kinds, fade ? fade.prev : kinds, a);
        if (L.mini) world.renderMini();
        else world.renderBig(cam.T, cam.z);
        worldKey = key;
      }
    }

    const showBearing = p > 0 && picked >= 0;
    if (showBearing) {
      view.update(cur.i, cur.done);
      fadeIn(rowOf('where'), L.where);
      fadeIn([...rowOf('rule'), ...rowOf('state')], L.state);
      fadeIn(rowOf('curve'), L.curve);
      fadeIn(rowOf('judge'), L.judge);
    }
    setVis(device, p < 1);
    setVis(bearingEl, showBearing);
    device.inert = p > 0;
    bearingEl.inert = p < 1;
    document.title = p === 1 && route.k !== null ? T.titleBearing(num(route.set), route.k + 1) : T.title(num(route.set));
    return cur;
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(100, Math.max(0, now - last));
    last = now;
    const moving = p !== target;
    if (moving) p = step(p, target, dt);
    else if (clock.playing && (p === 0 || p === 1)) clock.E += dt;
    const cur = apply(now);
    if (clock.playing && cur.done) {
      clock = { playing: false, E: 0, seek: null };
      sayEnd();
    }
    // 전환이 끝난 프레임: 초점과 알림
    if (arrive && p === target) {
      arrive = false;
      if (p === 1) {
        view.h1.focus();
        const st = bearingAt(prep(route.set), prep(route.set).set.bearings[route.k], cur.i).state;
        say(T.sayOpen(num(route.set), route.k + 1, STATE_WORD[st]));
      } else {
        stage.hits[picked]?.focus();
        say(T.sayDevice(num(route.set)));
      }
    }
    requestAnimationFrame(loop);
  }

  setSet(route.set);
  if (route.k !== null) view.show(prep(route.set), route.k);
  fit();
  apply(performance.now());

  // 검사용 손잡이(verify.py). 화면 동작에는 쓰이지 않는다.
  window.__twin = {
    seek(i) { clock = { playing: false, E: 0, seek: i }; apply(performance.now()); },
    end() { clock = { playing: false, E: 0, seek: null }; apply(performance.now()); },
    get: () => ({ set: route.set, k: route.k, p, target, playing: clock.playing, i: apply(performance.now()).i, hash: location.hash, states: lastStates, focus: document.activeElement?.textContent?.slice(0, 40) ?? '', aria: document.activeElement?.getAttribute('aria-label') ?? '', live: live.textContent, title: document.title, ms: FWD_MS, mini: MINI_MS }),
  };
  document.body.dataset.ready = '1';
  requestAnimationFrame(loop);
}
