<script lang="ts">
	import type { standings } from '@fency/rules/competition';
	import type { State } from '@fency/rules/kept';
	import { useI18n } from '../i18n/index.ts';
	import { buildCertificates } from './certificates.ts';

	const { t } = useI18n();

	let {
		competitionName,
		eventTitle,
		venue,
		dateLabel,
		results,
		isTeam,
		log,
		eventId,
		onPrint,
		onClose
	}: {
		competitionName: string;
		eventTitle: string;
		venue: string;
		dateLabel: string;
		results: NonNullable<ReturnType<typeof standings>>;
		isTeam: boolean;
		log: State;
		eventId: string;
		onPrint: () => unknown;
		onClose: () => unknown;
	} = $props();

	let topN = $state<'3' | '8' | '16' | 'all'>('8');
	let layoutMode = $state<'standard' | 'overprint'>('standard');
	let offsetTopMm = $state(0);
	let offsetLeftMm = $state(0);
	let federation = $state('');
	let leftSignatory = $state(t('certificates_signatory_left_default'));
	let rightSignatory = $state(t('certificates_signatory_right_default'));

	const cutoff = $derived(topN === 'all' ? null : Number(topN));
	const items = $derived(buildCertificates(results, { topN: cutoff, isTeam, log, eventId }));
	const venueDate = $derived([venue, dateLabel].filter(Boolean).join(' · '));
	const isOverprint = $derived(layoutMode === 'overprint');
	const overprintStyle = $derived(
		`--cert-offset-y:${Number.isFinite(offsetTopMm) ? offsetTopMm : 0}mm;--cert-offset-x:${Number.isFinite(offsetLeftMm) ? offsetLeftMm : 0}mm;`
	);
</script>

