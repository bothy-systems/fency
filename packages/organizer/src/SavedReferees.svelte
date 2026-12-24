<script lang="ts">
	import { untrack } from 'svelte';
	import { foldSearch } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import { useBook } from './referee-book.svelte.ts';
	import {
		compareRoster,
		describe,
		mergeProfile,
		sameDetails,
		type Official
	} from './referee-directory.ts';

	let {
		recovery,
		competitionId,
		roster,
		settled
	}: {
		recovery?: string;
		competitionId: string;
		roster: Official[];
		settled: (retry: boolean) => Promise<unknown>;
	} = $props();
	const { t } = useI18n();
	const book = useBook();
	let query = $state('');
	let selecting = $state(false);
	let selected = $state<string[]>([]);
	let forgetting = $state('');
	$effect(() => book.observe(competitionId, roster));

	const links = $derived(book.links(competitionId));
	const waiting = $derived(book.queue.filter((item) => item.competition === competitionId));
	let expanded = $state<boolean>();
	const initial = untrack(() => recovery !== undefined || waiting.length > 0);
	const opened = $derived(expanded ?? (initial || (!roster.length && book.saved.length > 0)));
	const comparison = $derived(compareRoster(roster, book.saved, links));
	const additions = $derived(comparison.fresh);
	const chosen = $derived(
		additions.filter((person) => (selected.length ? selected.includes(person.id) : !selecting))
	);
	const queuedIds = $derived(new Set(waiting.map((item) => item.uid)));
	const filtered = $derived(
		book.saved
			.filter(
				(person) =>
					queuedIds.has(person.uid) ||
					foldSearch(person.name + ' ' + describe(person)).includes(foldSearch(query))
			)
			.toSorted(
				(a, b) =>
					Number(queuedIds.has(b.uid)) - Number(queuedIds.has(a.uid)) ||
					a.name.localeCompare(b.name)
			)
	);

	function keep() {
		if (
			book.edit(
				competitionId,
				chosen.map((row) => ({ official: row.id, person: mergeProfile(row) }))
			)
		) {
			selected = [];
			selecting = false;
			query = '';
		}
	}
	async function refresh() {
		try {
			// Wait for the automatic read before requesting a fresh one. Concurrent reads are coalesced.
			await settled(false);
			await settled(true);
		} catch {
			// The acknowledged row stays available for another refresh or dismissal.
		}
	}
</script>

