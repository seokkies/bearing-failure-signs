# 3D 시험대 화면

축 하나에 베어링 4개가 달린 시험대를 단순 도형으로 그리고, 운전 시간을 따라 베어링별 진동 속도 RMS 배율과 경보가 켜지고 꺼지는 모습을 보여 준다. 새 분석은 없다. `scripts/alarms.py`·`scripts/verdict.py` 가 낸 결과를 옮겨 그릴 뿐이고, 화면에 나오는 숫자는 모두 `data/twin_data.json` 에서 읽는다.

결과물은 `dist/twin.html` 한 장이다. 글꼴과 스크립트가 다 들어 있어 인터넷 없이 브라우저로 열린다.

## 만들기

Node 20 이상, Python 3(numpy, pandas). 검사에는 playwright 와 Pillow 가 더 필요하다.

```
python scripts/alarms.py <out>/file_stats.csv <out>
python scripts/verdict.py <out>/file_stats.csv <out>
python twin/export/export.py <out>/file_stats.csv <out>
cd twin && npm ci && node build.mjs
```

`<out>` 은 상위 README 의 `file_stats.py` 가 쓴 폴더다. `export.py` 는 내보낸 값을 `verdict.csv`·`alarm_runs.csv`·`file_timeline.csv` 와 대조하는 검사 13개를 돌리고, 하나라도 어긋나면 아무것도 쓰지 않고 코드 1 로 끝난다. 다 통과하면 `data/twin_data.json` 과 `data/READY` 를 쓴다.

`data/READY` 가 없으면 `node build.mjs` 는 모양만 같은 가짜 데이터(`export/make_mock.mjs`)로 빌드하고 화면 구석에 가짜 데이터 표시를 띄운다.

## 검사

```
node --test src/
python verify/verify.py
```

`verify.py` 는 Playwright(Chromium)로 화면을 창 없이 연다. 1920×1080, 1920×945, 1440×810 에서 장면 8개를 멈춘 상태로 열어 콘솔 오류, 외부 요청, 글자 넘침과 겹침, 최소 글자 크기, 장면별 숫자를 본다. 이어 세트 전환과 세트 1 실시간 재생(약 100초)을 본다. 재생을 빼려면 `--skip-play`. 캡처는 `verify/shots/` 에 남는다.

## 주소 인자

| 인자 | 뜻 |
|---|---|
| `?set=1`·`2`·`3` | 그 세트의 처음 |
| `?scene=s1-open` 등 | 장면 8개(`s1-open`, `s1-gap`, `s1-b4-on`, `s1-b4-off`, `s1-end`, `s2-end`, `s3-4448`, `s3-end`) |
| `&freeze=1` | 카메라 전환과 페이드를 끈다. 동작 줄이기 설정도 같다 |
| `?auto=1` | 장면을 8초마다 넘긴다 |

## 읽을 때

- 배율은 진동 속도 RMS 를 운전 12–36시간 구간의 중앙값으로 나눈 값이다. 카드의 "센서만 알던 기간"도 속도 RMS 통계 경보 기준이다.
- 3D 모형은 배치만 맞춘 개략도다. 치수와 재질은 실제와 관계없다.
- 종료 장면의 카메라는 고장 하우징 쪽으로 다가간다. 이때 다른 하우징 이름표는 화면 밖이나 정리 카드 밑으로 가므로 숨긴다.

## 라이선스

글꼴 Pretendard 는 SIL Open Font License 1.1(`fonts/LICENSE.txt`, `LICENSES/Pretendard-OFL.txt`), three.js 와 esbuild 는 MIT(`LICENSES/`)다. 판 번호는 `LICENSES/VERSIONS.txt` 에 있다.
