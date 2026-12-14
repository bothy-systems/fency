<script lang="ts">
	// Creates a new event in the same competition seeded from a stage of this event (e.g. splitting
	// a women's DE out of mixed pools, or running a plate event for eliminated fencers).
	import { Autocomplete } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { label: say, path: pagePath, t, title } = useI18n();
	import { stageCandidates, type EventStage, type SourceSlice } from '@fency/rules/competition';
	import { CATEGORIES, GENDERS, WEAPONS, type Gender, type Weapon } from '@fency/rules/events';
	import { orderedCategories } from '@fency/rules/regions';
	import { plateCategory, takenCategories } from './plate.ts';
	import type { EventData } from '../data/api.ts';
	import { useOrganizer } from '../organizer.ts';

	let {
		stage,
		stageLabel,
		data,
		oncreate,
		onclose
	}: {
		stage: EventStage;
		stageLabel: string;
		data: EventData;
		oncreate: (childId: string, slice: SourceSlice, selected: string[]) => Promise<void>;
		onclose: () => void;
	} = $props();

	const organizer = useOrganizer();
	const parentEvent = $derived(data.event);
	const info = $derived(stageCandidates(stage));
	const candidates = $derived(info?.candidates ?? []);
	const advanced = $derived(candidates.filter((one) => one.group === 'advanced'));
	const eliminated = $derived(candidates.filter((one) => one.group === 'eliminated'));
	const women = $derived(candidates.filter((one) => one.fencer.gender === 'women'));
	const men = $derived(candidates.filter((one) => one.fencer.gender === 'men'));

	let slice = $state<SourceSlice>('all');
	let picked = $state<Set<string>>(new Set());
	let weapon = $state<Weapon>('foil');
	let gender = $state<Gender>('mixed');
	const taken = $derived(takenCategories([parentEvent, ...(data.events ?? [])], weapon, gender));
	const plate = $derived(plateCategory(parentEvent.category, taken));
	let preferPlate = $state(false);
	let category = $derived(
		preferPlate || taken.has(parentEvent.category) ? plate : parentEvent.category
	);
	const duplicate = $derived(taken.has(category.trim()));
	let busy = $state(false);
	let problem = $state('');
	let initialised = false;

	function applyPreset(next: Exclude<SourceSlice, 'selected'>) {
		slice = next;
		const matching =
			next === 'all'
				? candidates
				: next === 'advanced'
					? advanced
					: next === 'eliminated'
						? eliminated
						: next === 'women'
							? women
							: men;
		picked = new Set(matching.map((one) => one.fencer.id));
		gender = next === 'women' || next === 'men' ? next : parentEvent.gender;
		preferPlate = next === 'eliminated';
		category = preferPlate || taken.has(parentEvent.category) ? plate : parentEvent.category;
		problem = '';
	}

	$effect(() => {
		if (initialised || !candidates.length) return;
		initialised = true;
		weapon = parentEvent.weapon;
		if (parentEvent.gender === 'mixed' && women.length >= 2) applyPreset('women');
		else if (eliminated.length >= 2) applyPreset('eliminated');
		else applyPreset('all');
	});

	function toggle(id: string, checked: boolean) {
		slice = 'selected';
		const next = new Set(picked);
		if (checked) next.add(id);
		else next.delete(id);
		picked = next;
	}

	const selectedOrder = $derived(
		candidates.filter((one) => picked.has(one.fencer.id)).map((one) => one.fencer.id)
	);

	async function submit(submitted: SubmitEvent) {
		submitted.preventDefault();
		if (selectedOrder.length < 2 || busy || duplicate) return;
		busy = true;
		problem = '';
		try {
			const competitionId = data.competition.id;
			const body = new FormData();
			body.set('weapon', weapon);
			body.set('gender', gender);
			body.set('category', category.trim());
			const { ok, answer } = await organizer.api.competitions.action(competitionId, 'add', body);
			if (!ok || !answer.id) {
				problem = answer.problem ?? t('this_laptop_couldnt_3f25c8');
				return;
			}
			// A plate carved out mid-way through a complete DE keeps its chosen cohort so later rounds
			// in the main DE don't flag it stale.
			const storedSlice: SourceSlice =
				stage.kind === 'de' &&
				stage.table?.to === 1 &&
				!stage.table.finished &&
				slice === 'eliminated'
					? 'selected'
					: slice;
			await oncreate(answer.id, storedSlice, selectedOrder);
			await organizer.goto(pagePath(`/competitions/${competitionId}/events/${answer.id}`));
		} finally {
			busy = false;
		}
	}
</script>

