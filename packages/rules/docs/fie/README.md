# FIE competition rules

Start at the [FIE’s official rules index](https://fie.org/fie/documents/rules). It lists the current books by language and date. For a change to competition logic, cite the book, edition and article in the test. Check the effective date of any later decision before applying it to an older competition.

## English editions

Checked on 16 December 2026. The dates below are the dates on the index. These PDF links identify specific editions and can go stale when the FIE updates the index.

| Book                                                                                                          | Listed         | Use it for                                                               |
| ------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------ |
| [Introduction](https://static.fie.org/uploads/28/141005-RIntroduction%20ang.pdf)                              | 7 July 2022    | Background to the rules                                                  |
| [Organisation rules](https://static.fie.org/uploads/40/204282-Organisation%20rules%20August%202026%20ang.pdf) | 3 August 2026  | Competition formats, seeding, pools, tableaux and classifications (`o.`) |
| [Technical rules](https://static.fie.org/uploads/40/204126-Technical%20rules%20August%202026%20ang.pdf)       | 3 August 2026  | Conduct of bouts, scoring and penalties (`t.`)                           |
| [Material rules](https://static.fie.org/uploads/40/204156-book%20material%20August%202026%20ang.pdf)          | 3 August 2026  | Equipment regulations (`m.`)                                             |
| [Publicity code](https://static.fie.org/uploads/34/172609-Publicity%20Code%20ang.pdf)                         | 2 October 2024 | Advertising and sponsorship                                              |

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
