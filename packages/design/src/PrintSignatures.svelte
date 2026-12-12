<script lang="ts">
	// Print-only verification signature lines for pool sheets and team relay match sheets.
	let {
		lines
	}: {
		lines: string[];
	} = $props();
</script>

<footer class="print-signatures print-only">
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
		border-top: 0.75pt solid #888;
		break-inside: avoid;
	}
	@media print {
		.print-signatures {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(140pt, 1fr));
			gap: 10pt 18pt;
		}
	}
	.sig-slot {
		display: flex;
		align-items: baseline;
		gap: 6pt;
		font-size: 8.5pt;
		color: #000;
	}
	.sig-label {
		white-space: nowrap;
	}
	.sig-line {
		flex: 1;
		min-width: 70pt;
		border-bottom: 0.75pt solid #000;
		height: 1.1em;
	}
</style>
