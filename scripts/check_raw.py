"""IMS 베어링 원자료 구조 세기. 읽기만 한다.
사용: python -I check_raw.py <raw_dir>   (raw_dir 아래 set1, set2, set3 폴더를 센다)
"""
import sys, os, re, collections
from datetime import datetime
import statistics as st

sys.stdout.reconfigure(encoding="utf-8")
raw = sys.argv[1]
NAME = re.compile(r"^(\d{4})\.(\d{2})\.(\d{2})\.(\d{2})\.(\d{2})\.(\d{2})$")
NUMCHARS = b"0123456789.-+eE"

for s in ("set1", "set2", "set3"):
    root = os.path.join(raw, s)
    print(f"\n===== {s} =====")
    if not os.path.isdir(root):
        print("폴더 없음"); continue
    files, other = [], []
    for d, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(d, f)
            (files if NAME.match(f) else other).append(p)
    dirs = collections.Counter(os.path.relpath(os.path.dirname(p), root) for p in files)
    print("데이터 파일 폴더:", dict(dirs))
    print("이름 형식 밖 파일:", len(other), [os.path.relpath(p, root) for p in other[:10]])
    if not files:
        print("이름이 기록 시각(2003.10.22.12.06.24 꼴)인 파일이 없다. 푼 폴더가 맞는지 확인한다."); continue
    files.sort(key=os.path.basename)
    ts = [datetime(*map(int, NAME.match(os.path.basename(p)).groups())) for p in files]
    assert ts == sorted(ts), "이름 순서와 시각 순서가 다르다"
    n = len(files)
    sizes = [os.path.getsize(p) for p in files]
    print(f"파일 수: {n}  첫: {os.path.basename(files[0])}  마지막: {os.path.basename(files[-1])}")
    print(f"전체 용량: {sum(sizes):,} B ({sum(sizes)/1e9:.3f} GB)  파일 크기 min/median/max: {min(sizes):,}/{int(st.median(sizes)):,}/{max(sizes):,}")
    print("중복 시각:", n - len(set(ts)))

    # 파일 내용: 행 수, 열 수, 구분자, 숫자 외 문자
    rows, cols, delims, bad, flat = collections.Counter(), collections.Counter(), collections.Counter(), [], []
    for p in files:
        b = open(p, "rb").read()
        name = os.path.basename(p)
        if not b:
            bad.append((name, "빈 파일")); continue
        lines = b.rstrip(b"\r\n").split(b"\n")
        nl = len(lines)
        first = lines[0].strip()
        if b"\t" in first: dl = "tab"
        elif b"," in first: dl = "comma"
        else: dl = "space"
        sep = {"tab": b"\t", "comma": b",", "space": None}[dl]
        nc = len(first.split(sep))
        # 모든 행의 열 수가 같은지: 구분자 총수로 확인 (tab일 때), 아니면 행별로
        if sep == b"\t":
            ok_cols = b.count(b"\t") == nl * (nc - 1)
        else:
            ok_cols = all(len(l.split(sep)) == nc for l in lines)
        junk = b.translate(None, NUMCHARS + b"\t \r\n,")
        rows[nl] += 1; cols[nc] += 1; delims[dl] += 1
        if not ok_cols: bad.append((name, "행마다 열 수가 다름"))
        if junk: bad.append((name, f"숫자 외 문자 {junk[:20]!r}"))
        if b.count(b"\r"): delims["CRLF"] += 1
        if not b.endswith(b"\n"): bad.append((name, "마지막 줄바꿈 없음"))
        if len(set(lines)) < 100: flat.append(name)  # 20,480행 중 서로 다른 행이 100개 미만이면 거의 상수(센서 신호 없음 의심)
    print("구분자(파일 수):", dict(delims))
    print("파일당 행 수(값: 파일 수):", dict(rows))
    print("열 수(값: 파일 수):", dict(cols))
    print("크기 분포 상위(크기: 파일 수):", collections.Counter(sizes).most_common(3), " 서로 다른 크기 개수:", len(set(sizes)))
    print("이상 파일:", len(bad))
    for x in bad[:30]: print("  ", x)
    names = [os.path.basename(p) for p in files]
    print(f"거의 상수 파일(서로 다른 행 <100): {len(flat)}개", [(names.index(f) + 1, f) for f in flat[:10]], "..." if len(flat) > 10 else "")

    # 표본: 첫·가운데·마지막 파일 앞 2줄
    for p in (files[0], files[n // 2], files[-1]):
        with open(p, "rb") as fh:
            print("  표본", os.path.basename(p), [fh.readline()[:120] for _ in range(2)])

    # 시각 간격
    dt = [(ts[i + 1] - ts[i]).total_seconds() / 60 for i in range(n - 1)]
    c = collections.Counter(round(x, 1) for x in dt)
    print("간격(분) 상위:", c.most_common(6))
    mode = c.most_common(1)[0][0]
    gaps = [(i, x) for i, x in enumerate(dt) if x > mode * 1.5]
    print(f"정상 간격 {mode}분의 1.5배 넘는 틈: {len(gaps)}개, 합계 {sum(x for _, x in gaps)/60:.1f}시간")
    for i, x in gaps:
        print(f"   {i+1}번째 {os.path.basename(files[i])} -> {i+2}번째 {os.path.basename(files[i+1])}  {x:.1f}분 ({x/60:.2f}시간)")
    short = [(i, x) for i, x in enumerate(dt) if x < mode * 0.9]
    print(f"정상 간격보다 짧은 간격: {len(short)}개")
    runs = []  # 연속된 짧은 간격을 (시작 파일 번호, 끝 파일 번호, 개수)로 묶는다
    for i, x in short:
        if runs and runs[-1][1] == i + 1: runs[-1] = (runs[-1][0], i + 2, runs[-1][2] + 1)
        else: runs.append((i + 1, i + 2, 1))
    for a, z, k in runs:
        print(f"   {a}~{z}번째 파일 ({names[a-1]} ~ {names[z-1]}): 짧은 간격 {k}개, 값 {sorted(set(round(dt[j], 1) for j in range(a - 1, z - 1)))}")
    span = (ts[-1] - ts[0]).total_seconds() / 86400
    print(f"첫~마지막 {span:.2f}일")
    if s == "set3":
        print(f"Set3 4,448번째 파일: {os.path.basename(files[4447]) if n >= 4448 else '없음'}  (Readme 종료 2004-04-04 19:01:57)")
        idx = [i for i, t in enumerate(ts) if t <= datetime(2004, 4, 4, 19, 1, 57)]
        print(f"Readme 종료 시각 이하 파일 수: {len(idx)}")
