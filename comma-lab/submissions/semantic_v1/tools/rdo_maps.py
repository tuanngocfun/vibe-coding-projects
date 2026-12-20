#!/usr/bin/env python3
"""Deterministic Rate-Distortion Optimization (RDO) over semantic label maps.

Optimizes semantic maps ``M`` against the exact challenge marginal trade-off
between compressed map bitstream length and frozen ``SegNet(dither(renderer(M)))``
pixel distortion relative to the **original** unmodified ``orig_maps``:

    BYTES_PER_SEG_FLIP = (100.0 / 117964800.0) / (25.0 / 37545489.0) = 1.273108...
    BITS_PER_SEG_FLIP  = 8.0 * BYTES_PER_SEG_FLIP                   = 10.184866...

Algorithm per outer pass:
1. Compute exact per-pixel bit cost ``bmap = bit_cost_map(cur_maps, bottom_up=...)``
   and baseline ``SegNet`` predictions/errors against read-only ``orig_maps``.
2. Propose candidate edits per frame:
   - (a) Temporal 1-frame flicker (``A-B-A``): ``M[t-1] == M[t+1] != M[t]``.
   - (b) High-cost spatial boundary outlier: ``bmap[t, y, x] > bit_threshold``,
     replaced with the modal 4-neighbor class (or ``M[t-1, y, x]`` if different).
3. Partition each frame's candidates into checkerboard non-interfering batches
   by ``((y // min_spacing) % 2, (x // min_spacing) % 2)`` while enforcing
   ``max(|dy|, |dx|) >= min_spacing`` (implying Euclidean distance ``>= min_spacing``
   and disjoint ``min_spacing x min_spacing`` local evaluation patches).
4. Evaluate each batch in fast batched ``SegNet`` forward passes to measure exact
   local ``delta_seg`` and conservative local surrogate ``est_delta_bits``.
5. Two-phase commit with 2-tier exact verification gate:
   - Phase 1: zero-distortion / error-reducing edits (``delta_seg <= 0``).
   - Phase 2: lossy edits satisfying ``est_delta_bits > BITS_PER_SEG_FLIP * delta_seg``.
   After each phase, re-encode with exact ``codec.map_coder.encode`` and re-score
   ALL frames with exact ``dither_to_raw -> F.interpolate -> SegNet``. Accept the
   phase ONLY if exact ``100 * seg_dist + 25 * (len(blob) / 37545489)`` strictly
   decreases; otherwise roll back.
"""

from __future__ import annotations

import os

os.environ["NVIDIA_TF32_OVERRIDE"] = "0"

import argparse
import json
import random
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

SUBMISSION_ROOT = Path(__file__).resolve().parents[1]
if str(SUBMISSION_ROOT) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_ROOT))

from codec.dither import dither_to_raw
from codec.map_coder import bit_cost_map, encode
from codec.renderer import SemanticRenderer, load_weights

ORIG_VIDEO_BYTES = 37_545_489
TOTAL_SEG_PIXELS = 600 * 384 * 512  # 117_964_800
BYTES_PER_SEG_FLIP = (100.0 / float(TOTAL_SEG_PIXELS)) / (25.0 / float(ORIG_VIDEO_BYTES))
BITS_PER_SEG_FLIP = 8.0 * BYTES_PER_SEG_FLIP

NUM_CLASSES = 5

PredictBatchFn = Callable[[np.ndarray], np.ndarray]


@dataclass(frozen=True)
class Candidate:
    """A single proposed pixel edit in frame ``t``."""

    t: int
    y: int
    x: int
    new_class: int
    bit_cost: float
    kind: str  # "flicker" or "outlier"


@dataclass(frozen=True)
class EvaluatedCandidate:
    """A candidate enriched with local exact ``delta_seg`` and surrogate ``est_delta_bits``."""

    cand: Candidate
    delta_seg: int
    est_delta_bits: float

    def lagrangian_gain(self, bits_per_flip: float = BITS_PER_SEG_FLIP) -> float:
        return self.est_delta_bits - bits_per_flip * float(self.delta_seg)


def partial_score(seg_dist: float, blob_bytes: int) -> float:
    """Exact challenge partial score: ``100 * seg_dist + 25 * (blob_bytes / 37545489)``."""
    return 100.0 * float(seg_dist) + 25.0 * (float(blob_bytes) / float(ORIG_VIDEO_BYTES))


