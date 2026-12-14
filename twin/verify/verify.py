"""dist/twin.html 헤드리스 검사.

py -3 verify/verify.py [--html 파일] [--shots 폴더] [--skip-play]
3 뷰포트 x 8 장면을 ?freeze=1 로 열어 콘솔 오류·외부 요청·글자 넘침·겹침·글자 크기·장면별 내용을 본다.
이어 줄인 움직임, 세트 전환, 세트 1 실시간 재생(약 100초)을 본다. 검사마다 PASS/FAIL 한 줄, 마지막 줄 RESULT.
data/twin_data.json(진짜 데이터)로 빌드한 화면을 기준으로 한다.
"""
import argparse
import io
import json
import sys
import time
from pathlib import Path

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCENES = ["s1-open", "s1-gap", "s1-b4-on", "s1-b4-off", "s1-end", "s2-end", "s3-4448", "s3-end"]
ENDS = {"s1-end", "s2-end", "s3-end"}
VIEWPORTS = [(1920, 1080), (1920, 945), (1440, 810)]
LOCAL = ("file:", "data:", "blob:", "about:")
TOKENS = {"board": "#F3F2EF", "panel": "#FFFFFF", "text": "#1A1C20", "text2": "#454A52", "muted": "#5C626B", "alarm": "#F0A43A"}
PINS = {"s1-end": ["10.5시간 전(운전 3.61)"], "s2-end": ["1.33시간 전", "0.67시간 전"], "s3-end": ["4.00시간 전"]}
RINGS = {"s1-end": ["", "", "solid", ""], "s2-end": ["solid", "", "", "dashed"], "s3-end": ["", "", "solid", ""]}
CARD = {
    "s1-end": ["세트 1 종료 정리", "베어링 3 · 고장(시험 뒤 확인)", "ch6  2배 경보 종료 10.5시간 전부터 유지(운전 3.61시간)",
               "센서만 알던 기간 1.67시간(속도 RMS 통계 경보 기준)", "ch5  2배 경보 종료 0.44시간 전, 잘린 파일에서 켜짐",
               "베어링 4 · 고장(시험 뒤 확인)", "종료 때 켜진 경보 없음(ch8 2배 경보 4번 켜졌다 꺼짐)", "건강한 베어링",
               "끝까지 유지된 통계 경보 없음", "보고서 판정 · 손으로 느낄 만한 변화가 있었나", "베어링 3  ch6 있었다 · ch5 없었다",
               "베어링 4  없었다", "가속도 RMS 로 재면 모두 없었다"],
    "s2-end": ["세트 2 종료 정리", "베어링 1 · 고장(시험 뒤 확인)", "ch1  2배 경보 종료 1.33시간 전부터 유지",
               "센서만 알던 기간 0.67시간(속도 RMS 통계 경보 기준)", "건강한 베어링", "ch4(베어링 4) 통계 경보 종료 0.67시간 전부터 유지",
               "보고서 판정 · 손으로 느낄 만한 변화가 있었나", "베어링 1  갈림(10조합 중 6조합에서 있었다)", "가속도 RMS 로 재면 없었다"],
    "s3-end": ["세트 3 종료 정리", "베어링 3 · 고장(시험 뒤 확인)", "ch3  2배 경보 종료 4.00시간 전부터 유지",
               "센서만 알던 기간 19.5시간(속도 RMS 통계 경보 기준)", "건강한 베어링", "끝까지 유지된 통계 경보 없음",
               "보고서 판정 · 손으로 느낄 만한 변화가 있었나", "베어링 3  갈림(10조합 중 7조합에서 있었다)", "가속도 RMS 로 재면 없었다"],
}

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'} {name}{' ' + str(detail) if detail != '' else ''}")


