"""Proper Scoring Rules, Calibration Diagnostics (TARP, Adaptive ECE, L-C2ST),
and Independent Physical Evaluation Metrics.

Anti-TARP-Gaming Discipline:
TARP is ALWAYS computed alongside Continuous Energy Score (or Brier + NLL) and
L-C2ST so unconditional prior baselines (NC2) cannot game marginal coverage.
"""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler


def continuous_energy_score_np(samples: np.ndarray, truth: np.ndarray) -> float:
    """Strictly proper Continuous Energy Score: E||Z - z*||_2 - 0.5 * E||Z - Z'||_2.

    Args:
        samples: [N, M, ...] posterior draws
        truth:   [N, ...] ground truth
    """
    N, M = samples.shape[0], samples.shape[1]
    s = samples.reshape(N, M, -1).astype(np.float64)
    y = truth.reshape(N, 1, -1).astype(np.float64)
    term1 = np.mean(np.linalg.norm(s - y, axis=-1), axis=-1)  # [N]
    # Pairwise distances across M draws
    diff = s[:, :, None, :] - s[:, None, :, :]
    pdist = np.linalg.norm(diff, axis=-1)  # [N, M, M]
    term2 = np.sum(pdist, axis=(-1, -2)) / max(M * (M - 1), 1)
    return float(np.mean(term1 - 0.5 * term2))


def whitened_tarp_ecp_error(
    samples: np.ndarray,
    truth: np.ndarray,
    n_alpha: int = 21,
    seed: int = 42,
) -> float:
    """Whitened TARP Expected Coverage Error (Lemos et al., ICML 2023).

    Standardizes dimensions using ground-truth empirical mean/std to avoid
    scale distortion across mixed physical units, then draws random reference
    points in the empirical bounding box and measures integral |ECP(alpha) - alpha|.
    """
    rng = np.random.default_rng(seed)
    N, M = samples.shape[0], samples.shape[1]
    s = samples.reshape(N, M, -1).astype(np.float64)
    y = truth.reshape(N, -1).astype(np.float64)

    mu = np.mean(y, axis=0, keepdims=True)
    sd = np.std(y, axis=0, keepdims=True) + 1e-6
    sw = (s - mu[:, None, :]) / sd[:, None, :]
    yw = (y - mu) / sd

    # Draw random reference points uniformly over whitened hypercube [-2.5, 2.5]^D
    D = yw.shape[-1]
    refs = rng.uniform(-2.5, 2.5, size=(N, D))
    d_truth = np.linalg.norm(yw - refs, axis=-1)              # [N]
    d_samps = np.linalg.norm(sw - refs[:, None, :], axis=-1)  # [N, M]
    f_vals = np.mean(d_samps < d_truth[:, None], axis=-1)     # [N] in [0, 1]

    alphas = np.linspace(0.0, 1.0, n_alpha)
    ecp = np.array([float(np.mean(f_vals <= a)) for a in alphas])
    return float(np.mean(np.abs(ecp - alphas)))


def adaptive_ece_np(probs: np.ndarray, labels: np.ndarray, n_bins: int = 10) -> float:
    """Adaptive Equal-Mass Expected Calibration Error (no empty fixed-width bins)."""
    conf = np.max(probs, axis=-1)
    preds = np.argmax(probs, axis=-1)
    acc = (preds == labels).astype(np.float64)

    order = np.argsort(conf)
    conf_s = conf[order]
    acc_s = acc[order]
    bins = np.array_split(np.arange(len(conf_s)), min(n_bins, len(conf_s)))
    ece = 0.0
    n_tot = float(len(conf_s))
    for b in bins:
        if len(b) == 0:
            continue
        ece += (len(b) / n_tot) * abs(float(np.mean(acc_s[b])) - float(np.mean(conf_s[b])))
    return float(ece)


def multiclass_brier_nll_entropy(probs: np.ndarray, labels: np.ndarray) -> dict[str, float]:
    """Strictly proper multi-class Brier score, NLL (nats), accuracy, and entropy (bits)."""
    p = np.clip(probs.astype(np.float64), 1e-7, 1.0)
    p = p / np.sum(p, axis=-1, keepdims=True)
    n, k = p.shape
    oh = np.zeros_like(p)
    oh[np.arange(n), labels.astype(int)] = 1.0

    brier = float(np.mean(np.sum((p - oh) ** 2, axis=-1)))
    nll = float(-np.mean(np.log(p[np.arange(n), labels.astype(int)])))
    acc = float(np.mean(np.argmax(p, axis=-1) == labels))
    entropy_bits = float(np.mean(-np.sum(p * np.log2(p), axis=-1)))
    ece = adaptive_ece_np(p, labels, n_bins=10)
    return {
        "top1_acc": acc,
        "brier": brier,
        "nll_nats": nll,
        "adaptive_ece": ece,
        "entropy_bits": entropy_bits,
    }


