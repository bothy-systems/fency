<script lang="ts">
	import type { DrawnPools } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		drawn,
		team,
		prior = false
	}: {
		drawn: DrawnPools;
		team: boolean;
		prior?: boolean;
	} = $props();
</script>

{#if drawn.moves.length}
	<details class="moves">
		<summary>
			{t(
				prior
					? team
						? 'team_moved_prior_pools_plural'
						: 'moved_prior_pools_plural'
					: team
						? 'team_moved_clubmates_plural'
						: 'value1_value2_moved_bcd21f_plural',
				{ value1: drawn.moves.length, count: drawn.moves.length }
			)}
		</summary>
		<p>
			{t(
				prior
					? drawn.byNation
						? 'moved_to_keep_nations_prior_pools'
						: 'moved_to_keep_prior_pools'
					: drawn.byNation
						? 'moved_to_keep_nations'
						: 'moved_to_keep_434c37',
				{
					value1: drawn.moves
						.map((move) =>
							t('value1_seed_value2_dcdb98', {
								value1: move.fencer.name,
								value2: move.fencer.seed,
								value3: move.to + 1
							})
						)
						.join(', ')
				}
			)}
		</p>
	</details>
{/if}
{#each drawn.clashes as clash (clash.pool + clash.value)}
	<p class="error">
		{t('pool_value1_has_a96020', {
			value1: clash.pool + 1,
			value2: clash.ids.length,
			value3: clash.value,
			value4: clash.byHand
				? t(team ? 'team_because_moved_by_hand' : 'because_fencers_were_f40968')
				: t('and_no_move_011b68')
		})}
	</p>
{/each}

<style>
	.moves {
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.moves p {
		margin: var(--space-1) 0 0;
	}
</style>
