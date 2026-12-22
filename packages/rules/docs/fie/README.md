# FIE competition rules

Start at the [FIE’s official rules index](https://fie.org/fie/documents/rules). It lists the current books by language and date. For a change to competition logic, cite the book, edition and article in the test. Check the effective date of any later decision before applying it to an older competition.

## English editions

Checked on 22 December 2026. The dates below are the dates on the index. These PDF links identify specific editions and can go stale when the FIE updates the index.

| Book                                                                                                            | Listed           | Use it for                                                               |
| --------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| [Introduction](https://static.fie.org/uploads/28/141005-RIntroduction%20ang.pdf)                                | 7 July 2022      | Background to the rules                                                  |
| [Organisation rules](https://static.fie.org/uploads/42/213682-Organisation%20rules%20December%202026%20ang.pdf) | 17 December 2026 | Competition formats, seeding, pools, tableaux and classifications (`o.`) |
| [Technical rules](https://static.fie.org/uploads/42/213688-Technical%20rules%20December%202026%20ang.pdf)       | 17 December 2026 | Conduct of bouts, scoring and penalties (`t.`)                           |
| [Material rules](https://static.fie.org/uploads/40/204156-book%20material%20August%202026%20ang.pdf)            | 3 August 2026    | Equipment regulations (`m.`)                                             |
| [Publicity code](https://static.fie.org/uploads/34/172609-Publicity%20Code%20ang.pdf)                           | 2 October 2024   | Advertising and sponsorship                                              |

## Find the implementation

These are starting points for review. The [conformance report script](../../scripts/fie-conformance-report.mjs) maps more articles to test suites. A passing test describes Fency’s current interpretation.

| Question                                     | Articles      | Code                               | Tests                                                  |
| -------------------------------------------- | ------------- | ---------------------------------- | ------------------------------------------------------ |
| How are fencers assigned to pools?           | o.67–68       | [Pools](../../src/pools.ts)        | [Rules](../../src/rules.test.ts)                       |
| Who fences next in a pool?                   | o.69–70       | [Bout orders](../../src/orders.ts) | [Rules](../../src/rules.test.ts)                       |
| How do results affect qualification?         | o.72–74, t.38 | [Ranking](../../src/ranking.ts)    | [Individual events](../../src/fie-conformance.test.ts) |
| Where do byes go and how are places decided? | o.76–82       | [Tableau](../../src/tableau.ts)    | [Competition](../../src/competition.test.ts)           |
| What is the relay order?                     | o.99.3        | [Teams](../../src/team.ts)         | [Team events](../../src/fie-team-conformance.test.ts)  |

## Search an authorised local copy

Section 2 of the [FIE’s terms](https://fie.org/terms-and-conditions) describes limited personal, non-commercial use of unchanged material with the terms included. Obtain written permission covering transcription and redistribution before publishing a copy here. This package is mirrored publicly. Keep PDFs and extracted text outside the checkout and within the scope of your permission.

For PDFs you have permission to store and transcribe, install Poppler (`brew install poppler` on macOS or the `poppler-utils` package on Debian). From this package directory, run:

```sh
node scripts/transcribe.mjs "$HOME/fie/organisation.pdf" "$HOME/fie/technical.pdf"
```

Each PDF gets a searchable Markdown file beside it, with a SHA-256 fingerprint, a page index for article references and a layout-preserving text block per PDF page. Search for `o.69` to find both mentions and the rule itself. The index cannot distinguish a cross-reference from a heading. Use the PDF page number to check tables, diagrams and ambiguous text against the original. Pages with no extractable text are flagged for manual review. The script works offline, skips OCR and refuses to overwrite existing files.

For a new edition, keep the edition in the filename, compare the affected pages, update the links and article references here, then run `pnpm --filter @fency/rules test`.

## Implementation audit, 16 December 2026

Reviewed the English sources linked above, including the software-relevant provisions of the Material Rules. The [measuring sheet](https://static.fie.org/uploads/28/143507-FIE_Measuring%20AI%20ang.pdf) accompanies the publicity code. It deals with the size of identification marks. The introduction gives historical context. The software review excludes physical equipment, fencing technique and decisions that require observation by an official. PDF page numbers below refer to these editions.

The individual presets follow the December 2026 Organisation and Technical Rules (including pool P-cards under t.124.1, effective 1 January 2027). For later events confirm the governing amendments and local variations. A passing regression suite does not confer FIE approval.

| Area                                         | What Fency does                                                                                                                                                                                  | Evidence and boundaries                                                                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pool composition, o.67–70                    | Uses sixes and sevens for the FIE split and validates that every entrant fits. Keeps nation separation distinct from configurable club grouping.                                                 | [Pool checks](../../src/pools-audit.test.ts). Larger pools and local grouping heuristics extend the standard tables. Check the ranking source when importing a manually seeded international event.                                                |
| Pool scores and qualification, t.38, o.72–74 | Keeps the winner separate from the score. Compares victory ratios before indicators and hits scored. Preserves a tie across an ordinary cut.                                                     | [Ranking](../../src/ranking.ts). Fency annuls earlier pool bouts on abandonment as well as exclusion. Confirm the o.74.2 interpretation with the event authority.                                                                                  |
| Stages and classification, o.76–82           | Distinguishes a vacant slot from a pending opponent. A manual swap changes the draw order, while a changed qualifying field can invalidate the draw.                                             | [Stage checks](../../src/competition-audit.test.ts) and [bracket checks](../../src/de-audit.test.ts). [Repêchage](../../src/repechage.ts) includes historical formats.                                                                             |
| Scheduling, o.80.3                           | Uses a ten-minute default interval between elimination rounds. Checks piste and official conflicts, including across midnight on dated bookings.                                                 | [Scheduling checks](../../src/format-audit.test.ts). Scheduled gaps do not measure elapsed rest after a delayed bout. A short list of officials can still produce a flagged conflict. Recheck assignments as opponents become known.               |
| Teams, o.99.3–7, t.41, t.124                 | Tracks relay order, cumulative scores, priority, sanctions and the losing side on forfeits. An optional pre-sanction score preserves a regulation P-red before a second sanction or overtime.    | [Relay checks](../../src/team-audit.test.ts). Older records only identify the last sanction. A single substitution per side cannot describe a tactical return or a mid-leg medical handover.                                                       |
| Publication and replay                       | Exports distinguish pool qualifiers who bypass the preliminary table from exempt entrants who skipped pools. An explicit withdrawal or exclusion takes precedence over a partial lead in replay. | [Export](../../src/export.test.ts) and [replay](../../src/replay.test.ts). XML status codes belong to the interchange specification. Replay groups pool rounds before tableaux, so it cannot independently validate arbitrary interleaved formats. |

### Formula A and Formula B

- **Senior World Cup and Grand Prix.** Organisation pp. 27–28, o.83–88. World Cup elimination is 20–30%, with 25% selected in Fency. Grand Prix uses 30%. The cut still uses whole entrants and honours ties. Announce the number under o.72. Selecting a new preset does not convert a saved format. Check the percentage on older Grand Prix events before drawing.
- **Three separate decisions.** For the initial exemption, o.85.4 uses lots for a tie at 16th in the official ranking. After pools, o.86.2 requires a five-hit barrage for the last direct place. That differs from an ordinary qualifying tie under o.73.3. For new formats the bypass count comes from the preliminary stage and the tie procedure comes from the saved regulations. The exemption barrage uses the existing round-robin scorer when more than two tie. If the tie persists, the organizer must refer it to the bout committee. Under o.87.2–5 the exempt seeds draw in pairs and absent entrants leave empty positions. [Progression tests](../../src/competition-audit.test.ts) and [the full preset](../../src/competition.test.ts) cover these transitions.
- **Junior, cadet and zonal formats.** Organisation p. 29, o.89–94. Check the event category before using the senior preset. Formula B uses pools followed by an integral tableau. Both A and B award equal thirds. Olympic and regional programmes have separate provisions under o.95–96.

### Applying rules to a format

A format is still a list of stages. A preset supplies both the stages and the initial regulations. The same stages can run under different regulations. The authority, edition and competition class identify the source of the defaults. Decisions use the saved properties, including any local changes.

- Under **More** in the first pool round, choose club or nation separation. Automatic follows the first ranking source. The senior World Cup and Grand Prix presets choose nation separation under o.68.2.
- In a preliminary round following pools, **Barrage for a bye** applies the five-hit procedure at the configured bypass boundary. Otherwise tied seeds are drawn by lot. A separate exact-cut barrage takes precedence. The controls apply across the event and lock at the first draw.
- For new writes use `formatWrite(event, rounds, regulations)`. `plan` returns only the stages. `competitionRegulations` returns the saved policy. Both travel in one log entry so undo and offline sync cannot mix edits. Untouched standard events use local defaults, recorded at the first draw. Old unversioned formats retain the previous ranking-source and Formula A conventions.
- Each new Organizer draw records a `basis` alongside its realized order. This includes the event category, policy, ranking inputs, pre-lot places, attendance and source order. Pool sheets also keep the group used to order bouts, including for late arrivals. Earlier records without that group still use the current affiliation. Attendance alone does not establish federation eligibility. Never reconstruct a missing historical snapshot from the current roster.

### Classification and qualification decisions

- **Order within an elimination group (o.82.4).** For a direct elimination without pools, select the pre-lot ranking under More before drawing. Equal places remain equal. A draw without this setting or without a snapshot retains the original seed order. Pool-based draws use the pool ranking and retain the exemption bands.
- **After exclusion (o.79, t.149.2 and t.150.2).** A withdrawal retains a place in direct elimination. An exclusion removes it. The points review option holds final classification for an official when lower finishers could move. The World Cup and Grand Prix presets enable it. Local events leave vacancies by default. In Results, confirm only those who actually received points. A post-final black card can open this review from Cards without changing the bout. Preliminary elimination vacancies carry through to the last tableau. Check the proposed places before confirming. A vacant first place leaves the event without a winner.
- **Shared bronze.** If a higher place opens and both third-place finishers received points, use the ranking for the tableau. If that ranking is also tied, the organizer records the official decision. An inconsistent points selection that would put two unrelated places together needs correction.
- **Persistent ties.** An unresolved barrage holds qualification. Record the committee's decision for the outstanding spots only, with its reason. It applies only to that boundary and set of scores. A changed result requires renewed review if still tied.
- **Limits.** Points are confirmed by the official, not computed from season rankings. Completed individual final tableaux support post-event changes. Pool-only competitions and team events retain their existing classification workflows. A classification correction is scoped to the original draw and placement order. Keep the original results and the committee decision together in the event log.

### Sanctions and appeals

- **Pool P-cards (t.124).** World Cup, Grand Prix and local formats enable P-red then P-black in individual pools under the December 2026 Technical Rules (t.124.1, effective 1 January 2027; suspended at 4–4 under t.124.3.a). Uncheck **Allow P-cards in pools** under More before drawing for federations or events not applying pool P-cards. The saved draw governs both the organizer and the referee. Direct elimination and team relay scoring keep their own procedures. A P-black ends a pool bout without a disciplinary exclusion or o.74 annulment.
- **Offence groups (t.163–169).** In Cards, select a fencer and a bout. Entering the offence group suggests a colour. Confirm the referee’s actual decision. Group 1 escalates on repetition or a prior Group 2 or 3 red. A second Group 3 offence in the same bout suggests black. Unclassified colours and P-cards do not establish a group. A changed draw starts a new history.
- **Calls (t.118–119).** The two call entries refer only to failure to appear during competition. The first suggests yellow and the second red. A pre-start absence or third call requires an official elimination decision. Do not enter a disciplinary black card for it.
- **Follow-up (t.169.2, t.171–178).** Open Decision details to record the appeal outcome or correct the date of issue. For a black card, check the date against the local event calendar. The senior international presets show a ten-day reporting deadline. Record the date sent after filing separately. An overturned card remains in the audit register and no longer counts for further sanctions. If a penalty changes before the referee sends the score, review the updated confirmation. Review any recorded score or exclusion separately.
- **Configuration.** `poolPCards`, `cardGuide` and `reportDays` are independent properties. An empty guide disables suggestions. Each entry specifies the first colour and optionally a repeat colour and other groups whose red counts as a prior offence. Omit the deadline for events without a reporting rule.

### Entry checks

Before drawing, open **Format → Entry checks**. Leave any unused fields empty. Saving stores the resolved `entryChecks` with the rounds, so a local format can combine any of the checks. Applying another preset replaces the policy. An older event without these properties keeps its existing behaviour, even if it has an international name.

**Fill in from** offers editable suggestions before the draw. Check the dates and save to apply. This leaves the stages and unrelated checks alone. A later calendar change never rewrites a saved cutoff.

- **FIE** uses the competition start date and the 1 August boundary in Fency’s FIE calendar. Under o.29.2 a spring 2027 cadet event uses 31 December 2026. Cadet checks apply to individuals, junior checks to individuals and teams. These suggestions cover entry checks only. An international format with its own class and edition offers that format’s checks instead.
- **Local events** can use a 1 January cutoff for explicit under-age groups. This is an optional calendar convention. The British Fencing and USA Fencing suggestions fill only the licence issuer. Confirm the applicable domestic rules with the organiser.
- **Configuration** lives in [entry defaults](../../src/entry-defaults.ts). Each profile supplies checks, optional category, country and team filters, and optionally a season start and cutoff month and day. The log stores the actual checks and ISO date, so a later change to the catalogue cannot change a saved decision.

| Property                         | What Organizer checks                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minAge`                         | Age reached on the first competition day. The international presets use 13 as a review threshold under o.29.1. This does not establish age at licence issue.                                                                                                                                                                                                            |
| `under`, `cutoff`                | Age must be strictly below the limit on the specified date or, by default, on day one. For o.29.2 use 17 for cadets or 20 for juniors and set 31 December of the applicable season. For example, a 2026-12-31 cutoff and a limit of 17 flags a birth on 2009-12-31 but accepts 2010-01-01. A birth year alone works when every possible birthday gives the same result. |
| `guardianUnder`                  | Set the host jurisdiction’s age of majority for an o.29.4 review. Check the accompanying adult or delegated authority separately.                                                                                                                                                                                                                                       |
| `issuer`, `authorization`        | Match the three-letter issuer against the primary and linked membership numbers. Check current licence validity and the federation’s official entry list separately under o.61.6. A missing or ambiguous number needs review.                                                                                                                                           |
| `perNation`, `host`, `hostLimit` | Count all registered entries by represented nation in this event, including absentees. Each team counts once. Age and licence checks apply to each roster member. All entries in an over-limit group are flagged together.                                                                                                                                              |

The individual World Cup and Grand Prix presets use 12 entries per nation (o.62). Enter the three-letter host code and applicable limit separately, normally 20 or 30 for an individual World Cup outside Europe. Review any extra host places for pool completion against the actual draw. The team World Cup and World Championships presets use one team per nation (o.41.3, o.57). The general settings also support smaller championship quotas (o.57–60). Check split events and cross-event quotas separately.

**Fencers or Teams → Entry checks** lists the cases to review. Confirm only after checking official evidence. This records a review, never an automatic decision about admission, suspension, attendance, payment or eligibility for points. Reopen a review to correct it. The shared log keeps the reviewer, time and references to the inputs. A changed participant record, date, policy or affected over-limit group can require review again. Conflicting decisions must be resolved explicitly. Reviews work offline and are withheld from staff feeds. See the [entry checks](../../src/eligibility.ts) and [boundary tests](../../src/eligibility.test.ts).

### Official decisions and medical breaks

Under **Cards → Official decisions**, select a participant and the relevant bout. Team matches use individual roster members. Enter the referee who made the call. The [decision log](../../src/competition.ts) records an absence at call or a video decision without changing attendance, scores, appeal allowances or sanctions. An absence can be recorded as soon as there are entrants, before check-in or a draw. Mark a mistaken record **Entered in error** to retain its history.

- **Medical intervention (t.45.1–2).** Start the clock when the authorised provider intervenes. The active timer uses the recorded start and the device clock, including after reloading. The format property `medicalMinutes` defaults to five. Each break retains its own limit. Expiry prompts review. Record the provider’s decision to resume or stop. Record any withdrawal or permitted team substitution separately.
- **Repeat breaks.** A further medical break for that participant in the same event on the same local day requires confirmation of a different medical reason. Check other events, duplicate entries and desks that have yet to sync separately. The software does not determine whether a request is justified.
- **After sync.** For overlapping breaks, compare the participant, referee and times under **Cards → Official decisions**. Mark the incorrect record **Entered in error**. If two desks recorded different outcomes for one break, choose the correct record in the conflict prompt. A new break for that participant is blocked until these issues are resolved. If an end time precedes the start, check the device clock before trying again.
- **Records.** The shared competition log and its backups contain the participant reference, referee, time, bout reference and outcome. Do not enter clinical details. The organizer still records the interruption on the official score sheet, obtains medical authority and submits the required withdrawal paperwork. These entries do not replace official forms or signed decisions.

### Team draws and relays

- **First draw (o.98.2–3, o.100).** Enter official team rankings in Teams. In Format, World Championships keeps ranked order. World Cup fixes the first four ranked teams and draws the rest of the ranked field in pairs. Both draw unranked teams separately. The preset sets `teamDraw.fixed` and `teamDraw.band`. Drawing the tableau leaves the entered rankings intact.
- **Zonal fallback (o.42.4, o.102).** Start with the World Cup draw settings. In Teams, select the completed individual event and choose **Seed unranked teams only**. This saves a snapshot. Repeat after changing members or individual results. The [ranking calculation](../../src/team.ts) sums the best three places, counting a missing place as one after the last recorded place. Teams without a result come last. Equal totals go to lots as a local policy.
- **Relay length.** Set the target before drawing the stage. Organizer, the captain’s view and the referee sheet use four legs for 20 hits, six for 30, eight for 40 and nine for 45. The four-leg format uses two starters per side. The shorter formats are local options.
- **Substitutions (o.99.5–6, t.41).** Both international presets enable `tacticalReturn`. A starter must have fenced before a tactical replacement. A replaced starter can return once in the same slot for their last scheduled leg after the reserve has fenced. Medical replacements cannot return under this option. The referee still verifies notice and the reason for the change.

### Officials and timing

Under **Format → More**, set the following properties for each direct elimination stage before drawing it.

- **Principal referees (t.50.3–5).** With `quarterNeutral`, the [draw](../../src/referee-draw.ts) checks the current quarter in bracket order. The final four share a nationality check. Fency leaves unverifiable appointments open for review, including when a nationality is missing. This is a conservative local choice where the rule permits exceptions. Draw again as opponents become known. A manual appointment still needs a delegate’s review. Use distinct roster names for appointments without an ID.
- **Judges and video (t.48–49, o.105).** `judgesFrom` and `videoFrom` set independent table sizes. Zero turns judges off. Earlier files without a judge threshold keep the previous video setting for judges. The individual World Cup and Grand Prix presets request judges from the semi-finals and video from T64. Both international team presets request judges for the final. Set video earlier if the programme permits it. Team video coverage depends on the available pistes and placement matches, so check it separately.
- **Crew review.** Open **Plan pistes & referees → Needs review** to check missing or conflicting appointments on ready bouts across the main table, repêchage, medal and placement rounds. The review checks the principal even when the bout needs no other officials. Selecting a shortlist limits new appointments. The draw still checks retained officials against the full roster. A displayed name needs verification. A role without a name still needs filling. Moving a branch preserves existing assistants and call-room checks.
- **Placement and repêchage draws.** Run the draw again as opponents become known. The draw waits for both participants in these rounds and respects existing time bookings. Fency applies the configured call room, judge and video thresholds to the size of each repêchage round. For placement matches it uses the smallest table that covers the places at stake. Bronze counts as T4 and matches for fifth through eighth count as T8, even when only two teams remain in that branch. This is a scheduling convention. Verify coverage against the event programme.
- **Rest (o.80.3).** `minimumRest` sets a lower bound in minutes for the [timetable](../../src/schedule.ts) and [live dispatch](../../src/pods.ts). The individual World Cup and Grand Prix presets require ten minutes. A zero minimum leaves local dispatch settings in control. Rescheduling and live dispatch use recorded score times, which may differ from when the bout finished. The planner and its preview follow the previous bouts of known participants across repêchage and placement rounds. Before a reseeded draw resolves, the planner allows for the latest finish in the source rounds. The timetable uses the device’s local clock and rounds up to the next whole minute. An older score without a usable timestamp falls back to the scheduled finish when available. Review manual calls and timetable delays on site.

### Open issues in the data model

1. **Historical evidence.** Missing pre-lot rankings and points awards cannot be reconstructed from current entries. Check the source record before correcting a historical event.
2. **Official decisions.** Technical pp. 38–41 and 47–52. Attendance calls, non-card eliminations, off-piste conduct, filing reports, eligibility and suspension dates still require official action. A card register cannot establish these from colour or elapsed time.
3. **Team eligibility and substitutions.** A leg-level change cannot record two participants in the same leg or establish medical approval. The current lineup has one reserve. Veteran formats (o.114–119) still need age bands, combined small fields and support for additional reserves.
4. **Officials and timing.** Technical pp. 13–21, t.37–45, t.48–52 and t.60–62. Delegate shortlists, signed redraw decisions, complete video appeal histories and medical documentation still require external records. The individual scoring screen relies on the referee for period changes and priority time. Organisation pp. 15, 25, 27–29 and 32–33, o.33–35, o.71, o.80, o.87, o.93 and o.105 impose event-specific programme, rest, piste and video requirements. A conflict-free timetable alone cannot establish those conditions.
5. **Entry authority.** Organisation pp. 4–22, o.2–4, o.15, o.25–29, o.41–42 and o.56–62. A membership match identifies an entry. Federation authorization, licence validity, team and referee quotas, publication deadlines and the applicable time zone need separate evidence. Individual and team world rankings under o.108–109 and the nations award under o.110 aggregate results across events.

### Publication and approval

- **Material pp. 49–53 and 77.** Check display data under m.60.2, including period or relay, time and sanctions. A spectator feed can lack this information. Annex A explicitly covers competition management software. Keep a separate record of the SEMI review, certificate scope and changes to the approved version before claiming homologation.
- **Publicity pp. 1–7.** Under p.1–12 and p.14–21 officials review advertising permissions and any publicity sanctions separately from ordinary results. The linked English edition refers to p.13 in p.18 but skips p.13 in the body. Seek clarification before encoding an outcome from that reference.
- **Replay limits.** Run `pnpm --filter @fency/rules fie-report` for the selected suites. Some checks allow equivalent tie orderings or verify selected placings. The report cannot establish exact equality of every classification.

### Source fingerprints

Compare these SHA-256 values with the header of a private transcription before using its page references.

| English PDF  | Pages | SHA-256                                                            |
| ------------ | ----: | ------------------------------------------------------------------ |
| organisation |    48 | `5cac44b8d1a7fd2c8ae1fb65da5b52c0f33e63f9718fd9696460865227a93bb1` |
| technical    |    61 | `852d636402dccb7bbd107c346261430a1b1977ab0fe9c2a2ae663af52b5bd880` |
| material     |    86 | `1489d28ed6f3c91e27ecdf75bb29b4ed65c688a012f544d37d946a9da81afc26` |
| intro        |     4 | `aa73c641a31101f7b3159b84717583db9b40537e49db04a675704b5786669916` |
| publicity    |     7 | `204fbcdee5157c289153d4ce5d5717b5333818194e0f0bf9f2fd2e2fc99cd284` |
| measuring    |     1 | `fd6066671bf11adc6e059787b0e84018f6a5605249687c8a3d837709fc4d10eb` |
