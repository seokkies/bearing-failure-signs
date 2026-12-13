"""Export the data the 3D view reads: velocity RMS ratio per file, alarm episodes, gaps, clipped files.

Usage:
    python twin/export/export.py FILE_STATS_CSV OUT_DIR [OUT_JSON]

OUT_DIR is the folder where alarms.py and verdict.py wrote alarm_runs.csv, file_timeline.csv
and verdict.csv. OUT_JSON defaults to twin/data/twin_data.json, in which case twin/data/READY
is written too. Nothing is written unless every self-check passes (exit code 1 otherwise).

The alarm rules are not rewritten here: load, timeline and episodes come from alarms.py and
the clipped-file rule from verdict.py.
"""
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import alarms  # noqa: E402
from verdict import CLIP_LAST, CLIP_PEAK  # noqa: E402

IND = "vel_rms_mmps_fs20480"
BASE = (12, 36)
SCALE = 100
SIGMA_K = 5
RATIO_K = 2
GAP_S = alarms.GAP_MIN * 60
CHANNELS = {"set1": 8, "set2": 4, "set3": 4}
# set 1 has two accelerometers per bearing (dataset readme)
BEARING_CH = {"set1": [[1, 2], [3, 4], [5, 6], [7, 8]], "set2": [[1], [2], [3], [4]], "set3": [[1], [2], [3], [4]]}
# file number (1-based) after which the README reads set 3 differently; shown as a dotted line
MARKS = {"set3": [4448]}

# expected values the self-check holds the export to
N_FILES = {"set1": 2156, "set2": 982, "set3": 6323}
FLAT = {"set2": [983, 984], "set3": [6324]}
OP_END = {"set1": 345.27, "set2": 163.5, "set3": 1053.22}
N_GAPS = {"set1": (24, 11), "set2": (0, 0), "set3": (4, 2)}
N_CLIP = {("set1", 5): 3, ("set1", 6): 1, ("set2", 1): 2, ("set3", 3): 4}
CLIP_FROM = {"set1": 2152, "set2": 975, "set3": 6316}
JUDGE = {  # (set, ch): r2_held_h, r2_held_op_h, clipped, s5_held_h, sensor_only_h, verdict, n_yes, verdict_acc
    ("set1", 5): (0.4431, 0.4431, True, 11.7067, None, "no", 0, "no"),
    ("set1", 6): (10.54, 3.6097, False, 12.2067, 1.6667, "yes", 10, "no"),
    ("set1", 7): (None, None, False, None, None, "no", 0, "no"),
    ("set1", 8): (None, None, False, None, None, "no", 0, "no"),
    ("set2", 1): (1.3333, 1.3333, False, 2.0, 0.6667, "split", 6, "no"),
    ("set3", 3): (4.0, 4.0, False, 23.5, 19.5, "split", 7, "no"),
}
HEALTHY_S5 = {"set1": None, "set2": {"ch": 4, "h": 0.6667}, "set3": None}

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'} {name} {detail}".rstrip())


def sha(path):
    return "sha256:" + hashlib.sha256(Path(path).read_bytes()).hexdigest()


def r4(x):
    return None if x is None else round(float(x), 4)


def iso(t):
    return pd.Timestamp(t).strftime("%Y-%m-%dT%H:%M:%S")


