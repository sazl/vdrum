#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# Assembles site/public for deployment:
#   - copies docs/screenshot.png,
#   - downloads the zips and SHA256SUMS.txt of one GitHub release into public/downloads/<tag>/,
#   - writes public/downloads/release.json, which public/app.js reads to list the downloads.
#
# Usage: site/build.sh [tag]
#   tag given:  that release (stable or pre-release).
#   no tag:     the latest stable release (GitHub's "latest"); if there is none, the page shows
#               "no release yet" and links to the GitHub releases page.
# Needs: gh (authenticated through GH_TOKEN or a login), python3.
# Env:   REPO (default sazl/vdrum).
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=${REPO:-sazl/vdrum}
tag=${1:-}
pub="$here/public"
max=$((25 * 1024 * 1024)) # Workers static assets: 25 MiB per file

cp "$here/../docs/screenshot.png" "$pub/screenshot.png"
rm -rf "$pub/downloads"
mkdir -p "$pub/downloads"

if [ -z "$tag" ]; then
  # 404 when there is no stable release; gh then prints the error body on stdout, so use the status.
  if latest=$(gh api "repos/$repo/releases/latest" --jq .tag_name 2>/dev/null); then
    tag=$latest
  fi
fi

if [ -z "$tag" ]; then
  echo "No stable release found; the page will show 'no release yet'."
  printf '{"repo":"%s","tag":null}\n' "$repo" > "$pub/downloads/release.json"
  exit 0
fi

dir="$pub/downloads/$tag"
mkdir -p "$dir"
meta=$(gh api "repos/$repo/releases/tags/$tag")
# REST only (no GraphQL): asset id and name of each zip and of SHA256SUMS.txt.
printf '%s' "$meta" | python3 -I -c '
import json, sys
for a in json.load(sys.stdin)["assets"]:
    if a["name"].endswith(".zip") or a["name"] == "SHA256SUMS.txt":
        print(a["id"], a["name"])
' | while read -r id name; do
  echo "downloading $name"
  gh api -H 'Accept: application/octet-stream' "repos/$repo/releases/assets/$id" > "$dir/$name"
done
(cd "$dir" && sha256sum -c SHA256SUMS.txt)

for f in "$dir"/*; do
  size=$(stat -c %s "$f")
  if [ "$size" -gt "$max" ]; then
    echo "::error::$(basename "$f") is $size bytes; Workers static assets allow 25 MiB per file. Host the downloads in R2 instead (docs/website/README.md)."
    exit 1
  fi
done

python3 -I - "$dir" "$tag" "$repo" "$meta" > "$pub/downloads/release.json" <<'PY'
import json, os, re, sys

d, tag, repo, meta = sys.argv[1], sys.argv[2], sys.argv[3], json.loads(sys.argv[4])
sums = {}
with open(os.path.join(d, "SHA256SUMS.txt")) as fh:
    for line in fh:
        h, name = line.split()
        sums[name.lstrip("*")] = h

# VDrum-<tag>-<kind>.zip -> (platform, format)
kinds = {
    "vst3-all-platforms": ("all", "vst3"),
    "linux-x86_64-clap": ("linux", "clap"),
    "linux-x86_64-vst3": ("linux", "vst3"),
    "linux-x86_64-standalone": ("linux", "standalone"),
    "windows-x86_64-clap": ("windows", "clap"),
    "windows-x86_64-vst3": ("windows", "vst3"),
    "windows-x86_64-standalone": ("windows", "standalone"),
    "macos-universal-clap": ("macos", "clap"),
    "macos-universal-vst3": ("macos", "vst3"),
    "macos-au": ("macos", "au"),
    "macos-app": ("macos", "standalone"),
}
files = []
prefix = f"VDrum-{tag}-"
for name in sorted(os.listdir(d)):
    if not name.endswith(".zip"):
        continue
    kind = name[len(prefix):-4] if name.startswith(prefix) else None
    platform, fmt = kinds.get(kind, ("other", "other"))
    files.append({
        "name": name,
        "url": f"/downloads/{tag}/{name}",
        "size": os.path.getsize(os.path.join(d, name)),
        "sha256": sums.get(name),
        "platform": platform,
        "format": fmt,
    })

json.dump({
    "repo": repo,
    "tag": tag,
    "prerelease": meta.get("prerelease", False),
    "published_at": meta.get("published_at"),
    "release_url": meta.get("html_url"),
    "sha256sums_url": f"/downloads/{tag}/SHA256SUMS.txt",
    "files": files,
}, sys.stdout, indent=1)
sys.stdout.write("\n")
PY

echo "release.json:"
cat "$pub/downloads/release.json"
