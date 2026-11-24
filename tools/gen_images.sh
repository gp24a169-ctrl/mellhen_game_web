#!/usr/bin/env bash
# Generate all game art with Codex image generation into assets/raw/.
# Usage: bash tools/gen_images.sh [parallel=4] [id ...]
#   - already generated files are skipped (delete a file to regenerate it)
#   - items with "ref" attach that sprite (assets/sprites/<ref>.png) as a reference image,
#     so the heroine looks the same in every still. Generate + process sprites first.
#   - after generation run: python tools/process_assets.py
cd "$(dirname "$0")/.."
PAR=${1:-4}; shift || true
ONLY="$*"
PY=${PYTHON:-python}
mkdir -p assets/raw logs

gen() { # $1=output path, $2=reference image or "-", $3=prompt
  local out="$1" ref="$2"; shift 2
  if [ -s "$out" ]; then echo "skip $out"; return; fi
  local refargs=() refnote=""
  if [ "$ref" != "-" ] && [ -s "$ref" ]; then
    refargs=(-i "$ref")
    refnote="The attached image is the character reference sheet for the heroine; match her design exactly, but draw a brand-new illustration (do not copy or edit the reference). "
  fi
  codex exec -s workspace-write --skip-git-repo-check \
    "Use your image generation tool to create exactly ONE image, then copy the resulting PNG file to ./$out . Do nothing else. ${refnote}Image: $*" \
    "${refargs[@]}" < /dev/null > "logs/$(basename "$out").log" 2>&1
  [ -s "$out" ] && echo "ok $out" || echo "FAIL $out"
}
export -f gen

jobs_file=$(mktemp)
ONLY="$ONLY" "$PY" - <<'PY' > "$jobs_file"
import json, os
spec = json.load(open("tools/assets.json", encoding="utf-8"))
only = set(os.environ.get("ONLY", "").split())
rules = {"bg": spec["bgRule"], "cg": spec["bgRule"], "board": spec["boardRule"],
         "sprite": spec["spriteRule"], "sheet": ""}
for it in spec["items"]:
    if only and it["id"] not in only:
        continue
    hero = spec.get("hero", "") if it.get("ref") else ""
    prompt = f"{it['prompt']} {hero} {rules[it['kind']]} {spec['style']}".replace("\n", " ").replace("\t", " ")
    ref = f"assets/sprites/{it['ref']}.png" if it.get("ref") else "-"
    print(f"assets/raw/{it['id']}.png\t{ref}\t{prompt}")
PY
while IFS=$'\t' read -r out ref prompt; do printf '%s\0%s\0%s\0' "$out" "$ref" "$prompt"; done < "$jobs_file" \
  | xargs -0 -n 3 -P "$PAR" bash -c 'gen "$0" "$1" "$2"'
rm -f "$jobs_file"
echo done
