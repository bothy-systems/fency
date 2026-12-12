# packages/fency/opp2

Scoring machines on fency.events over the open-source OpenPiste Protocol Level 2 ([OPP2 spec](https://github.com/OpenPiste/protocols/blob/main/docs/level2.md)): native typed JSON over MQTT. Completely independent of `@fency/cyrano`; shares `@fency/piste` for competition bout ordering, FIE bout-ending validation, and live venue displays.

| File          | What                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| `src/opp2.ts` | Topic parsing, QoS 1 `seq` deduplication (§27), §15 swap/mismatch guards, `software/*` publishers, and `Opp2Session`. |

The fency.events desktop app (`apps/fency/desktop/src-tauri/src/opp2.rs`) runs the pure-Rust MQTT 3.1.1 client over TCP and passes messages to `Opp2Session` here.
