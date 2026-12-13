<script lang="ts">
	import Icon from './Icon.svelte';

	let {
		label,
		subject,
		description,
		mac,
		onclick,
		redo
	}: {
		label: string;
		subject: string;
		description: string;
		mac: boolean;
		onclick?: () => void;
		redo?: { label: string; description: string; run: () => void };
	} = $props();
</script>

<div class="undo-action" class:paired={!!onclick && !!redo}>
	<span
		class="subject"
		title={onclick ? description : redo?.description}
		aria-hidden="true"
		dir="auto">{subject}</span
	>
	{#if onclick}
		<button
			type="button"
			class="button quiet compact"
			title={description}
			aria-label={description}
			aria-keyshortcuts={mac ? 'Meta+Z' : 'Control+Z'}
			{onclick}
		>
			<Icon name="undo" size={16} />
			<span class="verb">{label}</span>
			<kbd aria-hidden="true" dir="ltr">{mac ? '⌘Z' : 'Ctrl+Z'}</kbd>
		</button>
	{/if}
	{#if redo}
		<button
			type="button"
			class="button quiet compact"
			title={redo.description}
			aria-label={redo.description}
			aria-keyshortcuts={mac ? 'Meta+Shift+Z' : 'Control+Shift+Z Control+Y'}
			onclick={redo.run}
		>
			<Icon name="redo" size={16} />
			{#if !onclick}<span class="verb">{redo.label}</span><kbd aria-hidden="true" dir="ltr"
					>{mac ? '⇧⌘Z' : 'Ctrl+Shift+Z'}</kbd
				>{/if}
		</button>
	{/if}
</div>

<style>
	.undo-action {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		min-width: 0;
		container-type: inline-size;
		font-size: var(--text-sm);
		line-height: 1.25;
	}
	.paired {
		gap: var(--space-1);
	}
	.subject {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-soft);
	}
	.subject::first-letter {
		text-transform: uppercase;
	}
	.button.compact {
		flex: none;
		font-size: inherit;
		line-height: inherit;
		white-space: nowrap;
		min-height: var(--target);
	}
	kbd {
		border-inline-start: 1px solid var(--rule);
		padding-inline-start: var(--space-1);
		margin-inline-start: var(--space-0);
		font: inherit;
		font-weight: 500;
		color: var(--ink-soft);
	}
	@container (max-width: 21rem) {
		kbd {
			display: none;
		}
	}
	@container (max-width: 14rem) {
		.subject {
			display: none;
		}
		.button.compact {
			padding-inline: var(--space-1);
		}
	}
	@container (max-width: 9rem) {
		.verb {
			display: none;
		}
		.paired .button.compact {
			width: calc(50% - var(--space-1) / 2);
			padding-inline: 0;
			justify-content: center;
		}
	}
	@media (pointer: coarse) {
		kbd {
			display: none;
		}
	}
</style>
