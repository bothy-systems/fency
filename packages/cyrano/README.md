# packages/fency/cyrano

Scoring machines on fency.events over the FIE's Cyrano protocol ([the spec](https://superfencingsystem.com/CyranoProtocol-1-1.pdf), EFP1 and EFP1.1 over UDP). Shares `@fency/piste` with `@fency/openpiste` for competition bout ordering, typed FIE scoring validation, and live venue displays.

| File              | What                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------- |
| `src/protocol.ts` | A Cyrano message read from a machine's text, and written for one. Nothing of fency's. |
| `src/piste.ts`    | Cyrano `DISP`, `INFO`, `NEXT`, `PREV`, `ACK`/`NAK` adapter over `@fency/piste/bout`.  |
| `src/live.ts`     | Projects a Cyrano `INFO` message into `@fency/piste/live`'s `LivePiste` snapshot.     |

A browser can't send UDP, so the datagrams pass through the fency.events desktop app (`apps/fency/desktop`), which listens on port 50100 and passes them to `@fency/organizer/machines`.
