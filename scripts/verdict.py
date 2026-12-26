"""Verdict: did a 2x velocity change on a failed bearing come before the healthy bearings rose.

Usage:
    python verdict.py STATS_CSV OUT_DIR

Reads OUT_DIR/alarm_runs.csv and OUT_DIR/file_timeline.csv written by alarms.py and the
peak column of STATS_CSV (file_stats.csv). Writes OUT_DIR/verdict.csv and prints it.

Rules
- vel: velocity RMS under one sampling-rate assumption. The ratio alarm (r = 1.5, 2, 2.5)
  on the failed channel uses it.
- indicator: what the healthy side is measured with, the same velocity RMS or acceleration RMS.
- A ratio alarm counts only if it is still on at the end.
- Clipped file: peak >= CLIP_PEAK among the last CLIP_LAST files of a set. A ratio alarm
  whose held episode starts at or after the first clipped file of its set does not count.
- Healthy start: earliest start of a sigma alarm on a healthy channel that is still on at
  the end, same indicator, k and baseline. If there is none the order check is skipped.
- 2 baselines x 5 k = 10 combinations. verdict = yes if all count, no if none,
  split otherwise (n_yes says how many).
- sensor_only_<baseline>_h: sigma k=5 lead minus 2x ratio lead on the same channel and
  indicator, or the whole sigma lead if the 2x alarm does not count (off at the end, or
  started in a clipped file). Only on r = 2 rows.
"""
import os
import sys

import numpy as np
import pandas as pd

CLIP_PEAK = 4.99
CLIP_LAST = 8
KS = [3, 4, 5, 6, 8]
BASELINES = ["12-36h", "24-48h"]
RATIOS = [1.5, 2, 2.5]
VEL = ["vel_rms_mmps_fs20480", "vel_rms_mmps_fs20000"]
# ch4 is the earliest healthy channel of set 3 in several combinations, so set 3 is also judged without it
DROP = {"set3": 4}


def sensor_only(sg, r2, lead):
    if not sg["alarm_at_end"]:
        return np.nan
    return sg[lead] - (r2[lead] if r2["alarm_at_end"] and not r2["clipped"] else 0)


def selfcheck():
    sg = {"alarm_at_end": True, "h": 5.0}
    r2 = {"alarm_at_end": True, "clipped": False, "h": 0.5}
    assert sensor_only(sg, r2, "h") == 4.5
    assert sensor_only(sg, r2 | {"clipped": True}, "h") == 5.0
    assert sensor_only(sg, r2 | {"alarm_at_end": False, "h": np.nan}, "h") == 5.0
    assert np.isnan(sensor_only(sg | {"alarm_at_end": False}, r2, "h"))


