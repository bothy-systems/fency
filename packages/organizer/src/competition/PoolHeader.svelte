<script lang="ts">
	import RefereeField from './RefereeField.svelte';
	// Pool card header: piste/referee/time controls on screen, clean write-in meta bar on paper.
	import { PrintHeader } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Where } from '@fency/rules/competition';
	import { formatPiste, getRoster, printedReferee } from './referee-roster.ts';

	const roster = getRoster();

	export type PoolSlot = {
		slot: 1 | 2;
		place: string;
		where: Where;
	};

	export type PoolSheetHeader = {
		eyebrow?: string;
		title: string;
		meta?: string;
	};

	let {
		number,
		place,
		where,
		slots = null,
		sheetHeader,
		active,
		scored,
		onwhere
	}: {
		number: number;
		place: string;
		where: Where;
		slots?: PoolSlot[] | null;
		sheetHeader?: PoolSheetHeader;
		active: number;
		scored: number;
		onwhere: (place: string, where: Where) => void;
	} = $props();
</script>

{#if sheetHeader}
	<PrintHeader eyebrow={sheetHeader.eyebrow} title={sheetHeader.title} meta={sheetHeader.meta} />
{/if}
<header>
	<div class="identity">
		<h3 class="work-title">{t('pool_value1_29a55d', { value1: number })}</h3>
		<div class="progress no-print">
			<span
				>{scored === active && active
					? t('pool_all_in', { value1: active })
					: t('value1_of_value2_87ac7f', { value1: scored, value2: active })}</span
			>
			<progress
				value={scored}
				max={active || 1}
				aria-label={t('pool_value1_29a55d', { value1: number })}
			></progress>
		</div>
	</div>
	{#if slots}
		<div class="where-slots">
			{#each slots as group (group.slot)}
				<div class="where-slot">
					<label class="where piste-field"
						>{t('piste_value1_53dc37', { value1: group.slot })}
						<input
							value={group.where.piste}
							maxlength="200"
							onchange={(change) =>
								onwhere(group.place, { ...group.where, piste: change.currentTarget.value.trim() })}
						/></label
					>
					<label class="where"
						>{t('referee_value1_c202fa', { value1: group.slot })}
						<RefereeField
							label={t('referee_value1_c202fa', { value1: group.slot })}
							officialId={group.where.official}
							name={group.where.referee}
							onpick={(person) => onwhere(group.place, { ...group.where, ...person })}
						/></label
					>
				</div>
			{/each}
		</div>
	{:else}
		<label class="where piste-field"
			>{t('piste_15e643')}
			<input
				value={where.piste}
				maxlength="200"
				onchange={(change) =>
					onwhere(place, { ...where, piste: change.currentTarget.value.trim() })}
			/></label
		>
		<label class="where"
			>{t('referee_24d350')}
			<RefereeField
				label={t('referee_24d350')}
				officialId={where.official}
				name={where.referee}
				onpick={(person) => onwhere(place, { ...where, ...person })}
			/>{#if where.official}{@const refPerson = roster.people.find(
					(p) => p.id === where.official
				)}{@const refAffil = [refPerson?.division, refPerson?.club]
					.filter(Boolean)
					.join(' · ')}{#if refAffil}<span class="ref-affil no-print">({refAffil})</span
					>{/if}{/if}</label
		>
		<label class="where time-field">
			{t('schedule_time_label')}
			<input
				type="text"
				inputmode="numeric"
				maxlength="5"
				placeholder="09:00"
				value={where.time ?? ''}
				onchange={(e) =>
					onwhere(place, { ...where, time: e.currentTarget.value.trim() || undefined })}
			/>
		</label>
	{/if}
	<div class="pool-print-meta print-only">
		{#if slots}
			{#each slots as group (group.slot)}
				<span>
					{t('piste_value1_53dc37', { value1: group.slot })}:
					<b>{group.where.piste}</b>
					· {t('referee_24d350')}:
					<b>{printedReferee(group.where.referee, group.where.official, roster.people)}</b>
				</span>
			{/each}
		{:else}
			{@const pisteLabel = formatPiste(where.piste, (v) => t('piste_value1_53dc37', { value1: v }))}
			{#if pisteLabel}<span><b>{pisteLabel}</b></span>{:else}<span
					>{t('piste_15e643')}: <b></b></span
				>{/if}
			<span>{t('schedule_time_label')}: <b>{where.time ?? ''}</b></span>
			<span
				>{t('referee_24d350')}:
				<b>{printedReferee(where.referee, where.official, roster.people)}</b></span
			>
		{/if}
	</div>
</header>

<style>
	.progress {
		margin: 0;
		gap: 0.2rem;
		font-variant-numeric: tabular-nums;
	}
	.progress progress {
		height: 3px;
		width: 100%;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
	}
	.identity {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-inline-end: auto;
	}
	header h3 {
		margin: 0;
	}
	.where-slots {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
	}
	.where-slot {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-1) var(--space-2);
	}
	.where {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-sm);
	}
	.where :global(.ac-wrap),
	.where input {
		width: 7.75rem;
		text-align: start;
	}
	.where.piste-field input {
		width: 2.9rem;
	}
	.where.time-field input {
		width: 4.1rem;
	}
	@container (max-width: 50rem) {
		header {
			gap: var(--space-1) var(--space-2);
		}
		.identity {
			flex-basis: 100%;
		}
	}
	@container (max-width: 32rem) {
		header,
		.where-slot {
			align-items: end;
		}
		.where {
			flex-direction: column;
			align-items: flex-start;
			gap: var(--space-0);
		}
		.where:has(:global(.ac-wrap)) {
			flex: 1 1 7rem;
			min-width: 0;
		}
		.where :global(.ac-wrap),
		.where-slots,
		.where-slot {
			width: 100%;
		}
	}
	.ref-affil {
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-weight: 400;
		white-space: nowrap;
	}
	@media print {
		.where,
		.where-slots {
			display: none;
		}
		.pool-print-meta {
			display: flex;
			flex-wrap: wrap;
			gap: 4pt 14pt;
			font-size: 9.5pt;
		}
		.pool-print-meta b {
			display: inline-block;
			min-width: 4.5rem;
			padding: 0 2pt;
			border-bottom: 0.75pt solid #000;
			font-weight: 600;
		}
	}
</style>
