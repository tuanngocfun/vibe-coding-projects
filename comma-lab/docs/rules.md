# E09 · Submission checklist for the comma.ai video challenge

Checked on 20 December 2026 against [upstream commit 2c1e5b2][revision]. The [prize round][prizes] has ended. Public leaderboard submissions remain open. The checks below apply to a particular candidate. Reading the rules alone does not clear it for publication.

## Eligibility and authorship

- [ ] Compare with the [live board][board] and recent PRs. The [template][template] asks for a score better than first place or a promising new idea absent from the board. Keep author-reported results such as [#160][nx] separate from official scores. [PR #108][closed] was closed for repeating established techniques. [PR #21][gop] already evaluated H.265 with GOP 16. A GOP change alone is a useful control with a weak novelty case.
- [ ] The entrant writes and reads most of the submission, understands the implementation and authors the PR description and public comments. The [agent policy][ai] permits limited code assistance, review and internal analysis. It prohibits agents from writing the whole implementation, the full PR description or public comments. Violations risk closure and repeated violations risk a ban.
- [ ] Identify reused code, data and weights and check their individual licenses. Preserve applicable copyright and permission notices for substantial portions of [upstream MIT code][license]. Document which part is original.

## Archive and decoder

- [ ] Use one unique directory under `submissions/`. Its name must match the [template][template] and [workflow input][ci] exactly. Include `inflate.sh` and the helpers it needs. The [submission rules][rules] make the compressor optional.
- [ ] Keep the original video, evaluator networks and unrestricted searches on the compression side. For inflation, count large artifacts inside `archive.zip`, including model weights and large lookup tables. The [artifact rule][artifacts] explicitly says “This applies to the PoseNet and SegNet.” Their presence in the evaluation environment gives no free decoder access. Ordinary external libraries and tools are exempt. For this lab, test that the decoder works from its submitted code and archive alone, offline.
- [ ] Verify [the script interface][inflate]. The evaluator unzips into `archive/`, then passes the extracted directory, output directory and video list to `inflate.sh`. Produce headerless [uint8 RGB][raw] at [camera dimensions][geometry]. For this clip, `inflated/0.raw` must contain 1,200 frames × 874 rows × 1,164 columns × 3 channels = **3,662,409,600 bytes**. Check the size and the report's 600 pairs explicitly. The evaluator pairs its two iterators with [Python zip][score], which can stop early.

## Clean evaluation and submission route

- [ ] Use a fresh candidate directory and an unmodified checkout. Keep only the official source clip in `videos/`. The [scorer][score] counts all files there for the denominator and the final ZIP, including its container overhead, for the numerator. Here the denominator is 37,545,489 bytes. Lower is better. Compute `100 × mean_seg + sqrt(10 × mean_pose) + 25 × zip_bytes / original_bytes`. The printed score rounds to two decimals. Keep unrounded measurements for close comparisons and label reconstructions from rounded components as approximate.
- [ ] Test the selected [runner][rules] using the [workflow][ci]. The entire evaluation job has **30 minutes**, including checkout, downloads, LFS, dependencies, FFmpeg, inflation and scoring. CPU uses `ubuntu-latest` with 4 CPUs and 16 GB RAM. GPU uses `linux-nvidia-t4` with 26 GB RAM and 16 GB VRAM. The lab's 18-minute inflation target and cross-device hash checks are internal safeguards. An A100 run cannot certify T4 timing.
- [ ] In a disposable copy, set `name` to the candidate directory name and run the applicable command from the repository root with the ZIP already in place. Preserve the report and elapsed time.

```bash
# CPU
uv run --group cpu bash evaluate.sh --device cpu --submission-dir "./submissions/$name"
# T4
uv run --group cu128 bash evaluate.sh --device cuda --submission-dir "./submissions/$name"
```

- [ ] Once the entrant approves publishing, make the exact ZIP downloadable without authentication. Verify a fresh `curl -fL` download against its SHA-256 and run `unzip -t` on it. A private Drive review link will fail this check. Keep `archive.zip`, `report.txt`, raw frames, private logs and caches out of the commit.
- [ ] The entrant submits a public PR using the [template][template]. Include the exact directory name, direct archive link and report contents. State GPU requirements for inflation, whether the compression script is included and wanted for merge, and the evidence for competitiveness or innovation. A maintainer [triggers the evaluation][dispatch] against the PR merge ref. Check the resulting report before claiming a leaderboard position.

[revision]: https://github.com/commaai/comma_video_compression_challenge/commit/2c1e5b2cc22e94802a75e233250007b3477af8f3
[prizes]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/README.md#L45-L48
[board]: https://comma.ai/leaderboard
[template]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/.github/pull_request_template.md#L1-L28
[nx]: https://github.com/commaai/comma_video_compression_challenge/pull/160
[closed]: https://github.com/commaai/comma_video_compression_challenge/pull/108#issuecomment-4424101686
[gop]: https://github.com/commaai/comma_video_compression_challenge/pull/21#issuecomment-4187937941
[ai]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/README.md#L31-L42
[license]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/LICENSE#L5-L13
[rules]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/README.md#L118-L143
[artifacts]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/README.md#L138-L143
[ci]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/.github/workflows/eval.yml#L1-L98
[inflate]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/evaluate.sh#L25-L74
[raw]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/submissions/baseline_fast/inflate.sh#L1-L15
[geometry]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/frame_utils.py#L9-L13
[score]: https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/evaluate.py#L62-L100
[dispatch]: https://github.com/commaai/comma_video_compression_challenge/pull/108#issuecomment-4381165882
