#!/usr/bin/env bash
# Rebuild the Latin-only Pretendard subsets in src/assets/fonts/ (≈19 KB each instead of ≈770 KB).
# Pretendard (OFL-1.1, https://github.com/orioncactus/pretendard). Chinese text falls back to Noto Sans SC.
# Needs: pip install fonttools brotli; npm i --no-save @fontsource/pretendard@5
set -euo pipefail
src=node_modules/@fontsource/pretendard/files
for w in 400 600 700; do
  pyftsubset "$src/pretendard-latin-$w-normal.woff2" \
    --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2190-2199,U+2212,U+2215,U+00D7,U+2022,U+25A0-25CF,U+2605-2606" \
    --layout-features='kern,liga,calt,tnum,ss01,ss02' --flavor=woff2 \
    --output-file="src/assets/fonts/pretendard-latin-$w.woff2"
done
