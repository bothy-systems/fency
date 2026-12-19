#!/bin/sh
set -eu
cd "$(dirname "$0")"
export NO_AT_BRIDGE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1
export LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1
# An ephemeral, network-isolated container, with no signing keys or host profile.
mkdir /compat/opp2 /compat/json
tar -xzf /compat/opp2.tgz --strip-components=1 -C /compat/opp2
tar -xzf /compat/json.tgz --strip-components=1 -C /compat/json
for source in /compat/host.cpp receiver.cpp; do
	g++ -std=c++17 -I/compat/opp2/src -I/compat/json/src "$source" -o "/compat/$(basename "$source" .cpp)"
done
/compat/host
mosquitto -p 1884 &
exec timeout 240 xvfb-run -a dbus-run-session -- python3 -u tournament.py "$@"