def _configure_determinism(seed: int = 1234) -> None:
    os.environ["NVIDIA_TF32_OVERRIDE"] = "0"
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def _load_segnet(repo: Path, device: torch.device) -> nn.Module:
    repo_str = str(repo.resolve())
    if repo_str not in sys.path:
        sys.path.insert(0, repo_str)
    import modules  # type: ignore
    from safetensors.torch import load_file  # type: ignore

    segnet_path = repo / "models" / "segnet.safetensors"
    if not segnet_path.is_file():
        raise FileNotFoundError(f"SegNet weights not found at {segnet_path}")

    segnet = modules.SegNet()
    sd = load_file(str(segnet_path), device=str(device))
    segnet.load_state_dict(sd)
    segnet.to(device)
    segnet.eval()
    for p in segnet.parameters():
        p.requires_grad_(False)
    return segnet


def make_segnet_predictor(
    renderer: SemanticRenderer,
    segnet: nn.Module,
    device: torch.device,
    batch_size: int = 16,
) -> PredictBatchFn:
    """Return a batched predictor executing exact ``renderer -> dither_to_raw -> interpolate -> SegNet``."""
    renderer.eval()
    segnet.eval()

    @torch.no_grad()
    def _predict(maps_batch: np.ndarray) -> np.ndarray:
        arr = np.ascontiguousarray(maps_batch, dtype=np.uint8)
        n, h, w = arr.shape
        out = np.empty((n, h, w), dtype=np.uint8)
        for start in range(0, n, batch_size):
            end = min(start + batch_size, n)
            mb = torch.from_numpy(arr[start:end]).to(device=device, dtype=torch.long)
            rgb = renderer(mb)
            raw_u8 = dither_to_raw(rgb)
            seg_in = F.interpolate(
                raw_u8.to(torch.float32),
                size=(384, 512),
                mode="bilinear",
                align_corners=False,
            )
            preds = segnet(seg_in).argmax(dim=1)
            out[start:end] = preds.to(torch.uint8).cpu().numpy()
        return out

    return _predict


def score_maps(
    predict_fn: PredictBatchFn,
    cur_maps: np.ndarray,
    orig_maps: np.ndarray,
) -> Tuple[np.ndarray, int, float]:
    """Predict on ``cur_maps`` and measure exact errors/distortion against read-only ``orig_maps``."""
    preds = predict_fn(cur_maps)
    if preds.shape != orig_maps.shape:
        raise ValueError(f"Prediction shape {preds.shape} does not match orig_maps {orig_maps.shape}")
    total_errors = int(np.count_nonzero(preds != orig_maps))
    total_pixels = int(orig_maps.size)
    seg_dist = float(total_errors) / float(total_pixels) if total_pixels > 0 else 0.0
    return preds, total_errors, seg_dist


def _modal_neighbor_class(
    frame: np.ndarray,
    prev_frame: Optional[np.ndarray],
    y: int,
    x: int,
) -> Optional[int]:
    """Return modal 4-neighbor class if different from ``frame[y, x]``, else ``prev_frame[y, x]``."""
    h, w = frame.shape
    cur_c = int(frame[y, x])
    counts = [0] * NUM_CLASSES
    if y > 0:
        counts[int(frame[y - 1, x])] += 1
    if y + 1 < h:
        counts[int(frame[y + 1, x])] += 1
    if x > 0:
        counts[int(frame[y, x - 1])] += 1
    if x + 1 < w:
        counts[int(frame[y, x + 1])] += 1

    best_c = 0
    best_cnt = counts[0]
    for c in range(1, NUM_CLASSES):
        if counts[c] > best_cnt:
            best_cnt = counts[c]
            best_c = c

    if best_cnt > 0 and best_c != cur_c:
        return best_c
    if prev_frame is not None:
        prev_c = int(prev_frame[y, x])
        if prev_c != cur_c:
            return prev_c
    return None


