<script lang="ts">
	// Venue tab content on Competition.svelte: one unified Venue & pistes card with an on-demand
	// saved-venue switcher. Scoring machines live under Your Venues (/venues/[id]/machines).
	import { onMount } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();
	import { writePistes } from '@fency/rules/pistes';
	import PistesEditor from './PistesEditor.svelte';
	import { useOrganizer, type Competition, type Venue } from './organizer.ts';

	let {
		competition,
		venues,
		act
	}: {
		competition: Competition;
		venues: Venue[];
		act: (action: string) => (event: SubmitEvent) => Promise<void>;
	} = $props();

	const desktop = useOrganizer().desktop.available;
	let editingPistes = $state(false);

	let changingVenue = $state(false);
	let creating = $state(false);
	let saving = $state(false);
	onMount(() => {
		if (window.location.hash !== '#pistes') return;
		editingPistes = true;
		if (!competition.venue.trim() && !venues.length) creating = true;
	});

	async function createVenue(event: SubmitEvent) {
		if (saving) {
			event.preventDefault();
			return;
		}
		const submitted = String(
			new FormData(event.currentTarget as HTMLFormElement).get('name') ?? ''
		).trim();
		saving = true;
		try {
			await act('createVenue')(event);
			if (linkedVenue && linkedVenue.name.trim() === submitted) {
				creating = false;
				changingVenue = false;
			}
		} finally {
			saving = false;
		}
	}

	const linkedVenue = $derived(
		(competition.place ? venues.find((v) => v.id === competition.place) : undefined) ??
			(competition.venue.trim()
				? venues.find((v) => v.name.trim().toLowerCase() === competition.venue.trim().toLowerCase())
				: undefined) ??
			null
	);
	const compact = $derived(desktop && linkedVenue && !!competition.pistes?.length);
	const showPicker = $derived(venues.length > 0 && (changingVenue || !linkedVenue));

	async function linkVenue(event: SubmitEvent) {
		await act('venue')(event);
		changingVenue = false;
		creating = false;
	}
</script>

<section class="work-section venue-card" id="venue-link" aria-labelledby="venue-link-title">
	<div class="venue-head">
		<div class="venue-identity">
			{#if linkedVenue}
				<h2 id="venue-link-title">
					<a href={pagePath(`/venues/${linkedVenue.id}`)}>{linkedVenue.name}</a>
				</h2>
				<p class="hint">
					{#if linkedVenue.pistes.length}
						{t('venue_pistes_count_plural', { count: linkedVenue.pistes.length })} · {writePistes(
							linkedVenue.pistes
						)}
					{:else}
						{t('venue_no_pistes')}
					{/if}
					{#if linkedVenue.screens.length}
						· {t('venue_screens_count_plural', { count: linkedVenue.screens.length })}
					{/if}
				</p>
			{:else if competition.venue.trim()}
				<h2 id="venue-link-title">{competition.venue}</h2>
				<p class="hint">{t('venue_unlinked_note', { value1: competition.venue })}</p>
			{:else}
				<h2 id="venue-link-title">{t('comp_tab_venue')}</h2>
				<p class="hint">{t('venue_empty')}</p>
			{/if}
		</div>

		<div class="venue-actions">
			{#if compact}<button
					type="button"
					class="link-button"
					aria-expanded={editingPistes}
					aria-controls="pistes"
					onclick={() => (editingPistes = !editingPistes)}
					>{t('pistes_label')} · {t('team_edit_button')}</button
				>{/if}
			{#if linkedVenue}
				<a class="link-button" href={pagePath(`/venues/${linkedVenue.id}`)}>
					{t('venue_edit_link')}
				</a>
				{#if venues.length}
					<button
						type="button"
						class="link-button"
						onclick={() => (changingVenue = !changingVenue)}
					>
						{changingVenue ? t('leave_them_as_32512b') : t('venue_change')}
					</button>
				{/if}
			{:else if competition.venue.trim()}
				<form onsubmit={act('quick_venue')}>
					<button class="button quiet compact">
						{t('venue_quick_save', { value1: competition.venue })}
					</button>
				</form>
			{:else if !venues.length}
				<button
					class="button quiet compact"
					type="button"
					aria-expanded={creating}
					onclick={() => (creating = !creating)}>+ {t('venue_add')}</button
				>
			{/if}
		</div>
	</div>

	{#if showPicker}
		<form class="picker" onsubmit={linkVenue}>
			<label class="sr-only" for="competition-venue-pick">{t('venue_link_label')}</label>
			<div class="picker-row aligned-fields">
				<select
					id="competition-venue-pick"
					name="venueId"
					required={!linkedVenue}
					value={linkedVenue?.id ?? ''}
				>
					<option disabled={!linkedVenue} value="">{t('venue_link_none')}</option>
					{#each venues as saved (saved.id)}
						<option value={saved.id}>
							{saved.name}{#if saved.pistes.length}
								({t('venue_pistes_count_plural', { count: saved.pistes.length })}){/if}
						</option>
					{/each}
				</select>
				<button class="button quiet field-action">{t('venue_link_button')}</button>
				<button
					type="button"
					class="link-button"
					aria-expanded={creating}
					onclick={() => (creating = !creating)}>+ {t('venue_add')}</button
				>
			</div>
		</form>
	{/if}

	{#if creating && (!linkedVenue || changingVenue)}
		<form class="new-venue" onsubmit={createVenue}>
			<label class="field"
				><span class="work-label">{t('venue_name_label')}</span><input
					name="name"
					required
					maxlength="200"
				/></label
			>
			<input type="hidden" name="country" value={competition.country ?? ''} />
			<input type="hidden" name="jurisdiction" value={competition.jurisdiction ?? ''} />
			<PistesEditor initial={[]} idPrefix="inline-venue-pistes" />
			<button class="button" disabled={saving}
				>{t('venue_save_button')} · {t('venue_link_button')}</button
			>
		</form>
	{/if}
	{#if competition.venue.trim()}
		<div class="pistes-block" id="pistes" hidden={!!compact && !editingPistes}>
			<form class="pistes-form" onsubmit={act('pistes')}>
				{#key competition.place ?? competition.venue}<PistesEditor
						initial={competition.pistes ?? []}
						idPrefix="competition-pistes"
					/>{/key}
				<div class="pistes-footer">
					<button class="button">{t('pistes_save')}</button>
				</div>
			</form>
		</div>
	{/if}
</section>

<style>
	.new-venue {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
		border-top: 1px solid var(--rule);
		padding-top: var(--space-2);
	}
	.venue-card {
		display: grid;
		gap: var(--space-3);
	}
	.venue-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.venue-identity {
		flex: 1 1 16rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.venue-identity h2 {
		margin: 0;
	}
	.venue-identity .hint {
		margin: 0.2rem 0 0;
	}
	.venue-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.picker {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.picker-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.picker-row select {
		flex: 1 1 14rem;
		max-width: 24rem;
		min-width: 0;
	}
	.pistes-block {
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.pistes-form {
		max-width: var(--form);
		display: grid;
		gap: var(--space-2);
	}
	.pistes-footer {
		display: flex;
		justify-content: flex-start;
	}
</style>
