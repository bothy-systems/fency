# Bounded tournament verification

Run locally with Node 26 and the workspace dependencies installed. The models are development tools. They run on demand and have no release role.

## One bout

```sh
pnpm --filter @fency/verification run model 10
```

The number is the maximum number of actions, with a default of 10 and a minimum of 3. [Bout.tla](models/Bout.tla) explores a single bout. Each step can move the assignment, propose either winner, deliver any old or current END, or correct an existing result. Repeating delivery models a lost reply. Loading a new result after a correction captures the new revision. Even a move back to the first piste creates a fresh assignment.

The abstract machine accepts proposals by assignment and revision. Independently, the model tracks which proposals were made since the last move or edit. It checks that only these proposals can commit, that a revision has at most one accepted winner, and that the latest accepted result appears in the winner variable. It assumes a valid score already mapped to draw order. It has one authoritative desk and no message expiry. The step counter is part of the state. Depth in the checker output includes the initial state.

### Measured search cost

One run per bound on Linux x64, Node 26.15.1, tla 0.0.21, one checker worker, seed 42. Times include launching the checker. Every search exhausted its queue. These are observations on one machine.

| Actions |  Generated |   Distinct | Wall time |
| ------: | ---------: | ---------: | --------: |
|       8 |     56,446 |     21,549 |    0.23 s |
|       9 |    205,987 |     75,190 |    0.33 s |
|      10 |    754,046 |    263,921 |    0.71 s |
|      11 |  2,765,102 |    929,991 |    2.78 s |
|      12 | 10,146,951 |  3,285,158 |    8.39 s |
|      13 | 37,237,042 | 11,622,543 |   26.71 s |

## All models and replays

```sh
pnpm --filter @fency/verification run verify
```

The expanded suite includes 39 direct models, five TLA+ specifications, native replays and a checker self-test. A failed property returns a nonzero exit after the other checks finish. Check the exit code and first counterexample for each failed model in `verification-report/results.json`. A checker error or incomplete search is inconclusive.

For fast reproduction, run `node adapters/telemetry.mjs`, `node adapters/ratings.mjs`, `node adapters/calendar.mjs`, `node adapters/redelivery.mjs`, `node adapters/corrections.mjs`, `node adapters/feed.mjs` or `node adapters/tournament.mjs` in this directory. The JSON lines include the case count, mismatch count and first failing input for each property. These adapters use Node for full tournament projections, locale-sensitive ordering and MQTT client setup, which rely on host APIs outside the checker runtime.

