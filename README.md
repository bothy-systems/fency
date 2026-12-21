<p><a href="https://fency.events/run"><img src=".github/fency-events.png" alt="fency.events" width="252"></a></p>

**Free, open-source fencing tournament software.** Manage entries, draw pools, seed direct elimination and publish results for individual and team competitions. The desktop app runs offline without an account.

## Download the desktop app

[![Download for Windows x64 (EXE)](.github/windows.svg)](https://fency.events/download/windows) [![Download for macOS, Apple silicon and Intel (DMG)](.github/mac.svg)](https://fency.events/download/mac) [![Download for Linux x64 (AppImage)](.github/linux.svg)](https://fency.events/download/linux)

**[Start a competition online](https://fency.events/tournaments/new)** · [See the spectator view](https://fency.events/live/fency-demo-open) · [Event guide and fees](https://fency.events/run)

## Run a competition in your browser

Import your own entries or use the sample draw below to check club separation, pool rankings and direct elimination seeding.

1. [Create a competition](https://fency.events/tournaments/new) and add an individual event. You can stay signed out.
2. Copy the [sample CSV](https://raw.githubusercontent.com/bothy-systems/fency/main/examples/competition.csv), including the header. Choose **Import fencers → Paste a list**, import the 12 fencers and select **Check in · 12**.
3. Open **Pools → Draw the pools**. With club separation on, each pool of six gets two fencers from each club.

![Pool 1 with all 15 bouts scored, two fencers per club and the final indicators](.github/pools.png)

Before seeding direct elimination, check the pool rankings against the signed sheets. Correcting a reversed 5–3 result changes both fencers’ victory totals and indicators. Once both pools are complete, select **Direct elimination → Create tableau**.

![The 12-fencer draw with four byes, a 15–14 semi-final and the final ready to score](.github/tableau.png)

Import entries from CSV, FIE XML or Engarde `.fff` files. Export results as FIE XML, Sport:80 CSV or USA Fencing CSV.

## At the venue

- **One laptop.** The desktop app journals changes to disk and takes automatic snapshots. You can also save backups to a USB drive.
- **Referees and displays.** Start the local server on the laptop. Join phones, check-in desks and TVs by QR code on the same network. A router works without internet. Guest Wi-Fi that isolates devices will block local connections.
- **Scoring machines.** The app supports [Cyrano](packages/cyrano) over UDP and [OpenPiste](packages/openpiste) over MQTT. Test a complete bout with your box and firmware before the event.

<p><img src=".github/referee.png" alt="Referee phone scorer running the final between Gabi Lane and Izzy Dale with period controls, adjustable clock, passivity timer, cards and double hits" width="340"></p>

Local competitions have no licence fee or fencer limit. Sign in for optional online entries, sync and live publishing. Paid online entries incur a service fee and payment processing charges. See [fees and event-day support](https://fency.events/run).

## Check the rules yourself

[Pool allocation](packages/rules/src/pools.ts), [ranking](packages/rules/src/ranking.ts) and [tableau construction](packages/rules/src/tableau.ts) are TypeScript. The [replay suite](packages/rules/src/fie-corpus.test.ts) runs 1,921 anonymised events across foil, épée and sabre. These tests check results against historical records. Fency does not have FIE World Cup homologation.

## Explore the code

The [Svelte UI](packages/organizer) runs in the browser and in the [Tauri 2 desktop app](desktop/src-tauri/src). The desktop app adds a [Rust backup store](desktop/src-tauri/src/vault) and a [local server](desktop/src-tauri/src/local_server). See [Contributing](CONTRIBUTING.md) to replay the historical events, run tests or build an installer.

Found a draw or result you can't explain? [Open an issue](https://github.com/bothy-systems/fency/issues/new) with the format, anonymised inputs, expected result and what happened. Please leave out names, membership numbers and contact details.

## Privacy and updates

Local competitions stay on your laptop unless you share a backup, start the local server or enable online sync. The [desktop updater](desktop/src-tauri/tauri.conf.json) checks for signed updates using the OS, architecture and app version. You can run an event without a connection.

## Licence and contributions

[AGPL-3.0-only](LICENSE) · [Contributing](CONTRIBUTING.md) · [Trademark policy](TRADEMARK.md)

[Bothy Systems](https://bothy.systems) maintains Fency. For support or commercial licensing, contact [hello@bothy.systems](mailto:hello@bothy.systems).
