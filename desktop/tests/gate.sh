#!/bin/sh
# No signing keys, cloud credentials, network access or host profile in the test container.
set -eu
cd "$(dirname "$0")"
image=${1:?Linux builder image}
binary=${2:?Absolute path to the Linux release executable}
test -x "$binary"
fixture=$(mktemp "$PWD/fixture.XXXXXXXX")
trap 'rm -f "$fixture"' EXIT
node fixture.mjs > "$fixture"
docker run --rm --platform linux/amd64 --network none --shm-size=512m \
	-v "$binary:/fency:ro" \
	-v "$PWD:/tests:ro" \
	-v "$fixture:/fixture.json:ro" \
	"$image" sh /tests/run.sh /fency /fixture.json
