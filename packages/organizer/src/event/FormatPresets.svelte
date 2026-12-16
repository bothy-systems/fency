<script lang="ts">
	// One-click competition format presets above the stage pipeline in Format.svelte.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import {
		FORMAT_PRESETS,
		LOCAL_RULES,
		type Regulations,
		matchingPreset,
		type FormatPresetId,
		type Round
	} from '@fency/rules/competition';
	import { TEAM_FORMAT_PRESETS } from '@fency/rules/team';

	let {
		list,
		regulations,
		disabled,
		team = false,
		country = '',
		apply
	}: {
		list: Round[];
		regulations: Regulations;
		disabled: boolean;
		team?: boolean;
		country?: string;
		apply: (next: Round[], policy: Regulations) => unknown;
	} = $props();

	const activePreset = $derived(matchingPreset(list, regulations));
	const activeTeamPreset = $derived(
		team
			? (TEAM_FORMAT_PRESETS.find(
					(p) =>
						JSON.stringify(p.rounds) === JSON.stringify(list) &&
						JSON.stringify(regulations.entryChecks) ===
							JSON.stringify('entryChecks' in p ? p.entryChecks : undefined) &&
						('policy' in p
							? regulations.tacticalReturn &&
								regulations.teamDraw?.band === p.policy.band &&
								regulations.teamDraw.fixed === p.policy.fixed &&
								!regulations.teamDraw.source
							: !regulations.teamDraw && !regulations.tacticalReturn)
				)?.id ?? null)
			: null
	);
	const countryCode = $derived(country.trim().toUpperCase());
	let expanded = $state(false);
	let query = $state('');
	const primaryPresets = $derived(
		FORMAT_PRESETS.filter(
			(preset) => !preset.country || !countryCode || preset.country === countryCode
		)
	);
	const otherNationalPresets = $derived(
		FORMAT_PRESETS.filter(
			(preset) => Boolean(preset.country) && Boolean(countryCode) && preset.country !== countryCode
		)
	);
	let presetsOpen = $state<boolean>();
	const activeInOther = $derived(otherNationalPresets.some((preset) => preset.id === activePreset));

	const COPY: Record<FormatPresetId, { name: string; flow: string }> = $derived({
		standard: {
			name: t('format_preset_standard'),
			flow: t('format_preset_standard_flow')
		},
		youth_10: {
			name: t('format_preset_youth_10'),
			flow: t('format_preset_youth_10_flow')
		},
		fie_cut: {
			name: t('format_preset_fie_cut'),
			flow: t('format_preset_fie_cut_flow')
		},
		fie_world_cup: {
			name: t('format_preset_fie_world_cup'),
			flow: t('format_preset_fie_world_cup_flow')
		},
		fie_grand_prix: {
			name: t('format_preset_fie_grand_prix'),
			flow: t('format_preset_fie_grand_prix_flow')
		},
		two_pools: {
			name: t('format_preset_two_pools'),
			flow: t('format_preset_two_pools_flow')
		},
		repechage_32: {
			name: t('format_preset_repechage_32'),
			flow: t('format_preset_repechage_32_flow')
		},
		bf_format_5: {
			name: t('format_preset_bf_format_5'),
			flow: t('format_preset_bf_format_5_flow')
		},
		all_places_8: {
			name: t('format_preset_all_places_8'),
			flow: t('format_preset_all_places_8_flow')
		},
		miller_hallett: {
			name: t('format_preset_miller_hallett'),
			flow: t('format_preset_miller_hallett_flow')
		},
		pools_only: {
			name: t('format_preset_pools_only'),
			flow: t('format_preset_pools_only_flow')
		},
		de_only: {
			name: t('format_preset_de_only'),
			flow: t('format_preset_de_only_flow')
		}
	});
	const visible = $derived.by(() => {
		if (!expanded) return FORMAT_PRESETS.filter((p) => p.id === activePreset);
		const term = query.trim().toLocaleLowerCase();
		if (!term) return primaryPresets;
		return FORMAT_PRESETS.filter(({ id }) =>
			(COPY[id].name + ' ' + COPY[id].flow).toLocaleLowerCase().includes(term)
		);
	});
</script>

