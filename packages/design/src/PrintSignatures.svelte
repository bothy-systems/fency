<script lang="ts">
	// Print-only verification signature lines for pool sheets and team relay match sheets.
	let {
		lines,
		fullWidthLast = false
	}: {
		lines: string[];
		fullWidthLast?: boolean;
	} = $props();
</script>

<footer
	class="print-signatures print-only"
	class:wide-last={fullWidthLast}
	class:multi={!fullWidthLast && lines.length > 1}
>
	{#each lines as label, index (index)}
		<div class="sig-slot">
			<span class="sig-label">{label}</span>
			<span class="sig-line" aria-hidden="true"></span>
		</div>
	{/each}
</footer>

<style>
	.print-signatures {
		margin-top: 14pt;
		padding-top: 8pt;
		border-top: 0.75pt solid var(--ink-soft);
		break-inside: avoid;
	}
	@media print {
		.print-signatures {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(120pt, 1fr));
			gap: 10pt 16pt;
		}
		.print-signatures.wide-last {
			grid-template-columns: 1fr;
			gap: 12pt;
		}
		.print-signatures.multi .sig-slot {
			flex-direction: column-reverse;
			align-items: stretch;
			gap: 3pt;
			font-size: 7.8pt;
		}
		.print-signatures.multi .sig-line {
			flex: 0 0 auto;
			height: 16pt;
			min-width: 0;
		}
	}
	.sig-slot {
		display: flex;
		align-items: baseline;
		gap: 6pt;
		min-width: 0;
		font-size: 8.5pt;
		color: var(--ink);
	}
	.sig-label {
		flex-shrink: 1;
		min-width: 0;
		overflow-wrap: break-word;
	}
	.sig-line {
		flex: 1 0 42pt;
		min-width: 42pt;
		border-bottom: 0.75pt solid #000;
		height: 1.1em;
	}
</style>
