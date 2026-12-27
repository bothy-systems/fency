<script lang="ts">
	import {
		entryReviews,
		reviewWrite,
		type EntryChecks,
		type EntryReview
	} from '@fency/rules/eligibility';
	import type { State } from '@fency/rules/kept';
	import { tick, untrack } from 'svelte';
	import { searchText } from './roster.ts';
	import { useOrganizer } from '../organizer.ts';
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	let {
		inspect,
		log,
		event,
		start,
		team,
		policy,
		teamOlder = 0,
		write
	}: {
		inspect: (entry: string, id: string) => unknown;
		log: State;
		event: string;
		start: string;
		team: boolean;
		policy: EntryChecks;
		/** The age one of a veteran team must reach. */
		teamOlder?: number;
		write: (sets: [string, unknown][]) => Promise<void>;
	} = $props();
	const rows = $derived(entryReviews(log, event, start, team));
	const pending = $derived(rows.filter((row) => !row.review));
	const done = $derived(rows.filter((row) => row.review));
	const organizer = useOrganizer();
	let by = $state(untrack(() => organizer.account()?.name?.trim().slice(0, 100) ?? ''));
	let query = $state('');
	const details = (row: EntryReview) =>
		[row.club, row.nation, row.licence && t('licence_field') + ' ' + row.licence]
			.filter(Boolean)
			.join(' · ');
	const identity = (row: EntryReview) => [row.name, details(row)].filter(Boolean).join(' · ');
	const duplicates = $derived.by(() => {
		const seen = new Set<string>(),
			repeated = new Set<string>();
		for (const row of rows) {
			const text = identity(row);
			if (seen.has(text)) repeated.add(text);
			seen.add(text);
		}
		return repeated;
	});
	const detail = (row: EntryReview) =>
		[
			details(row),
			duplicates.has(identity(row)) && '#' + (row.id === 'self' ? row.entry : row.id).slice(-8)
		]
			.filter(Boolean)
			.join(' · ');
	const words = $derived(searchText(query).split(/\s+/).filter(Boolean));
	const matches = (row: EntryReview) =>
		words.every((word) => searchText(row.name + ' ' + detail(row)).includes(word));
	const visible = $derived(pending.filter(matches));
	const reviewed = $derived(done.filter(matches));
	const groups = $derived.by(() => {
		const grouped = new Map<string, EntryReview[]>();
		for (const row of visible) {
			const reason = labels(row);
			const group = grouped.get(reason) ?? [];
			group.push(row);
			grouped.set(reason, group);
		}
		return [...grouped];
	});
	let open = $state(false);
	let saving = $state(false);
	const date = (iso: string) =>
		new Date(iso + 'T00:00:00Z').toLocaleDateString(locale, { timeZone: 'UTC' });
	/** When an age limit is measured: o.114 counts the whole year of the competition. */
	const measured = (cutoff?: string) =>
		date(policy.ageInYear ? start.slice(0, 4) + '-12-31' : cutoff || start);
	function labels(row: EntryReview) {
		if (row.conflict) return t('incident_review');
		return row.issues
			.map((issue) => {
				switch (issue) {
					case 'minAge':
						return t('checks_below') + ' ' + policy.minAge + ' · ' + measured();
					case 'under':
						return t('checks_older', {
							age: policy.under ?? 0,
							date: measured(policy.cutoff)
						});
					case 'dob':
						return [
							t('checks_birth'),
							policy.minAge && t('entry_min') + ' ' + policy.minAge,
							policy.under &&
								t('under_age', { age: policy.under }) + ' (' + measured(policy.cutoff) + ')',
							policy.guardianUnder && t('entry_guardian') + ' ' + policy.guardianUnder
						]
							.filter(Boolean)
							.join(' · ');
					case 'guardianUnder':
						return t('entry_guardian') + ' ' + policy.guardianUnder;
					case 'issuer':
						return t('entry_check_number') + ' (' + policy.issuer + ')';
					case 'licence':
						return t('entry_valid') + ' (' + policy.issuer + ')';
					case 'authorization':
						return t('entry_authority');
					case 'nation':
						return t('ref_review') + ' · ' + t('nation_114113');
					case 'perNation':
						return t('entry_limit') + ' · ' + row.nation + ' · ' + row.total + ' / ' + row.quota;
					case 'teamOlder':
						return t('team_older_needed', { age: teamOlder });
					case 'roster':
						return t('team_add_member_button');
				}
			})
			.join(' · ');
	}
	let panel = $state<HTMLDetailsElement>();
	async function decide(row: EntryReview, trigger: HTMLButtonElement) {
		if (saving || !panel) return;
		const change = reviewWrite(event, row, row.review ? null : by, Date.now());
		if (!change) return;
		const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-pending]'));
		const at = buttons.indexOf(trigger);
		const next = buttons[at + 1] ?? buttons[at - 1];
		saving = true;
		try {
			await write([change]);
		} finally {
			saving = false;
			await tick();
			if (
				panel?.isConnected &&
				(document.activeElement === document.body || document.activeElement === trigger)
			) {
				const target = row.review
					? Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-pending]')).find(
							(b) => b.dataset.pending === row.key
						)
					: next;
				(target?.isConnected ? target : panel.querySelector('summary'))?.focus();
			}
		}
	}
