# Fency design

Fency-owned native Svelte controls, with no router, translation, server or JavaScript requirement.
Import components from `@fency/design/ui` and load `@fency/design/controls.css` once after the
host theme (Events' and Desktop's root layouts already do).

The host supplies `--ink`, `--ink-soft`, `--paper`, `--card`, `--surface`, `--rule`, `--silver`,
`--control-border`, `--hover`, `--accent`, `--accent-soft`, `--accent-border`, `--sun-soft`,
`--sun-ink`, `--sun-border`, `--mint-soft`, `--good`, `--good-soft`, `--good-border`, `--warn`,
`--warn-ink`, `--warn-soft`, `--warn-border`, `--bad`, `--bad-soft`, `--bad-border`,
`--bad-ring`, `--scrim`, `--font-display`, `--font-body`, `--font-mono`, `--radius`,
`--radius-sm`, `--radius-xs`, `--target`, `--text-xs`, `--text-sm`, `--text`, `--text-lg`, `--text-xl`, `--leading`, and
`--space-0` through `--space-6`. Brand colours, type and density stay in the host.

## Organizer typography

The `.organizer` shell applies the host type scale to screen headings, standalone field labels,
introductory text and table headers. Keep the heading level that describes the document structure.
For repeated content, choose a role in `controls.css` instead of setting a local font size.

- Use `work-title` for events and pools, and `work-name` for participants and teams.
- Use `work-action` for a recommended step and `work-meta` for supporting details such as clubs.
- Use `work-label` on label text when the control sits inside the label. This lets the input retain its own size.
- Use `work-kicker` for short group headings and `work-caption` for compact navigation details.

## Components (`@fency/design/ui`)

- `PriorityChoice` presents two equal choices for a level score. Move focus to the group so the scorer must explicitly select the winner.
- `ActionMenu` groups occasional actions under one native disclosure. Supply a translated label and plain buttons or links. Use `compact` with a row-specific label for repeated actions in a list. Tab moves through actions. Escape returns to the trigger. Use inline disclosures for forms.
- `Autocomplete`, `NationSelect`, `JurisdictionSelect`: native form selectors and grouped
  suggestions with keyboard navigation and zero router or translation dependencies.
- `Badge`: semantic status tag or pill (`neutral`, `accent`, `good`, `warn`, `bad`), always
  labelled in words and paired with matching `.badge` classes in `controls.css`.
- `ConfirmChange` uses the shared modal for a final review of a sensitive change. Dismissing it cancels the request.
- `Disclosure` keeps the summary and optional detail visible and mounts the contents while expanded. Keep draft form fields outside it.
- `ListViewport` keeps controls attached to a long list below a measured navigation offset. Short lists and narrow windows scroll normally.
- `ChoiceMatrix` aligns checkboxes with row and column selectors. Unavailable combinations stay visible and are excluded from bulk selection. Optional previews share the header and each row, then stack below the matrix at narrow widths.
- `ChoiceTable` pairs native radio rows with aligned numeric columns and an optional recommendation badge.
- `CopyButton`: copy-to-clipboard action with timed confirmation, timer cleanup on unmount and
  a polite live status announcement.
- `EmptyState`: quiet `.panel` empty state with optional heading, message and action slot.
- `FileDropzone`: drag-and-drop file picker synced to a native `<input type="file">` with
  selected-file state and clear action.
- `Flag`: crisp 4:3 sharp-cornered SVG country/sub-nation flags (`flag-icons`, via `flagUrl`).
- `Icon` & `WeaponIcon`: typed UI icons (`@lucide/svelte`) paired with custom Foil, Épée and Sabre
  24x24 `2px`-stroke SVG glyphs along Fency's 45-degree blade axis.
- `InputAction`: groups a native field with its action; labels stay outside, linked by `for`/`id`.
- `LinkNav`: choices, segmented view switchers, or tabs with labelled navigation, current state,
  optional `icon`/`flag`, and phone columns. Its optional `resolveHref` keeps localization in the app.
- `Medal`: podium place badge (`1st`, `2nd`, `3rd`) using metallic tints beside the place text.
- `Modal`: accessible overlay dialog with Escape and backdrop dismissal, focus restoration,
  scroll lock and print-friendly static flow.
- `Notice`: inline status, warning, error or info callout banner with optional trailing actions.
- `Pagination`: previous/next links with translated labels; preserves native navigation and
  renders nothing without a destination.
- `QrCode`: offline crisp-edge SVG QR code with no network calls or `@html`.
- `BirthDate` supports native full-date entry and a year-only mode. Pass the local date as `max` and separate the visible input `id` from the submitted `name` to preserve imported date strings.
- `ScoreInput` renders a native numeric field inside a fencer’s label. Use `compact` in dense pool lists. Keep score validation in the form.
- `ScoreToolbar` groups view controls and filters above a scoring list. It wraps by default. Use `scroll` for a single row of pool shortcuts.
- `StatusRow` aligns a label, current state and optional action across a list. Details wrap below the label on narrow screens.
- `SegmentedTabs`: accessible client-side tab switcher (`tabs` or `segmented` variants) with
  roving `tabindex`, Arrow/Home/End navigation and optional per-tab counts.
- `ShareBar`, `ChartTooltip`: inline proportion bars and accessible chart tooltips.
- `EloBrand`, `EloTrend`: compact fency ELO wordmark and season trend preview (paired with
  `@fency/design/elo.css`).

## Shared CSS primitives (`fency.css` & `controls.css`)

Use `.page-body` for browsing page spacing, `.panel` / `.panel-head` / `.panel-sections` for
quiet card frames, `.empty-state` for calm empty panels, `.eyebrow` for supporting overlines,
`.crumb` for back links, `.tiles` for stat grids, `.find` for inline search forms, `.field-grid`
for compact form grids, `.check` / `.check.inline` for checkbox rows, `details.quiet` for subdued
disclosures, `.tools` / `.round-tools` for action rows, `.pools-grid` for responsive pool grids,
`.progress` for native progress readouts, `.plot-figure` for scatter/line plots, `.watch` for
bout replay links, `.scroll` for horizontal edge-shaded scrolling, `.button.compact` for tight
inline actions, `.link-button.danger` for destructive links, `.error`/`.note`/`.warning`/`.callout`
for banners, `.badge` for status tags, `.foil`/`.epee`/`.sabre` + `.weapon-dot` for `--tone`
weapon accents, `.no-print` for screen-only chrome, `.wordmark` for branding, `.medal` for podium
pills and `.penalty` for cards.

`@fency/design/email` renders result cards and following links with escaped text, inline styles
and presentation tables for mail clients, and exports `PALETTE` for email and SVG card renderers
that cannot read CSS custom properties. The mailer supplies the surrounding frame and logo.

## Organiser workspaces

Use `work-section` on ordinary sections of the same page. Consecutive sections share one divider. Use `work-rule` when an intervening wrapper breaks that sequence. Reserve `panel` for independently selectable objects and previews. Use `work-fold` on a native details element to retain form state, and `work-tools no-print` for a wrapping row of actions. A `tab-heading` is visually hidden on screen only when the active tab already supplies the title. Distinct stage names and status text stay visible.
