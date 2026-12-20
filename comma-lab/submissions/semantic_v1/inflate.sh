#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <archive_dir> <out_dir> <video_names_file>" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARCHIVE_DIR="$1"
OUT_DIR="$2"
VIDEO_NAMES_FILE="$3"

export NVIDIA_TF32_OVERRIDE=0
export PYTHONPATH="${SCRIPT_DIR}${PYTHONPATH:+:${PYTHONPATH}}"

python3 "${SCRIPT_DIR}/inflate.py" \
  --archive-dir "$ARCHIVE_DIR" \
  --out-dir "$OUT_DIR" \
  --video-names-file "$VIDEO_NAMES_FILE"

while IFS= read -r line; do
  line="$(echo "$line" | xargs)"
  [ -z "$line" ] && continue
  BASE="${line%.*}"
  RAW_PATH="${OUT_DIR}/${BASE}.raw"
  if [ ! -e "$RAW_PATH" ]; then
    echo "ERROR: missing inflated file: ${RAW_PATH}" >&2
    exit 1
  fi
  SIZE="$(stat -L -c%s "$RAW_PATH")"
  if [ "$SIZE" -le 0 ]; then
    echo "ERROR: empty inflated file: ${RAW_PATH}" >&2
    exit 1
  fi
done < "$VIDEO_NAMES_FILE"
