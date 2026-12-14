import { mountWorld } from 'twin-world';
import { bandOf, hours } from './format.js';
import {
  barsAt, channelView, initial, nearestIdx, parseUrl, prepare, remain, ringOf, SCENES, sceneState,
  seekFile, seekOp, SET_KEYS, step, switchSet, togglePlay,
} from './play.js';
import { T } from './text.js';
import { AREA, cssVars, place } from './tokens.js';
import { buildCard } from './ui/card.js';
import { buildControls } from './ui/controls.js';
import { h } from './ui/dom.js';
import { buildLegend } from './ui/legend.js';
import { buildNav } from './ui/nav.js';
import { buildPanel } from './ui/panel.js';
import { buildTimeline } from './ui/timeline.js';

const data = JSON.parse(document.getElementById('twin-data').textContent);
const board = document.getElementById('board');
board.style.cssText = cssVars();
const query = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const freeze = query.get('freeze') === '1' || reduced;
const cache = {};
const prep = (key) => (cache[key] ??= prepare(key, data.sets[key]));

// 글자 폭을 재서 눈금을 지우므로 글꼴이 실린 뒤에 그린다.
document.fonts.load('600 22px "Pretendard Variable"').then(start, start);

function start() {
  let p = null;
  let st = null;
  let ringsOff = false;
  let shotNow = null;
  let cardOn = false;
  let running = false;
  let last = 0;
  let autoTimer = null;

  const nav = buildNav(board, data, prep, (key) => pick(key, true));
  const worldEl = place(h('section', 'world'), AREA.world);
  worldEl.setAttribute('aria-label', '시험대 개략도');
  const canvas = h('canvas', 'wcanvas');
  canvas.setAttribute('aria-hidden', 'true');
  const labelLayer = h('div', 'wlabels');
  labelLayer.setAttribute('aria-hidden', 'true');
  worldEl.append(canvas, labelLayer, h('div', 'pill', T.schematic));
  board.append(worldEl);
  buildLegend(worldEl);
  const card = buildCard(worldEl);
  const panel = buildPanel(board);
  const timeline = buildTimeline(board, {
    onSeek(t) {
      stopAuto();
      st = { ...seekFile(p, st, nearestIdx(p, t)), dragging: true, ended: false };
      render();
    },
    onDragEnd() {
      st = { ...st, dragging: false, ended: st.i === p.n - 1 };
      render();
    },
  });
  const controls = buildControls(board, () => {
    stopAuto();
    st = togglePlay(p, st);
    render();
    run();
  });
  const live = h('div', 'sr');
  live.setAttribute('aria-live', 'polite');
  board.append(live);
  if (data.meta.mock) board.append(h('div', 'mockbadge', T.mock));
  const world = mountWorld ? mountWorld({ canvas, labelLayer, reduced: () => freeze, cover: card.el }) : null;
  const swapEls = [worldEl, panel.root, timeline.root, board.querySelector('.head .title'), board.querySelector('.head .period')];

  function load(key, state) {
    const changed = !p || p.key !== key;
    timeline.cancelDrag();
    p = prep(key);
    st = state;
    if (changed) {
      nav.set(key);
      panel.setData(p);
      timeline.setData(p);
      world?.setSensors(p.set);
      if (!freeze) {
        for (const el of swapEls) {
          for (const a of el.getAnimations()) a.cancel();
          el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        }
      }
    }
    card.hide();
    cardOn = false;
    // 세트가 바뀌면 같은 샷 이름이라도 카메라를 다시 잡는다(종료 장면에서 다음 세트 종료 장면으로 넘어갈 때)
    if (changed) shotNow = null;
    render(true);
    markReady();
  }

  function render(instant = false) {
    const view = channelView(p, st);
    const showEnd = st.ended && !st.dragging;
    const flash = st.pending ? st.pending.stop.items.filter((it) => it.type === 'alarm') : [];
    panel.update(view, flash);
    const rings = [null, null, null, null];
    const failed = [false, false, false, false];
    for (const b of p.set.bearings) {
      rings[b.order - 1] = ringsOff ? null : ringOf(p, view.alarms, b, st.gap);
      failed[b.order - 1] = b.failed;
    }
    // 카드를 먼저 띄운다. 3D 이름표가 카드에 걸리는지 보고 숨기기 때문이다.
    if (showEnd !== cardOn) {
      if (showEnd) card.show(p.set); else card.hide();
      cardOn = showEnd;
    }
    world?.update({ chans: view.chans, band: bandOf, rings, ended: showEnd, failed });
    const want = showEnd ? 'near' : 'wide';
    if (world && want !== shotNow) {
      world.shot(want, p.set, instant || freeze, rings);
      shotNow = want;
    }
    timeline.update(st, barsAt(p, st.t), showEnd, st.gap);
    controls.update(p, st);
    const r = remain(p, st.i);
    timeline.handle.setAttribute('aria-valuenow', String(st.i));
    timeline.handle.setAttribute('aria-valuetext', T.sliderText(hours(p.op[st.i] / 3600), hours(r.h)));
  }

  function run() {
    if (running || !st.playing) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function frame(now) {
    if (!st.playing) { running = false; return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const prev = st;
    st = step(p, st, dt);
    if (st.pending && prev.pending?.stop !== st.pending.stop) announce(st.pending.stop);
    else if (!st.pending && prev.pending) document.body.dataset.stop = '';
    render();
    if (st.playing) requestAnimationFrame(frame); else running = false;
  }
  function announce(stop) {
    document.body.dataset.stop = stop.items.map((it) => (it.type === 'gap' ? `gap:-:${it.i}` : `${it.kind}-${it.on ? 'on' : 'off'}:${it.ch}:${it.i}`)).join(',');
    const said = stop.items.filter((it) => it.type === 'alarm').map((it) => T.live(`B${p.bearingOf[it.ch].order}`, it.ch, it.kind, it.on));
    if (said.length) live.textContent = said.join(' · ');
  }

  function markReady() {
    document.body.dataset.ready = '0';
    const check = () => {
      if (world?.busy()) requestAnimationFrame(check);
      else document.body.dataset.ready = '1';
    };
    requestAnimationFrame(check);
  }

  function pick(key, push) {
    stopAuto();
    if (p && key === p.key && !st.playing && !st.dragging && st.i === 0) return;
    if (push) {
      const q = new URLSearchParams(location.search);
      q.delete('scene');
      q.delete('auto');
      q.set('set', key.slice(3));
      history.pushState(null, '', `?${q}`);
    }
    document.body.dataset.stop = '';
    load(key, switchSet(st, key));
  }
  const goScene = (name) => load(`set${name[1]}`, sceneState(prep, name));
  function fromUrl() {
    const u = parseUrl(location.search);
    if (u.scene) goScene(u.scene); else load(u.set, initial(u.set));
  }
  function stopAuto() {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = null;
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const k = SET_KEYS.indexOf(`set${e.key}`);
    if (k >= 0) { pick(SET_KEYS[k], true); return; }
    let next = null;
    if (e.key === ' ') {
      if (e.target instanceof HTMLButtonElement) return;
      next = togglePlay(p, st);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      next = e.shiftKey ? seekOp(p, st, dir) : seekFile(p, st, st.i + dir);
    } else if (e.key === 'Home') next = seekFile(p, st, 0);
    else if (e.key === 'End') next = seekFile(p, st, p.n - 1);
    if (!next) return;
    e.preventDefault();
    stopAuto();
    timeline.cancelDrag();
    st = { ...next, dragging: false };
    render();
    run();
  });
  window.addEventListener('popstate', () => { stopAuto(); fromUrl(); });

  fromUrl();
  if (query.get('auto') === '1' && !reduced) {
    let k = Math.max(0, SCENES.indexOf(query.get('scene')));
    autoTimer = setInterval(() => { k = (k + 1) % SCENES.length; goScene(SCENES[k]); }, 8000);
  }
  window.__twin = {
    state: () => ({ set: st.set, t: st.t, i: st.i, n: p.n, playing: st.playing, ended: st.ended, gap: !!st.gap }),
    go: goScene,
    ringsOff(v) { ringsOff = v; render(true); world?.render(); },
  };
}
