<script lang="ts">
	import type { Snippet } from 'svelte';
	/** Native checkboxes with row and column shortcuts. Unavailable cells never enter the selection. */
	type Axis = { value: string; label: string };
	let {
		label,
		rows,
		columns,
		cells,
		selected = $bindable(),
		unavailable,
		rowLabel,
		previewHeader,
		previewRow
	}: {
		label: string;
		rows: Axis[];
		columns: Axis[];
		cells: { row: string; column: string; value: string; label: string; disabled: boolean }[];
		selected: string[];
		unavailable: string;
		rowLabel?: string;
		previewHeader?: Snippet;
		previewRow?: Snippet<[row: string | null]>;
	} = $props();
	let width = $state(0);
	// A compact preview below the grid keeps touch targets stationary as names wrap.
	const inline = $derived(width >= 640);
	function enabled(axis: 'row' | 'column', key: string) {
		return cells.filter((cell) => cell[axis] === key && !cell.disabled).map((cell) => cell.value);
	}
	function toggle(keys: string[]) {
		selected = keys.every((key) => selected.includes(key))
			? selected.filter((key) => !keys.includes(key))
			: [...new Set([...selected, ...keys])];
	}
</script>

{#snippet shortcut(item: Axis, keys: string[])}
	<button
		type="button"
		class="link-button"
		disabled={!keys.length}
		aria-pressed={keys.length && keys.every((k) => selected.includes(k))
			? true
			: keys.some((k) => selected.includes(k))
				? 'mixed'
				: false}
		onclick={() => toggle(keys)}>{item.label}</button
	>
{/snippet}
<div class="matrix" bind:clientWidth={width}>
	<table aria-label={label}>
		<thead
			><tr
				><th scope="col" class="corner">{rowLabel ?? ''}</th>
				{#each columns as column (column.value)}
					<th scope="col">{@render shortcut(column, enabled('column', column.value))}</th>
				{/each}
				{#if inline && previewHeader && previewRow}<th scope="col" class="summary"
						>{@render previewHeader()}</th
					>{/if}
			</tr></thead
		>
		<tbody>
			{#each rows as row (row.value)}
				<tr
					><th scope="row">{@render shortcut(row, enabled('row', row.value))}</th>
					{#each columns as column (column.value)}
						{@const cell = cells.find((c) => c.row === row.value && c.column === column.value)}
						<td class:chosen={cell && !cell.disabled && selected.includes(cell.value)}>
							{#if cell?.disabled}<span class="hint" title={cell.label}>{unavailable}</span>
							{:else if cell}<label
									><input
										type="checkbox"
										aria-label={cell.label}
										value={cell.value}
										bind:group={selected}
									/></label
								>
							{:else}–{/if}
						</td>
					{/each}{#if inline && previewHeader && previewRow}<td class="summary"
							>{@render previewRow(row.value)}</td
						>{/if}</tr
				>
			{/each}
		</tbody>
	</table>
	{#if !inline && previewHeader && previewRow}
		<div class="stacked">{@render previewHeader()}{@render previewRow(null)}</div>
	{/if}
</div>

<style>
	.matrix {
		min-width: 0;
		container-type: inline-size;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--text-sm);
	}
	th,
	td {
		text-align: center;
		vertical-align: middle;
		border-bottom: 1px solid var(--rule);
		padding: 0;
		overflow-wrap: anywhere;
	}
	.summary {
		box-sizing: border-box;
		width: 45%;
		text-align: start;
		padding: var(--space-1) 0 var(--space-1) var(--space-3);
		border-inline-start: 1px solid var(--rule);
		color: var(--ink);
	}
	.corner {
		color: var(--ink-soft);
		font-weight: 600;
	}
	.stacked {
		margin-top: var(--space-2);
		display: grid;
		gap: var(--space-1);
	}
	.corner,
	th[scope='row'] {
		text-align: start;
	}
	button,
	label {
		display: flex;
		width: 100%;
		min-height: 2.75rem;
		padding-inline: var(--space-0);
		align-items: center;
		justify-content: center;
		white-space: normal;
		overflow-wrap: anywhere;
		cursor: pointer;
		font: inherit;
	}
	th[scope='row'] button {
		justify-content: start;
		padding-inline-start: 0;
	}
	@container (max-width: 18rem) {
		th button {
			padding-inline: 0;
		}
		table {
			font-size: 0.75rem;
		}
	}
	td .hint {
		display: block;
		line-height: 1.25;
	}
	label {
		margin: 0;
	}
	button:focus-visible {
		outline-offset: -3px;
	}
	input {
		margin: 0;
		cursor: pointer;
	}
	.chosen {
		background: var(--accent-soft);
	}
	button:disabled {
		text-decoration: none;
		color: var(--ink-soft);
		cursor: default;
	}
</style>
