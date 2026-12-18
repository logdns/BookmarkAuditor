#!/usr/bin/env bash
# 从 SVG 渲染 Chrome 需要的图标尺寸（图标源文件由 Icon Composer 文档导出，见 docs/ICON.md）
set -euo pipefail
cd "$(dirname "$0")/.."

SRC="${1:-design/svg/icon.svg}"
for size in 16 32 48 128; do
  rsvg-convert -w "$size" -h "$size" "$SRC" -o "extension/icons/icon${size}.png"
  echo "icons/icon${size}.png"
done

mkdir -p design/render
rsvg-convert -w 512 -h 512 "$SRC" -o design/render/icon-512.png
echo "design/render/icon-512.png"