def lc2st_accuracy(
    cond_feats: np.ndarray,
    samples: np.ndarray,
    truth: np.ndarray,
    max_n: int = 800,
    seed: int = 42,
) -> float:
    """Local Classifier Two-Sample Test (L-C2ST, Linhart et al. NeurIPS 2023).

    Tests whether (y, z_true) is conditionally distinguishable from (y, z_sample).
    Ideal perfectly calibrated posterior -> 0.50; severe miscalibration -> 0.70-1.00.
    """
    rng = np.random.default_rng(seed)
    N = min(len(truth), max_n)
    idx = rng.choice(len(truth), size=N, replace=False) if len(truth) > N else np.arange(N)

    y_f = cond_feats[idx].reshape(N, -1).astype(np.float64)
    z_tr = truth[idx].reshape(N, -1).astype(np.float64)
    # Draw 1 random posterior sample per conditioning item
    m_idx = rng.integers(0, samples.shape[1], size=N)
    z_sa = samples[idx, m_idx].reshape(N, -1).astype(np.float64)

    # Compress very high-dim vectors (e.g. Track A 64*6=384) via strided subsampling for fast, stable CV
    if z_tr.shape[1] > 32:
        step_z = max(1, z_tr.shape[1] // 24)
        z_tr = z_tr[:, ::step_z]
        z_sa = z_sa[:, ::step_z]
    if y_f.shape[1] > 32:
        step_y = max(1, y_f.shape[1] // 24)
        y_f = y_f[:, ::step_y]

    X = np.concatenate([np.concatenate([y_f, z_tr], axis=-1), np.concatenate([y_f, z_sa], axis=-1)], axis=0)
    cls = np.concatenate([np.ones(N, dtype=int), np.zeros(N, dtype=int)], axis=0)

    scaler = StandardScaler()
    Xs = scaler.fit_transform(X)
    skf = StratifiedKFold(n_splits=4, shuffle=True, random_state=seed)
    accs = []
    for tr_i, te_i in skf.split(Xs, cls):
        clf = MLPClassifier(hidden_layer_sizes=(48, 24), max_iter=300, early_stopping=True, random_state=seed, alpha=0.05)
        try:
            clf.fit(Xs[tr_i], cls[tr_i])
            accs.append(float(np.mean(clf.predict(Xs[te_i]) == cls[te_i])))
        except Exception:
            lr = LogisticRegression(max_iter=200)
            lr.fit(Xs[tr_i], cls[tr_i])
            accs.append(float(np.mean(lr.predict(Xs[te_i]) == cls[te_i])))
    return float(np.mean(accs))


def track_a_physical_metrics(
    z_samples_phys: np.ndarray,
    z_true_phys: np.ndarray,
    contact_true: np.ndarray,
) -> dict[str, float]:
    """Independent physical evaluation metrics for Track A (PhysInk).

    Args:
        z_samples_phys: [N, M, T, 6] decoded physical posterior draws
        z_true_phys:    [N, T, 6] ground truth physical state
        contact_true:   [N, T] ground truth binary contact mask
    """
    mean_pred = np.mean(z_samples_phys, axis=1)  # [N, T, 6]
    # 2D nib RMSE (mm) over all frames and over contact-only frames
    sq_err = np.sum((mean_pred[:, :, 0:2] - z_true_phys[:, :, 0:2]) ** 2, axis=-1)
    tip_rmse_all = float(np.sqrt(np.mean(sq_err)))
    c_mask = contact_true > 0.5
    tip_rmse_contact = float(np.sqrt(np.mean(sq_err[c_mask]))) if np.any(c_mask) else tip_rmse_all

    # Contact classification F1 using physical state (force > 0.15 and z_height < 0.45 mm)
    c_pred = (mean_pred[:, :, 3] > 0.15) & (mean_pred[:, :, 2] < 0.45)
    tp = float(np.sum(c_pred & c_mask))
    fp = float(np.sum(c_pred & (~c_mask)))
    fn = float(np.sum((~c_pred) & c_mask))
    contact_f1 = (2.0 * tp) / max(2.0 * tp + fp + fn, 1.0)

    # Unilateral complementarity violation: mean |z * force| across samples
    comp_viol = float(np.mean(np.abs(z_samples_phys[:, :, :, 2] * z_samples_phys[:, :, :, 3])))

    # Continuous Energy Score & Whitened TARP on 2D tip trajectory (x, y)
    es_xy = continuous_energy_score_np(z_samples_phys[:, :, :, 0:2], z_true_phys[:, :, 0:2])
    tarp_xy = whitened_tarp_ecp_error(z_samples_phys[:, :, ::4, 0:2], z_true_phys[:, ::4, 0:2])

    return {
        "tip_rmse_mm": tip_rmse_all,
        "tip_rmse_contact_mm": tip_rmse_contact,
        "contact_f1": contact_f1,
        "comp_violation": comp_viol,
        "energy_score_xy": es_xy,
        "tarp_err_xy": tarp_xy,
    }


def mean_and_ci95(values: list[float]) -> dict[str, float]:
    arr = np.asarray(values, dtype=np.float64)
    mean = float(np.mean(arr))
    if len(arr) <= 1:
        return {"mean": round(mean, 5), "std": 0.0, "ci95": 0.0, "n": len(arr)}
    std = float(np.std(arr, ddof=1))
    # Student-t critical values for small seed counts (n=3 -> 4.303, n=5 -> 2.776)
    t_crit = {2: 12.706, 3: 4.303, 4: 3.182, 5: 2.776, 6: 2.571}.get(len(arr), 1.96)
    ci95 = float(t_crit * std / np.sqrt(len(arr)))
    return {"mean": round(mean, 5), "std": round(std, 5), "ci95": round(ci95, 5), "n": len(arr)}
