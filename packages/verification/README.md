# Bounded tournament verification

Run from a checkout with Node 26 and pnpm dependencies installed. The checker is a development dependency. No application imports these models.

| Command after `pnpm --filter @fency/verification run` | Message bound | DE field | Use                                       |
| ----------------------------------------------------- | ------------: | -------: | ----------------------------------------- |
| `verify:fast`                                         |             3 |      2–9 | Local and affected changes                |
| `verify:release`                                      |             4 |     2–12 | Before both web images and desktop builds |
| `verify:nightly`                                      |             6 |     2–15 | Scheduled and manual deeper checks        |
| `verify:report`                                       |               |          | Print the latest summary                  |

The JSON and Markdown in `verification-report/` include the commit, checker version, seed and bounds. CI retains release and nightly reports for 90 days. For failures look up the failing group in `results.json`, check out its commit and rerun its command. Reports from a working tree identify the base commit. A replay can also be run directly, for example `node adapters/handoff.mjs 4` from this directory.

## What a pass means

[The catalogue](catalog.mjs) fixes the minimum generated and distinct state counts and depth per direct search, and the expected case counts per adapter. The runner sets the larger bounds for histories and elimination draws. Each model has one initial state. Transitions count generated successors, including repeated states. The gate requires an empty queue, the checker's success marker and a successful exit. Missing cases, timeouts, mismatches and surviving negative controls fail the run. The checker test requires a counterexample for a deliberately broken single-write rule.

| Model or adapter                                | Property and assumptions                                                                                                                                                                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| draw, cut, score, directBox                     | Seed complements through 256, all adjacent ties at a four-person cut, five-hit scores including invalid boundaries, sheet marks                                                                                                           |
| priority, clock                                 | Individual priority against victory flags, withdrawals, exclusions, both out, display precision boundaries                                                                                                                                |
| lastLeg, reach                                  | Ninth relay leg with specified preceding scores and overtime tie reachability                                                                                                                                                             |
| directMerge, mergeDelivery, directCloud         | Duplicate writes, superseded writes and two-piste cloud routing                                                                                                                                                                           |
| Delivery                                        | One key, second entry replaces first, remaining entries concurrent. Replay every bounded delivery prefix against Log, including duplicate and reversed delivery. The abstract search also explores arbitrary repeats over the finite set. |
| Handoff                                         | One pending result and one possible move. Replay every word of move, END on piste one and END on piste two through Opp2Session, onPiste and standings. The new owner loads the pending result on transfer.                                |
| Review                                          | PREV captures a revision. A competing write invalidates that review. Replay representative orders on both pools and DE, with both winner orientations.                                                                                    |
| corrections, enumeration                        | Flip each feeder after advancement. Ignore changes within equal places. Exhaust three-person five-hit pools with exclusions, all DE winner choices at each size and cumulative relay scores around each target.                           |
| endings, assignments, sanctions, protocol, team | ACK/NAK, duplicate END, device sequence reuse after restart, exchanged identities, alternate piste, card order, relay results, rollback, topic translation and fragmented frames                                                          |
| scheduling, rules, roundtrip                    | Pool and league composition, pistes, referees, timing, placements, formats, eligibility and XML export/replay for all three weapons                                                                                                       |

TLA-ts executes the imported TypeScript functions over finite inputs. Fast omits lastLeg, reach and directCloud. The three TLA+ specifications describe independent abstract transitions. Replay checks run production code against expected observable outcomes. They do not establish full refinement or unbounded correctness. The seven negative controls corrupt observations for bracket seeding, duplicate END, obsolete assignment, priority, stale final, lost conflicts and wrong-piste routing. Actual MQTT authorization and persistence require the separate native desktop tests.

When extending a model, cite its authority, add a production trace, update the catalogue and explain changed bounds. Preserve a failing trace as a regression. Avoid comparing source text or generating expected outcomes from the implementation under test.

## References

- FIE [Organisation](https://static.fie.org/uploads/40/204282-Organisation%20rules%20August%202026%20ang.pdf) o.67–82, o.99 and [Technical](https://static.fie.org/uploads/40/204126-Technical%20rules%20August%202026%20ang.pdf) t.38–41, t.124 and t.170, August 2026.
- [OpenPiste Level 2](https://github.com/OpenPiste/protocols/blob/d1f4d285f576810623c8f3a652a7604823f1e552/docs/level2.md) §§15, 17, 25–27 and [MQTT 3.1.1](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html) §§3.3 and 3.8–9.
- Conflict handling, revision protection and rollback are Fency contracts.
