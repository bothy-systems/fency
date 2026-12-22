<script lang="ts">
	// The "Add an event" form on a competition page: weapon, gender, category, and whether the
	// event is fenced standing or seated (defaulting to seated when a seated/para category is typed).
	import { tick, untrack } from 'svelte';
	import { Autocomplete, ChoiceMatrix } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { label: say, t, title } = useI18n();
	import {
		COMPETITION_MODES,
		COMPETITION_PARTICIPANTS,
		GENDERS,
		WEAPONS,
		isSeatedCategory,
		type TournamentScope,
		type CompetitionFormat,
		type CompetitionMode,
		type CompetitionParticipants
	} from '@fency/rules/events';
	import { eventOptions, readSetup } from './competition-setup.ts';
	import type { EventSummary } from './data/api.ts';
	import { orderedCategories } from '@fency/rules/regions';

	const INDIVIDUAL_ADD_FORMATS = ['standard', 'sparring'] as const;
	const TEAM_ADD_FORMATS = ['relay'] as const;

	let notice = $state<HTMLParagraphElement>();
	let {
		problem,
		competitionId,
		events,
		desktop,
		categories,
		country = '',
		scope = 'tournament',
		onsubmit
	}: {
		problem?: string;
		competitionId: string;
		events: EventSummary[];
		desktop: boolean;
		categories: string[];
		country?: string | null;
		scope?: TournamentScope;
		onsubmit: (submitted: SubmitEvent) => unknown;
	} = $props();

	const previous = untrack(() => (desktop ? readSetup(competitionId) : undefined));
	const defaultCategory = $derived(previous?.category ?? categories[0] ?? 'Senior');
	const defaultIndividualFormat = $derived<CompetitionFormat>(
		scope === 'club' ? 'sparring' : 'standard'
	);
	const categoryOptions = $derived(orderedCategories(country, categories));
	let category = $state(untrack(() => defaultCategory));
	let mode = $state<CompetitionMode>(previous?.mode ?? 'standing');
	let pickedMode = $state(false);
	let participants = $state<CompetitionParticipants>(previous?.participants ?? 'individual');
	let pickedParticipants = $state(previous?.participants === 'team');
	let format = $state<CompetitionFormat>(
		previous?.format ?? untrack(() => defaultIndividualFormat)
	);
	let individual = $state<CompetitionFormat>(
		untrack(() => (format === 'relay' ? defaultIndividualFormat : format))
	);

	const availableFormats = $derived(
		participants === 'team' ? TEAM_ADD_FORMATS : INDIVIDUAL_ADD_FORMATS
	);

	function onCategoryInput(value: string) {
		category = value;
		if (!pickedMode) mode = isSeatedCategory(value) ? 'seated' : 'standing';
		if (!pickedParticipants) {
			const team = /\bteam\b/i.test(value);
			participants = team ? 'team' : 'individual';
			format = team ? 'relay' : individual;
		}
	}

	function onParticipantsChange(next: CompetitionParticipants) {
		participants = next;
		pickedParticipants = true;
		format = next === 'team' ? 'relay' : individual;
	}
	let weapon = $state('foil');
	let gender = $state('men');
	let multiple = $state(false);
	let changedPair = $state(false);
	let selected = $state<string[]>([]);
	let busy = $state(false);
	let upload = $state<FileList>();
	const options = $derived(eventOptions({ category, mode, participants, format }, events));
	const primary = $derived(weapon + '/' + gender);
	const batch = $derived(options.filter((o) => selected.includes(o.code) && !o.existing));
	const rows = $derived(
		Object.entries(WEAPONS).map(([value, label]) => ({ value, label: say(label) }))
	);
	const columns = $derived(
		Object.entries(GENDERS).map(([value, label]) => ({ value, label: say(label) }))
	);
	const cells = $derived(
		options.map(({ code, event, existing }) => ({
			row: event.weapon,
			column: event.gender,
			value: code,
			label: title(event),
			disabled: existing
		}))
	);
	function switchMode() {
		if (
			!multiple &&
			changedPair &&
			!selected.length &&
			options.some((o) => o.code === primary && !o.existing)
		)
			selected = [primary];
		changedPair = false;
		multiple = !multiple;
	}
