#!/bin/sh
# Builds the Chrome Web Store upload: only the files the extension loads.
# The package always ships with DEBUG = false, whatever the working copy says.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./manifest.json').version")
OUT="$PWD/dist/youtube-comment-search-filter-$VERSION.zip"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

cp -R manifest.json content popup icons "$STAGE"/
sed -i.bak 's/^\( *const DEBUG = \)true;/\1false;/' "$STAGE/content/content.js"
rm "$STAGE/content/content.js.bak"
if ! grep -q '^ *const DEBUG = false;' "$STAGE/content/content.js"; then
    echo "Could not force DEBUG = false in content/content.js" >&2
    exit 1
fi

mkdir -p dist
rm -f "$OUT"
(cd "$STAGE" && zip -qrX "$OUT" manifest.json content popup icons -x '*.md' '*.DS_Store')
echo "Built dist/$(basename "$OUT") (DEBUG off)"
unzip -l "$OUT"
