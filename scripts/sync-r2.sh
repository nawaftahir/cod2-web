#!/usr/bin/env bash
# Uploads .game-dist/ and a pack of .assets-dist/ to R2 with rclone. Prints the commands unless run with --go.
set -euo pipefail
cd "$(dirname "$0")/.."

src=.game-dist
bucket="${R2_REMOTE:-r2:cod2web}"
dest="$bucket/game"

[[ -f $src/files.json && -f $src/files.stock.json ]] || { echo "Run pnpm extract:game first." >&2; exit 1; }
# Both lists are the same only when nothing but stock archives was unpacked
node -e '
  const [a, b] = process.argv.slice(1).map((f) => JSON.stringify(JSON.parse(fs.readFileSync(f)).files));
  if (a !== b) throw new Error("There are files in .game-dist that are not from the stock archives");
' $src/files.json $src/files.stock.json

run() { echo "rclone ${*@Q}"; }
if [[ ${1:-} == --go ]]; then
  run() { rclone "$@"; }
else
  echo "Nothing is uploaded. Run with --go to upload:"
fi

# Lists go last, so they never name a file that is not there yet
run copy "$src/files" "$dest/files" --checksum --fast-list --transfers 32 --progress \
  --header-upload 'Cache-Control: public, max-age=31536000, immutable'
run copy "$src" "$dest" --include '/files*.json' --checksum \
  --header-upload 'Cache-Control: public, max-age=300'

# Lists and thumbnails for pnpm deploy:ci. The site never serves build/.
tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
tar -czf "$tmp/assets-dist.tar.gz" -C .assets-dist manifests thumbs
run copyto "$tmp/assets-dist.tar.gz" "$bucket/build/assets-dist.tar.gz"