{#if book.saved.length || roster.length || book.status === 'paused' || book.pending || book.problem || waiting.length}
	<details class="more" open={opened} ontoggle={(event) => (expanded = event.currentTarget.open)}>
		<summary
			>{t('ref_saved')} ({book.saved.length})
			{#if !book.signedIn}<span class="hint">{t('ref_local')}</span>{/if}
			{#if book.status === 'paused' || book.status === 'limit' || (book.status === 'offline' && book.pending)}<span
					class="hint">{t('ref_paused')}</span
				>{/if}</summary
		>
		{#if opened}
			{#if book.legacy}<button type="button" class="link-button" onclick={book.enable}
					>{t('ref_enable')}</button
				>
			{:else if book.status === 'limit'}<p role="alert">{t('ref_limit')}</p>
			{:else if book.status === 'paused'}
				<button type="button" class="link-button" onclick={book.retry}
					>{t('try_again_5b5ded')}</button
				>{/if}
			{#if recovery === '' && waiting.length}<p role="status">{t('ref_reassign')}</p>{/if}
			{#if book.problem}<p role="alert">{book.problem}</p>{/if}
			{#if comparison.conflicts.size}<p role="alert">{t('ref_check_licence')}</p>{/if}
			{#if additions.length}
				<div class="tools">
					<button type="button" class="link-button" disabled={!chosen.length} onclick={keep}
						>{t('ref_keep')} ({chosen.length})</button
					>
					{#if additions.length > 1 || selecting || selected.length}
						<details bind:open={selecting}>
							<summary>{t('ref_choose')}</summary>
							<div class="directory">
								{#each additions as person (person.id)}
									<label
										><input type="checkbox" value={person.id} bind:group={selected} />
										{person.name} <span class="hint">{describe(person)}</span></label
									>
								{/each}
							</div>
						</details>
					{/if}
				</div>
			{/if}
			{#if book.saved.length > 6 || query}
				<input
					type="search"
					aria-label={t('ux_search')}
					placeholder={t('ux_search')}
					bind:value={query}
				/>
			{/if}
			{#if query}<span class="hint" role="status">{t('ref_saved')} ({filtered.length})</span>{/if}
			<div class="directory">
				{#each filtered as person (person.uid)}
					{@const details = describe(person)}
					{@const identity = [person.name, details].filter(Boolean).join(' · ')}
					{@const queued = waiting.find((item) => item.uid === person.uid)}
					{@const matches = comparison.matches.get(person.uid) ?? []}
					{@const possible = comparison.possible.get(person.uid) ?? []}
					{@const source = matches.length === 1 ? matches[0] : undefined}
					{@const next = source ? mergeProfile(source, person) : undefined}
					<div class="entry">
						<div>
							<strong>{person.name}</strong>{#if details}<div class="hint">{details}</div>{/if}
						</div>
						{#if queued?.confirmed}
							{#await settled(false)}<span role="status">{t('review_pending')}</span>{:then}
								<span role="status">{t('ref_refresh')}</span>
								<button type="button" class="link-button" onclick={refresh}
									>{t('try_again_5b5ded')}</button
								>
								<button type="button" class="link-button" onclick={() => book.cancel(queued)}
									>{t('live_alerts_dismiss')}</button
								>
							{/await}
						{:else if queued}
							<span role="status"
								>{queued.failed || book.busy(competitionId, person.uid)
									? t('review_pending')
									: t('ref_queued')}</span
							>
							{#if !book.busy(competitionId, person.uid)}
								<button type="button" class="link-button" onclick={() => book.resume(queued)}
									>{t('try_again_5b5ded')}</button
								>
								<button type="button" class="link-button" onclick={() => book.cancel(queued)}
									>{t('card_cancel')}</button
								>
							{/if}
						{:else}
							{#if forgetting !== person.uid}
								{#if comparison.conflicts.has(person.uid)}
									<span class="hint">{t('ref_check_licence')}</span>
								{:else if possible.length}
									{#each possible as row (row.id)}
										<div class="changes">
											<span>{row.name} · {describe(row)}</span>
											<button
												type="button"
												class="link-button"
												onclick={() => book.edit(competitionId, [{ person, official: row.id }])}
												>{t('ref_link')}</button
											>
											<button
												type="button"
												class="link-button"
												onclick={() =>
													book.edit(competitionId, [
														{ person: mergeProfile(row), official: row.id }
													])}>{t('ref_separate')}</button
											>
										</div>
									{/each}
								{:else if matches.length}
									<span class="hint">{t('ref_in_roster')}</span>
								{:else}
									<button
										type="button"
										class="button compact quiet"
										aria-label={t('add_value1_470600', { value1: identity })}
										onclick={() => book.add(competitionId, person)}>{t('pistes_add_button')}</button
									>
								{/if}
							{/if}
							{#if !book.queue.some((item) => item.uid === person.uid && book.busy(item.competition, person.uid))}
								{#if forgetting === person.uid}
									<span>{book.signedIn ? t('ref_forget_all') : t('ref_forget_local')}</span>
									{#if book.queue.some((item) => item.uid === person.uid)}<span
											>{t('ref_cancel_queue')}</span
										>{/if}
									<button
										type="button"
										class="link-button danger"
										onclick={() => {
											book.edit(competitionId, [], person.uid);
											forgetting = '';
										}}>{t('ref_forget')}</button
									>
									<button type="button" class="link-button" onclick={() => (forgetting = '')}
										>{t('card_cancel')}</button
									>
								{:else}
									<button
										type="button"
										class="link-button danger"
										aria-label={t('ref_forget') + ' · ' + identity}
										onclick={() => (forgetting = person.uid)}>{t('ref_forget')}</button
									>
								{/if}
							{/if}
							{#if matches.length > 1}
								<span role="alert">{t('ref_check_licence')}</span>
							{:else if source && next && (!sameDetails(person, next) || person.category !== next.category || person.weapons !== next.weapons)}
								<div class="changes">
									<span>→ {next.name} · {describe(next)}</span>
									<button
										type="button"
										class="link-button"
										disabled={book.queue.some((item) => item.uid === person.uid)}
										onclick={() =>
											book.edit(competitionId, [{ person: next, official: source.id }])}
										>{t('save_these_f15a6c')}</button
									>
								</div>
							{/if}
						{/if}
					</div>
				{/each}
			</div>
			{#if roster.length}<h3>{t('ref_current')}</h3>{/if}
		{/if}
	</details>
{/if}

<style>
	.more {
		margin-block: var(--space-2);
	}
	summary .hint {
		margin-inline-start: var(--space-1);
		font-weight: 400;
	}
	.tools,
	.entry,
	.changes {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-block: var(--space-1);
	}
	.tools {
		align-items: baseline;
	}
	.directory {
		max-height: 18rem;
		overflow: auto;
	}
	.entry {
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.entry > div:first-child {
		flex: 1 1 9rem;
		min-width: 0;
	}
	.changes {
		flex-basis: 100%;
	}
	.entry > .button {
		margin-block-end: 2px;
	}
	.entry > span,
	.entry > .button {
		min-inline-size: 5rem;
		text-align: center;
	}
	label {
		display: block;
		padding-block: var(--space-1);
	}
	input[type='search'] {
		width: 100%;
	}
	h3 {
		margin: var(--space-3) 0 0;
		font-size: 1rem;
	}
</style>
