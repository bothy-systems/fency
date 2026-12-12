<script lang="ts">
	import Icon from './Icon.svelte';

	let {
		label,
		subject,
		description,
		mac,
		onclick
	}: {
		label: string;
		subject: string;
		description: string;
		mac: boolean;
		onclick: () => void;
	} = $props();
</script>

<div class="undo-action">
	<span class="subject" title={description} aria-hidden="true" dir="auto">{subject}</span>
	<button
		type="button"
		class="button quiet compact"
		title={description}
		aria-label={description}
		aria-keyshortcuts={mac ? 'Meta+Z' : 'Control+Z'}
		{onclick}
	>
		<Icon name="undo" size={16} />
		<span>{label}</span>
		<kbd aria-hidden="true" dir="ltr">{mac ? '⌘Z' : 'Ctrl+Z'}</kbd>
	</button>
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
	}
	@media (pointer: coarse) {
		kbd {
			display: none;
		}
	}
</style>
