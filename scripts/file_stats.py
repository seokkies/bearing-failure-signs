"""Per-file summary statistics and block-averaged spectra for the IMS bearing data.

Usage:
    python file_stats.py OUT_DIR set1=DIR set2=DIR set3=DIR

Requires numpy and pandas. A full pass over the three sets (9,464 files)
takes well under a minute on a multi-core desktop.

Writes
    OUT_DIR/file_stats.csv      one row per file x channel
    OUT_DIR/chunk_spectra.npz   mean power spectra over blocks of CHUNK files

Frequencies are kept in cycles per record (k = 0..10240). The readme gives a
20 kHz sampling rate, while 20,480 points in a 1-second snapshot would mean
20.48 kHz; the files carry no time column, so f = k * fs / 20480 is left to the
reader. Velocity RMS is written under both rates.
"""
import os
import re
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

N = 20480
CHUNK = 100                       # files per spectrum block
PAD = 8                           # zero-padding factor for the low-frequency spectrum
K_LOW = 400                       # padded spectrum kept up to k = 400 cycles/record
BANDS = [10, 1000, 2000, 4000, 8000, N // 2 + 1]   # band edges in cycles/record
FLAT_STD = 0.01                   # files whose largest channel std is below this stay out of the spectra
G = 9.80665

COLS = ["set", "idx", "file", "ch", "mean", "std", "rms", "kurtosis", "peak", "n_unique"] + \
       [f"ms_k{a}_{b}" for a, b in zip(BANDS[:-1], BANDS[1:])] + \
       ["vel_rms_mmps_fs20000", "vel_rms_mmps_fs20480"]


def vel_rms_mmps(power, fs):
    """RMS velocity over 10-1000 Hz in mm/s, taking the input as acceleration in g."""
    f = np.arange(power.shape[0]) * fs / N
    m = (f >= 10) & (f <= 1000)
    ms = 2 * power[m] / N**2 / (2 * np.pi * f[m, None]) ** 2
    return np.sqrt(ms.sum(0)) * G * 1000


def data_files(d):
    """Sorted paths of the files named by record time (2003.10.22.12.06.24); anything else in the folder is skipped."""
    return [os.path.join(d, f) for f in sorted(os.listdir(d)) if re.fullmatch(r"\d{4}(\.\d{2}){5}", f)]


def process_chunk(job):
    label, chunk_id, start, paths = job
    rows, spec, low, used = [], None, None, 0
    for i, p in enumerate(paths):
        x = pd.read_csv(p, sep="\t", header=None, dtype=np.float64).to_numpy()
        assert x.shape[0] == N, (p, x.shape)
        d = x - x.mean(0)
        m2, m4 = (d**2).mean(0), (d**4).mean(0)
        P = np.abs(np.fft.rfft(d, axis=0)) ** 2
        band = [2 * P[a:b].sum(0) / N**2 for a, b in zip(BANDS[:-1], BANDS[1:])]
        v1, v2 = vel_rms_mmps(P, 20000), vel_rms_mmps(P, 20480)
        name = os.path.basename(p)
        with np.errstate(invalid="ignore", divide="ignore"):
            kurt = m4 / m2**2
        for c in range(x.shape[1]):
            rows.append([label, start + i, name, c + 1, x[:, c].mean(), np.sqrt(m2[c]),
                         np.sqrt((x[:, c] ** 2).mean()), kurt[c], np.abs(x[:, c]).max(),
                         len(np.unique(x[:, c]))] + [b[c] for b in band] + [v1[c], v2[c]])
        if np.sqrt(m2).max() >= FLAT_STD:
            L = np.abs(np.fft.rfft(d, n=N * PAD, axis=0)[: K_LOW * PAD]) ** 2
            spec = P if spec is None else spec + P
            low = L if low is None else low + L
            used += 1
    return label, chunk_id, rows, spec, low, used, os.path.basename(paths[0]), os.path.basename(paths[-1])


def selfcheck():
    t = np.arange(N) / 20480
    x = 0.01 * np.sin(2 * np.pi * 100 * t)[:, None]       # 0.01 g at exactly k = 100
    P = np.abs(np.fft.rfft(x, axis=0)) ** 2
    want = 0.01 / np.sqrt(2) * G / (2 * np.pi * 100) * 1000
    assert abs(vel_rms_mmps(P, 20480)[0] - want) < 1e-9 * want
    assert abs(2 * P[90:110].sum() / N**2 - 0.01**2 / 2) < 1e-12


def main():
    selfcheck()
    out = sys.argv[1]
    sets = dict(a.split("=", 1) for a in sys.argv[2:])
    os.makedirs(out, exist_ok=True)
    jobs = []
    for label, d in sets.items():
        files = data_files(d)
        for j in range(0, len(files), CHUNK):
            jobs.append((label, j // CHUNK, j + 1, files[j:j + CHUNK]))
    t0 = time.time()
    rows, spec = [], {}
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as ex:
        for label, cid, r, s, lo, used, first, last in ex.map(process_chunk, jobs):
            rows += r
            if used:                  # a block of near-constant files has no spectrum
                spec.setdefault(label, []).append((cid, s, lo, used, first, last))
    pd.DataFrame(rows, columns=COLS).to_csv(os.path.join(out, "file_stats.csv"), index=False)
    arrays = {}
    for label, blocks in spec.items():
        blocks.sort(key=lambda b: b[0])
        arrays[f"{label}_spec"] = np.stack([b[1] / b[3] for b in blocks]).astype(np.float32)
        arrays[f"{label}_low"] = np.stack([b[2] / b[3] for b in blocks]).astype(np.float32)
        arrays[f"{label}_used"] = np.array([b[3] for b in blocks])
        arrays[f"{label}_first"] = np.array([b[4] for b in blocks])
        arrays[f"{label}_last"] = np.array([b[5] for b in blocks])
    np.savez(os.path.join(out, "chunk_spectra.npz"), pad=PAD, n=N, **arrays)
    print(f"files={sum(len(j[3]) for j in jobs)} rows={len(rows)} seconds={time.time() - t0:.0f}")


if __name__ == "__main__":
    main()