</script>

{#snippet participant(row: EntryReview)}
	<a
		href={team ? '#roster-' + row.entry : '#family'}
		onclick={(e) => {
			e.preventDefault();
			inspect(row.entry, row.id);
		}}><strong class="work-name">{row.name}</strong></a
	>
	{#if detail(row)}<small class="work-meta">{detail(row)}</small>{/if}
{/snippet}
{#if rows.length}
	<details bind:this={panel} class="review no-print" bind:open>
		<summary
			>{t('entry_checks')} · {pending.length
				? t('ref_review') + ' (' + pending.length + ')'
				: t('entry_reviewed')}</summary
		>
		{#if open}<p class="hint">{t('entry_checks_help')}</p>
			<div class="fields">
				{#if pending.length}<label
						>{t('entry_reviewer')}
						<input autocomplete="off" maxlength="100" bind:value={by} /></label
					>{/if}
				{#if rows.length > 8 || query}<label
						>{t('ux_search')} <input type="search" bind:value={query} /></label
					>{/if}
			</div>
			{#if !visible.length && !reviewed.length}<p class="hint">{t('find_fencer_none')}</p>{/if}
			{#if pending.length}
				{#each groups as [reason, group] (reason)}
					<div role="group" aria-label={reason}>
						<p class="reason">{reason}</p>
						{#each group as row (row.key)}
							<div class="line">
								<div>{@render participant(row)}</div>
								{#if row.conflict}<a href="#settle">{t('ref_review')}</a>
								{:else if !row.issues.includes('roster')}
									<button
										type="button"
										class="link-button"
										disabled={!by.trim() || saving}
										data-pending={row.key}
										aria-label={[t('entry_confirm'), row.name, detail(row)]
											.filter(Boolean)
											.join(' · ')}
										onclick={(e) => decide(row, e.currentTarget)}>{t('entry_confirm')}</button
									>
								{/if}
							</div>
						{/each}
					</div>
				{/each}
			{/if}
			{#if reviewed.length}
				<details>
					<summary>{t('entry_reviewed')} ({reviewed.length})</summary>
					{#each reviewed as row (row.key)}
						{#if row.review}
							<div class="line">
								<div>
									{@render participant(row)}<small>{labels(row)}</small><small
										>{row.review.by} · {new Date(row.review.at).toLocaleString(locale)}</small
									>
								</div>
								<button
									type="button"
									class="link-button"
									disabled={saving}
									aria-label={[t('entry_reopen'), row.name, detail(row)]
										.filter(Boolean)
										.join(' · ')}
									onclick={(e) => decide(row, e.currentTarget)}>{t('entry_reopen')}</button
								>
							</div>
						{/if}
					{/each}
				</details>
			{/if}
		{/if}
	</details>
{/if}

<style>
	.line a {
		color: inherit;
	}
	.line button {
		scroll-margin-top: calc(var(--pane-top, 0px) + var(--event-bar-height, 0px) + 6rem);
	}
	.reason {
		position: sticky;
		top: calc(var(--pane-top, 0px) + var(--event-bar-height, 0px));
		background: var(--paper);
		z-index: 1;
		padding-block: 0.5rem;
		font-weight: 600;
		font-size: var(--text-sm);
		margin: 0.5rem 0 0;
		color: var(--ink-soft);
		max-width: none;
	}
	.review {
		margin-block: 1rem;
	}
	.fields {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		margin-block: 0.75rem;
	}
	label {
		display: flex;
		gap: 0.6rem;
		align-items: center;
		flex-wrap: wrap;
		font-weight: 600;
		font-size: var(--text-sm);
	}
	label input {
		width: min(15rem, 100%);
		min-width: 0;
		font-weight: 400;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
		padding-block: 0.45rem;
	}
	.line {
		border-top: 1px solid var(--rule);
		justify-content: space-between;
	}
	.line div {
		flex: 1 1 10rem;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		color: var(--ink-soft);
	}
</style>
