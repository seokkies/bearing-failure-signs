"""Threshold alarms on the per-file statistics, with lead time and false alarms.

Usage:
    python alarms.py STATS_CSV OUT_DIR

STATS_CSV is the file_stats.csv written by file_stats.py. Writes
    OUT_DIR/alarm_runs.csv      one row per set x channel x indicator x rule x baseline
    OUT_DIR/alarm_summary.csv   lead time per failed bearing and false-alarm rates per set
    OUT_DIR/file_timeline.csv   kept files with real time, operating hours and segment id

Rules
- End of test = last file that is not near-constant (largest channel std < FLAT_STD).
  Near-constant files after it are dropped.
- Operating hours count every gap longer than GAP_MIN minutes as NOMINAL_MIN minutes.
- Baseline = files with operating hours in [12, 36) (alternative [24, 48)).
- Sigma rule: alarm when log(indicator) > median + k * 1.4826 * MAD of the baseline.
  Ratio rule (velocity RMS only): alarm when indicator / baseline median >= r.
- An alarm turns on after HOLD_MIN minutes of continuous exceedance and off after
  HOLD_MIN minutes of continuous non-exceedance. Runs are cut at gaps > GAP_MIN.
  Each file stands for the time until the next file of its segment (NOMINAL_MIN for
  the last file of a segment), so 30 min = 3 files at 10-min spacing or 6 at 5-min.
- Lead time (held) = end time - start of the alarm episode that is still on at the end.
  Lead time (first) = end time - start of the first episode.
- False alarm (a): episodes on healthy-bearing channels that start more than W hours
  before the end, per 100 operating hours of the record before end - W.
- False alarm (b): episodes on failed-bearing channels whose alarm is on at the end, before the
  held episode, that were followed by at least OFF_GAP_H operating hours off. Off time runs from the
  first file back under the threshold to the start of the next episode.
"""
import os
import sys

import numpy as np
import pandas as pd

FLAT_STD = 0.01
GAP_MIN = 15
NOMINAL_MIN = 10
HOLD_MIN = 30
EPS_MIN = 1e-9    # sums of minutes can land just under 30
OFF_GAP_H = 6
BASELINES = {"12-36h": (12, 36), "24-48h": (24, 48)}
KS = [3, 4, 5, 6, 8]
RATIOS = [1.5, 2, 2.5]
WINDOWS_H = [24, 48, 96]
INDICATORS = ["rms", "kurtosis", "peak", "ms_k10_1000", "ms_k1000_2000", "ms_k2000_4000",
              "ms_k4000_8000", "ms_k8000_10241", "vel_rms_mmps_fs20000", "vel_rms_mmps_fs20480"]
VEL = ["vel_rms_mmps_fs20000", "vel_rms_mmps_fs20480"]
# failed bearings per the dataset readme: set -> {bearing: channels}
FAILED = {"set1": {"b3": [5, 6], "b4": [7, 8]}, "set2": {"b1": [1]}, "set3": {"b3": [3]}}


def timeline(t):
    """Real times (sorted) -> segment id, minutes each file stands for, operating hours."""
    dt = np.diff(t).astype("timedelta64[s]").astype(float) / 60
    gap = dt > GAP_MIN
    seg = np.concatenate([[0], np.cumsum(gap)])
    step = np.where(gap, NOMINAL_MIN, dt)
    op_h = np.concatenate([[0], np.cumsum(step)]) / 60
    span = np.append(np.where(gap, NOMINAL_MIN, dt), NOMINAL_MIN)
    return seg, span, op_h


def episodes(exceed, seg, span):
    """Indices (start, end_or_None) of alarm episodes under the on/off hold rule."""
    brk = np.r_[True, (exceed[1:] != exceed[:-1]) | (seg[1:] != seg[:-1])]
    starts = np.flatnonzero(brk)
    dur = np.add.reduceat(span, starts)
    out, on = [], None
    for s, d in zip(starts, dur):
        if d < HOLD_MIN - EPS_MIN:
            continue
        if exceed[s] and on is None:
            on = s
        elif not exceed[s] and on is not None:
            out.append((on, s))
            on = None
    if on is not None:
        out.append((on, None))
    return out


def false_alarms_b(ep, op_h):
    """Rule (b) count for one channel; 0 when no alarm is on at the end."""
    if not ep or ep[-1][1] is not None:
        return 0
    return sum(op_h[nxt[0]] - op_h[e] >= OFF_GAP_H for (_, e), nxt in zip(ep, ep[1:]))


def selfcheck():
    t = np.array(["2000-01-01T00:00", "2000-01-01T00:10", "2000-01-01T00:20", "2000-01-01T02:00",
                  "2000-01-01T02:05", "2000-01-01T02:10"], dtype="datetime64[s]")
    seg, span, op = timeline(t)
    assert list(seg) == [0, 0, 0, 1, 1, 1]
    assert list(span) == [10, 10, 10, 5, 5, 10]
    assert np.allclose(op * 60, [0, 10, 20, 30, 35, 40])     # 100-min gap counted as 10
    s = np.zeros(12, int)
    sp = np.full(12, 10.0)
    e = np.array([1, 1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1], bool)
    assert episodes(e, s, sp) == [(3, 8)]          # 2-file blip ignored, 1-file dip keeps it on
    assert episodes(np.ones(3, bool), np.array([0, 0, 1]), sp[:3]) == []   # a gap splits the run
    assert episodes(np.ones(3, bool), s[:3], sp[:3]) == [(0, None)]
    assert episodes(np.ones(3, bool), s[:3], np.array([552, 550, 698]) / 60) == [(0, None)]   # exactly 30 min
    hrs = np.arange(20.0)
    assert false_alarms_b([(0, 2), (8, 9), (12, None)], hrs) == 1     # off 6 h, then 3 h
    assert false_alarms_b([(0, 2), (8, 9)], hrs) == 0                 # nothing on at the end


