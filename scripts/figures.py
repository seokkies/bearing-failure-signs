"""Three figures from the outputs of alarms.py and envelope_orders.py.

Usage:
    python figures.py STATS_CSV OUT_DIR FIG_DIR

    STATS_CSV  file_stats.csv
    OUT_DIR    folder holding alarm_runs.csv, alarm_summary.csv, file_timeline.csv,
               envelope_blocks.npz
    FIG_DIR    where the PNGs go

Figures:
    fig1_velocity_rms.png    velocity RMS (10-1000 Hz, fs 20480 Hz) / 12-36 h baseline median,
                             real time, lines broken at gaps over 15 min, held alarms labelled
                             with lead_held_alarm_h from alarm_runs.csv
    fig2_envelope_blocks.png block-averaged envelope spectra of the failed channels,
                             x = cycles per record (k); order lines assume k_shaft = 33.75;
                             the band is given in k (4-8 kHz only if fs = 20480 Hz)
    fig3_lead_false.png      lead time and false alarms against k for both baselines
"""
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
import numpy as np
import pandas as pd

VEL = "vel_rms_mmps_fs20480"
FAILED = {"set1": [5, 6, 7, 8], "set2": [1], "set3": [3]}
BEARING = {("set1", 5): "b3", ("set1", 6): "b3", ("set1", 7): "b4", ("set1", 8): "b4",
           ("set2", 1): "b1", ("set3", 3): "b3"}
ORDERS = {"BPFO": 7.09, "BPFI": 8.91, "2xBSF": 8.34, "FTF": 0.45}
K_ASSUMED = 33.75    # Set3 estimate; the sets disagree, so this is an assumption only
SET3_README_END = 4448
COLORS = ["#257de0", "#f47230", "#00b894", "#6a4ce2"]
MARKERS = ["o", "s", "^", "D"]
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
GAP_MIN = 15

KO = any("Malgun" in f.name for f in font_manager.fontManager.ttflist)
if KO:
    plt.rcParams["font.family"] = "Malgun Gothic"
plt.rcParams.update({"axes.unicode_minus": False, "axes.edgecolor": INK2, "axes.labelcolor": INK2,
                     "xtick.color": INK2, "ytick.color": INK2, "axes.grid": True,
                     "grid.color": GRID, "grid.linewidth": 0.6, "axes.spines.top": False,
                     "axes.spines.right": False, "font.size": 9})


def L(ko, en):
    return ko if KO else en


def broken(t, y, gap_min=GAP_MIN):
    """Insert NaN after every gap longer than gap_min so the line breaks there."""
    t = pd.to_datetime(pd.Series(t)).reset_index(drop=True)
    y = pd.Series(y).reset_index(drop=True).astype(float)
    cut = np.flatnonzero(t.diff().dt.total_seconds().to_numpy()[1:] > gap_min * 60) + 1
    tt = np.insert(t.to_numpy(), cut, t.to_numpy()[cut - 1] + np.timedelta64(1, "s"))
    yy = np.insert(y.to_numpy(), cut, np.nan)
    return tt, yy


def selfcheck():
    t = pd.to_datetime(["2004-01-01 00:00", "2004-01-01 00:10", "2004-01-01 01:00", "2004-01-01 01:10"])
    tt, yy = broken(t, [1, 2, 3, 4])
    assert len(tt) == 5 and np.isnan(yy[2]) and list(yy[[0, 1, 3, 4]]) == [1, 2, 3, 4]
    tt, yy = broken(t[:2], [1, 2])
    assert len(tt) == 2 and not np.isnan(yy).any()


