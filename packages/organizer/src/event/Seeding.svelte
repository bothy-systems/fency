<script module lang="ts">
	import type { useI18n } from '../i18n/index.ts';
	type I18n = ReturnType<typeof useI18n>;
	/** A ranking's source as the organiser knows it: fency's ratings, the FIE's, or a country's. */
	export const sourceName = ({ t, nameOf }: Pick<I18n, 't' | 'nameOf'>, source: string) =>
		source === 'elo'
			? t('ranking_source_elo')
			: source === 'fie'
				? t('ranking_source_fie')
				: nameOf(source);
</script>

<script lang="ts">
	// Before the first draw, what it'll be seeded by, where the draw is: the rankings are chosen on
	// the entries, and it's easy to draw never having looked.
	import { useI18n as i18n } from '../i18n/index.ts';
	import { preSeeds, type SeedingConfig, type Fencer } from '@fency/rules/competition';
	const said = i18n();
	const { t } = said;
	let {
		rankings,
		seeding,
		sourceOrder,
		present,
		change
	}: {
		seeding?: SeedingConfig;
		sourceOrder: string[];
		rankings: string[];
		present: Fencer[];
		change: () => unknown;
	} = $props();
	const ranked = $derived(preSeeds(present, sourceOrder, seeding).size);
</script>

<p class="seeding">
	{rankings.length
		? t('seeding_by', {
				value1: rankings.map((source) => sourceName(said, source)).join(t('seeding_then')),
				value2: ranked,
				value3: present.length
			})
		: ranked
			? t('seed_count') + ' · ' + ranked + ' / ' + present.length
			: t('seeding_none')}
	{#if ranked && seeding?.protect}
		· {t('seeding_protect_label')} · {seeding.protect}{/if}
	<button class="link-button" onclick={change}>{t('seeding_change')}</button>
</p>