def export_set(s, g):
    files = g.drop_duplicates("idx")[["idx", "file", "time"]].reset_index(drop=True)
    n = len(files)
    assert (files["idx"].to_numpy() == np.arange(1, n + 1)).all(), (s, "idx is not 1..n")
    t = files["time"].to_numpy()
    seg, span, op_h = alarms.timeline(t)
    t_end, op_end = t[-1], op_h[-1]
    dt = (np.diff(t) / np.timedelta64(1, "s")).astype(int)
    base = (op_h >= BASE[0]) & (op_h < BASE[1])
    failed = {c for cs in alarms.FAILED[s].values() for c in cs}
    raw, chans = {}, {}
    for ch, gc in g.groupby("ch"):
        gc = gc.reset_index(drop=True)
        v = gc[IND].to_numpy()
        med = np.median(v[base])
        x = np.log(v)
        lmed = np.median(x[base])
        sd = 1.4826 * np.median(np.abs(x[base] - lmed))
        ex = {"r2": v >= RATIO_K * med, "s5": x > lmed + SIGMA_K * sd}
        ep = {k: alarms.episodes(e, seg, span) for k, e in ex.items()}
        ratio = np.floor(v / med * SCALE).astype(int)
        peak = gc["peak"].to_numpy()
        clip = [int(i) for i in range(n - CLIP_LAST, n) if peak[i] >= CLIP_PEAK]
        raw[int(ch)] = dict(v=v, med=med, ep=ep)
        chans[int(ch)] = dict(ratio=ratio, max=int(ratio.max()),
                              sigma_thr=int(round(math.exp(lmed + SIGMA_K * sd) / med * SCALE)),
                              clip=clip, ep=ep)
    clips = [i for c in chans.values() for i in c["clip"]]
    clip_from = min(clips) if clips else None
    hours = lambda i: (t_end - t[i]) / np.timedelta64(1, "h")
    out_ch, unrounded = {}, {}
    for ch, c in chans.items():
        held = {}
        for k, ep in c["ep"].items():
            if ep and ep[-1][1] is None:
                i = int(ep[-1][0])
                unrounded[(ch, k)] = (t[i], hours(i), op_end - op_h[i])
                held[k] = {"i": i, "time": iso(t[i]), "h": r4(hours(i)), "op_h": r4(op_end - op_h[i])}
                if k == "r2":
                    held[k]["clipped"] = clip_from is not None and i >= clip_from
            else:
                held[k] = None
        out_ch[str(ch)] = {
            "ratio": c["ratio"].tolist(), "max": c["max"], "sigma_thr": c["sigma_thr"], "clip": c["clip"],
            "ep": {k: [[int(a), None if b is None else int(b)] for a, b in ep] for k, ep in c["ep"].items()},
            "held": held,
        }
    healthy = [(out_ch[str(c)]["held"]["s5"]["h"], c) for c in chans
               if c not in failed and out_ch[str(c)]["held"]["s5"]]
    h, hc = max(healthy) if healthy else (None, None)
    marks = [{"kind": "file", "i": m - 1, "file": files["file"][m - 1], "label": f"{m:,}번째 파일"}
             for m in MARKS.get(s, [])]
    bearings = [{"id": f"b{k + 1}", "order": k + 1, "failed": f"b{k + 1}" in alarms.FAILED[s], "ch": cs}
                for k, cs in enumerate(BEARING_CH[s])]
    out = {
        "label": f"세트 {s[-1]}", "t0": iso(t[0]), "dt": dt.tolist(), "op_end_h": float(op_end),
        "gaps": [{"after": int(i), "real_h": round(dt[i] / 3600, 2)} for i in np.flatnonzero(dt > GAP_S)],
        "clip_from": clip_from, "bearings": bearings, "ch": out_ch, "marks": marks, "judge": [],
        "healthy_s5": None if hc is None else {"ch": hc, "h": h},
    }
    return out, dict(files=files, op_h=op_h, raw=raw, unrounded=unrounded, failed=failed)


def judge_rows(s, out, verdict):
    rows = []
    for b, cs in alarms.FAILED[s].items():
        for ch in cs:
            held = out["ch"][str(ch)]["held"]
            r2, s5 = held["r2"], held["s5"]
            clipped = bool(r2 and r2["clipped"])
            so = None if (r2 is None or s5 is None or clipped) else round(s5["h"] - r2["h"], 4)
            sel = verdict[(verdict["set"] == s) & (verdict["ch"] == ch)]
            vv, va = sel[sel["indicator"] == IND], sel[sel["indicator"] == "rms"]
            assert len(vv) == 1 and len(va) == 1, (s, ch, len(vv), len(va))
            rows.append({"bearing": b, "ch": ch, "r2_held_h": r2 and r2["h"], "r2_held_op_h": r2 and r2["op_h"],
                         "clipped": clipped, "s5_held_h": s5 and s5["h"], "sensor_only_h": so,
                         "verdict": vv["verdict"].iloc[0], "n_yes": int(vv["n_yes"].iloc[0]),
                         "verdict_acc": va["verdict"].iloc[0]})
    return rows


