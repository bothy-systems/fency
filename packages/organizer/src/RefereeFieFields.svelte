<script lang="ts">
	// Shared FIE referee metadata fields (nation autocomplete, category, licence, weapon pills)
	// used in both the add-referee form and inline referee editor in CompetitionStaff.svelte.
	import { Autocomplete, type AutocompleteOption } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { label: say, t } = useI18n();
	import { WEAPONS } from '@fency/rules/events';

	const WEAPON_CODES = [
		{ code: 'F', label: WEAPONS.foil },
		{ code: 'E', label: WEAPONS.epee },
		{ code: 'S', label: WEAPONS.sabre }
	] as const;

	let {
		prefix,
		nation = '',
		category = '',
		licence = '',
		nationOptions = [],
		weapons = $bindable<string[]>([])
	}: {
		prefix: string;
		nation?: string;
		category?: string;
		licence?: string;
		nationOptions?: readonly AutocompleteOption[];
		weapons?: string[];
	} = $props();

	function toggle(code: string) {
		weapons = weapons.includes(code) ? weapons.filter((c) => c !== code) : [...weapons, code];
	}
</script>

<div class="field">
	<label for={`${prefix}-nation`}>{t('referee_nation_label')}</label>
	<Autocomplete
		id={`${prefix}-nation`}
		name="nation"
		maxlength={3}
		placeholder={t('referee_nation_placeholder')}
		defaultValue={nation}
		options={nationOptions}
	/>
</div>
<div class="field">
	<label for={`${prefix}-category`}>{t('referee_category_label')}</label>
	<select id={`${prefix}-category`} name="category" value={category}>
		<option value="">{t('referee_category_none')}</option>
		<option value="A">{t('referee_category_fie_a')}</option>
		<option value="B">{t('referee_category_fie_b')}</option>
		<option value="P">{t('referee_category_fie_p')}</option>
		<option value="N">{t('referee_category_national')}</option>
	</select>
</div>
<div class="field">
	<label for={`${prefix}-licence`}>{t('referee_licence_label')}</label>
	<input id={`${prefix}-licence`} name="licence" maxlength="40" defaultValue={licence} />
</div>
<div class="field">
	<span class="field-label" id={`${prefix}-weapons-label`}>{t('referee_weapons_label')}</span>
	<div class="weapon-pills" role="group" aria-labelledby={`${prefix}-weapons-label`}>
		{#each WEAPON_CODES as item (item.code)}
			{@const on = weapons.includes(item.code)}
			<button
				type="button"
				class="weapon-pill"
				class:on
				aria-pressed={on}
				onclick={() => toggle(item.code)}
			>
				{say(item.label)}
			</button>
		{/each}
	</div>
</div>

<style>
	.field {
		margin: 0;
		min-width: 0;
	}
	.field-label {
		display: block;
		font-weight: 600;
		margin-bottom: var(--space-0);
	}
	.weapon-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	.weapon-pill {
		min-height: var(--target);
		padding: 0 0.65rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-sm);
		background: var(--paper);
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}
	.weapon-pill.on {
		border-color: var(--accent);
		background: var(--accent-soft);
		color: var(--accent);
	}
</style>
