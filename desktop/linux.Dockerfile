# Linux x86_64 AppImage builder for the fency.events desktop app (release.sh linux):
# runs as linux/amd64 in Docker on the self-hosted ARM64 runners (tools/runner) so
# webkit2gtk, Rust, and linuxdeploy build a native x86_64 AppImage.
FROM ubuntu:24.04@sha256:fe81560990fae86dc4743202b2cb4d3df98d0bcf949173cecef15ce1127ef852

ARG TAURI_CLI_VERSION=2.12.4
ARG TAURI_CLI_SHA256=820ae3c7580ca637cad15f65638960ee2a96e5a491e224691c86d6f25e6c9e8a

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# hadolint ignore=DL3008
RUN apt-get update \
	&& DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
		build-essential \
		ca-certificates \
		curl \
		file \
		libayatana-appindicator3-dev \
		librsvg2-dev \
		libssl-dev \
		libwebkit2gtk-4.1-dev \
		libxdo-dev \
		mosquitto \
		patchelf \
		pkg-config \
		dbus-x11 \
		python3-paho-mqtt \
		webkit2gtk-driver \
		xauth \
		xvfb \
		xdg-utils \
	&& rm -rf /var/lib/apt/lists/*

ENV RUSTUP_HOME=/usr/local/rustup \
	CARGO_HOME=/usr/local/cargo \
	PATH=/usr/local/cargo/bin:$PATH

RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable \
	&& curl -fsSL "https://github.com/tauri-apps/tauri/releases/download/tauri-cli-v${TAURI_CLI_VERSION}/cargo-tauri-x86_64-unknown-linux-gnu.tgz" -o /tmp/cargo-tauri.tgz \
	&& echo "${TAURI_CLI_SHA256}  /tmp/cargo-tauri.tgz" | sha256sum -c - \
	&& tar -xzf /tmp/cargo-tauri.tgz -C /usr/local/cargo/bin cargo-tauri \
	&& rm -f /tmp/cargo-tauri.tgz

# Test inputs only, never linked into Fency. The OPP2 revision is the one pinned
# in pietwauters/esp32scoringdeviceMqtt at ac648ef (PlatformIO, ArduinoJson 6).
ADD --checksum=sha256:b2f80d4585611993455bb5bebd203582c51ac54eaaf3ab204d7cdc16d47ee99a \
	https://codeload.github.com/OpenPiste/opp2-library/tar.gz/49b876452c1cd7c4c267d1eaa045c88cffbe905e /compat/opp2.tgz
ADD --checksum=sha256:fa61667bc6d7cdd38d1bd72e5837efdac9f3a01d1198dc3268db721cb04b7a47 \
	https://codeload.github.com/bblanchon/ArduinoJson/tar.gz/40ee05c065ce248192c47eb37af7a70a6935dfa6 /compat/json.tgz
ADD --checksum=sha256:d403e27a1f8a2145b435e0034ba0b75b5eaaf0872b7b7b3a24c337622b4321b5 \
	https://raw.githubusercontent.com/pietwauters/esp32scoringdeviceMqtt/ac648efc2a7a1582afb203f080f49a680de67e62/test/host_opp2_json/test_opp2_json_heap.cpp /compat/host.cpp
