# The fency.events app

The organiser's side of fency.events, for Mac, Windows and Linux, made with [Tauri](https://tauri.app): their competitions, events and scoring machines, and none of the public pages. The pages are `@fency/organizer` (`packages/fency/organizer`), the same ones fency.events draws at `/tournaments`, built here as files the app carries (`src`, a SvelteKit app with no server). They read and write through fency.events' JSON API (`apps/fency/events/src/routes/api`) with a bearer token, and keep what they last read for when the venue has no internet. An organiser signs in with an email code, a password or, when enabled, Google in the system browser. The browser shows a one-time code to enter in the app. Links out (the referees' page, live results) open in the browser.

The app adds three venue capabilities a browser doesn't have:

- **Always-on disk Vault & backups (`src-tauri/src/vault/`):** Every competition opened in the desktop app is persisted directly to `<app_data_dir>/vault/<competition_id>/` using a CRC32-framed append-only NDJSON journal (`log.ndjson`) and atomic `.bak`-protected state files (`meta.json`, `sessions.json`, `sync.json`), whether Local Server is started or not. Rolling 5-minute + pre-draw milestone `.fency` snapshots (SHA-256 verified) mirror automatically to an optional USB drive or synced folder, and any blank spare laptop can restore a `.fency` file offline. Supervised startup skips updates on crash recovery and competition days (with a **Skip and open app** button on `splash.html`), holds an OS wake-lock while hosting or listening to scoring machines, guards accidental quits, and writes PII-free rotating crash diagnostics to `<app_data_dir>/logs/desktop.jsonl`.
- **Scoring machines (Cyrano UDP `:50100` and OpenPiste OPP2 MQTT `:1883`):** `src-tauri/src/cyrano.rs` runs a supervised UDP actor (`SO_REUSEADDR` + Windows `SIO_UDP_CONNRESET` disabled) on UDP 50100 (`cyrano` / `cyrano_send` / `cyrano_retry_bind`) for FIE Cyrano boxes, while `src-tauri/src/opp2.rs`, `opp2_broker.rs`, and `opp2_bridge.rs` run the embedded pure-Rust MQTT 3.1.1 broker, client manager, and outbound bridge (`opp2_host` / `opp2_connect` / `opp2_disconnect` / `opp2_publish` / `opp2_status` / `opp2_bridge_*`) for OpenPiste Level 2/3. Both run app-wide in `Shell.svelte` via `@fency/organizer/machines`, `@fency/piste`, `@fency/cyrano`, and `@fency/openpiste` so scoring machines stay answered regardless of which page is open; `Machines.svelte` renders their live state and StripView.
- **Local server (offline venue LAN sync, HTTP + SSE `:50180`):** `src-tauri/src/local_server/` runs an embedded pure-Rust HTTP + SSE server (plus optional `fency.local` mDNS) directly on top of the Vault. Starting it from a competition's **Local server** panel lets secondary operator laptops, check-in desks, referee phones, and venue TVs join over a venue router via QR code and load the bundled SPA directly from `http://<host-ip>:50180` with zero internet. Entries are namespaced under the host's account prefix so the bounded chunked uplink bridge reconciles cleanly with `fency.events` whenever internet is available, auto-resumes on the same port and codes after a crash/restart, and lets any secondary desktop laptop take over as server in one click.

What the pages may call is `src-tauri/capabilities/fency.json` (and `splash.json` for `splash.html`).

- `pnpm --filter @fency/desktop run dev`: the app, on fency.events itself.
- `VITE_FENCY=http://localhost:5190 pnpm --filter @fency/desktop run dev`: on fency.events running locally.
- `pnpm --filter @fency/desktop run web:dev`: its pages alone, in a browser at `localhost:1420`.
- `cargo test --manifest-path apps/fency/desktop/src-tauri/Cargo.toml`: Rust Vault, chaos recovery, and fency.local HTTP/ACL tests.

## Releases

Each change here on main is a release: the Desktop workflow (`.github/workflows/desktop.yml`) builds it as `0.1.<its run>` and publishes it with `release.sh`. Mac (universal) and Windows (cross-built with `cargo-xwin`) build on the Mac's own runner (`tools/runner/mac.sh`), since Tauri builds a Mac app only on a Mac; Linux (`x86_64` AppImage) builds in a `linux/amd64` container (`linux.Dockerfile`) on the self-hosted image runner. Once all three succeed, `publish` updates `media.fency.events/app/latest/` (which CloudFront doesn't keep, `apps/fency/infra/storage.tf`) alongside each immutable release at `media.fency.events/app/<version>/`.