<div class="presets" role="region" aria-labelledby="format-presets-heading">
	<div class="presets-head">
		<h3 id="format-presets-heading" class="subhead">{t('format_presets_heading')}</h3>
		{#if !team && !disabled}
			<button
				type="button"
				class="link-button"
				aria-expanded={expanded}
				onclick={() => {
					expanded = !expanded;
					query = '';
				}}>{t('ux_more')} {expanded ? '−' : '+'}</button
			>
		{/if}
		{#if disabled}<span class="hint">{t('format_presets_locked')}</span>{/if}
	</div>
	{#if !team && expanded}<input
			type="search"
			aria-label={t('ux_search')}
			placeholder={t('ux_search')}
			bind:value={query}
		/>{/if}
	<div class="preset-grid">
		{#if team}
			{#each TEAM_FORMAT_PRESETS as preset (preset.id)}
				{@const active = activeTeamPreset === preset.id}
				<button
					type="button"
					class="preset"
					class:active
					aria-pressed={active}
					{disabled}
					onclick={() =>
						apply(
							preset.rounds.map((r) => ({ ...r })),
							'policy' in preset
								? {
										...LOCAL_RULES,
										authority: 'FIE',
										competitionClass: preset.id,
										edition: '2026-08',
										reportDays: 10,
										entryChecks: preset.entryChecks,
										tacticalReturn: true,
										teamDraw: preset.policy
									}
								: LOCAL_RULES
						)}
				>
					<strong>{preset.label}</strong>
					<span
						>{preset.rounds
							.map((r) =>
								r.kind === 'pools'
									? `Pools (${r.hits})`
									: r.kind === 'de'
										? `DE (${r.hits})`
										: 'Cut'
							)
							.join(' → ')}</span
					>
				</button>
			{/each}
		{:else}
			{#each visible as preset (preset.id)}
				{@const copy = COPY[preset.id]}
				{@const active = activePreset === preset.id}
				<button
					type="button"
					class="preset"
					class:active
					aria-pressed={active}
					{disabled}
					onclick={() => apply(preset.rounds, preset.regulations ?? LOCAL_RULES)}
				>
					<strong>{copy.name}</strong>
					<span>{copy.flow}</span>
				</button>
			{/each}
		{/if}
	</div>
	{#if !team && expanded && !query.trim() && otherNationalPresets.length}
		<details
			class="more-presets"
			open={presetsOpen ?? activeInOther}
			ontoggle={(event) => (presetsOpen = event.currentTarget.open)}
		>
			<summary>{t('format_presets_more')}</summary>
			<div class="preset-grid">
				{#each otherNationalPresets as preset (preset.id)}
					{@const copy = COPY[preset.id]}
					{@const active = activePreset === preset.id}
					<button
						type="button"
						class="preset"
						class:active
						aria-pressed={active}
						{disabled}
						onclick={() => apply(preset.rounds, preset.regulations ?? LOCAL_RULES)}
					>
						<strong>{copy.name}</strong>
						<span>{copy.flow}</span>
					</button>
				{/each}
			</div>
		</details>
	{/if}
</div>

<style>
	.presets {
		max-width: 56rem;
		margin-block: var(--space-2);
	}
	.presets-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1);
		margin-bottom: var(--space-2);
	}
	.subhead {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--ink-soft);
	}
	input[type='search'] {
		margin-bottom: var(--space-2);
		max-width: 28rem;
	}
	.preset-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
		gap: var(--space-1);
	}
	.more-presets {
		margin-top: var(--space-2);
	}
	.more-presets summary {
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--ink-soft);
		margin-bottom: var(--space-1);
	}
	.preset {
		display: grid;
		gap: 0.15rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition:
			border-color 0.12s ease,
			background-color 0.12s ease;
	}
	.preset:hover:not(:disabled) {
		border-color: var(--ink-soft);
		background: var(--paper);
	}
	.preset.active {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.preset:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.preset strong {
		font-size: var(--text-sm);
		line-height: 1.25;
	}
	.preset span {
		font-size: 0.85rem;
		line-height: 1.3;
		color: var(--ink-soft);
	}
	.preset.active strong {
		color: var(--accent);
	}
</style>
