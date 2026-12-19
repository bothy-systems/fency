<script lang="ts">
	import { Badge, ChoiceTable } from '@fency/design/ui';
	import { formatClock, parseClock } from '@fency/rules/schedule';
	import { useI18n } from '../i18n/index.ts';
	import { splitPoolSizes } from './competition-helpers.ts';
	const { t, locale } = useI18n();
	const minutes = new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute' });
	let {
		count,
		round,
		options,
		sizes,
		pistesHref,
		capacity,
		pistesPerPool,
		waveMinutes,
		choose,
		start = $bindable()
	}: {
		count: number;
		round: number;
		options: number[][];
		sizes: number[];
		pistesHref: string;
		capacity: number;
		pistesPerPool: number;
		waveMinutes: (size: number) => number;
		choose: (round: number, sizes: string) => unknown;
		start: string | undefined;
	} = $props();
	const recommended = $derived(String(splitPoolSizes(count, round, {}).sizes));
	const slots = $derived(Math.floor(capacity / pistesPerPool));
	const clock = $derived(parseClock(start ?? ''));
	const duration = $derived(
		slots ? Math.ceil(sizes.length / slots) * waveMinutes(Math.max(...sizes)) : 0
	);
	function name(option: number[]) {
		return t('value1_of_value2_882c45', {
			value1:
				option.length === 1
					? t('one_pool_ae9f3c')
					: t('value1_pools_91344e', { value1: option.length }),
			value2: [...new Set(option)].join(' / ')
		});
	}
	const columns = $derived([
		t('plan_each'),
		t('sparring_bouts_tab'),
		...(slots ? [t('pool_schedule_flights_label')] : [])
	]);
	function cells(option: number[]) {
		return [
			[...new Set(option.map((size) => size - 1))].toSorted((a, b) => a - b).join('–'),
			String(option.reduce((n, size) => n + (size * (size - 1)) / 2, 0)),
			...(slots
				? [
						Math.ceil(option.length / slots) +
							' × ' +
							minutes.format(waveMinutes(Math.max(...option)))
					]
				: [])
		];
	}
	const choices = $derived(
		options.map((option) => ({
			value: String(option),
			label: name(option),
			cells: cells(option),
			badge: String(option) === recommended ? t('plan_recommended') : undefined
		}))
	);
</script>

<div class="plan">
	<div class="line">
		<strong>{name(sizes)}</strong>
		{#if String(sizes) === recommended}<Badge tone="good">{t('plan_recommended')}</Badge>{/if}
		{#each cells(sizes) as cell, i (i)}<span>{columns[i]} <b>{cell}</b></span>{/each}
	</div>
	{#if options.length > 1}
		<details>
			<summary>{t('plan_compare')}</summary>
			<ChoiceTable
				name="sizes-{round}"
				label={t('pools_d46fbd')}
				{columns}
				rows={choices}
				value={String(sizes)}
				onchange={(value) => choose(round, value)}
			/>
		</details>
	{/if}
	{#if slots}
		<div class="line timing">
			<span>{t('pistes_label')} <b>{capacity}</b></span>
			<label>{t('pool_schedule_start_label')} <input type="time" bind:value={start} /></label>
			{#if clock !== null}<span
					>{t('plan_finish')}
					<b
						>≈ {formatClock(clock + duration)}{#if clock + duration >= 1440}
							(+{Math.floor((clock + duration) / 1440)}){/if}</b
					></span
				>{/if}
		</div>
	{:else}
		<div class="line timing">
			{#if capacity}<span>{t('pool_pistes_label')} · {pistesPerPool} / {capacity}</span>{/if}
			<a href={pistesHref}>{t('schedule_add_pistes')}</a>
		</div>
	{/if}
</div>

<style>
	.plan {
		width: 100%;
		min-width: 0;
		font-variant-numeric: tabular-nums;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
	}
	span {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	b {
		color: var(--ink);
	}
	summary {
		color: var(--link);
		cursor: pointer;
		font-weight: 600;
		font-size: var(--text-sm);
		padding-block: var(--space-2);
	}
	.timing {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
		margin-top: var(--space-1);
	}
	details[open] + .timing {
		border-top: 0;
		margin-top: 0;
	}
	.timing label {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-sm);
	}
	input[type='time'] {
		width: auto;
		min-height: 2.25rem;
		padding-block: 0.25rem;
	}
</style>
