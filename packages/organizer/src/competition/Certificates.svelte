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
	let offsetLeftMm = $state(0);
	let yEventMm = $state(78);
	let yPlaceMm = $state(114);
	let yNameMm = $state(136);
	let yDateMm = $state(202);
	let federation = $state('');
	let leftSignatory = $state(t('certificates_signatory_left_default'));
	let rightSignatory = $state(t('certificates_signatory_right_default'));
	let customDateLine = $state<string | null>(null);

	const cutoff = $derived(topN === 'all' ? null : Number(topN));
	const items = $derived(buildCertificates(results, { topN: cutoff, isTeam, log, eventId }));
	const defaultVenueDate = $derived([venue, dateLabel].filter(Boolean).join(' · '));
	const venueDate = $derived((customDateLine ?? defaultVenueDate).trim());
	const isOverprint = $derived(layoutMode === 'overprint');
	const mm = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);
	const overprintStyle = $derived(
		[
			`--cert-x:${mm(offsetLeftMm, 0)}mm`,
			`--cert-y-event:${mm(yEventMm, 78)}mm`,
			`--cert-y-place:${mm(yPlaceMm, 114)}mm`,
			`--cert-y-name:${mm(yNameMm, 136)}mm`,
			`--cert-y-date:${mm(yDateMm, 202)}mm`,
			`--cert-pct-event:${((mm(yEventMm, 78) / 297) * 100).toFixed(2)}%`,
			`--cert-pct-place:${((mm(yPlaceMm, 114) / 297) * 100).toFixed(2)}%`,
			`--cert-pct-name:${((mm(yNameMm, 136) / 297) * 100).toFixed(2)}%`,
			`--cert-pct-date:${((mm(yDateMm, 202) / 297) * 100).toFixed(2)}%`,
			`--cert-pct-x:${((mm(offsetLeftMm, 0) / 210) * 100).toFixed(2)}%`
		].join(';')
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
		<label class="field">
			<span>{t('certificates_date_label')}</span>
			<input
				type="text"
				value={customDateLine ?? defaultVenueDate}
				oninput={(e) => (customDateLine = e.currentTarget.value)}
			/>
		</label>
		{#if isOverprint}
			<label class="field">
				<span>{t('certificates_y_event_label')}</span>
				<input type="number" min="15" max="240" step="1" bind:value={yEventMm} />
			</label>
			<label class="field">
				<span>{t('certificates_y_place_label')}</span>
				<input type="number" min="20" max="250" step="1" bind:value={yPlaceMm} />
			</label>
			<label class="field">
				<span>{t('certificates_y_name_label')}</span>
				<input type="number" min="25" max="260" step="1" bind:value={yNameMm} />
			</label>
			<label class="field">
				<span>{t('certificates_y_date_label')}</span>
				<input type="number" min="40" max="275" step="1" bind:value={yDateMm} />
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
						<div class="cert-body">
							<p class="cert-place">
								{t('certificates_place_line', { value1: String(item.place) })}
							</p>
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
							{#if leftSignatory.trim() || rightSignatory.trim()}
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
					{:else}
						<p class="ov-zone ov-event">{competitionName} · {eventTitle}</p>
						<p class="ov-zone ov-place">
							{t('certificates_place_line', { value1: String(item.place) })}
						</p>
						<div class="ov-zone ov-name">
							<p class="cert-recipient">{item.recipient}</p>
							{#if item.team}
								<p class="cert-team">{item.team}</p>
							{/if}
							{#if item.club && item.club !== item.team}
								<p class="cert-club">{item.club}</p>
							{/if}
						</div>
						{#if venueDate}
							<p class="ov-zone ov-date">{venueDate}</p>
						{/if}
					{/if}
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
		grid-template-columns: repeat(auto-fit, minmax(14.5rem, 1fr));
		gap: var(--space-2) var(--space-3);
		margin-bottom: var(--space-3);
	}
	.field {
		display: grid;
		align-content: end;
		gap: 0.25rem;
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.field input,
	.field select {
		width: 100%;
		min-height: var(--target);
		font-size: var(--text-sm);
		color: var(--ink);
		background-color: var(--paper);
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
	.overprint .cert-sheet {
		padding: 0;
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
		position: relative;
		border: 1px dashed var(--rule);
		outline: 0;
		padding: 0;
		display: block;
	}
	.ov-zone {
		position: absolute;
		left: 8%;
		right: 8%;
		margin: 0;
		text-align: center;
		transform: translateX(var(--cert-pct-x, 0%));
	}
	.ov-event {
		top: var(--cert-pct-event, 26%);
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--ink);
	}
	.ov-place {
		top: var(--cert-pct-place, 38%);
		font-family: var(--font-display);
		font-size: 1.35rem;
		font-weight: 700;
		color: var(--ink);
	}
	.ov-name {
		top: var(--cert-pct-name, 46%);
		display: grid;
		gap: 0.25rem;
	}
	.ov-name p {
		margin: 0;
	}
	.ov-date {
		top: var(--cert-pct-date, 68%);
		font-size: 0.78rem;
		color: var(--ink-soft);
	}
	.cert-top p,
	.cert-top h4,
	.cert-body p,
	.cert-foot p {
		margin: 0;
	}
	.cert-federation {
		font-size: 0.78rem;
		font-weight: 700;
		letter-spacing: 0.05em;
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
		color: var(--ink);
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
	.cert-signatures {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
		padding-inline: 0;
	}
	.cert-sig {
		display: grid;
		gap: 0.3rem;
		font-size: 0.64rem;
		color: var(--ink-soft);
	}
	.cert-sig span:last-child {
		white-space: nowrap;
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
			padding: 0;
		}
		.ov-zone {
			left: 10mm;
			right: 10mm;
			transform: translateX(var(--cert-x, 0mm));
		}
		.ov-event {
			top: var(--cert-y-event, 78mm);
			font-size: 13pt;
		}
		.ov-place {
			top: var(--cert-y-place, 114mm);
			font-size: 24pt;
		}
		.ov-name {
			top: var(--cert-y-name, 136mm);
		}
		.ov-date {
			top: var(--cert-y-date, 202mm);
			font-size: 11pt;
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
		.cert-signatures {
			gap: 14mm;
			padding-inline: 4mm;
		}
		.cert-sig {
			font-size: 9.5pt;
			white-space: nowrap;
		}
		.cert-line {
			height: 12mm;
		}
	}
</style>
