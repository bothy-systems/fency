# Contributing to Fency

Thank you for helping improve open-source fencing tournament software.

## Development setup

Requirements:

- Node.js 26+ and pnpm 12+
- Rust (stable) and platform Tauri 2 prerequisites (see the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/))

Install dependencies and run checks:

```sh
pnpm install
pnpm run check
pnpm run test
pnpm run test:rust
```

Run the UI in a browser or inside the Tauri desktop shell:

```sh
pnpm run web:dev   # SvelteKit frontend at http://localhost:1420
pnpm run dev       # Full Tauri desktop app
```

## FIE rules conformance

The rules engine (`packages/rules`) carries an automated FIE conformance suite covering pools,
seeding, DE tableaus, repechage, teams, and tiebreaks:

```sh
pnpm run fie-report
```

If you fix a rules edge case or federation quirk, please include a failing unit test alongside
the fix and cite the relevant rule article.

## Terminology and style

- User-facing copy says **venue** (not "hall"), **local server** / **fency.local** (not "hub"), and
  **up next** (not "on deck").
- Keep code formatted with `pnpm run format` and warning-free under `pnpm run check` and
  `cargo clippy --manifest-path desktop/src-tauri/Cargo.toml --all-targets -- -D warnings`.

## Licence

By submitting a pull request or patch, you agree that your contribution is licensed under the
project's GNU Affero General Public License v3.0 (`LICENSE`).
