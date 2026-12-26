"""Step 0: Live environment, MIG, CUDA, MuJoCo & Warp preflight audit.

Probes live installed package versions (no blind version pins), GPU/MIG slice
headroom, and mujoco_warp MIG compatibility, writing manifests to both
/data/ngocnt/physcal-flow/manifests/ and the lightweight git repo manifests/.
"""

from __future__ import annotations

import json
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any


def _run_cmd(cmd: list[str], timeout: int = 15) -> str:
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.STDOUT, timeout=timeout)
        return out.decode("utf-8", errors="replace").strip()
    except Exception as exc:
        return f"ERROR: {exc}"


def _probe_mujoco_warp() -> dict[str, Any]:
    """Run an isolated subprocess probe for mujoco_warp on the current CUDA/MIG device."""
    code = (
        "import mujoco, warp as wp, mujoco_warp as mjw; "
        "wp.init(); "
        "xml = '<mujoco><worldbody><geom type=\"plane\" size=\"1 1 0.1\"/>"
        "<body pos=\"0 0 0.1\"><freejoint/><geom type=\"box\" size=\"0.008 0.008 0.008\"/></body>"
        "</worldbody></mujoco>'; "
        "m = mujoco.MjModel.from_xml_string(xml); "
        "d = mujoco.MjData(m); "
        "mw = mjw.put_model(m); dw = mjw.put_data(m, d, nworld=16); "
        "mjw.step(mw, dw); wp.synchronize(); "
        "print('OK', getattr(mjw, '__version__', 'installed'))"
    )
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            [sys.executable, "-c", code],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        dt = time.perf_counter() - t0
        ok = proc.returncode == 0 and "OK" in proc.stdout
        return {
            "available": ok,
            "elapsed_sec": round(dt, 3),
            "stdout": proc.stdout.strip()[-400:],
            "stderr": proc.stderr.strip()[-400:],
            "returncode": proc.returncode,
        }
    except Exception as exc:
        return {"available": False, "error": str(exc)}


def run_preflight() -> dict[str, Any]:
    repo_root = Path(os.environ.get("PHYSCAL_REPO", Path(__file__).resolve().parents[1]))
    data_root = Path(os.environ.get("PHYSCAL_DATA", "/data/ngocnt/physcal-flow"))
    (data_root / "manifests").mkdir(parents=True, exist_ok=True)
    (repo_root / "manifests").mkdir(parents=True, exist_ok=True)

    home_usage = shutil.disk_usage("/home")
    data_usage = shutil.disk_usage("/data")

    import numpy as np
    import scipy
    import sklearn
    import torch
    import mujoco

    cuda_info: dict[str, Any] = {
        "cuda_available": bool(torch.cuda.is_available()),
        "torch_cuda_version": torch.version.cuda,
        "device_count": torch.cuda.device_count() if torch.cuda.is_available() else 0,
    }
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        cuda_info["device_0_name"] = props.name
        cuda_info["device_0_total_gib"] = round(props.total_memory / (1024**3), 3)
        cuda_info["device_0_sm_count"] = int(props.multi_processor_count)
        x = torch.randn(512, 512, device="cuda", dtype=torch.bfloat16)
        _ = (x @ x.T).sum().item()
        torch.cuda.synchronize()
        cuda_info["bf16_matmul_ok"] = True

    mjw_probe = _probe_mujoco_warp() if cuda_info["cuda_available"] else {"available": False, "reason": "no_cuda"}

    manifest: dict[str, Any] = {
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "hostname": platform.node(),
        "platform": platform.platform(),
        "python_version": platform.python_version(),
        "slurm_job_id": os.environ.get("SLURM_JOB_ID", "local"),
        "git_head": _run_cmd(["git", "-C", str(repo_root), "rev-parse", "HEAD"]),
        "git_branch": _run_cmd(["git", "-C", str(repo_root), "rev-parse", "--abbrev-ref", "HEAD"]),
        "nvidia_smi_L": _run_cmd(["nvidia-smi", "-L"]),
        "disk_free_gib": {
            "home": round(home_usage.free / (1024**3), 2),
            "data": round(data_usage.free / (1024**3), 2),
        },
        "env_cache_paths": {
            k: os.environ.get(k, "")
            for k in ["PHYSCAL_DATA", "UV_CACHE_DIR", "HF_HOME", "TORCH_HOME", "WARP_CACHE_PATH", "XDG_CACHE_HOME", "TMPDIR"]
        },
        "packages": {
            "torch": torch.__version__,
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "scikit_learn": sklearn.__version__,
            "mujoco": mujoco.__version__,
        },
        "cuda": cuda_info,
        "mujoco_warp_probe": mjw_probe,
        "track_b_s1_selected": "batched_torch_gpu_fp32_surrogate",
    }

    # Capture live pip freeze lockfile
    freeze_txt = _run_cmd([sys.executable, "-m", "pip", "freeze"], timeout=30)
    if freeze_txt.startswith("ERROR:"):
        freeze_txt = _run_cmd(["uv", "pip", "freeze", "--python", sys.executable], timeout=30)

    for target in [data_root / "manifests" / "env_manifest.json", repo_root / "manifests" / "env_manifest.json"]:
        target.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for target in [data_root / "manifests" / "requirements-lock.txt", repo_root / "manifests" / "requirements-lock.txt"]:
        target.write_text(freeze_txt + "\n", encoding="utf-8")

    print(json.dumps(manifest, indent=2))
    return manifest


if __name__ == "__main__":
    run_preflight()
