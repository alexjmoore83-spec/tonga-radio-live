#!/usr/bin/env bash
set -euo pipefail

# Exports the Apache-2.0 Tongan-finetuned Whisper Small model
# (kalisia/whisper-small-tonga_5hrs) to quantized ONNX for Transformers.js.
#
# Requirements:
#   pip install optimum[onnxruntime] transformers torch

OUT_DIR="./models/whisper-small-tonga-onnx"

echo "Exporting kalisia/whisper-small-tonga_5hrs to ONNX..."
optimum-cli export onnx \
  --model kalisia/whisper-small-tonga_5hrs \
  --task automatic-speech-recognition-with-past \
  "$OUT_DIR"

echo "Quantizing ONNX weights to uint8 for smaller browser download..."
python3 - <<'PY'
from pathlib import Path
from onnxruntime.quantization import quantize_dynamic, QuantType

onnx_dir = Path("./models/whisper-small-tonga-onnx")
for onnx_file in onnx_dir.glob("*.onnx"):
    out_file = onnx_file.with_name(f"{onnx_file.stem}_quantized.onnx")
    print(f"Quantizing {onnx_file.name} -> {out_file.name}")
    quantize_dynamic(str(onnx_file), str(out_file), weight_type=QuantType.QUInt8)
PY

echo "Done! Upload $OUT_DIR to Hugging Face Hub or serve it alongside index.html."