INIT = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
window.__stops = []; window.__early = 0;
document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => {
  const s = document.body.dataset.stop;
  if (s) window.__stops.push(s);
  const st = window.__twin && window.__twin.state();
  if (st && !st.ended && (document.querySelector('.card .cl') || document.querySelector('.pin'))) window.__early++;
}).observe(document.body, { attributes: true, subtree: true, childList: true }));
"""

# 장면 하나의 DOM 측정. 상자는 client px.
MEASURE = """() => {
  const R = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const TEXT = '.title,.period,.setbtn span,.pill,.wname,.wtag,.lrow .ltext,.lrow .tag,.cl,.l1,.l2,.l3,.tag,.past,.flash,.num,.bname,.pfailed,.tl-label,.speed,.remain,.howto';
  const areas = { head: '.head', world: '.world', panel: '.panel', axis: '.axis', controls: '.controls' };
  const areaRect = {};
  for (const [k, sel] of Object.entries(areas)) areaRect[k] = R(document.querySelector(sel));
  const out = { overflow: [], outside: [], fonts: [], overlaps: [] };
  for (const el of document.querySelectorAll(TEXT)) {
    if (!vis(el) || !el.textContent.trim()) continue;
    const name = (el.className + ':' + el.textContent).slice(0, 60);
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) out.overflow.push(name);
    out.fonts.push(parseFloat(getComputedStyle(el).fontSize));
    const area = Object.entries(areas).find(([, sel]) => el.closest(sel));
    if (area) {
      const a = areaRect[area[0]]; const r = R(el);
      if (r[0] < a[0] - 1 || r[1] < a[1] - 1 || r[2] > a[2] + 1 || r[3] > a[3] + 1) out.outside.push(area[0] + ' ' + name);
    }
  }
  const boxes = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((el) => ({ n: (el.className + ':' + el.textContent).slice(0, 40), r: R(el) }));
  const hit = (a, b) => a.r[0] < b.r[2] - 0.5 && b.r[0] < a.r[2] - 0.5 && a.r[1] < b.r[3] - 0.5 && b.r[1] < a.r[3] - 0.5;
  const pairs = (xs, ys) => { for (const a of xs) for (const b of ys) if (a !== b && hit(a, b)) out.overlaps.push(a.n + ' | ' + b.n); };
  const names = boxes('.wname');
  const others = boxes('.pill, .card:not([hidden]), .legend');
  const world = names.concat(boxes('.wtag'));
  for (let i = 0; i < world.length; i++) for (let j = i + 1; j < world.length; j++) if (hit(world[i], world[j])) out.overlaps.push(world[i].n + ' | ' + world[j].n);
  pairs(names, others);
  pairs(boxes('.card:not([hidden])'), boxes('.legend'));
  const tl = boxes('.tl-pin, .tl-max, .tl-mark, .tl-tick, .tl-name, .tl-key');
  for (let i = 0; i < tl.length; i++) for (let j = i + 1; j < tl.length; j++) if (hit(tl[i], tl[j])) out.overlaps.push(tl[i].n + ' | ' + tl[j].n);
  const card = document.querySelector('.card:not([hidden])');
  const wr = R(document.querySelector('.world'));
  const k = (wr[2] - wr[0]) / 1160;
  const cut = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const xywh = (s) => { const [x, y, w, h] = s.split(',').map(Number); return [x, y, x + w, y + h]; };
  const lg = R(document.querySelector('.legend'));
  out.housingOnCard = [];
  out.housingOnLegend = [];
  out.ringBad = [];
  out.nameRule = [];
  out.failedHidden = [];
  out.rings = [...document.querySelectorAll('.wname')].map((el) => el.dataset.ring);
  for (const el of document.querySelectorAll('.wname')) {
    const nm = el.firstChild.textContent;
    const failed = !!el.querySelector('.wfailed').textContent;
    const hb = xywh(el.dataset.bbox);
    if (failed && card && cut(hb, R(card))) out.housingOnCard.push(nm);
    if (failed && cut(hb, lg)) out.housingOnLegend.push(nm);
    if (failed && getComputedStyle(el).visibility === 'hidden') out.failedHidden.push(nm);
    // 이름표는 영역 밖이거나 카드(+16px)에 걸릴 때만, 그리고 그때는 반드시 숨는다.
    const r = R(el);
    const pad = 16 * k;
    const need = r[0] < wr[0] || r[1] < wr[1] || r[2] > wr[2] || r[3] > wr[3]
      || (!!card && cut(r, [R(card)[0] - pad, R(card)[1] - pad, R(card)[2] + pad, R(card)[3] + pad]));
    if (need !== (getComputedStyle(el).visibility === 'hidden')) out.nameRule.push(nm + (need ? ' shown' : ' hidden'));
    if (el.dataset.ring) {
      const rb = xywh(el.dataset.ringbox);
      const m = 16 * k;
      if (rb[0] < wr[0] + m || rb[1] < wr[1] + m || rb[2] > wr[2] - m || rb[3] > wr[3] - m) out.ringBad.push(nm + ' edge');
      if (card && cut(rb, R(card))) out.ringBad.push(nm + ' card');
      if (cut(rb, lg)) out.ringBad.push(nm + ' legend');
    }
  }
  out.ringkeys = [...document.querySelectorAll('.legend .ringkey')].map((e) => [getComputedStyle(e).borderTopStyle, e.nextElementSibling.dataset.kind]);
  const ax = R(document.querySelector('.axis'));
  out.keys = [...document.querySelectorAll('.tl-key')].map((e) => [e.textContent, Math.round((R(e)[1] - ax[1]) / k)]);
  out.cardLines = [...document.querySelectorAll('.card .cl')].map((e) => e.textContent);
  out.pins = [...document.querySelectorAll('.tl-pin')].map((e) => e.textContent);
  out.pinLines = document.querySelectorAll('.pin').length;
  const pill = document.querySelector('.pill'); const pr = R(pill);
  const top = document.elementFromPoint((pr[0] + pr[2]) / 2, (pr[1] + pr[3]) / 2);
  out.pillOk = vis(pill) && pr[0] >= 0 && pr[1] >= 0 && pr[2] <= innerWidth && pr[3] <= innerHeight && (top === pill || pill.contains(top));
  out.taps = ['.setbtn', '.playbtn', '.handle'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.width, r.height]; });
  out.blocks = [...document.querySelectorAll('.blk')].map((b) => ({ ch: b.dataset.ch, num: b.querySelector('.num').textContent,
    l3: b.querySelector('.l3').textContent, tags: [...b.querySelectorAll('.l3 .tag')].map((t) => t.dataset.kind) }));
  out.b4full = document.querySelectorAll('rect.bar[data-ch="8"][data-kind="r2"][data-panel="full"]').length;
  out.clipRows = [...new Set([...document.querySelectorAll('rect.clipband')].map((r) => r.dataset.row))];
  const lines = [...document.querySelectorAll('.card .cl')];
  out.judgeStyle = lines.length > 1 ? [lines.at(-1), lines.at(-2)].map((e) => { const s = getComputedStyle(e); return [s.fontSize, s.fontWeight, s.color].join(' '); }) : [];
  const on = document.querySelector('.setbtn[aria-checked="true"]');
  out.checked = document.querySelectorAll('.setbtn[aria-checked="true"]').length;
  out.underline = on ? getComputedStyle(on, '::after').height : '';
  const sq = document.querySelector('.legend .tag.sq'); const rd = document.querySelector('.legend .tag.rd');
  out.radius = [getComputedStyle(sq).borderTopLeftRadius, getComputedStyle(rd).borderTopLeftRadius];
  out.dash = [...document.querySelectorAll('path.series')].filter((p) => Number(p.dataset.ch) % 2 === 0).map((p) => p.getAttribute('stroke-dasharray'));
  const bd = document.getElementById('board');
  const v = (k) => getComputedStyle(bd).getPropertyValue('--' + k).trim().toUpperCase();
  out.tokens = { board: v('board'), panel: v('panel'), text: v('text'), text2: v('text2'), muted: v('muted'), alarm: v('alarm') };
  const num = document.querySelector('.num:not(.none)');
  out.numColor = num ? getComputedStyle(num).color : 'rgb(26, 28, 32)';
  out.b4ring = (document.querySelectorAll('.wname')[3] || {}).dataset?.ringbox || '';
  out.worldRect = R(document.querySelector('.world'));
  return out;
}"""


def wait_ready(page, timeout=20):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if page.evaluate("document.body.dataset.ready") == "1":
            return True
        page.wait_for_timeout(50)
    return False


def watch(page):
    errs, ext = [], []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("request", lambda r: None if r.url.startswith(LOCAL) else ext.append(r.url))
    page.add_init_script(INIT)
    return errs, ext


def png(page, clip=None):
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")


def scenes(browser, url, shots):
    for vw, vh in VIEWPORTS:
        ctx = browser.new_context(viewport={"width": vw, "height": vh})
        page = ctx.new_page()
        errs, ext = watch(page)
        tag = f"{vw}x{vh}"
        for sc in SCENES:
            page.goto(f"{url}?scene={sc}&freeze=1")
            ok = wait_ready(page)
            m = page.evaluate(MEASURE)
            img = png(page)
            if shots:
                img.save(shots / f"{tag}_{sc}.png")
            p = f"{tag} {sc}"
            check(f"{p} ready", ok)
            check(f"{p} overflow", not m["overflow"], m["overflow"][:3])
            check(f"{p} in-area", not m["outside"], m["outside"][:3])
            check(f"{p} overlap", not m["overlaps"], m["overlaps"][:3])
            check(f"{p} pill", m["pillOk"])
            low = 12 if vw == 1440 else 16 if (vw, vh) == (1920, 1080) else 0
            check(f"{p} font>={low}", min(m["fonts"]) >= low - 0.01, min(m["fonts"]))
            if vw == 1440:
                check(f"{p} tap>=33", all(w >= 33 and h >= 33 for w, h in m["taps"]), m["taps"])
            if vh == 945:
                band = img.crop((0, 0, 120, vh))
                check(f"{p} side band one colour", len(band.getcolors(1 << 16) or [0, 0]) == 1)
            check(f"{p} name hidden only when off-area or on card", not m["nameRule"], m["nameRule"])
            if sc in ENDS:
                check(f"{p} pins", m["pins"] == PINS[sc] and m["pinLines"] == len(PINS[sc]), m["pins"])
                check(f"{p} card text", m["cardLines"] == CARD[sc], [a for a, b in zip(m["cardLines"], CARD[sc]) if a != b][:2] or len(m["cardLines"]))
                check(f"{p} judge style = line above", len(set(m["judgeStyle"])) == 1, m["judgeStyle"])
                check(f"{p} housing clear of card", not m["housingOnCard"], m["housingOnCard"])
                check(f"{p} failed housing clear of legend", not m["housingOnLegend"], m["housingOnLegend"])
                check(f"{p} failed name shown", not m["failedHidden"], m["failedHidden"])
                check(f"{p} rings", m["rings"] == RINGS[sc], m["rings"])
                check(f"{p} rings inside world, clear of card/legend", not m["ringBad"], m["ringBad"])
            else:
                check(f"{p} no card/pin", not m["cardLines"] and m["pinLines"] == 0)
            check(f"{p} rings inside world", not m["ringBad"], m["ringBad"])
            check(f"{p} line key once below rows", m["keys"] == ([["홀수", 300], ["짝수", 300]] if sc.startswith("s1") else []), m["keys"])
            if (vw, vh) != (1920, 1080):
                continue
            check(f"{p} radiogroup", m["checked"] == 1 and m["underline"] == "3px", m["underline"])
            check(f"{p} tag radius differs", m["radius"][0] != m["radius"][1], m["radius"])
            check(f"{p} legend ring keys", m["ringkeys"] == [["solid", "r2"], ["dashed", "s5"]], m["ringkeys"])
            check(f"{p} tokens", m["tokens"] == TOKENS and m["numColor"] == "rgb(26, 28, 32)", m["tokens"])
            if sc.startswith("s1"):
                check(f"{p} even channel dashed", m["dash"] and all(d == "4 3" for d in m["dash"]))
            if sc == "s1-gap":
                check(f"{p} 8 blocks no record", [b["num"] for b in m["blocks"]] == ["기록 없음"] * 8)
            if sc == "s1-b4-off":
                ch8 = next(b for b in m["blocks"] if b["ch"] == "8")
                check(f"{p} B4 2x bars 4", m["b4full"] == 4, m["b4full"])
                check(f"{p} ch8 tags", ch8["tags"] == ["s5"] and "지난 2배 4번" in ch8["l3"], ch8)
            if sc == "s3-end":
                check(f"{p} clip band only B3", m["clipRows"] == ["2"], m["clipRows"])
            if sc == "s1-b4-on":
                wr = m["worldRect"]
                clip = {"x": wr[0], "y": wr[1], "width": wr[2] - wr[0], "height": wr[3] - wr[1]}
                with_ring = png(page, clip)
                page.evaluate("__twin.ringsOff(true)")
                page.wait_for_timeout(100)
                no_ring = png(page, clip)
                page.evaluate("__twin.ringsOff(false)")
                diff = ImageChops.difference(with_ring, no_ring).getbbox()
                x, y, w, h = map(float, m["b4ring"].split(","))
                box = (x - wr[0] - 3, y - wr[1] - 3, x - wr[0] + w + 3, y - wr[1] + h + 3)
                inside = diff is not None and diff[0] >= box[0] and diff[1] >= box[1] and diff[2] <= box[2] and diff[3] <= box[3]
                check(f"{p} B4 ring drawn inside its projected box only", inside, f"diff={diff} box={tuple(round(v) for v in box)}")
                # 눕힌 고리는 가로로 길고, 투영 상자 폭을 거의 다 채운다(세운 고리면 세로로 길다).
                dw, dh = (diff[2] - diff[0], diff[3] - diff[1]) if diff else (0, 1)
                check(f"{p} B4 ring lies flat", dw / dh > 1.5 and dw >= 0.9 * w, f"w={dw} h={dh} box w={w:.0f}")
        check(f"{tag} console errors 0", not errs, errs[:3])
        check(f"{tag} external requests 0", not ext and page.evaluate("window.__csp.length") == 0, ext[:3])
        ctx.close()


def reduced(browser, url):
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080})
    page = ctx.new_page()
    page.goto(f"{url}?scene=s1-end&freeze=1")
    wait_ready(page)
    page.wait_for_timeout(200)
    a = png(page)
    ctx.close()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, reduced_motion="reduce")
    page = ctx.new_page()
    page.goto(f"{url}?scene=s1-end")
    wait_ready(page)
    page.wait_for_timeout(200)
    b = png(page)
    ctx.close()
    check("reduced motion = freeze", ImageChops.difference(a, b).getbbox() is None, ImageChops.difference(a, b).getbbox())


def switching(browser, url):
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080})
    page = ctx.new_page()
    errs, _ = watch(page)
    page.goto(f"{url}?scene=s1-open")
    wait_ready(page)
    page.click(".playbtn")
    page.wait_for_timeout(500)
    page.keyboard.press("2")
    page.wait_for_timeout(100)
    got = page.evaluate("""() => [document.querySelector('.playbtn').dataset.mode, document.querySelector('.handle').getAttribute('aria-valuenow'),
      document.querySelector('.title').textContent, location.search]""")
    check("switch while playing", got[0] == "play" and got[1] == "0" and got[2].startswith("세트 2") and "set=2" in got[3] and "scene" not in got[3], got)
    page.goto(f"{url}?scene=s1-end&freeze=1")
    wait_ready(page)
    page.keyboard.press("3")
    page.wait_for_timeout(100)
    got = page.evaluate("[document.querySelectorAll('.card .cl').length, document.querySelectorAll('.pin').length]")
    check("switch from end clears card/pins", got == [0, 0], got)
    page.goto(f"{url}?scene=s1-open&freeze=1")
    wait_ready(page)
    r = page.evaluate("(() => { const r = document.querySelector('.axis').getBoundingClientRect(); return [r.left, r.top, r.width]; })()")
    k = r[2] / 1824
    page.mouse.move(r[0] + 300 * k, r[1] + 100 * k)
    page.mouse.down()
    page.mouse.move(r[0] + 700 * k, r[1] + 100 * k, steps=5)
    mid = page.evaluate("document.querySelector('.handle').getAttribute('aria-valuenow')")
    page.keyboard.press("2")
    page.mouse.move(r[0] + 900 * k, r[1] + 100 * k, steps=3)
    page.mouse.up()
    got = page.evaluate("document.querySelector('.handle').getAttribute('aria-valuenow')")
    check("drag then switch keeps 0", mid != "0" and got == "0", f"mid={mid} after={got}")
    page.keyboard.press("End")
    page.wait_for_timeout(50)
    end = page.evaluate("[document.querySelector('.playbtn').dataset.mode, document.querySelector('.remain').textContent, document.querySelectorAll('.card .cl').length > 0]")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(50)
    back = page.evaluate("[document.querySelector('.playbtn').dataset.mode, document.querySelectorAll('.card .cl').length]")
    check("End -> end state, Left -> leaves it", end == ["restart", "종료", True] and back == ["play", 0], f"{end} {back}")
    check("switching console errors 0", not errs, errs[:3])
    ctx.close()


def playback(browser, url):
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080})
    page = ctx.new_page()
    errs, _ = watch(page)
    page.goto(f"{url}?scene=s1-open")
    wait_ready(page)
    page.click(".playbtn")
    t0 = time.time()
    ended = False
    while time.time() - t0 < 120:
        page.wait_for_timeout(500)
        if page.evaluate("document.querySelector('.playbtn').dataset.mode") == "restart":
            ended = True
            break
    stops = page.evaluate("[...new Set(window.__stops)]")
    items = [it for s in stops for it in s.split(",")]
    alarms = [it for it in items if not it.startswith("gap")]
    gaps = [it for it in items if it.startswith("gap")]
    b4 = [it.split(":")[0] for it in alarms if it.split(":")[1] == "8" and it.startswith("r2")]
    check("play reaches end within 120s", ended, f"{time.time() - t0:.0f}s")
    check("play alarm stops 13, B4 on/off x4 in order", len(alarms) == 13 and b4 == ["r2-on", "r2-off"] * 4, f"{len(alarms)} {b4}")
    data = json.loads((ROOT / "data" / "twin_data.json").read_text(encoding="utf-8"))
    short = {g["after"] for g in data["sets"]["set1"]["gaps"] if g["real_h"] < 6}
    check("play gap stops 11, none under 6h", len(gaps) == 11 and not any(int(g.split(":")[2]) in short for g in gaps), len(gaps))
    ch5 = page.evaluate("[...document.querySelectorAll('.blk[data-ch=\"5\"] .l3 .tag')].map((t) => t.dataset.kind)")
    check("play end ch5 has 2x tag", "r2" in ch5, ch5)
    check("play no card/pin before end", page.evaluate("window.__early") == 0)
    check("play console errors 0", not errs, errs[:3])
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", default=str(ROOT / "dist" / "twin.html"))
    ap.add_argument("--shots", default=str(ROOT / "verify" / "shots"))
    ap.add_argument("--skip-play", action="store_true")
    a = ap.parse_args()
    shots = Path(a.shots)
    shots.mkdir(parents=True, exist_ok=True)
    url = Path(a.html).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        scenes(browser, url, shots)
        reduced(browser, url)
        switching(browser, url)
        if not a.skip_play:
            playback(browser, url)
        browser.close()
    print(f"RESULT {sum(results)}/{len(results)}")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
