<script lang="ts">
	import { onDestroy } from 'svelte';
	import Modal from './Modal.svelte';
	let { cancel, confirm }: { cancel: string; confirm: string } = $props();
	let review = $state<{ title: string; lines: string[] }>();
	let resolve: ((result: boolean) => void) | undefined;
	function finish(result = false) {
		review = undefined;
		resolve?.(result);
		resolve = undefined;
	}
	export function ask(title: string, lines: string[]): Promise<boolean> {
		if (resolve) return Promise.resolve(false);
		review = { title, lines };
		return new Promise<boolean>((done) => {
			resolve = done;
		});
	}
	onDestroy(() => finish());
</script>

{#if review}
	<Modal title={review.title} closeLabel={cancel} maxWidth="34rem" onclose={() => finish()}>
		{#each review.lines as line, i (i)}<p>{line}</p>{/each}
		<div class="actions">
			<button type="button" class="button quiet" onclick={() => finish()}>{cancel}</button>
			<button type="button" class="button" onclick={() => finish(true)}>{confirm}</button>
		</div>
	</Modal>
{/if}

<style>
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
