# packages/fency/rules

[FIE rulebooks and article guide](docs/fie/README.md) links the official editions to the code and tests.

The rules of a fencing competition, as plain functions: entries and scores in; pools, bout orders, rankings, tableaux and places out. No screens, no database, no clock and no dice: where the rules draw lots, the caller draws them and passes the order in, so the same inputs always give the same competition.

| File             | What                                                                                                                  | Rules                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `src/pools.ts`   | How a field splits into pools, and who goes in which: the serpentine, clubmates kept apart, and a note of every move. | FIE o.67, o.68         |
| `src/orders.ts`  | The order a pool fences its bouts in, for 3 to 12, with clubmates meeting first.                                      | FIE o.69, o.70         |
| `src/ranking.ts` | Checking a pool score, ranking after the pools, and who goes through.                                                 | FIE o.72 to o.74, t.38 |
| `src/tableau.ts` | The direct elimination table, its byes, who meets whom as results come in, and final places.                          | FIE o.76 to o.82       |

Beside the rules is a competition as fency.events keeps one. These are plain TypeScript too, used by its pages, its server and the referees' phones alike, and imported by name (`@fency/rules/competition`). The clock and the lot are the caller's to pass; where it passes none, they are the machine's.

| File                 | What                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/log.ts`         | The log a competition is: every change an entry, logs from two laptops merged, and both kept where they part. |
| `src/competition.ts` | What the log's keys mean: fencers, check-in, the pool draw, scores, cards, the ranking, the tableau.          |
| `src/export.ts`      | The results written out, as a CSV and as the FIE's XML.                                                       |
| `src/events.ts`      | The words for an event and its dates, an address made from a name, and a mistyped email address guessed.      |
| `src/bf.ts`          | A British Fencing member as its rankings give them, and how that differs from a fencer as entered.            |

`pnpm --filter @fency/rules test` runs the tests: the rulebooks' own tables and examples, and properties checked over random competitions.

Not here yet: more than one round of pools, repêchage, fencing for places, a bout for third, and teams (steps 7 and 8).