An installed app looks for a newer release each time it opens, before its pages are shown: a small window (`static/splash.html`) opens first, and if there's a release it comes in there, with a bar for how far it's got, and the app opens on it (`update` in `src-tauri/src/main.rs`). So it never restarts once open, under a competition or not. With no connection it waits five seconds at most. Updates are signed with the key in the `TAURI_SIGNING_PRIVATE_KEY` secret, a copy of which is Parameter Store's `/fency/desktop/updater-key`; `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` is its other half, and an app refuses an update it didn't sign. A new key means every app installed before it needs installing again.

The installers themselves aren't signed yet (#1067): macOS asks to open the app from System Settings › Privacy & Security, Windows SmartScreen asks once, and Linux users mark the `.AppImage` executable (`chmod +x`).

## Native OpenPiste release tests

The Linux release runs the packaged executable with WebKitWebDriver, its normal Tauri permissions and a fresh offline profile. A separate Mosquitto broker receives federation traffic. The tournament starts with two drawn pools and no results. The test drives the organizer and MQTT peers, restarts the app against the same vault, and checks the winner in Results. The Desktop workflow requires Linux to succeed before publishing any platform.

To repeat the gate from this directory with a built Linux executable and workspace dependencies installed, run

```sh
docker build --platform linux/amd64 -t fency-desktop-linux - <linux.Dockerfile
sh tests/gate.sh fency-desktop-linux /absolute/path/to/release/fency
```

The network is isolated during the run. The builder pins [Piet’s host serializer test](https://github.com/pietwauters/esp32scoringdeviceMqtt/tree/ac648ef/test/host_opp2_json), ArduinoJson 6 and his OpenPiste library revision. The C++ receiver decodes the actual assignment bytes. The peer simulates controls and fencing in Python. Radio, ESP32 timing and the full board firmware remain hardware checks.

## Built-in MQTT broker users

In Machines → OpenPiste → Built-in broker, open Broker users and add
one username per device. Copy the password before closing the dialog, then configure the device with those credentials and a unique MQTT client ID.
Use a trusted venue network. TCP (1883) and WebSockets (9001) share the same access
policy and neither transport encrypts credentials or messages.

The first account disables anonymous access for **all** clients. Removing the last
account keeps the broker locked until you add a user or explicitly allow anonymous
access. The first account disconnects anonymous sessions. Later changes disconnect
only sessions whose credentials or permissions changed. Reconnect those clients with
their new settings. Edits preserve the password. The broker and federation bridge stay up.
Settings are local to this desktop profile and
survive restarts. Only password digests are saved.

Piste IDs match MQTT topic segments exactly, including case and leading zeros.
Choose All pistes explicitly to include future pistes. For topics of the form
`openpiste/{piste}/{publisher}/{type}` the role presets are

| Role              | Publish        | Subscribe                                          |
| ----------------- | -------------- | -------------------------------------------------- |
| Scoring machine   | apparatus      | software and remote                                |
| E-scoresheet      | scoresheet     | apparatus and software                             |
| Software          | software       | All publishers                                     |
| Remote control    | remote         | apparatus, software and remote                     |
| Video review      | var            | apparatus, software, scoresheet and var            |
| Spectator display | None           | live board, scoring data and apparatus bout events |
| Administrator     | All publishers | All publishers                                     |

Expand a namespace in **MQTT topics** to set SUBSCRIBE and PUBLISH independently.
A checked `#` includes extensions. Clearing one message replaces that wildcard with
the other named messages. Checking them individually leaves extensions excluded.
**Preview** shows the resulting OPP2 paths for each piste. For example, a scoresheet
on piste `007` can read `openpiste/007/software/record` and publish
`openpiste/007/scoresheet/event` without permission to send `scoresheet/control`.

The [five OPP2 publisher roles](https://github.com/OpenPiste/protocols/blob/main/docs/level2.md#303-publisher-scoped-access-control)
can publish only in their own namespace. Spectator display and Administrator are Fency roles.
Custom permissions replace the entire preset with an OPP2-only list, including when
both columns are empty. **Restore role defaults** restores the wider preset access
described below. Changing roles also resets the list.

The Software preset with All pistes can publish and subscribe to OPP3 tournament data.
The spectator preset reads local and federation tournament discovery, officials and
competition metadata. Scoped displays receive only selected piste IDs, scores and
matches. Select All pistes for tournament-wide rosters, results, tables and rankings.
The board omits licence fields from athlete lists.

An administrator with All pistes can also use arbitrary MQTT topics. MQTT access
never grants desktop management permissions. Wildcard subscriptions only deliver
permitted live and retained messages. Unauthorized publishes disconnect the client.
The Linux release gate exercises these rules with Paho over both transports.
