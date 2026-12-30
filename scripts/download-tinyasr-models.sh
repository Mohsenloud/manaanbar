#!/bin/sh
# Downloads and decompresses Telegram TinyASR en-fa model and Silero VAD model
# Usage: ./scripts/download-tinyasr-models.sh [target_dir]
set -eu

MODEL_DIR="${1:-${TINYASR_MODEL_DIR:-./data/models/tinyasr}}"
MODEL_URL="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz"
VAD_URL="https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz"

mkdir -p "$MODEL_DIR"

echo "Downloading en-fa.tzf.gz to $MODEL_DIR..."
curl -fL --retry 3 "$MODEL_URL" -o "$MODEL_DIR/en-fa.tzf.gz.tmp"
gunzip -f -c "$MODEL_DIR/en-fa.tzf.gz.tmp" > "$MODEL_DIR/en-fa.tzf.tmp"
rm -f "$MODEL_DIR/en-fa.tzf.gz.tmp"
mv "$MODEL_DIR/en-fa.tzf.tmp" "$MODEL_DIR/en-fa.tzf"

echo "Downloading silero_vad.onnx.gz to $MODEL_DIR..."
curl -fL --retry 3 "$VAD_URL" -o "$MODEL_DIR/silero_vad.onnx.gz.tmp"
gunzip -f -c "$MODEL_DIR/silero_vad.onnx.gz.tmp" > "$MODEL_DIR/silero_vad.onnx.tmp"
rm -f "$MODEL_DIR/silero_vad.onnx.gz.tmp"
mv "$MODEL_DIR/silero_vad.onnx.tmp" "$MODEL_DIR/silero_vad.onnx"

echo "TinyASR models ready in $MODEL_DIR:"
ls -lh "$MODEL_DIR/en-fa.tzf" "$MODEL_DIR/silero_vad.onnx"
