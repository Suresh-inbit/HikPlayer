#!/usr/bin/env bash
# Run on the paired computer. The TV must be reachable on the local network.
set -euo pipefail
device=${1:?Usage: scripts/update-tv.sh TV_ALIAS}
repo=Suresh-inbit/HikPlayer
app=com.home.parentcameras.player
tag=$(gh release view --repo "$repo" --json tagName --jq .tagName)
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Unexpected version' >&2; exit 1; }
package="${app}_${tag#v}_all.ipk"
dir=$(mktemp -d)
trap 'rm -f -- "$dir/$package" "$dir/SHA256SUMS"; rmdir "$dir"' EXIT
gh release download "$tag" --repo "$repo" --dir "$dir" --pattern "$package" --pattern SHA256SUMS
cd "$dir"
# Compare the expected filename and hash without following paths from the manifest.
[[ $(sha256sum "$package") == "$(cat SHA256SUMS)" ]] || { echo 'Checksum mismatch' >&2; exit 1; }
echo "Installing HikPlayer $tag on $device"
cli=(npm exec --yes --package=@webos-tools/cli@3.2.6 --)
"${cli[@]}" ares-install --device "$device" "$package"
"${cli[@]}" ares-launch --device "$device" "$app"
