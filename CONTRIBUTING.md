# Contributing to Fency

[Try the competition UI online](https://fency.events/tournaments/new) with the [sample entry list](examples/competition.csv). You can run through a draw without signing in.

## Replay the rules with Node.js

Use Node.js 26. You can run the historical replay suite before installing any packages.

```sh
git clone https://github.com/bothy-systems/fency.git
cd fency
node --test packages/rules/src/fie-corpus.test.ts
```

For a rules change, add a regression test alongside the fix. Include anonymised inputs, the expected result and the relevant rule article or federation guidance.
Run the [bounded verification suite](packages/verification/README.md) when changing scoring, corrections, OpenPiste or log delivery.

## Develop the UI

From the repository root, use the pnpm 12 version pinned in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run test
pnpm run fie-report
pnpm run build:web
```

Use `pnpm run web:dev` to serve the frontend at [localhost:1420](http://localhost:1420). In a browser this opens the join screen for devices on the local network. Use the desktop shell below to host a competition locally.

## Develop the desktop app

Install stable Rust and the [Tauri 2 prerequisites for your operating system](https://v2.tauri.app/start/prerequisites/). After building the UI above, run the desktop app with hot reload.

```sh
pnpm run dev
```

Stop the development server before building an installer.

```sh
pnpm run test:rust
cargo clippy --manifest-path desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
pnpm --filter @fency/desktop exec tauri build
```

## Submit a change

- Use **venue**, **local server**, **fency.local** and **up next** in user-facing copy.
- Format changes with `pnpm run format` and run the checks for the code you touched.
- Describe how to reproduce the problem and verify the fix. Use fictional names in fixtures and screenshots. Remove membership numbers and contact details.
- We integrate accepted changes upstream and publish them here through an automated mirror.

By submitting a pull request or patch, you agree to license your contribution under the project's [GNU Affero General Public License v3.0](LICENSE).
