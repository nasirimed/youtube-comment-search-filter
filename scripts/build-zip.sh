#!/bin/sh
# Builds the Chrome Web Store upload: only the files the extension loads.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./manifest.json').version")
OUT="dist/youtube-comment-search-filter-$VERSION.zip"
mkdir -p dist
rm -f "$OUT"
zip -qrX "$OUT" manifest.json content popup icons -x '*.md' '*.DS_Store'
echo "Built $OUT"
unzip -l "$OUT"
