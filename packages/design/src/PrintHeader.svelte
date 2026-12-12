<script lang="ts">
	// Standardized print-only letterhead for organizer sheets (pools, rankings, tableaux, slips,
	// team match sheets, check-in lists, and timetables). Hidden on screen via .print-only.
	import QrCode from './QrCode.svelte';

	let {
		title,
		eyebrow = '',
		meta = '',
		qrUrl = '',
		qrLabel = ''
	}: {
		title: string;
		eyebrow?: string;
		meta?: string;
		qrUrl?: string;
		qrLabel?: string;
	} = $props();
</script>

<header class="print-header print-only">
	<div class="print-head-copy">
		{#if eyebrow}<p class="print-eyebrow">{eyebrow}</p>{/if}
		<h2 class="print-title">{title}</h2>
		{#if meta}<p class="print-meta">{meta}</p>{/if}
	</div>
	{#if qrUrl}
		<div class="print-qr">
			<QrCode value={qrUrl} label={qrLabel || title} size={56} />
		</div>
	{/if}
</header>

<style>
	.print-header {
		margin-bottom: 10pt;
		padding-bottom: 6pt;
		border-bottom: 1.5pt solid #000;
	}
	@media print {
		.print-header {
			display: flex;
			align-items: flex-end;
			justify-content: space-between;
			gap: 12pt;
		}
	}
	.print-head-copy {
		min-width: 0;
	}
	.print-eyebrow {
		margin: 0 0 2pt;
		max-width: none;
		font-size: 8.5pt;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #333;
	}
	.print-title {
		margin: 0;
		font-size: 15pt;
		line-height: 1.15;
		color: #000;
	}
	.print-meta {
		margin: 2pt 0 0;
		max-width: none;
		font-size: 8.5pt;
		color: #333;
	}
	.print-qr {
		flex-shrink: 0;
	}
</style>
