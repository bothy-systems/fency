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
		addLabel = '',
		removeLabel = '',
		fileNames = [],
		disabled = false,
		showDropzone,
		onfile,
		onfiles,
		onaddfiles,
		onremovefile,
		onclear
	}: {
		id?: string;
		name?: string;
		accept?: string;
		multiple?: boolean;
		required?: boolean;
		fileName?: string;
		fileNames?: string[];
		disabled?: boolean;
		regionLabel: string;
		inputLabel?: string;
		buttonLabel: string;
		orLabel?: string;
		hint?: string;
		clearLabel?: string;
		addLabel?: string;
		removeLabel?: string;
		showDropzone?: boolean;
		onfile?: (file: File) => unknown;
		onfiles?: (files: File[]) => unknown;
		onaddfiles?: (files: File[]) => unknown;
		onremovefile?: (index: number) => unknown;
		onclear?: () => unknown;
	} = $props();

	import { tick } from 'svelte';

	let inputEl = $state<HTMLInputElement | null>(null);
	let clearBtn = $state<HTMLButtonElement | null>(null);
	let dragging = $state(false);
	let appendNext = false;
	const fallbackId = $props.id();
	const resolvedId = $derived(id ?? fallbackId);

	const dropzoneVisible = $derived(showDropzone ?? !fileName);

	export function open() {
		appendNext = false;
		inputEl?.click();
	}

	function addMore() {
		appendNext = true;
		inputEl?.click();
	}

	async function notifyPicked(picked: File[], append = false) {
		if (!picked.length) return;
		if (append && onaddfiles) {
			await onaddfiles(picked);
		} else if (onfiles) {
			await onfiles(picked);
		} else if (onfile && picked[0]) {
			await onfile(picked[0]);
		}
	}

	async function handleChange(changed: Event) {
		const append = appendNext;
		appendNext = false;
		const input = changed.currentTarget as HTMLInputElement;
		const picked = input.files ? Array.from(input.files) : [];
		if (!picked.length) {
			if (!append) onclear?.();
			return;
		}
		await notifyPicked(multiple ? picked : picked.slice(0, 1), append);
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

	async function handleDrop(dropped: DragEvent, append = false) {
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
		await notifyPicked(picked, append);
		await tick();
		clearBtn?.focus();
	}

	async function clear() {
		appendNext = false;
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
			ondrop={(e) => handleDrop(e, false)}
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
		<div
			class="file-bar"
			class:dragging={multiple && dragging}
			role="region"
			aria-label={regionLabel}
			ondragover={multiple && onaddfiles ? handleDragOver : undefined}
			ondragleave={multiple && onaddfiles ? handleDragLeave : undefined}
			ondrop={multiple && onaddfiles ? (e) => handleDrop(e, true) : undefined}
		>
			<strong>{fileName}</strong>
			{#if multiple && onaddfiles && addLabel}
				<button type="button" class="button quiet add-btn" {disabled} onclick={addMore}
					>{addLabel}</button
				>
			{/if}
			{#if onclear && clearLabel}
				<button
					bind:this={clearBtn}
					type="button"
					class="link-button clear-btn"
					{disabled}
					onclick={clear}>{clearLabel}</button
				>
			{/if}
		</div>
		{#if multiple && fileNames.length > 1}
			<ul class="file-chips">
				{#each fileNames as item, idx (`${idx}:${item}`)}
					<li>
						<span>{item}</span>
						{#if onremovefile && removeLabel}
							<button
								type="button"
								class="file-remove"
								aria-label={`${removeLabel}: ${item}`}
								{disabled}
								onclick={() => onremovefile(idx)}
							>
								×
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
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
	.dropzone.dragging,
	.file-bar.dragging {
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
	.file-bar {
		padding: var(--space-1) 0;
		border: 1px dashed transparent;
		border-radius: var(--radius-sm);
		transition:
			border-color 120ms ease,
			background-color 120ms ease;
	}
	.file-bar.dragging {
		padding-inline: var(--space-2);
	}
	.add-btn {
		min-height: 1.75rem;
		padding: 0.2rem 0.6rem;
		font-size: var(--text-sm);
	}
	.clear-btn {
		min-height: 1.5rem;
		padding-block: 0.15rem;
	}
	.file-chips {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin: var(--space-1) 0 0;
		padding: 0;
	}
	.file-chips li {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
		font-size: var(--text-xs);
		color: var(--ink);
	}
	.file-remove {
		border: 0;
		background: transparent;
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		line-height: 1;
		padding: 0 0.15rem;
		cursor: pointer;
	}
	.file-remove:hover,
	.file-remove:focus-visible {
		color: var(--bad);
	}
	.drop-or,
	.drop-hint {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
</style>
