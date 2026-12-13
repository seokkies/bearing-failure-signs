// 조작줄: 재생 버튼, 속도, 남은 시간, 읽는 법.
import { hours, opDiffers, speedNum } from '../format.js';
import { phaseAt, rateAt, remain } from '../play.js';
import { T } from '../text.js';
import { AREA, place } from '../tokens.js';
import { h } from './dom.js';

const ICON = { play: 'M14 10L34 22L14 34Z', pause: 'M13 10H20V34H13ZM24 10H31V34H24Z', restart: 'M22 10A12 12 0 1 1 10 22H14A8 8 0 1 0 22 14V19L15 12L22 5Z' };

export function buildControls(board, onPlay) {
  const root = place(h('div', 'controls'), AREA.controls);
  const btn = h('button', 'playbtn');
  btn.type = 'button';
  btn.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><path/></svg><span class="sr"></span>';
  btn.addEventListener('click', onPlay);
  const speed = h('div', 'speed');
  const left = h('div', 'remain');
  const howto = h('div', 'howto', T.howto);
  root.append(btn, speed, left, howto);
  board.append(root);

  return {
    btn,
    update(p, st) {
      const mode = st.ended ? 'restart' : st.playing ? 'pause' : 'play';
      btn.querySelector('path').setAttribute('d', ICON[mode]);
      btn.querySelector('.sr').textContent = T[mode];
      btn.dataset.mode = mode;
      const v = speedNum(rateAt(p, st.t) / 3600);
      speed.textContent = phaseAt(p, st.t) === 'fast' ? T.fast(v) : T.slow(v);
      if (st.ended) { left.textContent = T.end; return; }
      const r = remain(p, st.i);
      left.textContent = T.remain(hours(r.h), opDiffers(r.h, r.op) ? hours(r.op) : null);
    },
  };
}
