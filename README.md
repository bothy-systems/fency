<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/fency-events-dark.png">
    <img src=".github/fency-events-light.png" alt="fency.events" width="224">
  </picture>
</h1>

Free, open-source, offline-first fencing tournament software for **macOS, Windows, and Linux**.

Run club nights, regional opens, and national championships without licences, per-event fees, or
relying on venue Wi-Fi. Built with [Tauri 2](https://tauri.app), Rust, and Svelte 5.

- **Website & installers:** [fency.events/run](https://fency.events/run)
- **Hosted live results & online entries (optional):** [fency.events](https://fency.events)

## Why Fency

- **Works 100% locally, no account required:** Run pools, direct elimination (DE), repechage, and
  team events offline on macOS (Apple Silicon & Intel), Windows, and Linux.
- **Always-on Vault & `.fency` USB backups:** Every competition is stored in a CRC32-framed
  append-only journal on disk with atomic `.bak` state files, automatic 5-minute and pre-draw
  SHA-256 verified `.fency` snapshots to a USB drive or folder, and one-click offline restore on a
  spare laptop.
- **Zero-internet venue LAN sync (`fency.local`):** An embedded pure-Rust HTTP + SSE server
  (port `50180`, optional mDNS `fency.local`) lets backup DT laptops, check-in desks, referee
  phones, and venue displays join over a local router via QR code with role-based permissions.
- **Scoring machine integration:** Native FIE **Cyrano** (UDP `50100`) and **OpenPiste OPP2**
  (MQTT `1883`) support, plus StripView displays.
- **Auditable FIE rules engine:** Pure TypeScript rules package (`packages/rules`) with automated
  FIE conformance tests (`pnpm run fie-report`).
- **Optional cloud publishing:** Sign in to [fency.events](https://fency.events) if you want
  one-click public live results, online entries, or federation rankings. Local tournament running
  remains completely free and uncrippled without an account.

## Repository layout

| Path                  | Description                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `desktop/`            | Tauri 2 desktop app (`src/` SvelteKit SPA + `src-tauri/` Rust Vault, `fency.local` LAN server, Cyrano & OPP2 actors) |
| `packages/rules/`     | Pure TypeScript FIE tournament rules (pools, seeding, DE, repechage, teams, tiebreaks) and conformance suite         |
| `packages/organizer/` | Shared organiser, referee, captain, and venue display UI                                                             |
| `packages/piste/`     | Live piste state machine shared across scoring machine protocols                                                     |
| `packages/cyrano/`    | FIE Cyrano UDP protocol parser and serializer                                                                        |
| `packages/opp2/`      | OpenPiste Level 2 (OPP2) protocol parser and serializer                                                              |
| `packages/design/`    | Fency design system tokens, styles, and Svelte components                                                            |
| `packages/i18n/`      | Localised UI catalogues (16 languages)                                                                               |

## Building from source

Prerequisites: Node.js 26+, pnpm 12+, Rust (stable), and the
[Tauri 2 platform dependencies](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install

# Type-check all packages and the desktop frontend
pnpm run check

# Run JS/TS unit tests (rules, Cyrano, OPP2)
pnpm run test

# Run Rust tests (Vault, crash recovery, fency.local HTTP + ACLs)
pnpm run test:rust

# Run the frontend alone in a browser (http://localhost:1420)
pnpm run web:dev

# Run the full Tauri desktop app
pnpm run dev
```

To build a release installer for your current OS:

```sh
pnpm --filter @fency/desktop exec tauri build
```

## Privacy & updates

Fency Desktop includes **no usage analytics, tracking beacons, or device identifiers**. When online,
it performs a standard signed update check (`fency.events/api/app/latest/<os>/<arch>/<version>`)
sending only the OS, CPU architecture, and current app version. Automatic updates are paused
whenever a competition is in progress.

## Commercial services & support

The desktop software and tournament packages in this repository are free and open source under the
**GNU Affero General Public License v3.0** (`LICENSE`).

[Bothy Systems](https://bothy.systems) funds ongoing development through optional hosted services on
[fency.events](https://fency.events) (online entries, live results hosting, club memberships,
rankings, and tournament/federation support). For federation deployments, support contracts, or
commercial licensing inquiries, email [hello@bothy.systems](mailto:hello@bothy.systems).

See [TRADEMARK.md](TRADEMARK.md) for branding guidelines when distributing forks.