def close(a, b, tol=1e-6):
    if a is None or b is None or (isinstance(b, float) and math.isnan(b)):
        return (a is None or (isinstance(a, float) and math.isnan(a))) and (b is None or math.isnan(b))
    return abs(a - b) < tol


def main():
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    stats, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    default = len(sys.argv) == 3
    out_json = Path(__file__).resolve().parents[1] / "data" / "twin_data.json" if default else Path(sys.argv[3])
    alarms.selfcheck()
    inputs = {"file_stats.csv": stats, "alarm_runs.csv": out_dir / "alarm_runs.csv",
              "file_timeline.csv": out_dir / "file_timeline.csv", "verdict.csv": out_dir / "verdict.csv"}
    for p in inputs.values():
        if not p.is_file():
            sys.exit(f"missing input: {p.name}")
    df, flat = alarms.load(stats)
    runs = pd.read_csv(inputs["alarm_runs.csv"])
    tl = pd.read_csv(inputs["file_timeline.csv"])
    verdict = pd.read_csv(inputs["verdict.csv"])
    verdict = verdict[(verdict["vel"] == IND) & (verdict["ratio"] == 2) & verdict["without_ch"].isna()]
    runs = runs[(runs["indicator"] == IND) & (runs["baseline"] == "12-36h")
                & (((runs["rule"] == "ratio") & (runs["k"] == RATIO_K)) | ((runs["rule"] == "sigma") & (runs["k"] == SIGMA_K)))]

    sets, aux = {}, {}
    for s, g in df.groupby("set"):
        sets[s], aux[s] = export_set(s, g)
        sets[s]["judge"] = judge_rows(s, sets[s], verdict)

    # 1. files and channels
    got = {s: (len(a["files"]), len(sets[s]["ch"])) for s, a in aux.items()}
    check("1 files/channels", got == {s: (N_FILES[s], CHANNELS[s]) for s in N_FILES}, got)
    fl = {s: sorted(int(i) for i in g["idx"].unique()) for s, g in flat.groupby("set")}
    check("1 flat files dropped", fl == FLAT, fl)

    ok2 = ok3 = True
    seen = 0
    for s, a in aux.items():
        files = a["files"]
        for ch, raw in a["raw"].items():
            for k, (rule, kk) in {"r2": ("ratio", RATIO_K), "s5": ("sigma", SIGMA_K)}.items():
                r = runs[(runs["set"] == s) & (runs["ch"] == ch) & (runs["rule"] == rule) & (runs["k"] == kk)]
                if len(r) != 1:
                    ok2 = False
                    print(f"  {s} ch{ch} {k}: {len(r)} rows in alarm_runs")
                    continue
                r = r.iloc[0]
                seen += 1
                ep = raw["ep"][k]
                first = files["time"][ep[0][0]] if ep else None
                want = pd.Timestamp(r["first_alarm_time"]) if isinstance(r["first_alarm_time"], str) else None
                if len(ep) != r["n_episodes"] or first != want:
                    ok2 = False
                    print(f"  {s} ch{ch} {k}: episodes {len(ep)} vs {r['n_episodes']}, first {first} vs {want}")
                at_end = bool(ep) and ep[-1][1] is None
                if at_end != bool(r["alarm_at_end"]):
                    ok3 = False
                elif at_end:
                    ht, lh, lop = a["unrounded"][(ch, k)]
                    if not (pd.Timestamp(ht) == pd.Timestamp(r["held_alarm_time"]) and close(lh, r["lead_held_alarm_h"])
                            and close(lop, r["lead_held_alarm_op_h"])):
                        ok3 = False
                        print(f"  {s} ch{ch} {k}: held {ht} {lh} {lop} vs table")
    check("2 episode count and first start = alarm_runs", ok2 and seen == 32, f"{seen} rows")
    check("3 held at end, start and lead = alarm_runs", ok3)

    healthy_r2 = sum(len(c["ep"]["r2"]) for s, out in sets.items() for ch, c in out["ch"].items()
                     if int(ch) not in aux[s]["failed"])
    check("4 healthy-channel 2x episodes", healthy_r2 == 0, healthy_r2)

    bad5 = 0
    for s, a in aux.items():
        for ch, raw in a["raw"].items():
            q = np.array(sets[s]["ch"][str(ch)]["ratio"])
            for r in (1.5, 2, 2.5):
                bad5 += int(((q >= r * SCALE) != (raw["v"] >= r * raw["med"])).sum())
    check("5 stored ratio vs v >= r*median", bad5 == 0, f"{bad5} mismatches")

    tl_end = tl[tl["end"]].set_index("set")["op_h"]
    op6 = {s: round(sum(d if d <= GAP_S else alarms.NOMINAL_MIN * 60 for d in out["dt"]) / 3600, 2)
           for s, out in sets.items()}
    gaps6 = {s: (len(out["gaps"]), sum(g["real_h"] >= alarms.OFF_GAP_H for g in out["gaps"])) for s, out in sets.items()}
    ok6 = all(close(op6[s], round(tl_end[s], 2), 1e-9) and op6[s] == OP_END[s]
              and close(sets[s]["op_end_h"], tl_end[s]) for s in sets)
    check("6 operating hours from dt = file_timeline", ok6, op6)
    check("6 gaps (all, >= 6 h)", gaps6 == N_GAPS, gaps6)

    m = sets["set3"]["marks"]
    check("7 file 4,448 mark", len(m) == 1 and m[0]["i"] == 4447 and m[0]["file"] == "2004.04.04.19.01.57",
          m[0]["file"] if m else None)

    nclip = {(s, int(ch)): len(c["clip"]) for s, out in sets.items() for ch, c in out["ch"].items() if c["clip"]}
    cf = {s: out["clip_from"] for s, out in sets.items()}
    check("8 clipped files", nclip == N_CLIP and cf == CLIP_FROM, f"{sum(nclip.values())} files, clip_from {cf}")

    ok9 = True
    for s, out in sets.items():
        for j in out["judge"]:
            row = verdict[(verdict["set"] == s) & (verdict["ch"] == j["ch"]) & (verdict["indicator"] == IND)].iloc[0]
            r2 = out["ch"][str(j["ch"])]["held"]["r2"]
            vs = [
                (r2["i"] + 1 if r2 else None) == (None if pd.isna(row["start_idx"]) else int(row["start_idx"])),
                j["clipped"] == (row["start_clipped"] is True or row["start_clipped"] == "True"),
                close(j["r2_held_h"], None if pd.isna(row["lead_h"]) else row["lead_h"], 1e-4),
                j["clipped"] or close(j["sensor_only_h"], None if pd.isna(row["sensor_only_12-36h_h"]) else row["sensor_only_12-36h_h"], 1e-4),
                (j["r2_held_h"], j["r2_held_op_h"], j["clipped"], j["s5_held_h"], j["sensor_only_h"],
                 j["verdict"], j["n_yes"], j["verdict_acc"]) == JUDGE[(s, j["ch"])],
            ]
            if not all(vs):
                ok9 = False
                print(f"  judge {s} ch{j['ch']}: {vs}")
    check("9 judge = verdict.csv", ok9 and sum(len(o["judge"]) for o in sets.values()) == len(JUDGE))
    hs = {s: out["healthy_s5"] for s, out in sets.items()}
    check("10 healthy_s5", hs == HEALTHY_S5, hs)

    data = {
        "meta": {"indicator": IND, "baseline_op_h": list(BASE), "ratio_scale": SCALE,
                 "hold_min": alarms.HOLD_MIN, "gap_min": alarms.GAP_MIN, "nominal_min": alarms.NOMINAL_MIN,
                 "rules": {"r2": {"kind": "ratio", "k": RATIO_K}, "s5": {"kind": "sigma", "k": SIGMA_K}},
                 "clip": {"peak": CLIP_PEAK, "last": CLIP_LAST},
                 "inputs": {k: sha(p) for k, p in inputs.items()}},
        "sets": sets,
    }
    try:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        size = len(text.encode("utf-8"))
        check("11 no NaN/Infinity, size <= 400KB", size <= 400_000, f"{size / 1000:.0f}KB")
    except ValueError as e:
        check("11 no NaN/Infinity", False, e)

    print(f"RESULT {sum(results)}/{len(results)}")
    if not all(results):
        sys.exit(1)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(text, encoding="utf-8")
    if default:
        (out_json.parent / "READY").write_text("", encoding="utf-8")
    print(f"wrote {out_json.name}")


if __name__ == "__main__":
    main()
