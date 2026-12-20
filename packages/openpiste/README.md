# packages/fency/openpiste

OpenPiste Protocol implementation for fency.events covering [Level 2 (OPP2)](https://github.com/OpenPiste/protocols/blob/main/docs/level2.md) scoring machines and [Level 3 (OPP3)](https://github.com/OpenPiste/protocols/blob/main/docs/level3.md) live tournament publishing over MQTT. Completely independent of `@fency/cyrano`; shares `@fency/piste` for competition bout ordering, FIE bout-ending validation, and live venue displays.

| File             | Subpath                    | What                                                                                                                   |
| ---------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `src/level2.ts`  | `@fency/openpiste/level2`  | OPP2 topic parsing, QoS 1 `seq` deduplication (§27), §15 swap/mismatch guards, `software/*` publishers, `Opp2Session`. |
| `src/level3.ts`  | `@fency/openpiste/level3`  | OPP3 schema, `Level3Publisher`, `Level3Store`, validation, and cloud bridge topic prefixes.                            |
| `src/feed.ts`    | `@fency/openpiste/feed`    | Live OPP2 + OPP3 feed joiner (`Level3LiveFeed`), clock interpolation, and athlete name formatters.                     |
| `src/mqtt-ws.ts` | `@fency/openpiste/mqtt-ws` | Zero-dependency browser/Node MQTT 3.1.1 client over WebSockets (`MqttWsClient`).                                       |

The fency.events desktop app (`apps/fency/desktop/src-tauri/src/opp2.rs`, `opp2_broker.rs`, and `opp2_bridge.rs`) runs the embedded pure-Rust MQTT 3.1.1 broker and outbound bridge over TCP/TLS/WS and passes messages to `Opp2Session` and `Level3Publisher` here.
