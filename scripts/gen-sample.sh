#!/usr/bin/env bash
# 生成「前端真实报文」样本并用 Rust 渲染成 PDF，用于端到端验证导出链路。
#   1) node 侧：buildLayout + buildPdfPayload → .tmp/payload-*.json
#   2) rust 侧：render_pdf → .tmp/sample-*.pdf
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p .tmp
./node_modules/.bin/esbuild .tmp/gen-payload.ts --bundle --platform=node --format=cjs --outfile=.tmp/gen-payload.cjs
node .tmp/gen-payload.cjs chars > .tmp/payload-chars.json
node .tmp/gen-payload.cjs strokes > .tmp/payload-strokes.json
echo "报文已生成：.tmp/payload-chars.json / .tmp/payload-strokes.json"

cd src-tauri
cargo test --lib -- --ignored --nocapture render_frontend_samples
echo
echo "PDF 样本：.tmp/sample-chars.pdf / .tmp/sample-strokes.pdf"
