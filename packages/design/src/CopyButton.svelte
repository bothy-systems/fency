<script lang="ts">
	/** Copy-to-clipboard button with timed confirmation state and polite live announcement. */
	let {
		value,
		label,
		copiedLabel,
		variant = 'quiet',
		compact = false,
		duration = 2000,
		ariaLabel,
		onfailure,
		class: className = ''
	}: {
		value: string;
		label: string;
		copiedLabel: string;
		variant?: 'primary' | 'quiet';
		compact?: boolean;
		duration?: number;
		ariaLabel?: string;
		onfailure?: () => void;
		class?: string;
	} = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => () => {
		if (timer !== undefined) clearTimeout(timer);
	});

	async function copy() {
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			if (timer !== undefined) clearTimeout(timer);
			timer = setTimeout(() => {
				copied = false;
			}, duration);
		} catch {
			copied = false;
			onfailure?.();
		}
	}
</script>

<button
	type="button"
	class={['button', variant === 'quiet' && 'quiet', compact && 'compact', 'copy-button', className]}
	data-copied={copied || undefined}
	aria-label={ariaLabel}
	onclick={copy}
>
	{copied ? copiedLabel : label}
</button>
<span class="sr-only" aria-live="polite" aria-atomic="true">{copied ? copiedLabel : ''}</span>

<style>
	.copy-button[data-copied='true'].quiet {
		color: var(--good);
		background: var(--mint-soft);
		border-color: var(--accent-border);
	}
</style>