def propose_candidates(
    cur_maps: np.ndarray,
    bmap: np.ndarray,
    bit_threshold: float = 3.0,
    max_candidates_per_frame: int = 128,
) -> List[List[Candidate]]:
    """Propose high-ROI temporal flicker (A-B-A) and high-cost boundary outlier edits per frame."""
    if cur_maps.ndim != 3 or bmap.shape != cur_maps.shape:
        raise ValueError(f"Expected matching 3D shapes, got maps={cur_maps.shape}, bmap={bmap.shape}")
    if max_candidates_per_frame < 0:
        raise ValueError(f"max_candidates_per_frame must be >= 0, got {max_candidates_per_frame}")

    n, _h, _w = cur_maps.shape
    per_frame: List[List[Candidate]] = []

    for t in range(n):
        if max_candidates_per_frame == 0:
            per_frame.append([])
            continue

        frame = cur_maps[t]
        prev_frame = cur_maps[t - 1] if t > 0 else None
        fbits = bmap[t]

        seen: Dict[Tuple[int, int], Candidate] = {}

        # (a) Temporal 1-frame flicker (A-B-A)
        if 0 < t < n - 1:
            flicker_mask = (cur_maps[t - 1] == cur_maps[t + 1]) & (frame != cur_maps[t - 1])
            if np.any(flicker_mask):
                ys, xs = np.nonzero(flicker_mask)
                for y_i, x_i in zip(ys.tolist(), xs.tolist()):
                    new_c = int(cur_maps[t - 1, y_i, x_i])
                    seen[(y_i, x_i)] = Candidate(
                        t=t,
                        y=y_i,
                        x=x_i,
                        new_class=new_c,
                        bit_cost=float(fbits[y_i, x_i]),
                        kind="flicker",
                    )

        # (b) High-cost spatial boundary outlier
        outlier_mask = fbits > bit_threshold
        if np.any(outlier_mask):
            ys, xs = np.nonzero(outlier_mask)
            for y_i, x_i in zip(ys.tolist(), xs.tolist()):
                if (y_i, x_i) in seen:
                    continue
                new_c = _modal_neighbor_class(frame, prev_frame, y_i, x_i)
                if new_c is None:
                    continue
                seen[(y_i, x_i)] = Candidate(
                    t=t,
                    y=y_i,
                    x=x_i,
                    new_class=new_c,
                    bit_cost=float(fbits[y_i, x_i]),
                    kind="outlier",
                )

        cands = sorted(
            seen.values(),
            key=lambda c: (-c.bit_cost, 0 if c.kind == "flicker" else 1, c.y, c.x),
        )
        per_frame.append(cands[:max_candidates_per_frame])

    return per_frame