| Trace                                  | Expected behaviour                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| lineup and swapCommit                  | OPP2 §§15, 16, 25. After a confirmed assignment and side exchange, END must credit the current physical winner in pool and DE logs.                                                                    |
| boxState and waiting                   | Only Waiting may accept NEXT. Deliver old Waiting after Fencing, Halt or Pause and inspect the actual match publications.                                                                              |
| halt and clockRetry                    | A late running clock cannot undo a halt. Check the desk and spectator feed at 0, 5.5 and 60 seconds.                                                                                                   |
| wholeHits and scoreDomain              | FIE t.38, t.40. For normal scores, only nonnegative whole hits may commit. Replay missing, null, text, negative and fractional fields on either side.                                                  |
| roundOrder and eloOrder                | Singular, plural and hyphenated quarter-final and semi-final labels must preserve chronological sequential Elo across all six input orders.                                                            |
| fieldWeights                           | Placing-only rating graphs for 2–130 entrants. Check equal total weights, ties, duplicates and the 128-person cap.                                                                                     |
| discipline and awards                  | FIE t.149.2 and t.150.2. A saved award resolving a joint bronze cannot transfer across a changed classification.                                                                                       |
| fractions and poolRatios               | FIE o.73. Unequal pool sizes with identical indicators and hits, covering 2–15 bouts and all victory totals.                                                                                           |
| acceptance                             | OPP2 §§27–28. Deliver stale snapshots and retained controls after ordinary delivery, reboot and wrap. A live END must still be accepted exactly once.                                                  |
| assignment                             | OPP2 §§15–17, 25. For pools and DE, vary the match echo, side swaps, draw, revisions and pairing. Only a current assignment may commit, and only an unchanged retry may receive another ACK.           |
| commit                                 | OPP2 §25.8. One bout and one desk. Explore disk failures, ACK retries, independent record delivery, corrections, exit timers and late completions after switching competitions.                        |
| replicas                               | Three laptops each have an offline edit. Deliver a review of two edits and the original entries in any order with duplicates. The unreviewed edit survives.                                            |
| exchange                               | One two-chunk exchange. Preserve the first checkpoint and its refusal status, coalesce mid-flight edits, and ignore delayed replies after failure, retry or retirement.                                |
| intake                                 | Register up to four entrants, withdraw check-in or remove an absent entrant. Only the first draw can fill places by registering or checking in more entrants.                                          |
| progression                            | Reopen pools or either of two DE stages in any order. A dispute, pending barrage, changed draw or classification review prevents premature advancement or final results.                               |
| cascade                                | FIE o.76–82. Explore repeated semi-final corrections and erasures in a four-person tableau. A stored final counts only while both finalists match in order.                                            |
| qualification                          | FIE o.73.3. For three ranked fencers and a cut at two, preserve an equal-place lot, include boundary ties and block advancement from incomplete stages.                                                |
| scoreRetry and scoreCommit             | OPP2 §§15, 25, 27. Redeliver an old score after a correction. In pools and DE, project END back through the log after ordinary delivery, restart and uint32 wrap. Only the corrected winner may stand. |
| displayRetry                           | Through the live feed, repeat older apparatus packets as live or retained messages after both increases and decreases. Read the physical piste score.                                                  |
| identityRetry and catalogueRetry       | OPP2 §31.5. Rename a tournament and repeat its old identity announcement on local and cloud topics, including sequence restarts and wraps.                                                             |
| credentials, delegation and refereeXml | Referee weapons restrict assignments. XML 1.0 §2.3 permits either quote delimiter for each of family name, given name and licence.                                                                     |
| resourceIdentity and occupancy         | Resolve named and legacy officials symmetrically. Compare capacity 1–3 with a minute-by-minute count across midnight on leap day, including venue aliases and adjacent slots.                          |
| handover and scratches                 | FIE t.41 non-final relay boundaries and o.73–74 annulments. Compare every subset of withdrawals in a four-person pool with removing their bouts before ranking, for ordinary and priority wins.        |
| returnTrip                             | Load a pool or DE score on piste 1, transfer and load on 2, then move back to 1. Without another NEXT the original END has no current assignment.                                                      |
| reconnect and feedRetry                | Replay the original Level 3 match frame after a sequence restart with a newer timestamp. The new score must survive. Also replay across the uint32 boundary.                                           |
| livePair and feedPair                  | A nonblank apparatus ID outside the running match rules out a join, even if the other ID is blank. Check both orientations, offline status and reversed pairs.                                         |
| dispatch                               | A ready semi-final occupies one venue piste under every equivalent spelling accepted by the venue parser.                                                                                              |

This also checks the smaller models, six-step delivery and transfer histories, and DE outcomes through 15 entrants. It uses two concurrent processes with one worker per search. The ten-minute timeout applies per process. The JSON and Markdown under `verification-report/` record timing by model and replay group, search counts, seed, checker version and the reproduction command. Uncommitted runs identify the base commit. To inspect a replay directly, run for example `node adapters/handoff.mjs 4` in this directory.

The telemetry tests compare ordered delivery with a duplicate, delayed first delivery and a retained replay. They inject frames into the public receivers to test their behaviour under reordering. They do not establish how frequently a broker or device produces each trace.

The Level 2 retry checks assume a single publisher, strictly increasing wall-clock timestamps on new packets and byte-for-byte duplicates. The live-feed replay uses public message ingestion without a network broker. The uint32 wrap cases run in Node because the checker enumerates signed 32-bit action arguments.

## What a pass means

