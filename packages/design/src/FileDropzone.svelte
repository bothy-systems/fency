<script lang="ts">
	/**
	 * Drag-and-drop file dropzone paired with a native <input type="file"> for form and client flows.
	 */
	let {
		id,
		name,
		accept = '',
		multiple = false,
		required = false,
		fileName = '',
		regionLabel,
		inputLabel,
		buttonLabel,
		orLabel = '',
		hint = '',
		clearLabel = '',
		showDropzone,
		onfile,
		onfiles,
		onclear
	}: {
		id?: string;
		name?: string;
		accept?: string;
		multiple?: boolean;
		required?: boolean;
		fileName?: string;
		regionLabel: string;
		inputLabel?: string;
		buttonLabel: string;
		orLabel?: string;
		hint?: string;
		clearLabel?: string;
		showDropzone?: boolean;
		onfile?: (file: File) => unknown;
		onfiles?: (files: File[]) => unknown;
		onclear?: () => unknown;
	} = $props();

	import { tick } from 'svelte';

	let inputEl = $state<HTMLInputElement | null>(null);
	let clearBtn = $state<HTMLButtonElement | null>(null);
	let dragging = $state(false);
	const fallbackId = $props.id();
	const resolvedId = $derived(id ?? fallbackId);

	const dropzoneVisible = $derived(showDropzone ?? !fileName);

	export function open() {
		inputEl?.click();
	}

	async function notifyPicked(picked: File[]) {
		if (!picked.length) return;
		if (onfiles) {
			await onfiles(picked);
		} else if (onfile && picked[0]) {
			await onfile(picked[0]);
		}
	}

	async function handleChange(changed: Event) {
		const input = changed.currentTarget as HTMLInputElement;
		const picked = input.files ? Array.from(input.files) : [];
		if (!picked.length) {
			onclear?.();
			return;
		}
		await notifyPicked(multiple ? picked : picked.slice(0, 1));
		if (!name) input.value = '';
		await tick();
		clearBtn?.focus();
	}

	function handleDragOver(over: DragEvent) {
		over.preventDefault();
		dragging = true;
	}

	function handleDragLeave(left: DragEvent) {
		const next = left.relatedTarget;
		if (next instanceof Node && (left.currentTarget as HTMLElement).contains(next)) return;
		dragging = false;
	}

	async function handleDrop(dropped: DragEvent) {
		dropped.preventDefault();
		dragging = false;
		const raw = dropped.dataTransfer?.files ? Array.from(dropped.dataTransfer.files) : [];
		const picked = multiple ? raw : raw.slice(0, 1);
		if (!picked.length) return;
		if (name && inputEl && typeof DataTransfer !== 'undefined') {
			const transfer = new DataTransfer();
			for (const file of picked) transfer.items.add(file);
			inputEl.files = transfer.files;
		}
		await notifyPicked(picked);
		await tick();
		clearBtn?.focus();
	}

	async function clear() {
		if (inputEl) inputEl.value = '';
		onclear?.();
		await tick();
		inputEl?.focus();
	}
</script>

<div class="dropzone-host">
	<input
		bind:this={inputEl}
		id={resolvedId}
		{name}
		class="sr-only file-input"
		type="file"
		{multiple}
		tabindex={dropzoneVisible ? undefined : -1}
		aria-hidden={dropzoneVisible ? undefined : true}
		accept={accept || undefined}
		aria-label={inputLabel ?? regionLabel}
		required={required || undefined}
		onchange={handleChange}
	/>

	{#if dropzoneVisible}
		<div
			class="dropzone"
			class:dragging
			role="region"
			aria-label={regionLabel}
			ondragover={handleDragOver}
			ondragleave={handleDragLeave}
			ondrop={handleDrop}
		>
			<div class="drop-actions">
				<label class="button quiet file-trigger" for={resolvedId}>
					{buttonLabel}
				</label>
				{#if orLabel}
					<span class="drop-or">{orLabel}</span>
				{/if}
			</div>
			{#if hint}
				<p class="drop-hint">{hint}</p>
			{/if}
		</div>
	{:else if fileName}
		<div class="file-bar">
			<strong>{fileName}</strong>
			{#if onclear && clearLabel}
				<button bind:this={clearBtn} type="button" class="link-button clear-btn" onclick={clear}
					>{clearLabel}</button
				>
			{/if}
		</div>
	{/if}
</div>

<style>
	.dropzone-host {
		position: relative;
	}
	.dropzone {
		display: grid;
		gap: var(--space-1);
		justify-items: start;
		padding: var(--space-3);
		border: 1px dashed var(--control-border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		transition:
			border-color 120ms ease,
			background-color 120ms ease;
	}
	.dropzone-host:has(.file-input:focus-visible) .file-trigger {
		outline: 3px solid var(--ink);
		outline-offset: 2px;
	}
	.dropzone.dragging {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.drop-actions,
	.file-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.clear-btn {
		min-height: 1.5rem;
		padding-block: 0.15rem;
	}
	.drop-or,
	.drop-hint {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
</style>
