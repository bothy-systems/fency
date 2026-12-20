# packages/fency/piste

Protocol-agnostic piste layer shared by scoring-machine protocols (`@fency/cyrano` and `@fency/openpiste`) and live venue displays (`@fency/organizer`).

| File          | What                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/bout.ts` | A piste's bouts in order from `@fency/rules` (`onPiste`) and typed FIE bout-ending validation (`validateEnding`). |
| `src/live.ts` | `LivePiste` display model, log-derived piste board (`fromLog`), overlay merge (`mergeLive`), and validation.      |