</script>

<form
	class:multiple
	class="add-event"
	onsubmit={async (submitted) => {
		if (busy || (multiple && !batch.length)) {
			submitted.preventDefault();
			return;
		}
		busy = true;
		try {
			const sent = batch;
			const count = await onsubmit(submitted);
			// Do not resubmit acknowledged events if a later add or the refresh failed.
			if (multiple && typeof count === 'number' && count > 0) {
				selected = sent.slice(count).map((item) => item.code);
			}
		} finally {
			busy = false;
		}
		await tick();
		notice?.scrollIntoView({ block: 'center' });
	}}
>
	<fieldset disabled={busy}>
		<div class="panel-head">
			<h3>{multiple ? t('setup_many') : t('add_an_event_e72b77')}</h3>
			<button type="button" class="link-button" disabled={!!upload?.length} onclick={switchMode}
				>{multiple ? t('setup_one') : t('setup_many')}</button
			>
		</div>
		<div class="settings">
			<div class="choices">
				{#if !multiple}<div class="field">
						<label for="weapon">{t('weapon_171078')}</label>
						<select
							id="weapon"
							bind:value={weapon}
							onchange={() => (changedPair = true)}
							name="weapon"
							required
						>
							{#each Object.entries(WEAPONS) as [value, label] (value)}
								<option {value}>{say(label)}</option>
							{/each}
						</select>
					</div>
					<div class="field">
						<label for="gender">{t('who_its_for_71ef52')}</label>
						<select
							id="gender"
							bind:value={gender}
							onchange={() => (changedPair = true)}
							name="gender"
							required
						>
							{#each Object.entries(GENDERS) as [value, label] (value)}
								<option {value}>{say(label)}</option>
							{/each}
						</select>
					</div>
				{/if}
				<div class="field">
					<label for="category">{t('age_category_805aee')}</label>
					<Autocomplete
						id="category"
						name="category"
						required
						maxlength={40}
						options={categoryOptions}
						defaultValue={defaultCategory}
						value={category}
						oninput={onCategoryInput}
					/>
				</div>
			</div>
			<div class="choices choices-secondary">
				<div class="field">
					<label for="participants">{t('event_participants_label')}</label>
					<select
						id="participants"
						name="participants"
						value={participants}
						onchange={(changed) => {
							onParticipantsChange(changed.currentTarget.value === 'team' ? 'team' : 'individual');
						}}
					>
						{#each Object.keys(COMPETITION_PARTICIPANTS) as value (value)}
							<option {value}
								>{t(
									value === 'team' ? 'event_participants_team' : 'event_participants_individual'
								)}</option
							>
						{/each}
					</select>
				</div>
				<div class="field">
					<label for="format">{t('event_format_label')}</label>
					<select
						id="format"
						name="format"
						value={format}
						onchange={(changed) => {
							const val = changed.currentTarget.value;
							format = val === 'relay' ? 'relay' : val === 'sparring' ? 'sparring' : 'standard';
							if (format !== 'relay') individual = format;
						}}
					>
						{#each availableFormats as value (value)}
							<option {value}
								>{t(
									value === 'relay'
										? 'event_format_team_relay'
										: value === 'sparring'
											? 'event_format_sparring'
											: 'event_format_standard'
								)}</option
							>
						{/each}
					</select>
				</div>
				<div class="field">
					<label for="mode">{t('event_mode_label')}</label>
					<select
						id="mode"
						name="mode"
						value={mode}
						onchange={(changed) => {
							mode = changed.currentTarget.value === 'seated' ? 'seated' : 'standing';
							pickedMode = true;
						}}
					>
						{#each Object.keys(COMPETITION_MODES) as value (value)}
							<option {value}
								>{t(value === 'seated' ? 'event_mode_seated' : 'event_mode_standing')}</option
							>
						{/each}
					</select>
				</div>
			</div>
		</div>
		{#if multiple}
			<input type="hidden" name="multiple" value="yes" />
			<div class="comparison">
				{#if !options.length}
					<div class="category-help hint">{t('give_the_age_cb7201')}</div>
				{:else}
					<ChoiceMatrix
						label={t('setup_many')}
						{rows}
						{columns}
						{cells}
						bind:selected
						unavailable={t('setup_exists')}
						rowLabel={t('weapon_171078')}
					>
						{#snippet previewHeader()}
							<div class="preview" aria-live="polite" aria-atomic="true">
								<strong>{t('ux_preview')} · {batch.length}</strong>
								<span class="hint"
									>{t(
										format === 'relay'
											? 'event_format_team_relay'
											: format === 'sparring'
												? 'event_format_sparring'
												: 'event_format_standard'
									)} · {t(mode === 'seated' ? 'event_mode_seated' : 'event_mode_standing')}</span
								>
							</div>
						{/snippet}
						{#snippet previewRow(row)}
							{@const events = row ? batch.filter((item) => item.event.weapon === row) : batch}
							{#if events.length}
								<div class="names">
									{#each events as item (item.code)}<span>{title(item.event)}</span>{/each}
								</div>
							{:else if row}<span class="hint" aria-hidden="true">–</span>{/if}
						{/snippet}
					</ChoiceMatrix>{/if}
				{#if batch[0]}
					<input type="hidden" name="weapon" value={batch[0].event.weapon} />
					<input type="hidden" name="gender" value={batch[0].event.gender} />
					{#each batch.slice(1) as item (item.code)}<input
							type="hidden"
							name="batch"
							value={item.code}
						/>{/each}
				{/if}
			</div>{:else}
			<details class="import">
				<summary id="results-label">{t('its_results_if_4b09b7')}</summary>
				<input
					bind:files={upload}
					id="results"
					name="results"
					type="file"
					accept=".xml,text/xml,application/xml"
					aria-labelledby="results-label"
				/>
				<p class="hint">{t('the_fie_xml_195264')}</p>
			</details>
		{/if}
		{#if problem}
			<p class="error" role="alert" bind:this={notice}>{say(problem)}</p>
		{/if}
		<button class="button" disabled={busy || (multiple && !batch.length)}
			>{multiple && batch.length > 1
				? t('setup_add', { value1: batch.length })
				: t('add_this_event_902a39')}</button
		>
	</fieldset>
</form>

<style>
	.add-event {
		container-type: inline-size;
	}
	.multiple .settings {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
	}
	.multiple .choices {
		display: contents;
	}
	.category-help {
		display: grid;
		place-content: center;
		text-align: center;
		min-height: 11rem;
		border-block: 1px solid var(--rule);
	}
	.comparison {
		margin-block: var(--space-2) var(--space-3);
	}
	@container (min-width:29rem) {
		.multiple .settings {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.add-event:not(.multiple) .choices {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.55fr) minmax(0, 1fr);
		}
	}
	@container (min-width:45rem) {
		.multiple .settings {
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr);
		}
	}
	fieldset {
		border: 0;
		min-width: 0;
		padding: 0;
		margin: 0;
	}
	.panel-head {
		flex-wrap: wrap;
	}
	.panel-head .link-button {
		font-size: var(--text-sm);
	}
	.preview {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		font-size: var(--text-sm);
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}
	.preview strong {
		white-space: nowrap;
	}
	.preview .hint {
		font-size: inherit;
		font-weight: 400;
	}
	.names {
		display: grid;
		gap: var(--space-1);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.settings :global(.field) {
		grid-template-rows: subgrid;
		grid-row: span 2;
		row-gap: var(--space-1);
	}
	.add-event {
		margin-top: var(--space-3);
	}
	.choices {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
	}
	.choices :global(.field) {
		min-width: 0;
		margin-bottom: 0;
	}
	.choices-secondary {
		margin-top: var(--space-2);
	}
	.import {
		margin-block: var(--space-2) var(--space-3);
	}
	.import summary {
		padding-block: var(--space-1);
		font-size: var(--text-sm);
	}
	.choices select {
		min-width: 0;
		max-width: 100%;
	}
	.import input {
		margin-top: var(--space-2);
	}
</style>
