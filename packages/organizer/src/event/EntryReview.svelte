<script lang="ts">
	import {
		entryReviews,
		reviewWrite,
		type EntryChecks,
		type EntryReview
	} from '@fency/rules/eligibility';
	import type { State } from '@fency/rules/kept';
	import { untrack } from 'svelte';
	import { searchText } from './roster.ts';
	import { useOrganizer } from '../organizer.ts';
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	let {
		log,
		event,
		start,
		team,
		policy,
		write
	}: {
		log: State;
		event: string;
		start: string;
		team: boolean;
		policy: EntryChecks;
		write: (sets: [string, unknown][]) => Promise<void>;
	} = $props();
	const rows = $derived(entryReviews(log, event, start, team));
	const pending = $derived(rows.filter((row) => !row.review));
	const done = $derived(rows.filter((row) => row.review));
	const organizer = useOrganizer();
	let by = $state(untrack(() => organizer.account()?.name?.trim().slice(0, 100) ?? ''));
	let query = $state('');
	const words = $derived(searchText(query).split(/\s+/).filter(Boolean));
	const matches = (row: EntryReview) =>
		words.every((word) => searchText(row.name + ' ' + row.nation).includes(word));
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
	function labels(row: EntryReview) {
		return row.issues
			.map((issue) => {
				switch (issue) {
					case 'minAge':
						return t('entry_min') + ' ' + policy.minAge + ' · ' + date(start);
					case 'under':
						return (
							t('under_age', { age: policy.under ?? 0 }) + ' · ' + date(policy.cutoff || start)
						);
					case 'dob':
						return [
							t('dob_field'),
							policy.minAge && t('entry_min') + ' ' + policy.minAge,
							policy.under &&
								t('under_age', { age: policy.under }) + ' (' + date(policy.cutoff || start) + ')',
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
						return t('nation_114113');
					case 'perNation':
						return t('entry_limit') + ' · ' + row.nation + ' · ' + row.total + ' / ' + row.quota;
					case 'roster':
						return t('team_add_member_button');
				}
			})
			.join(' · ');
	}
	async function decide(row: EntryReview) {
		if (saving) return;
		const change = reviewWrite(event, row, row.review ? null : by, Date.now());
		if (!change) return;
		saving = true;
		try {
			await write([change]);
		} finally {
			saving = false;
		}
	}
</script>

{#if rows.length}
	<details class="review no-print" bind:open>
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
								<div><strong>{row.name}</strong></div>
								{#if row.conflict}<span>{t('incident_review')}</span>
								{:else if !row.empty}
									<button
										type="button"
										class="link-button"
										disabled={!by.trim() || saving}
										onclick={() => decide(row)}>{t('entry_confirm')}</button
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
									<strong>{row.name}</strong><small>{labels(row)}</small><small
										>{row.review.by} · {new Date(row.review.at).toLocaleString(locale)}</small
									>
								</div>
								<button
									type="button"
									class="link-button"
									disabled={saving}
									onclick={() => decide(row)}>{t('entry_reopen')}</button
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
	.reason {
		font-weight: 600;
		font-size: var(--text-sm);
		margin: 1rem 0 0.5rem;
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