def load(path):
    df = pd.read_csv(path)
    df["time"] = pd.to_datetime(df["file"], format="%Y.%m.%d.%H.%M.%S")
    flat = df.groupby(["set", "idx"])["std"].transform("max") < FLAT_STD
    keep = []
    for s, g in df[~flat].groupby("set"):
        end = g["idx"].max()
        assert (df.loc[flat & (df["set"] == s), "idx"] > end).all(), "flat file inside a record"
        keep.append(g)
    return pd.concat(keep).sort_values(["set", "idx", "ch"]).reset_index(drop=True), df[flat]


def main():
    selfcheck()
    stats, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    df, flat = load(stats)
    rows, tl = [], []
    for s, g in df.groupby("set"):
        files = g.drop_duplicates("idx")[["idx", "file", "time"]].reset_index(drop=True)
        t = files["time"].to_numpy()
        assert (np.diff(t) > np.timedelta64(0, "s")).all()
        seg, span, op_h = timeline(t)
        tl.append(files.assign(set=s, seg=seg, op_h=op_h, end=files.index == len(files) - 1))
        t_end, op_end = t[-1], op_h[-1]
        hours = lambda a, b: (a - b) / np.timedelta64(1, "h")
        failed = {c: b for b, cs in FAILED[s].items() for c in cs}
        for ch, gc in g.groupby("ch"):
            gc = gc.reset_index(drop=True)
            assert len(gc) == len(files)
            for bname, (lo, hi) in BASELINES.items():
                base = (op_h >= lo) & (op_h < hi)
                rules = []
                for ind in INDICATORS:
                    x = np.log(gc[ind].to_numpy())
                    med = np.median(x[base])
                    sd = 1.4826 * np.median(np.abs(x[base] - med))
                    assert sd > 0, (s, ch, ind)
                    rules += [(ind, "sigma", k, x > med + k * sd, np.exp(med + k * sd)) for k in KS]
                for ind in VEL:
                    v = gc[ind].to_numpy()
                    med = np.median(v[base])
                    rules += [(ind, "ratio", r, v >= r * med, r * med) for r in RATIOS]
                for ind, rule, k, ex, thr in rules:
                    ep = episodes(ex, seg, span)
                    held = ep[-1][0] if ep and ep[-1][1] is None else None
                    row = dict(set=s, ch=ch, bearing=failed.get(ch, ""), failed=ch in failed,
                               indicator=ind, rule=rule, k=k, baseline=bname,
                               n_baseline=int(base.sum()), threshold=thr,
                               n_episodes=len(ep), alarm_at_end=held is not None)
                    first_x = np.flatnonzero(ex)
                    for name, i in [("first_exceed", first_x[0] if len(first_x) else None),
                                    ("first_alarm", ep[0][0] if ep else None), ("held_alarm", held)]:
                        row[f"{name}_time"] = t[i] if i is not None else pd.NaT
                        row[f"lead_{name}_h"] = hours(t_end, t[i]) if i is not None else np.nan
                        row[f"lead_{name}_op_h"] = op_end - op_h[i] if i is not None else np.nan
                    for w in WINDOWS_H:
                        row[f"fa_a_n_{w}h"] = sum(op_h[a] < op_end - w for a, _ in ep)
                        row[f"op_h_before_{w}h"] = max(op_end - w, 0)
                    row["fa_b_n"] = false_alarms_b(ep, op_h)
                    rows.append(row)
    runs = pd.DataFrame(rows)
    runs.to_csv(os.path.join(out, "alarm_runs.csv"), index=False)
    pd.concat(tl).to_csv(os.path.join(out, "file_timeline.csv"), index=False)

    key = ["set", "indicator", "rule", "k", "baseline"]
    fb = runs[runs["failed"]]
    lead = fb.groupby(key + ["bearing"]).agg(
        channels=("ch", lambda c: " ".join(map(str, c))),
        alarm_at_end=("alarm_at_end", "any"),
        lead_held_h=("lead_held_alarm_h", "max"), lead_held_op_h=("lead_held_alarm_op_h", "max"),
        lead_first_h=("lead_first_alarm_h", "max"), lead_first_op_h=("lead_first_alarm_op_h", "max"),
        lead_first_exceed_h=("lead_first_exceed_h", "max"),
        fa_b_n=("fa_b_n", "sum")).reset_index()
    hb = runs[~runs["failed"]]
    agg = {f"fa_a_n_{w}h": (f"fa_a_n_{w}h", "sum") for w in WINDOWS_H}
    agg |= {f"ch_op_h_before_{w}h": (f"op_h_before_{w}h", "sum") for w in WINDOWS_H}
    agg["healthy_channels"] = ("ch", lambda c: " ".join(map(str, c)))
    fa = hb.groupby(key).agg(**agg).reset_index()
    for w in WINDOWS_H:
        fa[f"fa_a_per100h_{w}h"] = 100 * fa[f"fa_a_n_{w}h"] / fa[f"ch_op_h_before_{w}h"]
    summary = lead.merge(fa, on=key, how="left")
    summary.to_csv(os.path.join(out, "alarm_summary.csv"), index=False)
    print(f"kept files per set: {pd.concat(tl).groupby('set').size().to_dict()} "
          f"dropped flat files: {flat.drop_duplicates(['set', 'idx'])[['set', 'idx']].values.tolist()} "
          f"rows: runs={len(runs)} summary={len(summary)}")


if __name__ == "__main__":
    main()
