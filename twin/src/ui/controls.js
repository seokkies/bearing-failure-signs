// "다시 보기 / 끝으로" 단추. 장치 화면 아래와 베어링 화면 곡선 칸에 하나씩 둔다.
import { T } from '../text.js';
import { h } from './dom.js';

const ICON = '<svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M1 1 L11 7 L1 13 Z" fill="#1D2125"/></svg>';

export function replayButton(onClick) {
  const btn = h('button', 'btn replay');
  btn.type = 'button';
  btn.innerHTML = `${ICON}<span></span>`;
  btn.addEventListener('click', onClick);
  return {
    el: btn,
    set(playing) {
      btn.querySelector('svg').style.display = playing ? 'none' : '';
      btn.lastChild.textContent = playing ? T.toEnd : T.replay;
    },
  };
}