<section class="cert-panel" aria-labelledby="certificates-heading">
	<header class="cert-bar no-print">
		<div class="cert-head">
			<h3 id="certificates-heading">{t('certificates_heading')}</h3>
			<span class="cert-count">
				{t('certificates_count', { value1: String(items.length) })}
			</span>
		</div>
		<div class="cert-actions">
			<button type="button" class="button" disabled={!items.length} onclick={onPrint}>
				{t('certificates_print_action')}
			</button>
			<button type="button" class="button quiet" onclick={onClose}>
				{t('app_settings_close')}
			</button>
		</div>
	</header>

	<div class="cert-controls no-print">
		<label class="field">
			<span>{t('certificates_places_label')}</span>
			<select bind:value={topN}>
				<option value="3">{t('certificates_top_n', { value1: '3' })}</option>
				<option value="8">{t('certificates_top_n', { value1: '8' })}</option>
				<option value="16">{t('certificates_top_n', { value1: '16' })}</option>
				<option value="all">{t('certificates_all_placed')}</option>
			</select>
		</label>
		<label class="field">
			<span>{t('certificates_layout_label')}</span>
			<select bind:value={layoutMode}>
				<option value="standard">{t('certificates_layout_standard')}</option>
				<option value="overprint">{t('certificates_layout_overprint')}</option>
			</select>
		</label>
		{#if isOverprint}
			<label class="field">
				<span>{t('certificates_offset_top_label')}</span>
				<input type="number" min="-60" max="120" step="1" bind:value={offsetTopMm} />
			</label>
			<label class="field">
				<span>{t('certificates_offset_left_label')}</span>
				<input type="number" min="-50" max="50" step="1" bind:value={offsetLeftMm} />
			</label>
		{:else}
			<label class="field">
				<span>{t('certificates_federation_label')}</span>
				<input
					type="text"
					placeholder={t('certificates_federation_placeholder')}
					bind:value={federation}
				/>
			</label>
			<label class="field">
				<span>{t('certificates_signatory_left_label')}</span>
				<input type="text" bind:value={leftSignatory} />
			</label>
			<label class="field">
				<span>{t('certificates_signatory_right_label')}</span>
				<input type="text" bind:value={rightSignatory} />
			</label>
		{/if}
	</div>

	<div
		data-part="certificates"
		class="cert-sheets"
		class:overprint={isOverprint}
		style={overprintStyle}
	>
		{#each items as item (item.key)}
			<article class="cert-sheet">
				<div class="cert-frame">
					{#if !isOverprint}
						<header class="cert-top">
							{#if federation.trim()}
								<p class="cert-federation">{federation.trim()}</p>
							{/if}
							<p class="cert-kicker">{t('certificates_document_title')}</p>
							<h4 class="cert-comp">{competitionName}</h4>
							<p class="cert-event">{eventTitle}</p>
						</header>
					{:else}
						<header class="cert-top overprint-top">
							<p class="cert-event">{competitionName} · {eventTitle}</p>
						</header>
					{/if}

					<div class="cert-body">
						<p class="cert-place">{t('certificates_place_line', { value1: String(item.place) })}</p>
						<p class="cert-recipient">{item.recipient}</p>
						{#if item.team}
							<p class="cert-team">{item.team}</p>
						{/if}
						{#if item.club && item.club !== item.team}
							<p class="cert-club">{item.club}</p>
						{/if}
					</div>

					<footer class="cert-foot">
						{#if venueDate}
							<p class="cert-venue">{venueDate}</p>
						{/if}
						{#if !isOverprint && (leftSignatory.trim() || rightSignatory.trim())}
							<div class="cert-signatures">
								<div class="cert-sig">
									<span class="cert-line"></span>
									<span>{leftSignatory.trim()}</span>
								</div>
								<div class="cert-sig">
									<span class="cert-line"></span>
									<span>{rightSignatory.trim()}</span>
								</div>
							</div>
						{/if}
					</footer>
				</div>
			</article>
		{/each}
	</div>
</section>

<style>
	.cert-panel {
		margin-top: var(--space-4);
		padding: var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.cert-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}
	.cert-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2);
	}
	.cert-head h3 {
		margin: 0;
		font-size: var(--text-lg);
	}
	.cert-count {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.cert-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.cert-controls {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}
	.field {
		display: grid;
		gap: 0.25rem;
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.field input,
	.field select {
		min-height: var(--target);
		font-size: var(--text-sm);
		color: var(--ink);
		background: var(--paper);
	}
	.cert-sheets {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
		gap: var(--space-3);
	}
	.cert-sheet {
		background: var(--paper);
		color: var(--ink);
		border: 1px solid var(--rule);
		padding: 1.25rem;
		aspect-ratio: 210 / 297;
		display: flex;
	}
	.cert-frame {
		flex: 1;
		border: 2px solid var(--ink);
		outline: 1px solid var(--rule);
		outline-offset: -6px;
		padding: 1.6rem 1.4rem;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		text-align: center;
	}
	.overprint .cert-frame {
		border: 1px dashed var(--rule);
		outline: 0;
		justify-content: center;
		gap: 0.85rem;
		transform: translate(
			calc(var(--cert-offset-x, 0mm) * 0.35),
			calc(var(--cert-offset-y, 0mm) * 0.35)
		);
	}
	.cert-top p,
	.cert-top h4,
	.cert-body p,
	.cert-foot p {
		margin: 0;
	}
	.overprint-top .cert-event {
		font-weight: 600;
		color: var(--ink);
	}
	.cert-federation {
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--ink-soft);
		margin-bottom: 0.55rem;
	}
	.cert-kicker {
		font-family: var(--font-display);
		font-size: 1.45rem;
		font-weight: 700;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--ink);
		margin-bottom: 0.5rem;
	}
	.cert-comp {
		font-size: 0.96rem;
		font-weight: 700;
		color: var(--ink);
	}
	.cert-event {
		font-size: 0.85rem;
		color: var(--ink-soft);
		margin-top: 0.2rem;
	}
	.cert-body {
		display: grid;
		gap: 0.45rem;
		padding-block: 1rem;
	}
	.cert-place {
		font-family: var(--font-display);
		font-size: 1.35rem;
		font-weight: 700;
		color: var(--accent);
	}
	.cert-recipient {
		font-family: var(--font-display);
		font-size: 1.45rem;
		font-weight: 700;
		line-height: 1.2;
		color: var(--ink);
	}
	.cert-team {
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--ink);
	}
	.cert-club {
		font-size: 0.84rem;
		color: var(--ink-soft);
	}
	.cert-venue {
		font-size: 0.78rem;
		color: var(--ink-soft);
		margin-bottom: 1.1rem;
	}
	.overprint .cert-venue {
		margin-bottom: 0;
	}
	.cert-signatures {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1.5rem;
		padding-inline: 0.5rem;
	}
	.cert-sig {
		display: grid;
		gap: 0.3rem;
		font-size: 0.7rem;
		color: var(--ink-soft);
	}
	.cert-line {
		display: block;
		border-bottom: 1px solid var(--ink-soft);
		height: 1.4rem;
	}

	@media print {
		.cert-panel {
			margin: 0;
			padding: 0;
			border: 0;
			background: none;
		}
		.cert-sheets {
			display: block;
		}
		.cert-sheet {
			width: 100%;
			height: 252mm;
			min-height: 252mm;
			aspect-ratio: auto;
			border: 0;
			padding: 0;
			box-sizing: border-box;
			break-after: page;
			page-break-after: always;
		}
		.cert-sheet:last-child {
			break-after: auto;
			page-break-after: auto;
		}
		.cert-frame {
			height: 100%;
			box-sizing: border-box;
			padding: 18mm 18mm;
			border-width: 2.5px;
			outline-offset: -8px;
		}
		.overprint .cert-frame {
			border: 0;
			outline: 0;
			background: transparent;
			transform: translate(var(--cert-offset-x, 0mm), var(--cert-offset-y, 0mm));
		}
		.cert-federation {
			font-size: 11pt;
			margin-bottom: 6mm;
		}
		.cert-kicker {
			font-size: 28pt;
			margin-bottom: 6mm;
		}
		.cert-comp {
			font-size: 16pt;
		}
		.cert-event {
			font-size: 13pt;
			margin-top: 2mm;
		}
		.cert-place {
			font-size: 24pt;
			color: var(--ink);
		}
		.cert-recipient {
			font-size: 28pt;
			margin-top: 4mm;
		}
		.cert-team {
			font-size: 14pt;
			margin-top: 3mm;
		}
		.cert-club {
			font-size: 12pt;
			margin-top: 2mm;
		}
		.cert-venue {
			font-size: 11pt;
			margin-bottom: 16mm;
		}
		.overprint .cert-venue {
			margin-bottom: 0;
		}
		.cert-signatures {
			gap: 24mm;
			padding-inline: 8mm;
		}
		.cert-sig {
			font-size: 10pt;
		}
		.cert-line {
			height: 12mm;
		}
	}
</style>
