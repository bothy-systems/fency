<script
	lang="ts"
	generics="T extends { place: number; fencer: Pick<Fencer, 'id' | 'name' | 'nation' | 'dob'> }"
>
	// Age groups that fenced together, each ranked from the combined final ranking (FIE o.118.5).
	import { ageGroupRankings } from '@fency/rules/age-groups';
	import type { Fencer } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let { places, groups, year }: { places: T[]; groups: number[]; year: number } = $props();
	const ranked = $derived(ageGroupRankings(places, groups, year));
</script>

{#if ranked.groups.length > 1}
	<section class="age-groups" aria-labelledby="age-groups">
		<h3 id="age-groups">{t('age_category_805aee')}</h3>
		<div class="groups">
			{#each ranked.groups as group (group.from)}
				{@const name = group.below ? `${group.from}–${group.below - 1}` : `${group.from}+`}
				<table aria-label={name}>
					<caption>{name}</caption>
					<tbody>
						{#each group.places as row (row.fencer.id)}
							<tr>
								<td class="num">{row.place}</td>
								<th scope="row">{row.fencer.name}</th>
								<td>{row.fencer.nation}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/each}
		</div>
		{#if ranked.unknown.length}
			<p class="hint">
				{t('checks_birth')} · {ranked.unknown.map((row) => row.fencer.name).join(', ')}
			</p>
		{/if}
	</section>
{/if}

<style>
	.age-groups {
		margin-top: var(--space-3);
	}
	.groups {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: var(--space-3);
		align-items: start;
	}
	caption {
		text-align: start;
		font-weight: 600;
	}
	th {
		text-align: start;
		font-weight: 400;
	}
	.num {
		font-variant-numeric: tabular-nums;
	}
</style>
