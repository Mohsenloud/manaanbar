#!/usr/bin/env bash
set -euo pipefail

# Download ONLY the bilingual Persian/English TinyASR model (en-fa.tzf.gz, ~30.1 MB)
# and its tiny companion voice-activity detector (silero_vad.onnx.gz, ~1.94 MB).

BASE_URL="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models"
MODELS_DIR="${TINYASR_MODELS_DIR:-${DATA_DIR:-./data}/models}"
FORCE=0

for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/download-tinyasr-model.sh [--force]

Downloads ONLY:
  - en-fa.tzf       (~30.1 MB compressed) — bilingual Persian/English model
  - silero_vad.onnx (~1.94 MB compressed) — voice activity detection companion

Destination:
  ${TINYASR_MODELS_DIR:-${DATA_DIR:-./data}/models}
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

mkdir -p "$MODELS_DIR"

fetch_and_gunzip() {
  local gz_name="$1"
  local out_name="$2"
  local url="${BASE_URL}/${gz_name}"
  local target="${MODELS_DIR}/${out_name}"
  local tmp_gz="${target}.download.tmp.gz"
  local tmp_out="${target}.extract.tmp"

  if [ "$FORCE" -eq 0 ] && [ -s "$target" ]; then
    echo "✅ Already present: ${target} ($(du -h "$target" | cut -f1))"
    return 0
  fi

  rm -f "$tmp_gz" "$tmp_out"
  echo "⬇️  Downloading ${gz_name} ..."
  if command -v curl >/dev/null 2>&1; then
    curl -fSL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$tmp_gz" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --tries=3 --timeout=30 -O "$tmp_gz" "$url"
  else
    echo "❌ Neither curl nor wget is installed." >&2
    exit 1
  fi

  if [ ! -s "$tmp_gz" ]; then
    rm -f "$tmp_gz"
    echo "❌ Downloaded file is empty: ${gz_name}" >&2
    exit 1
  fi

  gzip -t "$tmp_gz"
  gunzip -c "$tmp_gz" > "$tmp_out"
  rm -f "$tmp_gz"

  if [ ! -s "$tmp_out" ]; then
    rm -f "$tmp_out"
    echo "❌ Extracted file is empty: ${out_name}" >&2
    exit 1
  fi

  chmod 644 "$tmp_out"
  mv "$tmp_out" "$target"
  echo "✅ Ready: ${target} ($(du -h "$target" | cut -f1))"
}

fetch_and_gunzip "en-fa.tzf.gz" "en-fa.tzf"
fetch_and_gunzip "silero_vad.onnx.gz" "silero_vad.onnx"

echo "🎉 TinyASR en-fa model files are ready in: ${MODELS_DIR}"
