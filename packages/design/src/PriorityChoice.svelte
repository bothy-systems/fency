<script lang="ts">
	let {
		prompt,
		names,
		onpick,
		oncancel
	}: {
		prompt: string;
		names: [string, string];
		onpick: (index: 0 | 1, prompt: HTMLElement) => void;
		oncancel: (prompt: HTMLElement) => void;
	} = $props();
	let group: HTMLDivElement;
	function navigate(event: KeyboardEvent) {
		if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			oncancel(group);
		} else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			group.querySelectorAll('button')[event.key === 'ArrowLeft' ? 0 : 1]?.focus();
		} else if (event.key === 'Enter' && event.repeat) event.preventDefault();
	}
</script>

<!-- The prompt receives score-entry focus. Neither fencer wins by default. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape and arrows operate the focused group and its buttons.) -->
<div
	bind:this={group}
	onkeydown={navigate}
	class="ask priority-choice no-print"
	role="group"
	tabindex="-1"
	aria-label={prompt}
>
	<span>{prompt}</span>
	<button type="button" class="button quiet" onclick={() => onpick(0, group)}>{names[0]}</button>
	<button type="button" class="button quiet" onclick={() => onpick(1, group)}>{names[1]}</button>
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