def main():
    selfcheck()
    stats, out = sys.argv[1], sys.argv[2]
    runs = pd.read_csv(os.path.join(out, "alarm_runs.csv"), parse_dates=["held_alarm_time"])
    tl = pd.read_csv(os.path.join(out, "file_timeline.csv"), parse_dates=["time"])
    end = tl[tl["end"]].set_index("set")
    pk = pd.read_csv(stats, usecols=["set", "idx", "ch", "peak"]).join(end["idx"].rename("end_idx"), on="set")
    clip = pk[(pk["peak"] >= CLIP_PEAK) & (pk["idx"] > pk["end_idx"] - CLIP_LAST) & (pk["idx"] <= pk["end_idx"])]
    first_clip = clip.groupby("set")["idx"].min()
    runs = runs.merge(tl[["set", "time", "idx"]].rename(columns={"time": "held_alarm_time", "idx": "start_idx"}),
                      on=["set", "held_alarm_time"], how="left")
    runs["clipped"] = runs["start_idx"] >= runs["set"].map(first_clip)

    def one(s, ch, ind, rule, k, base):
        r = runs[(runs.set == s) & (runs.ch == ch) & (runs.indicator == ind) & (runs.rule == rule)
                 & (runs.k == k) & (runs.baseline == base)]
        assert len(r) == 1, (s, ch, ind, rule, k, base, len(r))
        return r.iloc[0]

    def healthy_start(s, ind, k, base, drop):
        r = runs[(runs.set == s) & ~runs.failed & (runs.rule == "sigma") & (runs.indicator == ind)
                 & (runs.k == k) & (runs.baseline == base) & runs.alarm_at_end & (runs.ch != drop)]
        return r["held_alarm_time"].min()

    failed = runs[runs.failed][["set", "bearing", "ch"]].drop_duplicates().values.tolist()
    rows = []
    for vel in VEL:
        for ind in [vel, "rms"]:
            for ratio in RATIOS:
                for s, b, ch in failed:
                    for drop in [None] + ([DROP[s]] if s in DROP else []):
                        res = []
                        for base in BASELINES:
                            rr = one(s, ch, vel, "ratio", ratio, base)
                            for k in KS:
                                if not rr.alarm_at_end:
                                    o = "no_alarm"
                                elif rr.clipped:
                                    o = "clipped"
                                else:
                                    ht = healthy_start(s, ind, k, base, drop)
                                    o = "yes_no_healthy" if pd.isna(ht) else ("yes_ahead" if rr.held_alarm_time < ht else "no_late")
                                res.append((base, k, o))
                        n_yes = sum(o.startswith("yes") for *_, o in res)
                        rr = one(s, ch, vel, "ratio", ratio, "12-36h")
                        hs = healthy_start(s, ind, 5, "12-36h", drop)
                        row = dict(vel=vel, indicator=ind, ratio=ratio, set=s, bearing=b, ch=ch, without_ch=drop,
                                   lead_h=rr.lead_held_alarm_h, lead_op_h=rr.lead_held_alarm_op_h,
                                   start_idx=rr.start_idx, start_clipped=bool(rr.clipped) if rr.alarm_at_end else None,
                                   healthy_lead_k5_h=(end.loc[s, "time"] - hs) / pd.Timedelta(hours=1),
                                   n_yes=n_yes, verdict="yes" if n_yes == len(res) else "no" if n_yes == 0 else "split",
                                   combos=" ".join(f"{bs}/k{k}={o}" for bs, k, o in res))
                        if ratio == 2 and drop is None:
                            for base in BASELINES:
                                sg, r2 = one(s, ch, ind, "sigma", 5, base), one(s, ch, vel, "ratio", 2, base)
                                for col, op in [("h", ""), ("op_h", "_op")]:
                                    row[f"sensor_only_{base}_{col}"] = sensor_only(sg, r2, f"lead_held_alarm{op}_h")
                        rows.append(row)
    df = pd.DataFrame(rows)
    df.to_csv(os.path.join(out, "verdict.csv"), index=False)
    print(f"clipped files (set, idx, ch, peak), last {CLIP_LAST} files:\n{clip[['set', 'idx', 'ch', 'peak']].to_string(index=False)}\n")
    show = ["vel", "indicator", "ratio", "set", "bearing", "ch", "without_ch", "lead_h", "lead_op_h", "start_idx",
            "start_clipped", "healthy_lead_k5_h", "n_yes", "verdict"]
    with pd.option_context("display.width", 250, "display.max_rows", 500):
        print(df[show].round(2).to_string(index=False))
        so = [c for c in df.columns if c.startswith("sensor_only")]
        print("\nsensor-only period (r = 2):")
        print(df[df.ratio == 2].dropna(subset=so, how="all")[["vel", "indicator", "set", "bearing", "ch"] + so].round(2).to_string(index=False))

    assert len(df) == len(VEL) * 2 * len(RATIOS) * (len(failed) + len(DROP))
    assert len(clip) == 10
    main_ = df[(df.vel == VEL[0]) & (df.indicator == VEL[0]) & (df.ratio == 2) & df.without_ch.isna()].set_index(["set", "ch"])
    assert main_.loc[("set1", 6), "verdict"] == "yes" and main_.loc[("set1", 5), "verdict"] == "no"
    assert main_.loc[("set1", 5), "start_clipped"]


if __name__ == "__main__":
    main()
