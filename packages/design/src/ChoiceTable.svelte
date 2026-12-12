<script lang="ts">
	import Badge from './Badge.svelte';
	/** Compare numeric options with one native radio group. Each row follows the heading order. */
	let {
		name,
		label,
		columns,
		rows,
		value,
		onchange
	}: {
		name: string;
		label: string;
		columns: string[];
		rows: { value: string; label: string; cells: string[]; badge?: string }[];
		value: string;
		onchange: (value: string) => void;
	} = $props();
</script>

<div class="scroll">
	<table class="browse-table">
		<thead>
			<tr
				><th scope="col">{label}</th>
				{#each columns as column, i (i)}<th class="n" scope="col">{column}</th>{/each}</tr
			>
		</thead>
		<tbody>
			{#each rows as row (row.value)}
				<tr class:selected={row.value === value}>
					<th scope="row">
						<label>
							<input
								type="radio"
								{name}
								value={row.value}
								checked={row.value === value}
								onchange={() => onchange(row.value)}
							/>
							<span>{row.label}</span>
							{#if row.badge}<Badge tone="good">{row.badge}</Badge>{/if}
						</label>
					</th>
					{#each row.cells as cell, index (index)}<td class="n">{cell}</td>{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.scroll {
		container-type: inline-size;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
		margin: 0;
	}
	tbody tr {
		position: relative;
	}
	th,
	td {
		vertical-align: middle;
		text-align: left;
		padding: var(--space-1) var(--space-2);
	}
	.n {
		text-align: right;
	}
	th.n {
		white-space: normal;
	}
	td.n {
		white-space: nowrap;
	}
	tr.selected {
		background: var(--mint-soft);
	}
	label {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		gap: var(--space-1);
		cursor: pointer;
		min-height: 2rem;
	}
	label::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	input {
		position: relative;
		z-index: 1;
		margin: 0;
	}
	@container (max-width: 38rem) {
		th,
		td {
			padding: var(--space-1) 0.25rem;
			font-size: var(--text-xs);
		}
		label {
			grid-template-columns: auto 1fr;
			gap: 0.25rem;
		}
		label :global(.badge) {
			grid-column: 2;
			justify-self: start;
		}
	}
</style>