[The catalogue](catalog.mjs) fixes the minimum generated and distinct state counts and depth per direct search, and the expected case counts per adapter. The runner sets the larger bounds for histories and elimination draws. Each model has one initial state. Transitions count generated successors, including repeated states. The runner requires an empty queue, the checker's success marker and a successful exit. Missing cases, timeouts, mismatches and surviving negative controls fail the run. The checker test requires a counterexample for a deliberately broken single-write rule.

| Model or adapter                                | Property and assumptions                                                                                                                                                                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| draw, cut, score, directBox                     | Seed complements through 256, all adjacent ties at a four-person cut, five-hit scores including invalid boundaries, sheet marks                                                                                                           |
| priority, clock                                 | Individual priority against victory flags, withdrawals, exclusions, both out, display precision boundaries                                                                                                                                |
| lastLeg, reach                                  | Ninth relay leg with specified preceding scores and overtime tie reachability                                                                                                                                                             |
| directMerge, mergeDelivery, directCloud         | Duplicate writes, superseded writes and two-piste cloud routing                                                                                                                                                                           |
| field, ratings, pisteCapacity, interpolation    | Balanced partitions for 17 field sizes, USA Fencing Athlete Handbook 2026–27 §2.1.4 classification lapse on 1 August, overlapping capacity around leap-day midnight and live clock bounds                                                 |
| Resolution, resolution                          | Two offline scores and one resolution superseding both. Replay every delivery prefix to two replicas up to six actions, including review before either score.                                                                             |
| partitions, rematches, homonyms, retained       | Pod assignment and repeat writes for 4–32 entrants, sparring corrections and deletions, ambiguous ranking imports, retained Level 3 publication and removal                                                                               |
| Delivery                                        | One key, second entry replaces first, remaining entries concurrent. Replay every bounded delivery prefix against Log, including duplicate and reversed delivery. The abstract search also explores arbitrary repeats over the finite set. |
| Handoff                                         | One pending result and one possible move. Replay every word of move, END on piste one and END on piste two through Opp2Session, onPiste and standings. The new owner loads the pending result on transfer.                                |
| Review                                          | PREV captures a revision. A competing write invalidates that review. Replay representative orders on both pools and DE, with both winner orientations.                                                                                    |
| corrections, enumeration                        | Check dispatch and late END after pool edits, erasure and conflict. Flip feeders after advancement. Exhaust three-person pools with exclusions, DE winner choices and relay scores around targets.                                        |
| endings, assignments, sanctions, protocol, team | ACK/NAK, duplicate END, device sequence reuse after restart, exchanged identities, alternate piste, card order, relay results, rollback, topic translation and fragmented frames                                                          |
| scheduling, rules, roundtrip                    | Pool and league composition, pistes, referees, timing, placements, formats, eligibility and XML export/replay for all three weapons                                                                                                       |

TLA-ts executes the imported TypeScript functions over finite inputs. The five TLA+ specifications describe independent abstract transitions. Replay checks run production code against expected observable outcomes. They do not establish full refinement or unbounded correctness. The seven negative controls corrupt observations for bracket seeding, duplicate END, obsolete assignment, priority, stale final, lost conflicts and wrong-piste routing. Actual MQTT authorization and persistence require the separate native desktop tests.

When extending a model, cite its authority, add a production trace, update the catalogue and explain changed bounds. Preserve a failing trace as a regression. Avoid comparing source text or generating expected outcomes from the implementation under test.

## References

- FIE [Organisation](https://static.fie.org/uploads/40/204282-Organisation%20rules%20August%202026%20ang.pdf) o.67–82, o.99 and [Technical](https://static.fie.org/uploads/40/204126-Technical%20rules%20August%202026%20ang.pdf) t.38–41, t.124 and t.170, August 2026.
- [OpenPiste Level 2](https://github.com/OpenPiste/protocols/blob/d1f4d285f576810623c8f3a652a7604823f1e552/docs/level2.md) §§15, 17, 25–27 and [MQTT 3.1.1](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html) §§3.3 and 3.8–9.
- Conflict handling, revision protection and rollback are Fency contracts.
