<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Snippet } from 'svelte';
	import {
		cutLine,
		type BarrageBout,
		type BarrageState,
		type DrawnPools,
		type Round
	} from '@fency/rules/competition';
	import Barrage from './Barrage.svelte';

	let {
		drawn,
		barrage = null,
		target = 5,
		team = false,
		list,
		round,
		total,
		tag,
		afterPools,
		alone,
		paper,
		onbarrage,
		onderive,
		derive
	}: {
		drawn: DrawnPools;
		barrage?: BarrageState | null;
		target?: number;
		team?: boolean;
		list: Round[];
		round: number;
		total: number;
		tag: string;
		afterPools: boolean;
		alone: boolean;
		paper: (part: string) => unknown;
		onbarrage?: (
			draws: string,
			bout: Pick<BarrageBout, 'key' | 'right' | 'left'>,
			hits: [number, number] | null,
			winner?: 'right' | 'left'
		) => unknown;
		onderive?: () => unknown;
		derive?: Snippet;
	} = $props();

	const ranking = $derived(barrage?.complete ? barrage.resolvedRanking : drawn.ranking);
	// An exemption barrage changes the order, never the ordinary qualifying cut.
	const cut = $derived(cutLine(list, round, barrage?.exemption ? drawn.ranking : ranking));
</script>

{#if barrage && onbarrage}
	<Barrage {barrage} {target} {team} onscore={onbarrage} />
{/if}
<div data-part="ranking{tag}">
	<h2 class="ranked" id="ranking{tag}">
		{t('ranking_after_value1_ff5216', {
			value1: total > 1 ? t('round_value1_c8a753', { value1: round }) : t('the_pools_ce5934')
		})}
		<small class:tab-heading={drawn.pools.length === 1 && !afterPools}
			>{drawn.fenced === drawn.bouts
				? t('every_bout_is_4bd582')
				: t('value1_of_value2_87ac7f', {
						value1: drawn.fenced,
						value2: drawn.bouts
					})}{#if afterPools}
				· {t(alone ? 'round_ranking_alone' : 'round_ranking_combined')}{/if}</small
		>
	</h2>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
	<div class="scroll" role="region" aria-labelledby="ranking{tag}" tabindex="0">
		<table class="browse-table">
			<thead>
				<tr
					><th scope="col" class="n">{t('place_e9463d')}</th><th scope="col">{t('name_dcd1d5')}</th
					><th scope="col">{t('club_72e81f')}</th><th scope="col" class="n">{t('vm_ccceec')}</th><th
						scope="col"
						class="n">{t('ind_d7cf43')}</th
					><th scope="col" class="n">{t('hs_6e314c')}</th></tr
				>
			</thead>
			<tbody>
				{#each ranking as line, rowIndex (line.id)}
					{#if cut !== null && rowIndex === cut}
						<tr class="cut-line">
							<td colspan="6">{t('cut_line_eliminated', { count: ranking.length - cut })}</td>
						</tr>
					{/if}
					<tr class:eliminated={cut !== null && rowIndex >= cut}>
						<td class="n">{line.place}</td>
						<td class="work-name">{line.fencer.name}</td>
						<td class="work-meta">{line.fencer.club}</td>
						<td class="n">{line.victories}/{line.bouts}</td>
						<td class="n">{line.indicator > 0 ? '+' : ''}{line.indicator}</td>
						<td class="n">{line.scored}</td>
					</tr>
				{/each}
				{#each drawn.out as { fencer, status, started } (fencer.id)}
					<tr>
						<td></td>
						<td class="work-name">{fencer.name}</td>
						<td class="work-meta">{fencer.club}</td>
						<td colspan="3">
							{status === 'excluded'
								? t('excluded_bef1fd')
								: started
									? t('did_not_finish_4b1f06')
									: t('did_not_start_360719')}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>
<p class="tools">
	<button class="button quiet" onclick={() => paper(`ranking${tag}`)}
		>{t('print_this_ranking_b0dc92')}</button
	>
	{#if onderive && drawn.ranking.length >= 2}
		<button class="button quiet" onclick={onderive}>{t('derive_button')}</button>
	{/if}
</p>
{@render derive?.()}

<style>
	.ranked {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2);
		margin-top: var(--space-5);
	}
	@media print {
		.ranked {
			margin-top: var(--space-2);
		}
	}
</style>
