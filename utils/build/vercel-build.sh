#!/bin/sh
# Assembles the static site for Vercel in ./dist, keeping the repository layout so the pages can load the engine from src/.
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
echo "building in $(pwd) from $ROOT"
rm -rf dist
mkdir -p dist/examples
cp -R "$ROOT/site" "$ROOT/src" "$ROOT/demo" dist/
cp -R "$ROOT/examples/jsm" dist/examples/jsm
# crawlers look for these at the top of the site
cp "$ROOT/llms.txt" "$ROOT/site/robots.txt" "$ROOT/site/sitemap.xml" dist/