def fig1(stats, out, figdir):
    tl = pd.read_csv(os.path.join(out, "file_timeline.csv"), parse_dates=["time"])
    runs = pd.read_csv(os.path.join(out, "alarm_runs.csv"), parse_dates=["held_alarm_time"])
    held = runs[(runs.indicator == VEL) & (runs["rule"] == "ratio") & (runs.k == 2.0)
                & (runs.baseline == "12-36h")]
    st = pd.read_csv(stats, usecols=["set", "idx", "ch", VEL])
    d = st.merge(tl[["set", "idx", "time", "op_h"]], on=["set", "idx"])
    assert d.groupby("set").idx.nunique().to_dict() == tl.groupby("set").size().to_dict()
    base = d[(d.op_h >= 12) & (d.op_h < 36)].groupby(["set", "ch"])[VEL].median()
    d["ratio"] = d[VEL] / base.reindex(pd.MultiIndex.from_frame(d[["set", "ch"]])).to_numpy()
    ends = tl[tl.end].set_index("set").time

    panels = [("set1", None, L("Set 1 전체", "Set 1, whole record")),
              ("set1", 48, L("Set 1 종료 전 48시간 (10.8h·7.1h 틈 포함)",
                             "Set 1, last 48 h (10.8 h and 7.1 h gaps)")),
              ("set2", None, "Set 2"), ("set3", None, "Set 3")]
    fig, axes = plt.subplots(4, 1, figsize=(10, 12), constrained_layout=True)
    for ax, (s, last_h, title) in zip(axes, panels):
        g = d[d.set == s]
        if last_h:
            g = g[g.time >= ends[s] - pd.Timedelta(hours=last_h)]
        for ch, gc in g.groupby("ch"):
            if ch in FAILED[s]:
                continue
            ax.plot(*broken(gc.time, gc.ratio), color="#b3b3b3", lw=0.8)
        for i, ch in enumerate(FAILED[s]):
            gc = g[g.ch == ch]
            # markers as well as colour so the four Set 1 channels stay apart without colour
            ax.plot(*broken(gc.time, gc.ratio), color=COLORS[i], lw=1.4, marker=MARKERS[i], ms=4,
                    markevery=max(1, len(gc) // 25),
                    label=f"ch{ch} ({L('고장', 'failed')} {BEARING[(s, ch)]})")
            h = held[(held.set == s) & (held.ch == ch)].dropna(subset=["held_alarm_time"])
            if len(h) and (not last_h or h.held_alarm_time.iloc[0] >= g.time.min()):
                ax.axvline(h.held_alarm_time.iloc[0], color=COLORS[i], lw=1.2, ls="--")
                if last_h or len(FAILED[s]) == 1:    # the whole-record Set 1 panel is too tight
                    ax.text(h.held_alarm_time.iloc[0], 0.97,
                            L(f"ch{ch} 경보\n종료 {h.lead_held_alarm_h.iloc[0]:.1f}h 전 ",
                              f"ch{ch} alarm\n{h.lead_held_alarm_h.iloc[0]:.1f} h before end "),
                            transform=ax.get_xaxis_transform(), ha="right", va="top",
                            fontsize=7.5, color=INK, linespacing=1.4)
        ax.plot([], [], color="#b3b3b3", lw=0.8, label=L("그 밖의 채널", "other channels"))
        ax.plot([], [], color=INK2, lw=1.2, ls="--", label=L("2배 유지 경보", "2x held alarm"))
        ax.plot([], [], color=INK2, lw=0.8, ls="-.", label=L("배율 2", "ratio 2"))
        ax.axvline(ends[s], color=INK, lw=1.2, label=L("종료(마지막 파일)", "end (last file)"))
        if s == "set3":
            t48 = tl[(tl.set == "set3") & (tl.idx == SET3_README_END)].time.iloc[0]
            ax.axvline(t48, color=INK2, lw=1, ls=":", label=L("4,448번째 파일", "file 4,448"))
        ax.axhline(2, color=INK2, lw=0.8, ls="-.")
        ax.set_yscale("log")
        ax.yaxis.set_major_locator(matplotlib.ticker.FixedLocator([0.5, 0.7, 1, 2, 3, 5, 10, 20, 50, 100]))
        ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}"))
        ax.yaxis.set_minor_formatter(matplotlib.ticker.NullFormatter())
        ax.set_title(title, loc="left", color=INK)
        ax.set_ylabel(L("기준 대비 배율 (12~36h 중앙값=1)", "ratio to 12-36 h median"))
        ax.legend(loc="upper left", fontsize=7.5, frameon=False, ncol=4)
    axes[-1].set_xlabel(L("실제 시각", "real time"))
    fig.suptitle(L("세트별 속도 RMS(10~1000Hz, fs 20,480 가정) 기준 대비 배율 — 15분 넘는 틈에서 선 끊김",
                   "Velocity RMS (10-1000 Hz, fs 20480 assumed) / baseline; lines break at gaps > 15 min"),
                 color=INK, fontsize=11)
    p = os.path.join(figdir, "fig1_velocity_rms.png")
    fig.savefig(p, dpi=130)
    plt.close(fig)
    return p


