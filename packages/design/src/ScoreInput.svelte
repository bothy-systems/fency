<script lang="ts">
	import { tick } from 'svelte';
	/** Place inside a fencer's label. The enclosing form owns score validation and submission. */
	let {
		name,
		value,
		max,
		disabled,
		invalidMessage,
		oncancel,
		compact = false
	}: {
		name: string;
		value: string | number;
		max?: number;
		disabled?: boolean;
		invalidMessage: string;
		oncancel: (form: HTMLFormElement) => void;
		compact?: boolean;
	} = $props();
	function protect(input: HTMLInputElement) {
		function wheel(event: WheelEvent) {
			if (document.activeElement === input && !event.ctrlKey) event.preventDefault();
		}
		input.addEventListener('wheel', wheel, { passive: false });
		return { destroy: () => input.removeEventListener('wheel', wheel) };
	}
	function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		const field = event.currentTarget;
		if (event.isComposing || event.defaultPrevented) return;
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault();
		if (event.key === 'Escape' && field.form) {
			event.preventDefault();
			event.stopPropagation();
			field.setCustomValidity('');
			const form = field.form;
			oncancel(form);
			// A cleared pair starts from its first side. A cancelled correction stays on the edited side.
			void tick().then(() => {
				if (document.activeElement !== field) return;
				const inputs = form.querySelectorAll<HTMLInputElement>('input.score-input:enabled');
				const next = [...inputs].every((input) => !input.value) ? inputs[0] : field;
				next?.focus();
				next?.select();
			});
		}
	}
	// Prevent browsers silently turning malformed text such as 1e1 or 1-2 into a score.
	// After a bad keystroke require a deletion or cancellation before accepting more digits.
	function digits(event: Event, data: string | null | undefined) {
		const field = event.currentTarget as HTMLInputElement;
		if (data == null || (!field.validity.customError && /^[0-9]+$/.test(data))) return;
		event.preventDefault();
		field.setCustomValidity(invalidMessage);
		field.reportValidity();
	}
</script>

<input
	use:protect
	onkeydown={key}
	onblur={({ currentTarget: field }) => {
		if (field.validity.customError && field.form) {
			field.setCustomValidity('');
			oncancel(field.form);
		}
	}}
	oninput={({ currentTarget: field }) => {
		field.setCustomValidity('');
	}}
	onpaste={(event) => digits(event, event.clipboardData?.getData('text/plain'))}
	onbeforeinput={(event) => digits(event, event.data)}
	class="score-input"
	class:compact
	{name}
	type="number"
	min="0"
	{max}
	inputmode="numeric"
	{disabled}
	{value}
/>

<style>
	input.score-input {
		flex: none;
		width: 3.2rem;
		min-height: max(var(--target), 2.75rem);
		padding: 0.1em 0.3em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	input.compact {
		width: 2.75rem;
		font-weight: 600;
	}
	@media screen {
		input.score-input {
			appearance: textfield;
			scroll-margin-block: min(23vh, 10rem);
			border: 1px solid var(--control-border);
		}
		input::-webkit-inner-spin-button,
		input::-webkit-outer-spin-button {
			appearance: none;
		}
	}
	@media print {
		input.score-input {
			border: 0;
		}
	}
</style>
