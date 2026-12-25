"""dist/twin.html 헤드리스 검사.

python verify/verify.py [--html 파일] [--shots 폴더] [--skip-play]
창 1440x789·1920x1080·1920x945에서 장치 3세트와 베어링 12화면을 끝 상태로 열어
끝 값·콘솔 오류·외부 요청·글 넘침·겹침·금지어를 본다. 이어 전환(누름·뒤로·Esc·크기 바꿈·움직임 줄이기·바로 열기)과
재생을 본다. 검사마다 PASS/FAIL 한 줄, 마지막 줄 RESULT. data/twin_data.json(진짜 데이터)으로 빌드한 화면이 기준이다.
"""
import argparse
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
VIEWPORTS = [(1440, 789), (1920, 1080), (1920, 945)]
LOCAL = ("file:", "data:", "blob:", "about:")
FWD_MS = 1100

# 기록 끝 상태 칸: (상태, 평소의, 체감, 비교, 센서). 비교 이름은 고장 베어링이면 정상, 아니면 고장.
END = {
    "s1-b1": ("정상", "평소의 0.8배", "꺼짐", "고장 베어링 3.5배", "꺼짐"),
    "s1-b2": ("주의", "평소의 0.9배", "꺼짐", "고장 베어링 3.5배", "12.5시간째"),
    "s1-b3": ("위험", "평소의 3.5배", "10.5시간째", "정상 베어링 0.9배", "34.8시간째"),
    "s1-b4": ("주의", "평소의 1.8배", "꺼짐", "정상 베어링 0.9배", "130.7시간째"),
    "s2-b1": ("위험", "평소의 3.0배", "1.33시간째", "정상 베어링 1.2배", "74.8시간째"),
    "s2-b2": ("주의", "평소의 1.1배", "꺼짐", "고장 베어링 3.0배", "25.2시간째"),
    "s2-b3": ("주의", "평소의 1.2배", "꺼짐", "고장 베어링 3.0배", "13.8시간째"),
    "s2-b4": ("주의", "평소의 1.1배", "꺼짐", "고장 베어링 3.0배", "46.7시간째"),
    "s3-b1": ("주의", "평소의 1.2배", "꺼짐", "고장 베어링 57.2배 이상", "18.3시간째"),
    "s3-b2": ("주의", "평소의 1.2배", "꺼짐", "고장 베어링 57.2배 이상", "26.8시간째"),
    "s3-b3": ("위험", "평소의 57.2배 이상", "4.00시간째", "정상 베어링 1.2배", "59.2시간째"),
    "s3-b4": ("주의", "평소의 1.1배", "꺼짐", "고장 베어링 57.2배 이상", "29.2시간째"),
}
# 판정 칸에 들어 있어야 할 글
JUDGE = {
    "s1-b3": ["불확실", "체감 경보 고장 10.5시간 전", "센서 경보 고장 34.8시간 전", "센서 둘 중 하나만",
              "다른 센서: 체감 경보 고장 0.44시간 전, 값이 잘린 기록에서 켜짐"],
    "s1-b4": ["징후 없음", "체감 경보 고장 82.4시간 전에 꺼짐", "센서 경보 고장 130.7시간 전", "고장 때 체감 경보가 꺼져"],
    "s2-b1": ["불확실", "체감 경보 고장 1.33시간 전", "센서 경보 고장 74.8시간 전", "10가지 중 6가지만"],
    "s3-b3": ["불확실", "체감 경보 고장 4.00시간 전", "센서 경보 고장 59.2시간 전", "10가지 중 7가지만"],
    "s1-b1": ["체감 경보 없음", "센서 경보 켜진 적 없음", "고장 나지 않은 베어링"],
    "s1-b2": ["체감 경보 없음", "센서 경보 고장 12.5시간 전", "고장 나지 않은 베어링"],
    "s2-b2": ["체감 경보 없음", "센서 경보 고장 25.2시간 전"],
    "s2-b3": ["체감 경보 없음", "센서 경보 고장 13.8시간 전"],
    "s2-b4": ["체감 경보 없음", "센서 경보 고장 46.7시간 전"],
    "s3-b1": ["체감 경보 없음", "센서 경보 고장 18.3시간 전"],
    "s3-b2": ["체감 경보 없음", "센서 경보 고장 26.8시간 전"],
    "s3-b4": ["체감 경보 없음", "센서 경보 고장 29.2시간 전"],
}
SETNOTE = {"1": "34.5일 · 베어링 3 불확실 · 4", "2": "6.8일 · 베어링 1 불확실", "3": "44.7일 · 베어링 3 불확실"}
FAILED = {"s1-b3", "s1-b4", "s2-b1", "s3-b3"}
FORBID = ["남은 수명", "고장 확률", "실시간", "현재", "RMS", "배율", "채널", "디지털 트윈"]
FORBID_RE = [r"(?<![A-Za-z])k(?![A-Za-z])", r"(?<!\d)(19|20)\d\d(?!\d)"]

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'} {name}{' ' + str(detail) if detail not in ('', None) else ''}", flush=True)


