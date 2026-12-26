"""Envelope spectra of the failed-bearing channels, shaft-order estimate and
fault-order peak tracking.

Usage:
    python envelope_orders.py STATS_CSV OUT_DIR set1=DIR set2=DIR set3=DIR

STATS_CSV is the file_stats.csv written by file_stats.py (used for the end of
test, near-constant files and operating hours, the same way as alarms.py).
Writes
    OUT_DIR/k_shaft.csv          shaft-rate estimate per channel and per set
    OUT_DIR/order_peaks.csv      fault-order peak ratio per file x channel x order
    OUT_DIR/order_summary.csv    baseline vs last 24 operating hours, and first block with a peak
    OUT_DIR/envelope_blocks.npz  mean envelope spectra over blocks of 100 files

Frequencies stay in cycles per record (k), as in file_stats.py; orders are
k / k_shaft, so the unknown sampling rate drops out.
Envelope: band-pass k in [BAND) by zeroing FFT bins, analytic signal by doubling
the positive bins (the FFT form of the Hilbert transform), magnitude, then the
power spectrum of the mean-removed envelope with PAD-times zero padding.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # runs with -P too
from alarms import FAILED, load, timeline  # noqa: E402
from file_stats import data_files  # noqa: E402

N = 20480
BAND = (4000, 8000)        # band where the end/start energy ratio is largest on the failed channels
PAD = 4
K_MAX = 400
CHUNK = 100
BASELINE_H = (12, 36)
SEARCH = (25, 45)          # shaft-rate search window in k; nominal 2000 rpm is k 32.6-33.3
MIN_PROM = 4.0             # shaft peak / window median
MIN_HARM = 2.0             # second harmonic within +-1 % / median of k 50-90
MAX_SPREAD = 0.01          # channel estimates of one set must agree within 1 %
ORDERS = {"BPFO": 7.09, "BPFI": 8.91, "2xBSF": 8.34, "FTF": 0.45}
TOL = 0.02                 # peak window +-2 % around order x k_shaft (slip, k_shaft error)
BG = 0.10                  # background = median over +-10 % excluding the peak window
VISIBLE = 4.0              # 6 dB
K = np.arange(K_MAX * PAD) / PAD


def envelope_power(d):
    X = np.fft.fft(d, axis=0)
    h = np.zeros(N)
    h[BAND[0]:BAND[1]] = 2
    env = np.abs(np.fft.ifft(X * h[:, None], axis=0))
    env -= env.mean(0)
    return np.abs(np.fft.rfft(env, n=N * PAD, axis=0)[: K_MAX * PAD]) ** 2 / N**2


def read_chunk(job):
    paths, chans = job
    out = []
    for p in paths:
        x = pd.read_csv(p, sep="\t", header=None, dtype=np.float64).to_numpy()
        assert x.shape[0] == N, (p, x.shape)
        d = x[:, [c - 1 for c in chans]]
        out.append(envelope_power(d - d.mean(0)).T.astype(np.float32))
    return np.stack(out)


def peak_ratio(P, kc):
    """max in +-TOL around kc over median of +-BG excluding the peak window (last axis = k)."""
    near = np.abs(K - kc) <= TOL * kc
    bg = (np.abs(K - kc) <= BG * kc) & ~near
    return P[..., near].max(-1) / np.median(P[..., bg], -1)


def shaft_estimate(P):
    w = (K >= SEARCH[0]) & (K <= SEARCH[1])
    kp = K[w][np.argmax(P[w])]
    prom = P[w].max() / np.median(P[w])
    h = np.abs(K - 2 * kp) <= 0.01 * 2 * kp
    harm = P[h].max() / np.median(P[(K >= 50) & (K <= 90)])
    return kp, prom, harm, bool(prom >= MIN_PROM and harm >= MIN_HARM)


def selfcheck():
    t = np.arange(N)
    carrier = np.sin(2 * np.pi * 6000 * t / N)
    noise = 0.05 * np.random.default_rng(0).standard_normal(N)
    x = ((1 + 0.5 * np.sin(2 * np.pi * 33.25 * t / N)) * carrier + noise)[:, None]
    P = envelope_power(x)[:, 0]
    kp, prom, _, _ = shaft_estimate(P)
    assert abs(kp - 33.25) < 1 / PAD and prom > 100
    assert peak_ratio(P, 33.25) > 100 and peak_ratio(P, 237) < 20


def main():
    selfcheck()
    stats, out = sys.argv[1], sys.argv[2]
    dirs = dict(a.split("=", 1) for a in sys.argv[3:])
    os.makedirs(out, exist_ok=True)
    df, _ = load(stats)
    files = df.drop_duplicates(["set", "idx"])[["set", "idx", "file", "time"]]
    jobs, meta = [], []
    for s, chs in ((s, sorted(c for cs in FAILED[s].values() for c in cs)) for s in FAILED):
        f = files[files["set"] == s].reset_index(drop=True)
        every = data_files(dirs[s])
        paths = [every[i - 1] for i in f["idx"]]
        assert [os.path.basename(p) for p in paths] == list(f["file"]), s
        seg, span, op_h = timeline(f["time"].to_numpy())
        f = f.assign(op_h=op_h, block=(f["idx"] - 1) // CHUNK)
        for j in range(0, len(paths), CHUNK):
            jobs.append((paths[j:j + CHUNK], chs))
        meta.append((s, chs, f, len(paths)))
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as ex:
        res = list(ex.map(read_chunk, jobs))
    ks_rows, peak_rows, summ_rows, blocks, sets = [], [], [], {"k": K}, []
    pos = 0
    for s, chs, f, n in meta:
        nchunks = -(-n // CHUNK)
        P = np.concatenate(res[pos:pos + nchunks])     # files x channels x k
        pos += nchunks
        base = ((f["op_h"] >= BASELINE_H[0]) & (f["op_h"] < BASELINE_H[1])).to_numpy()
        last = (f["op_h"] > f["op_h"].iloc[-1] - 24).to_numpy()
        est = [shaft_estimate(P[base, i].mean(0)) for i in range(len(chs))]
        for c, (kp, prom, harm, ok) in zip(chs, est):
            ks_rows.append(dict(set=s, ch=c, k_peak=kp, prominence=prom, harmonic_ratio=harm,
                                determined=ok, n_files=int(base.sum())))
        kps = np.array([e[0] for e in est])
        k_set = float(np.median(kps))
        ok_set = all(e[3] for e in est) and np.ptp(kps) <= MAX_SPREAD * k_set
        ks_rows.append(dict(set=s, ch="all", k_peak=k_set, determined=ok_set,
                            n_files=int(base.sum())))
        bid = f["block"].to_numpy()
        ub = np.unique(bid)
        B = np.stack([P[bid == b].mean(0) for b in ub])            # blocks x channels x k
        blocks[f"{s}_spec"] = B
        blocks[f"{s}_channels"] = np.array(chs)
        blocks[f"{s}_first"] = np.array([f["file"][bid == b].iloc[0] for b in ub])
        blocks[f"{s}_last"] = np.array([f["file"][bid == b].iloc[-1] for b in ub])
        sets.append((s, chs, f, P, B, base, last, k_set, ok_set))
    # one rig at one nominal speed: a usable k_shaft must agree across all sets
    k_all = np.array([x[7] for x in sets])
    rig_ok = all(x[8] for x in sets) and np.ptp(k_all) <= MAX_SPREAD * np.median(k_all)
    ks_rows.append(dict(set="all", ch="all", k_peak=float(np.median(k_all)), determined=rig_ok))
    if not rig_ok:
        print(f"k_shaft not determined across sets ({dict(zip([x[0] for x in sets], k_all.tolist()))}); "
              "orders are tracked under every set's estimate")
    cands = {x[0]: x[7] for x in sets} if not rig_ok else {"all": float(np.median(k_all))}
    for s, chs, f, P, B, base, last, k_set, ok_set in sets:
        for src, ks in cands.items():
            for name, o in ORDERS.items():
                r = peak_ratio(P, o * ks)                            # files x channels
                rb = peak_ratio(B, o * ks)                           # blocks x channels
                for i, c in enumerate(chs):
                    peak_rows.append(pd.DataFrame(dict(
                        set=s, idx=f["idx"], file=f["file"], ch=c, k_source=src, k_shaft=ks,
                        order_name=name, order=o, ratio_db=10 * np.log10(r[:, i]))))
                    vis = np.flatnonzero(rb[:, i] >= VISIBLE)
                    summ_rows.append(dict(
                        set=s, ch=c, k_source=src, k_shaft=ks, order_name=name, order=o,
                        median_db_baseline=10 * np.log10(np.median(r[base, i])),
                        median_db_last24h=10 * np.log10(np.median(r[last, i])),
                        frac_files_6db_baseline=float((r[base, i] >= VISIBLE).mean()),
                        frac_files_6db_last24h=float((r[last, i] >= VISIBLE).mean()),
                        n_blocks=len(B), n_blocks_6db=len(vis),
                        first_block_6db=blocks[f"{s}_first"][vis[0]] if len(vis) else "",
                        last_block_db=10 * np.log10(rb[-1, i])))
    pd.DataFrame(ks_rows).to_csv(os.path.join(out, "k_shaft.csv"), index=False)
    pd.concat(peak_rows).to_csv(os.path.join(out, "order_peaks.csv"), index=False)
    pd.DataFrame(summ_rows).to_csv(os.path.join(out, "order_summary.csv"), index=False)
    np.savez(os.path.join(out, "envelope_blocks.npz"), **blocks)
    print(f"files read: {sum(m[3] for m in meta)}")


if __name__ == "__main__":
    main()