<section class="panel derive" aria-labelledby="derive-heading">
	<header>
		<h3 id="derive-heading">{t('derive_title', { value1: stageLabel })}</h3>
		<button type="button" class="link-button" onclick={onclose}>{t('derive_close')}</button>
	</header>
	<p class="hint">{t('derive_hint')}</p>
	<div class="presets" role="group" aria-label={t('derive_title', { value1: stageLabel })}>
		<button
			type="button"
			class="button {slice === 'all' ? '' : 'quiet'}"
			aria-pressed={slice === 'all'}
			onclick={() => applyPreset('all')}
		>
			{t('derive_preset_all', { value1: candidates.length })}
		</button>
		{#if advanced.length && eliminated.length}
			<button
				type="button"
				class="button {slice === 'advanced' ? '' : 'quiet'}"
				aria-pressed={slice === 'advanced'}
				onclick={() => applyPreset('advanced')}
			>
				{t('derive_preset_advanced', { value1: advanced.length })}
			</button>
		{/if}
		{#if eliminated.length}
			<button
				type="button"
				class="button {slice === 'eliminated' ? '' : 'quiet'}"
				aria-pressed={slice === 'eliminated'}
				onclick={() => applyPreset('eliminated')}
			>
				{t('derive_preset_eliminated', { value1: eliminated.length })}
			</button>
		{/if}
		{#if women.length}
			<button
				type="button"
				class="button {slice === 'women' ? '' : 'quiet'}"
				aria-pressed={slice === 'women'}
				onclick={() => applyPreset('women')}
			>
				{t('derive_preset_women', { value1: women.length })}
			</button>
		{/if}
		{#if men.length}
			<button
				type="button"
				class="button {slice === 'men' ? '' : 'quiet'}"
				aria-pressed={slice === 'men'}
				onclick={() => applyPreset('men')}
			>
				{t('derive_preset_men', { value1: men.length })}
			</button>
		{/if}
	</div>

	<form onsubmit={submit} oninput={() => (problem = '')}>
		<ul class="picks">
			{#each candidates as candidate (candidate.fencer.id)}
				<li>
					<label>
						<input
							type="checkbox"
							checked={picked.has(candidate.fencer.id)}
							onchange={(changed) => toggle(candidate.fencer.id, changed.currentTarget.checked)}
						/>
						<span class="place">{candidate.place ?? '\u2014'}</span>
						<span class="who">{candidate.fencer.name}</span>
						{#if candidate.fencer.club}<small>{candidate.fencer.club}</small>{/if}
						{#if candidate.fencer.gender}
							<small
								>{t(candidate.fencer.gender === 'women' ? 'womens_8e2d68' : 'mens_21c6a0')}</small
							>
						{/if}
					</label>
				</li>
			{/each}
		</ul>

		<div class="choices">
			<div class="field">
				<label for="derive-weapon">{t('weapon_171078')}</label>
				<select id="derive-weapon" bind:value={weapon} required>
					{#each Object.entries(WEAPONS) as [value, label] (value)}
						<option {value}>{say(label)}</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label for="derive-gender">{t('who_its_for_71ef52')}</label>
				<select id="derive-gender" bind:value={gender} required>
					{#each Object.entries(GENDERS) as [value, label] (value)}
						<option {value}>{say(label)}</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label for="derive-category">{t('age_category_805aee')}</label>
				<Autocomplete
					id="derive-category"
					bind:value={category}
					required
					maxlength={40}
					options={orderedCategories('', [parentEvent.category, plate, ...CATEGORIES])}
				/>
			</div>
		</div>

		{#if duplicate}
			<p class="tools" role="status">
				{t('already_has_event', { event: title({ weapon, gender, category: category.trim() }) })}
				<button
					type="button"
					class="link-button"
					onclick={() => {
						category = plate;
						problem = '';
					}}>{plate}</button
				>
			</p>
		{:else if problem}<p class="error" role="alert">{problem}</p>{/if}
		<p class="tools">
			<button class="button" disabled={selectedOrder.length < 2 || busy || duplicate}>
				{t('derive_submit', { value1: selectedOrder.length })}
			</button>
		</p>
	</form>
</section>

<style>
	.derive {
		margin-top: var(--space-3);
		max-width: 52rem;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}
	h3 {
		margin: 0;
	}
	.presets {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin-block: var(--space-2);
	}
	.picks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: var(--space-1);
		max-height: 16rem;
		overflow-y: auto;
		margin: var(--space-2) 0;
		padding: 0;
		list-style: none;
	}
	.picks label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.picks .place {
		min-width: 1.75rem;
		text-align: right;
		flex-shrink: 0;
		color: var(--ink-soft);
		font-variant-numeric: tabular-nums;
	}
	.picks .who {
		min-width: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.picks small {
		min-width: 0;
		color: var(--ink-soft);
		overflow-wrap: anywhere;
	}
	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
		gap: var(--space-2);
		margin-block: var(--space-2);
	}
	.choices .field {
		margin: 0;
	}
</style>