def partition_checkerboard_batches(
    candidates: Sequence[Candidate],
    min_spacing: int = 48,
) -> List[List[Candidate]]:
    """Partition candidates by checkerboard parity ``((y // s) % 2, (x // s) % 2)``.

    Also enforces ``max(|dy|, |dx|) >= min_spacing`` between every pair inside a batch,
    which guarantees both Euclidean distance ``>= min_spacing`` and disjoint
    ``min_spacing x min_spacing`` local evaluation patches.
    """
    if min_spacing < 1:
        raise ValueError(f"min_spacing must be >= 1, got {min_spacing}")

    buckets: Dict[Tuple[int, int], List[Candidate]] = {
        (0, 0): [],
        (0, 1): [],
        (1, 0): [],
        (1, 1): [],
    }
    ordered = sorted(
        candidates,
        key=lambda c: (-c.bit_cost, 0 if c.kind == "flicker" else 1, c.y, c.x),
    )
    for c in ordered:
        parity = ((c.y // min_spacing) % 2, (c.x // min_spacing) % 2)
        buckets[parity].append(c)

    batches: List[List[Candidate]] = []
    for parity in ((0, 0), (0, 1), (1, 0), (1, 1)):
        parity_batches: List[List[Candidate]] = []
        for c in buckets[parity]:
            placed = False
            for batch in parity_batches:
                if all(max(abs(c.y - o.y), abs(c.x - o.x)) >= min_spacing for o in batch):
                    batch.append(c)
                    placed = True
                    break
            if not placed:
                parity_batches.append([c])
        batches.extend(parity_batches)

    return batches


def estimate_delta_bits(
    maps: np.ndarray,
    bmap: np.ndarray,
    cand: Candidate,
) -> float:
    """Conservative local surrogate for bits saved by applying ``cand``."""
    n, h, w = maps.shape
    t, y, x, new_c = cand.t, cand.y, cand.x, cand.new_class
    old_c = int(maps[t, y, x])
    if new_c == old_c:
        return 0.0

    old_bit = float(bmap[t, y, x])
    agree_new = 0
    if y > 0 and int(maps[t, y - 1, x]) == new_c:
        agree_new += 1
    if y + 1 < h and int(maps[t, y + 1, x]) == new_c:
        agree_new += 1
    if x > 0 and int(maps[t, y, x - 1]) == new_c:
        agree_new += 1
    if x + 1 < w and int(maps[t, y, x + 1]) == new_c:
        agree_new += 1
    if t > 0 and int(maps[t - 1, y, x]) == new_c:
        agree_new += 2

    if agree_new >= 5:
        est_new = 0.25
    elif agree_new >= 4:
        est_new = 0.50
    elif agree_new >= 3:
        est_new = 1.00
    elif agree_new >= 2:
        est_new = 1.75
    elif agree_new >= 1:
        est_new = 3.00
    else:
        est_new = old_bit

    downstream_bonus = 0.0
    if t + 1 < n and int(maps[t + 1, y, x]) == new_c:
        downstream_bonus = max(0.0, float(bmap[t + 1, y, x]) - 0.5)

    return (old_bit - est_new) + downstream_bonus


def evaluate_candidate_batches(
    predict_fn: PredictBatchFn,
    cur_maps: np.ndarray,
    orig_maps: np.ndarray,
    base_preds: np.ndarray,
    bmap: np.ndarray,
    per_frame_cands: Sequence[Sequence[Candidate]],
    min_spacing: int,
    eval_batch_size: int = 16,
) -> List[EvaluatedCandidate]:
    """Evaluate all checkerboard batches across frames and return local ``delta_seg``/``est_delta_bits``."""
    _n, h, w = cur_maps.shape
    half = min_spacing // 2

    jobs: List[Tuple[int, List[Candidate]]] = []
    for t, cands in enumerate(per_frame_cands):
        if not cands:
            continue
        for batch in partition_checkerboard_batches(cands, min_spacing=min_spacing):
            jobs.append((t, batch))

    evaluated: List[EvaluatedCandidate] = []
    for start in range(0, len(jobs), eval_batch_size):
        chunk = jobs[start : start + eval_batch_size]
        frames = np.empty((len(chunk), h, w), dtype=np.uint8)
        for i, (t, batch) in enumerate(chunk):
            frame = cur_maps[t].copy()
            for c in batch:
                frame[c.y, c.x] = c.new_class
            frames[i] = frame

        new_preds = predict_fn(frames)
        for i, (t, batch) in enumerate(chunk):
            orig_t = orig_maps[t]
            base_p = base_preds[t]
            new_p = new_preds[i]
            for c in batch:
                y0 = max(0, c.y - half)
                y1 = min(h, c.y - half + min_spacing)
                x0 = max(0, c.x - half)
                x1 = min(w, c.x - half + min_spacing)
                old_err = int(np.count_nonzero(base_p[y0:y1, x0:x1] != orig_t[y0:y1, x0:x1]))
                new_err = int(np.count_nonzero(new_p[y0:y1, x0:x1] != orig_t[y0:y1, x0:x1]))
                delta_seg = new_err - old_err
                est_db = estimate_delta_bits(cur_maps, bmap, c)
                evaluated.append(EvaluatedCandidate(cand=c, delta_seg=delta_seg, est_delta_bits=est_db))

    return evaluated


def _select_non_interfering(
    items: Sequence[EvaluatedCandidate],
    min_spacing: int,
    reserved: Dict[int, List[Tuple[int, int]]],
    bits_per_flip: float,
) -> List[EvaluatedCandidate]:
    """Greedily pick highest-ROI non-interfering edits per frame."""
    ordered = sorted(
        items,
        key=lambda e: (
            -e.lagrangian_gain(bits_per_flip),
            e.delta_seg,
            e.cand.t,
            e.cand.y,
            e.cand.x,
        ),
    )
    selected: List[EvaluatedCandidate] = []
    for ev in ordered:
        c = ev.cand
        placed = reserved.setdefault(c.t, [])
        if any(max(abs(c.y - py), abs(c.x - px)) < min_spacing for py, px in placed):
            continue
        placed.append((c.y, c.x))
        selected.append(ev)
    return selected


def run_rdo(
    orig_maps: np.ndarray,
    predict_fn: PredictBatchFn,
    *,
    bottom_up: bool = True,
    bit_threshold: float = 3.0,
    max_candidates_per_frame: int = 128,
    min_spacing: int = 48,
    passes: int = 2,
    eval_batch_size: int = 16,
    bits_per_flip: float = BITS_PER_SEG_FLIP,
    verbose: bool = True,
) -> Tuple[np.ndarray, bytes, Dict[str, object]]:
    """Run multi-pass deterministic RDO over ``orig_maps`` with 2-tier exact verification."""
    orig = np.ascontiguousarray(orig_maps, dtype=np.uint8)
    if orig.ndim != 3:
        raise ValueError(f"Expected 3D (N, H, W) maps, got {orig.shape}")

    t_start = time.perf_counter()
    cur_maps = orig.copy()
    cur_blob = encode(cur_maps, bottom_up=bottom_up)
    cur_preds, cur_errors, cur_seg_dist = score_maps(predict_fn, cur_maps, orig)
    cur_score = partial_score(cur_seg_dist, len(cur_blob))

    before_stats = {
        "bytes": len(cur_blob),
        "total_errors": cur_errors,
        "segnet_dist": cur_seg_dist,
        "partial_score": cur_score,
    }

    if verbose:
        print(
            f"[rdo] init: bytes={len(cur_blob):,} total_errors={cur_errors} "
            f"segnet_dist={cur_seg_dist:.8f} partial_score={cur_score:.8f} "
            f"(lambda={bits_per_flip:.4f} bits/flip)",
            flush=True,
        )

    total_zero_dist_edits = 0
    total_lossy_edits = 0
    pass_logs: List[Dict[str, object]] = []

    for pass_idx in range(passes):
        p_start = time.perf_counter()
        pass_before_score = cur_score
        pass_before_bytes = len(cur_blob)
        pass_before_errors = cur_errors

        bmap = bit_cost_map(cur_maps, bottom_up=bottom_up)
        per_frame_cands = propose_candidates(
            cur_maps,
            bmap,
            bit_threshold=bit_threshold,
            max_candidates_per_frame=max_candidates_per_frame,
        )
        n_proposed = sum(len(c) for c in per_frame_cands)

        evaluated = evaluate_candidate_batches(
            predict_fn=predict_fn,
            cur_maps=cur_maps,
            orig_maps=orig,
            base_preds=cur_preds,
            bmap=bmap,
            per_frame_cands=per_frame_cands,
            min_spacing=min_spacing,
            eval_batch_size=eval_batch_size,
        )

        # Phase 1: zero-distortion / error-reducing edits ("free bits")
        p1_pool = [
            e
            for e in evaluated
            if e.delta_seg <= 0
            and e.lagrangian_gain(bits_per_flip) > 0.0
            and (e.delta_seg < 0 or e.est_delta_bits > 0.0)
        ]
        reserved_p1: Dict[int, List[Tuple[int, int]]] = {}
        p1_selected = _select_non_interfering(p1_pool, min_spacing, reserved_p1, bits_per_flip)

        p1_log: Dict[str, object] = {
            "pool": len(p1_pool),
            "selected": len(p1_selected),
            "accepted": False,
        }
        p1_accepted_count = 0
        reserved_for_p2: Dict[int, List[Tuple[int, int]]] = {}
        if p1_selected:
            cand_maps = cur_maps.copy()
            for ev in p1_selected:
                cand_maps[ev.cand.t, ev.cand.y, ev.cand.x] = ev.cand.new_class
            cand_blob = encode(cand_maps, bottom_up=bottom_up)
            cand_preds, cand_errors, cand_seg_dist = score_maps(predict_fn, cand_maps, orig)
            cand_score = partial_score(cand_seg_dist, len(cand_blob))

            p1_log.update(
                {
                    "cand_bytes": len(cand_blob),
                    "cand_errors": cand_errors,
                    "cand_segnet_dist": cand_seg_dist,
                    "cand_partial_score": cand_score,
                    "delta_bytes": len(cand_blob) - len(cur_blob),
                    "delta_errors": cand_errors - cur_errors,
                    "delta_partial_score": cand_score - cur_score,
                }
            )
            if cand_score < cur_score:
                cur_maps = cand_maps
                cur_blob = cand_blob
                cur_preds = cand_preds
                cur_errors = cand_errors
                cur_seg_dist = cand_seg_dist
                cur_score = cand_score
                p1_accepted_count = len(p1_selected)
                total_zero_dist_edits += p1_accepted_count
                reserved_for_p2 = reserved_p1
                p1_log["accepted"] = True

        # Phase 2: lossy edits passing exact Lagrangian threshold
        p2_pool = [
            e
            for e in evaluated
            if e.delta_seg > 0 and e.est_delta_bits > bits_per_flip * float(e.delta_seg)
        ]
        p2_selected = _select_non_interfering(p2_pool, min_spacing, reserved_for_p2, bits_per_flip)

        p2_log: Dict[str, object] = {
            "pool": len(p2_pool),
            "selected": len(p2_selected),
            "accepted": False,
        }
        p2_accepted_count = 0
        if p2_selected:
            cand_maps = cur_maps.copy()
            for ev in p2_selected:
                cand_maps[ev.cand.t, ev.cand.y, ev.cand.x] = ev.cand.new_class
            cand_blob = encode(cand_maps, bottom_up=bottom_up)
            cand_preds, cand_errors, cand_seg_dist = score_maps(predict_fn, cand_maps, orig)
            cand_score = partial_score(cand_seg_dist, len(cand_blob))

            p2_log.update(
                {
                    "cand_bytes": len(cand_blob),
                    "cand_errors": cand_errors,
                    "cand_segnet_dist": cand_seg_dist,
                    "cand_partial_score": cand_score,
                    "delta_bytes": len(cand_blob) - len(cur_blob),
                    "delta_errors": cand_errors - cur_errors,
                    "delta_partial_score": cand_score - cur_score,
                }
            )
            if cand_score < cur_score:
                cur_maps = cand_maps
                cur_blob = cand_blob
                cur_preds = cand_preds
                cur_errors = cand_errors
                cur_seg_dist = cand_seg_dist
                cur_score = cand_score
                p2_accepted_count = len(p2_selected)
                total_lossy_edits += p2_accepted_count
                p2_log["accepted"] = True

        pass_sec = time.perf_counter() - p_start
        pass_log = {
            "pass": pass_idx + 1,
            "proposed": n_proposed,
            "evaluated": len(evaluated),
            "before_bytes": pass_before_bytes,
            "before_errors": pass_before_errors,
            "before_partial_score": pass_before_score,
            "after_bytes": len(cur_blob),
            "after_errors": cur_errors,
            "after_segnet_dist": cur_seg_dist,
            "after_partial_score": cur_score,
            "delta_partial_score": cur_score - pass_before_score,
            "zero_dist_accepted": p1_accepted_count,
            "lossy_accepted": p2_accepted_count,
            "phase1": p1_log,
            "phase2": p2_log,
            "elapsed_sec": round(pass_sec, 3),
        }
        pass_logs.append(pass_log)

        if verbose:
            print(
                f"[rdo] pass {pass_idx + 1}/{passes}: proposed={n_proposed} "
                f"p1={p1_accepted_count}/{len(p1_selected)} "
                f"p2={p2_accepted_count}/{len(p2_selected)} "
                f"bytes={len(cur_blob):,} ({len(cur_blob) - pass_before_bytes:+d}) "
                f"errors={cur_errors} ({cur_errors - pass_before_errors:+d}) "
                f"score={cur_score:.8f} ({cur_score - pass_before_score:+.8f}) "
                f"({pass_sec:.2f}s)",
                flush=True,
            )

        # Early exit if neither phase improved the exact score
        if p1_accepted_count == 0 and p2_accepted_count == 0:
            break

    after_stats = {
        "bytes": len(cur_blob),
        "total_errors": cur_errors,
        "segnet_dist": cur_seg_dist,
        "partial_score": cur_score,
    }
    meta: Dict[str, object] = {
        "shape": list(orig.shape),
        "n_frames": int(orig.shape[0]),
        "bottom_up": bool(bottom_up),
        "bit_threshold": float(bit_threshold),
        "max_candidates_per_frame": int(max_candidates_per_frame),
        "min_spacing": int(min_spacing),
        "passes_requested": int(passes),
        "passes_run": len(pass_logs),
        "bytes_per_seg_flip": BYTES_PER_SEG_FLIP,
        "bits_per_seg_flip": bits_per_flip,
        "before": before_stats,
        "after": after_stats,
        "delta_bytes": after_stats["bytes"] - before_stats["bytes"],
        "delta_errors": after_stats["total_errors"] - before_stats["total_errors"],
        "delta_segnet_dist": after_stats["segnet_dist"] - before_stats["segnet_dist"],
        "delta_partial_score": after_stats["partial_score"] - before_stats["partial_score"],
        "accepted_edits": total_zero_dist_edits + total_lossy_edits,
        "zero_dist_edits": total_zero_dist_edits,
        "lossy_edits": total_lossy_edits,
        "total_changed_pixels": int(np.count_nonzero(cur_maps != orig)),
        "elapsed_sec": round(time.perf_counter() - t_start, 3),
        "pass_logs": pass_logs,
    }
    return cur_maps, cur_blob, meta


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, required=True, help="Comma challenge repo path.")
    p.add_argument("--maps", type=Path, required=True, help="Original DALI maps.npy (N, 384, 512) uint8.")
    p.add_argument("--renderer-weights", type=Path, required=True, help="Path to renderer_weights.bin.")
    p.add_argument("--out-dir", type=Path, required=True, help="Output directory for rdo_maps.npy, maps_rdo.bin, rdo_meta.json.")
    p.add_argument("--bottom-up", type=int, choices=(0, 1), default=1, help="Map coder scan direction (1=bottom-up, 0=top-down).")
    p.add_argument("--bit-threshold", type=float, default=3.0, help="Propose outlier edits where bit_cost > threshold.")
    p.add_argument("--max-candidates-per-frame", type=int, default=128, help="Max proposed edits per frame.")
    p.add_argument("--min-spacing", type=int, default=48, help="Checkerboard spatial separation between parallel edits.")
    p.add_argument("--passes", type=int, default=2, help="Outer RDO passes re-running exact bit_cost_map.")
    p.add_argument("--max-frames", type=int, default=None, help="Optional frame limit for fast testing.")
    p.add_argument("--batch-size", type=int, default=16, help="Batch size for SegNet forward passes.")
    p.add_argument("--device", type=str, default="cuda", help="Device to run renderer and SegNet on.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    _configure_determinism(1234)
    device = torch.device(args.device)
    bottom_up = bool(args.bottom_up)

    orig_maps = np.load(str(args.maps))
    if orig_maps.ndim != 3 or orig_maps.dtype != np.uint8:
        raise ValueError(f"Expected 3D uint8 maps.npy, got shape={orig_maps.shape}, dtype={orig_maps.dtype}")
    if args.max_frames is not None:
        if args.max_frames <= 0:
            raise ValueError(f"--max-frames must be positive, got {args.max_frames}")
        orig_maps = orig_maps[: args.max_frames]
    orig_maps = np.ascontiguousarray(orig_maps)

    renderer = load_weights(args.renderer_weights.read_bytes(), device=device)
    segnet = _load_segnet(args.repo, device=device)
    predict_fn = make_segnet_predictor(renderer, segnet, device=device, batch_size=args.batch_size)

    rdo_maps, rdo_blob, meta = run_rdo(
        orig_maps=orig_maps,
        predict_fn=predict_fn,
        bottom_up=bottom_up,
        bit_threshold=args.bit_threshold,
        max_candidates_per_frame=args.max_candidates_per_frame,
        min_spacing=args.min_spacing,
        passes=args.passes,
        eval_batch_size=args.batch_size,
        bits_per_flip=BITS_PER_SEG_FLIP,
        verbose=True,
    )

    out_dir = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    np.save(str(out_dir / "rdo_maps.npy"), rdo_maps)
    (out_dir / "maps_rdo.bin").write_bytes(rdo_blob)
    (out_dir / "rdo_meta.json").write_text(json.dumps(meta, indent=2) + "\n")

    print(
        f"DONE: bytes {meta['before']['bytes']:,} -> {meta['after']['bytes']:,} "
        f"({meta['delta_bytes']:+d}), segnet_dist {meta['before']['segnet_dist']:.8f} -> "
        f"{meta['after']['segnet_dist']:.8f}, partial_score {meta['before']['partial_score']:.8f} -> "
        f"{meta['after']['partial_score']:.8f} ({meta['delta_partial_score']:+.8f}), "
        f"edits={meta['accepted_edits']} (zero_dist={meta['zero_dist_edits']}, lossy={meta['lossy_edits']})"
    )


if __name__ == "__main__":
    main()
