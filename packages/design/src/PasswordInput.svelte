<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	/**
	 * Password input with a progressively enhanced show/hide toggle.
	 * Works as a plain `<input type="password">` without JS, and reveals the toggle once hydrated.
	 */
	let {
		value = $bindable(''),
		showLabel = 'Show',
		hideLabel = 'Hide',
		inputEl = $bindable<HTMLInputElement | null>(null),
		...rest
	}: Omit<HTMLInputAttributes, 'type' | 'value'> & {
		value?: string;
		showLabel?: string;
		hideLabel?: string;
		inputEl?: HTMLInputElement | null;
	} = $props();

	let visible = $state(false);
	let hydrated = $state(false);

	$effect(() => {
		hydrated = true;
	});
</script>

<div class="password-input">
	<input bind:this={inputEl} bind:value type={visible ? 'text' : 'password'} {...rest} />
	{#if hydrated}
		<button
			type="button"
			class="password-toggle"
			aria-pressed={visible}
			onclick={() => (visible = !visible)}
		>
			{visible ? hideLabel : showLabel}
		</button>
	{/if}
</div>

<style>
	.password-input {
		display: flex;
		align-items: stretch;
		width: 100%;
		min-width: 0;
		background: var(--card);
		border: 2px solid var(--input-border);
		border-radius: var(--radius-sm);
	}
	.password-input:has(:focus-visible) {
		outline: 3px solid var(--focus);
		outline-offset: 0;
	}
	.password-input:has([aria-invalid='true']) {
		border-color: var(--bad);
		box-shadow: 0 0 0 3px var(--bad-ring);
	}
	.password-input > input {
		flex: 1 1 8rem;
		width: 0;
		min-width: 0;
		margin: 0;
		border: 0;
		border-radius: 0;
		box-shadow: none;
		background: transparent;
	}
	.password-input > input:focus-visible {
		outline: 2px solid var(--ink);
		outline-offset: -3px;
	}
	.password-toggle {
		flex: 0 0 auto;
		padding: 0 0.75rem;
		min-height: var(--target);
		font: 600 var(--text-sm) / 1 var(--font-body);
		color: var(--ink-soft);
		background: transparent;
		border: 0;
		border-inline-start: 1px solid var(--rule);
		cursor: pointer;
	}
	.password-toggle:hover {
		color: var(--ink);
		background: var(--surface);
	}
	.password-toggle:focus-visible {
		background: var(--focus);
		color: var(--ink);
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}
</style>
