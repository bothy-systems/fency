<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { ActionMenu, ListViewport } from '@fency/design/ui';
	import { tick, untrack } from 'svelte';
	import { rosterMembers } from './roster-members.svelte.ts';
	import { PLACES, put, type Fencer, type SeedingConfig } from '@fency/rules/competition';
	import type { Gender, Weapon } from '@fency/rules/events';
	import type { RankingSource } from '@fency/rules/rankings';
	import { bfStatus, isBfCompetition } from './bf.ts';
	import { fencerAffiliation, orderRoster, rankOf, rosterMatches } from './roster.ts';
	import AttendanceFilter from './AttendanceFilter.svelte';
	import EntryForm from './EntryForm.svelte';
	import EntryName from './EntryName.svelte';
	import Paste from './Paste.svelte';
	import PaymentBadge, { type PaymentBadgeStatus } from './PaymentBadge.svelte';
	import Rankings from './Rankings.svelte';
	import { useOrganizer } from '../organizer.ts';
	let {
		eventDate,
		event,
		kind,
		bf,
		payments,
		country,
		rankings,
		seeding,
		entered,
		present,
		seeds,
		ready,
		drawnIn,
		drawn,
		sparring = false,
		printing = false,
		paper,
		set,
		id
	}: {
		eventDate: string;
		event: string;
		kind: { weapon: Weapon; gender: Gender; category: string };
		bf: boolean;
		payments?: Record<string, PaymentBadgeStatus>;
		country: string;
		rankings: RankingSource[];
		seeding?: SeedingConfig;
		entered: Fencer[];
		present: Fencer[];
		seeds: Map<string, number>;
		ready: boolean;
		drawnIn: Set<string>;
		drawn: boolean;
		sparring?: boolean;
		printing?: boolean;
		paper?: (part: string) => unknown;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();
	import RosterPrivacy from './RosterPrivacy.svelte';
	import { confirmReportedRatingWrites, entryDraft } from './entry-draft.ts';
	const organizer = useOrganizer();
	const saved = untrack(() => entryDraft(organizer, event));
	const resumed = saved.read();
	let form = $state<ReturnType<typeof EntryForm>>();
	let adding = $state(!!resumed && !resumed.id);
	let lookup = $state('');
	export function canAdd() {
		return ready && !composing;
	}
	export async function startAdd() {
		lookup = !entered.some(rosterMatches(finding)) ? finding.trim() : '';
		adding = true;
		finding = '';
		filter = 'all';
		await tick();
		directory?.focus();
	}
	async function closeForm() {
		const edited = editing;
		adding = false;
		lookup = '';
		editing = null;
		await tick();
		// A corrected name or licence may no longer match the original search.
		const updated = entered.find((f) => f.id === edited);
		if (updated && !rosterMatches(finding)(updated)) finding = '';
		search?.focus();
	}
	let finding = $state('');
	let filter = $state<'all' | 'here' | 'missing'>('all');
	let directory = $state<HTMLInputElement>();
	let search = $state<HTMLInputElement>();
	// Removing or undoing the last entry hides the search controls.
	$effect(() => {
		if (!entered.length) {
			finding = '';
			filter = 'all';
		}
	});
	const filtered = $derived(!!finding.trim() || filter !== 'all');
	function review() {
		if (composing) return;
		finding = '';
		filter = 'missing';
		search?.focus();
	}
	function checkMatch(e: KeyboardEvent) {
		if (e.key !== 'Enter' || e.isComposing || !finding.trim() || listed.length !== 1 || editing)
			return;
		e.preventDefault();
		const only = checkable[0];
		if (!only || only.present) return;
		void set([put('present', event, only.id, true)]);
		finding = '';
	}
	$effect(() => {
		window.addEventListener('fency-review-absence', review);
		return () => window.removeEventListener('fency-review-absence', review);
	});

	let sort = $state<'name' | 'seeding'>('name');
	const anySeeded = $derived(seeds.size > 0);
	const ordered = $derived(orderRoster(entered, sort, seeds, seeding));
	const listed = $derived.by(() => {
		const matches = rosterMatches(finding);
		return ordered.filter(
			(fencer) =>
				fencer.id === editing ||
				((filter === 'all' || (filter === 'here') === (fencer.present || drawnIn.has(fencer.id))) &&
					matches(fencer))
		);
	});
	// The sign-in sheet includes everyone, without changing the desk's active search or check-in scope.
	const rows = $derived(printing ? ordered : listed);
	// What the event looks up in fency.events' public records, for an event of its kind.

	const ask = (path: string) =>
		organizer.api.lookup.query(
			path.startsWith('/fencers?') ? path + '&asOf=' + encodeURIComponent(eventDate) : path,
			kind
		);
	// A box for each of the event's rankings, and for any a fencer has a place in already.
	const shown = $derived(
		Math.max(
			1,
			rankings.length,
			...entered.map((fencer) => PLACES.findLastIndex((place) => fencer[place]) + 1)
		)
	);
	let editing = $state<string | null>(resumed?.id ?? null);
	$effect(() => {
		if (ready && editing && !changing) {
			saved.clear();
			editing = null;
		}
	});
	const changing = $derived(entered.find((fencer) => fencer.id === editing));
	const composing = $derived(adding || !!changing || !entered.length);
	export function canReviewAbsence() {
		return !composing && filter !== 'missing';
	}
	const fixed = $derived(!!changing && drawn);
	export async function change(fencer: string) {
		if (fencer !== editing) {
			if (form && !(await form.discard())) return;
			adding = false;
			editing = fencer;
		}
		await tick();
		document.getElementById('family')?.focus();
	}
	const checkable = $derived(listed.filter((fencer) => !drawnIn.has(fencer.id)));
	const anyRanked = $derived(entered.some((fencer) => PLACES.some((place) => fencer[place])));
	const hereCount = $derived(checkable.filter((f) => f.present).length);
	const absent = $derived(checkable.length - hereCount);
	const everyone = (here: boolean) =>
		set(
			checkable
				.filter((fencer) => fencer.present !== here)
				.map((fencer) => put('present', event, fencer.id, here))
		);
	// Automatically check GBR licences against British Fencing for UK competitions only, max 4 at a time.
	const checkBf = $derived(bf && isBfCompetition(country));
	const bfRecords = rosterMembers(() => (checkBf && ready ? entered : []), ask);
	import ConfirmReportedRatings from './ConfirmReportedRatings.svelte';
	import EntryRowRating from './EntryRowRating.svelte';
	const pendingRatings = $derived(
		drawn || !ready ? [] : confirmReportedRatingWrites(event, entered, eventDate, drawnIn)
	);
	const pendingRatingById = $derived(new Map(pendingRatings.map((item) => [item.fencer.id, item])));
</script>

<div class="check-summary">
	<h2 id="entries">
		<span class="sr-only">{t('fencers_7be305')}</span>
		<small
			>{t('value1_here_of_915109', {
				value1: present.length,
				value2: entered.length
			})}</small
		>
	</h2>
	{#if !composing && (pendingRatings.length || absent)}
		<div class="check-actions no-print">
			<ConfirmReportedRatings pending={pendingRatings} disabled={drawn || !ready} {set} />
			{#if absent}
				<button type="button" class="link-button" onclick={() => everyone(true)}
					>{t('ux_check', { value1: absent })}</button
				>
			{/if}
		</div>
	{/if}
</div>
<svelte:element
	this={drawn ? 'details' : 'div'}
	class="entries-list"
	open={drawn ? !!resumed : undefined}
>
	{#if drawn}<summary>{t('the_list_of_a8a260')}</summary>{/if}
	{#if composing && ready && (!editing || changing)}
		{#key editing}
			<EntryForm
				{eventDate}
				bind:this={form}
				{saved}
				{event}
				gender={kind.gender}
				{bf}
				{country}
				{shown}
				{entered}
				{changing}
				{fixed}
				{ready}
				{drawnIn}
				{set}
				{id}
				{ask}
				{lookup}
				bind:directory
				onstart={() => (adding = true)}
				oncancel={closeForm}
			/>
		{/key}
	{/if}
	<ListViewport offset="calc(var(--pane-top, 0px) + var(--event-bar-height, 0px))">
		{#snippet controls()}
			{#if !composing}
				<div class="list-controls work-tools no-print">
					<label class="finding">
						{t('find_822b2a')}
						<input
							data-check
							type="search"
							bind:this={search}
							onkeydown={checkMatch}
							bind:value={finding}
							placeholder={t('a_name_or_e3ac64')}
						/>
					</label>
					<AttendanceFilter entered={entered.length} present={present.length} bind:filter />
					{#if anySeeded}
						<label class="sorting">
							{t('sort_by')}
							<select bind:value={sort}>
								<option value="name">{t('name_dcd1d5')}</option>
								<option value="seeding">{t('sort_by_seeding')}</option>
							</select>
						</label>
					{/if}
					<button type="button" class="button quiet" data-add disabled={!ready} onclick={startAdd}
						>{t('import_add_one')}</button
					>
					{#if paper || hereCount}
						<ActionMenu label={t('more_d47d7c')} align="end">
							{#if paper}
								<button type="button" class="link-button" onclick={() => paper('entries')}>
									{t('desk_print')}
								</button>
							{/if}
							{#if hereCount}<button type="button" onclick={() => everyone(false)}
									>{t('ux_uncheck', { value1: hereCount })}</button
								>{/if}
						</ActionMenu>
					{/if}
				</div>
			{/if}
		{/snippet}
		{#if filtered && !rows.length}<p role="status">
				{t('find_fencer_none')}
				<button
					class="link-button"
					onclick={() => {
						finding = '';
						filter = 'all';
						search?.focus();
					}}>{t('import_clear')}</button
				>
			</p>{/if}
		{#if entered.length}
			<div data-part="entries" class="scroll" hidden={!rows.length}>
				<table class="entries">
					<thead>
						<tr>
							<th scope="col">{t('here_aa3b17')}</th>
							{#if anySeeded}<th scope="col" class="rank">{t('seed_column')}</th>{/if}
							<th scope="col">{t('fencer_464e1e')}</th>
							{#if anyRanked}<th scope="col" class="rank">{t('ranking_2ef9d5')}</th>{/if}
							<th scope="col" class="sig-col print-only">{t('print_signature_column')}</th>
						</tr>
					</thead>
					<tbody>
						{#each rows as fencer (fencer.id)}
							{@const flag = checkBf ? bfStatus(fencer, bfRecords[fencer.licence], t) : null}
							<tr class:here={fencer.present || drawnIn.has(fencer.id)}>
								<td>
									<label class="attendance">
										<input
											type="checkbox"
											checked={fencer.present || drawnIn.has(fencer.id)}
											disabled={drawnIn.has(fencer.id)}
											aria-label={t('value1_is_here_5c4f35', { value1: fencer.name })}
											onchange={(change) =>
												set([put('present', event, fencer.id, change.currentTarget.checked)])}
										/>
									</label>
								</td>
								{#if anySeeded}<td class="rank">{seeds.get(fencer.id) ?? '\u2014'}</td>{/if}
								<td class="who">
									<!-- The name changes them: the button says whose, as the row does. -->
									<div class="who-head">
										<EntryName
											given={fencer.given}
											family={fencer.family}
											givenFirst={sort === 'seeding'}
											label={t('change_value1_a6091e', { value1: fencer.name })}
											onclick={() => change(fencer.id)}
										/>
										<EntryRowRating
											{fencer}
											pending={editing === fencer.id ? undefined : pendingRatingById.get(fencer.id)}
											{set}
										/>
										{#if flag}
											<span class="bf-flag {flag.tone}" title={flag.detail}>{flag.label}</span>
										{/if}
										<PaymentBadge status={payments?.[fencer.id]} />
									</div>
									<small>{fencerAffiliation(fencer)}</small>
									{#if flag && (flag.tone === 'bad' || flag.tone === 'warn')}
										<small class="bf-note {flag.tone}">{flag.detail}</small>
									{/if}
									{#if fencer.hidden}<small>{t('name_not_published_c841d3')}</small>{/if}
									{#if drawnIn.size !== entered.length && drawnIn.has(fencer.id)}<small
											>{t('in_the_draw_523a4c')}</small
										>{/if}
								</td>
								{#if anyRanked}<td class="rank">{rankOf(fencer)}</td>{/if}
								<td class="sig-col print-only"></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</ListViewport>
	{#if entered.length}
		<!-- Publishing is an account's: before signing in, nothing is published to keep them off. -->
		{#if organizer.account() && !filtered}
			<RosterPrivacy {event} {entered} {set} />
		{/if}
		{#if drawnIn.size}
			<p class="hint">{t('those_in_the_f0c6a9')}</p>
		{/if}
	{/if}

	<fieldset class:concealed={filtered} disabled={!ready} aria-label={t('import_heading')}>
		<Paste {eventDate} {event} {kind} {entered} {present} {drawn} {set} {id} />
	</fieldset>

	{#if !sparring}
		<fieldset class:concealed={filtered} disabled={!ready} aria-label={t('rankings_title')}>
			<Rankings {event} {rankings} {seeding} {entered} {drawn} {ready} {set} {ask} />
		</fieldset>
	{/if}
</svelte:element>

<style>
	h2,
	.who-head {
		display: flex;
		flex-wrap: wrap;
	}
	h2 {
		margin: 0;
		font-size: var(--text-sm);
		align-items: baseline;
		gap: var(--space-2);
	}
	.entries {
		table-layout: fixed;
	}
	.entries td {
		vertical-align: middle;
	}
	.entries th:first-child {
		text-align: center;
		width: 5.5rem;
	}
	.rank {
		text-align: end;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.entries th.rank {
		width: 5.75rem;
	}
	.who {
		overflow-wrap: anywhere;
	}
	.who-head {
		align-items: center;
		gap: 0.45rem;
	}
	.bf-flag {
		display: inline-flex;
		align-items: center;
		padding: 0.1rem 0.45rem;
		border: 0;
		border-radius: var(--radius-xs);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.04em;
		line-height: 1.25;
		white-space: nowrap;
	}
	.bf-flag.ok {
		color: var(--good);
		background: var(--mint-soft);
	}
	.bf-flag.warn,
	.entries small.bf-note.warn {
		color: var(--sun-ink);
	}
	.bf-flag.warn {
		background: var(--sun-soft);
	}
	.bf-flag.bad,
	.entries small.bf-note.bad {
		color: var(--bad);
		font-weight: 600;
	}
	.bf-flag.bad {
		background: var(--bad-soft);
	}
	.bf-flag.muted {
		color: var(--ink-soft);
		background: var(--surface);
	}
	.check-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
	}
	.entries small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.attendance {
		display: grid;
		place-items: center;
		min-height: var(--target);
		cursor: pointer;
	}
	.attendance input {
		width: 1.125rem;
		height: 1.125rem;
		margin: 0;
	}
	.entries td:first-child {
		padding: 0;
	}
	.here {
		background: var(--mint-soft);
	}
	.entries-list .scroll,
	.entries {
		margin-block: 0;
	}
	.list-controls {
		margin: 0;
		gap: var(--space-1);
		padding-block: var(--space-1);
	}
	.finding,
	.sorting {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 700;
	}
	.finding {
		flex: 1 1 12.5rem;
		min-width: 0;
	}
	.finding input {
		font-weight: 400;
		min-width: 0;
	}
	.sorting select {
		width: auto;
	}
	fieldset.concealed {
		display: none;
	}

	.entries-list > summary {
		margin-bottom: var(--space-2);
	}

	fieldset {
		min-width: 0;
		display: grid;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
		padding: 0;
		border: 0;
	}
	.check-summary {
		display: flex;
		align-items: center;
		min-height: var(--target);
		justify-content: space-between;
		gap: var(--space-1);
		flex-wrap: wrap;
		font-size: var(--text-sm);
	}

	.entries-list {
		container: roster / inline-size;
	}
	@container roster (max-width: 40rem) {
		.list-controls {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.finding {
			grid-column: 1/-1;
		}
		.sorting select {
			width: 100%;
			min-width: 0;
		}
		.sorting {
			gap: var(--space-1);
			white-space: nowrap;
		}
		.entries {
			table-layout: auto;
		}
		.entries th.rank {
			width: auto;
		}
	}
	@container roster (26rem < width <= 40rem) {
		.list-controls:has(.sorting) {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		.list-controls:has(.sorting) .finding {
			grid-column: span 2;
		}
	}
	@media print {
		.scroll {
			overflow: visible;
			background: none;
		}
		.entries {
			font-size: 9.5pt;
		}
		.entries button {
			min-height: 0;
			padding: 0;
		}
		.sig-col {
			display: table-cell;
			width: 9rem;
		}
		.here {
			background: none;
		}
		.attendance input[type='checkbox'] {
			width: 0.9rem;
			height: 0.9rem;
		}
	}
</style>
