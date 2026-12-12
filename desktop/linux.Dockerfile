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
		patchelf \
		pkg-config \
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
