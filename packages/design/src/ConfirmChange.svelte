<script module lang="ts">
	export type ChangeLine =
		| string
		| { heading: string; rows: { label: string; before: string; after: string }[] };
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import Modal from './Modal.svelte';
	let {
		cancel,
		confirm,
		destructive = false,
		eyebrow = ''
	}: { cancel: string; confirm: string; destructive?: boolean; eyebrow?: string } = $props();
	let review = $state<{ title: string; lines: ChangeLine[] }>();
	let resolve: ((result: boolean) => void) | undefined;
	function finish(result = false) {
		review = undefined;
		resolve?.(result);
		resolve = undefined;
	}
	export function ask(title: string, lines: ChangeLine[]): Promise<boolean> {
		if (resolve) return Promise.resolve(false);
		review = { title, lines };
		return new Promise<boolean>((done) => {
			resolve = done;
		});
	}
	onDestroy(() => finish());
</script>

{#if review}
	<Modal
		title={review.title}
		{eyebrow}
		showClose={!eyebrow}
		closeLabel={cancel}
		maxWidth="34rem"
		onclose={() => finish()}
	>
		{#each review.lines as line, i (i)}
			{#if typeof line === 'string'}
				<p>{line}</p>
			{:else}
				<div class="comparison">
					{#if line.heading}<h3>{line.heading}</h3>{/if}
					{#snippet row(item: { label: string; before: string; after: string })}
						<div class="change">
							<span>{item.label}</span><span>{item.before}</span><span>→</span><strong
								>{item.after}</strong
							>
						</div>
					{/snippet}
					{#each line.rows.slice(0, 4) as item, j (j)}{@render row(item)}{/each}
					{#if line.rows.length > 4}
						<details>
							<summary>+{line.rows.length - 4}</summary>
							{#each line.rows.slice(4) as item, j (j)}{@render row(item)}{/each}
						</details>
					{/if}
				</div>
			{/if}
		{/each}
		<div class="actions">
			<button type="button" class="button" class:quiet={!destructive} onclick={() => finish()}
				>{cancel}</button
			>
			<button
				type="button"
				class={destructive ? 'link-button danger' : 'button'}
				onclick={() => finish(true)}>{confirm}</button
			>
		</div>
	</Modal>
{/if}

<style>
	.comparison {
		margin-bottom: var(--space-3);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.comparison h3 {
		font-size: inherit;
		margin: 0 0 var(--space-1);
	}
	.change {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) auto minmax(0, 1fr);
		gap: var(--space-2);
		padding: var(--space-1) 0;
		border-bottom: 1px solid var(--rule);
		align-items: baseline;
	}
	.change span:nth-child(2) {
		text-align: right;
		color: var(--ink-soft);
	}
	summary {
		cursor: pointer;
		color: var(--accent);
		padding-top: var(--space-1);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}
	p {
		overflow-wrap: anywhere;
		font-variant-numeric: tabular-nums;
		margin-block: 0 var(--space-2);
	}
</style>
