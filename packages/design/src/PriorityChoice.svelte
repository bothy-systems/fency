<script lang="ts">
	let {
		prompt,
		names,
		onpick
	}: {
		prompt: string;
		names: [string, string];
		onpick: (index: 0 | 1) => void;
	} = $props();
</script>

<!-- The prompt receives score-entry focus. Neither fencer wins by default. -->
<div class="ask priority-choice no-print" role="group" tabindex="-1" aria-label={prompt}>
	<span>{prompt}</span>
	<button type="button" class="button quiet" onclick={() => onpick(0)}>{names[0]}</button>
	<button type="button" class="button quiet" onclick={() => onpick(1)}>{names[1]}</button>
</div>

<style>
	.priority-choice {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-1);
		padding: var(--space-1);
		font-size: var(--text-sm);
		text-align: center;
	}
	span {
		grid-column: 1/-1;
	}
	.priority-choice .button {
		min-width: 0;
		font-size: inherit;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.priority-choice:focus-visible {
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}
</style>
