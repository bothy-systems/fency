<script lang="ts">
	// Print-only pool sheet card register, per-fencer signature grid, and referee signature line.
	import { PrintSignatures } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	let {
		fencers,
		team = false,
		pCards = true
	}: {
		fencers: readonly { id: string; name: string }[];
		team?: boolean;
		pCards?: boolean;
	} = $props();
</script>

<section class="pool-print-footer print-only">
	<div class="pool-print-cards">
		<strong>{t('slip_cards_label')}:</strong>
		{#each [1, 2, 3] as slot (slot)}
			<span class="pool-card-slot">
				#<em class="slot-num-line"></em>
				<em class="chk"></em>{t('slip_card_yellow_short')}
				<em class="chk"></em>{t('slip_card_red_short')}
				<em class="chk"></em>{t('slip_card_black_short')}{#if pCards}
					· {t('slip_pcard_prefix')}: <em class="chk"></em>{t('slip_pcard_red_short')}
					<em class="chk"></em>{t('slip_pcard_black_short')}{/if}
			</span>
		{/each}
	</div>
	<p class="pool-sig-heading">{t(team ? 'team_print_signatures' : 'print_fencer_signatures')}</p>
	<div class="pool-sig-grid">
		{#each fencers as fencer, idx (fencer.id)}
			<div class="pool-sig-item">
				<span class="pool-sig-name">{idx + 1}. {fencer.name}</span>
				<span class="pool-sig-line" aria-hidden="true"></span>
			</div>
		{/each}
	</div>
	<PrintSignatures lines={[t('referees_signature_4b05f8')]} />
</section>

<style>
	@media print {
		.pool-print-footer {
			display: block;
			margin-top: 10pt;
			break-inside: avoid;
		}
		.pool-print-cards {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 4pt 14pt;
			padding: 5pt 0;
			border-top: 0.75pt solid var(--ink-soft);
			border-bottom: 0.5pt solid var(--rule);
			font-size: 8pt;
		}
		.pool-card-slot {
			display: inline-flex;
			align-items: center;
			gap: 2.5pt;
			white-space: nowrap;
		}
		.slot-num-line {
			display: inline-block;
			width: 14pt;
			border-bottom: 0.75pt solid var(--ink);
			height: 9pt;
			margin-right: 2pt;
		}
		.chk {
			display: inline-block;
			width: 7pt;
			height: 7pt;
			border: 0.75pt solid var(--ink);
			margin-left: 2pt;
		}
		.pool-sig-heading {
			margin: 7pt 0 3pt;
			font-size: 7.5pt;
			font-weight: 700;
			color: var(--ink);
		}
		.pool-sig-grid {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 8pt 14pt;
			margin-top: 2pt;
		}
		.pool-sig-item {
			display: flex;
			flex-direction: column-reverse;
			gap: 2.5pt;
			font-size: 7.5pt;
			min-width: 0;
		}
		.pool-sig-name {
			color: var(--ink-soft);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.pool-sig-line {
			border-bottom: 0.75pt solid #000;
			height: 15pt;
		}
		.pool-print-footer :global(.print-signatures) {
			margin-top: 10pt;
			padding-top: 6pt;
			border-top: 0.5pt solid var(--rule);
		}
	}
</style>
