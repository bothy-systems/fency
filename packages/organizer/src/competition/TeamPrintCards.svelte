<script lang="ts">
	// Print-only FIE t.124 card and P-card recording strip for 45-hit team relay match sheets.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	let { teams }: { teams: readonly [{ name: string }, { name: string }] } = $props();
</script>

<div class="print-cards print-only">
	<strong>{t('team_print_cards_strip')}:</strong>
	{#each teams as team, teamIdx (teamIdx)}
		<span
			>{team.name}: <em class="chk"></em>
			{t('slip_card_yellow_short')} <em class="chk"></em>
			{t('slip_card_red_short')}1 <em class="chk"></em>
			{t('slip_card_red_short')}2 <em class="chk"></em>
			{t('slip_card_red_short')}3 <em class="chk"></em>
			{t('slip_card_black_short')} · {t('slip_pcard_prefix')}: <em class="chk"></em>
			{t('slip_pcard_yellow_short')} <em class="chk"></em>
			{t('slip_pcard_red_short')}1 <em class="chk"></em>
			{t('slip_pcard_red_short')}2 <em class="chk"></em>
			{t('slip_pcard_black_short')}</span
		>
	{/each}
</div>

<style>
	@media print {
		.print-cards {
			display: flex;
			flex-wrap: wrap;
			gap: 4pt 12pt;
			margin-top: 8pt;
			padding: 4pt 0;
			border-top: 0.5pt solid var(--rule);
			font-size: 7.4pt;
		}
		.chk {
			display: inline-block;
			width: 7pt;
			height: 7pt;
			border: 0.75pt solid var(--ink);
			vertical-align: -1pt;
			margin-left: 3pt;
		}
	}
</style>