INIT = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
"""

# 화면 하나의 DOM 측정. 상자는 client px.
MEASURE = """() => {
  const R = (r) => [r.left, r.top, r.right, r.bottom];
  const shown = (el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.display === 'none' || parseFloat(c.opacity) < 0.05 || e.classList?.contains('sr')) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const own = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const name = (el) => ((el.getAttribute('class') || el.tagName) + ':' + el.textContent.trim()).slice(0, 50);
  const out = { overflow: [], outside: [], overlaps: [], texts: [] };
  const vw = innerWidth, vh = Math.max(innerHeight, document.documentElement.scrollHeight);
  const html = [];
  const svg = [];
  for (const el of document.querySelectorAll('#board *')) {
    if (el.closest('script,style') || !own(el) || !shown(el)) continue;
    const isSvg = el instanceof SVGElement;
    let r;
    if (isSvg) r = R(el.getBoundingClientRect());
    else {
      const rg = document.createRange(); rg.selectNodeContents(el); r = R(rg.getBoundingClientRect());
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.overflow.push(name(el));
    }
    if (r[0] < -0.5 || r[1] < -0.5 || r[2] > vw + 0.5 || r[3] > vh + 0.5) out.outside.push(name(el));
    const box = isSvg ? el.ownerSVGElement : null;
    if (box) {
      const b = R(box.getBoundingClientRect());
      if (r[0] < b[0] - 0.5 || r[2] > b[2] + 0.5 || r[1] < b[1] - 0.5 || r[3] > b[3] + 0.5) out.outside.push('svg ' + name(el));
    }
    (isSvg ? svg : html).push({ el, n: name(el), r, box });
    out.texts.push(el.textContent.trim());
  }
  const hit = (a, b) => a.r[0] < b.r[2] - 0.5 && b.r[0] < a.r[2] - 0.5 && a.r[1] < b.r[3] - 0.5 && b.r[1] < a.r[3] - 0.5;
  for (let i = 0; i < html.length; i++) for (let j = i + 1; j < html.length; j++) {
    const a = html[i], b = html[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (hit(a, b)) out.overlaps.push(a.n + ' | ' + b.n);
  }
  for (let i = 0; i < svg.length; i++) for (let j = i + 1; j < svg.length; j++) {
    const a = svg[i], b = svg[j];
    if (a.box !== b.box) continue;
    if (hit(a, b)) out.overlaps.push(a.n + ' | ' + b.n);
  }
  // 글을 보이게 하지 않는 곳까지 금지어를 본다: 제목·aria-label·숨긴 알림.
  const extra = [document.title, ...[...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'))];
  out.all = [...document.querySelectorAll('#board *')].filter((e) => !e.closest('script,style')).map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')).join('\\n') + '\\n' + extra.join('\\n');
  const nums = document.querySelector('.state .nums');
  out.word = document.querySelector('.state .word')?.textContent ?? '';
  out.nums = nums ? [...nums.children].map((e) => e.textContent.trim()) : [];
  out.judge = document.querySelector('.row.judge')?.textContent ?? '';
  out.judgeVis = document.querySelector('.row.judge') ? getComputedStyle(document.querySelector('.row.judge')).visibility : '';
  out.signs = [...document.querySelectorAll('.sign')].map((g) => [...g.querySelectorAll('text')].map((t) => t.textContent).join(' '));
  out.chips = [...document.querySelectorAll('.sign')].map((g) => g.querySelectorAll('g')[0].style.display !== 'none');
  out.setnotes = [...document.querySelectorAll('.setbtn')].map((a) => a.textContent);
  out.curve = document.querySelector('.row.curve > svg')?.innerHTML ?? '';
  out.canvas = !!document.getElementById('world');
  return out;
}"""


def new_page(browser, vp, reduced=False):
    ctx = browser.new_context(viewport={"width": vp[0], "height": vp[1]}, reduced_motion="reduce" if reduced else "no-preference")
    page = ctx.new_page()
    errs, ext = [], []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("request", lambda r: None if r.url.startswith(LOCAL) else ext.append(r.url))
    page.add_init_script(INIT)
    return ctx, page, errs, ext


def open_at(page, url, hash_):
    page.goto("about:blank")
    page.goto(url + hash_)
    t0 = time.time()
    while page.evaluate("document.body.dataset.ready") != "1":
        if time.time() - t0 > 20:
            raise RuntimeError("ready 없음 " + hash_)
        page.wait_for_timeout(50)
    page.wait_for_timeout(120)


def get(page):
    return page.evaluate("window.__twin.get()")


def forbidden(text):
    bad = [w for w in FORBID if w in text]
    bad += [m.group(0) for p in FORBID_RE for m in re.finditer(p, text)]
    return bad


def scenes(browser, url, shots):
    for vp in VIEWPORTS:
        tag = f"{vp[0]}x{vp[1]}"
        ctx, page, errs, ext = new_page(browser, vp)
        for s in "123":
            hashes = [f"#s{s}"] + [f"#s{s}-b{b}" for b in "1234"]
            for h in hashes:
                open_at(page, url, h)
                page.evaluate("window.__twin.end()")
                m = page.evaluate(MEASURE)
                g = get(page)
                key = h[1:]
                name = f"{tag} {key}"
                ok_route = g["hash"] == h and g["p"] == (1 if "-b" in h else 0)
                problems = []
                if not ok_route:
                    problems.append(f"route {g['hash']} p={g['p']}")
                if m["overflow"]:
                    problems.append(f"overflow {m['overflow'][:2]}")
                if m["outside"]:
                    problems.append(f"outside {m['outside'][:2]}")
                if m["overlaps"]:
                    problems.append(f"overlap {m['overlaps'][:2]}")
                bad = forbidden(m["all"])
                if bad:
                    problems.append(f"forbidden {bad[:3]}")
                if not m["canvas"]:
                    problems.append("no webgl canvas")
                if "-b" in h:
                    st, mul, feel, cmp_, sensor = END[key]
                    want = [mul, f"체감 경보 {feel}", cmp_, f"센서 경보 {sensor}"]
                    if m["word"] != st or m["nums"] != want:
                        problems.append(f"end {m['word']} {m['nums']} != {st} {want}")
                    miss = [w for w in JUDGE[key] if w not in m["judge"]]
                    if miss or m["judgeVis"] == "hidden":
                        problems.append(f"judge missing {miss} vis={m['judgeVis']}")
                    if key in FAILED and "체감 경보" not in m["curve"]:
                        problems.append("curve feel label")
                    if g["title"] != f"베어링 고장 징후 · 세트 {s} 베어링 {key[-1]}":
                        problems.append(f"title {g['title']}")
                else:
                    words = [END[f"s{s}-b{b}"][0] for b in "1234"]
                    got = [x.split(" ")[2] for x in m["signs"]]
                    chips = [f"s{s}-b{b}" in FAILED for b in "1234"]
                    if got != words or m["chips"] != chips:
                        problems.append(f"signs {got} {m['chips']}")
                    if [n.replace(f"세트 {i + 1}", "", 1) for i, n in enumerate(m["setnotes"])] != list(SETNOTE.values()):
                        problems.append(f"setnotes {m['setnotes']}")
                check(f"scene {name}", not problems, "; ".join(problems))
                page.screenshot(path=str(shots / f"{tag}_{key}.png"))
        csp = page.evaluate("window.__csp")
        check(f"console/external/csp {tag}", not errs and not ext and not csp, (errs[:2], ext[:2], csp[:2]))
        ctx.close()


def transitions(browser, url):
    vp = (1920, 1080)
    ctx, page, errs, ext = new_page(browser, vp)
    open_at(page, url, "#s2")
    hit = page.locator("a.hit")
    hit.nth(0).click()
    page.wait_for_timeout(500)
    mid = get(page)
    page.wait_for_timeout(FWD_MS - 500 + 250)
    g = get(page)
    check("click -> mid transition", 0 < mid["p"] < 1, mid["p"])
    check("click -> 1100ms hash/focus/live", g["hash"] == "#s2-b1" and g["p"] == 1 and g["focus"] == "세트 2 · 베어링 1"
          and g["live"] == "세트 2 베어링 1. 상태 위험.", (g["hash"], g["p"], g["focus"], g["live"]))
    page.screenshot(path=str(SHOTS / "trans_after_click.png"))

    page.go_back()
    page.wait_for_timeout(1100)
    g = get(page)
    check("back -> device, focus on bearing", g["hash"] == "#s2" and g["p"] == 0 and g["aria"].startswith("베어링 1 위험")
          and g["live"] == "세트 2 장치 화면.", (g["hash"], g["p"], g["aria"], g["live"]))

    hit.nth(1).click()
    page.wait_for_timeout(400)
    page.go_back()
    page.wait_for_timeout(1300)
    g = get(page)
    check("back during transition", g["hash"] == "#s2" and g["p"] == 0 and g["target"] == 0 and g["aria"].startswith("베어링 2"),
          (g["hash"], g["p"], g["aria"]))

    hit.nth(0).click()
    page.wait_for_timeout(300)
    page.set_viewport_size({"width": 1440, "height": 789})
    page.wait_for_timeout(1200)
    g = get(page)
    cw = page.evaluate("document.getElementById('world')?.getBoundingClientRect().width")
    s = max(0.8, min(1440 / 1440, 789 / 900))
    check("resize during transition", g["p"] == 1 and g["hash"] == "#s2-b1" and abs(cw - 1440 * s) < 2, (g["p"], cw))
    page.screenshot(path=str(SHOTS / "trans_resized.png"))

    page.keyboard.press("Escape")
    page.wait_for_timeout(1100)
    g = get(page)
    check("Esc -> device", g["hash"] == "#s2" and g["p"] == 0, (g["hash"], g["p"]))

    # 세트 단추: 세트를 바꾸되 방문 기록은 늘리지 않는다
    n0 = page.evaluate("history.length")
    page.locator("a.setbtn").nth(2).click()
    page.wait_for_timeout(400)
    g = get(page)
    n1 = page.evaluate("history.length")
    page.locator("a.setbtn").nth(1).click()
    page.wait_for_timeout(400)
    g2 = get(page)
    check("set buttons switch set, no history entry", g["hash"] == "#s3" and g["set"] == "set3" and g2["hash"] == "#s2"
          and g2["set"] == "set2" and n1 == n0, (g["hash"], g2["hash"], n0, n1))

    # 키보드로 열기: 팻말 누름 영역에 초점 → Enter
    hit.nth(2).focus()
    ring = page.evaluate("document.querySelectorAll('.sign')[2].classList.contains('is-focus')")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1300)
    g = get(page)
    check("focus ring + Enter opens", ring and g["hash"] == "#s2-b3" and g["p"] == 1, (ring, g["hash"]))

    # 다른 세트의 베어링 주소: 전환 없이 끝 모습
    page.evaluate("location.hash = '#s1-b3'")
    page.wait_for_timeout(100)
    g = get(page)
    check("address to other set opens at once", g["set"] == "set1" and g["k"] == 2 and g["p"] == 1 and g["focus"] == "세트 1 · 베어링 3",
          (g["set"], g["k"], g["p"], g["focus"]))
    check("transition console/external", not errs and not ext, (errs[:2], ext[:2]))
    ctx.close()

    for h, want in (("#s2-b9", ("#s2", "set2", None, 0)), ("#s3-b3", ("#s3-b3", "set3", 2, 1)), ("#s7", ("#s2", "set2", None, 0)), ("#s1-bx", ("#s1", "set1", None, 0))):
        ctx, page, errs, ext = new_page(browser, vp)
        open_at(page, url, h)
        g = get(page)
        got = (g["hash"], g["set"], g["k"], g["p"])
        check(f"direct open {h}", got == want and not errs, (got, errs[:1]))
        ctx.close()

    ctx, page, errs, ext = new_page(browser, vp, reduced=True)
    open_at(page, url, "#s2")
    page.locator("a.hit").nth(0).click()
    page.wait_for_timeout(80)
    g = get(page)
    ok_open = g["p"] == 1 and g["hash"] == "#s2-b1"
    page.keyboard.press("Escape")
    page.wait_for_timeout(80)
    g2 = get(page)
    page.locator(".device button").first.click()
    page.wait_for_timeout(80)
    g3 = get(page)
    check("reduced motion: instant open/close, replay kept", ok_open and g2["p"] == 0 and g3["playing"], (g["p"], g2["p"], g3["playing"]))
    ctx.close()


COLLECT = """() => {
  window.__seq = [];
  const tick = () => {
    const t = document.querySelectorAll('.sign')[3]?.querySelectorAll('text')[1]?.textContent;
    if (window.__seq.at(-1) !== t) window.__seq.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}"""


def playback(browser, url):
    vp = (1920, 1080)
    ctx, page, errs, ext = new_page(browser, vp)
    open_at(page, url, "#s1")
    # 결정적으로: 모든 기록 번호에서 베어링 4 상태
    seq = page.evaluate("""() => { const out = []; for (let i = 1700; i < 2156; i++) { window.__twin.seek(i);
      const s = window.__twin.get().states[3]; if (out.at(-1)?.[1] !== s) out.push([i, s]); } window.__twin.end(); return out; }""")
    check("s1 b4 seek: risk on then back to warn", seq[0][1] == "warn" and any(s == "risk" for _, s in seq) and seq[-1][1] == "warn"
          and [1802, "risk"] in seq and [1805, "warn"] in seq, seq)
    page.evaluate(COLLECT)
    page.locator(".device button").first.click()
    t0 = time.time()
    page.wait_for_timeout(500)
    while get(page)["playing"] and time.time() - t0 < 40:
        page.wait_for_timeout(250)
    sq = page.evaluate("window.__seq")
    g = get(page)
    last_risk = max((j for j, w in enumerate(sq) if w == "위험"), default=-1)
    check("s1 b4 playback: 위험 seen, ends 주의", last_risk >= 0 and sq[-1] == "주의" and "주의" in sq[last_risk:], sq)
    check("playback end: live + end state", g["live"] == "기록 끝." and not g["playing"] and g["i"] == 2155, (g["live"], g["i"]))
    page.screenshot(path=str(SHOTS / "play_s1_end.png"))
    ctx.close()

    ctx, page, errs, ext = new_page(browser, vp)
    open_at(page, url, "#s2")
    g = get(page)
    check("s2 end: only bearing 1 risk (spreading light)", g["states"] == ["risk", "warn", "warn", "warn"], g["states"])
    open_at(page, url, "#s2-b1")
    rows = page.evaluate("""() => [972, 973, 974, 975].map((i) => { window.__twin.seek(i);
      const svg = document.querySelector('.row.curve > svg').innerHTML;
      const feel = [...document.querySelectorAll('.state .nums > *')][1].textContent.trim();
      return [i, feel, svg.includes('체감 경보'), document.querySelector('.state .word').textContent]; })""")
    want = [[972, "체감 경보 꺼짐", False, "주의"], [973, "체감 경보 꺼짐", False, "주의"], [974, "체감 경보 꺼짐", False, "주의"],
            [975, "체감 경보 0.33시간째", True, "위험"]]
    check("s2 i=972..975: band and number change in the same frame at 975", rows == want, rows)
    page.evaluate("window.__twin.seek(975)")
    page.screenshot(path=str(SHOTS / "s2_b1_i975.png"))
    page.evaluate("window.__twin.seek(500)")
    vis = page.evaluate("getComputedStyle(document.querySelector('.row.judge')).visibility")
    check("judge hidden before record end", vis == "hidden", vis)
    page.screenshot(path=str(SHOTS / "s2_b1_i500.png"))
    check("playback console/external", not errs and not ext, (errs[:2], ext[:2]))
    ctx.close()


def main():
    global SHOTS
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", default=str(ROOT / "dist" / "twin.html"))
    ap.add_argument("--shots", default=str(ROOT / "verify" / "shots"))
    ap.add_argument("--skip-play", action="store_true")
    a = ap.parse_args()
    SHOTS = Path(a.shots)
    SHOTS.mkdir(parents=True, exist_ok=True)
    url = Path(a.html).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        scenes(browser, url, SHOTS)
        transitions(browser, url)
        if not a.skip_play:
            playback(browser, url)
        browser.close()
    print(f"RESULT {sum(results)}/{len(results)}")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
