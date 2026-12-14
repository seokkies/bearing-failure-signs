# 3D 시험대 화면

축 하나에 베어링 4개가 달린 시험대를 단순 도형으로 그리고, 운전 시간을 따라 베어링별 진동 속도 RMS 배율과 경보가 켜지고 꺼지는 모습을 보여 준다. 경보가 켜진 베어링은 하우징 허리에 고리를 두른다. 이어진 고리가 2배 경보, 끊긴 고리가 통계 경보이고 범례에 같은 기호가 있다. 새 분석은 없다. `scripts/alarms.py`·`scripts/verdict.py` 가 낸 결과를 옮겨 그릴 뿐이고, 화면에 나오는 숫자는 모두 `data/twin_data.json` 에서 읽는다.

결과물은 `dist/twin.html` 한 장이다. 글꼴과 스크립트가 다 들어 있어 인터넷 없이 브라우저로 열린다.

이 폴더의 코드는 AI 코딩 도구로 만들었다. 그렇게 나온 화면이 분석 결과와 같은지를 무엇으로 확인했는지는 아래 "AI 로 만든 코드를 확인한 방법"에 적었다.

## 만들기

Node(esbuild 가 18 이상을 요구한다. v26 에서 돌렸다), Python 3(numpy, pandas). 검사에는 playwright 와 Pillow 가 더 필요하다.

```
python scripts/alarms.py <out>/file_stats.csv <out>
python scripts/verdict.py <out>/file_stats.csv <out>
python twin/export/export.py <out>/file_stats.csv <out>
cd twin && npm ci && node build.mjs
```

`<out>` 은 상위 README 의 `file_stats.py` 가 쓴 폴더다. `export.py` 는 내보낼 값을 분석 표와 대조하고(아래 표), 하나라도 어긋나면 아무것도 쓰지 않고 코드 1 로 끝난다. 다 통과하면 `data/twin_data.json` 과 `data/READY` 를 쓴다.

`data/READY` 가 없으면 `node build.mjs` 는 모양만 같은 가짜 데이터(`export/make_mock.mjs`)로 빌드하고 화면에 "목업 데이터" 배지를 띄운다. `--world=stub` 을 주면 3D 모형 없이 빈 캔버스로 빌드해 UI 만 볼 수 있다. 빌드가 끝나면 `dist/twin.html 3.55MB data=data world=real` 처럼 무엇을 실었는지가 한 줄 찍힌다.

## AI 로 만든 코드를 확인한 방법

검사 스크립트도 같은 도구로 만들었다. 분석 결과를 옮겨 그리는 화면이라 틀리면 안 되는 것은 숫자와 경보 시점이다. 그래서 값이 지나가는 단계마다 분석 쪽 표와 다시 견준다.

| 확인하려는 것 | 방법 | 어디 |
|---|---|---|
| 내보낸 값이 분석 표와 같은가 | 경보 규칙을 다시 짜지 않고 `scripts/alarms.py`·`scripts/verdict.py` 의 함수와 상수를 가져다 쓴다. 쓰기 전에 파일·채널 수, 경보 구간 수와 시작 시각, 종료까지 이어진 경보의 선행 시간, 운전 시간과 기록 틈, 잘린 파일, 판정을 `alarm_runs.csv`·`file_timeline.csv`·`verdict.csv` 와 대조한다(검사 13개) | `export/export.py` |
| 재생 계산과 숫자 표기가 맞는가 | 운전 시간 셈, 경보가 30분 뒤 확정되는 시각, 자동으로 멈추는 자리, 세트 전환, 반올림 경계값을 화면 없이 시험한다 | `src/*.test.mjs` |
| 화면에 뜬 것이 맞는가 | 빌드한 HTML 을 Playwright(Chromium)로 창 없이 열어 화면에서 값을 읽는다 | `verify/verify.py` |

```
node --test src/
python verify/verify.py
```

실제 데이터로 빌드한 상태에서 `node --test src/` 22건, `verify.py` 380건이 모두 통과했다. 데이터를 내보내지 않았으면 node 시험 22건 가운데 데이터를 읽는 18건은 건너뛴다. `verify.py` 는 실제 데이터를 내보내 빌드한 뒤에 돌린다. 종료 장면의 기대 문구가 실제 값이라 목업으로 빌드한 화면에는 맞지 않는다.

1920×1080, 1920×945, 1440×810 에서 장면 8개를 멈춘 상태로 열어 콘솔 오류, 외부 요청, 글자 넘침과 겹침, 최소 글자 크기, 고리가 3D 영역 안에 있고 카드·범례에 걸리지 않는지를 본다. 종료 장면 셋은 어느 베어링에 어떤 고리가 켜졌는지와 시간축 이름표, 정리 카드의 글자를 스크립트에 적어 둔 기대값과 그대로 견준다. 이어 동작 줄이기 설정, 세트 전환, 세트 1 실시간 재생(약 100초)을 본다. 재생을 빼려면 `--skip-play`. 캡처는 `verify/shots/` 에 남는다. 자동 검사가 보는 것은 값과 배치, 동작까지이고, 화면이 한눈에 읽히는지는 검사에 없다. 기대 문구는 스크립트에 적어 둔 것이라 분석 결과가 바뀌면 같이 고쳐야 한다.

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
- 종료 장면의 카메라는 고장 베어링과 그때 고리가 켜진 베어링이 정리 카드 오른쪽에 다 들어오게 옮긴다. 세트 1·3은 다가가고, 세트 2는 양 끝 베어링(B1·B4)을 함께 담느라 전경보다 조금 물러난다. 하우징 이름표는 3D 영역 밖으로 나가거나 정리 카드에 걸릴 때만 숨긴다.

## 라이선스

글꼴 Pretendard 는 SIL Open Font License 1.1(`fonts/LICENSE.txt`, `LICENSES/Pretendard-OFL.txt`), three.js 와 esbuild 는 MIT(`LICENSES/`)다. 판 번호는 `LICENSES/VERSIONS.txt` 에 있다.