def fig2(out, figdir):
    z = np.load(os.path.join(out, "envelope_blocks.npz"))
    tl = pd.read_csv(os.path.join(out, "file_timeline.csv"), parse_dates=["time"])
    k = z["k"]
    sel = (k >= 5) & (k <= 400)
    items = [(s, i, c) for s in ("set1", "set2", "set3") for i, c in enumerate(z[f"{s}_channels"])]
    assert [(s, int(c)) for s, _, c in items] == [(s, c) for s in FAILED for c in FAILED[s]]
    fig, axes = plt.subplots(len(items), 1, figsize=(10, 14), constrained_layout=True, sharex=True)
    for ax, (s, i, c) in zip(axes, items):
        P = z[f"{s}_spec"][:, i, :][:, sel]
        db = 10 * np.log10(P / np.median(P, axis=1, keepdims=True))   # each block against its own floor
        t = tl[tl.set == s].set_index("file").time
        end = tl[(tl.set == s) & tl.end].time.iloc[0]
        h0 = ((end - t.reindex(z[f"{s}_first"])).dt.total_seconds() / 3600).to_numpy()
        im = ax.imshow(db, aspect="auto", origin="lower", cmap="Blues", vmin=0, vmax=15,
                       extent=[k[sel][0], k[sel][-1], -0.5, len(db) - 0.5], interpolation="nearest")
        ax.grid(False)
        tick = np.unique(np.linspace(0, len(db) - 1, min(len(db), 6)).round().astype(int))
        ax.set_yticks(tick, [f"{h0[j]:.0f}" for j in tick])
        ax.set_ylabel(L("블록 시작\n(종료 전 h)", "block start\n(h before end)"), linespacing=1.6)
        # right-aligned: the order labels sit above the left part of the first panel
        ax.set_title(f"{s.replace('set', 'Set ')} ch{c} ({BEARING[(s, int(c))]})", loc="right", color=INK)
        for j, (name, o) in enumerate(ORDERS.items()):
            if o * K_ASSUMED <= 400:
                ax.axvline(o * K_ASSUMED, color=COLORS[[1, 3, 2, 0][j]], lw=1, ls="--")
                if ax is axes[0]:
                    ax.text(o * K_ASSUMED, len(db) - 0.5, f" {name}", color=INK, fontsize=7.5,
                            va="bottom", rotation=90)
        ax.axvline(K_ASSUMED, color=INK2, lw=0.8, ls=":")
    axes[0].text(K_ASSUMED, len(z["set1_spec"]) - 0.5, " k_shaft", color=INK, fontsize=7.5,
                 va="bottom", rotation=90)
    axes[-1].set_xlabel(L("k (레코드당 주기 수)", "k (cycles per record)"))
    fig.colorbar(im, ax=axes, shrink=0.4, label=L("블록 안 중앙값 대비 dB", "dB over block median"))
    fig.suptitle(L("고장 채널 포락선 스펙트럼(대역 k 4,000~8,000 = fs 20,480 가정 시 4~8 kHz, 블록 평균)\n"
                   "점선 = 특성 차수 × k_shaft 33.75 (가정, 세트끼리 안 맞음)",
                   "Envelope spectra of failed channels (band k 4000-8000 = 4-8 kHz if fs 20480, block mean)\n"
                   "Dashed = order x k_shaft 33.75 (assumed; sets disagree)"),
                 color=INK, fontsize=10)
    p = os.path.join(figdir, "fig2_envelope_blocks.png")
    fig.savefig(p, dpi=130)
    plt.close(fig)
    return p


def fig3(out, figdir):
    s = pd.read_csv(os.path.join(out, "alarm_summary.csv"))
    s = s[(s.indicator == VEL) & (s["rule"] == "sigma")]
    cols = [("set1", "b3"), ("set1", "b4"), ("set2", "b1"), ("set3", "b3")]
    rows = [("lead_held_h", L("선행 시간 h\n(유지 경보, 실제 시간)", "lead time h\n(held alarm, real time)")),
            ("fa_a_n_48h", L("오경보(가) 건수\n(건강 채널, 48h 창)", "false alarms A\n(healthy ch., 48 h window)")),
            ("fa_b_n", L("오경보(나) 건수\n(고장 채널 앞선 구간)", "false alarms B\n(earlier episodes, failed ch.)"))]
    fig, axes = plt.subplots(3, 4, figsize=(12, 8), constrained_layout=True, sharex=True, sharey="row")
    for j, (st, b) in enumerate(cols):
        for i, (col, lab) in enumerate(rows):
            ax = axes[i, j]
            # second baseline dashed with square markers so equal values stay visible and colour is not the only cue
            for c, base, ls, mk, dx in zip(COLORS, ["12-36h", "24-48h"], ["-", "--"], ["o", "s"], [-0.1, 0.1]):
                g = s[(s.set == st) & (s.bearing == b) & (s.baseline == base)].sort_values("k")
                assert len(g) == 5, (st, b, base)
                ax.plot(g.k, g[col], color=c, lw=2, ls=ls, marker=mk, ms=5, label=L(f"기준 {base}", f"baseline {base}"))
                miss = g[g[col].isna()]
                # nudged sideways so a no-alarm mark on both baselines shows twice
                ax.plot(miss.k + dx, np.zeros(len(miss)), ls="none", marker="x", color=c, ms=7)
            if i == 0:
                ax.set_title(f"{st.replace('set', 'Set ')} {b}", color=INK)
            if j == 0:
                ax.set_ylabel(lab, linespacing=1.6)
    axes[0, 0].legend(frameon=False, fontsize=8)
    for ax in axes[-1]:
        ax.set_xlabel("k (MAD)")
        ax.set_xticks([3, 4, 5, 6, 8])
    fig.suptitle(L("임계값 k·기준 구간별 선행 시간과 오경보 — 속도 RMS(fs 20,480 가정), x 표시 = 경보 없음(0에 표시)",
                   "Lead time and false alarms by k and baseline - velocity RMS (fs 20480); x = no alarm (drawn at 0)"),
                 color=INK, fontsize=10)
    p = os.path.join(figdir, "fig3_lead_false.png")
    fig.savefig(p, dpi=130)
    plt.close(fig)
    return p


def main():
    selfcheck()
    stats, out, figdir = sys.argv[1:4]
    os.makedirs(figdir, exist_ok=True)
    print("korean font:", KO)
    for p in (fig1(stats, out, figdir), fig2(out, figdir), fig3(out, figdir)):
        print("wrote", p)


if __name__ == "__main__":
    main()
